// The Collection: a museum-style gallery of the cards the player owns, with
// artwork, series, serial/supply plaques, filters, and a full-screen card
// detail view that flips between a themed front and a dossier back.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { STARTER_CARDS, CARDS } from '../data/cards.js';
import { cardFrontDataURL, cardArtDataURL } from '../cardsvg.js';
import {
  getCollectionEntries, getSeriesOptions, getSupplyOptions, getOwnedCount, SERIAL_RANGES
} from '../collection.js';
import { getSettings } from '../settings.js';
import { t, getLang, translatePhrase } from '../i18n.js';
import { getBackendStatus, syncBackend, onBackendStatusChange } from '../backend.js';
import { updatePadMenu } from '../gamepad.js';
import { iconDataURI } from '../icons.js';
import { haptic } from '../haptics.js';
import { clearHUD } from '../hud.js';
import { sfxClick, sfxSelect } from '../audio.js';
import { makeGlowTexture } from '../fx.js';
import { TitleScene } from './TitleScene.js';
import { CardSelectScene } from './CardSelectScene.js';
import { TradeScene } from './TradeScene.js';

const DETAIL_STATS = [
  ['Top Speed', 'speed'],
  ['Acceleration', 'acceleration'],
  ['Handling', 'handling'],
  ['Stability', 'stability'],
  ['Boost', 'boost']
];

export class CollectionScene extends Scene {
  constructor(game, params = {}) {
    super(game);
    this.from = params.from ?? 'title';
    this.mode = params.mode ?? null;
  }

  create() {
    this.elapsed = 0;
    this.prefs = getSettings();
    this.entries = getCollectionEntries();
    this.footEl = null;
    this.unsubscribeBackend = null;
    this.defaultFilters = { series: 'all', supply: 'all', serial: 'all', owned: 'owned' };
    this.filters = { ...this.defaultFilters };
    this.cameraBase = { y: 3.2, z: 12.6, lookY: 1.7 };

    // Detail view state
    this.detailOpen = false;
    this.detailRoot = null;
    this.detailEntry = null;
    this.lastCardEl = null;
    this.flipped = false;
    this.drag = null;
    this.tilt = { x: 0, y: 0, tx: 0, ty: 0 };
    this.fxCanvas = null;
    this.fxCtx = null;
    this.fxParticles = null;
    this.fxW = 0;
    this.fxH = 0;

    // Full card faces are layered SVG, prepared once for the gallery grid.
    this.cardImages = new Map();
    for (const card of CARDS) {
      this.cardImages.set(card.id, cardFrontDataURL(card, 640, 896));
    }

    this.buildBackdrop();
    this.buildDom();
    this.bindKeys();
    this.renderGallery();

    // Pull the official registry when the gallery opens; when sync completes
    // the official instances replace server-origin rows while local previews
    // remain clearly marked on this device.
    this.unsubscribeBackend = onBackendStatusChange((status) => {
      if (!this.rootEl || !this.rootEl.isConnected) return;
      if (status.online) {
        this.entries = getCollectionEntries();
        if (!this.detailOpen) this.renderGallery();
      }
      this.updateSyncFooter();
    });
    this.updateSyncFooter();
    syncBackend().then((result) => {
      if (!this.rootEl || !this.rootEl.isConnected) return;
      if (result && result.online) {
        this.entries = getCollectionEntries();
        if (!this.detailOpen) this.renderGallery();
      }
      this.updateSyncFooter();
    });
  }

  updateSyncFooter() {
    if (!this.footEl) return;
    const status = getBackendStatus();
    const text = status.online
      ? t('Official limited editions synced · offline cards remain marked as preview editions')
      : status.status === 'syncing'
        ? t('Syncing official limited editions…')
        : t('Offline · reward cards are saved as preview editions on this device');
    if (this.footEl.textContent !== text) this.footEl.textContent = text;
    this.footEl.dataset.sync = status.status;
  }

  // ------------------------------------------------------- museum backdrop

  buildBackdrop() {
    this.root.background = new THREE.Color(0x06030f);
    this.root.fog = new THREE.FogExp2(0x080416, 0.016);

    this.root.add(new THREE.AmbientLight(0x8d7bff, 0.95));
    const key = new THREE.DirectionalLight(0xffd9bd, 1.9);
    key.position.set(4, 9, 7);
    this.root.add(key);
    const rim = new THREE.DirectionalLight(0x6fe6ff, 0.85);
    rim.position.set(-6, 4, -4);
    this.root.add(rim);

    // Gallery back wall.
    const wallCanvas = document.createElement('canvas');
    wallCanvas.width = 32;
    wallCanvas.height = 128;
    const wctx = wallCanvas.getContext('2d');
    const wg = wctx.createLinearGradient(0, 0, 0, 128);
    wg.addColorStop(0, '#22133f');
    wg.addColorStop(0.55, '#120a28');
    wg.addColorStop(1, '#06030f');
    wctx.fillStyle = wg;
    wctx.fillRect(0, 0, 32, 128);
    const wallTex = new THREE.CanvasTexture(wallCanvas);
    wallTex.colorSpace = THREE.SRGBColorSpace;
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 32),
      new THREE.MeshBasicMaterial({ map: wallTex, fog: false })
    );
    wall.position.set(0, 7, -10);
    this.root.add(wall);

    // Polished gallery floor.
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(11, 48),
      new THREE.MeshStandardMaterial({
        color: 0x120b24, roughness: 0.28, metalness: 0.7,
        emissive: 0x1b0b35, emissiveIntensity: 0.65
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;
    this.root.add(floor);

    // Gilded inlay rings on the floor.
    this.rings = [];
    for (const [radius, color, opacity, speed, phase] of [
      [5.6, 0xffcf8a, 0.42, 0.2, 0],
      [7.4, 0x9b7bff, 0.28, -0.14, 1.7]
    ]) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, toneMapped: false });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.045, 8, 96), mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.04;
      this.root.add(ring);
      this.rings.push({ mesh: ring, mat, baseOpacity: opacity, speed, phase });
    }

    // Three sculptural empty frames in the cards' colours, floating on the wall.
    const glowTex = makeGlowTexture();
    this.floatFrames = [];
    const placements = [
      { x: -5.4, y: 4.2, z: -7.2, ry: 0.34, w: 4.6, h: 5.8 },
      { x: 0, y: 4.9, z: -8.0, ry: 0.0, w: 5.2, h: 6.4 },
      { x: 5.4, y: 4.2, z: -7.2, ry: -0.34, w: 4.6, h: 5.8 }
    ];
    STARTER_CARDS.forEach((card, i) => {
      const place = placements[i];
      const group = new THREE.Group();
      const frameMat = new THREE.MeshStandardMaterial({
        color: 0xd8b274, metalness: 0.75, roughness: 0.32,
        emissive: new THREE.Color(card.colors.primary), emissiveIntensity: 0.28
      });
      const thickness = 0.28;
      const bars = [
        [place.w + thickness * 2, thickness, 0, place.h / 2 + thickness / 2],
        [place.w + thickness * 2, thickness, 0, -place.h / 2 - thickness / 2],
        [thickness, place.h, -place.w / 2 - thickness / 2, 0],
        [thickness, place.h, place.w / 2 + thickness / 2, 0]
      ];
      for (const [bw, bh, bx, by] of bars) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.24), frameMat);
        bar.position.set(bx, by, 0);
        group.add(bar);
      }
      const inner = new THREE.Mesh(
        new THREE.PlaneGeometry(place.w, place.h),
        new THREE.MeshBasicMaterial({
          map: glowTex, color: card.colors.primary, transparent: true, opacity: 0.4,
          depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
        })
      );
      inner.position.z = 0.02;
      group.add(inner);
      group.position.set(place.x, place.y, place.z);
      group.rotation.y = place.ry;
      group.userData = { baseY: place.y, baseRy: place.ry, phase: i * 2.1, inner };
      this.root.add(group);
      this.floatFrames.push(group);
    });

    // Slow drifting gilded dust.
    const count = 160;
    const positions = new Float32Array(count * 3);
    let seed = 88421;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 4 + rnd() * 22;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = 0.4 + rnd() * 11;
      positions[i * 3 + 2] = Math.sin(a) * r - 6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dust = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xffe2b8, size: 0.2, map: glowTex, transparent: true, opacity: 0.8,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    }));
    this.root.add(this.dust);
    if (!this.prefs.particles) this.dust.visible = false;
  }

  // ----------------------------------------------------------- gallery DOM

  buildDom() {
    const ownedCount = getOwnedCount(this.entries);
    const root = document.createElement('div');
    root.className = 'cs-screen cs-collection';
    root.innerHTML = `
      <header class="cs-col-top">
        <button class="cs-icon-btn cs-col-back" type="button" aria-label="Back">
          <span class="cs-btn-icon" data-icon="arrow-left"></span>
        </button>
        <div class="cs-col-titlewrap">
          <div class="cs-eyebrow">PRIVATE GALLERY</div>
          <h1>The Collection</h1>
        </div>
        <div class="cs-col-owned" role="status" aria-label="${t('{count} cards owned', { count: ownedCount })}">
          <strong>${ownedCount}</strong>
          <span>owned</span>
        </div>
        <button class="cs-primary-btn cs-col-trade" type="button" data-action="trade" aria-label="${t('Open trading')}">
          <span class="cs-btn-icon" data-icon="repeat"></span>
          <span>${t('Trade')}</span>
        </button>
      </header>
      <p class="cs-col-lede">Every card you own, framed and catalogued. Pick a piece to step closer.</p>
      <section class="cs-col-filters" aria-label="Filter collection">
        <label class="cs-filter">
          <span>Art series</span>
          <select data-filter="series" aria-label="Filter by art series"></select>
        </label>
        <label class="cs-filter">
          <span>Supply</span>
          <select data-filter="supply" aria-label="Filter by total supply"></select>
        </label>
        <label class="cs-filter">
          <span>Serial</span>
          <select data-filter="serial" aria-label="Filter by serial number"></select>
        </label>
        <label class="cs-filter">
          <span>Owned state</span>
          <select data-filter="owned" aria-label="Filter by owned state"></select>
        </label>
        <button class="cs-col-reset" type="button" data-action="reset" hidden>Reset filters</button>
      </section>
      <div class="cs-col-meta">
        <span class="cs-col-showing" aria-live="polite">Showing 0 cards</span>
        <span class="cs-col-hint"></span>
      </div>
      <div class="cs-col-scroll" data-col-scroll>
        <div class="cs-gallery-grid" data-gallery></div>
        <div class="cs-col-empty" data-empty hidden>
          <span class="cs-empty-icon" data-icon="library"></span>
          <strong>No cards in this wing</strong>
          <p data-empty-text>No cards match the current filters.</p>
          <button class="cs-ghost-btn" type="button" data-action="clear-empty">Clear filters</button>
        </div>
        <p class="cs-col-foot" data-sync-status></p>
      </div>
    `;
    document.getElementById('hud').appendChild(root);
    this.rootEl = root;
    this.galleryEl = root.querySelector('[data-gallery]');
    this.emptyEl = root.querySelector('[data-empty]');
    this.emptyTextEl = root.querySelector('[data-empty-text]');
    this.showingEl = root.querySelector('.cs-col-showing');
    this.resetBtn = root.querySelector('[data-action="reset"]');
    this.scrollEl = root.querySelector('[data-col-scroll]');
    this.hintEl = root.querySelector('.cs-col-hint');
    this.footEl = root.querySelector('.cs-col-foot');

    for (const node of root.querySelectorAll('[data-icon]')) {
      const color = node.closest('.cs-empty-icon') ? '#cfc4ff' : '#ffffff';
      const uri = iconDataURI(node.dataset.icon, color);
      if (uri) node.style.backgroundImage = `url("${uri}")`;
    }

    this.hintEl.textContent = window.matchMedia('(any-pointer: coarse)').matches
      ? t('Tap a card to open it')
      : t('Click or press Enter on a card to open it');

    this.fillFilters();
    for (const select of root.querySelectorAll('select[data-filter]')) {
      const uri = iconDataURI('chevron-down', '#cfc4ff');
      if (uri) select.style.backgroundImage = `url("${uri}")`;
      select.addEventListener('change', () => {
        this.filters[select.dataset.filter] = select.value;
        sfxClick();
        haptic('tick');
        this.renderGallery();
      });
    }
    this.resetBtn.addEventListener('click', () => this.resetFilters());
    root.querySelector('[data-action="clear-empty"]').addEventListener('click', () => this.resetFilters());
    root.querySelector('.cs-col-back').addEventListener('click', () => this.goBack());
    root.querySelector('.cs-col-trade').addEventListener('click', () => this.openTrade());
  }

  fillFilters() {
    const selects = {
      series: this.rootEl.querySelector('select[data-filter="series"]'),
      supply: this.rootEl.querySelector('select[data-filter="supply"]'),
      serial: this.rootEl.querySelector('select[data-filter="serial"]'),
      owned: this.rootEl.querySelector('select[data-filter="owned"]')
    };
    this.selects = selects;

    const add = (select, value, label) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      select.appendChild(option);
    };

    add(selects.series, 'all', t('All series'));
    for (const series of getSeriesOptions()) add(selects.series, series, series);

    add(selects.supply, 'all', t('All supplies'));
    for (const supply of getSupplyOptions(this.entries)) {
      add(selects.supply, String(supply), t('Edition of {supply}', { supply }));
    }

    add(selects.serial, 'all', t('All serials'));
    for (const range of SERIAL_RANGES) add(selects.serial, range.id, range.label);

    add(selects.owned, 'all', t('All cards'));
    add(selects.owned, 'owned', t('Owned'));
    add(selects.owned, 'unowned', t('Not owned'));
  }

  syncFilterControls() {
    for (const key of Object.keys(this.selects)) {
      this.selects[key].value = this.filters[key];
    }
    const active =
      this.filters.series !== 'all' ||
      this.filters.supply !== 'all' ||
      this.filters.serial !== 'all' ||
      this.filters.owned !== this.defaultFilters.owned;
    this.resetBtn.hidden = !active;
  }

  matchesFilters(entry) {
    const f = this.filters;
    if (f.series !== 'all' && entry.card.series !== f.series) return false;
    if (f.owned === 'owned' && !entry.owned) return false;
    if (f.owned === 'unowned' && entry.owned) return false;
    if (f.supply !== 'all') {
      if (!entry.owned || String(entry.supply) !== f.supply) return false;
    }
    if (f.serial !== 'all') {
      if (!entry.owned || entry.serial == null) return false;
      const range = SERIAL_RANGES.find((r) => r.id === f.serial);
      if (!range || entry.serial < range.min || entry.serial > range.max) return false;
    }
    return true;
  }

  resetFilters() {
    this.filters = { ...this.defaultFilters };
    this.syncFilterControls();
    this.renderGallery();
    sfxClick();
    haptic('tick');
  }

  renderGallery() {
    this.syncFilterControls();
    const visible = this.entries.filter((entry) => this.matchesFilters(entry));
    const total = this.entries.length;
    this.showingEl.textContent = getLang() === 'zh'
      ? t('Showing {shown} of {total} cards', { shown: visible.length, total })
      : `Showing ${visible.length} of ${total} card${total === 1 ? '' : 's'}`;

    this.galleryEl.replaceChildren();
    for (const entry of visible) {
      this.galleryEl.appendChild(this.makePiece(entry));
    }

    const empty = visible.length === 0;
    this.galleryEl.hidden = empty;
    this.emptyEl.hidden = !empty;
    if (empty) {
      const anyFilter =
        this.filters.series !== 'all' ||
        this.filters.supply !== 'all' ||
        this.filters.serial !== 'all' ||
        this.filters.owned !== this.defaultFilters.owned;
      this.emptyTextEl.textContent = !anyFilter
        ? t('No cards here yet.')
        : this.filters.owned === 'unowned'
          ? t('Every catalog card is already in your collection. New cards arrive as the collection grows.')
          : t('No cards match these filters. Try widening your search.');
    }

    const ownedBadge = this.rootEl.querySelector('.cs-col-owned strong');
    if (ownedBadge) ownedBadge.textContent = String(getOwnedCount(this.entries));
  }

  makePiece(entry) {
    const card = entry.card;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cs-gallery-piece cs-frame-${card.id}` + (entry.owned ? ' is-owned' : ' is-locked');
    btn.style.setProperty('--card-primary', card.colors.primary);
    btn.style.setProperty('--card-secondary', card.colors.secondary);
    btn.style.setProperty('--card-accent', card.colors.accent);
    btn.style.setProperty('--card-glow', card.colors.glow);
    btn.style.setProperty('--card-dark', card.colors.dark);
    btn.setAttribute(
      'aria-label',
      entry.owned
        ? `${card.name}, ${card.series}, ${t('SERIAL {serial}', { serial: entry.serialLabel })}, ${t(entry.edition)}${entry.preview ? `, ${t('Preview edition')}` : ''}`
        : entry.fullSupply
          ? `${card.name}, ${card.series}, ${t('Full supply')}, ${t('Viewable')}`
          : `${card.name}, ${card.series}, ${t('Not owned')}`
    );
    btn.innerHTML = `
      <span class="cs-piece-frame">
        <span class="cs-piece-mat">
          <span class="cs-piece-artwrap">
            <img class="cs-piece-art" src="${this.cardImages.get(card.id)}" alt="" draggable="false">
            <span class="cs-piece-sheen" aria-hidden="true"></span>
            ${entry.preview ? `<span class="cs-piece-preview">${t('Preview')}</span>` : ''}
            ${entry.owned ? '' : '<span class="cs-piece-lock" aria-hidden="true"><span data-icon="lock"></span></span>'}
          </span>
        </span>
      </span>
      <span class="cs-piece-plaque">
        <span class="cs-piece-series">${card.series}</span>
        <span class="cs-piece-name">${card.name}</span>
        <span class="cs-piece-meta">
          <span class="cs-piece-serial">${entry.owned ? entry.serialLabel : (entry.fullSupply ? t('Full supply') : t('Not owned'))}</span>
          <span class="cs-piece-edition">${entry.owned ? t(entry.edition) : (entry.fullSupply ? t('Viewable') : t('Catalog'))}</span>
        </span>
      </span>
    `;
    const lockNode = btn.querySelector('[data-icon]');
    if (lockNode) {
      const uri = iconDataURI('lock', '#ffffff');
      if (uri) lockNode.style.backgroundImage = `url("${uri}")`;
    }
    btn.addEventListener('click', () => this.openDetail(entry, btn));
    return btn;
  }

  openTrade(createOfferId = null) {
    sfxClick();
    haptic('tick');
    const params = { from: this.from, mode: this.mode };
    if (createOfferId) params.createOfferId = createOfferId;
    this.game.start(TradeScene, params);
  }

  goBack() {
    sfxClick();
    if (this.from === 'select') this.game.start(CardSelectScene, this.mode ? { mode: this.mode } : undefined);
    else this.game.start(TitleScene);
  }

  // --------------------------------------------------------- detail view

  openDetail(entry, sourceEl) {
    if (this.detailOpen) return;
    this.detailOpen = true;
    this.detailEntry = entry;
    this.lastCardEl = sourceEl ?? null;
    this.openedAt = performance.now();
    this.flipped = false;
    this.drag = null;
    this.tilt = { x: 0, y: 0, tx: 0, ty: 0 };
    sfxSelect();
    haptic('tick');

    const card = entry.card;
    const acquisition = entry.acquisition ?? (entry.fullSupply ? {
      source: t('Full supply'),
      note: t('Every edition of this design has been issued. It stays in the gallery archive for viewing.')
    } : {
      source: t('Not acquired yet'),
      note: t('Win this card from a race reward to add it to your gallery.')
    });
    const acqSource = translatePhrase(acquisition.source);
    const baseNote = translatePhrase(acquisition.note);
    const acqNote = entry.preview
      ? `${baseNote} ${t('Preview edition — a local offline card. It is not part of the global limited supply.')}`
      : entry.origin === 'server'
        ? `${baseNote} ${t('Verified limited edition — synced from the global registry.')}`
        : baseNote;
    const ownedLabel = entry.owned
      ? (entry.origin === 'server' ? t('Limited Edition') : t(entry.preview ? 'Preview edition' : 'Owned'))
      : t(entry.fullSupply ? 'Full supply' : 'Not owned');
    const ownedClass = entry.owned
      ? (entry.preview ? 'is-preview' : 'is-owned')
      : (entry.fullSupply ? 'is-full' : 'is-locked');
    const touch = window.matchMedia('(any-pointer: coarse)').matches;
    const canTrade = !!(entry.owned && entry.origin === 'server' && typeof entry.serverId === 'string' && entry.serverId);

    const statRows = DETAIL_STATS.map(([label, key]) => {
      const value = card.displayStats[key];
      const pct = Math.max(0, Math.min(100, value * 10));
      return `
        <div class="cs-db-stat">
          <span class="cs-db-stat-label">${label}</span>
          <i class="cs-db-stat-bar"><b style="width:${pct}%"></b></i>
          <span class="cs-db-stat-value">${value.toFixed(1)}</span>
        </div>
      `;
    }).join('');

    const serialFront = entry.owned ? entry.serialLabel : t('Not owned');

    const root = document.createElement('div');
    root.className = `cs-detail cs-frame-${card.id}`;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', t('{name} card details', { name: card.name }));
    root.style.setProperty('--card-primary', card.colors.primary);
    root.style.setProperty('--card-secondary', card.colors.secondary);
    root.style.setProperty('--card-accent', card.colors.accent);
    root.style.setProperty('--card-glow', card.colors.glow);
    root.style.setProperty('--card-dark', card.colors.dark);

    root.innerHTML = `
      <div class="cs-detail-halo" aria-hidden="true"></div>
      <canvas class="cs-detail-fx" aria-hidden="true"></canvas>

      <header class="cs-detail-top">
        <button class="cs-icon-btn cs-detail-back" type="button" aria-label="Back to collection">
          <span class="cs-btn-icon" data-icon="arrow-left"></span>
        </button>
        <div class="cs-detail-crumb">
          <span class="cs-eyebrow">CARD DETAIL</span>
          <strong>${card.name}</strong>
        </div>
        <span class="cs-detail-owned ${ownedClass}">${ownedLabel}</span>
      </header>

      <div class="cs-detail-center" data-detail-center>
        <div class="cs-detail-tilt" data-detail-tilt>
          <div class="cs-detail-card" data-detail-card role="button" tabindex="0" aria-label="Flip card">
            <div class="cs-detail-face cs-face-front">
              <div class="cs-detail-frame">
                <div class="cs-detail-frame-inner">
                  <div class="cs-detail-artwrap">
                    <div class="cs-detail-glare" aria-hidden="true"></div>
                  </div>
                  <div class="cs-detail-plate">
                    <div class="cs-detail-plate-top">
                      <span class="cs-detail-series">${card.series}</span>
                      <span class="cs-detail-rarity">${card.rarity}</span>
                    </div>
                    <h2 class="cs-detail-name">${card.name}</h2>
                    <div class="cs-detail-plate-bottom">
                      <span class="cs-detail-plate-badges">
                        <span class="cs-detail-serial">${t('SERIAL {serial}', { serial: serialFront })}</span>
                        ${entry.preview ? `<span class="cs-detail-preview">${t('Preview edition')}</span>` : ''}
                        ${entry.origin === 'server' ? `<span class="cs-detail-preview cs-detail-limited">${t('Limited Edition')}</span>` : ''}
                      </span>
                      <span class="cs-detail-tag">${card.tagline}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="cs-detail-face cs-face-back" aria-hidden="true">
              <div class="cs-detail-frame cs-back-frame">
                <div class="cs-detail-frame-inner cs-detail-backinner">
                  <div class="cs-db-head">
                    <span class="cs-db-kicker">${card.series} &middot; ${card.rarity}</span>
                    <h3 class="cs-db-name">${card.name}</h3>
                    <span class="cs-db-serial">${entry.owned ? t('SERIAL {serial}', { serial: entry.serialLabel }) : t('Not owned').toUpperCase()}</span>
                  </div>
                  <section class="cs-db-section">
                    <h4>Artwork description</h4>
                    <p>${card.artDescription}</p>
                  </section>
                  <section class="cs-db-section cs-db-stats">
                    <h4>Car stats</h4>
                    ${statRows}
                  </section>
                  <section class="cs-db-section cs-db-acq">
                    <h4>Acquisition</h4>
                    <dl>
                      <div><dt>Source</dt><dd>${acqSource}</dd></div>
                      <div><dt>Edition</dt><dd>${entry.owned ? t(entry.edition) : (entry.fullSupply ? t('Archive — full supply') : t('Catalog'))}</dd></div>
                      <div><dt>Status</dt><dd>${entry.owned
                        ? t(entry.origin === 'server'
                          ? 'Owned — verified limited edition'
                          : (entry.preview ? 'Owned — preview edition (this device)' : 'Owned — local collection'))
                        : t(entry.fullSupply ? 'Full supply — viewable in archive' : 'Not yet owned')}</dd></div>
                      <div><dt>Supply</dt><dd>${card.supply ? t(entry.fullSupply ? '{supply} editions — full supply' : '{supply} editions', { supply: card.supply }) : t('Unlimited')}</dd></div>
                      <div><dt>Stock</dt><dd>${card.material?.name ?? t('Standard card stock')}</dd></div>
                    </dl>
                    <p class="cs-db-note${entry.preview ? ' cs-db-preview-note' : ''}">${acqNote}</p>
                  </section>
                  <div class="cs-db-foot">
                    <span>${card.frameName}</span>
                    <span>CardShift Racing</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <footer class="cs-detail-bottom">
        <p class="cs-detail-hint">${touch ? t('Drag the card to tilt · tap it to flip') : t('Move the pointer to tilt · click the card to flip')}</p>
        <div class="cs-detail-actions">
          <button class="cs-primary-btn cs-detail-flip" type="button">
            <span class="cs-btn-icon" data-icon="flip-horizontal"></span>
            <span class="cs-flip-label">${t('Show back')}</span>
          </button>
          ${canTrade ? `<button class="cs-primary-btn cs-detail-trade" type="button">
            <span class="cs-btn-icon" data-icon="repeat"></span>
            <span>${t('Trade this card')}</span>
          </button>` : ''}
        </div>
      </footer>
    `;
    document.getElementById('hud').appendChild(root);
    this.detailRoot = root;

    // Artwork (SVG illustration only) fills the front's art window.
    const art = document.createElement('img');
    art.className = 'cs-detail-art';
    art.alt = t('{name} artwork', { name: card.name });
    art.draggable = false;
    art.src = cardArtDataURL(card, 568, 660);
    art.setAttribute('aria-label', t('{name} artwork', { name: card.name }));
    const artWrap = root.querySelector('.cs-detail-artwrap');
    artWrap.insertBefore(art, artWrap.firstChild);

    for (const node of root.querySelectorAll('[data-icon]')) {
      const onPrimary = !!node.closest('.cs-primary-btn');
      const uri = iconDataURI(node.dataset.icon, onPrimary ? '#14051f' : '#ffffff');
      if (uri) node.style.backgroundImage = `url("${uri}")`;
    }

    // Element references
    this.detailCenterEl = root.querySelector('[data-detail-center]');
    this.detailTiltEl = root.querySelector('[data-detail-tilt]');
    this.detailCardEl = root.querySelector('[data-detail-card]');
    this.detailGlareEl = root.querySelector('.cs-detail-glare');
    this.detailArtEl = art;
    this.detailHaloEl = root.querySelector('.cs-detail-halo');
    this.detailBackBtn = root.querySelector('.cs-detail-back');
    this.detailFlipBtn = root.querySelector('.cs-detail-flip');
    this.detailFlipLabel = root.querySelector('.cs-flip-label');
    this.detailTradeBtn = root.querySelector('.cs-detail-trade');
    this.frontFaceEl = root.querySelector('.cs-face-front');
    this.backFaceEl = root.querySelector('.cs-face-back');
    this.fxCanvas = root.querySelector('.cs-detail-fx');
    this.fxCtx = this.fxCanvas.getContext('2d');

    // Interaction wiring
    this.detailBackBtn.addEventListener('click', () => this.closeDetail());
    this.detailFlipBtn.addEventListener('click', () => this.flipDetail());
    if (this.detailTradeBtn) {
      this.detailTradeBtn.addEventListener('click', () => {
        if (this.detailEntry && this.detailEntry.serverId) this.openTrade(this.detailEntry.serverId);
      });
    }
    this.detailCardEl.addEventListener('click', (event) => {
      // Keyboard / assistive activation arrives as a click with detail 0;
      // pointer taps are handled by the stage's tap detection instead.
      if (event.detail === 0) this.flipDetail();
    });

    const center = this.detailCenterEl;
    center.addEventListener('pointerdown', (event) => this.onDetailPointerDown(event));
    center.addEventListener('pointermove', (event) => this.onDetailPointerMove(event));
    center.addEventListener('pointerup', (event) => this.onDetailPointerUp(event));
    center.addEventListener('pointercancel', (event) => this.onDetailPointerUp(event, true));
    center.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse' && !this.drag) {
        this.tilt.tx = 0;
        this.tilt.ty = 0;
      }
    });

    // The gallery behind the dialog is hidden from focus and assistive tech.
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.rootEl.setAttribute('aria-hidden', 'true');
    if ('inert' in this.rootEl) this.rootEl.inert = true;

    this.layoutDetail();
    this.resizeFx();
    this.initFx(card);
    this.syncFlipUi();
    // Focus the card itself: Enter/Space then flips it, and Tab reaches the
    // Back and Flip buttons after it.
    this.detailCardEl.focus({ preventScroll: true });
  }

  onDetailPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    this.drag = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: 0,
      time: performance.now()
    };
    try {
      this.detailCenterEl.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is an enhancement; dragging still works without it.
    }
    this.updateTiltFromPointer(event.clientX, event.clientY);
  }

  onDetailPointerMove(event) {
    if (this.drag && this.drag.id === event.pointerId) {
      const dx = event.clientX - this.drag.startX;
      const dy = event.clientY - this.drag.startY;
      this.drag.moved = Math.max(this.drag.moved, Math.hypot(dx, dy));
      this.updateTiltFromPointer(event.clientX, event.clientY);
    } else if (event.pointerType === 'mouse') {
      this.updateTiltFromPointer(event.clientX, event.clientY);
    }
  }

  onDetailPointerUp(event, cancelled = false) {
    if (!this.drag || this.drag.id !== event.pointerId) return;
    const drag = this.drag;
    this.drag = null;
    try {
      this.detailCenterEl.releasePointerCapture(event.pointerId);
    } catch {
      // already released
    }
    this.tilt.tx = 0;
    this.tilt.ty = 0;
    if (!cancelled && drag.moved < 9 && performance.now() - drag.time < 650 && performance.now() - this.openedAt > 220) {
      this.flipDetail();
    }
  }

  updateTiltFromPointer(clientX, clientY) {
    if (!this.detailCenterEl) return;
    const rect = this.detailCenterEl.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((clientY - rect.top) / rect.height) * 2 - 1));
    this.tilt.tx = nx;
    this.tilt.ty = ny;
  }

  layoutDetail() {
    if (!this.detailOpen || !this.detailCardEl || !this.detailCenterEl) return;
    const rect = this.detailCenterEl.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    // The card scales with the stage. Its height is roughly 1.45x its width,
    // so leave a third of the stage height as headroom.
    const width = Math.max(126, Math.min(rect.width * 0.86, 400, rect.height * 0.66));
    this.detailCardEl.style.width = `${width.toFixed(1)}px`;
    this.detailCardEl.style.fontSize = `${(width * 0.043).toFixed(2)}px`;
  }

  flipDetail() {
    if (!this.detailOpen) return;
    this.flipped = !this.flipped;
    if (this.detailCardEl) this.detailCardEl.classList.toggle('is-flipped', this.flipped);
    if (this.detailRoot) this.detailRoot.classList.toggle('is-flipped', this.flipped);
    this.syncFlipUi();
    haptic('tick');
    sfxClick();
  }

  syncFlipUi() {
    const frontShowing = !this.flipped;
    if (this.detailFlipLabel) this.detailFlipLabel.textContent = t(frontShowing ? 'Show back' : 'Show front');
    if (this.frontFaceEl) this.frontFaceEl.setAttribute('aria-hidden', frontShowing ? 'false' : 'true');
    if (this.backFaceEl) this.backFaceEl.setAttribute('aria-hidden', frontShowing ? 'true' : 'false');
    if (this.detailCardEl) {
      this.detailCardEl.setAttribute('aria-label', t(frontShowing ? 'Flip card to see its back' : 'Flip card to see its front'));
    }
  }

  closeDetail() {
    if (!this.detailOpen) return;
    this.detailOpen = false;
    this.drag = null;
    this.flipped = false;
    if (this.detailRoot) {
      this.detailRoot.remove();
      this.detailRoot = null;
    }
    this.detailEntry = null;
    this.detailCenterEl = null;
    this.detailTiltEl = null;
    this.detailCardEl = null;
    this.detailGlareEl = null;
    this.detailArtEl = null;
    this.detailHaloEl = null;
    this.detailBackBtn = null;
    this.detailFlipBtn = null;
    this.detailFlipLabel = null;
    this.frontFaceEl = null;
    this.backFaceEl = null;
    this.fxCanvas = null;
    this.fxCtx = null;
    this.fxParticles = null;

    if (this.rootEl) {
      this.rootEl.removeAttribute('aria-hidden');
      if ('inert' in this.rootEl) this.rootEl.inert = false;
    }
    sfxClick();
    if (this.lastCardEl && this.lastCardEl.isConnected) {
      this.lastCardEl.focus({ preventScroll: true });
    }
    this.lastCardEl = null;
  }

  // ------------------------------------------------- themed motion effects

  initFx(card) {
    this.fxKind = card.fx ?? card.transform?.burst ?? 'petals'; // berry | shards | bubbles | petals | gears | paper
    this.fxPalette = [card.colors.primary, card.colors.glow, card.colors.accent, '#ffffff'];
    if (!this.prefs.particles) {
      this.fxParticles = [];
      if (this.fxCanvas) this.fxCanvas.style.display = 'none';
      return;
    }
    const counts = { bubbles: 22, gears: 12, paper: 18, petals: 26, berry: 24, shards: 26 };
    const count = counts[this.fxKind] ?? 24;
    this.fxParticles = [];
    for (let i = 0; i < count; i++) {
      const p = { kind: this.fxKind };
      this.spawnFxParticle(p, true);
      this.fxParticles.push(p);
    }
  }

  resizeFx() {
    if (!this.fxCanvas || !this.fxCtx) return;
    // Match the canvas's CSS box (100% of the fixed detail overlay) so
    // particles are never stretched when mobile browser chrome changes.
    const rect = this.detailRoot ? this.detailRoot.getBoundingClientRect() : null;
    const w = Math.max(1, rect && rect.width ? rect.width : window.innerWidth);
    const h = Math.max(1, rect && rect.height ? rect.height : window.innerHeight);
    const scale = Math.min(window.devicePixelRatio || 1, 1.5);
    this.fxCanvas.width = Math.max(1, Math.round(w * scale));
    this.fxCanvas.height = Math.max(1, Math.round(h * scale));
    this.fxCtx.setTransform(scale, 0, 0, scale, 0, 0);
    this.fxW = w;
    this.fxH = h;
  }

  spawnFxParticle(p, initial = false) {
    const w = this.fxW || window.innerWidth || 1;
    const h = this.fxH || window.innerHeight || 1;
    const rnd = Math.random;
    const palette = this.fxPalette;

    if (p.kind === 'petals') {
      p.color = palette[Math.floor(rnd() * Math.min(3, palette.length))];
      p.x = initial ? rnd() * w : rnd() * (w + 80) - 40;
      p.y = initial ? rnd() * h : -24;
      p.vx = -8 + rnd() * 16;
      p.vy = 16 + rnd() * 26;
      p.size = 5 + rnd() * 9;
      p.rot = rnd() * Math.PI * 2;
      p.vr = (rnd() - 0.5) * 1.6;
      p.sway = rnd() * Math.PI * 2;
      p.swayAmp = 10 + rnd() * 20;
      p.alpha = 0.3 + rnd() * 0.36;
    } else if (p.kind === 'berry') {
      p.color = palette[Math.floor(rnd() * Math.min(3, palette.length))];
      p.x = initial ? rnd() * w : rnd() * (w + 60) - 30;
      p.y = initial ? rnd() * h : h + 26;
      p.vx = -6 + rnd() * 12;
      p.vy = -(10 + rnd() * 22);
      p.size = 7 + rnd() * 10;
      p.rot = (rnd() - 0.5) * 0.6;
      p.sway = rnd() * Math.PI * 2;
      p.swayAmp = 8 + rnd() * 16;
      p.alpha = 0.24 + rnd() * 0.26;
    } else if (p.kind === 'shards') {
      p.color = palette[Math.floor(rnd() * palette.length)];
      p.x = initial ? rnd() * w : -24;
      p.y = initial ? rnd() * h : rnd() * (h + 40) - 20;
      p.vx = 14 + rnd() * 34;
      p.vy = -8 + rnd() * 16;
      p.size = 3 + rnd() * 7;
      p.rot = rnd() * Math.PI * 2;
      p.vr = (rnd() - 0.5) * 2.4;
      p.twinkle = rnd() * Math.PI * 2;
      p.alpha = 0.4 + rnd() * 0.42;
      p.shape = rnd() < 0.5 ? 'star' : 'diamond';
    } else if (p.kind === 'gears') {
      p.color = palette[Math.floor(rnd() * Math.min(3, palette.length))];
      p.x = initial ? rnd() * w : rnd() * (w + 60) - 30;
      p.y = initial ? rnd() * h : h + 24;
      p.vx = -7 + rnd() * 14;
      p.vy = -(8 + rnd() * 18);
      p.size = 5 + rnd() * 9;
      p.rot = rnd() * Math.PI * 2;
      p.vr = (rnd() - 0.5) * 2.6;
      p.sway = rnd() * Math.PI * 2;
      p.swayAmp = 5 + rnd() * 10;
      p.alpha = 0.34 + rnd() * 0.38;
    } else if (p.kind === 'paper') {
      p.color = rnd() < 0.5 ? palette[0] : palette[3];
      p.accent = palette[2];
      p.x = initial ? rnd() * w : -24;
      p.y = initial ? rnd() * h : rnd() * (h + 60) - 30;
      p.vx = 22 + rnd() * 28;
      p.vy = -8 + rnd() * 16;
      p.size = 5 + rnd() * 7;
      p.rot = rnd() * Math.PI * 2;
      p.vr = (rnd() - 0.5) * 2.2;
      p.alpha = 0.38 + rnd() * 0.34;
    } else {
      p.x = rnd() * w;
      p.y = initial ? rnd() * h : h + 24;
      p.vx = (rnd() - 0.5) * 8;
      p.vy = -(16 + rnd() * 30);
      p.size = 4 + rnd() * 12;
      p.sway = rnd() * Math.PI * 2;
      p.swayAmp = 6 + rnd() * 12;
      p.rot = (rnd() - 0.5) * 0.5;
      p.alpha = 0.3 + rnd() * 0.34;
      p.note = rnd() < 0.3;
      p.char = rnd() < 0.5 ? '\u266A' : '\u266B';
      p.color = p.note && palette.length ? palette[Math.floor(rnd() * Math.min(2, palette.length))] : palette[Math.floor(rnd() * (palette.length - 1))];
    }
  }

  updateDetailFx(dt) {
    const ctx = this.fxCtx;
    const particles = this.fxParticles;
    if (!ctx || !particles || particles.length === 0) return;
    const w = this.fxW;
    const h = this.fxH;
    ctx.clearRect(0, 0, w, h);

    for (const p of particles) {
      const s = p.size;
      if (p.kind === 'petals') {
        p.sway += dt * 1.4;
        p.x += (p.vx + Math.sin(p.sway) * p.swayAmp) * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.y > h + 28 || p.x < -48 || p.x > w + 48) {
          this.spawnFxParticle(p, false);
          continue;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.bezierCurveTo(s * 0.95, -s * 0.45, s * 0.85, s * 0.55, 0, s);
        ctx.bezierCurveTo(-s * 0.85, s * 0.55, -s * 0.95, -s * 0.45, 0, -s);
        ctx.fill();
        ctx.globalAlpha = p.alpha * 0.65;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(-s * 0.22, -s * 0.15, s * 0.22, s * 0.48, 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'berry') {
        p.sway += dt * 1.1;
        p.x += (p.vx + Math.sin(p.sway) * p.swayAmp) * dt;
        p.y += p.vy * dt;
        if (p.y < -44 || p.x < -50 || p.x > w + 50) {
          this.spawnFxParticle(p, false);
          continue;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.sin(p.sway) * 0.12);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(-s * 0.65, s * 0.2, s * 0.6, 0, Math.PI * 2);
        ctx.arc(0, -s * 0.2, s * 0.82, 0, Math.PI * 2);
        ctx.arc(s * 0.72, s * 0.18, s * 0.58, 0, Math.PI * 2);
        ctx.arc(0, s * 0.34, s * 0.62, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = p.alpha * 0.6;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-s * 0.22, -s * 0.36, s * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'shards') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.twinkle += dt * 3.2;
        if (p.x > w + 36 || p.y < -36 || p.y > h + 36) {
          this.spawnFxParticle(p, false);
          continue;
        }
        const a = p.alpha * (0.5 + 0.5 * Math.sin(p.twinkle));
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, a);
        ctx.fillStyle = p.color;
        if (p.shape === 'star') {
          ctx.beginPath();
          for (let i = 0; i < 8; i++) {
            const angle = (i * Math.PI) / 4;
            const radius = i % 2 === 0 ? s : s * 0.28;
            ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
          }
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(0, -s * 1.4);
          ctx.lineTo(s * 0.42, 0);
          ctx.lineTo(0, s * 1.4);
          ctx.lineTo(-s * 0.42, 0);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else if (p.kind === 'gears') {
        p.sway += dt * 1.1;
        p.x += (p.vx + Math.sin(p.sway) * p.swayAmp) * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.y < -44 || p.x < -50 || p.x > w + 50) {
          this.spawnFxParticle(p, false);
          continue;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.strokeStyle = p.color;
        for (let i = 0; i < 8; i++) {
          ctx.save();
          ctx.rotate((i * Math.PI) / 4);
          ctx.fillRect(-s * 0.16, -s * 1.28, s * 0.32, s * 0.52);
          ctx.restore();
        }
        ctx.lineWidth = Math.max(1.6, s * 0.34);
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.78, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = Math.max(1, s * 0.16);
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 4;
          ctx.beginPath();
          ctx.moveTo(-Math.cos(a) * s * 0.78, -Math.sin(a) * s * 0.78);
          ctx.lineTo(Math.cos(a) * s * 0.78, Math.sin(a) * s * 0.78);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.24, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'paper') {
        p.x += p.vx * dt;
        p.y += (p.vy + Math.sin(p.x * 0.02) * 14) * dt;
        p.rot += p.vr * dt;
        if (p.x > w + 40 || p.y < -40 || p.y > h + 40) {
          this.spawnFxParticle(p, false);
          continue;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(-s, s * 0.5);
        ctx.lineTo(s, 0);
        ctx.lineTo(-s * 0.35, -s * 0.62);
        ctx.lineTo(-s * 0.08, 0);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = p.alpha * 0.82;
        ctx.fillStyle = p.accent;
        ctx.beginPath();
        ctx.moveTo(-s, s * 0.5);
        ctx.lineTo(-s * 0.08, 0);
        ctx.lineTo(-s * 0.35, -s * 0.62);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        p.sway += dt * 1.2;
        p.x += (p.vx + Math.sin(p.sway) * p.swayAmp) * dt;
        p.y += p.vy * dt;
        if (p.y < -36 || p.x < -40 || p.x > w + 40) {
          this.spawnFxParticle(p, false);
          continue;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        if (p.note) {
          ctx.rotate(p.rot);
          ctx.globalAlpha = Math.min(1, p.alpha + 0.25);
          ctx.fillStyle = p.color;
          ctx.font = `${Math.round(p.size * 2.3)}px "Avenir Next", "Trebuchet MS", system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(p.char, 0, 0);
        } else {
          ctx.globalAlpha = p.alpha;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1, p.size * 0.16);
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = p.alpha * 0.8;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(-p.size * 0.32, -p.size * 0.34, Math.max(1, p.size * 0.18), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  // ------------------------------------------------------------ input/loop

  bindKeys() {
    this.onKeyDown = (event) => {
      const code = event.code;
      if (this.detailOpen) {
        if (code === 'Escape') {
          event.preventDefault();
          if (!event.repeat) this.closeDetail();
          return;
        }
        if (code === 'Space' || code === 'Enter' || code === 'KeyF') {
          // A focused button handles its own Enter/Space activation natively.
          const target = event.target;
          const onButton = target && target.closest && target.closest('button');
          if (!onButton) {
            event.preventDefault();
            if (!event.repeat) this.flipDetail();
          }
        }
        return;
      }
      if (code === 'Escape') {
        // Let an open dropdown close first rather than leaving the gallery.
        const target = event.target;
        if (target && target.tagName === 'SELECT') {
          target.blur();
          return;
        }
        event.preventDefault();
        if (!event.repeat) this.goBack();
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  update(dt) {
    this.elapsed += dt;
    const t = this.elapsed;
    const camera = this.game.camera;

    updatePadMenu(this.detailOpen && this.detailRoot ? this.detailRoot : this.rootEl, {
      preferred: this.detailOpen ? '.cs-detail-card' : '.cs-gallery-piece',
      onBack: () => {
        if (this.detailOpen) this.closeDetail();
        else this.goBack();
      }
    });
    if (this.game.scene !== this) return;

    if (this.prefs.reduceMotion) {
      for (const frame of this.floatFrames) {
        frame.position.y = frame.userData.baseY;
        frame.rotation.y = frame.userData.baseRy;
        frame.userData.inner.material.opacity = 0.34;
      }
      for (const ring of this.rings) {
        ring.mat.opacity = ring.baseOpacity * 0.85;
      }
      camera.position.set(0, this.cameraBase.y, this.cameraBase.z);
      camera.lookAt(0, this.cameraBase.lookY, -1);
    } else {
      // Museum backdrop: floating coloured frames, rotating gilded rings, dust.
      for (const frame of this.floatFrames) {
        frame.position.y = frame.userData.baseY + Math.sin(t * 0.7 + frame.userData.phase) * 0.16;
        frame.rotation.y = frame.userData.baseRy + Math.sin(t * 0.32 + frame.userData.phase) * 0.13;
        frame.userData.inner.material.opacity = 0.32 + Math.sin(t * 1.1 + frame.userData.phase) * 0.1;
      }
      for (const ring of this.rings) {
        ring.mesh.rotation.z += ring.speed * dt;
        ring.mat.opacity = ring.baseOpacity * (0.72 + 0.28 * Math.sin(t * 1.2 + ring.phase));
      }
      if (this.prefs.particles) this.dust.rotation.y += dt * 0.02;

      camera.position.x = Math.sin(t * 0.23) * 0.55;
      camera.position.y = this.cameraBase.y + Math.sin(t * 0.31) * 0.12;
      camera.position.z = this.cameraBase.z;
      camera.lookAt(0, this.cameraBase.lookY, -1);
    }

    if (this.detailOpen) {
      this.updateDetailTilt(dt);
      if (!this.prefs.reduceMotion) this.updateDetailFx(dt);
    }
  }

  updateDetailTilt(dt) {
    if (!this.detailTiltEl) return;
    const k = Math.min(1, dt * 9);
    this.tilt.x += (this.tilt.tx - this.tilt.x) * k;
    this.tilt.y += (this.tilt.ty - this.tilt.y) * k;
    const x = this.tilt.x;
    const y = this.tilt.y;

    this.detailTiltEl.style.transform =
      `rotateX(${(-y * 8).toFixed(2)}deg) rotateY(${(x * 12).toFixed(2)}deg)`;

    // Parallax layers slide against the tilt so the artwork reads as depth.
    if (this.detailArtEl) {
      this.detailArtEl.style.transform =
        `translate3d(${(-x * 8).toFixed(1)}px, ${(-y * 6).toFixed(1)}px, 0) scale(1.12)`;
    }
    if (this.detailGlareEl) {
      this.detailGlareEl.style.transform =
        `translate3d(${(-x * 26).toFixed(1)}px, ${(-y * 20).toFixed(1)}px, 0)`;
    }
    if (this.detailHaloEl) {
      this.detailHaloEl.style.transform =
        `translate(calc(-50% + ${(x * 28).toFixed(1)}px), calc(-50% + ${(y * 22).toFixed(1)}px)) scale(${(1.02 + Math.abs(x) * 0.035).toFixed(3)})`;
    }
  }

  resize(width, height) {
    const camera = this.game.camera;
    camera.fov = 44;
    camera.near = 0.1;
    camera.far = 900;
    camera.updateProjectionMatrix();

    const narrow = width < height;
    this.cameraBase = { y: narrow ? 3.4 : 2.6, z: narrow ? 13.2 : 11.0, lookY: narrow ? 2.0 : 1.6 };
    camera.position.set(0, this.cameraBase.y, this.cameraBase.z);
    camera.lookAt(0, this.cameraBase.lookY, -1);

    if (this.detailOpen) {
      this.layoutDetail();
      this.resizeFx();
    }
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    if (this.unsubscribeBackend) {
      this.unsubscribeBackend();
      this.unsubscribeBackend = null;
    }
    if (this.rootEl) {
      this.rootEl.removeAttribute('aria-hidden');
      if ('inert' in this.rootEl) this.rootEl.inert = false;
    }
    if (this.detailRoot) {
      this.detailRoot.remove();
      this.detailRoot = null;
    }
    this.detailOpen = false;
    clearHUD();
  }
}
