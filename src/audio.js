// Tiny synthesized audio layer: engine tone, boost whoosh, countdown beeps and
// a light music bed. Everything is generated with Web Audio oscillators so the
// game ships with no audio files. All calls are safe if AudioContext is
// unavailable; it is simply silent.

let ctx = null;
let master = null;
let muted = false;
let engineOsc = null;
let engineGain = null;
let engineFilter = null;

function ensure() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  try {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    return true;
  } catch {
    ctx = null;
    return false;
  }
}

export function unlockAudio() {
  if (!ensure()) return;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}

export function setMuted(value) {
  muted = value;
  if (master) master.gain.value = muted ? 0 : 0.5;
}

export function isMuted() {
  return muted;
}

export function startEngine() {
  if (!ensure() || engineOsc) return;
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  engineOsc.frequency.value = 60;
  engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = 300;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(engineFilter);
  engineFilter.connect(engineGain);
  engineGain.connect(master);
  engineOsc.start();
}

/// speed01 is 0..1, boosting adds a brighter edge.
export function updateEngine(speed01, boosting) {
  if (!engineOsc) return;
  const target = 55 + speed01 * 150 + (boosting ? 40 : 0);
  engineOsc.frequency.setTargetAtTime(target, ctx.currentTime, 0.06);
  engineFilter.frequency.setTargetAtTime(220 + speed01 * 900 + (boosting ? 700 : 0), ctx.currentTime, 0.08);
  engineGain.gain.setTargetAtTime(0.045 + speed01 * 0.075 + (boosting ? 0.03 : 0), ctx.currentTime, 0.08);
}

export function stopEngine() {
  if (!engineOsc) return;
  try {
    engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    engineOsc.stop(ctx.currentTime + 0.25);
  } catch {}
  engineOsc = null;
  engineGain = null;
  engineFilter = null;
}

function blip(freq, duration, type = 'sine', volume = 0.2, slideTo = null) {
  if (!ensure()) return;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + duration);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
  osc.connect(gain);
  gain.connect(master);
  osc.start();
  osc.stop(ctx.currentTime + duration + 0.03);
}

export function sfxClick() { blip(520, 0.07, 'triangle', 0.14, 720); }
export function sfxSelect() { blip(440, 0.1, 'triangle', 0.16, 880); }
export function sfxCountdown() { blip(440, 0.16, 'square', 0.12); }
export function sfxGo() { blip(880, 0.4, 'square', 0.16, 1320); }
export function sfxBoost() { blip(260, 0.35, 'sawtooth', 0.14, 900); }
export function sfxBump() { blip(110, 0.12, 'square', 0.18, 60); }
export function sfxLap() { blip(660, 0.12, 'triangle', 0.18, 990); setTimeout(() => blip(990, 0.16, 'triangle', 0.16, 1320), 100); }
export function sfxFinish() {
  [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => blip(f, 0.3, 'triangle', 0.18), i * 110));
}
export function sfxTransform() {
  blip(180, 1.6, 'sawtooth', 0.09, 720);
  blip(360, 1.6, 'sine', 0.07, 1440);
}

// A small looping arpeggio bed for the menu and transformation screens. It is
// stepped from the scene's own update(dt) — never from a timer of its own.
const MUSIC_NOTES = [220, 261.63, 329.63, 392, 329.63, 261.63, 246.94, 293.66, 369.99, 440, 369.99, 293.66];
const MUSIC_STEP = 0.28;
let musicRunning = false;
let musicClock = 0;
let musicStep = 0;

export function startMusic() {
  musicRunning = true;
  musicClock = 0;
}

export function stopMusic() {
  musicRunning = false;
}

export function updateMusic(dt) {
  if (!musicRunning || !ensure() || muted) return;
  if (ctx.state === 'suspended') return;
  musicClock -= dt;
  if (musicClock > 0) return;
  musicClock += MUSIC_STEP;

  const note = MUSIC_NOTES[musicStep % MUSIC_NOTES.length];
  musicStep++;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = note;
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.045, ctx.currentTime + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.42);
  osc.connect(gain);
  gain.connect(master);
  osc.start();
  osc.stop(ctx.currentTime + 0.5);
}

// Per-circuit race music beds. Each track has its own scale, tempo, wave
// shapes and bass; like the menu bed they are stepped from the race's own
// update(dt), never from a timer.
const TRACK_MUSIC = {
  'sakura-valley': {
    step: 0.34,
    type: 'triangle',
    volume: 0.05,
    notes: [293.66, 329.63, 392, 440, 587.33, 440, 392, 329.63, 261.63, 329.63, 392, 523.25, 587.33, 523.25, 392, 329.63],
    harmonyEvery: 2,
    harmonyRatio: 1.5,
    bassEvery: 8,
    bassType: 'sine',
    bassVolume: 0.03,
    bassNotes: [146.83, 130.81]
  },
  'clockwork-factory': {
    step: 0.21,
    type: 'square',
    volume: 0.032,
    notes: [220, 261.63, 311.13, 233.08, 220, 174.61, 233.08, 261.63, 196, 233.08, 293.66, 220, 174.61, 220, 261.63, 311.13],
    harmonyEvery: 0,
    harmonyRatio: 1,
    bassEvery: 2,
    bassType: 'sawtooth',
    bassVolume: 0.035,
    bassNotes: [110, 110, 98, 110, 87.31, 110, 98, 110],
    tickEvery: 4,
    tickFreq: 1568
  },
  'candy-wonderland': {
    step: 0.23,
    type: 'triangle',
    volume: 0.048,
    notes: [523.25, 659.25, 783.99, 659.25, 587.33, 783.99, 880, 783.99, 523.25, 659.25, 880, 1046.5, 880, 783.99, 659.25, 587.33],
    harmonyEvery: 2,
    harmonyRatio: 2,
    bassEvery: 4,
    bassType: 'triangle',
    bassVolume: 0.032,
    bassNotes: [130.81, 146.83, 164.81, 130.81]
  },
  'cosmic-highway': {
    step: 0.3,
    type: 'triangle',
    volume: 0.045,
    notes: [220, 329.63, 440, 523.25, 659.25, 523.25, 440, 329.63, 196, 293.66, 392, 493.88, 587.33, 493.88, 392, 293.66],
    harmonyEvery: 4,
    harmonyRatio: 2,
    bassEvery: 4,
    bassType: 'sawtooth',
    bassVolume: 0.03,
    bassNotes: [110, 98, 87.31, 82.41]
  }
};

let trackMusicRunning = false;
let trackMusicId = null;
let trackMusicClock = 0;
let trackMusicStep = 0;

export function startTrackMusic(trackId) {
  if (!TRACK_MUSIC[trackId]) {
    stopTrackMusic();
    return;
  }
  trackMusicRunning = true;
  trackMusicId = trackId;
  trackMusicClock = 0;
  trackMusicStep = 0;
}

export function stopTrackMusic() {
  trackMusicRunning = false;
  trackMusicId = null;
}

function playTone(freq, duration, type, volume) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
  osc.connect(gain);
  gain.connect(master);
  osc.start();
  osc.stop(ctx.currentTime + duration + 0.04);
}

export function updateTrackMusic(dt) {
  if (!trackMusicRunning || !trackMusicId || !ensure() || muted) return;
  if (ctx.state === 'suspended') return;
  const cfg = TRACK_MUSIC[trackMusicId];
  if (!cfg) return;
  trackMusicClock -= dt;
  if (trackMusicClock > 0) return;
  trackMusicClock += cfg.step;

  const step = trackMusicStep++;
  const note = cfg.notes[step % cfg.notes.length];
  playTone(note, cfg.step * 1.5, cfg.type, cfg.volume);
  if (cfg.harmonyEvery && step % cfg.harmonyEvery === 0) {
    playTone(note * cfg.harmonyRatio, cfg.step * 1.2, 'sine', cfg.volume * 0.45);
  }
  if (cfg.bassEvery && step % cfg.bassEvery === 0) {
    const idx = Math.floor(step / cfg.bassEvery) % cfg.bassNotes.length;
    playTone(cfg.bassNotes[idx], cfg.step * 3.2, cfg.bassType, cfg.bassVolume);
  }
  if (cfg.tickEvery && step % cfg.tickEvery === 0) {
    playTone(cfg.tickFreq, 0.035, 'square', 0.018);
  }
}

