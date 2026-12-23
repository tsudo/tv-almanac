// Offline copy of the page. The build fills in VERSION and FILES (see astro.config.mjs) and writes this to dist/sw.js.
// Live data, under /api/ or /data/ and on other sites, is never kept: old weather must not look current.
const VERSION = '__VERSION__';
const FILES = ['__FILES__'];
const BASE = new URL('./', self.location).pathname; // '/', or '/tv-almanac/' on GitHub Pages
const MINE = BASE === '/' ? '' : BASE; // other projects can share the address, and its copies
const SHELL = `${MINE}page-${VERSION}`;
const PICTURES = `${MINE}pictures`;
const SLOW_MS = 5000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))));
});

// The page says when, so a new version never takes over while requests are running. See scripts/offline.js.
self.addEventListener('message', (e) => {
  if (e.data === 'take over') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith(`${MINE}page-`) && k !== SHELL).map((k) => caches.delete(k)))));
});

/** The live page if it answers in time, so a new version shows right away. Otherwise the copy. */
async function page(request) {
  const copy = await caches.match(new URL(request.url).pathname);
  const live = fetch(request).then((res) => {
    if (res.status >= 500 && copy) throw new Error(`HTTP ${res.status}`);
    return res;
  });
  if (!copy) return live;
  const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS, copy));
  return Promise.race([live, slow]).catch((err) => {
    console.warn('using the offline copy', err.message);
    return copy;
  });
}

async function picture(request) {
  const cache = await caches.open(PICTURES);
  const copy = await cache.match(request);
  if (copy) return copy;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin || ['api/', 'data/'].some((live) => pathname.startsWith(BASE + live))) return;
  if (request.mode === 'navigate') e.respondWith(page(request));
  else if (pathname.startsWith(`${BASE}pictures/`)) e.respondWith(picture(request));
  else e.respondWith(caches.match(request).then((copy) => copy ?? fetch(request)));
});
