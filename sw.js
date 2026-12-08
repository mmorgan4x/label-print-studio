// Network-first service worker: always revalidates with the server, so new
// deploys show up on a normal reload. Falls back to the last copy when offline.
const CACHE = 'label-print-studio';
// Everything the app needs, cached on install so it works offline right away (also as an installed app).
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/model.js', 'js/store.js', 'js/ui.js', 'js/grid.js', 'js/preview.js', 'js/importer.js',
  'js/outputs.js', 'js/workspace.js', 'js/customsheet.js', 'js/fontpicker.js', 'js/fields.js', 'js/format.js', 'js/icons.js', 'js/version.js',
  'vendor/sheetjs/xlsx.full.min.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })))).catch(() => {}));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = req.mode === 'navigate'
        ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        : new Request(req, { cache: 'no-cache' });
      const res = await fetch(fresh);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      throw err;
    }
  })());
});
