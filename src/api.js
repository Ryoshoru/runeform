import { inventoryIcon } from './icon.js';
import { bounded } from './reuse.js';
import { outfit, oldStyles, defaultHair as oldHair } from './osrsOutfit.js';
import { oldPicks } from './oldschool.js';
import { gearSearch, defaultHair } from './rs3Outfit.js';
import { player, hairstyles } from './player.js';
import { listPoses, pose } from './poses.js';
import { resolve, search, types } from './models.js';

// Separate actor keys let a second outfit animate independently. Preview
// requests never replace the live player's rig or retain temporary avatars.
// A colour change can reuse the previous frame, but its texture tokens
// must still be keyed by the original (colour-specific) decoded parts.
async function previewStance(source, rig, sequence) {
  const key = JSON.stringify([rig.models, sequence]);
  if (source.previewStance?.key !== key) {
    const frame = { key, task: pose(source, rig, sequence, 0), tokens: new WeakMap() };
    source.previewStance = frame;
    frame.task.catch(() => {
      if (source.previewStance === frame) source.previewStance = null;
    });
  }
  const { task, tokens } = source.previewStance;
  return { parts: (await task).parts, tokens };
}

function actor(source, p, model, rig, preview) {
  if (p.get('extra') === '1' && p.get('preview') === '1') {
    if (source.oldschool) return model;
    const known = new Set((p.get('known') || '').split(','));
    const tokens = preview?.tokens ?? (source.previewTokens ??= new WeakMap());
    return {
      ...model,
      parts: model.parts.map((part, i) => {
        let token = tokens.get(part.xyz);
        if (!token) {
          token = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
          tokens.set(part.xyz, token);
        }
        return known.has(token)
          ? { reuse: token }
          : { ...part, xyz: preview?.parts[i].xyz ?? part.xyz, token };
      }),
    };
  }
  const rigKey = JSON.stringify([rig.models, rig.offsets, rig.animation_group]);
  const actors = (source.actors ??= new Map());
  actors.delete(rigKey);
  actors.set(rigKey, rig);
  if (actors.size > 128) actors.delete(actors.keys().next().value);
  if (p.get('extra') !== '1') source.avatar = rig;
  return { ...model, rigKey };
}

export function createApi(open, snapshots, local = null, lookup = null) {
  let active, loading, list;
  async function request(endpoint, params = {}, build) {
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
    if (!snapshot || (!types.includes(kind) && kind !== 'player') || q.length > 100)
      throw Error('Select a cache and a valid category.');
    // A comparison must not evict the live avatar, rig or active snapshot.
    if (
      endpoint === 'model' &&
      p.get('compare') === '1' &&
      kind !== 'player' &&
      active?.snapshot.id !== snapshot.id
    ) {
      const other = createApi(open, async () => [snapshot], local, lookup);
      try {
        await other.request('sources');
        p.delete('compare');
        return await other.request('model', p);
      } finally {
        other.close();
      }
    }
    if (active?.snapshot.id !== snapshot.id) {
      active?.close?.();
      active = open(snapshot);
    }
    const source = active;
    if (snapshot.oldschool && kind === 'player' && endpoint === 'model') {
      const model = await outfit(source.oldschool, p.get('appearance'));
      return actor(source, p, model, {
        models: model.parts.map((p) => p.id),
        offsets: model.parts.map((p) => p.offsetZ),
        widthScale: 128,
        heightScale: 128,
      });
    }
    if (kind === 'player' && endpoint === 'model') {
      const name = (p.get('name') || '').trim();
      const v = p.get('variant') || '0';
      if (!/^[a-zA-Z0-9 _-]{0,12}$/.test(name) || !/^[01]$/.test(v))
        throw Error('Check the display name and variant.');
      let code = p.get('appearance')?.trim();
      if (!code && name && lookup) code = await lookup(name);
      if (!code) throw Error('Paste a player appearance or choose an appearance.dat file.');
      const result = await player(source, code, Number(v), name, JSON.parse(p.get('equipment') || '[]'));
      const rig = {
        models: result.parts.map((p) => p.id),
        animation_group: result.stance?.group ?? 2699,
        weaponIdle: result.stance?.sequence,
      };
      const preview =
        result.stance && p.get('preview') === '1' && p.get('extra') === '1'
          ? await previewStance(source, rig, result.stance.sequence)
          : null;
      return actor(
        source,
        p,
        { ...result, appearance: code, equipment: p.get('equipment') ?? '[]' },
        rig,
        preview,
      );
    }
    if (endpoint === 'search' && kind === 'player') {
      const body = p.get('body');
      if (!['male', 'female'].includes(body)) throw Error('Choose a body type.');
      if (p.get('slot') === 'hair' && p.has('style')) {
        const style = p.get('style');
        if (!/^(default|[0-9]{1,5})$/.test(style)) throw Error('Invalid hairstyle.');
        source.portraits ??= bounded(96, 4 * 1024 * 1024, (d) => 2 * d.rgba.length);
        return source.portraits(body + '/' + style, async () => {
          const recipe = JSON.stringify({
            body,
            items: [],
            hairstyle: style === 'default' ? undefined : +style,
            colors: ['#ca9068', '#905438', '#537d5a', '#524637', '#714531'],
          });
          const { parts } = source.oldschool
            ? await outfit(source.oldschool, 'osrs:' + recipe, true)
            : await player(source, 'rs3:' + recipe, 0, '', [], true);
          return inventoryIcon(parts, [48, 165, 0], 112);
        });
      }
      if (p.get('slot') === 'hair')
        return {
          defaultStyle: source.oldschool ? oldHair(body) : defaultHair(body),
          styles: source.oldschool
            ? oldStyles(await source.oldschool.files(2, 3), body)
            : await hairstyles(source, body),
        };
      return gearSearch(
        source,
        body,
        p.get('slot'),
        q,
        Number(p.get('page') || 0),
        p.get('deep') === '1',
        p.get('variants'),
      );
    }
    if (endpoint === 'search' && kind !== 'player') {
      if (p.has('page') && !/^\d{1,6}$/.test(p.get('page'))) throw Error('Invalid gallery page.');
      const page = p.has('page') ? Number(p.get('page')) : null;
      if (/^\d{1,7}$/.test(q)) {
        const entries = [{ id: +q, name: kind.toUpperCase() + ' #' + q }];
        return page == null ? entries : { entries: page ? [] : entries, total: 1 };
      }
      return search(
        q || page != null ? await source.catalog(kind) : null,
        kind,
        q,
        page,
        snapshot.oldschool ? oldPicks : undefined,
      );
    }
    const v = p.get('variant') || '0';
    const avatar =
      kind === 'player' &&
      id === 'avatar' &&
      (p.has('rig') ? source.actors?.get(p.get('rig')) : source.avatar);
    if ((!avatar && !/^\d{1,7}$/.test(id)) || !/^\d{1,3}$/.test(v)) throw Error('Invalid ID or variant.');
    if (endpoint === 'poses' || endpoint === 'pose') {
      if (kind !== 'npc' && !avatar) throw Error('Pose selection is available for NPC bodies.');
      if (endpoint === 'poses')
        return source.oldschool ? source.oldschool.poses(avatar || +id) : listPoses(source, avatar || +id);
      const seq = p.get('sequence'),
        percent = p.get('percent');
      if (!/^\d{1,7}$/.test(seq) || !/^\d{1,3}(?:\.\d)?$/.test(percent) || Number(percent) > 100)
        throw Error('Invalid pose selection.');
      try {
        if (source.oldschool)
          return await source.oldschool.pose(
            avatar || +id,
            +seq,
            +percent,
            JSON.parse(p.get('edit') || '{}'),
            p.get('live') === '1',
            p.get('timeline') === '1',
          );
        return await pose(
          source,
          avatar || +id,
          +seq,
          +percent,
          JSON.parse(p.get('edit') || '{}'),
          p.get('live') === '1',
          p.get('timeline') === '1',
        );
      } catch (e) {
        console.warn(e.message);
        throw Error('Could not apply this pose. Try another sequence or cache snapshot.');
      }
    }
    if (kind === 'player') throw Error('Load a player first.');
    const read = () =>
      source.oldschool ? source.oldschool.resolve(kind, +id, +v) : resolve(source, kind, +id, +v);
    if (kind === 'item' && +v === 0 && p.get('icon') === '1') {
      source.icons ??= bounded(160, 2 * 1024 * 1024, (d) => 2 * d.rgba.length);
      return source.icons(id, async () => {
        const { parts, angles } = await read();
        return inventoryIcon(parts, angles);
      });
    }
    if (
      build &&
      endpoint === 'model' &&
      kind === 'npc' &&
      p.get('extra') === '0' &&
      source.storage?.primaryNpc
    )
      return source.storage.primaryNpc(snapshot, +id, +v, build, read);
    return read();
  }
  return { request, close: () => active?.close?.() };
}
