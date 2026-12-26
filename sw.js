// Service worker: precaches the whole zero-build game and serves it offline.
// Network-first keeps online play on the latest files while the cache provides
// a complete offline copy of the single-player game.

const CACHE_NAME = 'cardshift-racing-v10';

const ASSETS = [
  './index.html',
  './manifest.webmanifest',
  './game.json',
  './rewards.json',
  './styles/main.css',
  './styles/game.css',
  './assets/icon.png',
  './backend-config.js',
  './vendor/three/three.module.min.js',
  './vendor/three/three.core.min.js',
  './vendor/symbols.js',
  './src/main.js',
  './src/scene.js',
  './src/theme.js',
  './src/hud.js',
  './src/icons.js',
  './src/haptics.js',
  './src/audio.js',
  './src/fx.js',
  './src/cars.js',
  './src/track.js',
  './src/tracks.js',
  './src/cardsvg.js',
  './src/cardart.js',
  './src/collection.js',
  './src/rewards.js',
  './src/save.js',
  './src/settings.js',
  './src/i18n.js',
  './src/modes.js',
  './src/trophycard.js',
  './src/backend.js',
  './src/gamepad.js',
  './src/data/cards.js',
  './src/scenes/TitleScene.js',
  './src/scenes/CardSelectScene.js',
  './src/scenes/CollectionScene.js',
  './src/scenes/GarageScene.js',
  './src/scenes/RaceScene.js',
  './src/scenes/SettingsScene.js',
  './src/scenes/ModeRulesScene.js',
  './src/scenes/TradeScene.js',
  './src/scenes/LeaderboardScene.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const shell = await caches.match('./index.html');
          if (shell) return shell;
        }
        return new Response('', { status: 504, statusText: 'Offline' });
      })
  );
});
