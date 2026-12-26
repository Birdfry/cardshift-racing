// Extra play modes: Time Trial records, Drift Challenge scoring targets and
// the multi-race Championship (points, standings and trophy card reward).
//
// Everything a mode remembers between sessions lives in the IndexedDB save
// under `records`, so personal best laps, drift scores and championship
// trophies survive reloads and offline play.

import { getSaveData, persistSave } from './save.js';
import { AI_DRIVERS } from './data/cards.js';

export const TIME_TRIAL_LAPS = 3;
export const DRIFT_DURATION = 60;

// Drift Challenge target thresholds. Reaching one unlocks that rank badge.
export const DRIFT_TARGETS = [
  { id: 'bronze', label: 'Bronze', points: 1500, color: '#e09a5a' },
  { id: 'silver', label: 'Silver', points: 3500, color: '#cfd8ea' },
  { id: 'gold', label: 'Gold', points: 6000, color: '#ffd54a' }
];

// Three-round Championship schedule. Every round is a full six-car race.
export const CHAMPIONSHIP_ROUNDS = [
  { trackId: 'neon-city', laps: 3 },
  { trackId: 'sakura-valley', laps: 3 },
  { trackId: 'cosmic-highway', laps: 3 }
];

// Points awarded to the six finishers of every championship round.
export const CHAMPIONSHIP_POINTS = [10, 8, 6, 5, 4, 3];

export const TROPHY_CARD = {
  id: 'championship-trophy',
  name: 'Championship Trophy Card',
  series: 'Hall of Champions',
  tagline: 'First overall across the Grand Prix series.',
  colors: {
    primary: '#ffd54a',
    secondary: '#fff3c4',
    accent: '#ff9d2e',
    glow: '#ffe58a',
    dark: '#2a1605'
  }
};

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const centis = Math.floor((seconds % 1) * 100);
  return `${mins}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

// ------------------------------------------------------------ save helpers

function freshRecords() {
  return { timeTrial: {}, drift: {}, championship: { active: null, trophies: [] } };
}

function getRecords() {
  const data = getSaveData();
  if (!data.records || typeof data.records !== 'object') data.records = freshRecords();
  const records = data.records;
  if (!records.timeTrial || typeof records.timeTrial !== 'object') records.timeTrial = {};
  if (!records.drift || typeof records.drift !== 'object') records.drift = {};
  if (!records.championship || typeof records.championship !== 'object') {
    records.championship = { active: null, trophies: [] };
  }
  if (!Array.isArray(records.championship.trophies)) records.championship.trophies = [];
  if (records.championship.active === undefined) records.championship.active = null;
  return records;
}

// -------------------------------------------------------------- Time Trial

export function getTimeTrialRecord(trackId) {
  const entry = getRecords().timeTrial[trackId];
  if (!entry || typeof entry !== 'object') return null;
  const bestLap = Number(entry.bestLap);
  const bestTotal = Number(entry.bestTotal);
  if (!Number.isFinite(bestLap) || bestLap <= 0) return null;
  return {
    bestLap,
    bestTotal: Number.isFinite(bestTotal) && bestTotal > 0 ? bestTotal : null,
    cardId: typeof entry.cardId === 'string' ? entry.cardId : null,
    updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : null
  };
}

/// Records a completed Time Trial lap. Returns the updated record and whether
/// it beat the previous personal best for this track.
export function recordTimeTrialLap(trackId, lapTime, cardId) {
  if (!Number.isFinite(lapTime) || lapTime <= 0.5) return null;
  const records = getRecords();
  const previous = getTimeTrialRecord(trackId);
  const isNewBest = !previous || lapTime < previous.bestLap - 0.0005;
  const next = {
    bestLap: isNewBest ? lapTime : previous.bestLap,
    bestTotal: previous?.bestTotal ?? null,
    cardId: isNewBest ? cardId : (previous?.cardId ?? cardId),
    updatedAt: Date.now()
  };
  records.timeTrial[trackId] = next;
  persistSave();
  return { record: { ...next }, isNewBest, previousBest: previous?.bestLap ?? null };
}

/// Records a finished Time Trial run's total time alongside its best lap.
export function recordTimeTrialResult(trackId, totalTime, bestLap, cardId) {
  if (!Number.isFinite(totalTime) || totalTime <= 0) return null;
  const records = getRecords();
  const previous = getTimeTrialRecord(trackId);
  const candidateLap = Number.isFinite(bestLap) && bestLap > 0.5 ? bestLap : previous?.bestLap ?? null;
  if (!candidateLap) return null;
  const lapImproved = !previous || candidateLap < previous.bestLap - 0.0005;
  const totalImproved = !previous || previous.bestTotal == null || totalTime < previous.bestTotal - 0.0005;
  const next = {
    bestLap: lapImproved ? candidateLap : previous.bestLap,
    bestTotal: totalImproved ? totalTime : previous.bestTotal,
    cardId: lapImproved || totalImproved ? cardId : (previous?.cardId ?? cardId),
    updatedAt: Date.now()
  };
  records.timeTrial[trackId] = next;
  persistSave();
  return {
    record: { ...next },
    lapImproved,
    totalImproved,
    previousBestLap: previous?.bestLap ?? null,
    previousBestTotal: previous?.bestTotal ?? null
  };
}

// ---------------------------------------------------------- Drift Challenge

/// Highest target threshold reached by a drift score, or null below Bronze.
export function driftTier(score) {
  let reached = null;
  for (const target of DRIFT_TARGETS) {
    if (score >= target.points) reached = target;
  }
  return reached;
}

export function getDriftRecord(trackId) {
  const entry = getRecords().drift[trackId];
  if (!entry || typeof entry !== 'object') return null;
  const bestScore = Number(entry.bestScore);
  if (!Number.isFinite(bestScore) || bestScore <= 0) return null;
  return {
    bestScore: Math.floor(bestScore),
    bestCombo: Number.isFinite(Number(entry.bestCombo)) ? Math.max(1, Number(entry.bestCombo)) : 1,
    updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : null
  };
}

export function recordDriftScore(trackId, score, bestCombo) {
  const value = Math.max(0, Math.floor(Number(score) || 0));
  if (value <= 0) return null;
  const records = getRecords();
  const previous = getDriftRecord(trackId);
  const isNewBest = !previous || value > previous.bestScore;
  const next = {
    bestScore: isNewBest ? value : previous.bestScore,
    bestCombo: Math.max(isNewBest ? 1 : previous.bestCombo, Math.max(1, Math.floor(Number(bestCombo) || 1))),
    updatedAt: Date.now()
  };
  records.drift[trackId] = next;
  persistSave();
  return { record: { ...next }, isNewBest, previousBest: previous?.bestScore ?? null };
}

// ------------------------------------------------------------ Championship

function initialStandings(cardId) {
  const entries = [
    { id: 'player', isPlayer: true, name: 'YOU', carId: cardId, points: 0, positionSum: 0 }
  ];
  AI_DRIVERS.forEach((driver, i) => {
    entries.push({
      id: `ai-${i}`,
      isPlayer: false,
      name: driver.name,
      carId: driver.carId,
      points: 0,
      positionSum: 0
    });
  });
  return entries;
}

function sanitizeChampionship(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.cardId !== 'string') return null;
  const round = Math.max(
    0,
    Math.min(CHAMPIONSHIP_ROUNDS.length - 1, Math.floor(Number(raw.round) || 0))
  );
  const standings = initialStandings(raw.cardId);
  if (Array.isArray(raw.standings)) {
    for (const entry of standings) {
      const saved = raw.standings.find((item) => item && item.id === entry.id);
      if (!saved) continue;
      entry.points = Math.max(0, Math.floor(Number(saved.points) || 0));
      entry.positionSum = Math.max(0, Math.floor(Number(saved.positionSum) || 0));
    }
  }
  return {
    cardId: raw.cardId,
    round,
    rounds: CHAMPIONSHIP_ROUNDS.map((r) => ({ ...r })),
    standings
  };
}

export function getActiveChampionship() {
  const active = getRecords().championship.active;
  return sanitizeChampionship(active);
}

export function startChampionship(cardId) {
  const state = {
    cardId,
    round: 0,
    rounds: CHAMPIONSHIP_ROUNDS.map((r) => ({ ...r })),
    standings: initialStandings(cardId)
  };
  const records = getRecords();
  records.championship.active = state;
  persistSave();
  return sanitizeChampionship(state);
}

export function abandonChampionship() {
  const records = getRecords();
  records.championship.active = null;
  persistSave();
}

/// Sorted standings, highest points first with the lower finishing-position
/// sum breaking ties.
export function sortedChampionshipStandings(state) {
  if (!state) return [];
  return [...state.standings].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (a.positionSum !== b.positionSum) return a.positionSum - b.positionSum;
    if (a.isPlayer !== b.isPlayer) return a.isPlayer ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/// Applies one finished championship round. `order` is the six driver ids
/// (player/AI) in race finishing order. Persists points and, after the last
/// round, awards the trophy card to an overall winner.
export function applyChampionshipRound(roundIndex, order) {
  const records = getRecords();
  const state = sanitizeChampionship(records.championship.active);
  if (!state) return null;
  const pointsAwarded = {};
  state.standings.forEach((entry) => { pointsAwarded[entry.id] = 0; });
  order.slice(0, CHAMPIONSHIP_POINTS.length).forEach((driverId, i) => {
    const entry = state.standings.find((item) => item.id === driverId);
    if (!entry) return;
    const points = CHAMPIONSHIP_POINTS[i] ?? 0;
    entry.points += points;
    entry.positionSum += i + 1;
    pointsAwarded[driverId] = points;
  });

  const final = roundIndex + 1 >= state.rounds.length;
  let championId = null;
  let trophy = null;
  if (final) {
    const ranked = sortedChampionshipStandings(state);
    championId = ranked[0]?.id ?? null;
    if (championId === 'player') {
      const playerEntry = state.standings.find((entry) => entry.isPlayer);
      trophy = {
        id: `trophy-${Date.now()}`,
        wonAt: Date.now(),
        points: playerEntry?.points ?? 0,
        cardId: state.cardId,
        rounds: state.rounds.map((r) => r.trackId)
      };
      records.championship.trophies.push(trophy);
    }
    records.championship.active = null;
  } else {
    state.round = roundIndex + 1;
    records.championship.active = state;
  }
  persistSave();

  return {
    state,
    pointsAwarded,
    playerPosition: order.indexOf('player') + 1,
    final,
    championId,
    trophy,
    standings: sortedChampionshipStandings(state)
  };
}

export function getTrophyCards() {
  const trophies = getRecords().championship.trophies;
  return [...trophies].sort((a, b) => (b.wonAt ?? 0) - (a.wonAt ?? 0));
}


// ------------------------------------------------------- cloud save records

const CLOUD_RECORD_LIMIT = 32;
const CLOUD_TROPHY_LIMIT = 200;

function sanitizeTrackKey(key) {
  return typeof key === 'string' && /^[a-z0-9-]{1,32}$/i.test(key) ? key : null;
}

function sanitizeCloudTimeTrial(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(raw).slice(0, CLOUD_RECORD_LIMIT)) {
    const trackId = sanitizeTrackKey(key);
    const entry = raw[key];
    if (!trackId || !entry || typeof entry !== 'object') continue;
    const bestLap = Number(entry.bestLap);
    if (!Number.isFinite(bestLap) || bestLap <= 0 || bestLap > 86400) continue;
    const total = Number(entry.bestTotal);
    out[trackId] = {
      bestLap,
      bestTotal: Number.isFinite(total) && total > 0 && total <= 172800 ? total : null,
      cardId: typeof entry.cardId === 'string' ? entry.cardId.slice(0, 64) : null,
      updatedAt: Number.isFinite(Number(entry.updatedAt)) ? Number(entry.updatedAt) : null
    };
  }
  return out;
}

function sanitizeCloudDrift(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(raw).slice(0, CLOUD_RECORD_LIMIT)) {
    const trackId = sanitizeTrackKey(key);
    const entry = raw[key];
    if (!trackId || !entry || typeof entry !== 'object') continue;
    const bestScore = Math.floor(Number(entry.bestScore));
    if (!Number.isFinite(bestScore) || bestScore <= 0 || bestScore > 1000000000) continue;
    const combo = Math.floor(Number(entry.bestCombo));
    out[trackId] = {
      bestScore,
      bestCombo: Number.isFinite(combo) && combo >= 1 ? Math.min(combo, 1000000) : 1,
      updatedAt: Number.isFinite(Number(entry.updatedAt)) ? Number(entry.updatedAt) : null
    };
  }
  return out;
}

function sanitizeCloudTrophies(raw) {
  const seen = new Set();
  const out = [];
  const list = Array.isArray(raw) ? raw.slice(0, CLOUD_TROPHY_LIMIT) : [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const wonAt = Number.isFinite(Number(item.wonAt)) ? Number(item.wonAt) : null;
    const pointsValue = Math.floor(Number(item.points));
    const points = Number.isFinite(pointsValue) ? pointsValue : 0;
    const cardId = typeof item.cardId === 'string' ? item.cardId.slice(0, 64) : null;
    let id = typeof item.id === 'string' && item.id ? item.id.slice(0, 120) : null;
    if (!id) id = `trophy-${wonAt ?? 0}-${cardId ?? 'card'}-${points}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      wonAt,
      points,
      cardId,
      rounds: Array.isArray(item.rounds)
        ? item.rounds.slice(0, 12).filter((round) => typeof round === 'string').map((round) => round.slice(0, 64))
        : []
    });
  }
  return out.sort((a, b) => (b.wonAt ?? 0) - (a.wonAt ?? 0));
}

function sanitizeCloudRecords(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const championship = source.championship && typeof source.championship === 'object'
    ? source.championship
    : {};
  return {
    timeTrial: sanitizeCloudTimeTrial(source.timeTrial),
    drift: sanitizeCloudDrift(source.drift),
    championship: { trophies: sanitizeCloudTrophies(championship.trophies) }
  };
}

function pickBetterTimeTrial(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (b.bestLap < a.bestLap - 0.0005) return b;
  if (a.bestLap < b.bestLap - 0.0005) return a;
  const aTotal = a.bestTotal ?? Infinity;
  const bTotal = b.bestTotal ?? Infinity;
  if (bTotal < aTotal - 0.0005) return b;
  if (aTotal < bTotal - 0.0005) return a;
  return (b.updatedAt ?? 0) > (a.updatedAt ?? 0) ? b : a;
}

function pickBetterDrift(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (b.bestScore !== a.bestScore) return b.bestScore > a.bestScore ? b : a;
  if (b.bestCombo !== a.bestCombo) return b.bestCombo > a.bestCombo ? b : a;
  return (b.updatedAt ?? 0) > (a.updatedAt ?? 0) ? b : a;
}

/// The records worth syncing to the cloud: time-trial bests, drift bests and
/// championship trophies. An in-progress championship stays local.
export function getCloudRecords() {
  return sanitizeCloudRecords(getRecords());
}

/// Best-wise merge of two cloud record sets; nothing better is ever lost.
export function mergeCloudRecords(localRaw, remoteRaw) {
  const local = sanitizeCloudRecords(localRaw);
  const remote = sanitizeCloudRecords(remoteRaw);
  const timeTrial = {};
  const trialKeys = new Set([...Object.keys(local.timeTrial), ...Object.keys(remote.timeTrial)]);
  for (const key of trialKeys) {
    const best = pickBetterTimeTrial(local.timeTrial[key] ?? null, remote.timeTrial[key] ?? null);
    if (best) timeTrial[key] = best;
  }
  const drift = {};
  const driftKeys = new Set([...Object.keys(local.drift), ...Object.keys(remote.drift)]);
  for (const key of driftKeys) {
    const best = pickBetterDrift(local.drift[key] ?? null, remote.drift[key] ?? null);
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

/// Merges records from the cloud into the local save, preserving local bests,
/// the in-progress championship and every local preview card.
export function applyCloudRecords(remoteRaw) {
  const records = getRecords();
  const merged = mergeCloudRecords({
    timeTrial: records.timeTrial,
    drift: records.drift,
    championship: { trophies: records.championship.trophies }
  }, remoteRaw);
  records.timeTrial = merged.timeTrial;
  records.drift = merged.drift;
  records.championship.trophies = merged.championship.trophies;
  persistSave();
  return merged;
}
