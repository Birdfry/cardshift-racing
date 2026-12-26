// Title screen: the logo over a neon showroom with the three starter cards
// fanned behind the hero car. Start with the button, Enter/Space, or a tap on
// the scene.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { STARTER_CARDS } from '../data/cards.js';
import { createCardCanvas } from '../cardart.js';
import { createCarFactory } from '../cars.js';
import { haptic } from '../haptics.js';
import { iconDataURI } from '../icons.js';
import { clearHUD } from '../hud.js';
import {
  unlockAudio, startMusic, stopMusic, updateMusic, sfxClick, isMuted, setMuted
} from '../audio.js';
import { makeGlowTexture } from '../fx.js';
import { CardSelectScene } from './CardSelectScene.js';
import { CollectionScene } from './CollectionScene.js';
import { GarageScene } from './GarageScene.js';
import { SettingsScene } from './SettingsScene.js';
import { ModeRulesScene } from './ModeRulesScene.js';
import { LeaderboardScene } from './LeaderboardScene.js';
import { getSettings } from '../settings.js';
import { updatePadMenu } from '../gamepad.js';

export class TitleScene extends Scene {
  create() {
    startMusic();
    this.started = false;
    this.elapsed = 0;
    this.prefs = getSettings();

    this.buildScene();
    this.buildDom();
    this.bindKeys();
  }

  buildScene() {
    this.root.background = new THREE.Color(0x05020e);
    this.root.fog = new THREE.FogExp2(0x07031a, 0.014);

    this.root.add(new THREE.AmbientLight(0x7f6dff, 0.9));
    const key = new THREE.DirectionalLight(0xffc7f0, 2.1);
    key.position.set(5, 9, 7);
    this.root.add(key);
    const rim = new THREE.DirectionalLight(0x5fe6ff, 1.1);
    rim.position.set(-7, 4, -5);
    this.root.add(rim);
    const glow = new THREE.PointLight(0xff4f9a, 55, 30, 2);
    glow.position.set(2.5, 2.2, 3.5);
    this.root.add(glow);
    this.glow = glow;

    // neon grid floor
    const grid = new THREE.GridHelper(220, 44, 0xff5fd6, 0x3b2a8c);
    grid.position.y = -0.02;
    grid.material.transparent = true;
    grid.material.opacity = 0.55;
    grid.material.depthWrite = false;
    this.root.add(grid);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(9, 48),
      new THREE.MeshStandardMaterial({
        color: 0x140b2e, roughness: 0.28, metalness: 0.75,
        emissive: 0x240a4a, emissiveIntensity: 0.7
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.01;
    this.root.add(floor);

    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xff5fd6, transparent: true, opacity: 0.6, toneMapped: false
    });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(4.4, 0.05, 8, 96), this.ringMat);
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = 0.05;
    this.root.add(this.ring);

    this.ring2 = new THREE.Mesh(new THREE.TorusGeometry(5.8, 0.035, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x5fe6ff, transparent: true, opacity: 0.42, toneMapped: false }));
    this.ring2.rotation.x = Math.PI / 2;
    this.ring2.position.y = 0.04;
    this.root.add(this.ring2);

    // Hero group: fanned cards + car
    this.hero = new THREE.Group();
    this.hero.position.set(0, 0, 0);
    this.root.add(this.hero);

    // Cards fanned behind the car.
    this.cardMeshes = [];
    const placements = [
      { x: -2.55, y: 2.55, z: -1.9, ry: 0.48, rz: -0.16, s: 1.0 },
      { x: 0, y: 3.25, z: -2.6, ry: 0.0, rz: 0.02, s: 1.12 },
      { x: 2.55, y: 2.55, z: -1.9, ry: -0.48, rz: 0.16, s: 1.0 }
    ];
    const cardGeo = new THREE.PlaneGeometry(2.2, 3.08);
    STARTER_CARDS.forEach((card, i) => {
      const canvas = createCardCanvas(card, 360, 504);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;

      const holder = new THREE.Group();
      holder.position.set(placements[i].x, placements[i].y, placements[i].z);
      holder.rotation.set(0, placements[i].ry, placements[i].rz);
      holder.scale.setScalar(placements[i].s);

      const mesh = new THREE.Mesh(cardGeo, new THREE.MeshBasicMaterial({
        map: texture, transparent: true, toneMapped: false, side: THREE.DoubleSide
      }));
      holder.add(mesh);

      // accent glow rim behind the card
      const glowMat = new THREE.MeshBasicMaterial({
        color: card.colors.primary, transparent: true, opacity: 0.35,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
      });
      const rimMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 3.38), glowMat);
      rimMesh.position.z = -0.02;
      holder.add(rimMesh);

      holder.userData.baseY = placements[i].y;
      holder.userData.phase = i * 1.7;
      this.hero.add(holder);
      this.cardMeshes.push(holder);
    });

    // Hero car: Strawberry Cloud, the face of the starter set.
    this.carFactory = createCarFactory();
    this.car = this.carFactory.build('strawberry-cloud');
    this.car.position.set(0.35, 0.06, 0.75);
    this.car.rotation.y = -0.5;
    this.car.scale.setScalar(1.08);
    this.hero.add(this.car);

    // soft underglow + shadow under the car
    const glowTex = makeGlowTexture();
    this.underGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(7.5, 4.2),
      new THREE.MeshBasicMaterial({
        map: glowTex, color: 0xff4f9a, transparent: true, opacity: 0.55,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
      })
    );
    this.underGlow.rotation.x = -Math.PI / 2;
    this.underGlow.position.set(0.35, 0.03, 0.9);
    this.hero.add(this.underGlow);

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 5.2),
      new THREE.MeshBasicMaterial({
        map: glowTex, color: 0x000000, transparent: true, opacity: 0.55,
        depthWrite: false, toneMapped: false
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0.35, 0.035, 0.85);
    this.hero.add(shadow);

    // drifting dust
    const count = 260;
    const positions = new Float32Array(count * 3);
    let seed = 20260406;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 4 + rnd() * 28;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = 0.2 + rnd() * 12;
      positions[i * 3 + 2] = Math.sin(a) * r - 8;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dust = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xc7a8ff, size: 0.22, map: glowTex, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    }));
    this.root.add(this.dust);
    if (!this.prefs.particles) this.dust.visible = false;
  }

  buildDom() {
    const root = document.createElement('div');
    root.className = 'cs-screen cs-title';
    root.innerHTML = `
      <div class="cs-title-top">
        <div class="cs-title-kicker">COLLECT &middot; SHIFT &middot; RACE</div>
        <h1 class="cs-logo">
          <span class="cs-logo-main">CARDSHIFT</span>
          <span class="cs-logo-sub">RACING</span>
        </h1>
        <p class="cs-tagline">Collect the card. Shift the ride. Own the night.</p>
      </div>
      <div class="cs-title-bottom">
        <div class="cs-title-actions">
          <div class="cs-title-main">
            <button class="cs-primary-btn cs-start-btn" data-action="start">
              <span class="cs-btn-icon" data-icon="play"></span>
              <span>Start</span>
            </button>
          </div>
          <div class="cs-title-mode-row" role="group" aria-label="Game modes">
            <button class="cs-mode-btn cs-mode-trial" data-action="time-trial">
              <span class="cs-btn-icon" data-icon="stopwatch"></span>
              <span>Time Trial</span>
            </button>
            <button class="cs-mode-btn cs-mode-drift" data-action="drift">
              <span class="cs-btn-icon" data-icon="wind"></span>
              <span>Drift Challenge</span>
            </button>
            <button class="cs-mode-btn cs-mode-champ" data-action="championship">
              <span class="cs-btn-icon" data-icon="trophy"></span>
              <span>Championship</span>
            </button>
          </div>
          <div class="cs-title-secondary">
            <button class="cs-ghost-btn cs-collection-btn" data-action="collection">
              <span class="cs-btn-icon" data-icon="layout-grid"></span>
              <span>Collection</span>
            </button>
            <button class="cs-ghost-btn cs-collection-btn cs-garage-btn" data-action="garage">
              <span class="cs-btn-icon" data-icon="car"></span>
              <span>Garage</span>
            </button>
            <button class="cs-ghost-btn cs-collection-btn cs-settings-btn" data-action="settings">
              <span class="cs-btn-icon" data-icon="settings"></span>
              <span>Settings</span>
            </button>
          </div>
        </div>
      </div>
      <button class="cs-icon-btn cs-title-leaderboards" data-action="leaderboards" aria-label="Leaderboards" title="Leaderboards">
        <span class="cs-btn-icon" data-icon="trophy"></span>
      </button>
      <button class="cs-icon-btn cs-title-mute" data-action="mute" aria-label="Toggle sound">
        <span class="cs-btn-icon" data-icon="${isMuted() ? 'volume-x' : 'volume-2'}"></span>
      </button>
    `;
    document.getElementById('hud').appendChild(root);
    this.rootEl = root;

    const startBtn = root.querySelector('[data-action="start"]');
    startBtn.addEventListener('click', () => this.begin());
    const collectionBtn = root.querySelector('[data-action="collection"]');
    collectionBtn.addEventListener('click', () => this.openCollection());
    const garageBtn = root.querySelector('[data-action="garage"]');
    garageBtn.addEventListener('click', () => this.openGarage());
    const settingsBtn = root.querySelector('[data-action="settings"]');
    settingsBtn.addEventListener('click', () => this.openSettings());
    const trialBtn = root.querySelector('[data-action="time-trial"]');
    trialBtn.addEventListener('click', () => this.openMode('time-trial'));
    const driftBtn = root.querySelector('[data-action="drift"]');
    driftBtn.addEventListener('click', () => this.openMode('drift'));
    const champBtn = root.querySelector('[data-action="championship"]');
    champBtn.addEventListener('click', () => this.openMode('championship'));
    const leaderboardBtn = root.querySelector('[data-action="leaderboards"]');
    leaderboardBtn.addEventListener('click', () => this.openLeaderboards());
    const muteBtn = root.querySelector('[data-action="mute"]');
    muteBtn.addEventListener('click', () => {
      setMuted(!isMuted());
      const node = muteBtn.querySelector('[data-icon]');
      const uri = iconDataURI(isMuted() ? 'volume-x' : 'volume-2', '#ffffff');
      if (node && uri) node.style.backgroundImage = `url("${uri}")`;
      sfxClick();
    });
    this.paintIcons(root);

    // Tap on the 3D scene starts too.
    this.onCanvasPointer = () => this.begin();
    this.game.renderer.domElement.addEventListener('pointerdown', this.onCanvasPointer);
  }

  paintIcons(root) {
    for (const node of root.querySelectorAll('[data-icon]')) {
      const onPrimary = !!node.closest('.cs-primary-btn');
      const uri = iconDataURI(node.dataset.icon, onPrimary ? '#14051f' : '#ffffff');
      if (uri) node.style.backgroundImage = `url("${uri}")`;
    }
  }

  bindKeys() {
    this.onKeyDown = (event) => {
      if (event.code === 'KeyC') {
        event.preventDefault();
        if (!event.repeat) this.openCollection();
        return;
      }
      if (event.code === 'KeyG') {
        event.preventDefault();
        if (!event.repeat) this.openGarage();
        return;
      }
      if (event.code === 'KeyS') {
        event.preventDefault();
        if (!event.repeat) this.openSettings();
        return;
      }
      if (event.code === 'KeyT') {
        event.preventDefault();
        if (!event.repeat) this.openMode('time-trial');
        return;
      }
      if (event.code === 'KeyD') {
        event.preventDefault();
        if (!event.repeat) this.openMode('drift');
        return;
      }
      if (event.code === 'KeyH') {
        event.preventDefault();
        if (!event.repeat) this.openMode('championship');
        return;
      }
      if (event.code === 'KeyL') {
        event.preventDefault();
        if (!event.repeat) this.openLeaderboards();
        return;
      }
      if (event.code === 'Enter' || event.code === 'Space') {
        // A focused button handles its own activation natively.
        const target = event.target;
        if (target && target.closest && target.closest('button')) return;
        event.preventDefault();
        if (!event.repeat) this.begin();
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  begin() {
    if (this.started) return;
    this.started = true;
    unlockAudio();
    sfxClick();
    haptic('tick');
    stopMusic();
    this.game.start(CardSelectScene);
  }

  openCollection() {
    if (this.started) return;
    this.started = true;
    unlockAudio();
    sfxClick();
    haptic('tick');
    stopMusic();
    this.game.start(CollectionScene, { from: 'title' });
  }

  openGarage() {
    if (this.started) return;
    this.started = true;
    unlockAudio();
    sfxClick();
    haptic('tick');
    stopMusic();
    this.game.start(GarageScene, { from: 'title' });
  }

  openSettings() {
    if (this.started) return;
    this.started = true;
    unlockAudio();
    sfxClick();
    haptic('tick');
    stopMusic();
    this.game.start(SettingsScene, { from: 'title' });
  }

  openMode(mode) {
    if (this.started) return;
    this.started = true;
    unlockAudio();
    sfxClick();
    haptic('tick');
    stopMusic();
    this.game.start(ModeRulesScene, { mode });
  }

  openLeaderboards() {
    if (this.started) return;
    this.started = true;
    unlockAudio();
    sfxClick();
    haptic('tick');
    stopMusic();
    this.game.start(LeaderboardScene);
  }

  update(dt) {
    this.elapsed += dt;
    updateMusic(dt);
    updatePadMenu(this.rootEl, { preferred: '.cs-start-btn' });
    if (this.game.scene !== this) return;
    const t = this.elapsed;

    if (this.prefs.reduceMotion) {
      this.ring.rotation.z = 0;
      this.ring2.rotation.z = 0;
      this.ringMat.opacity = 0.5;
      this.cardMeshes.forEach((holder) => {
        holder.position.y = holder.userData.baseY;
        holder.rotation.y = 0;
      });
      this.car.position.y = 0.06;
      this.car.rotation.z = 0;
      this.glow.intensity = 48;
      this.underGlow.material.opacity = 0.5;
      const camera = this.game.camera;
      const narrow = camera.aspect < 0.9;
      camera.position.set(0, narrow ? 4.6 : 3.1, narrow ? 14.2 : 10.4);
      camera.lookAt(0, narrow ? 2.0 : 1.45, 0);
      return;
    }

    this.ring.rotation.z += dt * 0.22;
    this.ring2.rotation.z -= dt * 0.15;
    this.ringMat.opacity = 0.48 + Math.sin(t * 1.6) * 0.16;
    if (this.prefs.particles) this.dust.rotation.y += dt * 0.025;

    this.cardMeshes.forEach((holder, i) => {
      holder.position.y = holder.userData.baseY + Math.sin(t * 1.1 + holder.userData.phase) * 0.16;
      holder.rotation.y += Math.sin(t * 0.5 + i * 1.4) * 0.0009;
    });

    this.car.position.y = 0.06 + Math.sin(t * 1.8) * 0.025;
    this.car.rotation.z = Math.sin(t * 1.1) * 0.012;
    this.glow.intensity = 45 + Math.sin(t * 2.2) * 14;
    this.underGlow.material.opacity = 0.45 + Math.sin(t * 1.7) * 0.12;

    // gentle camera sway
    const camera = this.game.camera;
    const narrow = camera.aspect < 0.9;
    const baseZ = narrow ? 14.2 : 10.4;
    const baseY = narrow ? 4.6 : 3.1;
    camera.position.x = Math.sin(t * 0.28) * 0.55;
    camera.position.y = baseY + Math.sin(t * 0.36) * 0.12;
    camera.position.z = baseZ;
    camera.lookAt(0, narrow ? 2.0 : 1.45, 0);
  }

  resize(width, height) {
    const camera = this.game.camera;
    camera.fov = 46;
    camera.near = 0.1;
    camera.far = 700;
    camera.updateProjectionMatrix();

    // Keep the hero standing on the floor (never below it), and frame the
    // scene via the camera instead of moving the stage down.
    const narrow = width < height;
    this.hero.position.y = 0;
    this.hero.scale.setScalar(narrow ? 0.8 : 1.0);
  }

  dispose() {
    stopMusic();
    window.removeEventListener('keydown', this.onKeyDown);
    this.game.renderer.domElement.removeEventListener('pointerdown', this.onCanvasPointer);
    clearHUD();
  }
}
