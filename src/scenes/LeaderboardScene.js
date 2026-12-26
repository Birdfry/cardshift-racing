// Global rankings for verified online Time Trial, Drift Challenge and Race results.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { clearHUD } from '../hud.js';
import { iconDataURI } from '../icons.js';
import { TRACKS, getSelectedTrackId } from '../tracks.js';
import { CARDS } from '../data/cards.js';
import { cardFrontDataURL } from '../cardsvg.js';
import { fetchLeaderboards } from '../backend.js';
import { t, getLang } from '../i18n.js';
import { formatTime } from '../modes.js';
import { getSettings } from '../settings.js';
import { haptic } from '../haptics.js';
import { startMusic, stopMusic, updateMusic, sfxClick, sfxSelect } from '../audio.js';
import { updatePadMenu } from '../gamepad.js';
import { TitleScene } from './TitleScene.js';

const MODES = ['time-trial', 'drift', 'race'];
const MODE_KEYS = {
  'time-trial': 'Time Trial',
  drift: 'Drift Challenge',
  race: 'Race'
};

export class LeaderboardScene extends Scene {
  create() {
    startMusic();
    this.elapsed = 0;
    this.requestId = 0;
    this.page = 1;
    this.pageSize = 50;
    this.mode = 'time-trial';
    this.trackId = getSelectedTrackId();
    this.response = null;
    this.loading = false;
    this.prefs = getSettings();
    this.cardArt = new Map(CARDS.map((card) => [card.id, cardFrontDataURL(card, 84, 118)]));

    this.root.background = new THREE.Color(0x07030f);
    this.root.fog = new THREE.FogExp2(0x07030f, 0.015);
    this.root.add(new THREE.AmbientLight(0x8f7dff, 1.0));
    const key = new THREE.DirectionalLight(0xff8fe0, 1.9);
    key.position.set(5, 9, 7);
    this.root.add(key);
    this.grid = new THREE.GridHelper(160, 40, 0xff5fd6, 0x34207a);
    this.grid.position.y = -2.2;
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.24;
    this.grid.material.depthWrite = false;
    this.root.add(this.grid);

    this.buildDom();
    this.bindKeys();
    this.loadPage();
  }

  buildDom() {
    const root = document.createElement('div');
    root.className = 'cs-screen cs-leaderboard';
    root.innerHTML = `
      <header class="cs-leader-top">
        <button class="cs-icon-btn cs-leader-back" type="button" data-action="back" aria-label="${t('Back to home')}">
          <span class="cs-btn-icon" data-icon="arrow-left"></span>
        </button>
        <div class="cs-leader-title">
          <div class="cs-eyebrow">${t('GLOBAL LEADERBOARDS')}</div>
          <h1>${t('Leaderboards')}</h1>
        </div>
        <div class="cs-leader-head-actions">
          <span class="cs-leader-status" data-sync data-state="syncing" role="status" aria-live="polite">${t('Syncing…')}</span>
          <button class="cs-icon-btn cs-leader-refresh" type="button" data-action="refresh" aria-label="${t('Refresh leaderboard')}" title="${t('Refresh leaderboard')}">
            <span class="cs-btn-icon" data-icon="rotate-cw"></span>
          </button>
        </div>
      </header>
      <nav class="cs-leader-tabs cs-leader-tracks" data-track-tabs role="tablist" aria-label="${t('Choose a track')}">
        ${TRACKS.map((track) => `<button class="cs-leader-tab cs-leader-track" type="button" role="tab" aria-selected="false" data-track="${track.id}" style="--track-accent:${track.accent}">${t(track.name)}</button>`).join('')}
      </nav>
      <nav class="cs-leader-tabs cs-leader-modes" data-mode-tabs role="tablist" aria-label="${t('Game modes')}">
        ${MODES.map((mode) => `<button class="cs-leader-tab cs-leader-mode" type="button" role="tab" aria-selected="false" data-mode="${mode}">${t(MODE_KEYS[mode])}</button>`).join('')}
      </nav>
      <main class="cs-leader-main">
        <div class="cs-leader-table-head" aria-hidden="true">
          <span>${t('RANK')}</span><span></span><span>${t('RACER')}</span><span data-metric-label>${this.metricLabel()}</span>
        </div>
        <div class="cs-leader-list" data-leader-list tabindex="0" aria-label="${t('Leaderboards')}">
          <div class="cs-leader-rows" data-rows></div>
          <div class="cs-leader-empty" data-state>${t('Loading leaderboard…')}</div>
        </div>
        <div class="cs-leader-self" data-self hidden></div>
      </main>
      <footer class="cs-leader-pages">
        <button class="cs-ghost-btn cs-leader-page-btn" type="button" data-action="previous" aria-label="${t('Previous page')}">
          <span class="cs-btn-icon" data-icon="chevron-left"></span><span>${t('Previous')}</span>
        </button>
        <span class="cs-leader-page-label" data-page-label></span>
        <button class="cs-ghost-btn cs-leader-page-btn" type="button" data-action="next" aria-label="${t('Next page')}">
          <span>${t('Next')}</span><span class="cs-btn-icon" data-icon="chevron-right"></span>
        </button>
      </footer>
    `;
    document.getElementById('hud').appendChild(root);
    this.rootEl = root;
    this.rowsEl = root.querySelector('[data-rows]');
    this.stateEl = root.querySelector('[data-state]');
    this.statusEl = root.querySelector('[data-sync]');
    this.selfEl = root.querySelector('[data-self]');
    this.pageLabel = root.querySelector('[data-page-label]');
    this.metricLabelEl = root.querySelector('[data-metric-label]');
    this.previousBtn = root.querySelector('[data-action="previous"]');
    this.nextBtn = root.querySelector('[data-action="next"]');

    for (const node of root.querySelectorAll('[data-icon]')) {
      const uri = iconDataURI(node.dataset.icon, '#ffffff');
      if (uri) node.style.backgroundImage = `url("${uri}")`;
    }

    root.querySelector('[data-action="back"]').addEventListener('click', () => this.goBack());
    root.querySelector('[data-action="refresh"]').addEventListener('click', () => this.refresh());
    this.previousBtn.addEventListener('click', () => this.changePage(-1));
    this.nextBtn.addEventListener('click', () => this.changePage(1));
    for (const button of root.querySelectorAll('[data-track]')) {
      button.addEventListener('click', () => this.selectTrack(button.dataset.track));
    }
    for (const button of root.querySelectorAll('[data-mode]')) {
      button.addEventListener('click', () => this.selectMode(button.dataset.mode));
    }
    this.updateSelectedTabs();
  }

  metricLabel() {
    if (this.mode === 'drift') return t('SCORE');
    if (this.mode === 'time-trial') return t('BEST LAP');
    return t('BEST TIME');
  }

  updateSelectedTabs() {
    if (!this.rootEl) return;
    for (const button of this.rootEl.querySelectorAll('[data-track]')) {
      const selected = button.dataset.track === this.trackId;
      button.setAttribute('aria-selected', selected ? 'true' : 'false');
      button.classList.toggle('is-selected', selected);
    }
    for (const button of this.rootEl.querySelectorAll('[data-mode]')) {
      const selected = button.dataset.mode === this.mode;
      button.setAttribute('aria-selected', selected ? 'true' : 'false');
      button.classList.toggle('is-selected', selected);
    }
    this.metricLabelEl.textContent = this.metricLabel();
  }

  selectTrack(trackId) {
    if (!TRACKS.some((track) => track.id === trackId) || trackId === this.trackId) return;
    this.trackId = trackId;
    this.page = 1;
    this.updateSelectedTabs();
    sfxSelect();
    haptic('tick');
    this.loadPage();
  }

  selectMode(mode) {
    if (!MODES.includes(mode) || mode === this.mode) return;
    this.mode = mode;
    this.page = 1;
    this.updateSelectedTabs();
    sfxSelect();
    haptic('tick');
    this.loadPage();
  }

  async loadPage() {
    const requestId = ++this.requestId;
    this.loading = true;
    this.response = null;
    this.renderResults();
    const result = await fetchLeaderboards({
      trackId: this.trackId,
      mode: this.mode,
      page: this.page,
      pageSize: this.pageSize
    });
    if (requestId !== this.requestId || !this.rootEl?.isConnected) return;
    this.loading = false;
    this.response = result;
    this.page = Math.max(1, Number(result.page) || this.page);
    this.renderResults();
  }

  refresh() {
    sfxClick();
    haptic('tick');
    this.loadPage();
  }

  changePage(delta) {
    if (this.loading) return;
    const pageCount = Math.max(1, Number(this.response?.pageCount) || 1);
    const nextPage = Math.max(1, Math.min(pageCount, this.page + delta));
    if (nextPage === this.page) return;
    this.page = nextPage;
    sfxClick();
    haptic('tick');
    this.loadPage();
  }

  renderResults() {
    if (!this.rootEl) return;
    this.statusEl.dataset.state = this.loading ? 'syncing' : this.response?.offline ? 'offline' : this.response?.ok ? 'online' : 'offline';
    this.statusEl.textContent = this.loading
      ? t('Syncing…')
      : this.response?.offline || !this.response?.ok
        ? t('Offline')
        : t('Online');

    this.rowsEl.replaceChildren();
    this.selfEl.replaceChildren();
    this.selfEl.hidden = true;
    const entries = Array.isArray(this.response?.entries) ? this.response.entries : [];
    const fragment = document.createDocumentFragment();
    for (const entry of entries) {
      const isSelf = !!this.response?.myEntry && entry.playerId === this.response.myEntry.playerId;
      fragment.appendChild(this.createRow(entry, isSelf));
    }
    this.rowsEl.appendChild(fragment);

    if (this.loading) {
      this.stateEl.hidden = false;
      this.stateEl.textContent = t('Loading leaderboard…');
    } else if (!entries.length) {
      this.stateEl.hidden = false;
      this.stateEl.textContent = this.response?.offline || !this.response?.ok
        ? t('No saved leaderboard results for this selection.')
        : t('No leaderboard results yet.');
    } else {
      this.stateEl.hidden = true;
      const own = this.response?.myEntry;
      if (own && !entries.some((entry) => entry.playerId === own.playerId)) {
        this.selfEl.hidden = false;
        const label = document.createElement('div');
        label.className = 'cs-leader-self-label';
        label.textContent = t('Your rank: #{rank}', { rank: own.rank });
        this.selfEl.append(label, this.createRow(own, true));
      }
    }

    const pageCount = Math.max(1, Number(this.response?.pageCount) || 1);
    this.pageLabel.textContent = t('Page {page} of {total}', { page: this.page, total: pageCount });
    this.previousBtn.disabled = this.loading || this.page <= 1;
    this.nextBtn.disabled = this.loading || this.page >= pageCount;
    this.metricLabelEl.textContent = this.metricLabel();
  }

  createRow(entry, isSelf) {
    const row = document.createElement('div');
    row.className = `cs-leader-row${isSelf ? ' is-player' : ''}`;
    row.setAttribute('role', 'listitem');

    const rank = document.createElement('span');
    rank.className = 'cs-leader-rank';
    rank.textContent = `#${entry.rank}`;

    const art = document.createElement('img');
    art.className = 'cs-leader-card';
    art.alt = '';
    art.draggable = false;
    if (this.cardArt.has(entry.cardId)) art.src = this.cardArt.get(entry.cardId);
    else art.hidden = true;

    const identity = document.createElement('span');
    identity.className = 'cs-leader-identity';
    const name = document.createElement('strong');
    name.className = 'cs-leader-name';
    name.textContent = entry.racerName || 'Racer';
    const date = document.createElement('small');
    date.className = 'cs-leader-date';
    const timestamp = Number(entry.verifiedAt);
    if (Number.isFinite(timestamp) && timestamp > 0) {
      try {
        date.textContent = new Date(timestamp).toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US', {
          year: 'numeric', month: 'short', day: 'numeric'
        });
      } catch {
        date.textContent = '';
      }
    }
    identity.append(name, date);

    const value = document.createElement('strong');
    value.className = 'cs-leader-value';
    if (this.mode === 'drift') value.textContent = Math.floor(Number(entry.driftScore) || 0).toLocaleString('en-US');
    else value.textContent = formatTime(Number(this.mode === 'time-trial' ? entry.bestLap : entry.totalTime));

    row.append(rank, art, identity, value);
    return row;
  }

  bindKeys() {
    this.onKeyDown = (event) => {
      if (event.code === 'Escape') {
        event.preventDefault();
        if (!event.repeat) this.goBack();
        return;
      }
      const trackIndex = /^Digit([1-5])$/.exec(event.code);
      if (trackIndex) {
        event.preventDefault();
        if (!event.repeat) this.selectTrack(TRACKS[Number(trackIndex[1]) - 1]?.id);
        return;
      }
      const modeKeys = { KeyQ: 'time-trial', KeyE: 'drift', KeyF: 'race' };
      if (modeKeys[event.code]) {
        event.preventDefault();
        if (!event.repeat) this.selectMode(modeKeys[event.code]);
        return;
      }
      if (event.code === 'KeyR') {
        event.preventDefault();
        if (!event.repeat) this.refresh();
        return;
      }
      if (event.code === 'PageUp' || event.code === 'PageDown') {
        event.preventDefault();
        if (!event.repeat) this.changePage(event.code === 'PageUp' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  goBack() {
    stopMusic();
    sfxClick();
    haptic('tick');
    this.game.start(TitleScene);
  }

  update(dt) {
    updateMusic(dt);
    updatePadMenu(this.rootEl, {
      preferred: '.cs-leader-mode.is-selected',
      onBack: () => this.goBack()
    });
    if (this.game.scene !== this) return;
    this.elapsed += dt;
    if (!this.prefs.reduceMotion) this.grid.rotation.y = Math.sin(this.elapsed * 0.08) * 0.06;
    const camera = this.game.camera;
    camera.position.set(0, 2.6, 11.5);
    camera.lookAt(0, 0.6, -1.5);
  }

  resize(width, height) {
    const camera = this.game.camera;
    const narrow = width < height;
    camera.fov = narrow ? 48 : 46;
    camera.near = 0.1;
    camera.far = 700;
    camera.position.set(0, narrow ? 2.9 : 2.6, narrow ? 12.5 : 11.5);
    camera.lookAt(0, 0.6, -1.5);
    camera.updateProjectionMatrix();
  }

  dispose() {
    stopMusic();
    this.requestId += 1;
    window.removeEventListener('keydown', this.onKeyDown);
    clearHUD();
  }
}
