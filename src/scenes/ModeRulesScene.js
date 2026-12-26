// Rules screen for the extra play modes. Each mode has its own explanation,
// thresholds/records or championship schedule, and then hands off to the card
// picker (Time Trial, Drift Challenge, new Championship) or straight into the
// next saved Championship round.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { clearHUD } from '../hud.js';
import { haptic } from '../haptics.js';
import { iconDataURI } from '../icons.js';
import {
  unlockAudio, startMusic, stopMusic, updateMusic, sfxClick
} from '../audio.js';
import { t, ordinalLabel } from '../i18n.js';
import { getSettings } from '../settings.js';
import { TRACKS, getTrackMeta } from '../tracks.js';
import {
  TIME_TRIAL_LAPS, DRIFT_DURATION, DRIFT_TARGETS, CHAMPIONSHIP_ROUNDS,
  CHAMPIONSHIP_POINTS, formatTime, getTimeTrialRecord, getDriftRecord,
  getActiveChampionship, getTrophyCards, abandonChampionship
} from '../modes.js';
import { trophyCardHTML } from '../trophycard.js';
import { updatePadMenu } from '../gamepad.js';
import { CardSelectScene } from './CardSelectScene.js';
import { RaceScene } from './RaceScene.js';
import { TitleScene } from './TitleScene.js';

const MODE_ACCENTS = {
  'time-trial': 0x5fe6ff,
  drift: 0xffb347,
  championship: 0xffd54a
};

export class ModeRulesScene extends Scene {
  constructor(game, params = {}) {
    super(game);
    this.mode = params.mode === 'drift' || params.mode === 'championship'
      ? params.mode
      : 'time-trial';
  }

  create() {
    unlockAudio();
    startMusic();
    this.elapsed = 0;
    this.started = false;
    this.prefs = getSettings();
    this.rootEl = null;

    const accent = MODE_ACCENTS[this.mode] ?? 0x5fe6ff;
    this.root.background = new THREE.Color(0x07030f);
    this.root.fog = new THREE.FogExp2(0x07030f, 0.015);
    this.root.add(new THREE.AmbientLight(0x8f7dff, 1.0));
    const key = new THREE.DirectionalLight(accent, 2.0);
    key.position.set(5, 9, 7);
    this.root.add(key);

    this.grid = new THREE.GridHelper(160, 40, accent, 0x34207a);
    this.grid.position.y = -2.2;
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.26;
    this.grid.material.depthWrite = false;
    this.root.add(this.grid);

    this.buildDom();
    this.bindKeys();
  }

  modeTitle() {
    if (this.mode === 'drift') return t('Drift Challenge');
    if (this.mode === 'championship') return t('Championship');
    return t('Time Trial');
  }

  modeDescription() {
    if (this.mode === 'drift') {
      return t('Slide through corners for {seconds} seconds. Hold drift while steering to score points, chain drifts to raise your multiplier, and stay on the road to keep the combo alive.', { seconds: DRIFT_DURATION });
    }
    if (this.mode === 'championship') {
      return t('Three rounds, six rivals, one champion. Finish high in every race to score points and win the Championship Trophy Card.');
    }
    return t('Race solo against the clock on any circuit. Your fastest lap for every track is saved as a personal best.');
  }

  buildDom() {
    if (this.rootEl) {
      this.rootEl.remove();
      this.rootEl = null;
    }
    const root = document.createElement('div');
    root.className = `cs-screen cs-rules cs-rules-${this.mode}`;

    const body = this.mode === 'drift'
      ? this.driftBody()
      : this.mode === 'championship'
        ? this.championshipBody()
        : this.timeTrialBody();

    root.innerHTML = `
      <header class="cs-header cs-rules-top">
        <button class="cs-icon-btn cs-rules-back" type="button" data-action="back" aria-label="${t('Back to home')}">
          <span class="cs-btn-icon" data-icon="arrow-left"></span>
        </button>
        <div class="cs-rules-title">
          <div class="cs-eyebrow">${t('MODE RULES')}</div>
          <h1>${this.modeTitle()}</h1>
        </div>
        <span class="cs-rules-icon" data-icon="${this.mode === 'drift' ? 'wind' : this.mode === 'championship' ? 'trophy' : 'stopwatch'}" aria-hidden="true"></span>
      </header>
      <div class="cs-rules-scroll">
        <p class="cs-rules-desc">${this.modeDescription()}</p>
        ${body}
      </div>
    `;
    document.getElementById('hud').appendChild(root);
    this.rootEl = root;

    for (const node of root.querySelectorAll('[data-icon]')) {
      const uri = iconDataURI(node.dataset.icon, '#ffffff');
      if (uri) node.style.backgroundImage = `url("${uri}")`;
    }

    root.querySelector('[data-action="back"]').addEventListener('click', () => this.goBack());
    const primary = root.querySelector('[data-action="primary"]');
    if (primary) primary.addEventListener('click', () => this.startPrimary());
    const fresh = root.querySelector('[data-action="new"]');
    if (fresh) fresh.addEventListener('click', () => this.startFresh());
    const abandon = root.querySelector('[data-action="abandon"]');
    if (abandon) {
      abandon.addEventListener('click', () => {
        abandonChampionship();
        haptic('tick');
        sfxClick();
        this.buildDom();
      });
    }
  }

  recordsPanel(kind) {
    const rows = TRACKS.map((track) => {
      let value;
      if (kind === 'drift') {
        const record = getDriftRecord(track.id);
        value = record ? t('Best score: {score}', { score: record.bestScore.toLocaleString('en-US') }) : t('No drift record yet');
      } else {
        const record = getTimeTrialRecord(track.id);
        value = record ? formatTime(record.bestLap) : t('No personal best yet');
      }
      return `<li class="cs-rules-record" style="--track-accent:${track.accent}">` +
        `<span class="cs-rules-record-dot" aria-hidden="true"></span>` +
        `<span class="cs-rules-record-name">${t(track.name)}</span>` +
        `<span class="cs-rules-record-value${value === t('No personal best yet') || value === t('No drift record yet') ? ' is-empty' : ''}">${value}</span>` +
      `</li>`;
    }).join('');
    return `<section class="cs-rules-card">` +
      `<h2>${kind === 'drift' ? t('Track records') : t('Personal best laps')}</h2>` +
      `<ul class="cs-rules-records">${rows}</ul>` +
    `</section>`;
  }

  timeTrialBody() {
    return `
      <section class="cs-rules-card">
        <h2>${t('Rules')}</h2>
        <ul class="cs-rules-list">
          <li>${t('Solo run · {laps} laps', { laps: TIME_TRIAL_LAPS })}</li>
          <li>${t('Every completed lap is timed; your fastest lap on each track becomes your personal best.')}</li>
          <li>${t('Boost and drift are available. No rivals share the road.')}</li>
        </ul>
      </section>
      ${this.recordsPanel('trial')}
      <div class="cs-rules-actions">
        <button class="cs-primary-btn" type="button" data-action="primary">
          <span class="cs-btn-icon" data-icon="stopwatch"></span>
          <span>${t('Start Time Trial')}</span>
        </button>
      </div>
    `;
  }

  driftBody() {
    const targets = DRIFT_TARGETS.map((target) => (
      `<li class="cs-drift-target-row" style="--target-color:${target.color}">` +
        `<span class="cs-drift-target-dot" aria-hidden="true"></span>` +
        `<span class="cs-drift-target-name">${t(target.label)}</span>` +
        `<strong class="cs-drift-target-points">${target.points.toLocaleString('en-US')}</strong>` +
      `</li>`
    )).join('');
    return `
      <section class="cs-rules-card">
        <h2>${t('Rules')}</h2>
        <ul class="cs-rules-list">
          <li>${t('Time limit: {seconds} seconds', { seconds: DRIFT_DURATION })}</li>
          <li>${t('Hold drift while steering at speed to score. Chain drifts to raise your multiplier up to ×5.')}</li>
          <li>${t('Leaving the road ends the combo. Reach the target thresholds before time runs out.')}</li>
        </ul>
      </section>
      <section class="cs-rules-card">
        <h2>${t('Target thresholds')}</h2>
        <ul class="cs-drift-target-list">${targets}</ul>
      </section>
      ${this.recordsPanel('drift')}
      <div class="cs-rules-actions">
        <button class="cs-primary-btn" type="button" data-action="primary">
          <span class="cs-btn-icon" data-icon="wind"></span>
          <span>${t('Start Drift Challenge')}</span>
        </button>
      </div>
    `;
  }

  championshipBody() {
    const active = getActiveChampionship();
    const trophies = getTrophyCards();
    const schedule = CHAMPIONSHIP_ROUNDS.map((round, i) => {
      const track = getTrackMeta(round.trackId);
      return `<li class="cs-rules-schedule-row" style="--track-accent:${track.accent}">` +
        `<span class="cs-rules-schedule-round">${t('Round {n}', { n: i + 1 })}</span>` +
        `<span class="cs-rules-record-dot" aria-hidden="true"></span>` +
        `<span class="cs-rules-record-name">${t(track.name)}</span>` +
        `<span class="cs-rules-record-value">${t('{laps} laps', { laps: round.laps })}</span>` +
      `</li>`;
    }).join('');
    const points = CHAMPIONSHIP_POINTS.map((value, i) => (
      `<span class="cs-champ-point-chip"><em>${ordinalLabel(i + 1)}</em><strong>${value}</strong></span>`
    )).join('');
    const earned = trophies.length > 0;
    const trophyCaption = earned
      ? t('Trophies earned: {count}', { count: trophies.length })
      : t('Win the Championship to earn this trophy card.');
    const activeRow = active
      ? `<div class="cs-champ-active">` +
          `<div class="cs-champ-active-text">` +
            `<span class="cs-eyebrow">${t('IN PROGRESS')}</span>` +
            `<strong>${t('Round {n} of {total}', { n: active.round + 1, total: active.rounds.length })}</strong>` +
            `<span>${t(getTrackMeta(active.rounds[active.round].trackId).name)} · ${t('Card locked in')}</span>` +
          `</div>` +
          `<button class="cs-ghost-btn cs-champ-abandon" type="button" data-action="abandon">${t('Abandon')}</button>` +
        `</div>`
      : '';
    const actions = active
      ? `<button class="cs-primary-btn" type="button" data-action="primary">` +
          `<span class="cs-btn-icon" data-icon="play"></span>` +
          `<span>${t('Continue Championship')}</span>` +
        `</button>` +
        `<button class="cs-ghost-btn" type="button" data-action="new">${t('New Championship')}</button>`
      : `<button class="cs-primary-btn" type="button" data-action="primary">` +
          `<span class="cs-btn-icon" data-icon="trophy"></span>` +
          `<span>${t('Start Championship')}</span>` +
        `</button>`;
    return `
      <div class="cs-rules-card cs-champ-card">
        <h2>${t('Schedule')}</h2>
        <ul class="cs-rules-records">${schedule}</ul>
      </div>
      <div class="cs-rules-card cs-champ-card">
        <h2>${t('Championship points')}</h2>
        <div class="cs-champ-points">${points}</div>
        <p class="cs-rules-note">${t('Your card is locked in for all {rounds} rounds.', { rounds: CHAMPIONSHIP_ROUNDS.length })}</p>
      </div>
      <div class="cs-rules-card cs-trophy-prize">
        <div class="cs-trophy-prize-text">
          <span class="cs-eyebrow">${t('Trophy card reward')}</span>
          <p>${trophyCaption}</p>
        </div>
        ${trophyCardHTML(earned)}
      </div>
      ${activeRow}
      <div class="cs-rules-actions">${actions}</div>
    `;
  }

  bindKeys() {
    this.onKeyDown = (event) => {
      if (event.code === 'Escape') {
        event.preventDefault();
        if (!event.repeat) this.goBack();
        return;
      }
      if (event.code === 'Enter' || event.code === 'Space') {
        const target = event.target;
        if (target && target.closest && target.closest('button')) return;
        event.preventDefault();
        if (!event.repeat) this.startPrimary();
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  startPrimary() {
    if (this.started) return;
    if (this.mode === 'championship') {
      const active = getActiveChampionship();
      if (active) {
        this.started = true;
        sfxClick();
        haptic('tick');
        stopMusic();
        this.game.start(RaceScene, {
          mode: 'championship',
          cardId: active.cardId,
          round: active.round
        });
        return;
      }
    }
    this.startFresh();
  }

  startFresh() {
    if (this.started) return;
    this.started = true;
    sfxClick();
    haptic('tick');
    stopMusic();
    if (this.mode === 'championship') {
      abandonChampionship();
      this.game.start(CardSelectScene, { mode: 'championship', fresh: true });
    } else {
      this.game.start(CardSelectScene, { mode: this.mode });
    }
  }

  goBack() {
    sfxClick();
    stopMusic();
    this.game.start(TitleScene);
  }

  update(dt) {
    updateMusic(dt);
    this.elapsed += dt;
    updatePadMenu(this.rootEl, {
      preferred: '[data-action="primary"]',
      onBack: () => this.goBack()
    });
    if (this.game.scene !== this) return;
    if (!this.prefs.reduceMotion) this.grid.rotation.y = Math.sin(this.elapsed * 0.08) * 0.06;
    const camera = this.game.camera;
    camera.position.set(0, 2.6, 11.5);
    camera.lookAt(0, 0.6, -1.5);
  }

  resize(width, height) {
    const camera = this.game.camera;
    camera.fov = 46;
    camera.near = 0.1;
    camera.far = 700;
    camera.updateProjectionMatrix();
  }

  dispose() {
    stopMusic();
    window.removeEventListener('keydown', this.onKeyDown);
    clearHUD();
  }
}
