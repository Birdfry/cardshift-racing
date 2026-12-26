// Track roster and the selected circuit for the next race.

import { getSaveData, persistSave } from './save.js';

export const TRACKS = [
  { id: 'neon-city', name: 'Neon City', tagline: 'Night circuit', accent: '#ff4fd8' },
  { id: 'sakura-valley', name: 'Sakura Valley', tagline: 'Blossom pass', accent: '#ff86ad' },
  { id: 'clockwork-factory', name: 'Clockwork Factory', tagline: 'Brass works', accent: '#ffb347' },
  { id: 'candy-wonderland', name: 'Candy Wonderland', tagline: 'Dessert dream', accent: '#ff9bd2' },
  { id: 'cosmic-highway', name: 'Cosmic Highway', tagline: 'Star lane', accent: '#7de8ff' }
];

function findTrack(id) {
  return TRACKS.find((track) => track.id === id) ?? null;
}

export function getTrackMeta(id) {
  return findTrack(id) ?? TRACKS[0];
}

export function getSelectedTrackId() {
  const id = getSaveData().trackId;
  return findTrack(id) ? id : TRACKS[0].id;
}

export function setSelectedTrackId(id) {
  if (!findTrack(id)) return false;
  getSaveData().trackId = id;
  persistSave();
  return true;
}
