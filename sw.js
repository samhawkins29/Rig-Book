/*
  sw.js - the service worker. It runs in the background of the browser and
  lets Rig Book open with no signal (out on the water).

  How it works:
    - On install, it downloads every file the app needs into a cache.
    - On every request, it answers from the cache first, and falls back to
      the network only for files it does not have.
    - data/rigs.json, data/knots.json and data/sizing.json are the exception: they are fetched from the network first
      (falling back to the saved copy), so new rigs and knots appear without a bump.
    - When you change any other app file, bump CACHE_VERSION below. The browser
      sees sw.js changed, installs the new version, and the old cache is
      deleted on activate.

  Note: the very first visit must be online.
*/

const CACHE_VERSION = 'v7';  // bump to v2, v3... after changing app files
const CACHE_PREFIX = 'rigbook-';               // only ever touch our own caches
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

// Every file the app needs. Paths are relative to sw.js, so this works
// both at the site root and under /rigbook/ on GitHub Pages.
const APP_FILES = [
  './',
  'index.html',
  'css/app.css',
  'css/knots.css',
  'js/symbols.js',
  'js/diagram.js',
  'js/knots.js',
  'js/render3d.js',
  'js/myrigs.js',
  'js/app.js',
  'data/rigs.json',
  'data/knots.json',
  'data/sizing.json',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

// Install: download everything into the cache.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // cache: 'reload' skips the browser's HTTP cache so we never store old copies.
      .then((cache) => cache.addAll(APP_FILES.map((u) => new Request(u, { cache: 'reload' }))))
      // Take over right away instead of waiting for every old page to close.
      // Safe here because each version caches the whole app together.
      .then(() => self.skipWaiting())
  );
});

// Activate: delete older Rig Book caches (never anyone else's).
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(
      names
        .filter((n) => n.startsWith(CACHE_PREFIX) && n !== CACHE_NAME && n !== CACHE_PREFIX + 'photos')
        .map((n) => caches.delete(n))
    )).then(() => self.clients.claim())
  );
});

// Fetch: answer our own files from the cache first.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Photos from Wikimedia Commons: save a copy the first time each one is
  // seen, so it shows offline afterwards.
  if (req.method === 'GET' && url.hostname === 'upload.wikimedia.org') {
    event.respondWith(
      caches.open(CACHE_PREFIX + 'photos').then((cache) =>
        cache.match(req).then((hit) => hit || fetch(req).then((res) => {
          // Keep only good responses. (A cross-site image may come back
          // "opaque", which can't be checked; we keep those too.)
          if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
          return res;
        })))
    );
    return;
  }

  // Only handle GET requests for this site. Leave everything else alone
  // (for example the source links to fishing websites).
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // The rig data: try the network first so new rigs show up right away,
  // and fall back to the saved copy when offline.
  if (url.pathname.endsWith('/data/rigs.json') || url.pathname.endsWith('/data/knots.json') || url.pathname.endsWith('/data/sizing.json')) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' }).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => caches.match(req, { ignoreSearch: true }))
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).catch(() => {
        // Offline and not cached: for page loads, show the app shell.
        if (req.mode === 'navigate') return caches.match('index.html');
        return Response.error();
      });
    })
  );
});
