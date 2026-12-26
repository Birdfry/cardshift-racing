// CardShift Racing global limited-edition backend.
//
// Free Cloudflare Workers + D1 API with ten tables: Players, CardDesigns,
// CardEditions, CardInstances, RaceResults, ClaimRecords, TradeOffers,
// TradeInterests, TradeSwaps and PlayerCloudSaves.
//
// Flow:
//   1. POST /api/players             registers/looks up a player from a bearer token
//   2. POST /api/challenges          verifies the selected challenge card design
//                                    and issues a one-time race challenge token
//   3. POST /api/challenges/:id/verify
//                                    verifies the challenge token, expiry, card
//                                    identity and result bounds server-side
//   4. POST /api/rewards/claim       idempotently allocates the next unique
//                                    serial for the chosen reward design, capped
//                                    at the edition and design total supply
//   5. GET  /api/sync                returns the player's authoritative official
//                                    card instances, claims and design supplies
//   6. POST /api/trades              creates a short-code trade offer for an
//                                    official CardInstance
//   7. POST /api/trades/preview      previews a code and records the receiver's
//                                    received offer
//   8. POST /api/trades/accept       atomically swaps two official CardInstances
//                                    with idempotent confirmation and ownership
//                                    checks
//   9. GET  /api/trades              lists pending sent and received offers
//  10. POST /api/records             merges time-trial/drift records and
//                                    championship trophies into the player's
//                                    cloud save for recovery-code restore
//  11. GET  /api/leaderboards        ranks verified track/mode results per player
//                                    and optionally returns the caller's rank
//
// All responses are JSON with CORS headers so the static game can live on a
// different origin (for example the FreeMilk preview domain).

const MODES = new Set(['race', 'time-trial', 'drift', 'championship']);
const TRACK_IDS = new Set([
  'neon-city',
  'sakura-valley',
  'clockwork-factory',
  'candy-wonderland',
  'cosmic-highway'
]);
// Mirrors rewards.json: the podium reward vaults and their eligible designs.
const REWARD_VAULTS = {
  1: ['sakura-dream', 'clockwork', 'paper-crane'],
  2: ['sakura-dream', 'paper-crane', 'midnight-cat'],
  3: ['paper-crane', 'midnight-cat', 'ocean-melody']
};
const CHALLENGE_TTL_MS = 2 * 60 * 60 * 1000;

export default {
  async fetch(request, env) {
    try {
      return await handleRequest(request, env);
    } catch (error) {
      console.error('cardshift backend error', error);
      return jsonResponse({ error: 'INTERNAL', message: 'Server error.' }, 500, env, request);
    }
  }
};

// --------------------------------------------------------------- HTTP helpers

function corsHeaders(env, request) {
  const configured = String(env && env.ALLOWED_ORIGIN ? env.ALLOWED_ORIGIN : '*').trim();
  const origin = request.headers.get('Origin') || '';
  const allowOrigin = configured === '*'
    ? '*'
    : (origin && origin === configured ? origin : configured);
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function jsonResponse(data, status, env, request) {
  const headers = new Headers(corsHeaders(env, request));
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers });
}

function errorResponse(code, message, status, env, request, extra = {}) {
  return jsonResponse({ error: code, message, ...extra }, status, env, request);
}

async function readJson(request) {
  try {
    const text = await request.text();
    if (!text || text.length > 120000) return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function bearerToken(request) {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : '';
}

function sanitizeText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength);
}

function toFiniteNumber(value) {
  return typeof value === 'number' ? value : Number(value);
}

function ordinalKey(position) {
  if (position === 1) return '1st';
  if (position === 2) return '2nd';
  if (position === 3) return '3rd';
  return `${position}th`;
}

// ------------------------------------------------------------- crypto helpers

function bytesToHex(bytes) {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

function randomToken(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------- D1 helpers

function statement(env, sql, ...params) {
  const prepared = env.DB.prepare(sql);
  return params.length ? prepared.bind(...params) : prepared;
}

async function dbFirst(env, sql, ...params) {
  return statement(env, sql, ...params).first();
}

async function dbAll(env, sql, ...params) {
  const result = await statement(env, sql, ...params).all();
  return result && Array.isArray(result.results) ? result.results : [];
}

async function dbRun(env, sql, ...params) {
  return statement(env, sql, ...params).run();
}

async function authenticate(request, env) {
  const token = bearerToken(request);
  if (!token || token.length < 16 || token.length > 256) return null;
  const hash = await sha256Hex(token);
  return dbFirst(env, 'SELECT * FROM Players WHERE token_hash = ?', hash);
}

// ------------------------------------------------------------- serializers

function publicDisplayName(playerId, rawName) {
  const cleaned = sanitizeText(rawName, 32);
  if (cleaned && cleaned.toLowerCase() !== 'racer') return cleaned;
  const compact = String(playerId || '').replace(/[^A-Za-z0-9]/g, '');
  const suffix = compact.slice(-4).toUpperCase();
  return suffix ? `Racer ${suffix}` : 'Racer';
}

function publicPlayer(player) {
  return {
    id: player.id,
    displayName: publicDisplayName(player.id, player.display_name),
    totalPoints: Number(player.total_points || 0),
    racesCompleted: Number(player.races_completed || 0),
    createdAt: Number(player.created_at || 0)
  };
}

function publicClaim(claim) {
  return {
    id: claim.id,
    idempotencyKey: claim.idempotency_key,
    raceResultId: claim.race_result_id,
    designId: claim.design_id,
    editionId: claim.edition_id,
    instanceId: claim.instance_id,
    serial: Number(claim.serial),
    status: claim.status,
    createdAt: Number(claim.created_at)
  };
}

function publicInstance(row) {
  return {
    id: row.id,
    designId: row.design_id,
    cardId: row.design_id,
    editionId: row.edition_id,
    editionLabel: row.edition_label || 'Limited Edition',
    serial: Number(row.serial),
    supply: Number(row.total_supply ?? row.edition_supply ?? 0),
    ownerId: row.owner_id,
    source: row.source,
    note: row.note,
    claimId: row.claim_id,
    acquiredAt: Number(row.acquired_at),
    official: true
  };
}

function claimedResultResponse(row) {
  const rewardEligible = row.reward_eligible === 1 && row.position >= 1 && row.position <= 3;
  return {
    raceResultId: row.id,
    verified: true,
    mode: row.mode,
    trackId: row.track_id,
    cardId: row.card_id,
    position: row.position,
    rewardEligible,
    rewardVault: rewardEligible ? ordinalKey(row.position) : null
  };
}

async function loadDesigns(env) {
  const rows = await dbAll(env, `
    SELECT d.id, d.name, d.series, d.rarity, d.total_supply,
      COALESCE((SELECT SUM(e.issued) FROM CardEditions e WHERE e.design_id = d.id), 0) AS issued,
      (SELECT e.id FROM CardEditions e WHERE e.design_id = d.id ORDER BY e.created_at ASC, e.id ASC LIMIT 1) AS edition_id,
      (SELECT e.label FROM CardEditions e WHERE e.design_id = d.id ORDER BY e.created_at ASC, e.id ASC LIMIT 1) AS edition_label,
      (SELECT e.supply FROM CardEditions e WHERE e.design_id = d.id ORDER BY e.created_at ASC, e.id ASC LIMIT 1) AS edition_supply
    FROM CardDesigns d
    ORDER BY d.id ASC
  `);
  return rows.map((row) => {
    const totalSupply = Math.max(0, Math.floor(Number(row.total_supply) || 0));
    const issued = Math.max(0, Math.floor(Number(row.issued) || 0));
    return {
      id: row.id,
      name: row.name,
      series: row.series,
      rarity: row.rarity,
      totalSupply,
      issued,
      remaining: Math.max(0, totalSupply - issued),
      full: issued >= totalSupply,
      editionId: row.edition_id ?? null,
      editionLabel: row.edition_label ?? null,
      editionSupply: Math.max(0, Math.floor(Number(row.edition_supply) || 0))
    };
  });
}

async function loadClaimBundle(env, whereClause, ...params) {
  const claim = await dbFirst(env, `SELECT * FROM ClaimRecords WHERE ${whereClause}`, ...params);
  if (!claim) return null;
  const instance = await dbFirst(env, `
    SELECT ci.id, ci.design_id, ci.edition_id, ci.serial, ci.owner_id, ci.source, ci.note,
           ci.claim_id, ci.acquired_at, e.label AS edition_label, e.supply AS edition_supply,
           d.total_supply AS total_supply
    FROM CardInstances ci
    JOIN CardEditions e ON e.id = ci.edition_id
    JOIN CardDesigns d ON d.id = ci.design_id
    WHERE ci.id = ?
  `, claim.instance_id);
  if (!instance) return null;
  return { claim: publicClaim(claim), instance: publicInstance(instance) };
}

// ---------------------------------------------------- challenge verification

function verifyResult(mode, rawResult) {
  const result = rawResult && typeof rawResult === 'object' ? rawResult : {};
  const fail = (reason) => ({ ok: false, reason });

  if (mode === 'race' || mode === 'championship') {
    const position = Math.floor(toFiniteNumber(result.position));
    const laps = Math.floor(toFiniteNumber(result.laps));
    const totalTime = toFiniteNumber(result.totalTime);
    const bestLap = toFiniteNumber(result.bestLap);
    if (!Number.isFinite(position) || position < 1 || position > 6) return fail('invalid position');
    if (!Number.isFinite(laps) || laps < 1 || laps > 20) return fail('invalid laps');
    if (!Number.isFinite(totalTime) || totalTime <= 5 || totalTime > 7200) return fail('invalid total time');
    if (!Number.isFinite(bestLap) || bestLap <= 1 || bestLap > 900) return fail('invalid best lap');
    if (totalTime + 0.5 < bestLap * laps) return fail('lap times inconsistent with total time');
    return {
      ok: true,
      position,
      totalTime,
      bestLap,
      driftScore: null,
      laps,
      rewardEligible: mode === 'race' && position <= 3 ? 1 : 0
    };
  }

  if (mode === 'time-trial') {
    if (result.position != null && Math.floor(toFiniteNumber(result.position)) !== 1) return fail('invalid position');
    const laps = Math.floor(toFiniteNumber(result.laps));
    const totalTime = toFiniteNumber(result.totalTime);
    const bestLap = toFiniteNumber(result.bestLap);
    if (!Number.isFinite(laps) || laps < 1 || laps > 20) return fail('invalid laps');
    if (!Number.isFinite(totalTime) || totalTime <= 1 || totalTime > 7200) return fail('invalid total time');
    if (!Number.isFinite(bestLap) || bestLap <= 1 || bestLap > 900) return fail('invalid best lap');
    if (totalTime + 0.5 < bestLap * laps) return fail('lap times inconsistent with total time');
    return { ok: true, position: 1, totalTime, bestLap, driftScore: null, laps, rewardEligible: 0 };
  }

  if (mode === 'drift') {
    if (result.position != null && Math.floor(toFiniteNumber(result.position)) !== 1) return fail('invalid position');
    const totalTime = toFiniteNumber(result.totalTime);
    const driftScore = Math.floor(toFiniteNumber(result.driftScore));
    if (!Number.isFinite(totalTime) || totalTime < 15 || totalTime > 600) return fail('invalid run duration');
    if (!Number.isFinite(driftScore) || driftScore < 0 || driftScore > 1000000) return fail('invalid drift score');
    return { ok: true, position: 1, totalTime, bestLap: null, driftScore, laps: null, rewardEligible: 0 };
  }

  return fail('unknown mode');
}

async function rejectRace(env, raceId, reason, now) {
  await dbRun(env, `
    UPDATE RaceResults SET status = 'rejected', verification = ?, verified_at = ?
    WHERE id = ? AND status = 'pending'
  `, reason, now, raceId);
}

// ----------------------------------------------------------------- handlers

async function handleRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(env, request) });
  }

  if (path === '/api/health' && request.method === 'GET') {
    return jsonResponse({ ok: true, service: 'cardshift-backend', time: Date.now() }, 200, env, request);
  }

  if (path === '/api/players' && request.method === 'POST') {
    return handlePlayers(request, env);
  }

  if (path === '/api/challenges' && request.method === 'POST') {
    return handleStartChallenge(request, env);
  }

  const verifyMatch = /^\/api\/challenges\/([A-Za-z0-9_-]+)\/verify$/.exec(path);
  if (verifyMatch && request.method === 'POST') {
    return handleVerifyChallenge(request, env, verifyMatch[1]);
  }

  if (path === '/api/rewards/claim' && request.method === 'POST') {
    return handleClaim(request, env);
  }

  if (path === '/api/trades/preview' && request.method === 'POST') {
    return handlePreviewTrade(request, env);
  }

  if (path === '/api/trades/accept' && request.method === 'POST') {
    return handleAcceptTrade(request, env);
  }

  if (path === '/api/trades' && request.method === 'GET') {
    return handleListTrades(request, env);
  }

  if (path === '/api/trades' && request.method === 'POST') {
    return handleCreateTrade(request, env);
  }

  if (path === '/api/records' && request.method === 'POST') {
    return handleRecords(request, env);
  }

  if (path === '/api/leaderboards' && request.method === 'GET') {
    return handleLeaderboards(request, env);
  }

  if (path === '/api/sync' && request.method === 'GET') {
    return handleSync(request, env);
  }

  if (path === '/api/designs' && request.method === 'GET') {
    const designs = await loadDesigns(env);
    return jsonResponse({ designs, serverTime: Date.now() }, 200, env, request);
  }

  return errorResponse('NOT_FOUND', 'Endpoint not found.', 404, env, request);
}

async function handlePlayers(request, env) {
  const token = bearerToken(request);
  if (!token || token.length < 16 || token.length > 256) {
    return errorResponse('INVALID_TOKEN', 'A player token is required.', 400, env, request);
  }
  const body = await readJson(request);
  if (!body) return errorResponse('INVALID_BODY', 'A JSON body is required.', 400, env, request);
  const hash = await sha256Hex(token);
  const now = Date.now();

  let player = await dbFirst(env, 'SELECT * FROM Players WHERE token_hash = ?', hash);
  if (!player) {
    const id = `pl_${crypto.randomUUID()}`;
    const displayName = sanitizeText(body.displayName, 32) || publicDisplayName(id, '');
    try {
      await dbRun(env, `
        INSERT INTO Players (id, display_name, token_hash, total_points, races_completed, created_at, last_seen_at)
        VALUES (?, ?, ?, 0, 0, ?, ?)
      `, id, displayName, hash, now, now);
    } catch (error) {
      // A concurrent registration with the same token may have won the race.
    }
    player = await dbFirst(env, 'SELECT * FROM Players WHERE token_hash = ?', hash);
    if (!player) return errorResponse('PLAYER_CREATE_FAILED', 'Could not create player.', 500, env, request);
  } else {
    await dbRun(env, 'UPDATE Players SET last_seen_at = ? WHERE id = ?', now, player.id);
    player.last_seen_at = now;
  }
  return jsonResponse({ player: publicPlayer(player) }, 200, env, request);
}

async function handleStartChallenge(request, env) {
  const player = await authenticate(request, env);
  if (!player) return errorResponse('UNAUTHORIZED', 'Player authentication is required.', 401, env, request);
  const body = await readJson(request);
  if (!body) return errorResponse('INVALID_BODY', 'A JSON body is required.', 400, env, request);

  const mode = sanitizeText(body.mode, 24);
  const trackId = sanitizeText(body.trackId, 48);
  const cardId = sanitizeText(body.cardId, 64);
  if (!MODES.has(mode)) return errorResponse('INVALID_MODE', 'Unknown play mode.', 400, env, request);
  if (!TRACK_IDS.has(trackId)) return errorResponse('INVALID_TRACK', 'Unknown track.', 400, env, request);
  if (!cardId) return errorResponse('INVALID_CARD', 'A challenge card is required.', 400, env, request);

  const design = await dbFirst(env, 'SELECT id FROM CardDesigns WHERE id = ?', cardId);
  if (!design) return errorResponse('UNKNOWN_CARD', 'Challenge card design not found.', 400, env, request);

  const challengeId = `race_${crypto.randomUUID()}`;
  const challengeToken = randomToken(32);
  const tokenHash = await sha256Hex(challengeToken);
  const now = Date.now();
  const expiresAt = now + CHALLENGE_TTL_MS;

  await dbRun(env, `
    INSERT INTO RaceResults (id, player_id, mode, track_id, card_id, challenge_token_hash,
                             status, verification, reward_eligible, started_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', '', 0, ?, ?)
  `, challengeId, player.id, mode, trackId, cardId, tokenHash, now, expiresAt);

  return jsonResponse({
    challengeId,
    challengeToken,
    expiresAt,
    mode,
    trackId,
    cardId
  }, 201, env, request);
}

async function handleVerifyChallenge(request, env, challengeId) {
  const player = await authenticate(request, env);
  if (!player) return errorResponse('UNAUTHORIZED', 'Player authentication is required.', 401, env, request);
  const body = await readJson(request);
  if (!body || typeof body.challengeToken !== 'string' || !body.challengeToken) {
    return errorResponse('INVALID_BODY', 'A challenge token and result are required.', 400, env, request);
  }

  const row = await dbFirst(env, 'SELECT * FROM RaceResults WHERE id = ? AND player_id = ?', challengeId, player.id);
  if (!row) return errorResponse('CHALLENGE_NOT_FOUND', 'Challenge not found.', 404, env, request);

  if (row.status === 'verified') {
    return jsonResponse(claimedResultResponse(row), 200, env, request);
  }
  if (row.status === 'rejected') {
    return errorResponse('VERIFICATION_FAILED', row.verification || 'Challenge verification failed.', 422, env, request, {
      raceResultId: row.id
    });
  }

  const now = Date.now();
  const tokenHash = await sha256Hex(body.challengeToken);
  if (!safeEqual(tokenHash, row.challenge_token_hash)) {
    return errorResponse('INVALID_CHALLENGE_TOKEN', 'Challenge token does not match.', 403, env, request);
  }
  if (now > row.expires_at) {
    await rejectRace(env, row.id, 'expired', now);
    return errorResponse('CHALLENGE_EXPIRED', 'This challenge has expired.', 422, env, request, { raceResultId: row.id });
  }
  if (!(await dbFirst(env, 'SELECT id FROM CardDesigns WHERE id = ?', row.card_id))) {
    await rejectRace(env, row.id, 'card_not_found', now);
    return errorResponse('UNKNOWN_CARD', 'The challenge card design no longer exists.', 422, env, request, {
      raceResultId: row.id
    });
  }

  const result = body.result && typeof body.result === 'object' ? body.result : {};
  if (result.mode != null && result.mode !== row.mode) {
    await rejectRace(env, row.id, 'mode_mismatch', now);
    return errorResponse('VERIFICATION_FAILED', 'Result mode does not match the challenge.', 422, env, request, {
      raceResultId: row.id
    });
  }
  if (result.trackId != null && result.trackId !== row.track_id) {
    await rejectRace(env, row.id, 'track_mismatch', now);
    return errorResponse('VERIFICATION_FAILED', 'Result track does not match the challenge.', 422, env, request, {
      raceResultId: row.id
    });
  }
  if (result.cardId != null && result.cardId !== row.card_id) {
    await rejectRace(env, row.id, 'card_mismatch', now);
    return errorResponse('VERIFICATION_FAILED', 'Result card does not match the challenge card.', 422, env, request, {
      raceResultId: row.id
    });
  }

  const checked = verifyResult(row.mode, result);
  if (!checked.ok) {
    await rejectRace(env, row.id, checked.reason, now);
    return errorResponse('VERIFICATION_FAILED', `Challenge result failed verification: ${checked.reason}.`, 422, env, request, {
      raceResultId: row.id
    });
  }

  await env.DB.batch([
    statement(env, `
      UPDATE RaceResults
      SET status = 'verified', position = ?, total_time = ?, best_lap = ?, drift_score = ?,
          laps = ?, reward_eligible = ?, verification = 'ok', verified_at = ?
      WHERE id = ? AND player_id = ? AND status = 'pending'
    `, checked.position, checked.totalTime, checked.bestLap, checked.driftScore, checked.laps,
      checked.rewardEligible, now, row.id, player.id),
    statement(env, `
      UPDATE Players
      SET races_completed = races_completed + 1, last_seen_at = ?
      WHERE id = ?
        AND EXISTS (
          SELECT 1 FROM RaceResults
          WHERE id = ? AND status = 'verified' AND verified_at = ?
        )
    `, now, player.id, row.id, now)
  ]);

  const updated = await dbFirst(env, 'SELECT * FROM RaceResults WHERE id = ? AND player_id = ?', challengeId, player.id);
  if (!updated || updated.status !== 'verified') {
    return errorResponse('VERIFICATION_FAILED', updated?.verification || 'Challenge verification failed.', 422, env, request, {
      raceResultId: row.id
    });
  }
  return jsonResponse(claimedResultResponse(updated), 200, env, request);
}

async function handleClaim(request, env) {
  const player = await authenticate(request, env);
  if (!player) return errorResponse('UNAUTHORIZED', 'Player authentication is required.', 401, env, request);
  const body = await readJson(request);
  if (!body) return errorResponse('INVALID_BODY', 'A JSON body is required.', 400, env, request);

  const idempotencyKey = sanitizeText(body.idempotencyKey || request.headers.get('Idempotency-Key') || '', 200);
  const raceResultId = sanitizeText(body.raceResultId, 128);
  const cardId = sanitizeText(body.cardId, 64);
  if (!idempotencyKey) return errorResponse('IDEMPOTENCY_KEY_REQUIRED', 'An idempotency key is required.', 400, env, request);
  if (!raceResultId) return errorResponse('RACE_RESULT_REQUIRED', 'A race result id is required.', 400, env, request);
  if (!cardId) return errorResponse('CARD_REQUIRED', 'A card design id is required.', 400, env, request);

  // Idempotent fast path: the same player + idempotency key always returns the
  // original claim and card instance, even after retries or lost responses.
  const existingByKey = await loadClaimBundle(env, 'player_id = ? AND idempotency_key = ?', player.id, idempotencyKey);
  if (existingByKey) {
    return jsonResponse({ ...existingByKey, idempotent: true }, 200, env, request);
  }

  const race = await dbFirst(env, 'SELECT * FROM RaceResults WHERE id = ? AND player_id = ?', raceResultId, player.id);
  if (!race) return errorResponse('RACE_RESULT_NOT_FOUND', 'Race result not found.', 404, env, request);
  if (race.status !== 'verified') {
    return errorResponse('CHALLENGE_NOT_VERIFIED', 'The race challenge has not been verified.', 409, env, request);
  }
  if (race.reward_eligible !== 1 || !(race.position >= 1 && race.position <= 3)) {
    return errorResponse('REWARD_NOT_ELIGIBLE', 'This race result is not eligible for a reward claim.', 403, env, request);
  }
  if (race.claimed_at != null) {
    const existingByRace = await loadClaimBundle(env, 'player_id = ? AND race_result_id = ?', player.id, raceResultId);
    if (existingByRace) {
      if (existingByRace.claim.designId === cardId) {
        return jsonResponse({ ...existingByRace, idempotent: true }, 200, env, request);
      }
      return errorResponse('ALREADY_CLAIMED', 'This reward has already been claimed for a different card.', 409, env, request);
    }
    return errorResponse('ALREADY_CLAIMED', 'This reward has already been claimed.', 409, env, request);
  }

  const vault = REWARD_VAULTS[race.position] || [];
  if (!vault.includes(cardId)) {
    return errorResponse('CARD_NOT_IN_VAULT', 'This card is not in the vault for that finish position.', 403, env, request);
  }

  const edition = await dbFirst(env, `
    SELECT d.id AS design_id, d.total_supply, e.id AS edition_id, e.label AS edition_label, e.supply, e.issued
    FROM CardDesigns d
    JOIN CardEditions e ON e.design_id = d.id
    WHERE d.id = ?
    ORDER BY e.created_at ASC, e.id ASC
    LIMIT 1
  `, cardId);
  if (!edition) return errorResponse('DESIGN_NOT_FOUND', 'Card design has no print edition.', 404, env, request);

  const source = sanitizeText(body.source, 160) || 'Race reward';
  const note = sanitizeText(body.note, 300);
  const now = Date.now();
  const instanceId = `ci_${crypto.randomUUID()}`;
  const claimId = `cl_${crypto.randomUUID()}`;

  try {
    // Single D1 batch = one SQLite transaction:
    // 1. INSERT ... SELECT allocates `current design issued + 1` only while
    //    both the edition and design total supply have room. The AFTER INSERT
    //    trigger advances CardEditions.issued atomically.
    // 2. ClaimRecords is inserted only if the CardInstance was actually created.
    // 3. RaceResults.claimed_at is set only if both rows exist.
    await env.DB.batch([
      statement(env, `
        INSERT INTO CardInstances (id, design_id, edition_id, serial, owner_id, source, note, claim_id, acquired_at, created_at)
        SELECT ?, e.design_id, e.id,
               (SELECT COALESCE(SUM(ed.issued), 0) FROM CardEditions ed WHERE ed.design_id = e.design_id) + 1,
               ?, ?, ?, ?, ?, ?
        FROM CardEditions e
        JOIN CardDesigns d ON d.id = e.design_id
        WHERE e.id = ?
          AND e.issued < e.supply
          AND (SELECT COALESCE(SUM(ed.issued), 0) FROM CardEditions ed WHERE ed.design_id = e.design_id) < d.total_supply
      `, instanceId, player.id, source, note, claimId, now, now, edition.edition_id),
      statement(env, `
        INSERT INTO ClaimRecords (id, player_id, idempotency_key, race_result_id, design_id, edition_id, instance_id, serial, status, created_at)
        SELECT ?, ?, ?, ?, ci.design_id, ci.edition_id, ci.id, ci.serial, 'completed', ?
        FROM CardInstances ci
        WHERE ci.id = ?
      `, claimId, player.id, idempotencyKey, raceResultId, now, instanceId),
      statement(env, `
        UPDATE RaceResults SET claimed_at = ?
        WHERE id = ? AND player_id = ? AND status = 'verified' AND claimed_at IS NULL
          AND EXISTS (SELECT 1 FROM CardInstances WHERE id = ?)
          AND EXISTS (SELECT 1 FROM ClaimRecords WHERE id = ?)
      `, now, raceResultId, player.id, instanceId, claimId)
    ]);
  } catch (error) {
    // A concurrent request may have won the unique idempotency or race_result
    // constraint; the whole batch rolled back, so re-read and return it.
    const existingAfterError = await loadClaimBundle(env, 'player_id = ? AND idempotency_key = ?', player.id, idempotencyKey);
    if (existingAfterError) return jsonResponse({ ...existingAfterError, idempotent: true }, 200, env, request);
    const raceAfterError = await loadClaimBundle(env, 'player_id = ? AND race_result_id = ?', player.id, raceResultId);
    if (raceAfterError) {
      if (raceAfterError.claim.designId === cardId) {
        return jsonResponse({ ...raceAfterError, idempotent: true }, 200, env, request);
      }
      return errorResponse('ALREADY_CLAIMED', 'This reward has already been claimed for a different card.', 409, env, request);
    }
    console.error('reward claim failed', error);
    return errorResponse('CLAIM_FAILED', 'Could not allocate a limited edition serial.', 500, env, request);
  }

  const claimed = await loadClaimBundle(env, 'player_id = ? AND idempotency_key = ?', player.id, idempotencyKey);
  if (claimed) {
    return jsonResponse({ ...claimed, idempotent: false }, 200, env, request);
  }

  const freshRace = await dbFirst(env, 'SELECT claimed_at FROM RaceResults WHERE id = ? AND player_id = ?', raceResultId, player.id);
  if (freshRace && freshRace.claimed_at != null) {
    const existingByRace = await loadClaimBundle(env, 'player_id = ? AND race_result_id = ?', player.id, raceResultId);
    if (existingByRace) {
      if (existingByRace.claim.designId === cardId) {
        return jsonResponse({ ...existingByRace, idempotent: true }, 200, env, request);
      }
      return errorResponse('ALREADY_CLAIMED', 'This reward has already been claimed for a different card.', 409, env, request);
    }
  }

  return errorResponse('SOLD_OUT', 'This card design has reached its global supply cap.', 409, env, request, {
    cardId
  });
}

// ------------------------------------------------------------------- trading

const TRADE_CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function normalizeTradeCode(value) {
  if (typeof value !== 'string') return '';
  const code = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === 6 ? code : '';
}

function randomTradeCode(length = 6) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += TRADE_CODE_ALPHABET[bytes[i] % TRADE_CODE_ALPHABET.length];
  }
  return code;
}

async function loadTradeInstanceRow(env, instanceId) {
  return dbFirst(env, `
    SELECT ci.id, ci.design_id, ci.edition_id, ci.serial, ci.owner_id, ci.source, ci.note,
           ci.claim_id, ci.acquired_at, e.label AS edition_label, e.supply AS edition_supply,
           d.total_supply AS total_supply, d.name AS design_name, d.series AS design_series,
           d.rarity AS design_rarity
    FROM CardInstances ci
    JOIN CardEditions e ON e.id = ci.edition_id
    JOIN CardDesigns d ON d.id = ci.design_id
    WHERE ci.id = ?
  `, instanceId);
}

function publicTradeInstance(row) {
  if (!row) return null;
  return {
    ...publicInstance(row),
    designName: row.design_name ?? null,
    series: row.design_series ?? null,
    rarity: row.design_rarity ?? null
  };
}

async function loadTradeOfferPublic(env, offerRow) {
  if (!offerRow) return null;
  const card = await loadTradeInstanceRow(env, offerRow.offered_instance_id);
  const owner = await dbFirst(env, 'SELECT id, display_name FROM Players WHERE id = ?', offerRow.owner_id);
  return {
    id: offerRow.id,
    code: offerRow.code,
    status: offerRow.status,
    ownerId: offerRow.owner_id,
    ownerName: publicDisplayName(offerRow.owner_id, owner ? owner.display_name : ''),
    card: publicTradeInstance(card),
    createdAt: Number(offerRow.created_at || 0),
    updatedAt: Number(offerRow.updated_at || 0),
    completedAt: Number.isFinite(Number(offerRow.completed_at)) ? Number(offerRow.completed_at) : null
  };
}

function publicTradeSwap(row) {
  return {
    id: row.id,
    offerId: row.offer_id,
    code: row.code,
    senderId: row.sender_id,
    receiverId: row.receiver_id,
    offeredInstanceId: row.offered_instance_id,
    requestedInstanceId: row.requested_instance_id,
    createdAt: Number(row.created_at || 0)
  };
}

async function tradeSwapBundle(env, swapRow) {
  if (!swapRow) return null;
  const cardRow = await loadTradeInstanceRow(env, swapRow.offered_instance_id);
  return {
    swap: publicTradeSwap(swapRow),
    instance: publicTradeInstance(cardRow)
  };
}

async function handleListTrades(request, env) {
  const player = await authenticate(request, env);
  if (!player) return errorResponse('UNAUTHORIZED', 'Player authentication is required.', 401, env, request);
  const sentRows = await dbAll(env, `
    SELECT * FROM TradeOffers
    WHERE owner_id = ? AND status = 'open'
    ORDER BY created_at DESC
    LIMIT 50
  `, player.id);
  const receivedRows = await dbAll(env, `
    SELECT o.* FROM TradeOffers o
    JOIN TradeInterests ti ON ti.offer_id = o.id
    WHERE ti.player_id = ? AND o.owner_id != ? AND o.status = 'open'
    ORDER BY o.updated_at DESC, o.created_at DESC
    LIMIT 50
  `, player.id, player.id);
  const sent = [];
  for (const row of sentRows) {
    const offer = await loadTradeOfferPublic(env, row);
    if (offer && offer.card) sent.push(offer);
  }
  const received = [];
  for (const row of receivedRows) {
    const offer = await loadTradeOfferPublic(env, row);
    if (offer && offer.card) received.push(offer);
  }
  return jsonResponse({ sent, received }, 200, env, request);
}

async function handleCreateTrade(request, env) {
  const player = await authenticate(request, env);
  if (!player) return errorResponse('UNAUTHORIZED', 'Player authentication is required.', 401, env, request);
  const body = await readJson(request);
  if (!body) return errorResponse('INVALID_BODY', 'A JSON body is required.', 400, env, request);
  const instanceId = sanitizeText(body.instanceId, 128);
  if (!instanceId) return errorResponse('INSTANCE_REQUIRED', 'An official card instance is required.', 400, env, request);

  const instance = await loadTradeInstanceRow(env, instanceId);
  if (!instance) return errorResponse('INSTANCE_NOT_FOUND', 'Card instance not found.', 404, env, request);
  if (instance.owner_id !== player.id) {
    return errorResponse('INSTANCE_NOT_OWNED', 'You do not own this official card instance.', 403, env, request);
  }

  const existing = await dbFirst(env, `
    SELECT * FROM TradeOffers
    WHERE owner_id = ? AND offered_instance_id = ? AND status = 'open'
    ORDER BY created_at DESC LIMIT 1
  `, player.id, instanceId);
  if (existing) {
    const offer = await loadTradeOfferPublic(env, existing);
    return jsonResponse({ offer, existing: true }, 200, env, request);
  }

  const now = Date.now();
  const offerId = `tr_${crypto.randomUUID()}`;
  let code = '';
  let inserted = false;
  for (let attempt = 0; attempt < 8 && !inserted; attempt++) {
    code = randomTradeCode(6);
    try {
      await dbRun(env, `
        INSERT INTO TradeOffers (id, code, owner_id, offered_instance_id, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'open', ?, ?)
      `, offerId, code, player.id, instanceId, now, now);
      inserted = true;
    } catch (error) {
      if (!/UNIQUE constraint failed: TradeOffers\.code/i.test(String(error && error.message || error))) throw error;
    }
  }
  if (!inserted) {
    return errorResponse('CODE_GENERATION_FAILED', 'Could not allocate a trade code.', 500, env, request);
  }

  const row = await dbFirst(env, 'SELECT * FROM TradeOffers WHERE id = ?', offerId);
  const offer = await loadTradeOfferPublic(env, row);
  return jsonResponse({ offer, existing: false }, 201, env, request);
}

async function handlePreviewTrade(request, env) {
  const player = await authenticate(request, env);
  if (!player) return errorResponse('UNAUTHORIZED', 'Player authentication is required.', 401, env, request);
  const body = await readJson(request);
  if (!body) return errorResponse('INVALID_BODY', 'A JSON body is required.', 400, env, request);
  const code = normalizeTradeCode(body.code);
  if (!code) return errorResponse('INVALID_CODE', 'Enter a 6-character trade code.', 400, env, request);

  const offerRow = await dbFirst(env, 'SELECT * FROM TradeOffers WHERE code = ?', code);
  if (!offerRow) return errorResponse('TRADE_NOT_FOUND', 'No trade offer uses that code.', 404, env, request);

  const now = Date.now();
  let cardRow = await loadTradeInstanceRow(env, offerRow.offered_instance_id);
  if (offerRow.status === 'open' && (!cardRow || cardRow.owner_id !== offerRow.owner_id)) {
    await dbRun(env, `UPDATE TradeOffers SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'open'`, now, offerRow.id);
    offerRow.status = 'cancelled';
    offerRow.updated_at = now;
    cardRow = await loadTradeInstanceRow(env, offerRow.offered_instance_id);
  }

  const isOwner = offerRow.owner_id === player.id;
  if (!isOwner && offerRow.status === 'open') {
    await dbRun(env, `
      INSERT OR IGNORE INTO TradeInterests (offer_id, player_id, created_at)
      VALUES (?, ?, ?)
    `, offerRow.id, player.id, now);
  }

  let giveRow = null;
  let giveError = null;
  const giveInstanceId = sanitizeText(body.giveInstanceId, 128);
  if (giveInstanceId) {
    giveRow = await loadTradeInstanceRow(env, giveInstanceId);
    if (!giveRow) giveError = 'INSTANCE_NOT_FOUND';
    else if (giveRow.owner_id !== player.id) giveError = 'INSTANCE_NOT_OWNED';
  }

  let canAccept = offerRow.status === 'open' && !isOwner && !!cardRow && cardRow.owner_id === offerRow.owner_id;
  let reason = null;
  if (offerRow.status === 'completed') {
    canAccept = false;
    reason = 'TRADE_COMPLETED';
  } else if (offerRow.status === 'cancelled') {
    canAccept = false;
    reason = 'TRADE_CANCELLED';
  } else if (isOwner) {
    canAccept = false;
    reason = 'OWN_OFFER';
  } else if (!cardRow || cardRow.owner_id !== offerRow.owner_id) {
    canAccept = false;
    reason = 'CARD_UNAVAILABLE';
  } else if (giveError) {
    canAccept = false;
    reason = giveError;
  } else if (giveRow && giveRow.id === offerRow.offered_instance_id) {
    canAccept = false;
    reason = 'SAME_INSTANCE';
  }

  const offer = await loadTradeOfferPublic(env, offerRow);
  return jsonResponse({
    offer,
    give: giveRow ? publicTradeInstance(giveRow) : null,
    isOwner,
    canAccept,
    reason
  }, 200, env, request);
}

async function handleAcceptTrade(request, env) {
  const player = await authenticate(request, env);
  if (!player) return errorResponse('UNAUTHORIZED', 'Player authentication is required.', 401, env, request);
  const body = await readJson(request);
  if (!body) return errorResponse('INVALID_BODY', 'A JSON body is required.', 400, env, request);
  const code = normalizeTradeCode(body.code);
  const giveInstanceId = sanitizeText(body.giveInstanceId, 128);
  const idempotencyKey = sanitizeText(body.idempotencyKey || request.headers.get('Idempotency-Key') || '', 200);
  if (!code) return errorResponse('INVALID_CODE', 'Enter a 6-character trade code.', 400, env, request);
  if (!giveInstanceId) return errorResponse('INSTANCE_REQUIRED', 'Choose one of your official cards to trade.', 400, env, request);
  if (!idempotencyKey) return errorResponse('IDEMPOTENCY_KEY_REQUIRED', 'An idempotency key is required.', 400, env, request);

  const existingByIdempotency = await dbFirst(env, `
    SELECT * FROM TradeSwaps WHERE receiver_id = ? AND idempotency_key = ?
  `, player.id, idempotencyKey);
  if (existingByIdempotency) {
    const bundle = await tradeSwapBundle(env, existingByIdempotency);
    return jsonResponse({ ...bundle, idempotent: true }, 200, env, request);
  }

  const offerRow = await dbFirst(env, 'SELECT * FROM TradeOffers WHERE code = ?', code);
  if (!offerRow) return errorResponse('TRADE_NOT_FOUND', 'No trade offer uses that code.', 404, env, request);
  if (offerRow.owner_id === player.id) {
    return errorResponse('OWN_OFFER', 'You cannot accept your own trade offer.', 400, env, request);
  }
  if (offerRow.status === 'completed') {
    const existingSwap = await dbFirst(env, 'SELECT * FROM TradeSwaps WHERE offer_id = ?', offerRow.id);
    if (existingSwap && existingSwap.receiver_id === player.id && existingSwap.requested_instance_id === giveInstanceId) {
      const bundle = await tradeSwapBundle(env, existingSwap);
      return jsonResponse({ ...bundle, idempotent: true }, 200, env, request);
    }
    return errorResponse('TRADE_COMPLETED', 'This trade offer has already been completed.', 409, env, request);
  }
  if (offerRow.status === 'cancelled') {
    return errorResponse('TRADE_CANCELLED', 'This trade offer is no longer available.', 409, env, request);
  }

  const offeredRow = await loadTradeInstanceRow(env, offerRow.offered_instance_id);
  if (!offeredRow || offeredRow.owner_id !== offerRow.owner_id) {
    await dbRun(env, `UPDATE TradeOffers SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'open'`, Date.now(), offerRow.id);
    return errorResponse('TRADE_UNAVAILABLE', 'The offered card is no longer available.', 409, env, request);
  }
  if (offeredRow.id === giveInstanceId) {
    return errorResponse('SAME_INSTANCE', 'Choose a different card to trade.', 400, env, request);
  }
  const giveRow = await loadTradeInstanceRow(env, giveInstanceId);
  if (!giveRow) return errorResponse('INSTANCE_NOT_FOUND', 'The selected card was not found.', 404, env, request);
  if (giveRow.owner_id !== player.id) {
    return errorResponse('INSTANCE_NOT_OWNED', 'You do not own the selected card.', 403, env, request);
  }

  const now = Date.now();
  const swapId = `sw_${crypto.randomUUID()}`;
  try {
    // Single D1 batch = one SQLite transaction. TradeSwaps is inserted first
    // with a unique offer_id and (receiver_id, idempotency_key); every card
    // ownership transfer is gated on that row existing, so concurrent accepts
    // either roll back on the unique constraint or perform no writes at all.
    await env.DB.batch([
      statement(env, `
        INSERT INTO TradeSwaps (id, offer_id, code, sender_id, receiver_id,
                                offered_instance_id, requested_instance_id, idempotency_key, created_at)
        SELECT ?, o.id, o.code, o.owner_id, ?, o.offered_instance_id, ?, ?, ?
        FROM TradeOffers o
        JOIN CardInstances ci ON ci.id = o.offered_instance_id AND ci.owner_id = o.owner_id
        JOIN CardInstances cg ON cg.id = ? AND cg.owner_id = ?
        WHERE o.id = ? AND o.code = ? AND o.owner_id != ? AND o.status = 'open'
      `, swapId, player.id, giveInstanceId, idempotencyKey, now,
        giveInstanceId, player.id, offerRow.id, code, player.id),
      statement(env, `
        UPDATE TradeOffers
        SET status = 'completed', completed_at = ?, completed_by = ?, updated_at = ?
        WHERE id = ? AND status = 'open' AND completed_at IS NULL
          AND EXISTS (SELECT 1 FROM TradeSwaps WHERE id = ?)
      `, now, player.id, now, offerRow.id, swapId),
      statement(env, `
        UPDATE CardInstances SET owner_id = ?
        WHERE id = ? AND owner_id = ?
          AND EXISTS (SELECT 1 FROM TradeSwaps WHERE id = ?)
      `, player.id, offerRow.offered_instance_id, offerRow.owner_id, swapId),
      statement(env, `
        UPDATE CardInstances SET owner_id = ?
        WHERE id = ? AND owner_id = ?
          AND EXISTS (SELECT 1 FROM TradeSwaps WHERE id = ?)
      `, offerRow.owner_id, giveInstanceId, player.id, swapId),
      statement(env, `
        UPDATE TradeOffers SET status = 'cancelled', updated_at = ?
        WHERE id != ? AND status = 'open' AND offered_instance_id IN (?, ?)
          AND EXISTS (SELECT 1 FROM TradeSwaps WHERE id = ?)
      `, now, offerRow.id, offerRow.offered_instance_id, giveInstanceId, swapId)
    ]);
  } catch (error) {
    const existingAfter = await dbFirst(env, `
      SELECT * FROM TradeSwaps WHERE receiver_id = ? AND idempotency_key = ?
    `, player.id, idempotencyKey);
    if (existingAfter) {
      const bundle = await tradeSwapBundle(env, existingAfter);
      return jsonResponse({ ...bundle, idempotent: true }, 200, env, request);
    }
    const byOffer = await dbFirst(env, 'SELECT * FROM TradeSwaps WHERE offer_id = ?', offerRow.id);
    if (byOffer) {
      if (byOffer.receiver_id === player.id && byOffer.requested_instance_id === giveInstanceId) {
        const bundle = await tradeSwapBundle(env, byOffer);
        return jsonResponse({ ...bundle, idempotent: true }, 200, env, request);
      }
      return errorResponse('TRADE_COMPLETED', 'This trade offer has already been completed.', 409, env, request);
    }
    console.error('trade accept failed', error);
    return errorResponse('TRADE_FAILED', 'Could not complete the trade.', 500, env, request);
  }

  const swap = await dbFirst(env, 'SELECT * FROM TradeSwaps WHERE id = ?', swapId);
  if (!swap) {
    const fresh = await dbFirst(env, 'SELECT * FROM TradeOffers WHERE id = ?', offerRow.id);
    if (fresh && fresh.status === 'completed') {
      return errorResponse('TRADE_COMPLETED', 'This trade offer has already been completed.', 409, env, request);
    }
    return errorResponse('TRADE_UNAVAILABLE', 'The trade could not be completed. Refresh and try again.', 409, env, request);
  }
  const bundle = await tradeSwapBundle(env, swap);
  return jsonResponse({ ...bundle, idempotent: false }, 200, env, request);
}

// -------------------------------------------------------------- cloud records

const CLOUD_RECORD_LIMIT = 32;
const CLOUD_TROPHY_LIMIT = 200;

function sanitizeUpdatedAt(value) {
  if (value == null) return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function sanitizeCloudRecords(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const timeTrial = {};
  const tt = source.timeTrial && typeof source.timeTrial === 'object' && !Array.isArray(source.timeTrial)
    ? source.timeTrial
    : {};
  for (const trackId of Object.keys(tt).slice(0, CLOUD_RECORD_LIMIT)) {
    if (!TRACK_IDS.has(trackId)) continue;
    const entry = tt[trackId];
    if (!entry || typeof entry !== 'object') continue;
    const bestLap = toFiniteNumber(entry.bestLap);
    if (!Number.isFinite(bestLap) || bestLap <= 0 || bestLap > 86400) continue;
    const total = toFiniteNumber(entry.bestTotal);
    timeTrial[trackId] = {
      bestLap,
      bestTotal: Number.isFinite(total) && total > 0 && total <= 172800 ? total : null,
      cardId: sanitizeText(entry.cardId, 64) || null,
      updatedAt: sanitizeUpdatedAt(entry.updatedAt)
    };
  }

  const drift = {};
  const dr = source.drift && typeof source.drift === 'object' && !Array.isArray(source.drift)
    ? source.drift
    : {};
  for (const trackId of Object.keys(dr).slice(0, CLOUD_RECORD_LIMIT)) {
    if (!TRACK_IDS.has(trackId)) continue;
    const entry = dr[trackId];
    if (!entry || typeof entry !== 'object') continue;
    const bestScore = Math.floor(toFiniteNumber(entry.bestScore));
    if (!Number.isFinite(bestScore) || bestScore <= 0 || bestScore > 1000000000) continue;
    const combo = Math.floor(toFiniteNumber(entry.bestCombo));
    drift[trackId] = {
      bestScore,
      bestCombo: Number.isFinite(combo) && combo >= 1 ? Math.min(combo, 1000000) : 1,
      updatedAt: sanitizeUpdatedAt(entry.updatedAt)
    };
  }

  const trophies = [];
  const seen = new Set();
  const championship = source.championship && typeof source.championship === 'object' ? source.championship : {};
  const trophyList = Array.isArray(championship.trophies)
    ? championship.trophies.slice(0, CLOUD_TROPHY_LIMIT)
    : [];
  for (const item of trophyList) {
    if (!item || typeof item !== 'object') continue;
    const wonAtValue = toFiniteNumber(item.wonAt);
    const wonAt = Number.isFinite(wonAtValue) ? wonAtValue : null;
    const pointsValue = Math.floor(toFiniteNumber(item.points));
    const points = Number.isFinite(pointsValue) ? pointsValue : 0;
    const cardId = sanitizeText(item.cardId, 64) || null;
    let id = sanitizeText(item.id, 120);
    if (!id) id = `trophy-${wonAt ?? 0}-${cardId ?? 'card'}-${points}`;
    if (seen.has(id)) continue;
    seen.add(id);
    trophies.push({
      id,
      wonAt,
      points,
      cardId,
      rounds: Array.isArray(item.rounds)
        ? item.rounds.slice(0, 12).map((round) => sanitizeText(round, 64)).filter(Boolean)
        : []
    });
  }
  trophies.sort((a, b) => (b.wonAt ?? 0) - (a.wonAt ?? 0));
  return { timeTrial, drift, championship: { trophies } };
}

function mergeCloudRecords(local, remote) {
  const timeTrial = {};
  for (const key of new Set([...Object.keys(local.timeTrial), ...Object.keys(remote.timeTrial)])) {
    const a = local.timeTrial[key] ?? null;
    const b = remote.timeTrial[key] ?? null;
    let best = a;
    if (!best) best = b;
    else if (b) {
      if (b.bestLap < best.bestLap - 0.0005) best = b;
      else if (Math.abs(b.bestLap - best.bestLap) <= 0.0005) {
        const bestTotal = best.bestTotal ?? Infinity;
        const otherTotal = b.bestTotal ?? Infinity;
        if (otherTotal < bestTotal - 0.0005) best = b;
      }
    }
    if (best) timeTrial[key] = best;
  }

  const drift = {};
  for (const key of new Set([...Object.keys(local.drift), ...Object.keys(remote.drift)])) {
    const a = local.drift[key] ?? null;
    const b = remote.drift[key] ?? null;
    let best = a;
    if (!best) best = b;
    else if (b) {
      if (b.bestScore > best.bestScore
        || (b.bestScore === best.bestScore && b.bestCombo > best.bestCombo)) {
        best = b;
      }
    }
    if (best) drift[key] = best;
  }

  const trophyMap = new Map();
  for (const trophy of [...remote.championship.trophies, ...local.championship.trophies]) {
    if (trophy && trophy.id && !trophyMap.has(trophy.id)) trophyMap.set(trophy.id, trophy);
  }
  const trophies = [...trophyMap.values()]
    .sort((a, b) => (b.wonAt ?? 0) - (a.wonAt ?? 0))
    .slice(0, CLOUD_TROPHY_LIMIT);
  return { timeTrial, drift, championship: { trophies } };
}

async function handleRecords(request, env) {
  const player = await authenticate(request, env);
  if (!player) return errorResponse('UNAUTHORIZED', 'Player authentication is required.', 401, env, request);
  const body = await readJson(request);
  if (!body || !body.records || typeof body.records !== 'object' || Array.isArray(body.records)) {
    return errorResponse('INVALID_BODY', 'A records object is required.', 400, env, request);
  }
  const incoming = sanitizeCloudRecords(body.records);
  const existingRow = await dbFirst(env, 'SELECT records_json FROM PlayerCloudSaves WHERE player_id = ?', player.id);
  let existing = null;
  if (existingRow && typeof existingRow.records_json === 'string') {
    try {
      existing = JSON.parse(existingRow.records_json);
    } catch {
      existing = null;
    }
  }
  const merged = mergeCloudRecords(sanitizeCloudRecords(existing), incoming);
  const now = Date.now();
  await dbRun(env, `
    INSERT INTO PlayerCloudSaves (player_id, records_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(player_id) DO UPDATE SET records_json = excluded.records_json, updated_at = excluded.updated_at
  `, player.id, JSON.stringify(merged), now);
  return jsonResponse({ records: merged, updatedAt: now }, 200, env, request);
}

async function handleLeaderboards(request, env) {
  const url = new URL(request.url);
  const trackId = sanitizeText(url.searchParams.get('trackId'), 48);
  const mode = sanitizeText(url.searchParams.get('mode'), 24);
  if (!TRACK_IDS.has(trackId)) return errorResponse('INVALID_TRACK', 'Unknown track.', 400, env, request);
  if (!['time-trial', 'drift', 'race'].includes(mode)) {
    return errorResponse('INVALID_MODE', 'Unknown leaderboard mode.', 400, env, request);
  }

  const requestedPageValue = Number(url.searchParams.get('page'));
  const requestedPage = Number.isFinite(requestedPageValue) && requestedPageValue > 0
    ? Math.min(1000000, Math.floor(requestedPageValue))
    : 1;
  const requestedPageSize = Number(url.searchParams.get('pageSize'));
  const pageSize = Number.isFinite(requestedPageSize) && requestedPageSize > 0
    ? Math.min(50, Math.floor(requestedPageSize))
    : 50;
  const player = bearerToken(request) ? await authenticate(request, env) : null;
  const playerOrder = mode === 'drift'
    ? 'rr.drift_score DESC, rr.total_time ASC'
    : mode === 'time-trial'
      ? 'rr.best_lap ASC, rr.total_time ASC'
      : 'rr.total_time ASC, rr.best_lap ASC';
  const boardOrder = mode === 'drift'
    ? 'drift_score DESC, total_time ASC'
    : mode === 'time-trial'
      ? 'best_lap ASC, total_time ASC'
      : 'total_time ASC, best_lap ASC';
  const rankedQuery = `WITH player_rows AS (
    SELECT rr.id, rr.player_id, p.display_name, rr.card_id, rr.best_lap,
           rr.total_time, rr.drift_score, rr.verified_at,
           ROW_NUMBER() OVER (
             PARTITION BY rr.player_id
             ORDER BY ${playerOrder}, rr.verified_at ASC, rr.id ASC
           ) AS player_result_rank
    FROM RaceResults rr
    JOIN Players p ON p.id = rr.player_id
    WHERE rr.track_id = ? AND rr.mode = ? AND rr.status = 'verified'
  ), player_bests AS (
    SELECT id, player_id, display_name, card_id, best_lap, total_time, drift_score, verified_at
    FROM player_rows
    WHERE player_result_rank = 1
  ), ranked AS (
    SELECT player_bests.*,
           ROW_NUMBER() OVER (
             ORDER BY ${boardOrder}, verified_at ASC, player_id ASC
           ) AS rank
    FROM player_bests
  )`;
  const queryParams = [trackId, mode];
  const totalRow = await dbFirst(env, `${rankedQuery} SELECT COUNT(*) AS total FROM player_bests`, ...queryParams);
  const total = Math.max(0, Math.floor(Number(totalRow?.total) || 0));
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const offset = (page - 1) * pageSize;
  const columns = 'rank, player_id, display_name, card_id, best_lap, total_time, drift_score, verified_at';
  const entryRows = total
    ? await dbAll(env, `${rankedQuery} SELECT ${columns} FROM ranked WHERE rank > ? AND rank <= ? ORDER BY rank ASC`,
      ...queryParams, offset, offset + pageSize)
    : [];

  const serializeEntry = (row) => {
    if (!row) return null;
    return {
      rank: Number(row.rank),
      playerId: row.player_id,
      racerName: publicDisplayName(row.player_id, row.display_name),
      cardId: row.card_id,
      bestLap: row.best_lap == null ? null : Number(row.best_lap),
      totalTime: row.total_time == null ? null : Number(row.total_time),
      driftScore: row.drift_score == null ? null : Number(row.drift_score),
      verifiedAt: row.verified_at == null ? null : Number(row.verified_at)
    };
  };
  const entries = entryRows.map(serializeEntry);
  const myEntryRow = player
    ? await dbFirst(env, `${rankedQuery} SELECT ${columns} FROM ranked WHERE player_id = ? LIMIT 1`,
      ...queryParams, player.id)
    : null;
  const myEntry = serializeEntry(myEntryRow);

  return jsonResponse({
    entries,
    total,
    page,
    pageSize,
    pageCount,
    myRank: myEntry ? myEntry.rank : null,
    myEntry
  }, 200, env, request);
}

async function handleSync(request, env) {
  const player = await authenticate(request, env);
  if (!player) return errorResponse('UNAUTHORIZED', 'Player authentication is required.', 401, env, request);
  const now = Date.now();
  await dbRun(env, 'UPDATE Players SET last_seen_at = ? WHERE id = ?', now, player.id);

  const designs = await loadDesigns(env);
  const instanceRows = await dbAll(env, `
    SELECT ci.id, ci.design_id, ci.edition_id, ci.serial, ci.owner_id, ci.source, ci.note,
           ci.claim_id, ci.acquired_at, e.label AS edition_label, e.supply AS edition_supply,
           d.total_supply AS total_supply
    FROM CardInstances ci
    JOIN CardEditions e ON e.id = ci.edition_id
    JOIN CardDesigns d ON d.id = ci.design_id
    WHERE ci.owner_id = ?
    ORDER BY ci.acquired_at ASC, ci.serial ASC
  `, player.id);
  const claimRows = await dbAll(env, `
    SELECT id, idempotency_key, race_result_id, design_id, edition_id, instance_id, serial, status, created_at
    FROM ClaimRecords
    WHERE player_id = ?
    ORDER BY created_at DESC
    LIMIT 100
  `, player.id);

  return jsonResponse({
    player: publicPlayer({ ...player, last_seen_at: now }),
    serverTime: now,
    designs,
    instances: instanceRows.map(publicInstance),
    claims: claimRows.map(publicClaim)
  }, 200, env, request);
}
