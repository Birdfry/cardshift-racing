// The race: 6 cars (player + 5 rule-based AI) on the chosen circuit for 3 laps.
//
// Arcade physics written by hand: a scalar forward speed and a steering angle
// rather than a rigid-body solver. Collisions are light and positional — cars
// push apart and scrub a little speed instead of bouncing like billiard balls.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { STARTER_CARDS, AI_DRIVERS, CARDS, cardById } from '../data/cards.js';
import { cardFrontDataURL } from '../cardsvg.js';
import {
  awardCard, addProgress, formatSerial, getNextSerial, getDesignSupply
} from '../collection.js';
import {
  startRaceChallenge, submitRaceResult, claimRewardServer
} from '../backend.js';
import { getRewards, progressFor, rewardPoolFor } from '../rewards.js';
import { createTrack } from '../track.js';
import { getSelectedTrackId, getTrackMeta } from '../tracks.js';
import { getSettings, particleScale } from '../settings.js';
import { t, ordinalLabel, placeTitle, placeRewardLabel } from '../i18n.js';
import { createCarFactory } from '../cars.js';
import { clearHUD } from '../hud.js';
import { haptic } from '../haptics.js';
import { iconDataURI } from '../icons.js';
import {
  unlockAudio, startEngine, updateEngine, stopEngine,
  sfxCountdown, sfxGo, sfxBoost, sfxBump, sfxLap, sfxFinish, sfxClick, sfxSelect, isMuted, setMuted,
  startTrackMusic, stopTrackMusic, updateTrackMusic
} from '../audio.js';
import { ParticlePool, hexToRgb, makeGlowTexture, makeTrailTexture } from '../fx.js';
import {
  TIME_TRIAL_LAPS, DRIFT_DURATION, DRIFT_TARGETS,
  formatTime, getTimeTrialRecord, recordTimeTrialLap, recordTimeTrialResult,
  getDriftRecord, recordDriftScore, driftTier, getActiveChampionship, startChampionship,
  applyChampionshipRound
} from '../modes.js';
import { trophyCardHTML } from '../trophycard.js';
import { updatePadMenu, getGamepadSnapshot, isGamepadConnected, resetPadMenuFocus } from '../gamepad.js';
import { CardSelectScene } from './CardSelectScene.js';
import { TitleScene } from './TitleScene.js';

const BOOST_MULTIPLIER = 1.36;
const BOOST_DRAIN = 0.30;
const BOOST_RECHARGE = 0.03;
const DRIFT_RECHARGE = 0.20;
const CAR_COLLISION_DIST = 2.75;

export class RaceScene extends Scene {
  constructor(game, params = {}) {
    super(game);
    this.cardId = params.cardId ?? STARTER_CARDS[0].id;
    this.card = cardById(this.cardId);
    this.mode = params.mode === 'time-trial' || params.mode === 'drift' || params.mode === 'championship'
      ? params.mode
      : 'race';
    this.trackId = params.trackId ?? getSelectedTrackId();
    this.freshChampionship = !!params.fresh;
    this.roundParam = Number.isInteger(params.round) ? params.round : null;
  }

  create() {
    unlockAudio();
    this.prefs = getSettings();
    this.particlesOn = this.prefs.particles;
    this.isTimeTrial = this.mode === 'time-trial';
    this.isDrift = this.mode === 'drift';
    this.isChampionship = this.mode === 'championship';
    this.isSolo = this.isTimeTrial || this.isDrift;

    if (this.isChampionship) {
      let championship = this.freshChampionship ? null : getActiveChampionship();
      if (!championship) championship = startChampionship(this.cardId);
      this.championship = championship;
      const rounds = championship.rounds;
      const requested = this.roundParam != null ? this.roundParam : championship.round;
      this.roundIndex = Math.max(0, Math.min(rounds.length - 1, requested));
      this.championshipRound = rounds[this.roundIndex];
      this.trackId = this.championshipRound.trackId;
      this.cardId = championship.cardId;
      this.card = cardById(this.cardId);
      this.totalLaps = this.championshipRound.laps ?? 3;
    } else if (this.isTimeTrial) {
      this.totalLaps = TIME_TRIAL_LAPS;
    } else if (this.isDrift) {
      this.totalLaps = 3;
    } else {
      this.totalLaps = 3;
    }

    const trackMeta = getTrackMeta(this.trackId);
    this.trackId = trackMeta.id;
    this.track = createTrack(this.trackId);
    this.track.setParticlesEnabled(this.particlesOn);
    this.trackName = t(this.track.name);
    const theme = this.track.theme;

    this.root.background = new THREE.Color(theme.background);
    this.root.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);

    this.root.add(new THREE.AmbientLight(theme.ambient.color, theme.ambient.intensity));
    const key = new THREE.DirectionalLight(theme.key.color, theme.key.intensity);
    key.position.set(theme.key.position[0], theme.key.position[1], theme.key.position[2]);
    this.root.add(key);
    const rim = new THREE.DirectionalLight(theme.rim.color, theme.rim.intensity);
    rim.position.set(theme.rim.position[0], theme.rim.position[1], theme.rim.position[2]);
    this.root.add(rim);

    this.root.add(this.track.group);
    this.trackLength = this.track.length;

    this.carFactory = createCarFactory();

    // --- state
    this.phase = 'countdown'; // countdown | racing | finished | results
    this.countdownTime = 3.0;
    this.lastCountdownNumber = null;
    this.raceTime = 0;
    this.finishOrder = [];
    this.playerFinished = false;
    this.playerFinishTime = 0;
    this.playerFinishPosition = 0;
    this.finishTime = 0;
    this.resultsLockedAt = -1;
    this.bumpCooldown = 0;
    this.resultsShown = false;
    this.rewardClaimed = false;
    this.progressAwarded = false;
    this.championshipResult = null;
    this.timeTrialResult = null;
    this.serverChallenge = null;
    this.serverChallengePromise = null;
    this.serverResult = null;
    this.serverResultPromise = null;
    this.rewardClaimInFlight = false;
    this.lastPadConnected = null;
    this.timeTrialState = this.isTimeTrial
      ? { initialRecord: getTimeTrialRecord(this.trackId), newBestLap: false }
      : null;
    this.driftState = this.isDrift
      ? {
          score: 0,
          combo: 1,
          streak: 0,
          comboGrace: 0,
          bestCombo: 1,
          initialRecord: getDriftRecord(this.trackId),
          result: null
        }
      : null;
    this.hudBestLap = this.timeTrialState?.initialRecord?.bestLap ?? Infinity;
    this.playerGlowRgb = hexToRgb(this.card.colors.glow);
    this.aiGlowRgb = hexToRgb('#b8a6ff');
    this.aiTarget = new THREE.Vector3();

    this.buildCars();
    this.buildEffects();
    this.buildTouchControls();
    this.buildHUD();
    this.bindKeys();

    // Ranked modes request a server challenge before the run; offline play
    // stays available and results simply remain local until the backend exists.
    if (['race', 'time-trial', 'drift'].includes(this.mode)) {
      this.serverChallengePromise = startRaceChallenge({
        mode: this.mode,
        trackId: this.trackId,
        cardId: this.cardId
      }).then((challenge) => {
        this.serverChallenge = challenge;
        return challenge;
      }).catch(() => null);
    }

    // camera
    this.camera = this.game.camera;
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.snapCamera = true;

    startEngine();
    startTrackMusic(this.trackId);
  }

  // ------------------------------------------------------------------ cars

  buildCars() {
    this.cars = [];

    // Regular races and Championships start the player 4th on the grid
    // (slot index 3 of 6); Time Trial and Drift Challenge run solo.
    const gridOrder = this.isSolo
      ? [{ isPlayer: true }]
      : [
          { isPlayer: false, driverIndex: 0 },
          { isPlayer: false, driverIndex: 1 },
          { isPlayer: false, driverIndex: 2 },
          { isPlayer: true },
          { isPlayer: false, driverIndex: 3 },
          { isPlayer: false, driverIndex: 4 }
        ];

    gridOrder.forEach((slot, slotIndex) => {
      const isPlayer = !!slot.isPlayer;
      const driver = isPlayer ? null : AI_DRIVERS[slot.driverIndex];
      const card = isPlayer ? this.card : cardById(driver.carId);

      const mesh = this.carFactory.build(card.id);
      // Heading first, then slope pitch and body lean in the car's own frame.
      mesh.rotation.order = 'YXZ';
      this.root.add(mesh);

      // Staggered 2-wide grid, all just behind the start line. Solo modes
      // start centred just behind the line so lap timing stays clean.
      const row = Math.floor(slotIndex / 2);
      const side = slotIndex % 2 === 0 ? 1 : -1;
      const backDistance = this.isSolo ? 5.5 : 6 + row * 7.5;
      const lateral = this.isSolo ? 0 : side * 4.0;
      const startDistance = this.trackLength - backDistance;
      const startPos = this.track.pointAtDistance(startDistance, lateral);
      const startSample = this.track.tangentAtDistance(startDistance);

      const car = {
        isPlayer,
        driverIndex: isPlayer ? -1 : slot.driverIndex,
        name: isPlayer ? 'YOU' : driver.name,
        cardId: card.id,
        mesh,
        wheels: mesh.userData.wheels ?? [],
        // physics
        x: startPos.x,
        y: startPos.y ?? 0,
        z: startPos.z,
        heading: Math.atan2(startSample.tx, startSample.tz),
        pitch: Math.atan(startSample.ty ?? 0),
        speed: 0,
        steer: 0,
        steerInput: 0,
        driftAmount: 0,
        drifting: false,
        boosting: false,
        offTrack: false,
        boost: isPlayer ? 0.55 : 0.0,
        // stats (the player uses the card's own numbers)
        topSpeed: isPlayer ? card.stats.topSpeed : driver.topSpeed,
        accel: isPlayer ? card.stats.accel : driver.accel,
        handling: isPlayer ? card.stats.handling : driver.handling,
        stability: isPlayer ? card.stats.stability : driver.stability,
        boostPower: isPlayer ? card.stats.boost : 0.55,
        // AI
        laneBias: isPlayer ? 0 : driver.laneBias,
        pace: isPlayer ? 1 : driver.pace,
        // progress
        hint: -1,
        lateral: 0,
        trackDistance: startDistance,
        lap: 1,
        lapsDone: 0,
        lapTimes: [],
        lapStartTime: 0,
        bestLap: Infinity,
        progress: startDistance,
        finished: false,
        finishTime: 0,
        finishPosition: 0,
        rank: slotIndex + 1,
        wheelSpin: 0,
        driftTrailAccum: 0
      };

      // initialise the progress hint from the real position
      const info = this.track.nearest(car.x, car.z, -1);
      car.hint = info.index;
      car.lateral = info.lateral;
      car.trackDistance = ((info.distance % this.trackLength) + this.trackLength) % this.trackLength;
      // Signed distance from the start line: negative while still on the grid
      // behind the line, so the first crossing moves it smoothly past zero.
      car.progress = car.trackDistance - this.trackLength;
      car.mesh.position.set(car.x, car.y, car.z);
      car.mesh.rotation.y = car.heading;
      car.mesh.rotation.x = -car.pitch;
      this.cars.push(car);
    });

    this.player = this.cars.find((c) => c.isPlayer);

    // Grid ranks at the start: slot 0 is pole, so rank = slot index + 1.
    this.cars.forEach((car, i) => { car.rank = i + 1; });
  }

  // --------------------------------------------------------------- effects

  buildEffects() {
    const density = particleScale();
    this.particles = new ParticlePool(Math.max(80, Math.round(240 * density)), { size: 0.38 });
    this.particles.points.visible = this.particlesOn;
    this.root.add(this.particles.points);

    // Each car trails its card's own effect: petals, cloud puffs, gears, paper
    // folds, neon shards or bubbles, tinted in that card's colours.
    for (const car of this.cars) {
      const card = cardById(car.cardId);
      const trail = card.trail ?? { style: 'cloud', color: card.colors.glow, accent: card.colors.primary, dust: card.colors.glow };
      const pool = new ParticlePool(Math.max(50, Math.round(150 * density)), { size: 0.6, texture: makeTrailTexture(trail.style) });
      pool.points.frustumCulled = false;
      pool.points.visible = this.particlesOn;
      this.root.add(pool.points);
      car.trailPool = pool;
      car.trailRgb = hexToRgb(trail.color);
      car.trailAccentRgb = hexToRgb(trail.accent);
      car.trailDustRgb = hexToRgb(trail.dust);
    }

    // One soft blob shadow per car, laid flat in the ground plane.
    const shadowMat = new THREE.MeshBasicMaterial({
      map: makeGlowTexture(), color: 0x000000, transparent: true, opacity: 0.55,
      depthWrite: false, toneMapped: false
    });
    this.shadows = [];
    const shadowGeo = new THREE.PlaneGeometry(3.4, 5.2);
    shadowGeo.rotateX(-Math.PI / 2);
    for (const car of this.cars) {
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.position.set(car.x, (car.y ?? 0) + 0.05, car.z);
      shadow.rotation.y = car.heading;
      this.root.add(shadow);
      this.shadows.push(shadow);
    }

    // A start-line marker strip across the road for the lap counter to key on.
    this.countdownHideTimer = 0;
    this.finishBannerTimer = 0;
  }

  // ------------------------------------------------------------------- HUD

  buildHUD() {
    const hud = document.getElementById('hud');
    hud.classList.add('cs-racing-hud');

    const root = document.createElement('div');
    root.className = 'cs-screen cs-race-hud';

    const modePill = this.isChampionship
      ? `<div class="cs-hud-mode-pill">${t('ROUND')} ${this.roundIndex + 1}/${this.championship.rounds.length} · ${this.trackName}</div>`
      : this.isTimeTrial
        ? `<div class="cs-hud-mode-pill">${t('Time Trial')}</div>`
        : this.isDrift
          ? `<div class="cs-hud-mode-pill">${t('Drift Challenge')}</div>`
          : '';
    const topChips = this.isDrift
      ? `<div class="cs-hud-chip cs-hud-score">
            <span class="cs-chip-label">${t('SCORE')}</span>
            <strong class="cs-score-value">0</strong>
          </div>
          <div class="cs-hud-chip cs-hud-combo">
            <span class="cs-chip-label">${t('COMBO')}</span>
            <strong class="cs-combo-value">×1</strong>
          </div>
          <div class="cs-hud-chip cs-hud-time">
            <span class="cs-chip-label">${t('TIME')}</span>
            <strong class="cs-time-value">${formatTime(DRIFT_DURATION)}</strong>
          </div>`
      : this.isTimeTrial
        ? `<div class="cs-hud-chip cs-hud-lap">
            <span class="cs-chip-label">${t('LAP')}</span>
            <strong class="cs-lap-value">1<em>/${this.totalLaps}</em></strong>
          </div>
          <div class="cs-hud-chip cs-hud-best">
            <span class="cs-chip-label">${t('BEST')}</span>
            <strong class="cs-best-value">--:--.--</strong>
          </div>
          <div class="cs-hud-chip cs-hud-time">
            <span class="cs-chip-label">${t('TIME')}</span>
            <strong class="cs-time-value">0:00.00</strong>
          </div>`
        : `<div class="cs-hud-chip cs-hud-lap">
            <span class="cs-chip-label">${t('LAP')}</span>
            <strong class="cs-lap-value">1<em>/${this.totalLaps}</em></strong>
          </div>
          <div class="cs-hud-chip cs-hud-pos">
            <span class="cs-chip-label">${t('POS')}</span>
            <strong class="cs-pos-value">4<em>/6</em></strong>
          </div>
          <div class="cs-hud-chip cs-hud-time">
            <span class="cs-chip-label">${t('TIME')}</span>
            <strong class="cs-time-value">0:00.00</strong>
          </div>`;
    const driftTargets = this.isDrift
      ? `<div class="cs-drift-targets" aria-label="${t('Target thresholds')}">
          ${DRIFT_TARGETS.map((target) => (
            `<span class="cs-drift-hud-target" data-drift-target="${target.id}" style="--target-color:${target.color}"><em>${t(target.label)}</em><b>${target.points.toLocaleString('en-US')}</b></span>`
          )).join('')}
        </div>`
      : '';

    root.innerHTML = `
      <div class="cs-hud-left">
        ${modePill}
        <div class="cs-hud-top">${topChips}</div>
        <span class="cs-pad-indicator cs-hud-pad" data-pad-indicator hidden role="status" aria-label="${t('Controller connected')}">
          <span class="cs-pad-icon" data-icon="gamepad-2"></span>
        </span>

        <div class="cs-hud-speedo">
          <div class="cs-speed-value"><strong>0</strong><span>km/h</span></div>
          <div class="cs-boost-row">
            <span class="cs-chip-label">BOOST</span>
            <div class="cs-boost-meter"><i></i></div>
          </div>
          <div class="cs-offtrack" hidden>OFF TRACK &middot; SLOWED</div>
        </div>
        ${driftTargets}
      </div>

      <div class="cs-hud-right">
        <div class="cs-hud-topright">
          <button class="cs-icon-btn cs-mute-btn" data-action="mute" aria-label="Toggle sound"></button>
          <button class="cs-icon-btn cs-pause-btn" data-action="pause" aria-label="Pause"></button>
        </div>
        <div class="cs-hud-minimap">
          <canvas width="220" height="220"></canvas>
        </div>
      </div>

      <div class="cs-countdown" hidden><span></span></div>

      <div class="cs-pause-overlay" hidden>
        <div class="cs-pause-card">
          <div class="cs-eyebrow">RACE PAUSED</div>
          <h2>Paused</h2>
          <div class="cs-pause-actions">
            <button class="cs-primary-btn" data-action="resume"><span>Resume</span></button>
            <button class="cs-ghost-btn" data-action="restart"><span>Restart race</span></button>
            <button class="cs-ghost-btn" data-action="garage"><span>${this.isChampionship ? t('Home') : t('Change card')}</span></button>
          </div>
        </div>
      </div>

      <div class="cs-results" hidden>
        <div class="cs-results-card"></div>
      </div>

      <div class="cs-key-hints" hidden>
        <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrows drive</span>
        <span><kbd>Shift</kbd> drift</span>
        <span><kbd>Space</kbd> boost</span>
        <span><kbd>P</kbd> pause</span>
      </div>

      <div class="cs-touch-controls" hidden>
        <div class="cs-steering-wheel" data-steering-wheel role="group" aria-label="${t('Steering wheel: drag right to steer right, left to steer left')}">
          <div class="cs-wheel-rotor" data-wheel-rotor>
            <span class="cs-wheel-icon" data-icon="steering-wheel" aria-hidden="true"></span>
          </div>
        </div>
        <div class="cs-right-controls">
          <div class="cs-skill-pad">
            <button class="cs-touch-btn cs-skill-btn cs-skill-drift" type="button" aria-label="${t('Drift')}">
              <span class="cs-skill-icon" data-icon="wind" aria-hidden="true"></span>
              <em>${t('Drift')}</em>
            </button>
            <button class="cs-touch-btn cs-skill-btn cs-skill-boost" type="button" aria-label="${t('Boost')}">
              <span class="cs-skill-icon" data-icon="zap" aria-hidden="true"></span>
              <em>${t('Boost')}</em>
            </button>
          </div>
          <div class="cs-drive-pad">
            <button class="cs-touch-btn cs-drive-btn cs-drive-brake" type="button" aria-label="${t('Brake')}">
              <span class="cs-skill-icon" data-icon="circle-stop" aria-hidden="true"></span>
              <em>${t('Brake')}</em>
            </button>
            <button class="cs-touch-btn cs-drive-btn cs-drive-throttle" type="button" aria-label="${t('Accelerate')}">
              <span class="cs-skill-icon" data-icon="arrow-up" aria-hidden="true"></span>
              <em>${t('Throttle')}</em>
            </button>
          </div>
        </div>
      </div>
    `;
    hud.appendChild(root);
    this.hudRoot = root;
    this.hudEl = hud;

    // icons
    for (const node of root.querySelectorAll('.cs-touch-controls [data-icon]')) {
      const uri = iconDataURI(node.dataset.icon, '#ffffff');
      if (uri) node.style.backgroundImage = `url("${uri}")`;
    }
    const muteBtn = root.querySelector('.cs-mute-btn');
    const pauseBtn = root.querySelector('.cs-pause-btn');
    const setIcon = (btn, icon) => {
      const uri = iconDataURI(icon, '#ffffff');
      if (uri) btn.style.backgroundImage = `url("${uri}")`;
    };
    setIcon(muteBtn, isMuted() ? 'volume-x' : 'volume-2');
    setIcon(pauseBtn, 'pause');

    this.padIndicator = root.querySelector('[data-pad-indicator]');
    if (this.padIndicator) {
      const padIcon = this.padIndicator.querySelector('.cs-pad-icon');
      const padUri = iconDataURI('gamepad-2', '#5fe6ff');
      if (padIcon && padUri) padIcon.style.backgroundImage = `url("${padUri}")`;
    }

    this.lapValue = root.querySelector('.cs-lap-value');
    this.posValue = root.querySelector('.cs-pos-value');
    this.timeValue = root.querySelector('.cs-time-value');
    this.bestValue = root.querySelector('.cs-best-value');
    this.scoreValue = root.querySelector('.cs-score-value');
    this.comboValue = root.querySelector('.cs-combo-value');
    this.driftTargetEls = root.querySelectorAll('[data-drift-target]');
    this.speedValue = root.querySelector('.cs-speed-value strong');
    this.boostFill = root.querySelector('.cs-boost-meter i');
    this.offTrackEl = root.querySelector('.cs-offtrack');
    this.minimapCanvas = root.querySelector('.cs-hud-minimap canvas');
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.countdownEl = root.querySelector('.cs-countdown');
    this.countdownSpan = root.querySelector('.cs-countdown span');
    this.pauseOverlay = root.querySelector('.cs-pause-overlay');
    this.resultsEl = root.querySelector('.cs-results');
    this.touchControls = root.querySelector('.cs-touch-controls');
    this.keyHints = root.querySelector('.cs-key-hints');

    this.minimapPath = this.track.minimapPath(220, 220, 18);
    this.minimapScale = this.track.minimapTransform;

    // wire buttons
    muteBtn.addEventListener('click', () => {
      setMuted(!isMuted());
      setIcon(muteBtn, isMuted() ? 'volume-x' : 'volume-2');
      sfxClick();
    });
    pauseBtn.addEventListener('click', () => this.togglePause());
    root.querySelector('[data-action="resume"]').addEventListener('click', () => this.togglePause(false));
    root.querySelector('[data-action="restart"]').addEventListener('click', () => this.restart());
    root.querySelector('[data-action="garage"]').addEventListener('click', () => this.changeCard());

    // On touch screens, steer with the wheel and use separate pedal and skill
    // buttons; keyboard and gamepad input feed the same values below.
    this.hasTouch = window.matchMedia('(any-pointer: coarse)').matches;
    this.keyHints.hidden = this.hasTouch;
    if (this.hasTouch) {
      this.touchControls.hidden = false;
      this.setupSteeringWheel(root);
      const bind = (selector, onDown, onUp) => {
        const el = root.querySelector(selector);
        if (!el) return;
        const active = new Set();
        const finish = (e) => {
          if (!active.has(e.pointerId)) return;
          active.delete(e.pointerId);
          if (active.size === 0) {
            el.classList.remove('is-pressed');
            onUp();
          }
        };
        el.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          active.add(e.pointerId);
          try { el.setPointerCapture(e.pointerId); } catch { /* capture is optional */ }
          el.classList.add('is-pressed');
          onDown();
        });
        el.addEventListener('pointerup', finish);
        el.addEventListener('pointercancel', finish);
        el.addEventListener('lostpointercapture', finish);
      };
      bind('.cs-drive-throttle', () => { this.touch.throttle = true; }, () => { this.touch.throttle = false; });
      bind('.cs-drive-brake', () => { this.touch.brake = true; }, () => { this.touch.brake = false; });
      bind('.cs-skill-boost', () => { this.touch.boost = true; }, () => { this.touch.boost = false; });
      // Hold drift while steering to slide the car through a corner.
      bind('.cs-skill-drift', () => { this.touch.drift = true; }, () => { this.touch.drift = false; });
    }
  }

  setupSteeringWheel(root) {
    const base = root.querySelector('[data-steering-wheel]');
    const rotor = root.querySelector('[data-wheel-rotor]');
    if (!base || !rotor) return;
    const maxDrag = 44;
    const state = { pointerId: null, startX: 0 };
    const release = () => {
      state.pointerId = null;
      this.touch.steer = 0;
      rotor.style.transform = '';
      base.classList.remove('is-active', 'is-left', 'is-right');
    };
    base.addEventListener('pointerdown', (event) => {
      if (state.pointerId !== null) return;
      event.preventDefault();
      state.pointerId = event.pointerId;
      state.startX = event.clientX;
      try { base.setPointerCapture(event.pointerId); } catch { /* capture is optional */ }
      base.classList.add('is-active');
    });
    base.addEventListener('pointermove', (event) => {
      if (state.pointerId !== event.pointerId) return;
      event.preventDefault();
      const dragX = event.clientX - state.startX;
      this.touch.steer = Math.max(-1, Math.min(1, dragX / maxDrag));
      rotor.style.transform = `rotate(${(this.touch.steer * 132).toFixed(1)}deg)`;
      base.classList.toggle('is-left', this.touch.steer < -0.02);
      base.classList.toggle('is-right', this.touch.steer > 0.02);
    });
    const finish = (event) => {
      if (state.pointerId === null) return;
      if (event && event.pointerId !== undefined && event.pointerId !== state.pointerId) return;
      release();
    };
    base.addEventListener('pointerup', finish);
    base.addEventListener('pointercancel', finish);
    base.addEventListener('lostpointercapture', finish);
    this.steeringWheel = { base, state, release };
  }

  resetSteeringWheel() {
    if (!this.steeringWheel) return;
    const { base, state, release } = this.steeringWheel;
    const pointerId = state.pointerId;
    release();
    if (pointerId !== null) {
      try {
        if (base.hasPointerCapture(pointerId)) base.releasePointerCapture(pointerId);
      } catch {
        // Releasing capture is best-effort.
      }
    }
  }

  buildTouchControls() {
    this.touch = { steer: 0, throttle: false, brake: false, boost: false, drift: false };
    this.steeringWheel = null;
  }

  bindKeys() {
    this.keys = new Set();
    this.onKeyDown = (event) => {
      const code = event.code;
      const gameKeys = [
        'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
        'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight',
        'Enter', 'Escape', 'KeyP', 'KeyR'
      ];
      if (!gameKeys.includes(code)) return;
      // A focused results button (reward pick, race again) handles Enter and
      // Space itself; don't preventDefault or restart the race underneath it.
      if (this.resultsShown && (code === 'Enter' || code === 'Space')) {
        const target = event.target;
        if (target && target.closest && target.closest('.cs-results button')) return;
      }
      event.preventDefault();
      if (event.repeat) return;

      if (code === 'Escape' || code === 'KeyP') {
        this.togglePause();
        return;
      }
      if (this.resultsShown) {
        if (code === 'Enter' || code === 'Space' || code === 'KeyR') {
          const primary = this.resultsEl.querySelector('.cs-results-actions .cs-primary-btn');
          if (primary) primary.click();
        }
        return;
      }
      if (code === 'KeyR') {
        this.restart();
        return;
      }
      if (this.phase === 'finished') {
        return;
      }
      this.keys.add(code);
      // edge-triggered boost/drift are read in update via isDown()
    };
    this.onKeyUp = (event) => this.keys.delete(event.code);
    this.onBlur = () => this.keys.clear();

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  isDown(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  resetInputs() {
    this.touch.steer = 0;
    this.touch.throttle = false;
    this.touch.brake = false;
    this.touch.boost = false;
    this.touch.drift = false;
    this.resetSteeringWheel();
    if (this.hudRoot) {
      for (const btn of this.hudRoot.querySelectorAll('.cs-touch-btn.is-pressed')) {
        btn.classList.remove('is-pressed');
      }
    }
  }

  // ---------------------------------------------------------------- update

  update(dt) {
    const pad = getGamepadSnapshot();
    if (this.isPaused) {
      updatePadMenu(this.pauseOverlay, {
        preferred: '[data-action="resume"]',
        onBack: () => this.togglePause(false)
      });
      if (this.game.scene !== this) return;
      if (pad.pausePressed && this.isPaused) this.togglePause(false);
      return;
    }

    if (this.resultsShown) {
      updatePadMenu(this.resultsEl, {
        onBack: () => this.padResultsBack()
      });
      if (this.game.scene !== this) return;
    } else if (pad.pausePressed && this.phase !== 'finished') {
      this.togglePause();
      return;
    }

    updateTrackMusic(dt);
    this.track.update(dt * (this.prefs.reduceMotion ? 0.3 : 1), this.player.x, this.player.z, this.player.y ?? 0);

    if (this.phase === 'countdown') {
      this.updateCountdown(dt);
    } else if (this.phase === 'racing') {
      this.raceTime += dt;
      this.updateRace(dt);
    } else if (this.phase === 'finished') {
      // The clock stops with the player; the AI still crosses behind us.
      this.finishTime += dt;
      this.coastAfterFinish(dt);
      if (this.finishBannerTimer > 0) {
        this.finishBannerTimer -= dt;
        if (this.finishBannerTimer <= 0) this.countdownEl.hidden = true;
      }
      // Lock the standings once the field has had time to cross, or sooner if
      // everyone is already home.
      const everyoneHome = this.finishOrder.length >= this.cars.length && this.finishTime >= 1.8;
      if (!this.resultsShown && (everyoneHome || (this.resultsLockedAt >= 0 && this.finishTime >= this.resultsLockedAt))) {
        this.resultsLockedAt = -1;
        this.showResults();
      }
    }

    this.updateEffects(dt);
    this.updateCamera(dt);
    this.updateHUD(dt);

    // Engine tone follows the player's speed; silent while paused or parked.
    const speed01 = Math.min(1, this.player.speed / this.player.topSpeed);
    if (this.phase === 'racing' || this.phase === 'finished') {
      updateEngine(speed01, this.player.boosting);
    }
  }

  updateCountdown(dt) {
    this.countdownTime -= dt;
    const n = Math.ceil(this.countdownTime);
    if (n !== this.lastCountdownNumber) {
      this.lastCountdownNumber = n;
      if (n >= 1 && n <= 3) {
        sfxCountdown();
        haptic('countdown');
        this.showCountdown(String(n), false);
      } else if (n === 0) {
        sfxGo();
        haptic('go');
        this.showCountdown(t('GO!'), true);
      }
    }
    // idle engine revs during the countdown
    this.cars.forEach((car) => {
      const bob = this.prefs.reduceMotion
        ? 0
        : Math.sin((3.0 - this.countdownTime) * 18 + (car.isPlayer ? 0 : car.rank)) * 0.015;
      car.mesh.position.y = (car.y ?? 0) + 0.02 + bob;
    });

    if (this.countdownTime <= 0) {
      this.phase = 'racing';
      this.raceTime = 0;
      this.cars.forEach((car) => { car.lapStartTime = 0; });
      // The GO! banner stays through its own pop animation, then hides.
      this.countdownHideTimer = 0.95;
    }
  }

  showCountdown(text, isGo) {
    this.countdownSpan.textContent = text;
    this.countdownEl.hidden = false;
    this.countdownEl.classList.toggle('is-go', isGo);
    this.countdownEl.classList.toggle('is-word', text.length > 3);
    // restart CSS animation
    this.countdownEl.classList.remove('pop');
    void this.countdownEl.offsetWidth;
    this.countdownEl.classList.add('pop');
  }

  updateRace(dt) {
    if (this.countdownHideTimer > 0) {
      this.countdownHideTimer -= dt;
      if (this.countdownHideTimer <= 0) this.countdownEl.hidden = true;
    }

    // 1. player input
    this.updatePlayerInput(dt);

    // 2. physics for every car
    for (const car of this.cars) {
      if (car.isPlayer) {
        if (car.finished) {
          car.speed = Math.max(0, car.speed - 16 * dt);
          car.inputThrottle = 0;
          car.inputBrake = 1;
          car.inputSteer = 0;
          this.integrateCar(car, dt);
        } else {
          this.updateBoost(car, dt);
          this.integrateCar(car, dt);
        }
      } else {
        // AI cars keep driving after they finish, so they never park on the
        // racing line and block the rest of the field.
        this.updateAI(car, dt);
        this.updateBoost(car, dt);
        this.integrateCar(car, dt);
      }
    }

    // 3. light collisions between cars
    this.resolveCarCollisions(dt);

    // 4. track progress, laps, ranking
    this.updateProgress(dt);

    // 5. Drift Challenge scoring and timer
    if (this.isDrift) {
      this.updateDriftScore(dt);
      if (this.phase === 'racing' && this.raceTime >= DRIFT_DURATION) this.finishDriftRun();
    }

    // 6. player boost HUD handled in updateHUD
  }

  updateDriftScore(dt) {
    const car = this.player;
    const drift = this.driftState;
    if (!drift) return;
    const drifting = car.drifting && !car.offTrack && car.speed > 6;
    if (drifting) {
      drift.streak += dt;
      drift.comboGrace = 0.65;
      drift.combo = Math.min(5, 1 + Math.floor(drift.streak / 1.25));
      if (drift.combo > drift.bestCombo) drift.bestCombo = drift.combo;
      const speedFactor = Math.min(1.4, car.speed / car.topSpeed);
      const steerFactor = 0.55 + Math.abs(car.steer) * 0.9;
      drift.score += (12 + car.speed * 1.15) * steerFactor * speedFactor * drift.combo * dt;
    } else {
      drift.comboGrace = Math.max(0, drift.comboGrace - dt);
      if (drift.comboGrace <= 0) {
        drift.streak = 0;
        drift.combo = 1;
      }
    }
  }

  finishDriftRun() {
    if (this.phase !== 'racing') return;
    this.phase = 'finished';
    this.finishTime = 0;
    this.playerFinished = true;
    this.playerFinishTime = this.raceTime;
    this.playerFinishPosition = 1;
    this.countdownHideTimer = 0;
    this.showCountdown(t('TIME UP!'), true);
    this.finishBannerTimer = 1.4;
    this.resultsLockedAt = 0.9;
    sfxFinish();
    haptic('finish');
    if (this.driftState) {
      const score = Math.floor(this.driftState.score);
      const initial = this.driftState.initialRecord;
      this.driftState.result = recordDriftScore(this.trackId, score, this.driftState.bestCombo);
      this.driftState.isNewBest = score > 0 && (!initial || score > initial.bestScore);
    }
  }

  updatePlayerInput(dt) {
    const car = this.player;
    const pad = getGamepadSnapshot();
    const padOn = pad.connected;
    const padSteer = padOn ? pad.steer : 0;
    const padThrottleRaw = padOn ? pad.throttle : 0;
    const padBrakeRaw = padOn ? pad.brake : 0;
    const padThrottle = padThrottleRaw > 0.12 ? padThrottleRaw : 0;
    const padBrake = padBrakeRaw > 0.12 ? padBrakeRaw : 0;
    const padDrift = padOn && pad.drift;
    const padBoost = padOn && pad.boost;

    const throttle = this.isDown('ArrowUp', 'KeyW') || this.touch.throttle;
    const brake = this.isDown('ArrowDown', 'KeyS') || this.touch.brake;
    const keySteer = (this.isDown('ArrowRight', 'KeyD') ? 1 : 0) - (this.isDown('ArrowLeft', 'KeyA') ? 1 : 0);
    const driftHeld = this.isDown('ShiftLeft', 'ShiftRight') || this.touch.drift || padDrift;
    const boostHeld = this.isDown('Space') || this.touch.boost || padBoost;

    car.inputThrottle = Math.max(throttle ? 1 : 0, padThrottle);
    car.inputBrake = Math.max(brake ? 1 : 0, padBrake);
    // The camera follows the car from behind, reversing the screen-space turn
    // relative to the +Y heading convention used by the world coordinates.
    car.inputSteer = -Math.max(-1, Math.min(1, keySteer + this.touch.steer + padSteer));
    car.inputDrift = driftHeld;
    car.inputBoost = boostHeld;
  }

  updateAI(car, dt) {
    // Look ahead along the track: steer toward a point on the centreline with
    // a lane bias, and slow down when the upcoming curvature is high.
    const speedFactor = car.speed / car.topSpeed;
    const lookahead = 10 + speedFactor * 15; // metres
    const target = this.track.pointAtDistance(car.progress + lookahead, car.laneBias, this.aiTarget);

    // Average upcoming curvature and choose a safe corner speed from it.
    const sampleCount = this.track.samples.length;
    const spacing = this.track.length / sampleCount;
    const base = ((car.hint % sampleCount) + sampleCount) % sampleCount;
    let angleSum = 0;
    for (let k = 0; k < 8; k++) {
      angleSum += this.track.curveAngle[(base + 2 + k * 3) % sampleCount];
    }
    const meanCurvature = (angleSum / 8) / (14 * spacing);
    const lateralGrip = 24 * car.handling;
    const cornerSpeed = meanCurvature > 0.0005
      ? Math.sqrt(lateralGrip / meanCurvature)
      : car.topSpeed;
    const targetSpeed = Math.min(car.topSpeed * car.pace, cornerSpeed);

    // steering toward target
    const dx = target.x - car.x;
    const dz = target.z - car.z;
    const desired = Math.atan2(dx, dz);
    let diff = desired - car.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    car.inputSteer = Math.max(-1, Math.min(1, diff * 2.4));
    car.inputThrottle = car.speed < targetSpeed ? 1 : 0;
    car.inputBrake = car.speed > targetSpeed * 1.08 ? 1 : 0;
    car.inputDrift = meanCurvature > 0.018 && car.speed > car.topSpeed * 0.5;
    car.inputBoost = false;

    // If a bump has left this car facing the wrong way, ease it back around.
    const sample = this.track.samples[car.hint];
    const tangentHeading = Math.atan2(sample.tx, sample.tz);
    let offTangent = car.heading - tangentHeading;
    while (offTangent > Math.PI) offTangent -= Math.PI * 2;
    while (offTangent < -Math.PI) offTangent += Math.PI * 2;
    if (Math.abs(offTangent) > 1.8) {
      car.recoverTimer = (car.recoverTimer ?? 0) + dt;
      if (car.recoverTimer > 0.9) {
        car.heading -= offTangent * Math.min(1, dt * 2.2);
        car.inputThrottle = 1;
        car.inputBrake = 0;
      }
    } else {
      car.recoverTimer = 0;
    }

    // Gentle recovery if the AI drifts off the road
    if (car.offTrack) {
      car.inputThrottle = 1;
      car.inputDrift = false;
      car.inputSteer = Math.max(-1, Math.min(1, -Math.sign(car.lateral) * 0.45 + diff * 0.8));
    }
  }

  updateBoost(car, dt) {
    const wantsBoost = car.inputBoost;
    if (wantsBoost && car.boost > 0.02 && car.speed > 8) {
      car.boosting = true;
      car.boost = Math.max(0, car.boost - BOOST_DRAIN * dt);
      if (car.isPlayer && !car.wasBoosting) {
        sfxBoost();
        haptic('boost');
      }
    } else {
      car.boosting = false;
      // recharge slowly while driving, faster while drifting on the road
      const recharge = (car.drifting && !car.offTrack) ? DRIFT_RECHARGE : BOOST_RECHARGE;
      car.boost = Math.min(1, car.boost + recharge * dt);
    }
    car.wasBoosting = car.boosting;
  }

  integrateCar(car, dt) {
    const throttle = car.inputThrottle ?? 0;
    const brake = car.inputBrake ?? 0;
    const steerInput = car.inputSteer ?? 0;
    const driftHeld = !!car.inputDrift;

    // --- steering smoothing
    const steerRate = driftHeld ? 7.5 : 9.5;
    car.steer += (steerInput - car.steer) * Math.min(1, steerRate * dt);

    // --- surface & status
    const offTrack = Math.abs(car.lateral) > this.track.halfWidth + 0.4;
    car.offTrack = offTrack;

    // --- speed
    const boosting = car.boosting;
    let maxSpeed = car.topSpeed;
    if (boosting) maxSpeed *= BOOST_MULTIPLIER * (0.9 + car.boostPower * 0.2);
    if (offTrack) maxSpeed *= 0.55;

    if (throttle > 0) {
      const accel = car.accel * (boosting ? 1.45 : 1.0) * (offTrack ? 0.55 : 1.0);
      car.speed += accel * dt;
    }
    if (brake > 0) {
      car.speed -= car.accel * 1.4 * dt;
    }
    if (throttle === 0 && brake === 0) {
      // engine braking + rolling drag
      car.speed -= car.speed * 0.55 * dt;
      car.speed -= 2.0 * dt;
    }
    // drag near top speed
    if (car.speed > maxSpeed) {
      car.speed -= (car.speed - maxSpeed) * Math.min(1, 2.6 * dt);
    }
    car.speed = Math.max(0, car.speed);

    // --- steering & drift
    const speed01 = Math.min(1, car.speed / car.topSpeed);
    const steerAuthority = Math.max(0, speed01 - 0.04) * car.handling;
    const driftGain = driftHeld && speed01 > 0.35 ? 1.55 : 1.0;
    const stabilityGain = 0.75 + car.stability * 0.4;
    const turnRate = 1.5 * steerAuthority * driftGain * stabilityGain;

    car.heading += car.steer * turnRate * dt * (car.speed >= 0 ? 1 : -1);

    // Drift visual: lean the body and tilt steering, plus charge boost.
    const targetDrift = driftHeld && speed01 > 0.35 && Math.abs(car.steer) > 0.2 ? 1 : 0;
    car.driftAmount += (targetDrift - car.driftAmount) * Math.min(1, 6 * dt);
    car.drifting = car.driftAmount > 0.5;

    // --- movement along heading
    const forwardX = Math.sin(car.heading);
    const forwardZ = Math.cos(car.heading);
    // During a drift the car's velocity vector lags the heading, so it slides.
    const grip = 1 - car.driftAmount * 0.38;
    if (car.velX === undefined) {
      car.velX = forwardX * car.speed;
      car.velZ = forwardZ * car.speed;
    }
    const targetVX = forwardX * car.speed;
    const targetVZ = forwardZ * car.speed;
    car.velX += (targetVX - car.velX) * Math.min(1, 10 * grip * dt);
    car.velZ += (targetVZ - car.velZ) * Math.min(1, 10 * grip * dt);

    car.x += car.velX * dt;
    car.z += car.velZ * dt;

    // --- soft boundary: keep the car from flying off into the void
    const info = this.track.nearest(car.x, car.z, car.hint);
    car.hint = info.index;
    car.lateral = info.lateral;
    car.y = info.y ?? 0;
    const outerLimit = this.track.halfWidth + 9.5;
    if (Math.abs(car.lateral) > outerLimit) {
      const excess = Math.abs(car.lateral) - outerLimit;
      const sign = Math.sign(car.lateral);
      const s = this.track.samples[car.hint];
      car.x -= s.nx * excess * sign;
      car.z -= s.nz * excess * sign;
      car.lateral = sign * outerLimit;
      car.speed *= Math.max(0.5, 1 - 0.8 * dt);
      car.velX *= 0.86;
      car.velZ *= 0.86;
    }

    // --- follow the road's elevation and pitch the car along the slope
    const slopeSample = this.track.samples[car.hint];
    const alongTrack = forwardX * slopeSample.tx + forwardZ * slopeSample.tz;
    const targetPitch = Math.atan((slopeSample.ty ?? 0) * alongTrack);
    car.pitch = (car.pitch ?? 0) + (targetPitch - (car.pitch ?? 0)) * Math.min(1, 8 * dt);

    // --- visuals
    const reducedMotion = this.prefs.reduceMotion;
    car.mesh.position.set(car.x, car.y, car.z);
    car.mesh.rotation.y = car.heading;
    // body lean into the turn / drift
    const leanTarget = -car.steer * 0.1 * speed01 - car.driftAmount * car.steer * 0.16;
    car.lean = (car.lean ?? 0) + (leanTarget - (car.lean ?? 0)) * Math.min(1, 8 * dt);
    car.mesh.rotation.z = reducedMotion ? 0 : car.lean;
    car.mesh.rotation.x = -car.pitch - (reducedMotion ? 0 : car.driftAmount * 0.04 + (boosting ? 0.03 : 0));
    car.mesh.position.y = car.y + (offTrack && !reducedMotion ? Math.sin(performance.now() * 0.04 + car.rank) * 0.03 : 0);

    const baseY = car.y;
    const fxOn = this.particlesOn;
    const density = particleScale();

    // wheel spin
    car.wheelSpin += car.speed * dt * 1.7;
    for (let i = 0; i < car.wheels.length; i++) {
      const w = car.wheels[i];
      w.rotation.x = car.wheelSpin;
      // Front wheels (built first) also steer with the input.
      if (i < 2) w.rotation.y = car.steer * 0.45;
    }

    // Card-themed drift trail and off-track dust.
    if (fxOn && car.drifting && !offTrack && car.speed > 8) {
      car.driftTrailAccum += dt * 34 * density;
      while (car.driftTrailAccum >= 1) {
        car.driftTrailAccum -= 1;
        const backX = car.x - forwardX * 1.4;
        const backZ = car.z - forwardZ * 1.4;
        const side = (Math.random() - 0.5) * 1.8;
        const pick = Math.random();
        const col = pick < 0.55 ? car.trailRgb : car.trailAccentRgb;
        const bright = pick > 0.86 ? 1.15 : 1;
        car.trailPool.spawn(
          backX + forwardZ * side, baseY + 0.24 + Math.random() * 0.25, backZ - forwardX * side,
          -forwardX * 2 + (Math.random() - 0.5) * 3.2, 0.7 + Math.random() * 1.5, -forwardZ * 2 + (Math.random() - 0.5) * 3.2,
          Math.min(1, col[0] * bright), Math.min(1, col[1] * bright), Math.min(1, col[2] * bright),
          0.42 + Math.random() * 0.34, 0.5
        );
      }
    }
    if (fxOn && offTrack && car.speed > 8) {
      car.driftTrailAccum += dt * 26 * density;
      while (car.driftTrailAccum >= 1) {
        car.driftTrailAccum -= 1;
        const backX = car.x - forwardX * 1.4;
        const backZ = car.z - forwardZ * 1.4;
        const side = (Math.random() - 0.5) * 1.8;
        this.particles.spawn(
          backX + forwardZ * side, baseY + 0.18 + Math.random() * 0.2, backZ - forwardX * side,
          -forwardX * 2 + (Math.random() - 0.5) * 3, 0.5 + Math.random() * 1.2, -forwardZ * 2 + (Math.random() - 0.5) * 3,
          0.7, 0.55, 0.4, 0.4 + Math.random() * 0.35, 0.4
        );
      }
    }
    // Boost trail in the card's own effect and colours.
    if (fxOn && boosting) {
      car.boostTrailAccum = (car.boostTrailAccum ?? 0) + dt * 68 * density;
      while (car.boostTrailAccum >= 1) {
        car.boostTrailAccum -= 1;
        const backX = car.x - forwardX * 2.0;
        const backZ = car.z - forwardZ * 2.0;
        const pick = Math.random();
        const col = pick < 0.45 ? car.trailAccentRgb : car.trailRgb;
        car.trailPool.spawn(
          backX + (Math.random() - 0.5) * 0.7, baseY + 0.45 + Math.random() * 0.45, backZ + (Math.random() - 0.5) * 0.7,
          -forwardX * 5 + (Math.random() - 0.5) * 1.5, 0.8 + Math.random() * 1.5, -forwardZ * 5 + (Math.random() - 0.5) * 1.5,
          Math.min(1, col[0] * 1.2), Math.min(1, col[1] * 1.2), Math.min(1, col[2] * 1.2),
          0.32 + Math.random() * 0.24, 0.4
        );
      }
    }
  }

  resolveCarCollisions(dt) {
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        const a = this.cars[i];
        const b = this.cars[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const distSq = dx * dx + dz * dz;
        if (distSq >= CAR_COLLISION_DIST * CAR_COLLISION_DIST || distSq < 0.0001) continue;
        const dist = Math.sqrt(distSq);
        const overlap = CAR_COLLISION_DIST - dist;
        const nx = dx / dist;
        const nz = dz / dist;

        // positional separation: lighter push for the heavier/faster car
        const push = overlap * 0.5;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;

        // light speed scrub along the impact normal
        const rel = (b.velX - a.velX) * nx + (b.velZ - a.velZ) * nz;
        if (rel < 0) {
          const impulse = -rel * 0.35;
          a.velX -= nx * impulse;
          a.velZ -= nz * impulse;
          b.velX += nx * impulse;
          b.velZ += nz * impulse;
          const scrub = Math.min(0.22, Math.abs(rel) * 0.03);
          a.speed *= (1 - scrub);
          b.speed *= (1 - scrub);

          if ((a.isPlayer || b.isPlayer) && this.bumpCooldown <= 0) {
            this.bumpCooldown = 0.25;
            haptic('bump');
            sfxBump();
          }
        }
      }
    }
    this.bumpCooldown = Math.max(0, this.bumpCooldown - dt);
  }

  updateProgress(dt) {
    // Track progress for every car and detect lap crossings.
    for (const car of this.cars) {
      const info = this.track.nearest(car.x, car.z, car.hint);
      car.hint = info.index;
      car.lateral = info.lateral;

      let distance = info.distance;
      distance = ((distance % this.trackLength) + this.trackLength) % this.trackLength;

      // Signed delta along the loop, wrapped so a crossing is continuous.
      let delta = distance - car.trackDistance;
      if (delta > this.trackLength / 2) delta -= this.trackLength;
      if (delta < -this.trackLength / 2) delta += this.trackLength;
      car.trackDistance = distance;
      car.progress += delta;

      // A car that already finished keeps driving (its progress keeps moving
      // so the AI can still steer), but its finishing order is locked in.
      if (car.finished) continue;

      // Completed laps are the integer part of progress.
      const completedLaps = Math.max(0, Math.floor(car.progress / this.trackLength));
      if (completedLaps > car.lapsDone) {
        car.lapsDone = completedLaps;
        const lapTime = this.raceTime - car.lapStartTime;
        if (lapTime > 0.5) {
          car.lapTimes.push(lapTime);
          if (lapTime < car.bestLap) car.bestLap = lapTime;
          if (this.isTimeTrial && car.isPlayer) {
            const before = getTimeTrialRecord(this.trackId);
            const saved = recordTimeTrialLap(this.trackId, lapTime, this.cardId);
            if (saved && saved.isNewBest) {
              this.timeTrialState.newBestLap = true;
              this.hudBestLap = saved.record.bestLap;
            } else if (before) {
              this.hudBestLap = Math.min(this.hudBestLap, before.bestLap);
            }
          }
        }
        car.lapStartTime = this.raceTime;
        car.lap = Math.min(this.totalLaps, car.lapsDone + 1);

        if (!this.isDrift && car.lapsDone >= this.totalLaps) {
          this.finishCar(car);
        } else if (car.isPlayer && !this.isDrift) {
          sfxLap();
          haptic('lap');
        }
      } else if (completedLaps < car.lapsDone) {
        // reversing back over the line shouldn't keep a lap
        car.lapsDone = completedLaps;
        car.lap = Math.min(this.totalLaps, car.lapsDone + 1);
      }
    }

    // Ranking: finished cars first by finish order, then by progress.
    const sorted = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishPosition - b.finishPosition;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    sorted.forEach((car, i) => { car.rank = i + 1; });

    if (this.playerFinished && this.phase === 'racing') {
      this.phase = 'finished';
      this.finishTime = 0;
      // Give the AI a moment to finish behind us so the standings are real.
      this.resultsLockedAt = this.finishOrder.length >= this.cars.length ? 0.9 : 3.0;
    }
  }

  finishCar(car) {
    if (car.finished) return;
    car.finished = true;
    car.finishTime = this.raceTime;
    car.finishPosition = this.finishOrder.length + 1;
    this.finishOrder.push(car);
    // Ease off: a finished car coasts instead of driving on.
    car.inputThrottle = 0;
    car.inputBrake = 1;
    car.inputSteer = 0;
    car.inputDrift = false;
    car.inputBoost = false;
    car.boosting = false;
    if (car.isPlayer) {
      this.playerFinished = true;
      this.playerFinishTime = this.raceTime;
      this.playerFinishPosition = car.finishPosition;
      if (this.isTimeTrial) {
        const initial = this.timeTrialState?.initialRecord;
        const bestLap = car.bestLap === Infinity ? this.playerFinishTime : car.bestLap;
        this.timeTrialResult = recordTimeTrialResult(this.trackId, this.playerFinishTime, bestLap, this.cardId);
        if (this.timeTrialState) {
          this.timeTrialState.newBestLap = !initial || bestLap < initial.bestLap - 0.0005;
        }
      }
      this.countdownHideTimer = 0;
      this.showCountdown(t('FINISH!'), true);
      this.finishBannerTimer = 1.6;
      sfxFinish();
      haptic('finish');
    }
  }

  coastAfterFinish(dt) {
    // The race clock keeps running so a car crossing behind us gets a real
    // time; the HUD shows the player's own frozen finish time instead.
    this.raceTime += dt;
    for (const car of this.cars) {
      if (car.finished || car.isPlayer) {
        car.speed = Math.max(0, car.speed - 14 * dt);
        car.inputThrottle = 0;
        car.inputBrake = 1;
        car.inputSteer = 0;
        car.inputDrift = false;
        car.inputBoost = false;
        this.integrateCar(car, dt);
      } else {
        // keep the AI running in the background of the results
        this.updateAI(car, dt);
        this.updateBoost(car, dt);
        this.integrateCar(car, dt);
      }
    }
    this.resolveCarCollisions(dt);

    // Let the remaining AI cars finish so their times are real.
    if (this.resultsLockedAt >= 0) {
      for (const car of this.cars) {
        if (car.finished) continue;
        const info = this.track.nearest(car.x, car.z, car.hint);
        let distance = info.distance;
        distance = ((distance % this.trackLength) + this.trackLength) % this.trackLength;
        let delta = distance - car.trackDistance;
        if (delta > this.trackLength / 2) delta -= this.trackLength;
        if (delta < -this.trackLength / 2) delta += this.trackLength;
        car.trackDistance = distance;
        car.progress += delta;
        const completedLaps = Math.max(0, Math.floor(car.progress / this.trackLength));
        if (!this.isDrift && completedLaps >= this.totalLaps) this.finishCar(car);
      }
    }
  }

  // --------------------------------------------------------------- camera

  updateCamera(dt) {
    const car = this.player;
    const camera = this.camera;
    const forwardX = Math.sin(car.heading);
    const forwardZ = Math.cos(car.heading);
    const speed01 = Math.min(1, car.speed / car.topSpeed);
    const aspect = camera.aspect;
    const portrait = aspect < 0.9;

    // Chase camera: behind and above the car, pulled back with speed. A tall
    // phone gets a wider, higher view so the next corner stays on screen.
    const back = (portrait ? 10.2 : 8.2) + speed01 * 2.4;
    const height = (portrait ? 5.8 : 3.9) + speed01 * 0.8;

    const targetX = car.x - forwardX * back;
    const targetY = car.y + height;
    const targetZ = car.z - forwardZ * back;

    const follow = this.snapCamera ? 1 : Math.min(1, 6.5 * dt);
    this.camPos.x += (targetX - this.camPos.x) * follow;
    this.camPos.y += (targetY - this.camPos.y) * follow;
    this.camPos.z += (targetZ - this.camPos.z) * follow;

    // Look slightly ahead of the car.
    const lookAhead = 8 + speed01 * 7;
    const lookX = car.x + forwardX * lookAhead;
    const lookY = car.y + 1.2;
    const lookZ = car.z + forwardZ * lookAhead;
    const lookFollow = this.snapCamera ? 1 : Math.min(1, 9 * dt);
    this.camLook.x += (lookX - this.camLook.x) * lookFollow;
    this.camLook.y += (lookY - this.camLook.y) * lookFollow;
    this.camLook.z += (lookZ - this.camLook.z) * lookFollow;

    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);

    // a touch of FOV kick while boosting
    const baseFov = portrait ? 72 : 58;
    const targetFov = this.prefs.reduceMotion
      ? baseFov
      : baseFov + (car.boosting ? 7 : 0) + speed01 * 4;
    camera.fov += (targetFov - camera.fov) * Math.min(1, 4 * dt);
    camera.updateProjectionMatrix();

    // HUD readouts that depend on the chase camera's speed sense.
    this.camSpeed01 = speed01;

    this.snapCamera = false;
  }

  // --------------------------------------------------------------- effects

  updateEffects(dt) {
    if (this.particlesOn) {
      this.particles.update(dt);
      for (const car of this.cars) {
        car.trailPool?.update(dt);
      }
    }
    // shadows follow cars
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const shadow = this.shadows[i];
      shadow.position.set(car.x, car.y + 0.06, car.z);
      shadow.rotation.y = car.heading;
    }
  }

  // ------------------------------------------------------------------ HUD

  updateHUD(dt) {
    const padConnected = isGamepadConnected();
    if (this.padIndicator && padConnected !== this.lastPadConnected) {
      this.lastPadConnected = padConnected;
      this.padIndicator.hidden = !padConnected;
      this.padIndicator.classList.toggle('is-connected', padConnected);
    }
    const car = this.player;
    const speedKmh = Math.round(car.speed * 4.2);
    const speedText = String(speedKmh);
    if (speedText !== this.lastSpeedText) {
      this.lastSpeedText = speedText;
      this.speedValue.textContent = speedText;
    }

    const boostPct = Math.round(Math.max(0, Math.min(1, car.boost)) * 100);
    this.boostFill.style.width = `${boostPct}%`;
    this.boostFill.classList.toggle('is-full', car.boost > 0.98);
    this.offTrackEl.hidden = !(car.offTrack && this.phase === 'racing');

    if (this.isDrift && this.driftState) {
      const score = Math.floor(this.driftState.score);
      const scoreText = score.toLocaleString('en-US');
      if (scoreText !== this.lastScoreText && this.scoreValue) {
        this.lastScoreText = scoreText;
        this.scoreValue.textContent = scoreText;
      }
      const comboText = `×${this.driftState.combo}`;
      if (comboText !== this.lastComboText && this.comboValue) {
        this.lastComboText = comboText;
        this.comboValue.textContent = comboText;
      }
      for (const el of this.driftTargetEls) {
        const target = DRIFT_TARGETS.find((item) => item.id === el.dataset.driftTarget);
        if (target) el.classList.toggle('is-reached', score >= target.points);
      }
      const remaining = Math.max(0, DRIFT_DURATION - this.raceTime);
      const timeText = formatTime(remaining);
      if (timeText !== this.lastTimeText) {
        this.lastTimeText = timeText;
        this.timeValue.textContent = timeText;
      }
    } else {
      if (this.lapValue && car.lap !== this.lastLapShown) {
        this.lastLapShown = car.lap;
        this.lapValue.innerHTML = `${car.lap}<em>/${this.totalLaps}</em>`;
      }
      if (this.posValue && car.rank !== this.lastPosShown) {
        this.lastPosShown = car.rank;
        this.posValue.innerHTML = `${car.rank}<em>/6</em>`;
      }
      if (this.isTimeTrial && this.bestValue) {
        const bestText = Number.isFinite(this.hudBestLap) ? formatTime(this.hudBestLap) : '--:--.--';
        if (bestText !== this.lastBestText) {
          this.lastBestText = bestText;
          this.bestValue.textContent = bestText;
        }
      }
      const t = this.phase === 'finished' ? this.playerFinishTime : this.raceTime;
      const timeText = formatTime(t);
      if (timeText !== this.lastTimeText) {
        this.lastTimeText = timeText;
        this.timeValue.textContent = timeText;
      }
    }

    // The minimap is a DOM canvas: redraw it at about 20fps, not every frame.
    this.minimapAccum = (this.minimapAccum ?? 0) + dt;
    if (this.minimapAccum >= 0.05) {
      this.minimapAccum = 0;
      this.drawMinimap();
    }
  }

  drawMinimap() {
    const ctx = this.minimapCtx;
    const W = this.minimapCanvas.width;
    ctx.clearRect(0, 0, W, W);

    // track ribbon
    ctx.strokeStyle = 'rgba(180, 150, 255, 0.35)';
    ctx.lineWidth = 9;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < this.minimapPath.length; i++) {
      const [px, py] = this.minimapPath[i];
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // start line
    const start = this.track.samples[0];
    const [sx, sy] = this.minimapScale.toCanvas(start.x, start.z);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx - 3, sy - 3, 6, 6);

    // cars: AI as small dots, player as a bright marker
    for (const c of this.cars) {
      const [px, py] = this.minimapScale.toCanvas(c.x, c.z);
      if (c.isPlayer) {
        ctx.fillStyle = this.card.colors.glow;
        ctx.beginPath();
        ctx.arc(px, py, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.72)';
        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // ------------------------------------------------------------- pause etc.

  togglePause(force) {
    if (this.phase === 'finished') return;
    const next = force === undefined ? !this.isPaused : force;
    if (next === this.isPaused) return;
    this.isPaused = next;
    this.pauseOverlay.hidden = !this.isPaused;
    resetPadMenuFocus();
    this.keys.clear();
    this.resetInputs();
    if (this.isPaused) {
      stopEngine();
      sfxClick();
    } else {
      startEngine();
      sfxClick();
    }
  }

  restart() {
    stopEngine();
    stopTrackMusic();
    if (this.isChampionship) {
      this.game.start(RaceScene, {
        cardId: this.cardId,
        trackId: this.trackId,
        mode: 'championship',
        round: this.roundIndex
      });
      return;
    }
    this.game.start(RaceScene, { cardId: this.cardId, trackId: this.trackId, mode: this.mode });
  }

  changeCard() {
    stopEngine();
    stopTrackMusic();
    if (this.isChampionship) {
      this.game.start(TitleScene);
      return;
    }
    this.game.start(CardSelectScene, { mode: this.mode });
  }

  nextChampionshipRound() {
    stopEngine();
    stopTrackMusic();
    this.game.start(RaceScene, {
      mode: 'championship',
      cardId: this.cardId,
      round: Math.min((this.championship?.rounds.length ?? 1) - 1, this.roundIndex + 1)
    });
  }

  startNewChampionship() {
    stopEngine();
    stopTrackMusic();
    this.game.start(CardSelectScene, { mode: 'championship', fresh: true });
  }

  goHome() {
    stopEngine();
    stopTrackMusic();
    this.game.start(TitleScene);
  }

  padResultsBack() {
    if (!this.resultsShown) return;
    sfxClick();
    if (this.mode === 'race') this.changeCard();
    else this.goHome();
  }

  // --------------------------------------------------------------- results

  showResults() {
    if (this.resultsShown) return;
    this.resultsShown = true;
    resetPadMenuFocus();
    stopEngine();
    stopTrackMusic();
    if (this.isTimeTrial) this.renderTimeTrialResults();
    else if (this.isDrift) this.renderDriftResults();
    else if (this.isChampionship) this.renderChampionshipResults();
    else this.renderRaceResults();
    this.resultsEl.hidden = false;
    this.resultsEl.classList.add('is-open');
    this.touchControls.hidden = true;
    this.resetInputs();
    this.keys.clear();
  }

  computeRaceStandings() {
    // Finished cars keep their crossing order; the rest are ranked by progress.
    const finished = [...this.finishOrder];
    const unfinished = this.cars
      .filter((c) => !c.finished)
      .sort((a, b) => b.progress - a.progress);

    const standings = [];
    finished.forEach((c, i) => {
      standings.push({ car: c, position: i + 1, finished: true, time: c.finishTime });
    });
    unfinished.forEach((c, i) => {
      const remaining = Math.max(0, this.trackLength * this.totalLaps - c.progress);
      const estimate = this.raceTime + remaining / (c.topSpeed * 0.82);
      standings.push({
        car: c,
        position: finished.length + i + 1,
        finished: false,
        time: estimate
      });
    });
    return standings;
  }

  renderRaceResults() {
    const player = this.player;
    const standings = this.computeRaceStandings();
    const playerRow = standings.find((r) => r.car.isPlayer);
    const position = playerRow ? playerRow.position : player.finishPosition;
    const card = this.resultsEl.querySelector('.cs-results-card');
    card.className = 'cs-results-card';
    card.innerHTML = `
      <div class="cs-eyebrow cs-results-eyebrow">${t('RACE COMPLETE')}</div>
      <h2 class="cs-results-title">${placeTitle(position, position === 1)}</h2>
      <p class="cs-results-sub"></p>
      <div class="cs-podium" aria-label="${t('Top three finishers')}"></div>
      <div class="cs-results-stats"></div>
      <section class="cs-reward" hidden></section>
      <ol class="cs-standings"></ol>
      <div class="cs-results-actions">
        <button class="cs-primary-btn" type="button" data-action="replay"><span>${t('Race again')}</span></button>
        <button class="cs-ghost-btn" type="button" data-action="change"><span>${t('Change card')}</span></button>
      </div>
    `;

    const title = card.querySelector('.cs-results-title');
    const sub = card.querySelector('.cs-results-sub');
    const eyebrow = card.querySelector('.cs-results-eyebrow');
    const stats = card.querySelector('.cs-results-stats');
    const list = card.querySelector('.cs-standings');

    const ordinal = ordinalLabel(position);
    title.textContent = position === 1 ? placeTitle(1, true) : placeTitle(position, false);
    eyebrow.textContent = position === 1
      ? t('VICTORY ON {track}', { track: this.trackName.toUpperCase() })
      : t('RACE COMPLETE');
    sub.textContent = position <= 3
      ? t('{name} crossed the line on the podium.', { name: this.card.name })
      : position <= 5
        ? t('{name} finished in the points and earned progress.', { name: this.card.name })
        : t('{name} brought it home and earned progress.', { name: this.card.name });
    title.dataset.place = String(position);

    const bestLap = player.bestLap === Infinity ? this.playerFinishTime : player.bestLap;
    stats.innerHTML = `
      <div class="cs-result-stat"><span>${t('Final position')}</span><strong>${ordinal} <em>/ 6</em></strong></div>
      <div class="cs-result-stat"><span>${t('Total time')}</span><strong>${formatTime(this.playerFinishTime)}</strong></div>
      <div class="cs-result-stat"><span>${t('Best lap')}</span><strong>${formatTime(bestLap)}</strong></div>
      <div class="cs-result-stat"><span>${t('Card')}</span><strong>${this.card.name}</strong></div>
    `;

    this.renderPodium(standings);

    list.innerHTML = '';
    standings.forEach((row) => {
      const li = document.createElement('li');
      li.className = 'cs-standing-row' + (row.car.isPlayer ? ' is-player' : '');
      const posText = ordinalLabel(row.position);
      const timeText = row.time !== null ? formatTime(row.time) : '—';
      li.innerHTML = `
        <span class="cs-standing-pos">${posText}</span>
        <span class="cs-standing-name">${row.car.isPlayer ? `${t('YOU')} · ${this.card.name}` : row.car.name}</span>
        <span class="cs-standing-time">${timeText}</span>
      `;
      list.appendChild(li);
    });

    this.submitServerResult(position, bestLap).catch(() => {});
    this.renderReward(position);
    card.querySelector('[data-action="replay"]').addEventListener('click', () => this.restart());
    card.querySelector('[data-action="change"]').addEventListener('click', () => this.changeCard());
  }

  submitServerResult(position, bestLap) {
    if (!['race', 'time-trial', 'drift'].includes(this.mode)) return Promise.resolve(null);
    if (this.serverResultPromise) return this.serverResultPromise;
    this.serverResultPromise = (async () => {
      const challenge = this.serverChallenge
        ?? (this.serverChallengePromise ? await this.serverChallengePromise : null);
      if (!challenge) return null;
      const result = {
        mode: this.mode,
        trackId: this.trackId,
        cardId: this.cardId,
        position: this.mode === 'race' ? position : 1,
        totalTime: this.playerFinishTime
      };
      if (this.mode === 'drift') {
        result.driftScore = Math.floor(this.driftState?.score ?? 0);
      } else {
        result.bestLap = Number.isFinite(bestLap) ? bestLap : this.playerFinishTime;
        result.laps = this.totalLaps;
      }
      const verified = await submitRaceResult(challenge, result);
      this.serverResult = verified;
      return verified;
    })();
    return this.serverResultPromise;
  }

  renderTimeTrialResults() {
    const player = this.player;
    const lapTimes = player.lapTimes.slice();
    const bestLap = player.bestLap === Infinity
      ? (lapTimes.length ? Math.min(...lapTimes) : this.playerFinishTime)
      : player.bestLap;
    const initial = this.timeTrialState?.initialRecord ?? null;
    const isNewBest = this.timeTrialState?.newBestLap ?? (!initial || bestLap < initial.bestLap - 0.0005);
    const record = this.timeTrialResult?.record ?? getTimeTrialRecord(this.trackId);
    const card = this.resultsEl.querySelector('.cs-results-card');
    card.className = 'cs-results-card cs-results-card--trial';
    const lapsHtml = lapTimes.map((time, i) => {
      const best = Math.abs(time - bestLap) < 0.0005;
      return `<li class="${best ? 'is-best' : ''}"><span>${t('Lap {n}', { n: i + 1 })}</span><strong>${formatTime(time)}</strong></li>`;
    }).join('');
    card.innerHTML = `
      <div class="cs-eyebrow cs-results-eyebrow">${t('TIME TRIAL COMPLETE')}</div>
      <h2 class="cs-results-title" data-place="${isNewBest ? '1' : '2'}">${formatTime(bestLap)}</h2>
      <p class="cs-results-sub">${t('Best lap on {track}', { track: this.trackName })}</p>
      ${isNewBest ? `<span class="cs-record-badge">${t('New personal best!')}</span>` : ''}
      <div class="cs-results-stats">
        <div class="cs-result-stat"><span>${t('Best lap')}</span><strong>${formatTime(bestLap)}</strong></div>
        <div class="cs-result-stat"><span>${t('Total time')}</span><strong>${formatTime(this.playerFinishTime)}</strong></div>
        <div class="cs-result-stat"><span>${t('Personal best')}</span><strong>${record ? formatTime(record.bestLap) : formatTime(bestLap)}</strong></div>
        <div class="cs-result-stat"><span>${t('Card')}</span><strong>${this.card.name}</strong></div>
      </div>
      <section class="cs-lap-times">
        <h3>${t('Lap times')}</h3>
        <ol class="cs-lap-list">${lapsHtml}</ol>
        <p class="cs-record-note">${initial && isNewBest
          ? t('Previous best: {time}', { time: formatTime(initial.bestLap) })
          : t('Record saved on this device.')}</p>
      </section>
      <div class="cs-results-actions">
        <button class="cs-primary-btn" type="button" data-action="retry">${t('Try again')}</button>
        <button class="cs-ghost-btn" type="button" data-action="change">${t('Change card')}</button>
        <button class="cs-ghost-btn" type="button" data-action="home">${t('Home')}</button>
      </div>
    `;
    this.submitServerResult(1, bestLap).catch(() => {});
    card.querySelector('[data-action="retry"]').addEventListener('click', () => this.restart());
    card.querySelector('[data-action="change"]').addEventListener('click', () => this.changeCard());
    card.querySelector('[data-action="home"]').addEventListener('click', () => this.goHome());
  }

  renderDriftResults() {
    const drift = this.driftState;
    const score = Math.floor(drift?.score ?? 0);
    const bestCombo = drift?.bestCombo ?? 1;
    const tier = driftTier(score);
    const initial = drift?.initialRecord ?? null;
    const record = drift?.result?.record ?? getDriftRecord(this.trackId);
    const isNewBest = drift?.isNewBest ?? (score > 0 && (!initial || score > initial.bestScore));
    const card = this.resultsEl.querySelector('.cs-results-card');
    card.className = 'cs-results-card cs-results-card--drift';
    const scoreText = score.toLocaleString('en-US');
    const driftNote = score <= 0
      ? ''
      : initial && isNewBest
        ? t('Previous best: {score}', { score: initial.bestScore.toLocaleString('en-US') })
        : t('Score saved on this device.');
    const targetsHtml = DRIFT_TARGETS.map((target) => {
      const reached = score >= target.points;
      return `<li class="cs-drift-result-target${reached ? ' is-reached' : ''}" style="--target-color:${target.color}">` +
        `<span class="cs-drift-target-dot" aria-hidden="true"></span>` +
        `<span class="cs-drift-target-name">${t(target.label)}</span>` +
        `<strong>${target.points.toLocaleString('en-US')}</strong>` +
        `<em>${reached ? t('Reached') : t('Target')}</em>` +
      `</li>`;
    }).join('');
    card.innerHTML = `
      <div class="cs-eyebrow cs-results-eyebrow">${t('DRIFT CHALLENGE COMPLETE')}</div>
      <h2 class="cs-results-title" data-place="${tier ? '1' : '2'}">${scoreText}</h2>
      <p class="cs-results-sub">${t('Final drift score on {track}', { track: this.trackName })}</p>
      <div class="cs-drift-result-head">
        ${tier
          ? `<span class="cs-drift-rank" style="--target-color:${tier.color}">${t(tier.label)}</span>`
          : `<span class="cs-drift-rank is-none">${t('No target reached')}</span>`}
        ${isNewBest ? `<span class="cs-record-badge">${t('New personal best!')}</span>` : ''}
      </div>
      <div class="cs-results-stats">
        <div class="cs-result-stat"><span>${t('Drift score')}</span><strong>${scoreText}</strong></div>
        <div class="cs-result-stat"><span>${t('Best combo')}</span><strong>×${bestCombo}</strong></div>
        <div class="cs-result-stat"><span>${t('Personal best')}</span><strong>${record ? record.bestScore.toLocaleString('en-US') : scoreText}</strong></div>
        <div class="cs-result-stat"><span>${t('Card')}</span><strong>${this.card.name}</strong></div>
      </div>
      <section class="cs-lap-times">
        <h3>${t('Target thresholds')}</h3>
        <ul class="cs-drift-result-targets">${targetsHtml}</ul>
        ${driftNote ? `<p class="cs-record-note">${driftNote}</p>` : ''}
      </section>
      <div class="cs-results-actions">
        <button class="cs-primary-btn" type="button" data-action="retry">${t('Try again')}</button>
        <button class="cs-ghost-btn" type="button" data-action="change">${t('Change card')}</button>
        <button class="cs-ghost-btn" type="button" data-action="home">${t('Home')}</button>
      </div>
    `;
    this.submitServerResult(1, null).catch(() => {});
    card.querySelector('[data-action="retry"]').addEventListener('click', () => this.restart());
    card.querySelector('[data-action="change"]').addEventListener('click', () => this.changeCard());
    card.querySelector('[data-action="home"]').addEventListener('click', () => this.goHome());
  }

  renderChampionshipResults() {
    const standingsRows = this.computeRaceStandings();
    const orderIds = standingsRows.map((row) => (row.car.isPlayer ? 'player' : `ai-${row.car.driverIndex}`));
    const result = applyChampionshipRound(this.roundIndex, orderIds);
    this.championshipResult = result;
    const card = this.resultsEl.querySelector('.cs-results-card');
    card.className = 'cs-results-card cs-results-card--champ';
    if (!result) {
      card.innerHTML = `<div class="cs-eyebrow cs-results-eyebrow">${t('CHAMPIONSHIP COMPLETE')}</div>` +
        `<h2 class="cs-results-title">${t('CHAMPIONSHIP')}</h2>` +
        `<div class="cs-results-actions"><button class="cs-primary-btn" type="button" data-action="home">${t('Home')}</button></div>`;
      card.querySelector('[data-action="home"]').addEventListener('click', () => this.goHome());
      return;
    }
    const round = this.roundIndex + 1;
    const totalRounds = this.championship.rounds.length;
    const playerRoundPos = result.playerPosition || 1;
    const roundPoints = result.pointsAwarded?.player ?? 0;
    const final = result.final;
    const standings = result.standings;
    const playerEntry = standings.find((entry) => entry.isPlayer);
    const playerOverall = standings.findIndex((entry) => entry.isPlayer) + 1;
    const championEntry = standings.find((entry) => entry.id === result.championId) ?? standings[0];
    const championName = championEntry?.isPlayer ? t('YOU') : (championEntry?.name ?? '');
    const playerWon = final && result.championId === 'player';
    const bestLap = this.player.bestLap === Infinity ? this.playerFinishTime : this.player.bestLap;

    const eyebrow = final ? t('CHAMPIONSHIP COMPLETE') : t('ROUND {n} COMPLETE', { n: round });
    const title = final
      ? (playerWon ? t('CHAMPION') : placeTitle(playerOverall, false))
      : placeTitle(playerRoundPos, false);
    const sub = final
      ? (playerWon ? t('You won the Championship!') : t('{name} is the champion.', { name: championName }))
      : t('{name} finished {place} and scored +{points} points.', {
          name: this.card.name,
          place: ordinalLabel(playerRoundPos),
          points: roundPoints
        });
    const statsHtml = final
      ? `<div class="cs-result-stat"><span>${t('Championship position')}</span><strong>${ordinalLabel(playerOverall)} <em>/ ${standings.length}</em></strong></div>
         <div class="cs-result-stat"><span>${t('Championship points')}</span><strong>${playerEntry?.points ?? 0}</strong></div>
         <div class="cs-result-stat"><span>${t('Round points')}</span><strong>+${roundPoints}</strong></div>
         <div class="cs-result-stat"><span>${t('Best lap')}</span><strong>${formatTime(bestLap)}</strong></div>`
      : `<div class="cs-result-stat"><span>${t('Round position')}</span><strong>${ordinalLabel(playerRoundPos)} <em>/ 6</em></strong></div>
         <div class="cs-result-stat"><span>${t('Round points')}</span><strong>+${roundPoints}</strong></div>
         <div class="cs-result-stat"><span>${t('Championship position')}</span><strong>${ordinalLabel(playerOverall)} <em>/ ${standings.length}</em></strong></div>
         <div class="cs-result-stat"><span>${t('Total points')}</span><strong>${playerEntry?.points ?? 0}</strong></div>`;
    const standingsHtml = standings.map((entry, i) => {
      const gain = result.pointsAwarded?.[entry.id] ?? 0;
      const name = entry.isPlayer ? `${t('YOU')} · ${this.card.name}` : entry.name;
      return `<li class="cs-champ-row${entry.isPlayer ? ' is-player' : ''}${final && entry.id === result.championId ? ' is-champion' : ''}">` +
        `<span class="cs-champ-pos">${i + 1}</span>` +
        `<span class="cs-champ-name">${name}</span>` +
        `<span class="cs-champ-gain">+${gain}</span>` +
        `<strong class="cs-champ-total">${entry.points}</strong>` +
      `</li>`;
    }).join('');
    const trophySection = final
      ? `<section class="cs-trophy-reveal">` +
          trophyCardHTML(playerWon) +
          `<div class="cs-trophy-reveal-text">` +
            `<span class="cs-eyebrow">${t('Trophy card reward')}</span>` +
            `<strong>${playerWon ? t('Trophy card earned') : t('Champion: {name}', { name: championName })}</strong>` +
            `<p>${playerWon ? t('The Championship Trophy Card is yours.') : t('Win the Championship to earn this trophy card.')}</p>` +
          `</div>` +
        `</section>`
      : '';
    const actions = final
      ? `<button class="cs-primary-btn" type="button" data-action="new">${t('New Championship')}</button>` +
        `<button class="cs-ghost-btn" type="button" data-action="home">${t('Home')}</button>`
      : `<button class="cs-primary-btn" type="button" data-action="next">${t('Next race')}</button>` +
        `<button class="cs-ghost-btn" type="button" data-action="home">${t('Home')}</button>`;
    card.innerHTML = `
      <div class="cs-eyebrow cs-results-eyebrow">${eyebrow}</div>
      <h2 class="cs-results-title" data-place="${(final ? playerOverall : playerRoundPos) === 1 ? '1' : '2'}">${title}</h2>
      <p class="cs-results-sub">${sub}</p>
      <div class="cs-results-stats">${statsHtml}</div>
      <section class="cs-champ-standings-wrap">
        <h3>${t('Championship standings')} <em>${t('Round {n} of {total}', { n: final ? totalRounds : round, total: totalRounds })}</em></h3>
        <ol class="cs-champ-standings">${standingsHtml}</ol>
      </section>
      ${trophySection}
      <div class="cs-results-actions">${actions}</div>
    `;
    if (final) {
      card.querySelector('[data-action="new"]').addEventListener('click', () => this.startNewChampionship());
    } else {
      card.querySelector('[data-action="next"]').addEventListener('click', () => this.nextChampionshipRound());
    }
    card.querySelector('[data-action="home"]').addEventListener('click', () => this.goHome());
  }

  // ---------------------------------------------------------- podium/rewards

  renderPodium(standings) {
    const podium = this.resultsEl.querySelector('.cs-podium');
    if (!podium) return;
    podium.replaceChildren();
    const top = standings.slice(0, 3);
    // Visual order: second on the left, first raised in the middle, third right.
    const ordered = [top[1], top[0], top[2]];
    for (const row of ordered) {
      if (!row) continue;
      const card = cardById(row.car.cardId);
      const step = document.createElement('div');
      const placeClass = row.position === 1 ? 'first' : row.position === 2 ? 'second' : 'third';
      step.className = `cs-podium-step is-${placeClass}` + (row.car.isPlayer ? ' is-player' : '');
      step.style.setProperty('--podium-primary', card.colors.primary);
      step.style.setProperty('--podium-glow', card.colors.glow);
      step.innerHTML = `
        <span class="cs-podium-card">
          <img src="${cardFrontDataURL(card, 120, 168)}" alt="" draggable="false">
        </span>
        <span class="cs-podium-name">${row.car.isPlayer ? t('YOU') : row.car.name}</span>
        <span class="cs-podium-time">${formatTime(row.time)}</span>
        <span class="cs-podium-block"><strong>${row.position}</strong><em>${ordinalLabel(row.position)}</em></span>
      `;
      podium.appendChild(step);
    }
  }

  renderReward(position) {
    const section = this.resultsEl.querySelector('.cs-reward');
    if (!section) return;
    this.rewardClaimed = false;
    section.className = 'cs-reward';
    section.replaceChildren();

    const rewardsReady = !!getRewards();

    if (position <= 3) {
      const pool = rewardPoolFor(position);
      if (!pool) {
        section.hidden = true;
        return;
      }
      section.hidden = false;

      const poolCards = pool.cards
        .map((id) => CARDS.find((c) => c.id === id))
        .filter(Boolean);

      const head = document.createElement('div');
      head.className = 'cs-reward-head';
      head.innerHTML = `
        <span class="cs-eyebrow">${placeRewardLabel(position)}</span>
        <strong>${t(pool.label)}</strong>
        <p>${t('Choose one card from your {place} vault. Online it is issued a unique global serial; offline it is saved as a local preview edition.', { place: ordinalLabel(position) })}</p>
      `;
      section.appendChild(head);

      if (poolCards.length === 0) {
        const note = document.createElement('p');
        note.className = 'cs-reward-note';
        note.textContent = t('This reward vault is empty right now.');
        section.appendChild(note);
        return;
      }

      const list = document.createElement('div');
      list.className = 'cs-reward-list';
      let available = 0;
      for (const card of poolCards) {
        const next = getNextSerial(card.id);
        const full = !next || next.full;
        if (!full) available++;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cs-reward-option' + (full ? ' is-full' : '');
        btn.dataset.cardId = card.id;
        btn.disabled = full;
        btn.style.setProperty('--card-primary', card.colors.primary);
        btn.style.setProperty('--card-glow', card.colors.glow);
        btn.setAttribute(
          'aria-label',
          full
            ? t('{name}, full supply, no longer available', { name: card.name })
            : t('{name}, next serial {serial}, choose as reward', { name: card.name, serial: formatSerial(next.serial, next.supply) })
        );
        btn.innerHTML = `
          <img class="cs-reward-art" src="${cardFrontDataURL(card, 96, 134)}" alt="" draggable="false">
          <span class="cs-reward-info">
            <span class="cs-reward-series">${card.series}</span>
            <strong>${card.name}</strong>
            <span class="cs-reward-next">${full
              ? t('Full supply · {count} editions issued', { count: next ? next.supply : card.supply })
              : t('Next serial {serial}', { serial: formatSerial(next.serial, next.supply) })}</span>
          </span>
          <span class="cs-reward-choose">${t(full ? 'Full' : 'Choose')}</span>
        `;
        if (!full) {
          btn.addEventListener('click', () => this.claimReward(card.id, position, pool.label));
        }
        list.appendChild(btn);
      }
      section.appendChild(list);

      if (available === 0) {
        const note = document.createElement('p');
        note.className = 'cs-reward-note';
        note.textContent = t('Every card in this vault is at full supply. All of them stay viewable in your collection.');
        section.appendChild(note);
      }
      return;
    }

    // 4th-6th: reward progress instead of a card choice.
    const points = progressFor(position);
    if (!rewardsReady) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    let updated = null;
    if (!this.progressAwarded) {
      this.progressAwarded = true;
      updated = addProgress(points, 1);
    }
    const head = document.createElement('div');
    head.className = 'cs-reward-head';
    head.innerHTML = `
      <span class="cs-eyebrow">${t('RACE PROGRESS')}</span>
      <strong>${t('+{points} progress', { points })}</strong>
      <p>${t('Finishing {place} grants reward progress. Finish on the podium to pick a card from the 1st, 2nd or 3rd place vault.', { place: ordinalLabel(position), n: position })}</p>
    `;
    section.appendChild(head);

    if (updated) {
      const tiles = document.createElement('div');
      tiles.className = 'cs-progress-stats';
      tiles.innerHTML = `
        <div class="cs-result-stat"><span>${t('Earned this race')}</span><strong>+${points}</strong></div>
        <div class="cs-result-stat"><span>${t('Total progress')}</span><strong>${updated.points}</strong></div>
      `;
      section.appendChild(tiles);
    }
  }

  async claimReward(cardId, position, poolLabel) {
    if (this.rewardClaimed || this.rewardClaimInFlight) return;
    const card = CARDS.find((c) => c.id === cardId);
    const section = this.resultsEl.querySelector('.cs-reward');
    if (!card || !section) return;
    this.rewardClaimInFlight = true;
    for (const btn of section.querySelectorAll('.cs-reward-option')) btn.disabled = true;
    const clickedOption = section.querySelector(`.cs-reward-option[data-card-id="${cardId}"] .cs-reward-choose`);
    if (clickedOption) clickedOption.textContent = t('Claiming…');

    // Store the canonical English source/note so the collection can show them
    // in whichever language is active when the card is viewed.
    const placeEn = position === 1 ? '1st' : position === 2 ? '2nd' : position === 3 ? '3rd' : `${position}th`;
    const source = `${placeEn} Place Reward`;
    const vaultLabel = poolLabel || 'reward';
    const note = `Chosen from ${vaultLabel} after a race on ${this.track.name}.`;

    if (this.serverResultPromise) {
      try {
        await this.serverResultPromise;
      } catch {
        // Offline verification falls back to a local preview edition below.
      }
    }

    let official = null;
    let previewEntry = null;
    let soldOut = false;
    let pendingClaimKey = null;
    const verified = this.serverResult && this.serverResult.verified && this.serverResult.raceResultId;
    if (verified) {
      const claimKey = `claim-${this.serverResult.raceResultId}`;
      const response = await claimRewardServer({
        raceResultId: this.serverResult.raceResultId,
        cardId,
        source,
        note,
        idempotencyKey: claimKey
      });
      if (response.ok) {
        official = response.instance;
      } else if (response.soldOut) {
        soldOut = true;
      } else {
        if (response.retryable) pendingClaimKey = claimKey;
        previewEntry = awardCard(cardId, { source, note, pendingClaimKey });
      }
    } else {
      previewEntry = awardCard(cardId, { source, note });
    }

    if (soldOut) {
      this.rewardClaimInFlight = false;
      for (const btn of section.querySelectorAll('.cs-reward-option')) {
        btn.disabled = btn.dataset.cardId === cardId || btn.classList.contains('is-full');
      }
      const clicked = section.querySelector(`.cs-reward-option[data-card-id="${cardId}"]`);
      if (clicked) {
        clicked.classList.add('is-full');
        const label = clicked.querySelector('.cs-reward-choose');
        if (label) label.textContent = t('Full');
      }
      let noteEl = section.querySelector('.cs-reward-soldout');
      if (!noteEl) {
        noteEl = document.createElement('p');
        noteEl.className = 'cs-reward-note cs-reward-soldout';
        section.appendChild(noteEl);
      }
      noteEl.textContent = t('Global supply for this card is exhausted.');
      return;
    }

    if (!official && !previewEntry) {
      this.rewardClaimInFlight = false;
      for (const btn of section.querySelectorAll('.cs-reward-option')) {
        btn.disabled = btn.classList.contains('is-full');
      }
      return;
    }

    if (!section.isConnected) {
      this.rewardClaimed = true;
      this.rewardClaimInFlight = false;
      return;
    }

    this.rewardClaimed = true;
    this.rewardClaimInFlight = false;
    sfxSelect();
    haptic('go');

    const serialLabel = official
      ? formatSerial(official.serial, official.supply || getDesignSupply(cardId))
      : previewEntry.serialLabel;
    const badge = official ? t('Limited Edition') : t('Preview edition');
    const badgeClass = official ? 'cs-reward-limited' : 'cs-reward-preview';
    const claimNote = official
      ? t('Verified limited edition — issued by the global supply registry.')
      : t('Saved on this device as a local preview edition while offline.');

    section.classList.add('is-claimed');
    section.innerHTML = `
      <div class="cs-reward-head">
        <span class="cs-eyebrow">${t('REWARD CLAIMED')}</span>
        <strong>${card.name}</strong>
      </div>
      <div class="cs-reward-claimed">
        <img class="cs-reward-art" src="${cardFrontDataURL(card, 96, 134)}" alt="" draggable="false">
        <div class="cs-reward-claimed-info">
          <span class="cs-reward-serial">${serialLabel}</span>
          <span class="${badgeClass}">${badge}</span>
          <p>${claimNote}</p>
        </div>
      </div>
    `;
  }

  // --------------------------------------------------------------- resize

  resize(width, height) {
    const camera = this.game.camera;
    const portrait = width < height;
    camera.fov = portrait ? 72 : 58;
    camera.near = 0.1;
    camera.far = 1600;
    camera.updateProjectionMatrix();
  }

  dispose() {
    stopEngine();
    stopTrackMusic();
    this.resetSteeringWheel();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    clearHUD();
    this.hudEl?.classList.remove('cs-racing-hud');
  }
}
