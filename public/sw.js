/* Auto-stamped by vite.config.ts on every `npm run build` */
const BUILD_VERSION = '__RETRO_BUILD_VERSION__';
const CACHE_PREFIX = 'retro-media-sim-';
const CACHE_NAME = `${CACHE_PREFIX}${BUILD_VERSION}`;
const PRECACHE_ASSETS = __RETRO_PRECACHE_ASSETS__;

self.addEventListener('install', (event) => {
  const assetList = Array.isArray(PRECACHE_ASSETS)
    ? PRECACHE_ASSETS
    : ['./', './index.html', './manifest.webmanifest', './icon.svg', './presets/v1_presets.json'];

  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          assetList.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
          )
        )
      )
      .then(() => {
        // Only activate immediately on very first install; if an older SW controls tabs,
        // wait politely until the UI sends SKIP_WAITING so active sessions never crash on old chunks.
        if (!self.registration.active) {
          return self.skipWaiting();
        }
        return undefined;
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX)).map((k) => caches.delete(k)))
        )
    );
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Pass version.json and sw.js directly to browser network stack (never intercept/cache)
  if (url.pathname.endsWith('/version.json') || url.pathname.endsWith('/sw.js')) {
    return;
  }

  // Immutable Vite hashed assets: cache-first for instant startup, network fallback + store
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        });
      })
    );
    return;
  }

  // HTML, presets JSON, manifest: network-first (always fresh when online), offline cache fallback
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
