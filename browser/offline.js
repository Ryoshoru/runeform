// Only the application shell lives here. Verified game data stays in IndexedDB.
const name = 'runeform-shell-__HASH__';
const files = __FILES__;
const build = '__BUILD__';
const scope = self.registration.scope;
const index = new URL('index.html', scope).href;
const urls = new Set(files.map((path) => new URL(path, scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(name);
    await cache.addAll([...urls].map((url) => new Request(url, { cache: 'reload' })));
    const html = await (await cache.match(index)).text();
    if (!html.includes(`name="runeform-build" content="${build}"`)) {
      await caches.delete(name);
      throw Error('Runeform deployment is still updating.');
    }
    await self.skipWaiting();
  })());
});

// An open editor may still start a geometry worker after an update. Keep its
// resources together until the next navigation, even if the worker restarts.
const routes = new URL('.shell-clients', scope).href;
let clientsByVersion;
async function versions() {
  const entry = await caches.match(routes, { cacheName: name });
  return entry ? await entry.json() : {};
}
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const previous = [];
    for (const key of await caches.keys()) {
      if (key !== name && key.startsWith('runeform-shell-') && await caches.match(index, { cacheName: key }))
        previous.push(key);
    }
    const last = previous.at(-1);
    const pins = {};
    if (last) {
      const entry = await caches.match(routes, { cacheName: last });
      const old = entry ? await entry.json() : {};
      for (const client of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
        if (client.url.startsWith(scope)) pins[client.id] = old[client.id] ?? last;
      }
    }
    clientsByVersion = Promise.resolve(pins);
    await (await caches.open(name)).put(routes, new Response(JSON.stringify(pins)));
    const keep = new Set(Object.values(pins));
    for (const key of previous) if (!keep.has(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'runeform-version') event.source?.postMessage({ type: 'runeform-version', build });
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const next = new URL(event.request.url);
  next.hash = '';
  const navigate = event.request.mode === 'navigate';
  if (navigate) next.search = '';
  const url = next.href === scope ? index : next.href;
  if (!urls.has(url)) return;
  event.respondWith((async () => {
    const pins = await (clientsByVersion ??= versions());
    const cacheName = (!navigate && pins[event.clientId]) || name;
    return (await caches.match(url, { cacheName })) ?? fetch(event.request);
  })());
});
