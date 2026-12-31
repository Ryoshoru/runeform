import { ArchiveSource, selectSnapshots, download } from '../src/archive.js';
import { partBytes } from '../src/reuse.js';
import { createApi } from '../src/api.js';

let database;
function db() {
  return (database ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('runeform-openrs2-v1', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('cache');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(Error('Browser storage is busy.'));
  }));
}
// IndexedDB is a performance optimisation. Private browsing and a full
// storage quota must not prevent online model lookup.
async function access(key, value) {
  try {
    const connection = await db();
    return await new Promise((resolve, reject) => {
      const write = value !== undefined;
      const tx = connection.transaction('cache', write ? 'readwrite' : 'readonly');
      const store = tx.objectStore('cache');
      const req = write ? store.put(value, key) : store.get(key);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    return undefined;
  }
}
async function clearCache() {
  const connection = await db();
  return new Promise((resolve, reject) => {
    const tx = connection.transaction('cache', 'readwrite');
    tx.objectStore('cache').clear();
    tx.oncomplete = () => resolve(true);
    tx.onabort = () => reject(tx.error);
  });
}
// One decoded primary NPC per game, alongside the raw archive cache.
// Match the actual decoder build and snapshot. Never cache a partial
// texture fallback, player appearance, preview, or scene edit.
async function primaryNpc(snapshot, id, variant, build, load) {
  const slot = snapshot.oldschool ? 'npc-osrs' : 'npc-rs3';
  const key = JSON.stringify([build, snapshot.id, id, variant]);
  const hit = await access(slot);
  if (hit?.key === key && hit.model?.parts?.length) return hit.model;
  const model = await load();
  const sizes = model.parts.map(partBytes);
  if (sizes.every(Boolean) && sizes.reduce((n, size) => n + size, 0) <= 8 * 1024 * 1024)
    void access(slot, { key, model });
  return model;
}
const storage = {
  primaryNpc,
  async read(key) {
    const value = await access(key);
    return value instanceof Uint8Array ? Buffer.from(value) : null;
  },
  write: (key, bytes) => access(key, bytes),
};
async function snapshots() {
  const cached = await access('snapshots-v2');
  if (cached?.list?.length && Date.now() - cached.saved < 3600000) return cached.list;
  try {
    const list = selectSnapshots(JSON.parse((await download('/caches.json')).toString()));
    if (!list.length) throw Error('No supported OpenRS2 snapshots found.');
    await access('snapshots-v2', { list, saved: Date.now() });
    return list;
  } catch (e) {
    if (cached?.list?.length) return cached.list;
    throw Error('Could not load OpenRS2. Check your connection and reload. ' + e.message);
  }
}
const api = createApi((s) => new ArchiveSource(s, storage), snapshots);
// The LZMA library may install its own onmessage callback.
self.addEventListener('message', async ({ data: { id, endpoint, params, build } }) => {
  try {
    const result =
      endpoint === 'clearCache' ? await clearCache() : await api.request(endpoint, params, build);
    self.postMessage({ id, result });
  } catch (e) {
    self.postMessage({ id, error: e.message || String(e) });
  }
});
