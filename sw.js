// Service worker (D25). The deploy workflow moves js/ and css/ into v/<version>/ and stamps VERSION below.
// - The page (index.html) is network-first with a short timeout: a fresh start after a deploy gets the new page,
//   which points at the new version's folder, so the new version loads directly (no reload).
// - Files under v/<version>/ never change, so they are served from the cache first (instant start, works offline,
//   and old and new files can never mix).
// - Everything else (icons, manifest, SheetJS, and js/ css/ when running locally as 'dev') is network-first.
// - version.json is never cached, so the update check can tell "offline" from "up to date".
// Old versions' caches are deleted when a new worker takes over.
const VERSION = 'dev';
const APP = `lps-app-${VERSION}`;
const SHARED = 'lps-shared';
const APP_FILES = [
  'css/app.css',
  'js/app.js', 'js/model.js', 'js/store.js', 'js/ui.js', 'js/grid.js', 'js/pdf.js', 'js/selection.js', 'js/preview.js', 'js/importer.js',
  'js/outputs.js', 'js/workspace.js', 'js/customsheet.js', 'js/fontpicker.js', 'js/fields.js', 'js/dupes.js', 'js/format.js', 'js/icons.js',
  'js/version.js',
];
const SHARED_FILES = [
  './', 'manifest.webmanifest', 'vendor/sheetjs/xlsx.full.min.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
];
const PAGE_TIMEOUT = 1500; // ms to wait for the network before starting from the saved page

const prefix = VERSION === 'dev' ? '' : `v/${VERSION}/`;
const fresh = (url) => new Request(url, { cache: 'no-cache' });

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    await (await caches.open(SHARED)).addAll(SHARED_FILES.map(fresh)).catch(() => {});
    await (await caches.open(APP)).addAll(APP_FILES.map((f) => fresh(prefix + f))).catch(() => {});
  })());
});

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== APP && k !== SHARED) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const path = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (path === 'version.json') return; // always the network
  if (req.mode === 'navigate') { e.respondWith(page(req)); return; }
  const m = path.match(/^v\/([^/]+)\//);
  e.respondWith(m ? cacheFirst(req, `lps-app-${m[1]}`) : networkFirst(req, SHARED));
});

// Network first, but if it is slow start from the saved page (the fetch still finishes and updates the cache).
async function page(req) {
  const cache = await caches.open(SHARED);
  const net = fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })).then((res) => {
    if (res.ok) cache.put('./', res.clone());
    return res;
  });
  const saved = await cache.match('./');
  if (!saved) return net;
  const timeout = new Promise((r) => setTimeout(() => r(null), PAGE_TIMEOUT));
  try { return (await Promise.race([net, timeout])) || saved; } catch { return saved; }
}

async function cacheFirst(req, name) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(name)).put(req, res.clone());
  return res;
}

async function networkFirst(req, name) {
  const cache = await caches.open(name);
  try {
    const res = await fetch(fresh(req.url));
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw err;
  }
}
