// Versioned application shell only. The OpenRS2 worker stores verified groups
// separately in IndexedDB. Never cache requests for player appearances.
const name = 'runeform-shell-__HASH__';
const files = __FILES__;
const scope = self.registration.scope;
const urls = new Set(files.map((path) => new URL(path, scope).href));
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(name)
      .then((cache) => cache.addAll([...urls].map((url) => new Request(url, { cache: 'reload' })))),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('runeform-shell-') && key !== name) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const next = new URL(event.request.url);
  next.hash = '';
  if (event.request.mode === 'navigate') next.search = '';
  const url = next.href === scope ? new URL('index.html', scope).href : next.href;
  if (!urls.has(url)) return;
  event.respondWith(
    caches.open(name).then(async (cache) => (await cache.match(url)) ?? fetch(event.request)),
  );
});
