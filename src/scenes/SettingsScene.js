// Settings: display language, quality preset, reduce motion and the
// particles/effects toggle. Every change is saved to the local IndexedDB save
// and applied live.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { clearHUD } from '../hud.js';
import { haptic } from '../haptics.js';
import { iconDataURI } from '../icons.js';
import {
  unlockAudio, startMusic, stopMusic, updateMusic, sfxClick, sfxSelect
} from '../audio.js';
import { t, getLang } from '../i18n.js';
import {
  getSettings, setLanguageSetting, setQualitySetting, setReduceMotion, setParticles
} from '../settings.js';
import {
  getBackendStatus, onBackendStatusChange, syncBackend, getRecoveryCode, restoreFromRecoveryCode
} from '../backend.js';
import { preloadCardArt } from '../cardart.js';
import { CARDS } from '../data/cards.js';
import { TitleScene } from './TitleScene.js';
import { CardSelectScene } from './CardSelectScene.js';
import { updatePadMenu, isGamepadConnected, getGamepadStatus } from '../gamepad.js';

const QUALITY_TEXT = {
  low: 'Low quality: lower resolution and fewer particles.',
  medium: 'Medium quality: balanced resolution and effects.',
  high: 'High quality: full resolution and effects.'
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSyncTime(timestamp) {
  if (!timestamp) return t('Never');
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return t('Never');
  try {
    const locale = getLang() === 'zh' ? 'zh-CN' : 'en-US';
    return date.toLocaleString(locale, {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  } catch {
    return date.toLocaleString();
  }
}

export class SettingsScene extends Scene {
  constructor(game, params = {}) {
    super(game);
    this.from = params.from ?? 'title';
    this.mode = params.mode ?? null;
  }

  create() {
    unlockAudio();
    startMusic();
    this.elapsed = 0;
    this.busy = false;
    this.rootEl = null;
    this.padIndicator = null;
    this.lastPadLabel = null;
    this.cloudBusy = false;
    this.cloudMessage = null;
    this.restoreValue = '';
    this.cloudUnsubscribe = null;

    this.root.background = new THREE.Color(0x07030f);
    this.root.fog = new THREE.FogExp2(0x07030f, 0.016);
    this.root.add(new THREE.AmbientLight(0x8f7dff, 1.0));
    const key = new THREE.DirectionalLight(0xff8fe0, 2.0);
    key.position.set(5, 9, 7);
    this.root.add(key);

    const grid = new THREE.GridHelper(160, 40, 0xff5fd6, 0x34207a);
    grid.position.y = -2.2;
    grid.material.transparent = true;
    grid.material.opacity = 0.28;
    grid.material.depthWrite = false;
    this.root.add(grid);

    this.buildDom();
    this.bindKeys();
    this.cloudUnsubscribe = onBackendStatusChange(() => {
      if (!this.rootEl || !this.rootEl.isConnected) return;
      this.updateCloudStatus();
    });
    syncBackend();
  }

  buildDom() {
    if (this.rootEl) {
      this.rootEl.remove();
      this.rootEl = null;
    }
    const s = getSettings();
    const recoveryCode = getRecoveryCode();
    const root = document.createElement('div');
    root.className = 'cs-screen cs-settings';
    const qualityButtons = ['low', 'medium', 'high'].map((q) => {
      const label = q === 'low' ? 'Low' : q === 'medium' ? 'Medium' : 'High';
      return `<button class="cs-setting-option${s.quality === q ? ' is-selected' : ''}" type="button" role="radio" aria-checked="${s.quality === q}" data-quality="${q}">${t(label)}</button>`;
    }).join('');

    root.innerHTML = `
      <header class="cs-header cs-settings-top">
        <button class="cs-icon-btn cs-settings-back" type="button" data-action="back" aria-label="${t('Back')}">
          <span class="cs-btn-icon" data-icon="arrow-left"></span>
        </button>
        <div class="cs-settings-title">
          <div class="cs-eyebrow">${t('OPTIONS')}</div>
          <h1>${t('Settings')}</h1>
        </div>
        <span class="cs-pad-indicator cs-settings-pad" data-pad-indicator role="status" aria-live="polite">
          <span class="cs-pad-icon" data-icon="gamepad-2"></span>
        </span>
      </header>
      <div class="cs-settings-scroll">
        <section class="cs-settings-card">
          <h2>${t('Language')}</h2>
          <p>${t('Switch every menu, button and card into English or Simplified Chinese.')}</p>
          <div class="cs-setting-options" role="radiogroup" aria-label="${t('Language')}">
            <button class="cs-setting-option${s.language === 'en' ? ' is-selected' : ''}" type="button" role="radio" aria-checked="${s.language === 'en'}" data-language="en">English</button>
            <button class="cs-setting-option${s.language === 'zh' ? ' is-selected' : ''}" type="button" role="radio" aria-checked="${s.language === 'zh'}" data-language="zh">简体中文</button>
          </div>
        </section>

        <section class="cs-settings-card">
          <h2>${t('Graphics quality')}</h2>
          <p>${t('Choose how much detail and resolution the game uses.')}</p>
          <div class="cs-setting-options cs-setting-options--3" role="radiogroup" aria-label="${t('Graphics quality')}">
            ${qualityButtons}
          </div>
          <p class="cs-setting-detail">${t(QUALITY_TEXT[s.quality])}</p>
        </section>

        <section class="cs-settings-card">
          <h2>${t('Visual effects')}</h2>
          <div class="cs-setting-toggle-row">
            <div>
              <strong>${t('Reduce motion')}</strong>
              <span>${t('Calms camera movement and screen animation.')}</span>
            </div>
            <button class="cs-setting-switch${s.reduceMotion ? ' is-on' : ''}" type="button" role="switch" aria-checked="${s.reduceMotion}" aria-label="${t('Reduce motion')}" data-toggle="reduceMotion"><i></i></button>
          </div>
          <div class="cs-setting-toggle-row">
            <div>
              <strong>${t('Particles and effects')}</strong>
              <span>${t('Shows racing trails, ambience and transformation bursts.')}</span>
            </div>
            <button class="cs-setting-switch${s.particles ? ' is-on' : ''}" type="button" role="switch" aria-checked="${s.particles}" aria-label="${t('Particles and effects')}" data-toggle="particles"><i></i></button>
          </div>
        </section>

        <section class="cs-settings-card cs-cloud-card">
          <h2>${t('Cloud save & recovery')}</h2>
          <p>${t('Your anonymous player identity is stored on this device. Keep this recovery code private and use it to bring your official cards, claims, trophies and records to another device.')}</p>
          <div class="cs-cloud-status">
            <span class="cs-cloud-pill" data-cloud-pill data-state="offline" role="status">${t('Offline')}</span>
            <span class="cs-cloud-last" data-cloud-last></span>
          </div>
          <label class="cs-cloud-label" for="cs-cloud-recovery-code">${t('Recovery code')}</label>
          <div class="cs-cloud-row">
            <input id="cs-cloud-recovery-code" class="cs-cloud-input cs-cloud-code" type="text" readonly value="${esc(recoveryCode)}" aria-label="${t('Recovery code')}">
            <button class="cs-setting-option cs-cloud-action cs-cloud-copy" type="button" data-action="copy-code" aria-label="${t('Copy recovery code')}">
              <span class="cs-btn-icon" data-icon="copy"></span>
              <span>${t('Copy')}</span>
            </button>
          </div>
          <p class="cs-cloud-note">${t('Restoring switches this device to that player identity. Local preview editions stay here and remain clearly marked as Preview Editions.')}</p>
          <label class="cs-cloud-label" for="cs-cloud-restore-code">${t('Restore on another device')}</label>
          <div class="cs-cloud-row">
            <input id="cs-cloud-restore-code" class="cs-cloud-input cs-cloud-restore-input" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="96" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" value="${esc(this.restoreValue)}" aria-label="${t('Recovery code to restore')}">
            <button class="cs-setting-option cs-cloud-action cs-cloud-restore-btn" type="button" data-action="restore-code" ${this.cloudBusy ? 'disabled' : ''}>${this.cloudBusy ? t('Restoring…') : t('Restore')}</button>
          </div>
          <p class="cs-cloud-message" data-cloud-message role="status"${this.cloudMessage ? '' : ' hidden'}></p>
        </section>

        <p class="cs-settings-save">${t('Your progress and settings are saved on this device.')}</p>
      </div>
    `;
    document.getElementById('hud').appendChild(root);
    this.rootEl = root;

    for (const node of root.querySelectorAll('[data-icon]')) {
      const uri = iconDataURI(node.dataset.icon, '#ffffff');
      if (uri) node.style.backgroundImage = `url("${uri}")`;
    }
    const padIcon = root.querySelector('.cs-pad-icon');
    if (padIcon) {
      const uri = iconDataURI('gamepad-2', '#5fe6ff');
      if (uri) padIcon.style.backgroundImage = `url("${uri}")`;
    }
    this.padIndicator = root.querySelector('[data-pad-indicator]');
    this.lastPadLabel = null;
    this.updatePadIndicator();

    root.querySelector('[data-action="back"]').addEventListener('click', () => this.goBack());
    for (const btn of root.querySelectorAll('[data-language]')) {
      btn.addEventListener('click', () => this.chooseLanguage(btn.dataset.language));
    }
    for (const btn of root.querySelectorAll('[data-quality]')) {
      btn.addEventListener('click', () => {
        if (getSettings().quality === btn.dataset.quality) return;
        setQualitySetting(btn.dataset.quality);
        haptic('tick');
        sfxSelect();
        this.buildDom();
      });
    }
    for (const btn of root.querySelectorAll('[data-toggle]')) {
      btn.addEventListener('click', () => {
        const s2 = getSettings();
        if (btn.dataset.toggle === 'reduceMotion') {
          setReduceMotion(!s2.reduceMotion);
        } else {
          setParticles(!s2.particles);
        }
        haptic('tick');
        sfxClick();
        this.buildDom();
      });
    }

    const copyBtn = root.querySelector('.cs-cloud-copy');
    if (copyBtn) copyBtn.addEventListener('click', () => this.copyRecoveryCode());
    const restoreBtn = root.querySelector('.cs-cloud-restore-btn');
    if (restoreBtn) restoreBtn.addEventListener('click', () => this.restoreCode());
    const restoreInput = root.querySelector('.cs-cloud-restore-input');
    if (restoreInput) {
      restoreInput.addEventListener('input', () => {
        this.restoreValue = restoreInput.value;
      });
      restoreInput.addEventListener('keydown', (event) => {
        if (event.code === 'Enter') {
          event.preventDefault();
          this.restoreCode();
        }
      });
    }
    this.updateCloudStatus();
    this.renderCloudMessage();
  }

  updateCloudStatus() {
    if (!this.rootEl) return;
    const status = getBackendStatus();
    const state = status.online ? 'online' : status.status === 'syncing' ? 'syncing' : 'offline';
    const pill = this.rootEl.querySelector('[data-cloud-pill]');
    if (pill) {
      pill.textContent = state === 'online' ? t('Online') : state === 'syncing' ? t('Syncing…') : t('Offline');
      pill.dataset.state = state;
      if (status.lastError) pill.title = status.lastError;
      else pill.removeAttribute('title');
    }
    const last = this.rootEl.querySelector('[data-cloud-last]');
    if (last) last.textContent = t('Last sync: {time}', { time: formatSyncTime(status.lastSyncAt) });
    const codeInput = this.rootEl.querySelector('.cs-cloud-code');
    if (codeInput) {
      const code = getRecoveryCode();
      if (codeInput.value !== code) codeInput.value = code;
    }
  }

  renderCloudMessage() {
    if (!this.rootEl) return;
    const el = this.rootEl.querySelector('[data-cloud-message]');
    if (!el) return;
    if (!this.cloudMessage || !this.cloudMessage.text) {
      el.hidden = true;
      el.textContent = '';
      el.className = 'cs-cloud-message';
      return;
    }
    el.hidden = false;
    el.textContent = this.cloudMessage.text;
    el.className = `cs-cloud-message is-${this.cloudMessage.kind || 'info'}`;
  }

  setCloudMessage(text, kind = 'info') {
    this.cloudMessage = text ? { text, kind } : null;
    this.renderCloudMessage();
  }

  setCloudBusy(busy) {
    this.cloudBusy = busy;
    if (!this.rootEl) return;
    const btn = this.rootEl.querySelector('.cs-cloud-restore-btn');
    if (btn) {
      btn.disabled = busy;
      btn.textContent = busy ? t('Restoring…') : t('Restore');
    }
    const input = this.rootEl.querySelector('.cs-cloud-restore-input');
    if (input) input.readOnly = busy;
  }

  fallbackCopy(text) {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return !!ok;
    } catch {
      return false;
    }
  }

  async copyRecoveryCode() {
    const code = getRecoveryCode();
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(code);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) copied = this.fallbackCopy(code);
    haptic('tick');
    sfxClick();
    if (copied) {
      this.setCloudMessage(t('Recovery code copied.'), 'success');
      return;
    }
    const input = this.rootEl ? this.rootEl.querySelector('.cs-cloud-code') : null;
    if (input) {
      try {
        input.focus();
        input.select();
      } catch {
        // Selection is best-effort when clipboard access is blocked.
      }
    }
    this.setCloudMessage(t('Could not copy automatically. Select the code and copy it.'), 'error');
  }

  async restoreCode() {
    if (this.cloudBusy || !this.rootEl) return;
    const input = this.rootEl.querySelector('.cs-cloud-restore-input');
    const value = (input ? input.value : this.restoreValue).trim();
    this.restoreValue = value;
    if (!value) {
      this.setCloudMessage(t('Enter a recovery code to restore.'), 'error');
      if (input) {
        try { input.focus(); } catch { /* focus is best-effort */ }
      }
      return;
    }
    this.setCloudBusy(true);
    this.setCloudMessage(t('Restoring your profile…'), 'info');
    haptic('tick');
    sfxSelect();
    let result = null;
    try {
      result = await restoreFromRecoveryCode(value);
    } catch {
      result = null;
    }
    this.setCloudBusy(false);
    if (!this.rootEl || !this.rootEl.isConnected) return;
    if (!result || !result.ok) {
      this.setCloudMessage(t('That recovery code is not valid. Check it and try again.'), 'error');
      haptic('tick');
      return;
    }
    this.restoreValue = '';
    const inputNow = this.rootEl.querySelector('.cs-cloud-restore-input');
    if (inputNow) inputNow.value = '';
    if (result.synced) {
      this.setCloudMessage(t('Profile restored. Official cards, claims, trophies and records are now synced to this device. Local preview editions stay marked on this device.'), 'success');
    } else {
      this.setCloudMessage(t('Recovery code saved, but sync could not finish yet. It will complete when you reconnect.'), 'info');
    }
    this.updateCloudStatus();
    haptic('tick');
  }

  async chooseLanguage(language) {
    if (this.busy || getSettings().language === language) return;
    this.busy = true;
    setLanguageSetting(language);
    haptic('tick');
    sfxSelect();
    this.buildDom();
    // Rasterise the card fronts in the new language for WebGL card textures.
    await preloadCardArt(CARDS);
    this.busy = false;
  }

  bindKeys() {
    this.onKeyDown = (event) => {
      if (event.code === 'Escape') {
        event.preventDefault();
        if (!event.repeat) this.goBack();
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  updatePadIndicator() {
    if (!this.padIndicator) return;
    const connected = isGamepadConnected();
    const status = getGamepadStatus();
    const base = connected ? t('Controller connected') : t('No controller connected');
    const label = connected && status.name ? `${base}: ${status.name}` : base;
    if (label === this.lastPadLabel) return;
    this.lastPadLabel = label;
    this.padIndicator.classList.toggle('is-connected', connected);
    this.padIndicator.setAttribute('aria-label', label);
    this.padIndicator.title = label;
  }

  goBack() {
    if (this.busy) return;
    sfxClick();
    if (this.from === 'select') this.game.start(CardSelectScene, this.mode ? { mode: this.mode } : undefined);
    else this.game.start(TitleScene);
  }

  update(dt) {
    updateMusic(dt);
    this.elapsed += dt;
    updatePadMenu(this.rootEl, {
      preferred: '.cs-setting-option.is-selected',
      onBack: () => this.goBack()
    });
    this.updatePadIndicator();
    if (this.game.scene !== this) return;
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
    if (this.cloudUnsubscribe) {
      this.cloudUnsubscribe();
      this.cloudUnsubscribe = null;
    }
    clearHUD();
  }
}
