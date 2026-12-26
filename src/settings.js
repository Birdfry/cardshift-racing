// Display preferences and quality presets.
//
// Settings live in the IndexedDB save (src/save.js). Applying a setting
// updates the live document classes, the renderer resolution and the language
// module; scenes read getSettings() when they build to honour the preferences.

import { getSaveData, persistSave } from './save.js';
import { setLang, setDocumentLanguage } from './i18n.js';

const LANGUAGES = ['en', 'zh'];
const QUALITIES = ['low', 'medium', 'high'];

let renderer = null;

function state() {
  const data = getSaveData();
  if (!data.settings || typeof data.settings !== 'object') data.settings = {};
  const s = data.settings;
  if (!LANGUAGES.includes(s.language)) s.language = 'en';
  if (!QUALITIES.includes(s.quality)) s.quality = 'high';
  s.reduceMotion = !!s.reduceMotion;
  s.particles = s.particles !== false;
  return s;
}

function applyDocumentPrefs() {
  const s = state();
  const root = document.documentElement;
  root.classList.toggle('cs-reduce-motion', s.reduceMotion);
  root.classList.toggle('cs-no-particles', !s.particles);
  root.dataset.quality = s.quality;
  setDocumentLanguage(s.language);
}

/// Applies the saved settings at boot and connects the renderer.
export function initSettings(nextRenderer) {
  renderer = nextRenderer;
  const s = state();
  setLang(s.language);
  applyDocumentPrefs();
  applyQuality();
  return s;
}

export function getSettings() {
  return { ...state() };
}

export function getLanguage() {
  return state().language;
}

export function getQuality() {
  return state().quality;
}

/// Pixel-ratio multiplier used by particle builders so lower presets create
/// fewer effect particles.
export function particleScale() {
  const q = state().quality;
  return q === 'low' ? 0.5 : q === 'medium' ? 0.75 : 1;
}

export function applyQuality() {
  const s = state();
  if (renderer) {
    const dpr = window.devicePixelRatio || 1;
    const cap = s.quality === 'low' ? 1 : s.quality === 'medium' ? 1.5 : 2;
    renderer.setPixelRatio(Math.min(dpr, cap));
  }
  const root = document.documentElement;
  root.dataset.quality = s.quality;
  root.classList.toggle('cs-quality-low', s.quality === 'low');
  root.classList.toggle('cs-quality-medium', s.quality === 'medium');
  root.classList.toggle('cs-quality-high', s.quality === 'high');
}

export function setLanguageSetting(language) {
  if (!LANGUAGES.includes(language)) return false;
  state().language = language;
  setLang(language);
  applyDocumentPrefs();
  persistSave();
  return true;
}

export function setQualitySetting(quality) {
  if (!QUALITIES.includes(quality)) return false;
  state().quality = quality;
  applyDocumentPrefs();
  applyQuality();
  persistSave();
  return true;
}

export function setReduceMotion(value) {
  state().reduceMotion = !!value;
  applyDocumentPrefs();
  persistSave();
  return state().reduceMotion;
}

export function setParticles(value) {
  state().particles = !!value;
  applyDocumentPrefs();
  persistSave();
  return state().particles;
}
