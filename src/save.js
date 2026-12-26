// Persistent local save backed by IndexedDB.
//
// One record holds the whole local state: settings, card collection (including
// progress and the Garage car pick) and the selected track. If IndexedDB is
// unavailable the save falls back to localStorage, and a fresh IndexedDB save
// migrates the older per-feature localStorage values written before this file
// existed.

const DB_NAME = 'cardshift-racing';
const DB_VERSION = 1;
const STORE_NAME = 'save';
const RECORD_KEY = 'state';
const FALLBACK_KEY = 'cardshift.save.v2';
const LEGACY_COLLECTION_KEY = 'cardshift.collection.v1';
const LEGACY_TRACK_KEY = 'cardshift.track.v1';

export function defaultSave() {
  return {
    version: 1,
    settings: {
      language: 'en',
      quality: 'high',
      reduceMotion: false,
      particles: true
    },
    collection: {
      version: 1,
      instances: [],
      progress: { points: 0, races: 0 },
      selectedCarId: null
    },
    records: {
      timeTrial: {},
      drift: {},
      championship: {
        active: null,
        trophies: []
      }
    },
    backend: {
      playerToken: null,
      playerId: null,
      displayName: null,
      designs: {},
      lastSyncAt: null,
      pendingCompletions: [],
      leaderboards: {}
    },
    trackId: 'neon-city'
  };
}

let data = null;
let dbPromise = null;
let writeChain = Promise.resolve();

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
  });
}

function readLocalFallback() {
  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLocalFallback(snapshot) {
  try {
    window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(snapshot));
  } catch {
    // Storage can be blocked or full; the in-memory save still works.
  }
}

function mergeDefaults(raw) {
  const base = defaultSave();
  if (!raw || typeof raw !== 'object') return base;
  if (raw.settings && typeof raw.settings === 'object') {
    base.settings = { ...base.settings, ...raw.settings };
  }
  if (raw.collection && typeof raw.collection === 'object') {
    base.collection = {
      version: 1,
      instances: Array.isArray(raw.collection.instances) ? raw.collection.instances : [],
      progress: {
        points: Math.max(0, Math.floor(Number(raw.collection.progress?.points) || 0)),
        races: Math.max(0, Math.floor(Number(raw.collection.progress?.races) || 0))
      },
      selectedCarId: typeof raw.collection.selectedCarId === 'string' ? raw.collection.selectedCarId : null
    };
  }
  if (typeof raw.trackId === 'string') base.trackId = raw.trackId;
  if (raw.records && typeof raw.records === 'object') {
    const records = raw.records;
    const championship = records.championship && typeof records.championship === 'object'
      ? records.championship
      : {};
    base.records = {
      timeTrial: records.timeTrial && typeof records.timeTrial === 'object' ? records.timeTrial : {},
      drift: records.drift && typeof records.drift === 'object' ? records.drift : {},
      championship: {
        active: championship.active && typeof championship.active === 'object' ? championship.active : null,
        trophies: Array.isArray(championship.trophies) ? championship.trophies : []
      }
    };
  }
  if (raw.backend && typeof raw.backend === 'object') {
    const backend = raw.backend;
    base.backend = {
      playerToken: typeof backend.playerToken === 'string' ? backend.playerToken : null,
      playerId: typeof backend.playerId === 'string' ? backend.playerId : null,
      displayName: typeof backend.displayName === 'string' ? backend.displayName : null,
      designs: backend.designs && typeof backend.designs === 'object' && !Array.isArray(backend.designs)
        ? backend.designs
        : {},
      lastSyncAt: Number.isFinite(Number(backend.lastSyncAt)) ? Number(backend.lastSyncAt) : null,
      pendingCompletions: Array.isArray(backend.pendingCompletions)
        ? backend.pendingCompletions.filter((item) => item && typeof item === 'object').slice(0, 20)
        : [],
      leaderboards: backend.leaderboards && typeof backend.leaderboards === 'object' && !Array.isArray(backend.leaderboards)
        ? backend.leaderboards
        : {}
    };
  }
  return base;
}

function migrateLegacy() {
  const base = defaultSave();
  try {
    const raw = window.localStorage.getItem(LEGACY_COLLECTION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        base.collection = {
          version: 1,
          instances: Array.isArray(parsed.instances) ? parsed.instances : [],
          progress: {
            points: Math.max(0, Math.floor(Number(parsed.progress?.points) || 0)),
            races: Math.max(0, Math.floor(Number(parsed.progress?.races) || 0))
          },
          selectedCarId: typeof parsed.selectedCarId === 'string' ? parsed.selectedCarId : null
        };
      }
    }
  } catch {
    // Ignore malformed legacy data.
  }
  try {
    const track = window.localStorage.getItem(LEGACY_TRACK_KEY);
    if (track) base.trackId = track;
  } catch {
    // Ignore storage restrictions.
  }
  return base;
}

function readFromDb(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
  });
}

function writeToDb(snapshot) {
  return dbPromise.then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(snapshot, RECORD_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
  }));
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('IndexedDB timeout')), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}

/// Opens the save (or falls back to localStorage), returning the live state
/// object. Call once at boot before the first scene starts.
export async function initSave() {
  let loaded = null;
  let useDb = false;
  try {
    const db = await withTimeout(openDb(), 2500);
    dbPromise = Promise.resolve(db);
    loaded = await withTimeout(readFromDb(db), 2500);
    useDb = true;
  } catch {
    dbPromise = null;
    loaded = readLocalFallback();
  }

  if (loaded) {
    data = mergeDefaults(loaded);
    if (!useDb) writeLocalFallback(data);
  } else {
    data = migrateLegacy();
    persistSave();
  }
  return data;
}

/// The in-memory save state (loads a synchronous fallback if initSave has not
/// run yet, so every feature can read it safely at any time).
export function getSaveData() {
  if (!data) {
    const loaded = readLocalFallback();
    data = loaded ? mergeDefaults(loaded) : migrateLegacy();
  }
  return data;
}

/// Queues a write of the current save state. Writes are serialized so rapid
/// changes can never land out of order.
export function persistSave() {
  const snapshot = JSON.parse(JSON.stringify(getSaveData()));
  writeChain = writeChain.then(async () => {
    try {
      if (dbPromise) await writeToDb(snapshot);
      else writeLocalFallback(snapshot);
    } catch {
      writeLocalFallback(snapshot);
    }
  });
  return writeChain;
}
