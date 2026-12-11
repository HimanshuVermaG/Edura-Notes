// App shell for offline use: pages open without internet, and notes saved with
// "Save offline" (kept in IndexedDB by api/client.js) can still be read.
// API requests and other sites are never touched here.
const CACHE = 'edura-shell-v1';
const SHELL = ['/index.html', '/favicon.svg', '/site.webmanifest', '/icon-192.png', '/pdf.worker.min.mjs'];

// Caches the shell plus this build's JS/CSS (listed by the build in sw-assets.json),
// and drops assets from older builds.
async function precache() {
  const cache = await caches.open(CACHE);
  const res = await fetch('/sw-assets.json', { cache: 'no-store' });
  const assets = res.ok ? await res.json() : [];
  const wanted = new Set([...SHELL, ...assets].map((path) => new URL(path, self.location.origin).href));
  const cached = await cache.keys();
  await Promise.all(cached.filter((req) => !wanted.has(req.url)).map((req) => cache.delete(req)));
  const have = new Set(cached.map((req) => req.url));
  await Promise.all([...wanted].filter((url) => !have.has(url)).map((url) => cache.add(url)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('edura-shell-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    // Network first so deploys show at once; the cached page is only the offline fallback.
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(CACHE).then((cache) => cache.put('/index.html', copy)).then(precache).catch(() => {}));
          }
          return res;
        })
        .catch(() => caches.match('/index.html')),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/') || SHELL.includes(url.pathname)) {
    // ignoreVary: a "Vary: Origin" reply would otherwise miss for module scripts and
    // crossorigin CSS; these files are content-hashed, so the URL alone identifies them.
    event.respondWith(
      caches.match(request, { ignoreVary: true }).then((hit) => hit || fetch(request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return res;
      })),
    );
  }
});
