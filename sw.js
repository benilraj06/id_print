// Offline support: network-first so updates show up immediately, cache as offline fallback.
const CACHE = 'printmyid-v7';
const ASSETS = [
  './',
  'index.html',
  'app.html',
  'css/styles.css',
  'css/landing.css',
  'js/landing.js',
  'js/theme.js',
  'js/app.js',
  'js/presets.js',
  'js/layout.js',
  'js/warp.js',
  'js/cropper.js',
  'js/pdf.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match(req.mode === 'navigate' ? 'app.html' : 'index.html'))
      )
  );
});
