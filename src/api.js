import { listPoses, pose } from './poses.js';
import { resolve, search, types } from './models.js';

export function createApi(open, snapshots, local = null) {
  let active, loading, list;
  async function request(endpoint, params = {}) {
    if (endpoint === 'sources') {
      loading ??= snapshots().catch((e) => {
        loading = null;
        if (local) return [];
        throw e;
      });
      list = await loading;
      return { list, hasLocal: !!local };
    }
    const p = new URLSearchParams(params);
    const kind = p.get('kind'),
      id = p.get('id'),
      q = (p.get('q') || '').trim(),
      key = p.get('source');
    const snapshot = key === 'local' ? local : list?.find((s) => String(s.id) === key);
    if (!snapshot || !types.includes(kind) || q.length > 100)
      throw Error('Select a cache and a valid category.');
    if (active?.snapshot.id !== snapshot.id) {
      active?.close?.();
      active = open(snapshot);
    }
    const source = active;
    if (endpoint === 'search') {
      if (/^\d{1,7}$/.test(q)) return [{ id: +q, name: kind.toUpperCase() + ' #' + q }];
      return search(q ? await source.catalog(kind) : null, kind, q);
    }
    const v = p.get('variant') || '0';
    if (!/^\d{1,7}$/.test(id) || !/^\d{1,3}$/.test(v)) throw Error('Invalid ID or variant.');
    if (endpoint === 'poses' || endpoint === 'pose') {
      if (kind !== 'npc') throw Error('Pose selection is available for NPC bodies.');
      if (endpoint === 'poses') return await listPoses(source, +id);
      const seq = p.get('sequence'),
        percent = p.get('percent');
      if (!/^\d{1,7}$/.test(seq) || !/^\d{1,3}$/.test(percent) || Number(percent) > 100)
        throw Error('Invalid pose selection.');
      try {
        return await pose(source, +id, +seq, +percent);
      } catch (e) {
        console.warn(e.message);
        throw Error('Could not apply this pose. Try another sequence or cache snapshot.');
      }
    }
    return await resolve(source, kind, +id, +v);
  }
  return { request, close: () => active?.close?.() };
}
