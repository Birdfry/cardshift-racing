// Local collection data for the Collection gallery and race rewards.
//
// Every racer starts with the three starter cards. Official reward cards come
// from the global limited-edition backend and carry origin 'server'; offline
// rewards and legacy saves stay local 'preview' cards. Both live in the local
// IndexedDB save (src/save.js) so the game works offline, while sync treats
// server CardInstances as the source of truth for official cards.

import { CARDS } from './data/cards.js';
import { getSaveData, persistSave } from './save.js';

const STARTER_INSTANCES = [
  {
    cardId: 'strawberry-cloud',
    serial: 7,
    edition: 'Starter Edition',
    acquisition: {
      source: 'Starter Collection',
      note: 'Handed to every new racer at the gate — your first card and a permanent fixture of the starter set.'
    }
  },
  {
    cardId: 'midnight-cat',
    serial: 42,
    edition: 'Starter Edition',
    acquisition: {
      source: 'Starter Collection',
      note: 'Part of the welcome trio every racer receives on arriving at the Neon City circuit.'
    }
  },
  {
    cardId: 'ocean-melody',
    serial: 137,
    edition: 'Starter Edition',
    acquisition: {
      source: 'Starter Collection',
      note: 'One of three starter cards gifted to new racers when they choose their first ride.'
    }
  }
];

// Serial filter buckets. A serial falls in the first bucket whose range holds it.
export const SERIAL_RANGES = [
  { id: '001-010', label: '#001 – #010', min: 1, max: 10 },
  { id: '011-050', label: '#011 – #050', min: 11, max: 50 },
  { id: '051-100', label: '#051 – #100', min: 51, max: 100 },
  { id: '101-250', label: '#101 – #250', min: 101, max: 250 },
  { id: '251-500', label: '#251 – #500', min: 251, max: 500 },
  { id: '501-plus', label: '#501+', min: 501, max: Infinity }
];

const pad3 = (value) => String(value).padStart(3, '0');

/// "007/100" — serial number / total supply.
export function formatSerial(serial, supply) {
  return `${pad3(serial)}/${pad3(supply)}`;
}

function findCard(cardId) {
  return CARDS.find((card) => card.id === cardId) ?? null;
}

export function getDesignSupply(cardId) {
  const card = findCard(cardId);
  const supply = Number(card?.supply);
  return Number.isFinite(supply) && supply > 0 ? Math.floor(supply) : 0;
}

function getServerDesignState(cardId) {
  const backend = getSaveData().backend;
  const designs = backend && typeof backend === 'object' && backend.designs && typeof backend.designs === 'object'
    ? backend.designs
    : null;
  const design = designs ? designs[cardId] : null;
  if (!design || typeof design !== 'object') return null;
  const totalSupply = Math.floor(Number(design.totalSupply));
  if (!Number.isFinite(totalSupply) || totalSupply <= 0) return null;
  const issued = Math.max(0, Math.floor(Number(design.issued) || 0));
  return {
    issued,
    totalSupply,
    full: !!design.full || issued >= totalSupply,
    editionId: typeof design.editionId === 'string' ? design.editionId : null,
    editionLabel: typeof design.editionLabel === 'string' ? design.editionLabel : null
  };
}

// ---------------------------------------------------------- local persistence

function emptyState() {
  return { version: 1, instances: [], progress: { points: 0, races: 0 }, selectedCarId: null };
}

function isStarterSerial(cardId, serial) {
  return STARTER_INSTANCES.some((starter) => starter.cardId === cardId && starter.serial === serial);
}

function sanitizeState(raw) {
  const state = emptyState();
  if (!raw || typeof raw !== 'object') return state;

  if (Array.isArray(raw.instances)) {
    const seen = new Set();
    for (const item of raw.instances) {
      if (!item || typeof item !== 'object') continue;
      const card = findCard(item.cardId);
      if (!card) continue;
      const supply = getDesignSupply(card.id);
      const serial = Math.floor(Number(item.serial));
      if (!Number.isFinite(serial) || serial < 1 || serial > supply) continue;
      const origin = item.origin === 'server' ? 'server' : 'preview';
      if (origin !== 'server' && isStarterSerial(card.id, serial)) continue;
      const key = origin === 'server'
        ? `server:${item.serverId || item.claimId || `${card.id}#${serial}`}`
        : `preview:${card.id}#${serial}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const record = {
        cardId: card.id,
        serial,
        origin,
        source: typeof item.source === 'string' && item.source ? item.source : 'Race reward',
        note: typeof item.note === 'string' ? item.note : '',
        awardedAt: Number.isFinite(item.awardedAt) ? item.awardedAt : Date.now()
      };
      if (origin === 'server') {
        record.serverId = typeof item.serverId === 'string' ? item.serverId : null;
        record.claimId = typeof item.claimId === 'string' ? item.claimId : null;
      } else if (typeof item.pendingClaimKey === 'string' && item.pendingClaimKey) {
        record.pendingClaimKey = item.pendingClaimKey;
      }
      state.instances.push(record);
    }
  }

  const progress = raw.progress;
  if (progress && typeof progress === 'object') {
    state.progress.points = Math.max(0, Math.floor(Number(progress.points) || 0));
    state.progress.races = Math.max(0, Math.floor(Number(progress.races) || 0));
  }

  state.selectedCarId = typeof raw.selectedCarId === 'string' && findCard(raw.selectedCarId)
    ? raw.selectedCarId
    : null;
  return state;
}

let loadedState = null;

function getState() {
  if (loadedState) return loadedState;
  const save = getSaveData();
  const sanitized = sanitizeState(save.collection);
  save.collection = sanitized;
  loadedState = sanitized;
  return loadedState;
}

function saveStored() {
  persistSave();
}

// ------------------------------------------------------------ owned instances

function ownedInstances() {
  const stored = getState();
  const list = [];
  for (const starter of STARTER_INSTANCES) {
    const card = findCard(starter.cardId);
    if (!card) continue;
    list.push({
      cardId: card.id,
      serial: starter.serial,
      supply: getDesignSupply(card.id),
      edition: starter.edition,
      preview: false,
      origin: 'starter',
      serverId: null,
      claimId: null,
      acquisition: starter.acquisition,
      awardedAt: null
    });
  }
  for (const record of stored.instances) {
    const card = findCard(record.cardId);
    if (!card) continue;
    const server = record.origin === 'server';
    list.push({
      cardId: card.id,
      serial: record.serial,
      supply: getDesignSupply(card.id),
      edition: server ? 'Limited Edition' : 'Preview Edition',
      preview: !server,
      origin: server ? 'server' : 'preview',
      serverId: server ? record.serverId ?? null : null,
      claimId: server ? record.claimId ?? null : null,
      acquisition: {
        source: record.source || 'Race reward',
        note: record.note || 'Won as a race reward.'
      },
      awardedAt: record.awardedAt ?? null
    });
  }
  return list;
}

function designCounts(instances) {
  const counts = new Map();
  for (const inst of instances) {
    counts.set(inst.cardId, (counts.get(inst.cardId) ?? 0) + 1);
  }
  return counts;
}

function isCardOwned(cardId) {
  return STARTER_INSTANCES.some((starter) => starter.cardId === cardId) ||
    getState().instances.some((item) => item.cardId === cardId);
}

/// The card designs whose cars the player owns, one per design, in collection
/// order (starter trio first, then award cards in the order they were won).
export function getOwnedCards() {
  const seen = new Set();
  const cards = [];
  for (const inst of ownedInstances()) {
    if (seen.has(inst.cardId)) continue;
    const card = findCard(inst.cardId);
    if (!card) continue;
    seen.add(inst.cardId);
    cards.push(card);
  }
  return cards;
}

/// The car the player picked in the Garage for their next race, or null when
/// nothing has been picked (or the pick is no longer owned).
export function getSelectedCar() {
  const id = getState().selectedCarId;
  if (typeof id !== 'string' || !isCardOwned(id)) return null;
  return id;
}

/// Stores the car picked in the Garage for the next race.
export function setSelectedCar(cardId) {
  if (typeof cardId !== 'string' || !findCard(cardId) || !isCardOwned(cardId)) return false;
  getState().selectedCarId = cardId;
  saveStored();
  return true;
}

/// True once every serial of the design is held locally, i.e. none remain to
/// award. Such designs stay in the gallery catalog for viewing.
export function isDesignFull(cardId) {
  const server = getServerDesignState(cardId);
  if (server) return server.full || server.issued >= server.totalSupply;
  const supply = getDesignSupply(cardId);
  if (supply <= 0) return true;
  const counts = designCounts(ownedInstances());
  return (counts.get(cardId) ?? 0) >= supply;
}

/// The next unused serial for a design as shown in the reward UI: online this
/// is the next official global serial from the server sync; offline it falls
/// back to the next unused local serial above what this device already holds.
export function getNextSerial(cardId, options = {}) {
  const card = findCard(cardId);
  if (!card) return null;
  if (!options.localOnly) {
    const server = getServerDesignState(cardId);
    if (server) {
      const supply = server.totalSupply || getDesignSupply(cardId);
      const serial = server.issued + 1;
      return { serial, supply, full: server.full || serial > supply, server: true };
    }
  }
  const supply = getDesignSupply(cardId);
  let max = 0;
  for (const inst of ownedInstances()) {
    if (inst.cardId === cardId && inst.serial > max) max = inst.serial;
  }
  const serial = max + 1;
  return { serial, supply, full: serial > supply };
}

/// Adds a new local preview-edition instance of a design with the next unused
/// serial. Returns the created collection entry, or null when the design is
/// unknown or at full supply.
export function awardCard(cardId, details = {}) {
  const card = findCard(cardId);
  if (!card) return null;
  const next = getNextSerial(cardId, { localOnly: true });
  if (!next || next.full) return null;

  const source = typeof details.source === 'string' && details.source ? details.source : 'Race reward';
  const note = typeof details.note === 'string' && details.note
    ? details.note
    : 'Won as a race reward on Neon City.';
  const record = {
    cardId: card.id,
    serial: next.serial,
    origin: 'preview',
    source,
    note,
    awardedAt: Date.now()
  };
  if (typeof details.pendingClaimKey === 'string' && details.pendingClaimKey) {
    record.pendingClaimKey = details.pendingClaimKey;
  }
  getState().instances.push(record);
  saveStored();

  return {
    id: `${card.id}-${next.serial}`,
    card,
    owned: true,
    serial: next.serial,
    supply: next.supply,
    serialLabel: formatSerial(next.serial, next.supply),
    edition: 'Preview Edition',
    preview: true,
    origin: 'preview',
    fullSupply: next.serial >= next.supply,
    acquisition: { source, note },
    awardedAt: record.awardedAt
  };
}

/// Applies an official CardInstance returned by the backend claim endpoint.
export function applyServerInstance(instance) {
  if (!instance || typeof instance !== 'object') return null;
  const cardId = typeof instance.cardId === 'string'
    ? instance.cardId
    : (typeof instance.designId === 'string' ? instance.designId : null);
  const card = cardId ? findCard(cardId) : null;
  if (!card) return null;
  const serial = Math.floor(Number(instance.serial));
  if (!Number.isFinite(serial) || serial < 1 || serial > getDesignSupply(card.id)) return null;
  const serverId = typeof instance.id === 'string'
    ? instance.id
    : (typeof instance.serverId === 'string' ? instance.serverId : null);
  const claimId = typeof instance.claimId === 'string' ? instance.claimId : null;
  const record = {
    cardId: card.id,
    serial,
    origin: 'server',
    serverId,
    claimId,
    source: typeof instance.source === 'string' && instance.source ? instance.source : 'Race reward',
    note: typeof instance.note === 'string' ? instance.note : '',
    awardedAt: Number.isFinite(Number(instance.acquiredAt)) ? Number(instance.acquiredAt) : Date.now()
  };
  const state = getState();
  const index = state.instances.findIndex((item) => item && item.origin === 'server' && (
    (serverId && item.serverId === serverId) ||
    (claimId && item.claimId === claimId) ||
    (item.cardId === card.id && item.serial === serial)
  ));
  if (index >= 0) state.instances[index] = record;
  else state.instances.push(record);
  saveStored();
  return record;
}

/// Removes an official server-origin instance by its server id. Used after a
/// trade swap before the follow-up sync confirms the authoritative list.
export function removeServerInstance(serverId) {
  if (typeof serverId !== 'string' || !serverId) return false;
  const state = getState();
  const index = state.instances.findIndex((item) => item && item.origin === 'server'
    && (item.serverId === serverId || item.claimId === serverId));
  if (index < 0) return false;
  state.instances.splice(index, 1);
  saveStored();
  return true;
}

/// Replaces every official server-origin instance with the server's list
/// (source of truth) while keeping local preview cards clearly marked. Local
/// previews that match a server claim idempotency key are reconciled away.
export function syncServerInstances(serverInstances, claims = []) {
  const state = getState();
  const claimedKeys = new Set();
  if (Array.isArray(claims)) {
    for (const claim of claims) {
      if (!claim || typeof claim !== 'object') continue;
      if (typeof claim.idempotencyKey === 'string' && claim.idempotencyKey) claimedKeys.add(claim.idempotencyKey);
    }
  }
  const previews = state.instances.filter((item) => {
    if (!item || item.origin === 'server') return false;
    if (item.pendingClaimKey && claimedKeys.has(item.pendingClaimKey)) return false;
    return true;
  });
  const servers = [];
  const seen = new Set();
  for (const raw of Array.isArray(serverInstances) ? serverInstances : []) {
    if (!raw || typeof raw !== 'object') continue;
    const cardId = typeof raw.cardId === 'string'
      ? raw.cardId
      : (typeof raw.designId === 'string' ? raw.designId : null);
    const card = cardId ? findCard(cardId) : null;
    if (!card) continue;
    const serial = Math.floor(Number(raw.serial));
    if (!Number.isFinite(serial) || serial < 1 || serial > getDesignSupply(card.id)) continue;
    const serverId = typeof raw.id === 'string' ? raw.id : null;
    const claimId = typeof raw.claimId === 'string' ? raw.claimId : null;
    const key = serverId || claimId || `${card.id}#${serial}`;
    if (seen.has(key)) continue;
    seen.add(key);
    servers.push({
      cardId: card.id,
      serial,
      origin: 'server',
      serverId,
      claimId,
      source: typeof raw.source === 'string' && raw.source ? raw.source : 'Race reward',
      note: typeof raw.note === 'string' ? raw.note : '',
      awardedAt: Number.isFinite(Number(raw.acquiredAt)) ? Number(raw.acquiredAt) : Date.now()
    });
  }
  state.instances = [...previews, ...servers];
  saveStored();
  return state.instances;
}

// ------------------------------------------------------------------- progress

export function getProgress() {
  return { ...getState().progress };
}

/// Adds progress points (and a race count) for non-podium finishes.
export function addProgress(points, races = 1) {
  const gained = Math.max(0, Math.floor(Number(points) || 0));
  const counted = Math.max(0, Math.floor(Number(races) || 0));
  const stored = getState();
  stored.progress.points += gained;
  stored.progress.races += counted;
  saveStored();
  return { ...stored.progress };
}

// ------------------------------------------------------------------ collection

/// Every entry the collection screens know about: owned instances first,
/// then any catalog designs that have no owned instance yet, so a design at
/// full supply (or simply not owned) stays viewable in the gallery.
export function getCollectionEntries() {
  const instances = ownedInstances();
  const isFull = (cardId) => isDesignFull(cardId);

  const owned = instances
    .map((inst) => {
      const card = findCard(inst.cardId);
      if (!card) return null;
      return {
        id: `${inst.cardId}-${inst.serial}`,
        card,
        owned: true,
        serial: inst.serial,
        supply: inst.supply,
        serialLabel: formatSerial(inst.serial, inst.supply),
        edition: inst.edition,
        preview: inst.preview,
        origin: inst.origin ?? null,
        serverId: inst.serverId ?? null,
        claimId: inst.claimId ?? null,
        fullSupply: isFull(card.id),
        acquisition: inst.acquisition,
        awardedAt: inst.awardedAt
      };
    })
    .filter(Boolean);

  const ownedIds = new Set(owned.map((entry) => entry.card.id));
  const unowned = CARDS
    .filter((card) => !ownedIds.has(card.id))
    .map((card) => ({
      id: `catalog-${card.id}`,
      card,
      owned: false,
      serial: null,
      supply: null,
      serialLabel: null,
      edition: 'Not owned',
      preview: false,
      origin: null,
      serverId: null,
      claimId: null,
      fullSupply: isFull(card.id),
      acquisition: null
    }));

  return [...owned, ...unowned];
}

export function getSeriesOptions() {
  const seen = [];
  for (const card of CARDS) {
    if (!seen.includes(card.series)) seen.push(card.series);
  }
  return seen;
}

export function getSupplyOptions(entries) {
  const supplies = new Set();
  for (const entry of entries) {
    if (entry.owned && entry.supply) supplies.add(entry.supply);
  }
  return [...supplies].sort((a, b) => a - b);
}

export function getOwnedCount(entries) {
  return entries.filter((entry) => entry.owned).length;
}
