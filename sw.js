// ---------------------------------------------------------------------------
// sw.js — Service worker for full offline support.
// Strategy: cache-first for the app shell (installed up front), with a
// runtime cache-then-network fallback for anything else same-origin, so the
// app keeps working with zero connectivity after the first successful load.
// Bump CACHE_NAME whenever shell files change so clients pick up updates.
// ---------------------------------------------------------------------------

const CACHE_NAME = 'farm-tracker-v2';

// Paths are relative to this file's location, so this works whether the app
// is deployed at a domain root or under a GitHub Pages project subpath.
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './js/app.js',
  './js/db.js',
  './js/export.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return; // never intercept writes; there aren't any network writes anyway

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;

      return fetch(req)
        .then((res) => {
          // Opportunistically cache successful same-origin responses so
          // they're available offline next time too.
          if (res && res.status === 200 && req.url.startsWith(self.location.origin)) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => {
          // Fully offline and not in cache: for a page navigation, fall back
          // to the cached app shell so the SPA still boots.
          if (req.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return undefined;
        });
    })
  );
});
