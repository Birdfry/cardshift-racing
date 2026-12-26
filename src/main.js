// Entry point: the renderer, the camera and the frame loop, and nothing else.
// Gameplay lives in scenes under src/scenes/.

import * as THREE from 'three';
import { SceneManager } from './scene.js';
import { TitleScene } from './scenes/TitleScene.js';
import { themeColor } from './theme.js';
import { preloadCardArt } from './cardart.js';
import { CARDS } from './data/cards.js';
import { loadRewards } from './rewards.js';
import { initSave } from './save.js';
import { initSettings } from './settings.js';
import { installDomI18n } from './i18n.js';
import { initBackend } from './backend.js';
import { initGamepad } from './gamepad.js';

const stage = document.getElementById('stage');

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance'
});

// Colour management: r185 wants outputColorSpace, and the sRGB constant is
// what makes the canvas look like the CSS around it.
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(themeColor('--bg'));
stage.appendChild(renderer.domElement);

// Restore the IndexedDB save and display preferences before building anything
// that reads card text, language or quality (the pixel ratio is applied by
// initSettings from the saved quality preset).
const rewardsPromise = loadRewards();
await initSave();
initSettings(renderer);
installDomI18n(document.getElementById('hud'));
// Sync official limited editions in the background; offline play stays fully
// available and newly claimed rewards remain marked as local preview cards.
initBackend();
initGamepad();

const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 600);
camera.position.set(0, 3, 7);
camera.lookAt(0, 0, 0);

// Rasterise the layered SVG card fronts once in the active language, before
// any scene asks for a WebGL card texture. A failed load simply falls back to
// painted placeholders and an unavailable reward section.
await Promise.all([preloadCardArt(CARDS), rewardsPromise]);

// On window so the running game can be inspected from outside the module graph.
window.game = new SceneManager(renderer, camera, stage);
window.game.start(TitleScene);
window.game.run();

// Install the service worker so the single-player game can start offline and
// be added to the home screen as a PWA.
if ('serviceWorker' in navigator) {
  const register = () => navigator.serviceWorker.register('./sw.js').catch(() => {});
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
