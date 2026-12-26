// The Garage: an interactive 3D showroom for the cars you own.
//
// Drag on the canvas to orbit the camera, pinch or scroll to zoom. The side
// panel lists the car's five stats, offers a car pick for the next race and
// replays the card's transformation show.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { CARDS } from '../data/cards.js';
import { cardFrontDataURL } from '../cardsvg.js';
import { createCarFactory } from '../cars.js';
import { getOwnedCards, getSelectedCar, setSelectedCar } from '../collection.js';
import { getSettings } from '../settings.js';
import { t } from '../i18n.js';
import { updatePadMenu } from '../gamepad.js';
import { clearHUD } from '../hud.js';
import { haptic } from '../haptics.js';
import { iconDataURI } from '../icons.js';
import {
  unlockAudio, startMusic, stopMusic, updateMusic, sfxClick, sfxSelect
} from '../audio.js';
import { makeGlowTexture } from '../fx.js';
import { TitleScene } from './TitleScene.js';
import { CardSelectScene } from './CardSelectScene.js';

const STAT_ROWS = [
  ['Top Speed', 'speed'],
  ['Acceleration', 'acceleration'],
  ['Handling', 'handling'],
  ['Stability', 'stability'],
  ['Boost', 'boost']
];

export class GarageScene extends Scene {
  constructor(game, params = {}) {
    super(game);
    this.from = params.from ?? 'title';
    this.mode = params.mode ?? null;
    this.initialCardId = params.cardId ?? null;
  }

  create() {
    unlockAudio();
    startMusic();

    this.elapsed = 0;
    this.phase = 'view'; // view | replay
    this.prefs = getSettings();
    this.ownedCards = getOwnedCards();
    if (this.ownedCards.length === 0) this.ownedCards = CARDS.slice(0, 3);
    this.selectedCarId = getSelectedCar();

    this.cardIndex = 0;
    const startId = this.initialCardId ?? this.selectedCarId;
    if (startId) {
      const idx = this.ownedCards.findIndex((card) => card.id === startId);
      if (idx >= 0) this.cardIndex = idx;
    }

    // Viewer state
    this.yaw = 0.62;
    this.targetYaw = 0.62;
    this.pitch = 0.34;
    this.targetPitch = 0.34;
    this.zoom = 1;
    this.targetZoom = 1;
    this.zoomMin = 0.58;
    this.zoomMax = 1.75;
    this.pointers = new Map();
    this.pinchDist = 0;
    this.keys = new Set();
    this.freeRect = null;
    this.viewW = 0;
    this.viewH = 0;
    this.carAppear = 1;
    this.activeCar = null;
    this.currentCard = null;

    this.buildScene();
    this.buildCarModels();
    this.buildDom();
    this.buildViewerInput();
    this.bindKeys();
    this.showCard(this.cardIndex, true);
  }

  // -------------------------------------------------------------- 3D garage

  buildScene() {
    this.root.background = new THREE.Color(0x06030f);
    this.root.fog = new THREE.FogExp2(0x08041a, 0.015);

    this.root.add(new THREE.AmbientLight(0x9a86ff, 0.95));

    const key = new THREE.DirectionalLight(0xffd6f2, 2.1);
    key.position.set(6, 10, 7);
    this.root.add(key);
    const fill = new THREE.DirectionalLight(0x6ee6ff, 0.85);
    fill.position.set(-7, 5, -4);
    this.root.add(fill);

    this.cardLight = new THREE.PointLight(0xff4f9a, 50, 32, 2);
    this.cardLight.position.set(4.5, 4.2, 4.8);
    this.root.add(this.cardLight);

    // Showroom floor with a neon grid running out to the fog.
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(34, 64),
      new THREE.MeshStandardMaterial({
        color: 0x0f0a22, roughness: 0.45, metalness: 0.55,
        emissive: 0x140a2c, emissiveIntensity: 0.45
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.38;
    this.root.add(floor);

    const grid = new THREE.GridHelper(90, 45, 0xff5fd6, 0x3a267c);
    grid.position.y = -0.37;
    grid.material.transparent = true;
    grid.material.opacity = 0.26;
    grid.material.depthWrite = false;
    this.root.add(grid);

    // Turntable pedestal the car sits on.
    this.pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x1b1034, roughness: 0.32, metalness: 0.6,
      emissive: 0x2b0e58, emissiveIntensity: 0.85
    });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(4.35, 4.8, 0.38, 48), this.pedestalMat);
    pedestal.position.y = -0.19;
    this.root.add(pedestal);

    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xff4f9a, transparent: true, opacity: 0.68, toneMapped: false
    });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(4.38, 0.05, 8, 96), this.ringMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.02;
    this.root.add(rim);

    this.neonMat = new THREE.MeshBasicMaterial({
      color: 0x8b6cff, transparent: true, opacity: 0.5, toneMapped: false
    });
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(6.1, 0.035, 8, 96), this.neonMat);
    outerRing.rotation.x = Math.PI / 2;
    outerRing.position.y = -0.26;
    this.root.add(outerRing);

    // Neon pillars ring the showroom far behind the car so every orbit angle
    // stays framed without blocking the view.
    const pillarGeo = new THREE.CylinderGeometry(0.14, 0.2, 12, 8);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 10;
      const pillar = new THREE.Mesh(pillarGeo, this.neonMat);
      pillar.position.set(Math.cos(a) * 26, 5.5, Math.sin(a) * 26);
      this.root.add(pillar);
    }

    // Glow pool on the pedestal and a soft blob shadow under the car.
    const glowTex = makeGlowTexture();
    this.floorGlowMat = new THREE.MeshBasicMaterial({
      map: glowTex, color: 0xff4f9a, transparent: true, opacity: 0.46,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });
    const glowDisc = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 7.6), this.floorGlowMat);
    glowDisc.rotation.x = -Math.PI / 2;
    glowDisc.position.y = 0.008;
    this.root.add(glowDisc);

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(4.1, 5.3),
      new THREE.MeshBasicMaterial({
        map: glowTex, color: 0x000000, transparent: true, opacity: 0.55,
        depthWrite: false, toneMapped: false
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.014;
    this.root.add(shadow);

    // Drifting dust around the showroom.
    const count = 180;
    const positions = new Float32Array(count * 3);
    let seed = 44711;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 7 + rnd() * 22;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = 0.4 + rnd() * 10;
      positions[i * 3 + 2] = Math.sin(a) * r;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      color: 0xb69bff, size: 0.22, map: glowTex, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    }));
    if (!this.prefs.particles) this.dust.visible = false;
    this.root.add(this.dust);

    this.carRoot = new THREE.Group();
    this.carRoot.position.y = 0.035;
    this.root.add(this.carRoot);
  }

  buildCarModels() {
    this.carFactory = createCarFactory();
    this.carGroups = new Map();
    for (const card of this.ownedCards) {
      const group = this.carFactory.build(card.id);
      group.visible = false;
      this.carRoot.add(group);
      this.carGroups.set(card.id, group);
    }
  }

  // -------------------------------------------------------------------- DOM

  buildDom() {
    const touch = window.matchMedia('(any-pointer: coarse)').matches;
    const root = document.createElement('div');
    root.className = 'cs-screen cs-garage';
    root.innerHTML = `
      <header class="cs-header cs-garage-top">
        <button class="cs-icon-btn cs-garage-back" type="button" data-action="back" aria-label="Back">
          <span class="cs-btn-icon" data-icon="arrow-left"></span>
        </button>
        <div class="cs-garage-title">
          <div class="cs-eyebrow">PERSONAL GARAGE</div>
          <h1>Garage</h1>
        </div>
        <div class="cs-garage-count" role="status" aria-live="polite">
          <strong class="cs-garage-index">1</strong>
          <span>/ <span class="cs-garage-total">3</span> owned</span>
        </div>
      </header>

      <div class="cs-garage-nav">
        <button class="cs-icon-btn cs-garage-navbtn" type="button" data-action="prev" aria-label="Previous car">
          <span class="cs-btn-icon" data-icon="chevron-left"></span>
        </button>
        <button class="cs-icon-btn cs-garage-navbtn" type="button" data-action="next" aria-label="Next car">
          <span class="cs-btn-icon" data-icon="chevron-right"></span>
        </button>
      </div>

      <aside class="cs-garage-panel">
        <div class="cs-garage-ident">
          <img class="cs-garage-card" alt="" draggable="false">
          <div class="cs-garage-ident-text">
            <span class="cs-eyebrow cs-garage-series"></span>
            <h2 class="cs-garage-name"></h2>
            <span class="cs-garage-tagline"></span>
          </div>
        </div>

        <div class="cs-garage-stats"></div>

        <div class="cs-garage-view">
          <span class="cs-garage-view-label">VIEWER</span>
          <div class="cs-garage-viewbtns">
            <button class="cs-icon-btn cs-garage-viewbtn" type="button" data-action="rot-left" aria-label="Rotate left">
              <span class="cs-btn-icon" data-icon="rotate-ccw"></span>
            </button>
            <button class="cs-icon-btn cs-garage-viewbtn" type="button" data-action="rot-right" aria-label="Rotate right">
              <span class="cs-btn-icon" data-icon="rotate-cw"></span>
            </button>
            <button class="cs-icon-btn cs-garage-viewbtn" type="button" data-action="zoom-out" aria-label="Zoom out">
              <span class="cs-btn-icon" data-icon="zoom-out"></span>
            </button>
            <button class="cs-icon-btn cs-garage-viewbtn" type="button" data-action="zoom-in" aria-label="Zoom in">
              <span class="cs-btn-icon" data-icon="zoom-in"></span>
            </button>
          </div>
        </div>
        <p class="cs-garage-hint">${touch ? 'Drag to rotate &middot; Pinch to zoom' : 'Drag to rotate &middot; Scroll to zoom &middot; Q/E turn &middot; Z/X zoom'}</p>

        <div class="cs-garage-actions">
          <button class="cs-primary-btn cs-garage-select" type="button" data-action="select"></button>
          <button class="cs-ghost-btn cs-garage-replay" type="button" data-action="replay">
            <span class="cs-btn-icon" data-icon="repeat"></span>
            <span>Replay transformation</span>
          </button>
        </div>
        <p class="cs-garage-note" aria-live="polite"></p>
        <p class="cs-garage-keys">${touch ? 'Tap the arrows to browse your cars' : '&larr;/&rarr; browse &middot; T replay &middot; S select &middot; Esc back'}</p>
      </aside>
    `;

    document.getElementById('hud').appendChild(root);
    this.rootEl = root;
    this.panelEl = root.querySelector('.cs-garage-panel');
    this.cardEl = root.querySelector('.cs-garage-card');
    this.seriesEl = root.querySelector('.cs-garage-series');
    this.nameEl = root.querySelector('.cs-garage-name');
    this.taglineEl = root.querySelector('.cs-garage-tagline');
    this.statsEl = root.querySelector('.cs-garage-stats');
    this.indexEl = root.querySelector('.cs-garage-index');
    this.totalEl = root.querySelector('.cs-garage-total');
    this.countEl = root.querySelector('.cs-garage-count');
    this.selectBtn = root.querySelector('.cs-garage-select');
    this.noteEl = root.querySelector('.cs-garage-note');
    this.prevBtn = root.querySelector('[data-action="prev"]');
    this.nextBtn = root.querySelector('[data-action="next"]');

    this.totalEl.textContent = String(this.ownedCards.length);
    if (this.ownedCards.length <= 1) {
      this.prevBtn.disabled = true;
      this.nextBtn.disabled = true;
    }

    root.querySelector('[data-action="back"]').addEventListener('click', () => this.goBack());
    this.prevBtn.addEventListener('click', () => this.stepCard(-1));
    this.nextBtn.addEventListener('click', () => this.stepCard(1));
    root.querySelector('[data-action="rot-left"]').addEventListener('click', () => this.nudgeView('rot-left'));
    root.querySelector('[data-action="rot-right"]').addEventListener('click', () => this.nudgeView('rot-right'));
    root.querySelector('[data-action="zoom-out"]').addEventListener('click', () => this.nudgeView('zoom-out'));
    root.querySelector('[data-action="zoom-in"]').addEventListener('click', () => this.nudgeView('zoom-in'));
    this.selectBtn.addEventListener('click', () => this.selectCurrent());
    root.querySelector('[data-action="replay"]').addEventListener('click', () => this.replayTransformation());

    this.applyIcons();
  }

  applyIcons() {
    if (!this.rootEl) return;
    for (const node of this.rootEl.querySelectorAll('[data-icon]')) {
      const onPrimary = !!node.closest('.cs-primary-btn');
      const uri = iconDataURI(node.dataset.icon, onPrimary ? '#14051f' : '#ffffff');
      if (uri) node.style.backgroundImage = `url("${uri}")`;
    }
  }

  // ------------------------------------------------------------- car switch

  showCard(index, initial = false) {
    if (!this.ownedCards.length) return;
    const total = this.ownedCards.length;
    const wrapped = ((index % total) + total) % total;
    this.cardIndex = wrapped;
    const card = this.ownedCards[wrapped];
    this.currentCard = card;

    for (const [id, group] of this.carGroups) {
      group.visible = id === card.id;
    }
    const group = this.carGroups.get(card.id) ?? null;
    this.activeCar = group;
    const instant = initial || this.prefs.reduceMotion;
    if (group) {
      group.scale.setScalar(instant ? 1 : 0.82);
    }
    this.carAppear = instant ? 1 : 0;

    // Theme the showroom and the UI to the car's card.
    this.rootEl.style.setProperty('--card-primary', card.colors.primary);
    this.rootEl.style.setProperty('--card-secondary', card.colors.secondary);
    this.rootEl.style.setProperty('--card-accent', card.colors.accent);
    this.rootEl.style.setProperty('--card-glow', card.colors.glow);
    this.rootEl.style.setProperty('--card-dark', card.colors.dark);
    this.pedestalMat.emissive.set(card.colors.dark);
    this.ringMat.color.set(card.colors.primary);
    this.neonMat.color.set(card.colors.glow);
    this.floorGlowMat.color.set(card.colors.primary);
    this.cardLight.color.set(card.colors.primary);

    this.nameEl.textContent = card.name;
    this.seriesEl.textContent = card.series;
    this.taglineEl.textContent = card.tagline;
    this.cardEl.src = cardFrontDataURL(card, 120, 168);
    this.cardEl.alt = t('{name} card', { name: card.name });
    this.indexEl.textContent = String(wrapped + 1);
    this.totalEl.textContent = String(total);
    if (this.countEl) {
      this.countEl.setAttribute('aria-label', t('Car {n} of {total} owned', { n: wrapped + 1, total }));
    }

    this.statsEl.innerHTML = STAT_ROWS.map(([label, key]) => {
      const value = Number(card.displayStats?.[key] ?? 0);
      const pct = Math.max(0, Math.min(100, value * 10));
      return `
        <div class="cs-garage-stat">
          <span class="cs-garage-stat-label">${label}</span>
          <i class="cs-garage-stat-bar"><b style="width:${pct}%"></b></i>
          <span class="cs-garage-stat-value">${value.toFixed(1)}</span>
        </div>
      `;
    }).join('');

    this.syncSelectButton();
    if (this.viewW && this.viewH) this.updateViewMetrics();
  }

  stepCard(delta) {
    if (this.phase === 'replay' || this.ownedCards.length <= 1) return;
    sfxSelect();
    haptic('tick');
    this.showCard(this.cardIndex + delta);
  }

  syncSelectButton() {
    const card = this.currentCard;
    if (!card || !this.selectBtn) return;
    const picked = this.selectedCarId === card.id;
    this.selectBtn.classList.toggle('is-picked', picked);
    this.selectBtn.setAttribute('aria-pressed', picked ? 'true' : 'false');
    this.selectBtn.innerHTML =
      `<span class="cs-btn-icon" data-icon="${picked ? 'check' : 'car'}"></span>` +
      `<span>${t(picked ? 'Selected for next race' : 'Select for next race')}</span>`;

    const pickedCard = this.selectedCarId ? CARDS.find((c) => c.id === this.selectedCarId) : null;
    if (this.noteEl) {
      this.noteEl.textContent = pickedCard
        ? t('{name} is set for your next race.', { name: pickedCard.name })
        : t('Pick a car to set it for your next race.');
    }
    this.applyIcons();
  }

  selectCurrent() {
    if (!this.currentCard || this.phase === 'replay') return;
    if (!setSelectedCar(this.currentCard.id)) return;
    this.selectedCarId = this.currentCard.id;
    sfxSelect();
    haptic('tick');
    this.syncSelectButton();
  }

  // ------------------------------------------------------------ viewer input

  buildViewerInput() {
    const canvas = this.game.renderer.domElement;

    this.onPointerDown = (event) => {
      if (this.phase === 'replay') return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is an enhancement; dragging still works without it.
      }
      if (this.pointers.size >= 2) this.pinchDist = this.pointerDistance();
      else this.pinchDist = 0;
    };

    this.onPointerMove = (event) => {
      const prev = this.pointers.get(event.pointerId);
      if (!prev) return;
      const dx = event.clientX - prev.x;
      const dy = event.clientY - prev.y;
      prev.x = event.clientX;
      prev.y = event.clientY;

      if (this.pointers.size === 1) {
        this.targetYaw -= dx * 0.0075;
        this.targetPitch = clamp(this.targetPitch + dy * 0.0045, 0.08, 0.95);
      } else if (this.pointers.size === 2) {
        const dist = this.pointerDistance();
        if (this.pinchDist > 0 && dist > 0) {
          this.targetZoom = clamp(this.targetZoom * (this.pinchDist / dist), this.zoomMin, this.zoomMax);
        }
        this.pinchDist = dist;
      }
    };

    this.onPointerUp = (event) => {
      if (!this.pointers.has(event.pointerId)) return;
      this.pointers.delete(event.pointerId);
      if (this.pointers.size < 2) this.pinchDist = 0;
    };

    this.onWheel = (event) => {
      if (this.phase === 'replay') return;
      event.preventDefault();
      const factor = Math.exp(event.deltaY * 0.0011);
      this.targetZoom = clamp(this.targetZoom * factor, this.zoomMin, this.zoomMax);
    };

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('lostpointercapture', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  pointerDistance() {
    const pts = [...this.pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  nudgeView(action) {
    if (action === 'rot-left') this.targetYaw += 0.45;
    else if (action === 'rot-right') this.targetYaw -= 0.45;
    else if (action === 'zoom-in') this.targetZoom = clamp(this.targetZoom / 1.16, this.zoomMin, this.zoomMax);
    else if (action === 'zoom-out') this.targetZoom = clamp(this.targetZoom * 1.16, this.zoomMin, this.zoomMax);
    haptic('tick');
  }

  bindKeys() {
    this.onKeyDown = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const code = event.code;
      const handled = [
        'ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'KeyZ', 'KeyX',
        'KeyT', 'KeyS', 'Enter', 'Space', 'Escape', 'Equal', 'Minus',
        'NumpadAdd', 'NumpadSubtract'
      ];
      if (!handled.includes(code)) return;
      if (code === 'Enter' || code === 'Space') {
        const target = event.target;
        if (target && target.closest && target.closest('button')) return;
      }
      event.preventDefault();
      this.keys.add(code);
      if (event.repeat) return;

      if (code === 'Escape') {
        this.keys.delete(code);
        this.goBack();
        return;
      }
      if (this.phase === 'replay') return;
      if (code === 'ArrowLeft' || code === 'KeyA') {
        this.keys.delete(code);
        this.stepCard(-1);
        return;
      }
      if (code === 'ArrowRight' || code === 'KeyD') {
        this.keys.delete(code);
        this.stepCard(1);
        return;
      }
      if (code === 'Enter' || code === 'Space' || code === 'KeyT') {
        this.keys.delete(code);
        this.replayTransformation();
        return;
      }
      if (code === 'KeyS') {
        this.keys.delete(code);
        this.selectCurrent();
      }
    };
    this.onKeyUp = (event) => this.keys.delete(event.code);
    this.onBlur = () => {
      this.keys.clear();
      this.pointers.clear();
      this.pinchDist = 0;
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  // ------------------------------------------------------------ navigation

  goBack() {
    if (this.phase === 'replay') return;
    sfxClick();
    if (this.from === 'select') this.game.start(CardSelectScene, this.mode ? { mode: this.mode } : undefined);
    else this.game.start(TitleScene);
  }

  replayTransformation() {
    if (this.phase === 'replay' || !this.currentCard) return;
    this.phase = 'replay';
    stopMusic();
    this.game.start(CardSelectScene, {
      replay: true,
      replayCardId: this.currentCard.id,
      mode: this.mode ?? undefined,
      afterTransform: {
        scene: GarageScene,
        params: { from: this.from, cardId: this.currentCard.id, mode: this.mode ?? undefined }
      }
    });
  }

  // ----------------------------------------------------------------- camera

  updateViewMetrics() {
    const width = this.viewW || window.innerWidth || 1;
    const height = this.viewH || window.innerHeight || 1;
    const headerBottom = Math.min(68, height * 0.2);
    let free = { cx: width / 2, cy: height / 2, w: width, h: height };

    if (this.panelEl) {
      const r = this.panelEl.getBoundingClientRect();
      if (r.width >= width * 0.7) {
        // Bottom sheet: keep the car in the open area above it.
        const bottom = Math.max(headerBottom + 140, r.top - 6);
        free = {
          cx: width / 2,
          cy: (headerBottom + Math.min(bottom, height)) / 2,
          w: width,
          h: Math.max(120, Math.min(bottom, height) - headerBottom)
        };
      } else if (r.left >= width * 0.4) {
        // Right sidebar: keep the car in the space left of it.
        const right = Math.max(width * 0.35, r.left - 6);
        free = {
          cx: right / 2,
          cy: (headerBottom + height) / 2,
          w: right,
          h: Math.max(120, height - headerBottom)
        };
      }
    }
    this.freeRect = free;
  }

  updateCamera() {
    const camera = this.game.camera;
    const width = this.viewW || window.innerWidth || 1;
    const height = this.viewH || window.innerHeight || 1;
    const free = this.freeRect ?? { cx: width / 2, cy: height / 2, w: width, h: height };
    const aspect = width / height;
    const fovRad = (camera.fov * Math.PI) / 180;
    const tanHalf = Math.tan(fovRad / 2);
    const fw = Math.max(0.25, free.w / width);
    const fh = Math.max(0.25, free.h / height);
    const dWidth = 2.85 / (tanHalf * aspect * fw);
    const dHeight = 1.7 / (tanHalf * fh);
    const baseDist = Math.max(4.4, dWidth, dHeight);
    const dist = baseDist * this.zoom;

    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);
    const sinPitch = Math.sin(this.pitch);
    const cosPitch = Math.cos(this.pitch);

    // Unit offset from the focus point back to the camera.
    const ox = sinYaw * cosPitch;
    const oy = sinPitch;
    const oz = cosYaw * cosPitch;

    // Horizontal right and screen-up vectors for this camera angle.
    const rx = cosYaw;
    const rz = -sinYaw;
    const ux = -sinYaw * sinPitch;
    const uy = cosPitch;
    const uz = -cosYaw * sinPitch;

    // Shift the aim point so the car sits in the open area, not under the panel.
    const nx = (free.cx - width / 2) / (width / 2);
    const ny = (free.cy - height / 2) / (height / 2);
    const halfW = tanHalf * dist * aspect;
    const halfH = tanHalf * dist;
    const focusY = 0.72;
    const aimX = -rx * nx * halfW + ux * ny * halfH;
    const aimY = focusY + uy * ny * halfH;
    const aimZ = -rz * nx * halfW + uz * ny * halfH;

    camera.position.set(aimX + ox * dist, aimY + oy * dist, aimZ + oz * dist);
    camera.lookAt(aimX, aimY, aimZ);
  }

  // ------------------------------------------------------------------- loop

  update(dt) {
    updateMusic(dt);
    this.elapsed += dt;
    updatePadMenu(this.rootEl, {
      preferred: '.cs-garage-select',
      onBack: () => this.goBack()
    });
    if (this.game.scene !== this) return;

    const rotSpeed = 1.7;
    if (this.keys.has('KeyQ')) this.targetYaw += rotSpeed * dt;
    if (this.keys.has('KeyE')) this.targetYaw -= rotSpeed * dt;
    const zoomIn = this.keys.has('KeyX') || this.keys.has('Equal') || this.keys.has('NumpadAdd');
    const zoomOut = this.keys.has('KeyZ') || this.keys.has('Minus') || this.keys.has('NumpadSubtract');
    if (zoomIn) this.targetZoom = clamp(this.targetZoom * Math.exp(-1.3 * dt), this.zoomMin, this.zoomMax);
    if (zoomOut) this.targetZoom = clamp(this.targetZoom * Math.exp(1.3 * dt), this.zoomMin, this.zoomMax);

    const follow = Math.min(1, dt * 8);
    this.yaw += (this.targetYaw - this.yaw) * follow;
    this.pitch += (this.targetPitch - this.pitch) * follow;
    this.zoom += (this.targetZoom - this.zoom) * follow;

    if (this.prefs.reduceMotion) {
      if (this.ringMat) this.ringMat.opacity = 0.65;
      if (this.floorGlowMat) this.floorGlowMat.opacity = 0.45;
      if (this.cardLight) this.cardLight.intensity = 50;
    } else {
      if (this.carAppear < 1) {
        this.carAppear = Math.min(1, this.carAppear + dt * 4.5);
        if (this.activeCar) {
          const eased = 1 - Math.pow(1 - this.carAppear, 3);
          this.activeCar.scale.setScalar(0.82 + 0.18 * eased);
        }
      }
      if (this.ringMat) this.ringMat.opacity = 0.55 + Math.sin(this.elapsed * 2.1) * 0.16;
      if (this.floorGlowMat) this.floorGlowMat.opacity = 0.42 + Math.sin(this.elapsed * 1.8) * 0.1;
      if (this.cardLight) this.cardLight.intensity = 46 + Math.sin(this.elapsed * 2.3) * 10;
      if (this.dust && this.prefs.particles) this.dust.rotation.y += dt * 0.02;
    }

    this.updateCamera();
  }

  resize(width, height) {
    this.viewW = width;
    this.viewH = height;
    const camera = this.game.camera;
    camera.fov = 42;
    camera.near = 0.1;
    camera.far = 700;
    camera.updateProjectionMatrix();
    this.updateViewMetrics();
  }

  dispose() {
    stopMusic();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    const canvas = this.game.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointercancel', this.onPointerUp);
    canvas.removeEventListener('lostpointercapture', this.onPointerUp);
    canvas.removeEventListener('wheel', this.onWheel);
    this.pointers.clear();
    this.keys.clear();
    clearHUD();
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
