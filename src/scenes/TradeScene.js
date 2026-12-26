// Card trading: official limited-edition cards can be offered under a short
// trade code and swapped atomically with another player through the backend.
// Local preview editions live only in this device's save, so they are never
// listed as tradeable and cannot be offered or accepted.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { clearHUD } from '../hud.js';
import { haptic } from '../haptics.js';
import { iconDataURI } from '../icons.js';
import { unlockAudio, sfxClick, sfxSelect } from '../audio.js';
import { t } from '../i18n.js';
import { getSettings } from '../settings.js';
import { CARDS } from '../data/cards.js';
import { cardFrontDataURL } from '../cardsvg.js';
import { getCollectionEntries, formatSerial } from '../collection.js';
import {
  getBackendStatus, syncBackend, createTradeOffer, previewTradeCode,
  fetchTradeOffers, acceptTradeOffer
} from '../backend.js';
import { updatePadMenu, resetPadMenuFocus } from '../gamepad.js';
import { CollectionScene } from './CollectionScene.js';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function findCardById(cardId) {
  return CARDS.find((card) => card.id === cardId) ?? null;
}

function normalizeCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function makeIdempotencyKey(code) {
  return `trade-${code}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class TradeScene extends Scene {
  constructor(game, params = {}) {
    super(game);
    this.from = params.from ?? 'title';
    this.mode = params.mode ?? null;
    this.autoOfferId = params.createOfferId ?? null;
  }

  create() {
    unlockAudio();
    this.prefs = getSettings();
    this.elapsed = 0;
    this.rootEl = null;
    this.contentEl = null;
    this.sheetEl = null;
    this.sheetState = null;
    this.sheetPreferred = null;
    this.tab = 'duplicates';
    this.instances = [];
    this.sent = [];
    this.received = [];
    this.loading = true;
    this.online = false;
    this.busy = false;
    this.notice = null;
    this.noticeKind = 'info';
    this.codeValue = '';
    this.previewOffer = null;
    this.previewMeta = null;
    this.disposed = false;

    this.root.background = new THREE.Color(0x07030f);
    this.root.fog = new THREE.FogExp2(0x07030f, 0.015);
    this.root.add(new THREE.AmbientLight(0x8f7dff, 1.0));
    const key = new THREE.DirectionalLight(0x5fe6ff, 1.8);
    key.position.set(5, 9, 7);
    this.root.add(key);

    this.grid = new THREE.GridHelper(160, 40, 0x5fe6ff, 0x34207a);
    this.grid.position.y = -2.2;
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.24;
    this.grid.material.depthWrite = false;
    this.root.add(this.grid);

    this.buildDom();
    this.bindKeys();
    this.refreshData({ autoOfferId: this.autoOfferId });
    this.autoOfferId = null;
  }

  // ------------------------------------------------------------------- DOM

  buildDom() {
    const root = document.createElement('div');
    root.className = 'cs-screen cs-trade';
    root.innerHTML = `
      <header class="cs-header cs-trade-top">
        <button class="cs-icon-btn cs-trade-back" type="button" data-action="back" aria-label="${t('Back')}">
          <span class="cs-btn-icon" data-icon="arrow-left"></span>
        </button>
        <div class="cs-trade-title">
          <div class="cs-eyebrow">${t('CARD EXCHANGE')}</div>
          <h1>${t('Trade')}</h1>
        </div>
        <span class="cs-trade-head-icon" data-icon="repeat" aria-hidden="true"></span>
      </header>
      <div class="cs-trade-tabs" role="tablist" aria-label="${t('Trade sections')}">
        <button class="cs-trade-tab is-active" type="button" role="tab" aria-selected="true" data-tab="duplicates">${t('Offer a card')}</button>
        <button class="cs-trade-tab" type="button" role="tab" aria-selected="false" data-tab="offers">${t('Trade offers')}</button>
      </div>
      <div class="cs-trade-scroll" data-trade-content></div>
    `;
    document.getElementById('hud').appendChild(root);
    this.rootEl = root;
    this.contentEl = root.querySelector('[data-trade-content]');
    this.tabEls = Array.from(root.querySelectorAll('.cs-trade-tab'));

    for (const node of root.querySelectorAll('[data-icon]')) {
      const uri = iconDataURI(node.dataset.icon, '#ffffff');
      if (uri) node.style.backgroundImage = `url("${uri}")`;
    }
    root.querySelector('[data-action="back"]').addEventListener('click', () => this.goBack());
    for (const tabBtn of this.tabEls) {
      tabBtn.addEventListener('click', () => {
        if (this.sheetEl) return;
        sfxClick();
        haptic('tick');
        this.setTab(tabBtn.dataset.tab);
      });
    }
  }

  bindKeys() {
    this.onKeyDown = (event) => {
      if (event.code !== 'Escape') return;
      event.preventDefault();
      if (event.repeat) return;
      if (this.sheetEl) this.closeSheet();
      else this.goBack();
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  updateTabs() {
    for (const btn of this.tabEls || []) {
      const active = btn.dataset.tab === this.tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  setTab(tab) {
    if (tab !== 'duplicates' && tab !== 'offers') return;
    this.tab = tab;
    this.notice = null;
    this.updateTabs();
    this.renderContent();
  }

  // -------------------------------------------------------------- data/API

  getOwnedOfficialInstances() {
    return getCollectionEntries().filter((entry) => (
      entry.owned && entry.origin === 'server' && typeof entry.serverId === 'string' && entry.serverId
    ));
  }

  setNotice(text, kind = 'info') {
    this.notice = text || null;
    this.noticeKind = kind || 'info';
  }

  tradeErrorMessage(result) {
    if (!result) return t('Trade failed. Try again.');
    if (result.offline) return t('Connect online to trade official cards.');
    switch (result.code) {
      case 'INVALID_CODE': return t('Enter a 6-character trade code.');
      case 'TRADE_NOT_FOUND': return t('No trade offer uses that code.');
      case 'OWN_OFFER': return t('This is your own trade code.');
      case 'TRADE_COMPLETED': return t('This trade offer has already been completed.');
      case 'TRADE_CANCELLED':
      case 'TRADE_UNAVAILABLE':
      case 'TRADE_FAILED':
        return t('This trade offer is no longer available.');
      case 'INSTANCE_NOT_OWNED':
      case 'INSTANCE_NOT_FOUND':
        return t('You no longer own that card.');
      case 'SAME_INSTANCE': return t('Choose a different card to trade.');
      case 'INSTANCE_REQUIRED': return t('Choose one of your official cards.');
      case 'CARD_UNAVAILABLE': return t('This trade offer is no longer available.');
      case 'CODE_GENERATION_FAILED':
      default:
        return result.message ? result.message : t('Trade failed. Try again.');
    }
  }

  tradeReasonMessage(reason) {
    switch (reason) {
      case 'OWN_OFFER': return t('This is your own trade code.');
      case 'TRADE_COMPLETED': return t('This trade offer has already been completed.');
      case 'TRADE_CANCELLED':
      case 'CARD_UNAVAILABLE':
        return t('This trade offer is no longer available.');
      case 'SAME_INSTANCE': return t('Choose a different card to trade.');
      case 'INSTANCE_NOT_OWNED':
      case 'INSTANCE_NOT_FOUND':
        return t('You no longer own that card.');
      default: return t('This trade offer is no longer available.');
    }
  }

  async refreshData({ sync = true, autoOfferId = null, clearNotice = true } = {}) {
    if (this.disposed) return;
    this.loading = true;
    if (clearNotice) this.notice = null;
    this.renderContent();

    if (sync) {
      try {
        await syncBackend({ force: true });
      } catch {
        // Offline fallback keeps cached official cards visible.
      }
    }
    if (this.disposed) return;

    const status = getBackendStatus();
    this.online = !!status.online;
    if (this.online) {
      const list = await fetchTradeOffers();
      if (this.disposed) return;
      if (list.ok) {
        this.sent = list.sent;
        this.received = list.received;
      } else {
        this.online = false;
        if (!this.notice) this.setNotice(this.tradeErrorMessage(list), 'error');
      }
    } else {
      this.sent = [];
      this.received = [];
    }

    this.instances = this.getOwnedOfficialInstances();
    this.loading = false;
    this.updateTabs();
    this.renderContent();

    if (autoOfferId) {
      const exists = this.instances.some((entry) => entry.serverId === autoOfferId);
      if (exists) {
        await this.createOfferFor(autoOfferId);
      } else {
        this.setNotice(t('Only official limited-edition cards can be traded.'), 'error');
        this.renderContent();
      }
    }
  }

  async createOfferFor(instanceId) {
    if (this.disposed || this.busy) return;
    this.busy = true;
    this.notice = null;
    this.renderContent();
    const result = await createTradeOffer(instanceId);
    if (this.disposed) return;
    this.busy = false;
    if (!result.ok) {
      this.setNotice(this.tradeErrorMessage(result), 'error');
      this.renderContent();
      return;
    }
    this.tab = 'offers';
    this.previewOffer = null;
    this.previewMeta = null;
    this.updateTabs();
    const list = await fetchTradeOffers();
    if (this.disposed) return;
    if (list.ok) {
      this.sent = list.sent;
      this.received = list.received;
    }
    this.renderContent();
    this.openCreatedSheet(result.offer);
  }

  async previewCode() {
    if (this.disposed || this.busy) return;
    const code = normalizeCode(this.codeValue);
    this.codeValue = code;
    if (code.length !== 6) {
      this.setNotice(t('Enter a 6-character trade code.'), 'error');
      this.renderContent();
      return;
    }
    this.busy = true;
    this.notice = null;
    this.renderContent();
    const result = await previewTradeCode(code);
    if (this.disposed) return;
    this.busy = false;
    if (!result.ok) {
      this.previewOffer = null;
      this.previewMeta = null;
      this.setNotice(this.tradeErrorMessage(result), 'error');
      this.renderContent();
      return;
    }
    this.previewOffer = result.offer;
    this.previewMeta = {
      isOwner: result.isOwner,
      canAccept: result.canAccept,
      reason: result.reason
    };
    this.codeValue = result.offer.code;
    const list = await fetchTradeOffers();
    if (this.disposed) return;
    if (list.ok) {
      this.sent = list.sent;
      this.received = list.received;
      this.online = true;
    }
    this.notice = null;
    this.renderContent();
  }

  // -------------------------------------------------------------- rendering

  tradeCardHTML(instance) {
    if (!instance) return '';
    const card = findCardById(instance.cardId);
    if (!card) return '';
    const supply = instance.supply || card.supply;
    const serialLabel = instance.serial ? formatSerial(instance.serial, supply) : '';
    return `
      <div class="cs-trade-card">
        <span class="cs-trade-card-art">
          <img src="${cardFrontDataURL(card, 96, 134)}" alt="" draggable="false">
        </span>
        <span class="cs-trade-card-info">
          <span class="cs-trade-card-series">${esc(card.series)}</span>
          <strong>${esc(card.name)}</strong>
          <em>${esc(serialLabel)} &middot; ${t('Limited Edition')}</em>
        </span>
      </div>
    `;
  }

  offerCardHTML(offer) {
    return `
      <article class="cs-trade-offer-card">
        <div class="cs-trade-offer-head">
          <span class="cs-eyebrow">${esc(t('From {name}', { name: offer.ownerName }))}</span>
          <span class="cs-trade-code-chip">${esc(offer.code)}</span>
        </div>
        ${this.tradeCardHTML(offer.card)}
        <button class="cs-primary-btn cs-trade-accept" type="button" data-accept-code="${esc(offer.code)}">${t('Accept')}</button>
      </article>
    `;
  }

  renderDuplicatesHTML() {
    const rows = this.instances.map((entry) => {
      const card = entry.card;
      if (!card) return '';
      const serialLabel = formatSerial(entry.serial, entry.supply || card.supply);
      return `
        <article class="cs-trade-instance-row" style="--card-primary:${card.colors.primary};--card-glow:${card.colors.glow}">
          <span class="cs-trade-card-art">
            <img src="${cardFrontDataURL(card, 96, 134)}" alt="" draggable="false">
          </span>
          <span class="cs-trade-instance-info">
            <span class="cs-trade-card-series">${esc(card.series)}</span>
            <strong>${esc(card.name)}</strong>
            <em>${esc(serialLabel)} &middot; ${t('Limited Edition')}</em>
          </span>
          <button class="cs-primary-btn cs-trade-create" type="button" data-create-instance="${esc(entry.serverId)}" ${this.busy ? 'disabled' : ''}>${t('Create Offer')}</button>
        </article>
      `;
    }).join('');

    return `
      ${!this.online ? `<div class="cs-trade-offline" role="status">
        <span>${t('You are offline. Official card trading needs a connection.')}</span>
        <button class="cs-ghost-btn cs-trade-refresh" type="button" data-action="refresh">${t('Refresh')}</button>
      </div>` : ''}
      ${rows ? `<div class="cs-trade-list">${rows}</div>` : `<div class="cs-trade-empty">
        <strong>${t('No official cards to trade yet')}</strong>
        <p>${t('Win a podium reward online to receive an official limited-edition card.')}</p>
      </div>`}
    `;
  }

  renderOffersHTML() {
    const preview = this.previewOffer;
    const previewMeta = this.previewMeta;
    let previewHTML = '';
    if (preview) {
      let actionHTML = '';
      if (previewMeta && previewMeta.isOwner) {
        actionHTML = `<p class="cs-trade-hint">${t('This is your own trade code.')}</p>`;
      } else if (previewMeta && previewMeta.canAccept) {
        actionHTML = `<button class="cs-primary-btn cs-trade-accept" type="button" data-accept-code="${esc(preview.code)}">${t('Accept')}</button>`;
      } else {
        actionHTML = `<p class="cs-trade-hint">${this.tradeReasonMessage(previewMeta ? previewMeta.reason : null)}</p>`;
      }
      previewHTML = `
        <section class="cs-trade-offer-card cs-trade-preview-card">
          <div class="cs-trade-offer-head">
            <span class="cs-eyebrow">${t('CODE PREVIEW')}</span>
            <span class="cs-trade-code-chip">${esc(preview.code)}</span>
          </div>
          <p class="cs-trade-hint">${esc(t('Trade with {name}', { name: preview.ownerName }))}</p>
          ${this.tradeCardHTML(preview.card)}
          ${actionHTML}
        </section>
      `;
    }

    const sentHTML = this.sent.length
      ? this.sent.map((offer) => `
          <article class="cs-trade-offer-card">
            <div class="cs-trade-offer-head">
              <span class="cs-eyebrow">${t('Waiting for another player')}</span>
              <span class="cs-trade-code-chip">${esc(offer.code)}</span>
            </div>
            ${this.tradeCardHTML(offer.card)}
            <p class="cs-trade-hint">${t('Share this code with another player.')}</p>
          </article>
        `).join('')
      : `<p class="cs-trade-empty-line">${t('No sent offers yet.')}</p>`;

    const receivedOffers = this.received.filter((offer) => !preview || offer.id !== preview.id);
    const receivedHTML = receivedOffers.length
      ? receivedOffers.map((offer) => this.offerCardHTML(offer)).join('')
      : `<p class="cs-trade-empty-line">${t('No received offers yet.')}</p>`;

    return `
      <section class="cs-trade-code-card">
        <h2>${t('Have a trade code?')}</h2>
        <p>${t('Enter the 6-character code another player shared with you.')}</p>
        <div class="cs-trade-code-row">
          <input class="cs-trade-code-input" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="6" placeholder="ABC123" aria-label="${t('Trade code')}" value="${esc(this.codeValue)}">
          <button class="cs-primary-btn cs-trade-preview-btn" type="button" data-action="preview-code" ${this.busy ? 'disabled' : ''}>${t('Preview')}</button>
        </div>
      </section>
      ${!this.online ? `<div class="cs-trade-offline" role="status">
        <span>${t('You are offline. Official card trading needs a connection.')}</span>
        <button class="cs-ghost-btn cs-trade-refresh" type="button" data-action="refresh">${t('Refresh')}</button>
      </div>` : ''}
      ${previewHTML}
      <section class="cs-trade-section">
        <h2>${t('Sent offers')}</h2>
        <div class="cs-trade-offers">${sentHTML}</div>
      </section>
      <section class="cs-trade-section">
        <h2>${t('Received offers')}</h2>
        <div class="cs-trade-offers">${receivedHTML}</div>
      </section>
    `;
  }

  renderContent() {
    if (!this.contentEl || !this.rootEl) return;
    let html = '';
    if (this.notice) {
      html += `<p class="cs-trade-notice is-${esc(this.noticeKind)}" role="status">${esc(this.notice)}</p>`;
    }
    if (this.loading) {
      html += `<div class="cs-trade-loading" role="status">
        <span class="cs-trade-spinner" aria-hidden="true"></span>
        <p>${t('Loading trade offers…')}</p>
      </div>`;
    } else if (this.tab === 'duplicates') {
      html += this.renderDuplicatesHTML();
    } else {
      html += this.renderOffersHTML();
    }
    this.contentEl.innerHTML = html;
    this.attachContentListeners();
  }

  attachContentListeners() {
    const content = this.contentEl;
    if (!content) return;
    const refreshBtn = content.querySelector('[data-action="refresh"]');
    if (refreshBtn) refreshBtn.addEventListener('click', () => {
      sfxClick();
      this.refreshData();
    });
    const previewBtn = content.querySelector('[data-action="preview-code"]');
    if (previewBtn) previewBtn.addEventListener('click', () => {
      sfxClick();
      this.previewCode();
    });
    const codeInput = content.querySelector('.cs-trade-code-input');
    if (codeInput) {
      codeInput.addEventListener('input', () => {
        const normalized = normalizeCode(codeInput.value);
        if (codeInput.value !== normalized) codeInput.value = normalized;
        this.codeValue = normalized;
      });
      codeInput.addEventListener('keydown', (event) => {
        if (event.code === 'Enter') {
          event.preventDefault();
          this.previewCode();
        }
      });
    }
    for (const btn of content.querySelectorAll('[data-create-instance]')) {
      btn.addEventListener('click', () => {
        sfxClick();
        haptic('tick');
        this.createOfferFor(btn.dataset.createInstance);
      });
    }
    for (const btn of content.querySelectorAll('[data-accept-code]')) {
      btn.addEventListener('click', () => {
        const code = btn.dataset.acceptCode;
        const offer = [this.previewOffer, ...this.received, ...this.sent]
          .find((item) => item && item.code === code);
        if (!offer) return;
        sfxClick();
        haptic('tick');
        this.openAcceptSheet(offer);
      });
    }
  }

  // --------------------------------------------------------------- sheets

  openCreatedSheet(offer) {
    if (this.disposed || !this.rootEl) return;
    this.sheetState = { type: 'created', offer };
    this.sheetPreferred = '.cs-trade-sheet-primary';
    this.renderSheet();
    resetPadMenuFocus();
  }

  openAcceptSheet(offer) {
    if (this.disposed || !this.rootEl) return;
    this.sheetState = {
      type: 'accept',
      offer,
      giveId: null,
      idempotencyKey: null,
      inFlight: false,
      error: null
    };
    this.sheetPreferred = this.instances.length ? '.cs-trade-pick' : '.cs-trade-sheet-close';
    this.renderSheet();
    resetPadMenuFocus();
  }

  renderSheet() {
    if (!this.rootEl || !this.sheetState) return;
    if (this.sheetEl) {
      this.sheetEl.remove();
      this.sheetEl = null;
    }
    this.sheetEl = document.createElement('div');
    this.rootEl.appendChild(this.sheetEl);
    const state = this.sheetState;
    const offer = state.offer;
    this.sheetEl.className = 'cs-trade-sheet-backdrop';
    this.sheetEl.dataset.tradeSheet = 'true';

    let inner = '';
    if (state.type === 'created') {
      inner = `
        <div class="cs-trade-sheet" role="dialog" aria-modal="true" aria-label="${t('Trade code ready')}">
          <div class="cs-trade-sheet-head">
            <span class="cs-eyebrow">${t('OFFER CREATED')}</span>
            <h2>${t('Trade code ready')}</h2>
            <p>${t('Share this code with the player you want to trade with.')}</p>
          </div>
          ${this.tradeCardHTML(offer.card)}
          <div class="cs-trade-code-box">
            <span>${t('Trade code')}</span>
            <strong class="cs-trade-code-display">${esc(offer.code)}</strong>
          </div>
          <div class="cs-trade-sheet-actions">
            <button class="cs-primary-btn cs-trade-sheet-primary" type="button" data-action="sheet-close">${t('Done')}</button>
          </div>
        </div>
      `;
    } else {
      const giveId = state.giveId;
      const give = giveId ? this.instances.find((entry) => entry.serverId === giveId) ?? null : null;
      const picks = this.instances.map((entry) => {
        const card = entry.card;
        if (!card) return '';
        const selected = entry.serverId === giveId;
        const serialLabel = formatSerial(entry.serial, entry.supply || card.supply);
        return `
          <button class="cs-trade-pick${selected ? ' is-selected' : ''}" type="button" data-pick-instance="${esc(entry.serverId)}" aria-pressed="${selected}" ${state.inFlight ? 'disabled' : ''}>
            <img src="${cardFrontDataURL(card, 64, 90)}" alt="" draggable="false">
            <span class="cs-trade-pick-info">
              <strong>${esc(card.name)}</strong>
              <em>${esc(serialLabel)} &middot; ${t('Limited Edition')}</em>
            </span>
          </button>
        `;
      }).join('');
      const pickHTML = picks
        ? `<div class="cs-trade-pick-list" role="group" aria-label="${t('Choose one of your official cards')}">${picks}</div>`
        : `<p class="cs-trade-hint">${t('You have no official cards to trade.')}</p>`;
      const confirmDisabled = !give || state.inFlight;
      inner = `
        <div class="cs-trade-sheet" role="dialog" aria-modal="true" aria-label="${t('Confirm trade')}">
          <div class="cs-trade-sheet-head">
            <span class="cs-eyebrow">${t('CONFIRM TRADE')}</span>
            <h2>${t('Confirm trade')}</h2>
            <p>${esc(t('{name} is offering this card. Choose one of your official cards to trade back.', { name: offer.ownerName }))}</p>
          </div>
          ${state.error ? `<p class="cs-trade-notice is-error" role="status">${esc(state.error)}</p>` : ''}
          <div class="cs-trade-exchange">
            <div class="cs-trade-side">
              <span class="cs-trade-side-label">${t('You receive')}</span>
              ${this.tradeCardHTML(offer.card)}
            </div>
            <span class="cs-trade-exchange-icon" data-icon="repeat" aria-hidden="true"></span>
            <div class="cs-trade-side">
              <span class="cs-trade-side-label">${t('You give')}</span>
              ${give ? this.tradeCardHTML(give) : `<div class="cs-trade-card cs-trade-card--empty"><span>${t('Choose a card')}</span></div>`}
            </div>
          </div>
          ${pickHTML}
          <div class="cs-trade-sheet-actions">
            <button class="cs-primary-btn cs-trade-sheet-primary" type="button" data-action="confirm-swap" ${confirmDisabled ? 'disabled' : ''}>${state.inFlight ? t('Swapping…') : t('Confirm swap')}</button>
            <button class="cs-ghost-btn cs-trade-sheet-close" type="button" data-action="sheet-close" ${state.inFlight ? 'disabled' : ''}>${t('Cancel')}</button>
          </div>
        </div>
      `;
    }
    this.sheetEl.innerHTML = inner;

    for (const node of this.sheetEl.querySelectorAll('[data-icon]')) {
      const uri = iconDataURI(node.dataset.icon, '#5fe6ff');
      if (uri) node.style.backgroundImage = `url("${uri}")`;
    }

    this.sheetEl.addEventListener('pointerdown', (event) => {
      const stateNow = this.sheetState;
      if (stateNow && stateNow.inFlight) return;
      if (event.target === this.sheetEl) this.closeSheet();
    });
    const closeBtn = this.sheetEl.querySelector('[data-action="sheet-close"]');
    if (closeBtn) closeBtn.addEventListener('click', () => {
      sfxClick();
      this.closeSheet();
    });
    const confirmBtn = this.sheetEl.querySelector('[data-action="confirm-swap"]');
    if (confirmBtn) confirmBtn.addEventListener('click', () => this.confirmSwap());
    for (const btn of this.sheetEl.querySelectorAll('[data-pick-instance]')) {
      btn.addEventListener('click', () => {
        const stateNow = this.sheetState;
        if (!stateNow || stateNow.inFlight) return;
        const id = btn.dataset.pickInstance;
        if (stateNow.giveId !== id) {
          stateNow.giveId = id;
          stateNow.idempotencyKey = makeIdempotencyKey(stateNow.offer.code);
          stateNow.error = null;
        }
        sfxSelect();
        haptic('tick');
        this.sheetPreferred = '.cs-trade-sheet-primary';
        this.renderSheet();
        resetPadMenuFocus();
      });
    }
  }

  closeSheet(render = true) {
    if (this.sheetEl) {
      this.sheetEl.remove();
      this.sheetEl = null;
    }
    this.sheetState = null;
    this.sheetPreferred = null;
    resetPadMenuFocus();
    if (render && !this.disposed) this.renderContent();
  }

  async confirmSwap() {
    const state = this.sheetState;
    if (!state || state.type !== 'accept' || state.inFlight || !state.giveId) return;
    if (!state.idempotencyKey) state.idempotencyKey = makeIdempotencyKey(state.offer.code);
    state.inFlight = true;
    state.error = null;
    this.sheetPreferred = '.cs-trade-sheet-primary';
    this.renderSheet();
    resetPadMenuFocus();

    const result = await acceptTradeOffer({
      code: state.offer.code,
      giveInstanceId: state.giveId,
      idempotencyKey: state.idempotencyKey
    });
    if (this.disposed) return;
    state.inFlight = false;

    if (result.ok) {
      const card = findCardById(result.instance.cardId);
      const cardName = card ? card.name : result.instance.cardId;
      const successText = t('Trade complete — {name} is now in your collection.', { name: cardName });
      this.closeSheet(false);
      this.previewOffer = null;
      this.previewMeta = null;
      this.codeValue = '';
      this.tab = 'offers';
      this.updateTabs();
      this.setNotice(successText, 'success');
      await this.refreshData({ sync: false, clearNotice: false });
      if (!this.disposed) {
        this.setNotice(successText, 'success');
        this.renderContent();
      }
      return;
    }

    if (result.code === 'TRADE_COMPLETED' || result.code === 'TRADE_CANCELLED'
      || result.code === 'TRADE_UNAVAILABLE' || result.code === 'OWN_OFFER') {
      this.closeSheet(false);
      this.previewOffer = null;
      this.previewMeta = null;
      this.setNotice(this.tradeErrorMessage(result), 'error');
      await this.refreshData({ sync: false, clearNotice: false });
      return;
    }

    state.error = this.tradeErrorMessage(result);
    this.renderSheet();
    resetPadMenuFocus();
  }

  // --------------------------------------------------------------- lifecycle

  goBack() {
    if (this.disposed) return;
    sfxClick();
    this.game.start(CollectionScene, { from: this.from, mode: this.mode });
  }

  update(dt) {
    this.elapsed += dt;
    if (!this.prefs.reduceMotion) this.grid.rotation.y = Math.sin(this.elapsed * 0.08) * 0.06;
    const scope = this.sheetEl || this.rootEl;
    updatePadMenu(scope, {
      preferred: this.sheetEl
        ? (this.sheetPreferred || '.cs-trade-sheet-primary')
        : '.cs-trade-tab.is-active',
      onBack: () => {
        if (this.sheetEl) this.closeSheet();
        else this.goBack();
      }
    });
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
    this.disposed = true;
    window.removeEventListener('keydown', this.onKeyDown);
    clearHUD();
  }
}
