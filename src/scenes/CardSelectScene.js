// Card selection screen: the six launch cards laid out as big collectible card
// fronts. Picking one plays a short, skippable transformation show unique to
// that card, then hands off to the race with its own race car, stats and trail.
//
// This is a DOM overlay over a live Three.js backdrop — a slowly drifting
// card pedestal in the card's colour — so the screen still feels like part of
// the same 3D world.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { CARDS } from '../data/cards.js';
import { cardFrontDataURL } from '../cardsvg.js';
import { createCardCanvas } from '../cardart.js';
import { createCarFactory } from '../cars.js';
import { getSelectedCar } from '../collection.js';
import { TRACKS, getSelectedTrackId, setSelectedTrackId, getTrackMeta } from '../tracks.js';
import { getSettings } from '../settings.js';
import { t as tr } from '../i18n.js';
import { CHAMPIONSHIP_ROUNDS } from '../modes.js';
import { clearHUD } from '../hud.js';
import { haptic } from '../haptics.js';
import { iconDataURI } from '../icons.js';
import {
  unlockAudio, startMusic, stopMusic, updateMusic, sfxClick, sfxSelect,
  sfxTransform, sfxBoost, isMuted, setMuted
} from '../audio.js';
import { ParticlePool, hexToRgb, makeGlowTexture, makeRingTexture } from '../fx.js';
import { RaceScene } from './RaceScene.js';
import { CollectionScene } from './CollectionScene.js';
import { GarageScene } from './GarageScene.js';
import { SettingsScene } from './SettingsScene.js';
import { TitleScene } from './TitleScene.js';
import { ModeRulesScene } from './ModeRulesScene.js';
import { updatePadMenu, getGamepadSnapshot, resetPadMenuFocus } from '../gamepad.js';

export class CardSelectScene extends Scene {
  constructor(game, params = {}) {
    super(game);
    this.replay = !!params.replay;
    this.replayCardId = params.replayCardId ?? null;
    this.afterTransform = params.afterTransform ?? null;
    this.mode = params.mode === 'time-trial' || params.mode === 'drift' || params.mode === 'championship'
      ? params.mode
      : 'race';
  }

  create() {
    unlockAudio();
    startMusic();
    this.selectedIndex = 0;
    this.phase = 'pick'; // pick | transform
    this.elapsed = 0;
    this.prefs = getSettings();
    this.cardEls = [];
    this.cardCanvases = [];
    this.dom = [];
    this.isChampionship = this.mode === 'championship';
    this.trackId = this.isChampionship ? CHAMPIONSHIP_ROUNDS[0].trackId : getSelectedTrackId();
    this.trackBtns = [];

    this.buildBackdrop();
    this.buildDom();
    this.bindKeys();

    // Only once the card is chosen do we build the 3D transformation stage.
    this.transformStage = null;

    // Start on the Garage pick when one is set, or go straight into the
    // transformation show when the Garage asked to replay it.
    const preferredId = this.replayCardId ?? getSelectedCar();
    const preferredIndex = preferredId ? CARDS.findIndex((card) => card.id === preferredId) : -1;
    this.select(preferredIndex >= 0 ? preferredIndex : 0, false);
    this.selectTrack(this.trackId, false);
    if (preferredId) {
      this.cardEls[this.selectedIndex]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    if (this.replay) this.beginTransform();
  }

  // ------------------------------------------------------------- backdrop

  buildBackdrop() {
    this.root.background = new THREE.Color(0x07030f);
    this.root.fog = new THREE.FogExp2(0x07030f, 0.012);

    this.root.add(new THREE.AmbientLight(0x8f7dff, 1.1));
    const key = new THREE.DirectionalLight(0xff8fe0, 2.2);
    key.position.set(6, 10, 8);
    this.root.add(key);
    const rim = new THREE.PointLight(0x5fe6ff, 60, 40, 2);
    rim.position.set(-8, 6, -6);
    this.root.add(rim);

    this.pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x1a1030, roughness: 0.35, metalness: 0.5,
      emissive: 0x2a0d55, emissiveIntensity: 0.8
    });
    this.pedestal = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 7.0, 0.6, 40), this.pedestalMat);
    this.pedestal.position.y = -2.6;
    this.root.add(this.pedestal);

    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xff5fd6, transparent: true, opacity: 0.55, toneMapped: false
    });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(8.4, 0.08, 8, 96), this.ringMat);
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = -2.2;
    this.root.add(this.ring);

    // drifting star dust behind the cards
    const count = 220;
    const positions = new Float32Array(count * 3);
    const rnd = seeded(555);
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 10 + rnd() * 46;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = -2 + rnd() * 26;
      positions[i * 3 + 2] = Math.sin(a) * r - 12;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dust = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xb69bff, size: 0.36, map: makeGlowTexture(),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    }));
    if (!this.prefs.particles) this.dust.visible = false;
    this.root.add(this.dust);

    // Six hovering 3D card slabs, one per launch card, on the pedestal.
    this.cardMeshes = [];
    const cardGeo = new THREE.PlaneGeometry(2.3, 3.22);
    CARDS.forEach((card, i) => {
      const canvas = createCardCanvas(card, 280, 392);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false });
      const mesh = new THREE.Mesh(cardGeo, material);
      const angle = (i - (CARDS.length - 1) / 2) * 0.62;
      const depth = Math.cos(angle) * 2.8;
      mesh.position.set(Math.sin(angle) * 5.9, 0.45 + depth * 0.25, depth - 4.6);
      mesh.rotation.y = angle * 0.72;
      mesh.userData.cardIndex = i;
      mesh.userData.baseY = mesh.position.y;
      mesh.userData.baseRotY = mesh.rotation.y;
      this.root.add(mesh);
      this.cardMeshes.push(mesh);
    });

    // Glow pool on the pedestal that takes the selected card's colour.
    this.glow = new THREE.Mesh(
      new THREE.CircleGeometry(4.2, 40),
      new THREE.MeshBasicMaterial({
        map: makeGlowTexture(), color: 0xff4f8b, transparent: true,
        opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
      })
    );
    this.glow.rotation.x = -Math.PI / 2;
    this.glow.position.y = -2.25;
    this.root.add(this.glow);
  }

  // ------------------------------------------------------------------ DOM

  buildDom() {
    const touch = window.matchMedia('(any-pointer: coarse)').matches;
    const root = document.createElement('div');
    root.className = 'cs-screen cs-select';
    const modeEyebrow = this.mode === 'time-trial'
      ? tr('TIME TRIAL')
      : this.mode === 'drift'
        ? tr('DRIFT CHALLENGE')
        : this.mode === 'championship'
          ? tr('CHAMPIONSHIP')
          : tr('SIX LAUNCH CARDS · FIVE TRACKS · 6 CARS');
    const headingText = this.mode === 'time-trial'
      ? tr('Time Trial: pick your card, then choose a circuit to set a personal best.')
      : this.mode === 'drift'
        ? tr('Drift Challenge: pick your card, then choose a circuit to chase the targets.')
        : this.mode === 'championship'
          ? tr('Championship: pick the card you will race across all three rounds.')
          : tr('Six cards. Five tracks. Pick your ride and track.');
    const primaryLabel = this.mode === 'time-trial'
      ? tr('Start Time Trial')
      : this.mode === 'drift'
        ? tr('Start Drift Challenge')
        : this.mode === 'championship'
          ? tr('Start Championship')
          : tr('Shift into gear');
    const trackSelector = this.isChampionship
      ? `<div class="cs-track-select cs-champ-banner" aria-label="${tr('Championship')}">
          <span class="cs-track-label">${tr('CHAMPIONSHIP')}</span>
          <span class="cs-champ-round">${tr('Round {n} of {total}', { n: 1, total: CHAMPIONSHIP_ROUNDS.length })} · ${tr(getTrackMeta(CHAMPIONSHIP_ROUNDS[0].trackId).name)}</span>
        </div>`
      : `<div class="cs-track-select" role="radiogroup" aria-label="${tr('Race track')}">
          <span class="cs-track-label">${tr('TRACK')}</span>
          <div class="cs-track-chips">
            ${TRACKS.map((track) => `
              <button class="cs-track-chip" type="button" role="radio" aria-checked="false" data-track="${track.id}" aria-label="${tr(track.name)} — ${tr(track.tagline)}" style="--track-accent:${track.accent}">
                <span class="cs-track-dot" aria-hidden="true"></span>
                <span class="cs-track-name">${tr(track.name)}</span>
              </button>
            `).join('')}
          </div>
          ${touch ? '' : `<span class="cs-track-key">${tr('T cycles')}</span>`}
        </div>`;
    root.innerHTML = `
      <header class="cs-header">
        <div class="cs-brand">
          <span class="cs-brand-mark"></span>
          <span class="cs-brand-name">CARDSHIFT <em>RACING</em></span>
        </div>
        <div class="cs-header-actions">
          <button class="cs-icon-btn" data-action="settings" aria-label="Open settings">
            <span class="cs-btn-icon" data-icon="settings"></span>
          </button>
          <button class="cs-icon-btn" data-action="garage" aria-label="Open garage">
            <span class="cs-btn-icon" data-icon="car"></span>
          </button>
          <button class="cs-icon-btn" data-action="collection" aria-label="Open collection">
            <span class="cs-btn-icon" data-icon="layout-grid"></span>
          </button>
          <button class="cs-icon-btn" data-action="mute" aria-label="Toggle sound"></button>
        </div>
      </header>
      <div class="cs-heading">
        <div class="cs-eyebrow">${modeEyebrow}</div>
        <h1>${tr('Choose your card')}</h1>
        <p>${headingText}</p>
      </div>
      ${trackSelector}
      <div class="cs-card-row"></div>
      <div class="cs-pick-footer">
        <button class="cs-primary-btn" data-action="race">
          <span class="cs-btn-icon" data-icon="zap"></span>
          <span>${primaryLabel}</span>
        </button>
      </div>
    `;
    document.getElementById('hud').appendChild(root);
    this.dom.push(root);
    this.rootEl = root;

    const row = root.querySelector('.cs-card-row');
    CARDS.forEach((card, i) => {
      const slot = document.createElement('button');
      slot.className = 'cs-card-slot';
      slot.type = 'button';
      slot.style.setProperty('--card-primary', card.colors.primary);
      slot.style.setProperty('--card-glow', card.colors.glow);
      slot.style.setProperty('--card-accent', card.colors.accent);
      slot.style.setProperty('--card-dark', card.colors.dark);

      const canvas = document.createElement('img');
      canvas.className = 'cs-card-canvas';
      canvas.alt = '';
      canvas.draggable = false;
      canvas.src = cardFrontDataURL(card, 360, 504);
      this.cardCanvases.push(canvas);

      const label = document.createElement('div');
      label.className = 'cs-card-caption';
      label.innerHTML = `
        <span class="cs-card-series">${card.series}</span>
        <strong>${card.name}</strong>
        <span class="cs-card-tag">${card.tagline}</span>
      `;

      const bars = document.createElement('div');
      bars.className = 'cs-stat-bars';
      const statRows = [
        ['Speed', card.displayStats.speed],
        ['Accel', card.displayStats.acceleration],
        ['Handling', card.displayStats.handling],
        ['Boost', card.displayStats.boost]
      ];
      for (const [name, value] of statRows) {
        const r = document.createElement('div');
        r.className = 'cs-stat-row';
        r.innerHTML = `<span>${name}</span><i><b style="width:${value * 10}%"></b></i>`;
        bars.appendChild(r);
      }

      slot.append(canvas, label, bars);
      slot.addEventListener('click', () => this.select(i, true));
      row.appendChild(slot);
      this.cardEls.push(slot);
    });

    this.rootEl.querySelector('[data-action="race"]').addEventListener('click', () => {
      this.beginTransform();
    });
    this.trackBtns = [];
    for (const btn of root.querySelectorAll('.cs-track-chip')) {
      this.trackBtns.push(btn);
      btn.addEventListener('click', () => {
        this.selectTrack(btn.dataset.track, true);
        btn.blur();
      });
    }
    this.muteBtn = this.rootEl.querySelector('[data-action="mute"]');
    this.muteBtn.innerHTML = `<span class="cs-btn-icon" data-icon="${isMuted() ? 'volume-x' : 'volume-2'}"></span>`;
    this.muteBtn.addEventListener('click', () => {
      setMuted(!isMuted());
      sfxClick();
      this.muteBtn.innerHTML = `<span class="cs-btn-icon" data-icon="${isMuted() ? 'volume-x' : 'volume-2'}"></span>`;
      this.applyIcons();
    });
    this.garageBtn = this.rootEl.querySelector('[data-action="garage"]');
    this.garageBtn.addEventListener('click', () => this.openGarage());
    this.collectionBtn = this.rootEl.querySelector('[data-action="collection"]');
    this.collectionBtn.addEventListener('click', () => this.openCollection());
    this.settingsBtn = this.rootEl.querySelector('[data-action="settings"]');
    this.settingsBtn.addEventListener('click', () => this.openSettings());
    this.applyIcons();

    // Also make the 3D slabs tappable on the canvas.
    this.onCanvasPointer = (event) => {
      if (this.phase === 'transform') {
        this.skipTransform();
        return;
      }
      if (this.phase !== 'pick') return;
      const rect = this.game.renderer.domElement.getBoundingClientRect();
      const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      this.pointer.set(nx, ny);
      this.raycaster.setFromCamera(this.pointer, this.game.camera);
      const hits = this.raycaster.intersectObjects(this.cardMeshes, false);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.cardIndex;
        if (idx === this.selectedIndex) this.beginTransform();
        else this.select(idx, true);
      }
    };
    this.pointer = new THREE.Vector2();
    this.raycaster = new THREE.Raycaster();
    this.game.renderer.domElement.addEventListener('pointerdown', this.onCanvasPointer);
  }

  applyIcons() {
    const nodes = this.rootEl.querySelectorAll('[data-icon]');
    for (const node of nodes) {
      const onPrimary = !!node.closest('.cs-primary-btn');
      const uri = iconDataURI(node.dataset.icon, onPrimary ? '#14051f' : '#ffffff');
      if (uri) node.style.backgroundImage = `url("${uri}")`;
    }
  }

  openCollection() {
    if (this.phase !== 'pick') return;
    sfxClick();
    haptic('tick');
    this.game.start(CollectionScene, { from: 'select', mode: this.mode });
  }

  openGarage() {
    if (this.phase !== 'pick') return;
    sfxClick();
    haptic('tick');
    this.game.start(GarageScene, { from: 'select', mode: this.mode });
  }

  openSettings() {
    if (this.phase !== 'pick') return;
    sfxClick();
    haptic('tick');
    this.game.start(SettingsScene, { from: 'select', mode: this.mode });
  }

  padBack() {
    if (this.phase !== 'pick') return;
    sfxClick();
    if (this.afterTransform && this.afterTransform.scene) {
      this.game.start(this.afterTransform.scene, this.afterTransform.params ?? {});
      return;
    }
    if (this.mode === 'race') this.game.start(TitleScene);
    else this.game.start(ModeRulesScene, { mode: this.mode });
  }

  bindKeys() {
    this.onKeyDown = (event) => {
      if (this.phase === 'pick') {
        if (event.code === 'ArrowRight' || event.code === 'KeyD') {
          event.preventDefault();
          this.select((this.selectedIndex + 1) % CARDS.length, true);
        } else if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
          event.preventDefault();
          this.select((this.selectedIndex + CARDS.length - 1) % CARDS.length, true);
        } else if (event.code === 'Enter' || event.code === 'Space') {
          const target = event.target;
          if (target && target.closest && target.closest('.cs-track-chip')) return;
          event.preventDefault();
          if (!event.repeat) this.beginTransform();
        } else if (event.code === 'KeyT') {
          event.preventDefault();
          if (!event.repeat && !this.isChampionship) this.cycleTrack();
        } else if (event.code === 'Digit1' || event.code === 'Digit2' || event.code === 'Digit3' ||
          event.code === 'Digit4' || event.code === 'Digit5') {
          event.preventDefault();
          if (!event.repeat) {
            const track = TRACKS[Number(event.code.slice(-1)) - 1];
            if (track) this.selectTrack(track.id, true);
          }
        } else if (event.code === 'KeyC') {
          event.preventDefault();
          if (!event.repeat) this.openCollection();
        } else if (event.code === 'KeyG') {
          event.preventDefault();
          if (!event.repeat) this.openGarage();
        } else if (event.code === 'KeyS') {
          event.preventDefault();
          if (!event.repeat) this.openSettings();
        }
      } else if (this.phase === 'transform') {
        if (event.code === 'Enter' || event.code === 'Space' || event.code === 'Escape') {
          event.preventDefault();
          if (!event.repeat) this.skipTransform();
        }
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  // --------------------------------------------------------------- picking

  select(index, byUser) {
    // A queued click from a focused card must not change the chosen card once
    // the transformation has already started.
    if (this.phase !== 'pick') return;
    this.selectedIndex = index;
    this.cardEls.forEach((el, i) => {
      el.classList.toggle('is-selected', i === index);
      el.setAttribute('aria-pressed', i === index ? 'true' : 'false');
    });
    const card = CARDS[index];
    this.glow.material.color.set(card.colors.primary);
    this.ringMat.color.set(card.colors.primary);
    this.pedestalMat.emissive.set(card.colors.dark);
    this.cardMeshes.forEach((mesh, i) => {
      mesh.material.opacity = i === index ? 1 : 0.72;
    });
    if (byUser) {
      haptic('tick');
      sfxSelect();
      this.cardEls[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  selectTrack(trackId, byUser) {
    if (!TRACKS.some((track) => track.id === trackId)) return;
    this.trackId = trackId;
    if (!this.isChampionship) setSelectedTrackId(trackId);
    for (const btn of this.trackBtns) {
      const on = btn.dataset.track === trackId;
      btn.classList.toggle('is-selected', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    if (byUser) {
      haptic('tick');
      sfxSelect();
    }
  }

  cycleTrack() {
    if (this.phase !== 'pick' || this.isChampionship) return;
    const idx = TRACKS.findIndex((track) => track.id === this.trackId);
    const next = TRACKS[(idx + 1) % TRACKS.length];
    this.selectTrack(next.id, true);
  }

  // ---------------------------------------------------------- transformation

  beginTransform() {
    if (this.phase !== 'pick') return;
    const card = CARDS[this.selectedIndex];
    this.phase = 'transform';
    this.elapsed = 0;
    this.skipRequested = false;
    this.duration = card.transform.duration;
    resetPadMenuFocus();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();

    sfxTransform();
    haptic('transform');

    // Hide the selection UI and bring up the transform overlay.
    this.rootEl.classList.add('is-hidden');

    this.buildTransformStage(card);
    this.buildTransformDom(card);
  }

  buildTransformStage(card) {
    const stage = new THREE.Group();
    this.root.add(stage);
    this.transformStage = stage;
    this.tfChoreo = card.transform.choreography ?? 'cloud-swirl';
    this.burstAccum = 0;

    // Focus the camera on the pedestal.
    this.stageCenter = new THREE.Vector3(0, 1.1, 0);

    // The 3D card that transforms into the car.
    const cardCanvas = createCardCanvas(card, 512, 716);
    this.tfCardTexture = new THREE.CanvasTexture(cardCanvas);
    this.tfCardTexture.colorSpace = THREE.SRGBColorSpace;
    this.tfCardMat = new THREE.MeshBasicMaterial({
      map: this.tfCardTexture, transparent: true, toneMapped: false, side: THREE.DoubleSide
    });
    this.tfCard = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 4.2), this.tfCardMat);
    this.tfCard.position.set(0, 1.2, 0);
    stage.add(this.tfCard);

    // Card-material rim: an additive backing tinted by the card's own finish.
    this.tfRim = new THREE.Mesh(
      new THREE.PlaneGeometry(3.36, 4.58),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(card.material?.sheen ?? card.colors.glow),
        transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
      })
    );
    this.tfRim.position.set(0, 1.2, -0.06);
    stage.add(this.tfRim);

    // The car, starting collapsed inside the card.
    this.carFactory = createCarFactory();
    this.tfCar = this.carFactory.build(card.id);
    this.tfCar.position.set(0, 0, 0);
    this.tfCar.scale.setScalar(0.001);
    this.tfCar.visible = false;
    stage.add(this.tfCar);

    // Expanding rings + particle burst.
    const ringTex = makeRingTexture(0.78);
    this.tfRings = [];
    const ringCount = this.tfChoreo === 'tide-rise' ? 4 : 3;
    for (let i = 0; i < ringCount; i++) {
      const ring = new THREE.Mesh(
        new THREE.PlaneGeometry(6, 6),
        new THREE.MeshBasicMaterial({
          map: ringTex, color: card.colors.glow, transparent: true,
          opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.08;
      stage.add(ring);
      this.tfRings.push(ring);
    }

    this.tfFlash = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.MeshBasicMaterial({
        color: card.transform.flash, transparent: true, opacity: 0,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
      })
    );
    this.tfFlash.position.copy(this.stageCenter);
    stage.add(this.tfFlash);

    this.tfParticles = new ParticlePool(240, { size: 0.42 });
    stage.add(this.tfParticles.points);

    // A low platform under the transformation.
    this.tfPlatform = new THREE.Mesh(
      new THREE.CylinderGeometry(5.0, 5.4, 0.4, 36),
      new THREE.MeshStandardMaterial({
        color: 0x1a1030, roughness: 0.35, metalness: 0.55,
        emissive: new THREE.Color(card.colors.dark), emissiveIntensity: 1.2
      })
    );
    this.tfPlatform.position.y = -0.22;
    stage.add(this.tfPlatform);

    // Boost the stage lighting in the card's colour.
    this.tfLight = new THREE.PointLight(new THREE.Color(card.colors.primary), 0, 26, 2);
    this.tfLight.position.set(0, 3.4, 2.4);
    stage.add(this.tfLight);

    // Choreography props: interlocking gears, unfolding paper sheets or cloud
    // puffs, depending on the chosen card.
    this.tfGears = [];
    this.tfSheets = [];
    this.tfClouds = [];
    if (this.tfChoreo === 'gear-assemble') this.buildGearProps(stage);
    else if (this.tfChoreo === 'paper-unfold') this.buildPaperProps(stage, card);
    else if (this.tfChoreo === 'cloud-swirl') this.buildCloudProps(stage);

    // Move the other 3D slabs away for the show.
    this.cardMeshes.forEach((mesh) => { mesh.visible = false; });
    this.pedestal.visible = false;
    this.ring.visible = false;
    this.glow.visible = false;
  }

  buildGearProps(stage) {
    const brass = new THREE.MeshStandardMaterial({ color: 0xd9a04c, metalness: 0.82, roughness: 0.3, emissive: 0x5b3412, emissiveIntensity: 0.6 });
    const copper = new THREE.MeshStandardMaterial({ color: 0xc9773a, metalness: 0.8, roughness: 0.34, emissive: 0x4a220c, emissiveIntensity: 0.5 });
    const patina = new THREE.MeshStandardMaterial({ color: 0x4fb3a6, metalness: 0.6, roughness: 0.35, emissive: 0x123c38, emissiveIntensity: 0.6 });
    const mats = [brass, copper, patina];
    const specs = [[1.0, 10, 0], [0.72, 8, 1], [0.56, 8, 2]];
    specs.forEach(([radius, teeth, mi], i) => {
      const gearGroup = new THREE.Group();
      const mat = mats[mi];
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.16, 8, 24), mat);
      gearGroup.add(ring);
      for (let t = 0; t < teeth; t++) {
        const tooth = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.26, radius * 0.34, radius * 0.22), mat);
        const a = (t / teeth) * Math.PI * 2;
        tooth.position.set(Math.cos(a) * radius * 1.08, Math.sin(a) * radius * 1.08, 0);
        tooth.rotation.z = a + Math.PI / 2;
        gearGroup.add(tooth);
      }
      for (let s = 0; s < 3; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.72, radius * 0.14, radius * 0.16), mat);
        spoke.rotation.z = (s / 3) * Math.PI;
        gearGroup.add(spoke);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.26, radius * 0.26, radius * 0.36, 12), mat);
      hub.rotation.x = Math.PI / 2;
      gearGroup.add(hub);
      gearGroup.visible = false;
      stage.add(gearGroup);
      this.tfGears.push({ group: gearGroup, radius, index: i });
    });
  }

  buildPaperProps(stage, card) {
    const colors = [card.colors.secondary, '#ffffff', card.colors.glow, card.colors.accent, card.colors.secondary];
    const homes = [
      { x: -1.95, y: 2.35, z: -0.5, rz: 0.48, ry: 0.42 },
      { x: 1.95, y: 2.25, z: -0.45, rz: -0.55, ry: -0.42 },
      { x: -2.2, y: 0.85, z: 0.15, rz: -0.3, ry: 0.55 },
      { x: 2.2, y: 0.8, z: 0.15, rz: 0.34, ry: -0.55 },
      { x: 0, y: 3.05, z: -0.85, rz: 0.06, ry: 0.15 }
    ];
    homes.forEach((home, i) => {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colors[i % colors.length]), side: THREE.DoubleSide,
        transparent: true, opacity: 0, depthWrite: false, toneMapped: false
      });
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35), mat);
      sheet.visible = false;
      stage.add(sheet);
      this.tfSheets.push({ mesh: sheet, mat, home, index: i });
    });
  }

  buildCloudProps(stage) {
    const colors = [0xffffff, 0xffe3f0, 0xffc4df, 0xffffff, 0xffd7e8, 0xffffff];
    const spots = [[-1.7, 0.25, 0.5, 0.62], [1.7, 0.28, 0.4, 0.66], [-0.9, 0.18, 1.0, 0.52], [1.0, 0.2, -0.7, 0.58], [0, 0.34, -1.1, 0.64], [0.2, 0.16, 1.2, 0.48]];
    spots.forEach(([x, y, z, s], i) => {
      const mat = new THREE.MeshBasicMaterial({ color: colors[i % colors.length], transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
      const puff = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), mat);
      puff.position.set(x, y, z);
      puff.visible = false;
      stage.add(puff);
      this.tfClouds.push({ mesh: puff, mat, spot: { x, y, z, s }, index: i });
    });
  }

  buildTransformDom(card) {
    const overlay = document.createElement('div');
    overlay.className = 'cs-screen cs-transform';
    overlay.style.setProperty('--card-primary', card.colors.primary);
    overlay.style.setProperty('--card-glow', card.colors.glow);
    overlay.style.setProperty('--card-accent', card.colors.accent);
    overlay.style.setProperty('--card-dark', card.colors.dark);
    overlay.innerHTML = `
      <div class="cs-transform-top">
        <span class="cs-eyebrow">CARD SHIFT IN PROGRESS</span>
        <h2>${card.name}</h2>
        <p class="cs-transform-status">Unfolding card geometry&hellip;</p>
      </div>
      <div class="cs-transform-progress"><i></i></div>
      <button class="cs-skip-btn" data-action="skip">
        <span class="cs-btn-icon" data-icon="skip-forward"></span>
        <span>Skip</span>
      </button>
    `;
    document.getElementById('hud').appendChild(overlay);
    this.dom.push(overlay);
    this.transformEl = overlay;
    this.transformStatus = overlay.querySelector('.cs-transform-status');
    this.transformBar = overlay.querySelector('.cs-transform-progress i');
    this.lastTransformStatus = null;

    overlay.querySelector('[data-action="skip"]').addEventListener('click', () => this.skipTransform());

    const uri = iconDataURI('skip-forward', '#ffffff');
    const iconNode = overlay.querySelector('[data-icon]');
    if (uri && iconNode) iconNode.style.backgroundImage = `url("${uri}")`;
  }

  skipTransform() {
    if (this.phase !== 'transform') return;
    this.skipRequested = true;
    this.elapsed = Math.max(this.elapsed, this.duration * 0.72);
  }

  updateTransform(dt) {
    const card = CARDS[this.selectedIndex];
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const elapsed = this.elapsed;
    const dir = card.transform.revealDirection ?? 1;
    const choreo = this.tfChoreo;

    // Push the camera in for the transformation show, then let it settle.
    // A tall phone gets a slightly further camera so the whole car fits.
    const camera = this.game.camera;
    const narrow = camera.aspect < 0.9;
    const reduced = this.prefs.reduceMotion;
    const fxOn = this.prefs.particles;
    const camZ = (narrow ? 12.4 : 8.6) + (reduced ? 0 : (1 - t) * 1.4);
    const camY = (narrow ? 3.6 : 2.7) + (reduced ? 0 : (1 - t) * 0.4);
    if (reduced) {
      camera.position.set(0, camY, camZ);
    } else {
      const follow = Math.min(1, dt * 3.2);
      camera.position.x += (0 - camera.position.x) * follow;
      camera.position.y += (camY - camera.position.y) * follow;
      camera.position.z += (camZ - camera.position.z) * follow;
    }
    camera.lookAt(0, 1.15, 0);

    const clamp01 = (x) => Math.max(0, Math.min(1, x));
    const ease = (x) => 1 - Math.pow(1 - x, 3);
    const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    const phaseA = clamp01(t / 0.22);
    const phaseB = clamp01((t - 0.22) / 0.28);
    const phaseC = clamp01((t - 0.50) / 0.32);

    const glowRgb = hexToRgb(card.colors.glow);
    const accentRgb = hexToRgb(card.colors.accent);
    const secondaryRgb = hexToRgb(card.colors.secondary);

    // Shared stage values; each choreography overrides what it needs.
    let cardX = 0, cardY = 1.2, cardZ = 0;
    let cardRX = 0, cardRY = 0, cardRZ = 0;
    let cardSX = 1, cardSY = 1, cardSZ = 1, cardOpacity = 1;
    let carVisible = false, carScale = 1, carX = 0, carY = 0.12, carZ = 0;
    let carRX = 0, carRY = 0, carRZ = 0;
    let ringStart = 0.24, ringStep = 0.12, ringSpan = 0.5, ringMax = 2.3, ringAlpha = 0.85;
    let flashStart = 0.46, flashSpan = 0.16, flashPeak = 0.55;
    let lightPeak = 95;
    let emitRate = 0;
    let emitParticle = null;

    if (choreo === 'cloud-swirl') {
      // Cloud puffs billow out while the card spins into mist and the car
      // drops softly onto a cloud cushion.
      cardY = 1.2 + Math.sin(phaseA * Math.PI) * 0.35 + phaseB * 0.7;
      cardRY = easeInOut(phaseB) * Math.PI * 2.0 * dir + Math.sin(elapsed * 2.1) * 0.08 * (1 - phaseC);
      cardRZ = Math.sin(phaseA * Math.PI) * 0.06 * (1 - phaseB);
      const cs = (1 - ease(phaseB)) * (1 + phaseA * 0.12);
      cardSX = Math.max(0.001, cs); cardSY = Math.max(0.001, cs);
      cardOpacity = Math.max(0, 1 - Math.pow(phaseB, 2.2));

      const cp = clamp01((t - 0.44) / 0.36);
      const grow = ease(cp);
      carVisible = cp > 0.02;
      carScale = 0.06 + grow * 1.01;
      const drop = (1 - grow) * 2.2;
      const bounce = cp > 0.68 ? Math.abs(Math.sin((cp - 0.68) * Math.PI * 3.4)) * 0.16 * (1 - (cp - 0.68) / 0.32) : 0;
      carY = 0.12 + drop + bounce;
      carRY = (1 - grow) * (card.transform.revealSpin * 2.4) + Math.sin(elapsed * 0.9) * 0.05 * grow;
      carRZ = (1 - grow) * 0.14 * Math.sin(cp * Math.PI);
      ringStart = 0.26; ringStep = 0.12; ringSpan = 0.5; ringMax = 2.3;
      flashStart = 0.44; flashSpan = 0.16; flashPeak = 0.55;

      if (fxOn) this.tfClouds.forEach((c, i) => {
        const appear = clamp01((cp - 0.02 - i * 0.015) / 0.2);
        const fade = 1 - clamp01((t - 0.86) / 0.12);
        const a = appear * fade;
        c.mesh.visible = a > 0.02;
        if (a > 0.02) {
          const s = c.spot.s * a * (0.9 + 0.12 * Math.sin(elapsed * 4 + i));
          c.mesh.scale.set(s, s * 0.72, s);
          c.mesh.position.set(c.spot.x * (0.7 + 0.3 * appear), c.spot.y + appear * 0.15, c.spot.z);
          c.mat.opacity = a * 0.86;
        }
      });

      emitRate = 150;
      emitParticle = () => {
        const a = Math.random() * Math.PI * 2;
        const r = 1.5 + Math.random() * 1.6;
        const sp = 2.4 + Math.random() * 2.2;
        const white = Math.random() < 0.4;
        const col = white ? [1, 1, 1] : glowRgb;
        const tx = -Math.sin(a) * sp * dir;
        const tz = Math.cos(a) * sp * dir;
        this.tfParticles.spawn(
          Math.cos(a) * r, 0.35 + Math.random() * 2.1, Math.sin(a) * r,
          Math.cos(a) * 1.6 + tx, 0.8 + Math.random() * 2.2, Math.sin(a) * 1.6 + tz,
          col[0], col[1], col[2], 0.45 + Math.random() * 0.4, 0.8
        );
      };
    } else if (choreo === 'shadow-dash') {
      // The card slices apart in a blur while the car slides in from the side.
      cardY = 1.2 + Math.sin(phaseA * Math.PI) * 0.3 + phaseB * 0.3;
      cardRY = easeInOut(phaseB) * Math.PI * 2.0 * 1.5 * dir;
      cardRZ = Math.sin(phaseA * Math.PI) * 0.08;
      const cs = (1 - ease(phaseB)) * (1 + phaseA * 0.1);
      cardSX = Math.max(0.001, cs * (1 + Math.abs(Math.sin(phaseB * Math.PI * 2)) * 0.35));
      cardSY = Math.max(0.001, cs);
      cardOpacity = Math.max(0, 1 - Math.pow(phaseB, 1.8));

      const cp = clamp01((t - 0.42) / 0.34);
      const grow = ease(cp);
      carVisible = cp > 0.02;
      carScale = 0.08 + grow * 0.99;
      carX = (1 - grow) * (dir > 0 ? -3.4 : 3.4);
      carY = 0.12 + Math.sin(elapsed * 9) * 0.02 * (1 - grow);
      carRY = (1 - grow) * (card.transform.revealSpin * 3.2);
      carRZ = (1 - grow) * 0.18 * dir * Math.sin(cp * Math.PI);
      ringStart = 0.22; ringStep = 0.08; ringSpan = 0.34; ringMax = 2.8; ringAlpha = 0.75;
      flashStart = 0.4; flashSpan = 0.14; flashPeak = 0.6;

      emitRate = 180;
      emitParticle = () => {
        const z = (Math.random() - 0.5) * 2.4;
        const y = 0.35 + Math.random() * 2.4;
        const speed = (4.5 + Math.random() * 6.5) * (dir > 0 ? 1 : -1);
        const white = Math.random() < 0.22;
        const col = white ? [1, 1, 1] : (Math.random() < 0.6 ? accentRgb : glowRgb);
        this.tfParticles.spawn(
          -dir * 0.6, y, z, speed, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.6,
          col[0], col[1], col[2], 0.28 + Math.random() * 0.3, 0
        );
      };
    } else if (choreo === 'tide-rise') {
      // The card melts into ripples and the car rises from the water below.
      cardX = Math.sin(elapsed * 2.6) * 0.2 * (1 - phaseB);
      cardY = 1.2 + Math.sin(elapsed * 3.1) * 0.14 * (1 - phaseB * 0.5);
      cardRY = easeInOut(phaseB) * Math.PI * 2.0 * 0.8 * dir + Math.sin(elapsed * 1.9) * 0.07 * (1 - phaseC);
      cardRZ = Math.sin(elapsed * 2.7) * 0.07 * (1 - phaseB);
      const cs = (1 - ease(phaseB) * 0.94) * (1 + phaseA * 0.08);
      cardSX = Math.max(0.001, cs); cardSY = Math.max(0.001, cs);
      cardOpacity = Math.max(0, 1 - Math.pow(phaseB, 1.9));

      const cp = clamp01((t - 0.42) / 0.4);
      const grow = ease(cp);
      carVisible = cp > 0.02;
      carScale = 0.08 + grow * 0.99;
      carY = 0.12 - (1 - grow) * 0.62 + Math.sin(elapsed * 2.2) * 0.03 * grow;
      carRY = (1 - grow) * (card.transform.revealSpin * 2.2) + Math.sin(elapsed * 0.9) * 0.05 * grow;
      carRZ = Math.sin(elapsed * 2.0) * 0.05 * grow;
      ringStart = 0.2; ringStep = 0.11; ringSpan = 0.62; ringMax = 2.9; ringAlpha = 0.8;
      flashStart = 0.44; flashSpan = 0.2; flashPeak = 0.45;

      emitRate = 110;
      emitParticle = () => {
        const a = Math.random() * Math.PI * 2;
        const r = 0.4 + Math.random() * 2.2;
        const col = Math.random() < 0.3 ? [1, 1, 1] : glowRgb;
        this.tfParticles.spawn(
          Math.cos(a) * r, 0.1 + Math.random() * 0.6, Math.sin(a) * r,
          Math.cos(a) * (0.8 + Math.random() * 1.6), 1.2 + Math.random() * 2.4, Math.sin(a) * (0.8 + Math.random() * 1.6),
          col[0], col[1], col[2], 0.6 + Math.random() * 0.5, 2.6
        );
      };
    } else if (choreo === 'petal-storm') {
      // A vortex of blossom petals spins the card into its race car.
      cardY = 1.2 + Math.sin(phaseA * Math.PI) * 0.4 + phaseB * 0.6;
      cardRY = easeInOut(phaseB) * Math.PI * 2.0 * 2.0 * dir + Math.sin(elapsed * 2.3) * 0.09 * (1 - phaseC);
      cardRZ = Math.sin(elapsed * 3.1) * 0.08 * (1 - phaseB);
      const cs = (1 - ease(phaseB)) * (1 + phaseA * 0.12);
      cardSX = Math.max(0.001, cs); cardSY = Math.max(0.001, cs);
      cardOpacity = Math.max(0, 1 - Math.pow(phaseB, 2.0));

      const cp = clamp01((t - 0.44) / 0.36);
      const grow = ease(cp);
      carVisible = cp > 0.02;
      carScale = 0.05 + grow * 1.02;
      carY = 0.12 + (1 - grow) * 1.25 + Math.sin(elapsed * 3.2) * 0.02 * (1 - clamp01((t - 0.82) / 0.18));
      carRY = (1 - grow) * (card.transform.revealSpin * 2.6) + Math.sin(elapsed * 0.9) * 0.05 * grow;
      carRZ = (1 - grow) * 0.2 * Math.sin(cp * Math.PI);
      ringStart = 0.24; ringStep = 0.12; ringSpan = 0.5; ringMax = 2.5;
      flashStart = 0.46; flashSpan = 0.16; flashPeak = 0.55;

      emitRate = 200;
      emitParticle = () => {
        const a = Math.random() * Math.PI * 2;
        const r = 1.2 + Math.random() * 1.6;
        const tang = (3.8 + Math.random() * 2.8) * dir;
        const col = Math.random() < 0.3 ? [1, 1, 1] : (Math.random() < 0.5 ? accentRgb : glowRgb);
        this.tfParticles.spawn(
          Math.cos(a) * r, 0.35 + Math.random() * 2.5, Math.sin(a) * r,
          -Math.sin(a) * tang - Math.cos(a) * 1.3, 0.6 + Math.random() * 1.4, Math.cos(a) * tang - Math.sin(a) * 1.3,
          col[0], col[1], col[2], 0.45 + Math.random() * 0.4, 0.4
        );
      };
    } else if (choreo === 'gear-assemble') {
      // Brass and copper gears wheel around the card while the car clicks
      // together one mainspring notch at a time.
      cardY = 1.2 + Math.sin(elapsed * 6) * 0.025 * (1 - phaseB) + Math.sin(phaseA * Math.PI) * 0.18;
      cardRY = easeInOut(phaseB) * Math.PI * 2.0 * 0.5 * dir;
      cardRZ = Math.sin(phaseA * Math.PI) * 0.04 * (1 - phaseB);
      const cs = (1 - ease(phaseB) * 0.94) * (1 + phaseA * 0.06);
      cardSX = Math.max(0.001, cs * (1 + Math.abs(Math.sin(elapsed * 12)) * 0.02 * (1 - phaseB)));
      cardSY = Math.max(0.001, cs);
      cardOpacity = Math.max(0, 1 - Math.pow(phaseB, 2.2));

      const cp = clamp01((t - 0.52) / 0.3);
      const grow = ease(cp);
      const stepped = Math.min(1, Math.floor(grow * 3.2) / 3);
      carVisible = cp > 0.02;
      carScale = 0.08 + stepped * 1.0;
      carY = 0.12 + (1 - stepped) * 0.38;
      carRY = (1 - stepped) * (card.transform.revealSpin * 1.5) + Math.sin(stepped * Math.PI * 3) * 0.025;
      carRZ = (1 - stepped) * 0.1 * Math.sin(cp * Math.PI);
      ringStart = 0.3; ringStep = 0.1; ringSpan = 0.42; ringMax = 2.1; ringAlpha = 0.7;
      flashStart = 0.5; flashSpan = 0.16; flashPeak = 0.6;
      lightPeak = 105;

      const appear = clamp01(t / 0.1);
      const fade = 1 - clamp01((t - 0.9) / 0.1);
      const orbitR = 3.1 - easeInOut(clamp01(t * 1.7)) * 1.0;
      if (fxOn) this.tfGears.forEach((g, i) => {
        const angle = elapsed * (0.7 + 0.22 * i) * (i % 2 === 0 ? 1 : -1) + i * 2.1;
        const s = appear * fade * (0.86 + 0.08 * Math.sin(elapsed * 3 + i));
        g.group.visible = s > 0.02 && t > 0.015;
        if (g.group.visible) {
          g.group.position.set(Math.cos(angle) * orbitR, 1.15 + Math.sin(angle * 1.4 + i) * 1.15, Math.sin(angle) * orbitR * 0.55 - 0.3);
          g.group.rotation.z = elapsed * (i % 2 === 0 ? 2.8 : -3.4) + i;
          g.group.scale.setScalar(Math.max(0.001, s));
        }
      });

      emitRate = 80;
      emitParticle = () => {
        const a = Math.random() * Math.PI * 2;
        const r = 1.4 + Math.random() * 1.3;
        const col = Math.random() < 0.22 ? [1, 0.95, 0.8] : (Math.random() < 0.5 ? glowRgb : accentRgb);
        this.tfParticles.spawn(
          Math.cos(a) * r, 0.3 + Math.random() * 2.3, Math.sin(a) * r,
          Math.cos(a) * (1.6 + Math.random() * 2.2), 0.4 + Math.random() * 1.4, Math.sin(a) * (1.6 + Math.random() *2.2),
          col[0], col[1], col[2], 0.3 + Math.random() * 0.35, 0.2
        );
      };
    } else {
      // paper-unfold: the card folds shut like a paper sheet, loose sheets
      // blossom outward and the car unfolds into shape.
      cardY = 1.2 + Math.sin(phaseA * Math.PI) * 0.25 + 0.05;
      cardRY = Math.sin(elapsed * 1.4) * 0.04 * (1 - phaseB);
      cardRZ = Math.sin(phaseA * Math.PI) * 0.05 * (1 - phaseB);
      const fold = clamp01((t - 0.2) / 0.24);
      const foldEase = easeInOut(fold);
      cardSX = Math.max(0.001, 1 - foldEase * 0.985 + phaseA * 0.04);
      cardSY = Math.max(0.001, 1 + phaseA * 0.05);
      cardOpacity = Math.max(0, 1 - Math.pow(fold, 2.0));

      const cp = clamp01((t - 0.42) / 0.38);
      const grow = ease(cp);
      carVisible = cp > 0.02;
      carScale = 0.06 + grow * 1.01;
      carY = 0.12 + (1 - grow) * 0.8 + Math.sin(elapsed * 3) * 0.02 * grow;
      carRY = (1 - grow) * (card.transform.revealSpin * 2.2) + Math.sin(elapsed * 0.9) * 0.05 * grow;
      carRZ = (1 - grow) * 0.12 * Math.sin(cp * Math.PI);
      ringStart = 0.26; ringStep = 0.1; ringSpan = 0.48; ringMax = 2.2; ringAlpha = 0.75;
      flashStart = 0.42; flashSpan = 0.15; flashPeak = 0.58;

      if (fxOn) this.tfSheets.forEach((sh, i) => {
        const local = clamp01((t - 0.24 - i * 0.035) / 0.42);
        const fade = 1 - clamp01((t - 0.86) / 0.14);
        const vis = local > 0.001 && fade > 0.01;
        sh.mesh.visible = vis;
        if (!vis) return;
        const e = easeInOut(local);
        sh.mesh.position.set(sh.home.x * e, 1.2 + (sh.home.y - 1.2) * e + Math.sin(elapsed * 1.6 + i) * 0.06 * e, sh.home.z * e);
        sh.mesh.rotation.z = sh.home.rz * e + (1 - e) * (i % 2 === 0 ? 0.95 : -0.95);
        sh.mesh.rotation.y = sh.home.ry * e + Math.sin(elapsed * 1.4 + i) * 0.08 * e;
        const sc = 0.05 + e * 0.95;
        sh.mesh.scale.set(sc, sc, 1);
        sh.mat.opacity = Math.min(1, local * 3) * fade * 0.62;
      });

      emitRate = 95;
      emitParticle = () => {
        const col = Math.random() < 0.35 ? secondaryRgb : (Math.random() < 0.5 ? accentRgb : [1, 1, 1]);
        this.tfParticles.spawn(
          -dir * (0.8 + Math.random() * 1.0), 0.5 + Math.random() * 2.2, (Math.random() - 0.5) * 1.6,
          dir * (2.4 + Math.random() * 3.4), 0.4 + Math.random() * 1.4, (Math.random() - 0.5) * 2.0,
          col[0], col[1], col[2], 0.45 + Math.random() * 0.3, 0.3
        );
      };
    }

    if (this.prefs.reduceMotion) {
      cardRY *= 0.3;
      cardRZ *= 0.5;
      carRY *= 0.3;
      carRZ *= 0.5;
    }

    // --- Apply card transform
    this.tfCard.position.set(cardX, cardY, cardZ);
    this.tfCard.rotation.set(cardRX, cardRY, cardRZ);
    this.tfCard.scale.set(cardSX, cardSY, cardSZ);
    this.tfCardMat.opacity = cardOpacity;
    this.tfCard.visible = cardOpacity > 0.01;
    this.tfRim.position.set(cardX, cardY, cardZ - 0.06);
    this.tfRim.rotation.set(cardRX, cardRY, cardRZ);
    this.tfRim.scale.set(Math.max(0.001, cardSX * 1.12), Math.max(0.001, cardSY * 1.09), 1);
    this.tfRim.visible = this.tfCard.visible;
    this.tfRim.material.opacity = Math.min(0.55, cardOpacity * (0.28 + 0.2 * (0.5 + 0.5 * Math.sin(elapsed * 6.5))));

    // --- Apply car transform
    this.tfCar.visible = carVisible;
    if (carVisible) {
      this.tfCar.scale.setScalar(Math.max(0.001, carScale));
      this.tfCar.position.set(carX, carY, carZ);
      this.tfCar.rotation.set(carRX, carRY, carRZ);
      const wheels = this.tfCar.userData.wheels ?? [];
      for (const w of wheels) w.rotation.x += dt * 14 * (1 - clamp01((t - 0.82) / 0.18));
    }

    // --- Expanding rings
    this.tfRings.forEach((ring, i) => {
      const local = clamp01((t - ringStart - i * ringStep) / ringSpan);
      const active = fxOn && local > 0 && local < 1;
      ring.material.opacity = active ? (1 - local) * ringAlpha : 0;
      const rs = 0.35 + local * (ringMax - 0.35);
      ring.scale.set(rs, rs, rs);
    });

    // --- Flash when the car breaks out
    const flashT = clamp01((t - flashStart) / flashSpan);
    this.tfFlash.material.opacity = fxOn && flashT > 0 && flashT < 1 ? (1 - flashT) * flashPeak : 0;
    this.tfFlash.scale.setScalar(0.4 + flashT * 5.5);

    // --- Stage light swells through the middle of the show
    this.tfLight.intensity = 12 + (fxOn ? Math.sin(Math.min(1, t * 1.4) * Math.PI) * lightPeak : 0);

    // --- Choreography particles
    if (fxOn && emitParticle && t > 0.04 && t < 0.95) {
      this.burstAccum += dt * emitRate;
      let guard = 0;
      while (this.burstAccum >= 1 && guard < 40) {
        this.burstAccum -= 1;
        emitParticle();
        guard++;
      }
    }
    if (fxOn) this.tfParticles.update(dt);

    // --- Overlay copy + progress
    if (this.transformBar) {
      this.transformBar.style.width = `${Math.round(t * 100)}%`;
    }
    if (this.transformStatus) {
      const scripts = {
        'cloud-swirl': ['Fluffing up a pocket of cloud…', 'Folding the card into mist…', 'Lowering the {name} machine…'],
        'shadow-dash': ['Charging shadow energy…', 'Slicing the card into shards…', 'Materialising the {name} machine…'],
        'tide-rise': ['Calling a rising tide…', 'Dissolving the card into ripples…', 'Lifting the {name} machine…'],
        'petal-storm': ['Summoning the blossom wind…', 'Scattering the card into petals…', 'Blossoming the {name} machine…'],
        'gear-assemble': ['Winding up the mainspring…', 'Turning gears into place…', 'Assembling the {name} machine…'],
        'paper-unfold': ['Finding the first crease…', 'Unfolding the paper card…', 'Folding the {name} machine…']
      };
      const lines = scripts[choreo] ?? scripts['cloud-swirl'];
      let key = lines[0];
      if (t > 0.24) key = lines[1];
      if (t > 0.52) key = lines[2];
      if (t > 0.84) key = 'Systems online. Ready to race.';
      const msg = tr(key, { name: card.name });
      if (this.lastTransformStatus !== msg) {
        this.lastTransformStatus = msg;
        this.transformStatus.textContent = msg;
      }
    }

    // Finish
    if (t >= 1 || (this.skipRequested && t >= 0.74)) {
      this.finishTransform();
    }
  }

  finishTransform() {
    if (this.phase === 'done') return;
    this.phase = 'done';
    stopMusic();
    sfxBoost();
    haptic('go');
    const card = CARDS[this.selectedIndex];
    if (this.afterTransform && this.afterTransform.scene) {
      this.game.start(this.afterTransform.scene, this.afterTransform.params ?? {});
      return;
    }
    if (this.mode === 'championship') {
      this.game.start(RaceScene, {
        cardId: card.id,
        trackId: CHAMPIONSHIP_ROUNDS[0].trackId,
        mode: 'championship',
        fresh: true
      });
      return;
    }
    this.game.start(RaceScene, { cardId: card.id, trackId: this.trackId, mode: this.mode });
  }

  // ---------------------------------------------------------------- loop

  update(dt) {
    updateMusic(dt);

    if (this.phase === 'transform') {
      const pad = getGamepadSnapshot();
      if (pad.connected && (pad.confirmPressed || pad.backPressed)) this.skipTransform();
      this.updateTransform(dt);
      return;
    }

    updatePadMenu(this.rootEl, {
      preferred: '.cs-card-slot.is-selected',
      onBack: () => this.padBack(),
      onConfirm: (el) => {
        if (!el) return false;
        const slotIndex = this.cardEls.indexOf(el);
        if (slotIndex < 0) return false;
        if (slotIndex === this.selectedIndex) this.beginTransform();
        else this.select(slotIndex, true);
        return true;
      }
    });
    if (this.game.scene !== this || this.phase !== 'pick') return;

    // backdrop drift
    if (this.prefs.reduceMotion) {
      this.glow.material.opacity = 0.38;
      this.cardMeshes.forEach((mesh, i) => {
        mesh.position.y = mesh.userData.baseY;
        mesh.rotation.y = mesh.userData.baseRotY ?? 0;
        mesh.scale.setScalar(i === this.selectedIndex ? 1.06 : 0.94);
      });
      return;
    }
    this.ring.rotation.z += dt * 0.25;
    if (this.prefs.particles) this.dust.rotation.y += dt * 0.03;
    this.glow.material.opacity = 0.32 + Math.sin(performance.now() * 0.002) * 0.08;
    this.cardMeshes.forEach((mesh, i) => {
      mesh.position.y = mesh.userData.baseY + Math.sin(performance.now() * 0.0014 + i * 1.3) * 0.18;
      mesh.rotation.y = (mesh.userData.baseRotY ?? 0) + Math.sin(performance.now() * 0.0006 + i) * 0.1;
      const target = i === this.selectedIndex ? 1.06 : 0.94;
      mesh.scale.setScalar(mesh.scale.x + (target - mesh.scale.x) * Math.min(1, dt * 7));
    });
  }

  resize(width, height) {
    const camera = this.game.camera;
    camera.fov = 48;
    camera.near = 0.1;
    camera.far = 700;
    camera.updateProjectionMatrix();
    // Frame the pedestal at any aspect: pull back on narrow screens.
    const narrow = width < height;
    camera.position.set(0, narrow ? 3.4 : 2.8, narrow ? 13.5 : 11.5);
    camera.lookAt(0, 0.2, -1.5);
  }

  dispose() {
    stopMusic();
    window.removeEventListener('keydown', this.onKeyDown);
    this.game.renderer.domElement.removeEventListener('pointerdown', this.onCanvasPointer);
    clearHUD();
  }
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
