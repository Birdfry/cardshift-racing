// Client bridge to the Cloudflare Workers + D1 limited-edition backend.
//
// The game is offline-first: the local IndexedDB save remains authoritative
// for local preview cards, personal bests and settings, while official card
// instances, global supply counters and reward claims come from the server.
// Whenever the backend is unreachable every reward falls back to a clearly
// marked local Preview Edition and a later sync reconciles official records.

import { getSaveData, persistSave } from './save.js';
import { applyServerInstance, removeServerInstance, syncServerInstances } from './collection.js';
import { getCloudRecords, applyCloudRecords } from './modes.js';

let status = 'offline';
let lastError = null;
let syncPromise = null;
let playerReady = false;
let identityEpoch = 0;
const listeners = new Set();

function ensureBackendState() {
  const save = getSaveData();
  if (!save.backend || typeof save.backend !== 'object') {
    save.backend = {
      playerToken: null,
      playerId: null,
      displayName: null,
      designs: {},
      lastSyncAt: null,
      pendingCompletions: [],
      leaderboards: {}
    };
  }
  const backend = save.backend;
  if (typeof backend.playerToken !== 'string') backend.playerToken = null;
  if (typeof backend.playerId !== 'string') backend.playerId = null;
  if (typeof backend.displayName !== 'string') backend.displayName = null;
  if (!backend.designs || typeof backend.designs !== 'object' || Array.isArray(backend.designs)) backend.designs = {};
  if (!Number.isFinite(Number(backend.lastSyncAt))) backend.lastSyncAt = null;
  if (!Array.isArray(backend.pendingCompletions)) backend.pendingCompletions = [];
  if (!backend.leaderboards || typeof backend.leaderboards !== 'object' || Array.isArray(backend.leaderboards)) backend.leaderboards = {};
  return backend;
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(text) {
  const normalized = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
  if (!normalized || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) return null;
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function generateToken() {
  const bytes = new Uint8Array(12);
  try {
    crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  try {
    return bytesToBase64Url(bytes);
  } catch {
    return `tok_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  }
}

// Recovery codes are Crockford Base32 of the player token bytes, grouped in
// fives so they can be read out and typed on another device.
const RECOVERY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function base32Encode(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += RECOVERY_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += RECOVERY_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text) {
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of text) {
    const index = RECOVERY_ALPHABET.indexOf(ch);
    if (index < 0) return null;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
      value &= (1 << bits) - 1;
    }
  }
  if (bits > 0 && value !== 0) return null;
  return new Uint8Array(bytes);
}

function formatRecoveryCode(raw) {
  return String(raw).replace(/(.{5})(?=.)/g, '$1-');
}

/// Short, human-readable recovery code for the anonymous player identity on
/// this device, derived from the player token.
export function getRecoveryCode() {
  const token = ensureToken();
  const bytes = base64UrlToBytes(token);
  if (!bytes) return token;
  return formatRecoveryCode(base32Encode(bytes));
}

export function decodeRecoveryCode(input) {
  const compact = String(input || '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  if (compact.length < 20) return null;
  const bytes = base32Decode(compact);
  if (!bytes || bytes.length < 12 || bytes.length > 48) return null;
  const token = bytesToBase64Url(bytes);
  if (token.length < 16 || token.length > 256) return null;
  return token;
}

function ensureToken() {
  const backend = ensureBackendState();
  if (!backend.playerToken) {
    backend.playerToken = generateToken();
    persistSave();
  }
  return backend.playerToken;
}

/// The API base can be set in backend-config.js (window.CARDSHIFT_API_BASE).
/// Empty means the same origin's /api path; a full Worker origin gets /api
/// appended automatically unless it already ends in /api.
export function getApiBase() {
  const raw = typeof window !== 'undefined' && typeof window.CARDSHIFT_API_BASE === 'string'
    ? window.CARDSHIFT_API_BASE.trim()
    : '';
  if (raw) {
    const trimmed = raw.replace(/\/+$/, '');
    return /\/api$/i.test(trimmed) ? trimmed : `${trimmed}/api`;
  }
  if (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null') {
    return `${window.location.origin}/api`;
  }
  return '';
}

export function getBackendStatus() {
  const backend = ensureBackendState();
  return {
    status,
    online: status === 'online',
    lastSyncAt: backend.lastSyncAt ?? null,
    lastError,
    apiBase: getApiBase()
  };
}

export function onBackendStatusChange(callback) {
  if (typeof callback !== 'function') return () => {};
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function setStatus(next, error = null) {
  status = next;
  lastError = error ? (error.message || String(error)) : null;
  const snapshot = getBackendStatus();
  for (const callback of Array.from(listeners)) {
    try {
      callback(snapshot);
    } catch {
      // Listener errors must never break sync.
    }
  }
}

async function apiRequest(path, { method = 'GET', body, timeout = 5000, headers = {}, auth = true } = {}) {
  const base = getApiBase();
  if (!base) {
    const error = new Error('Backend not configured');
    error.code = 'NO_BACKEND';
    throw error;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const error = new Error('Offline');
    error.code = 'OFFLINE';
    throw error;
  }
  const token = auth ? ensureToken() : null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const requestHeaders = { ...headers };
    if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
    if (token) requestHeaders.Authorization = `Bearer ${token}`;
    const response = await fetch(`${base}${path}`, {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: 'no-store'
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (text && data === null) {
      const error = new Error('Backend returned a non-JSON response');
      error.code = 'BAD_RESPONSE';
      error.status = response.status;
      throw error;
    }
    if (!response.ok) {
      const error = new Error((data && (data.message || data.error)) || `Request failed (${response.status})`);
      error.status = response.status;
      error.code = data && data.error ? data.error : 'HTTP_ERROR';
      error.data = data;
      throw error;
    }
    return data;
  } catch (error) {
    if (error && error.name === 'AbortError') {
      const timeoutError = new Error('Backend request timed out');
      timeoutError.code = 'TIMEOUT';
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function ensurePlayer() {
  const backend = ensureBackendState();
  if (playerReady && backend.playerId) return backend;
  const token = ensureToken();
  const data = await apiRequest('/players', {
    method: 'POST',
    body: { displayName: backend.displayName || undefined }
  });
  if (!data || !data.player || typeof data.player.id !== 'string') {
    const error = new Error('Invalid player response');
    error.code = 'BAD_RESPONSE';
    throw error;
  }
  if (backend.playerToken !== token) {
    const error = new Error('Player identity changed during sync');
    error.code = 'STALE_IDENTITY';
    throw error;
  }
  backend.playerId = data.player.id;
  if (typeof data.player.displayName === 'string') backend.displayName = data.player.displayName;
  playerReady = true;
  persistSave();
  return backend;
}

function normalizeServerInstance(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cardId = typeof raw.cardId === 'string'
    ? raw.cardId
    : (typeof raw.designId === 'string' ? raw.designId : null);
  const serial = Math.floor(Number(raw.serial));
  if (!cardId || !Number.isFinite(serial) || serial < 1) return null;
  const supply = Math.floor(Number(raw.supply));
  const acquiredAt = Number.isFinite(Number(raw.acquiredAt)) ? Number(raw.acquiredAt) : Date.now();
  return {
    id: typeof raw.id === 'string' ? raw.id : null,
    cardId,
    serial,
    supply: Number.isFinite(supply) && supply > 0 ? supply : null,
    claimId: typeof raw.claimId === 'string' ? raw.claimId : null,
    editionId: typeof raw.editionId === 'string' ? raw.editionId : null,
    editionLabel: typeof raw.editionLabel === 'string' ? raw.editionLabel : 'Limited Edition',
    source: typeof raw.source === 'string' && raw.source ? raw.source : 'Race reward',
    note: typeof raw.note === 'string' ? raw.note : '',
    acquiredAt
  };
}

function normalizeClaim(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || typeof raw.designId !== 'string') return null;
  return {
    id: raw.id,
    idempotencyKey: typeof raw.idempotencyKey === 'string' ? raw.idempotencyKey : null,
    raceResultId: typeof raw.raceResultId === 'string' ? raw.raceResultId : null,
    designId: raw.designId,
    serial: Math.max(0, Math.floor(Number(raw.serial) || 0))
  };
}

function queuePendingCompletion(challenge, result) {
  const backend = ensureBackendState();
  const key = `${challenge.challengeId}`;
  const list = backend.pendingCompletions.filter((item) => item && item.challengeId !== key);
  list.push({
    challengeId: challenge.challengeId,
    challengeToken: challenge.challengeToken,
    result,
    createdAt: Date.now()
  });
  backend.pendingCompletions = list.slice(-10);
  persistSave();
}

async function flushPendingCompletions(epoch = identityEpoch) {
  const backend = ensureBackendState();
  if (!Array.isArray(backend.pendingCompletions) || backend.pendingCompletions.length === 0) return;
  const remaining = [];
  const queue = backend.pendingCompletions.slice();
  for (const item of queue) {
    if (epoch !== identityEpoch) return;
    if (!item || typeof item.challengeId !== 'string' || typeof item.challengeToken !== 'string' || !item.result) continue;
    try {
      await apiRequest(`/challenges/${encodeURIComponent(item.challengeId)}/verify`, {
        method: 'POST',
        body: { challengeToken: item.challengeToken, result: item.result }
      });
    } catch (error) {
      if (error && (error.status === 422 || error.status === 403 || error.status === 404)) continue;
      remaining.push(item);
    }
  }
  if (epoch !== identityEpoch) return;
  backend.pendingCompletions = remaining.slice(-10);
  persistSave();
}

/// Account-level sync: registers/looks up the anonymous player, flushes any
/// queued race verification, then replaces official server card instances and
/// design supply counters while keeping local preview cards untouched.
export function syncBackend(options = {}) {
  if (syncPromise && !options.force) return syncPromise;
  const epoch = identityEpoch;
  const run = async () => {
    setStatus('syncing');
    try {
      await ensurePlayer();
      if (epoch !== identityEpoch) return { online: false, stale: true };
      await flushPendingCompletions(epoch);
      if (epoch !== identityEpoch) return { online: false, stale: true };
      const data = await apiRequest('/sync', { method: 'GET' });
      if (epoch !== identityEpoch) return { online: false, stale: true };
      if (!data || typeof data !== 'object') {
        const error = new Error('Invalid sync response');
        error.code = 'BAD_RESPONSE';
        throw error;
      }
      const backend = ensureBackendState();
      const designs = {};
      for (const design of Array.isArray(data.designs) ? data.designs : []) {
        if (!design || typeof design.id !== 'string') continue;
        const totalSupply = Math.max(0, Math.floor(Number(design.totalSupply) || 0));
        const issued = Math.max(0, Math.floor(Number(design.issued) || 0));
        if (totalSupply <= 0) continue;
        designs[design.id] = {
          issued,
          totalSupply,
          full: !!design.full || issued >= totalSupply,
          editionId: typeof design.editionId === 'string' ? design.editionId : null,
          editionLabel: typeof design.editionLabel === 'string' ? design.editionLabel : null
        };
      }
      backend.designs = designs;
      backend.lastSyncAt = Date.now();
      if (data.player && typeof data.player.id === 'string') backend.playerId = data.player.id;
      if (data.player && typeof data.player.displayName === 'string') backend.displayName = data.player.displayName;
      persistSave();

      const instances = (Array.isArray(data.instances) ? data.instances : [])
        .map(normalizeServerInstance)
        .filter(Boolean);
      const claims = (Array.isArray(data.claims) ? data.claims : [])
        .map(normalizeClaim)
        .filter(Boolean);
      syncServerInstances(instances, claims);

      // Push local best records/trophies and apply the server's merged copy.
      // A backend without the cloud-records route simply keeps local records.
      try {
        const cloud = await apiRequest('/records', {
          method: 'POST',
          body: { records: getCloudRecords() }
        });
        if (epoch !== identityEpoch) return { online: false, stale: true };
        if (cloud && cloud.records) applyCloudRecords(cloud.records);
      } catch {
        // Keep local records; the next sync retries the upload.
      }
      if (epoch !== identityEpoch) return { online: false, stale: true };

      setStatus('online');
      return { online: true, data };
    } catch (error) {
      if (epoch !== identityEpoch) return { online: false, stale: true };
      setStatus('offline', error);
      return { online: false, error };
    }
  };
  const promise = run().finally(() => {
    if (syncPromise === promise) syncPromise = null;
  });
  syncPromise = promise;
  return promise;
}

/// Requests a server challenge card for a race. The server verifies that this
/// player owns the selected card before issuing the token.
export async function startRaceChallenge(payload) {
  try {
    await ensurePlayer();
    const data = await apiRequest('/challenges', { method: 'POST', body: payload });
    if (!data || typeof data.challengeId !== 'string' || typeof data.challengeToken !== 'string') {
      const error = new Error('Invalid challenge response');
      error.code = 'BAD_RESPONSE';
      throw error;
    }
    return {
      challengeId: data.challengeId,
      challengeToken: data.challengeToken,
      expiresAt: Number(data.expiresAt) || 0,
      mode: data.mode,
      trackId: data.trackId,
      cardId: data.cardId
    };
  } catch {
    return null;
  }
}

/// Submits the finished race for server-side verification. Network failures
/// are queued in the save and retried by the next sync.
export async function submitRaceResult(challenge, result) {
  if (!challenge || typeof challenge.challengeId !== 'string' || typeof challenge.challengeToken !== 'string') return null;
  try {
    const data = await apiRequest(`/challenges/${encodeURIComponent(challenge.challengeId)}/verify`, {
      method: 'POST',
      body: { challengeToken: challenge.challengeToken, result }
    });
    if (!data || !data.verified) {
      const error = new Error('Challenge not verified');
      error.status = 422;
      throw error;
    }
    return {
      raceResultId: data.raceResultId,
      verified: true,
      rewardEligible: !!data.rewardEligible,
      rewardVault: data.rewardVault ?? null,
      position: data.position ?? null
    };
  } catch (error) {
    const code = error && error.code;
    const statusCode = error && Number(error.status) || 0;
    const retriable = !statusCode || statusCode >= 500 || code === 'OFFLINE' || code === 'TIMEOUT' || code === 'BAD_RESPONSE' || code === 'NO_BACKEND';
    if (retriable) queuePendingCompletion(challenge, result);
    return null;
  }
}

/// Sends an idempotent reward claim. On success the official CardInstance is
/// applied to the local collection and a background sync refreshes supplies.
export async function claimRewardServer(payload) {
  try {
    await ensurePlayer();
    const headers = payload && payload.idempotencyKey
      ? { 'Idempotency-Key': payload.idempotencyKey }
      : {};
    const data = await apiRequest('/rewards/claim', { method: 'POST', body: payload, headers });
    const instance = normalizeServerInstance(data && data.instance);
    if (!instance) {
      const error = new Error('Invalid claim response');
      error.code = 'BAD_RESPONSE';
      error.status = 500;
      throw error;
    }
    applyServerInstance(instance);
    syncBackend({ force: true }).catch(() => {});
    return { ok: true, instance, claim: data.claim ?? null, idempotent: !!data.idempotent };
  } catch (error) {
    const statusCode = error && Number(error.status) || 0;
    const code = error && error.code || 'ERROR';
    const soldOut = code === 'SOLD_OUT' || (statusCode === 409 && /supply cap|sold/i.test(error && error.message || ''));
    const retriable = !statusCode || statusCode >= 500 || code === 'OFFLINE' || code === 'TIMEOUT' || code === 'BAD_RESPONSE' || code === 'NO_BACKEND';
    return {
      ok: false,
      code,
      status: statusCode,
      soldOut,
      retriable,
      message: error && error.message ? error.message : 'Claim failed'
    };
  }
}

function tradeError(error) {
  const code = error && error.code ? error.code : 'ERROR';
  const status = error && Number(error.status) || 0;
  const offline = code === 'OFFLINE' || code === 'TIMEOUT' || code === 'BAD_RESPONSE' || code === 'NO_BACKEND' || !status;
  return {
    ok: false,
    code,
    status,
    offline,
    message: error && error.message ? error.message : 'Trade request failed.'
  };
}

function normalizeTradeOffer(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.code !== 'string') return null;
  const card = normalizeServerInstance(raw.card);
  if (!card) return null;
  return {
    id: typeof raw.id === 'string' ? raw.id : null,
    code: raw.code,
    status: typeof raw.status === 'string' ? raw.status : 'open',
    ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : null,
    ownerName: typeof raw.ownerName === 'string' && raw.ownerName ? raw.ownerName : 'Racer',
    card,
    createdAt: Number(raw.createdAt) || 0,
    updatedAt: Number(raw.updatedAt) || 0
  };
}

/// Creates (or returns) a short-code trade offer for one of this player's
/// official limited-edition card instances.
export async function createTradeOffer(instanceId) {
  try {
    await ensurePlayer();
    const data = await apiRequest('/trades', { method: 'POST', body: { instanceId } });
    const offer = normalizeTradeOffer(data && data.offer);
    if (!offer) {
      const error = new Error('Invalid trade offer response');
      error.code = 'BAD_RESPONSE';
      throw error;
    }
    return { ok: true, offer, existing: !!data.existing };
  } catch (error) {
    return tradeError(error);
  }
}

/// Lists the player's pending sent offers and received offers (codes they have
/// previewed that are still open).
export async function fetchTradeOffers() {
  try {
    await ensurePlayer();
    const data = await apiRequest('/trades', { method: 'GET' });
    const sent = (Array.isArray(data && data.sent) ? data.sent : [])
      .map(normalizeTradeOffer)
      .filter(Boolean);
    const received = (Array.isArray(data && data.received) ? data.received : [])
      .map(normalizeTradeOffer)
      .filter(Boolean);
    return { ok: true, sent, received };
  } catch (error) {
    return { ...tradeError(error), sent: [], received: [] };
  }
}

/// Previews a trade code. The server records the preview so the offer appears
/// in this player's received offers list.
export async function previewTradeCode(code, giveInstanceId) {
  try {
    await ensurePlayer();
    const body = { code };
    if (giveInstanceId) body.giveInstanceId = giveInstanceId;
    const data = await apiRequest('/trades/preview', { method: 'POST', body });
    const offer = normalizeTradeOffer(data && data.offer);
    if (!offer) {
      const error = new Error('Invalid trade preview response');
      error.code = 'BAD_RESPONSE';
      throw error;
    }
    return {
      ok: true,
      offer,
      give: data.give ? normalizeServerInstance(data.give) : null,
      isOwner: !!data.isOwner,
      canAccept: !!data.canAccept && !data.isOwner,
      reason: data.reason ?? null
    };
  } catch (error) {
    return tradeError(error);
  }
}

/// Atomically confirms a trade swap with an idempotency key, applies the
/// received official instance, then refreshes the collection via sync.
export async function acceptTradeOffer({ code, giveInstanceId, idempotencyKey }) {
  try {
    await ensurePlayer();
    const headers = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {};
    const data = await apiRequest('/trades/accept', {
      method: 'POST',
      body: { code, giveInstanceId, idempotencyKey },
      headers
    });
    const instance = normalizeServerInstance(data && data.instance);
    if (!instance) {
      const error = new Error('Invalid trade swap response');
      error.code = 'BAD_RESPONSE';
      error.status = 500;
      throw error;
    }
    removeServerInstance(giveInstanceId);
    applyServerInstance(instance);
    const syncResult = await syncBackend({ force: true });
    return {
      ok: true,
      instance,
      swap: data.swap ?? null,
      idempotent: !!data.idempotent,
      synced: !!(syncResult && syncResult.online)
    };
  } catch (error) {
    return tradeError(error);
  }
}

/// Replaces the local anonymous player token with the one encoded in a
/// recovery code, then runs a full sync so official cards, claims, trophies
/// and records follow the player to this device. Local preview editions stay
/// on the device and keep their Preview Edition marking.
export async function restoreFromRecoveryCode(input) {
  const token = decodeRecoveryCode(input);
  if (!token) return { ok: false, code: 'INVALID_RECOVERY_CODE' };
  const backend = ensureBackendState();
  const changed = backend.playerToken !== token;
  identityEpoch += 1;
  playerReady = false;
  syncPromise = null;
  backend.playerToken = token;
  backend.playerId = null;
  backend.displayName = null;
  backend.designs = {};
  backend.lastSyncAt = null;
  backend.pendingCompletions = [];
  persistSave();
  const result = await syncBackend({ force: true });
  return {
    ok: true,
    changed,
    synced: !!(result && result.online)
  };
}

const LEADERBOARD_TRACK_IDS = new Set([
  'neon-city', 'sakura-valley', 'clockwork-factory', 'candy-wonderland', 'cosmic-highway'
]);
const LEADERBOARD_MODES = new Set(['time-trial', 'drift', 'race']);
const LEADERBOARD_CACHE_LIMIT = 30;

function normalizeLeaderboardEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rank = Math.floor(Number(raw.rank));
  if (!Number.isFinite(rank) || rank < 1 || typeof raw.playerId !== 'string') return null;
  const nullableNumber = (value) => {
    if (value == null || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };
  return {
    rank,
    playerId: raw.playerId.slice(0, 128),
    racerName: typeof raw.racerName === 'string' ? raw.racerName.slice(0, 32) : 'Racer',
    cardId: typeof raw.cardId === 'string' ? raw.cardId.slice(0, 64) : '',
    bestLap: nullableNumber(raw.bestLap),
    totalTime: nullableNumber(raw.totalTime),
    driftScore: nullableNumber(raw.driftScore),
    verifiedAt: nullableNumber(raw.verifiedAt)
  };
}

function normalizeLeaderboardResponse(raw, query) {
  const entries = (Array.isArray(raw?.entries) ? raw.entries : [])
    .map(normalizeLeaderboardEntry)
    .filter(Boolean)
    .slice(0, query.pageSize);
  const total = Math.max(0, Math.floor(Number(raw?.total) || 0));
  const pageCount = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.max(1, Math.min(pageCount, Math.floor(Number(raw?.page) || query.page)));
  const myEntry = normalizeLeaderboardEntry(raw?.myEntry);
  const myRankValue = Math.floor(Number(raw?.myRank));
  return {
    entries,
    total,
    page,
    pageSize: query.pageSize,
    pageCount,
    myRank: Number.isFinite(myRankValue) && myRankValue > 0 ? myRankValue : (myEntry?.rank ?? null),
    myEntry
  };
}

/// Fetches one page of global verified results and keeps a bounded local copy
/// so the same selection can still be browsed offline.
export async function fetchLeaderboards({ trackId, mode, page = 1, pageSize = 50 } = {}) {
  const requestedPage = Math.max(1, Math.floor(Number(page) || 1));
  const safePageSize = Math.max(1, Math.min(50, Math.floor(Number(pageSize) || 50)));
  const query = { trackId, mode, page: requestedPage, pageSize: safePageSize };
  const empty = {
    entries: [], total: 0, page: requestedPage, pageSize: safePageSize,
    pageCount: 1, myRank: null, myEntry: null
  };
  if (!LEADERBOARD_TRACK_IDS.has(trackId) || !LEADERBOARD_MODES.has(mode)) {
    return { ...empty, ok: false, offline: false };
  }

  const backend = ensureBackendState();
  const key = `${trackId}:${mode}:${requestedPage}:${safePageSize}`;
  const saved = backend.leaderboards[key];
  const cached = saved ? normalizeLeaderboardResponse(saved, query) : null;

  try {
    await ensurePlayer();
    const params = new URLSearchParams({
      trackId,
      mode,
      page: String(requestedPage),
      pageSize: String(safePageSize)
    });
    const response = await apiRequest(`/leaderboards?${params.toString()}`);
    if (!response || !Array.isArray(response.entries) || !Number.isFinite(Number(response.total))) {
      throw new Error('Invalid leaderboard response');
    }
    const result = normalizeLeaderboardResponse(response, query);
    backend.leaderboards[key] = { ...result, cachedAt: Date.now() };
    const newest = Object.entries(backend.leaderboards)
      .sort((a, b) => Number(b[1]?.cachedAt || 0) - Number(a[1]?.cachedAt || 0))
      .slice(0, LEADERBOARD_CACHE_LIMIT);
    backend.leaderboards = Object.fromEntries(newest);
    persistSave();
    return { ...result, ok: true, offline: false };
  } catch {
    const offlineResult = cached || empty;
    const myEntry = backend.playerId && offlineResult.myEntry?.playerId === backend.playerId
      ? offlineResult.myEntry
      : null;
    return {
      ...offlineResult,
      myRank: myEntry?.rank ?? null,
      myEntry,
      ok: false,
      offline: true
    };
  }
}

/// Starts the backend sync loop when the game boots and retries when the
/// device comes back online or returns to the foreground.
export function initBackend() {
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      syncBackend({ force: true });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      const backend = ensureBackendState();
      if (status === 'online' && backend.lastSyncAt && Date.now() - backend.lastSyncAt < 60000) return;
      syncBackend({ force: true });
    });
  }
  return syncBackend();
}
