import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry } from 'three';
import { inspect } from '../ui/geometry.js';
import { mendSurface } from '../ui/repair.js';
import { buildOutfit, changedSlots, gearSearch, importedGear } from '../src/rs3Outfit.js';
import { oldStyles, oldWearable, outfitParts } from '../src/osrsOutfit.js';

test('Original repair orients neighbours and fills an open box without closing a single sheet', () => {
  const xyz = new BoxGeometry(2, 2, 2).toNonIndexed().attributes.position.array.slice(18);
  const a = xyz.slice(0, 3);
  xyz.set(xyz.slice(3, 6));
  xyz.set(a, 3);
  const parents = [];
  const raw = inspect(xyz, true, new Uint32Array(10).fill(0xff00), parents);
  const { mesh, filled, flipped } = mendSurface(raw, parents);
  assert.equal(flipped, 1);
  assert.equal(filled, 1);
  assert.deepEqual([mesh.open, mesh.bad, mesh.colors.length], [0, 0, 12]);
  assert.equal(mesh.textureParents[0], ~0);
  assert.equal(mesh.colors[11], 0xff00);
  assert.equal(raw.open, 4);
  assert.equal(mendSurface(inspect(xyz.slice(0, 9), true, [1])).mesh.open, 3);
});

test('players and scene groups retain detached meshes and reuse the exact visibility result for exports', async () => {
  let reply;
  globalThis.self = { postMessage: (r) => (reply = r) };
  await import('../ui/work.js');
  const box = new BoxGeometry(4, 4, 4).toNonIndexed().attributes.position.array;
  const item = new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]);
  const part = (xyz, group, x, slot) => ({
    xyz,
    colors: new Uint32Array(xyz.length / 9).fill(0xaabbcc),
    group,
    slot,
    offset: [x, 0, 0],
    factor: 1,
    angle: 0,
    visible: true,
  });
  async function run(data) {
    await self.onmessage({ data: { length: 10, preset: 'solid', wall: 0.5, nozzle: 0.4, ...data } });
    assert.ifError(reply.error);
    return reply;
  }
  const crossing = part(new Float32Array([0, 0, 0, 5, 0, 0, 0, 5, 0, 1, 1, -0.01, 1, 2, 1, 2, 1, 1]), 0, 0);
  const raw = await run({ parts: [crossing], preset: 'raw' });
  const cleaned = await run({ parts: [crossing], preset: 'clean' });
  assert.equal(cleaned.crossing, true);
  assert.deepEqual(cleaned.verts, raw.verts);
  for (const [group, slot] of [
    [1, undefined],
    [0, 'Neck'],
  ]) {
    const parts = [part(box, 0, 0), part(item, group, 6, slot)];
    const all = await run({ parts });
    assert.deepEqual(all.excluded, []);
    assert.equal(all.shells, 2);
    assert.deepEqual(
      all.pieceReview.items.map((p) => p.body),
      group ? [0, 1] : [0, 0],
    );
    if (slot) {
      assert.ok(all.limitedSheets);
      assert.ok(all.verts.filter((v, i) => i % 3 === 2 && all.verts[i - 2] > 4).every((z) => z < 2.6));
    }
    const before = (await run({ format: 'stl', mode: 'mono' })).bytes;
    const one = await run({ visibility: [true, false] });
    assert.equal(one.shells, 1);
    const again = await run({ visibility: [true, true] });
    assert.deepEqual(again.faces, all.faces);
    assert.deepEqual((await run({ format: 'stl', mode: 'mono' })).bytes, before);
  }
});

test('player sheet thickness and intentional gaps survive subdivision in SLA and FDM', async () => {
  let reply;
  globalThis.self = { postMessage: (r) => (reply = r) };
  await import('../ui/work.js?sheet');
  const sheet = (z) => [0, 0, z, 10, 0, z, 0, 1.4, z, 10, 0, z, 10, 1.4, z, 0, 1.4, z];
  // The first two sheets overlap after thickening. The third stays separate.
  const part = {
    xyz: new Float32Array([...sheet(0), ...sheet(0.4), ...sheet(1.2)]),
    colors: new Uint32Array(6),
    slot: 'Main hand',
    offset: [0, 0, 0],
    factor: 1,
    angle: 0,
    group: 0,
    visible: true,
  };
  for (const preset of ['sla', 'solid']) {
    for (const smoothMethod of ['pn', 'loop', 'taubin']) {
      for (const levels of [0, 1, 2]) {
        const data = {
          parts: [part],
          length: 10,
          wall: 0.5,
          nozzle: 0.4,
          bakeEmblems: false,
          preset,
          smoothMethod,
          levels,
        };
        await self.onmessage({ data });
        assert.ifError(reply.error);
        assert.equal(reply.shells, 2, [preset, smoothMethod, levels].join(' '));
        assert.equal(reply.limitedSheets, 0);
        assert.equal(reply.open, 0);
        const heights = reply.verts.filter((_, i) => i % 3 === 2);
        assert.ok(Math.abs(Math.max(...heights) - 1.7) < 1e-5);
      }
    }
  }
});

test('equipment search resolves display names independently of internal aliases, slot and sex', async () => {
  let reads = 0;
  const definition = {
    name: 'Anima core body of Sliske',
    equipSlotId: 4,
    maleModels_0: { id: 123 },
    femaleModels_0: { id: 456 },
  };
  const source = {
    catalog: async () => new Map([[37064, 'GWD2_HYBRID_BODY']]),
    getObject: async (_, id) => (id === 37064 ? definition : {}),
    gearPage: async () => {
      reads++;
      return {
        total: 1,
        entries: [
          [37064, definition],
          [99, { ...definition, name: 'Ava’s accumulator', equipSlotId: 1, femaleModels_0: null }],
        ],
      };
    },
  };
  const lookup = async (q, slot, deep = false, body = 'male') =>
    (await gearSearch(source, body, String(slot), q, 0, deep)).entries.map((it) => it.id);
  assert.deepEqual(await lookup('Anima core of Sliske armour', 4), [37064]);
  assert.deepEqual(await lookup('#37064', 4), [37064]);
  assert.deepEqual(await lookup("ava's", 1, true), [99]);
  assert.deepEqual(await lookup('avas', 1, true, 'female'), []);
  assert.deepEqual(await lookup('avas', 1), [99]);
  assert.equal(reads, 1);
});

test('imported slots keep cosmetic overrides until the wearer changes or uncovers them', async () => {
  const original = { female: false, ids: Array(16).fill(0) };
  original.ids[8] = 256 + 12;
  const items = new Map([
    [10, { name: 'Cosmetic cape' }],
    [11, { name: 'Plate', equipSlotId: 4, equipId: 6, maleModels_0: { id: 100 } }],
    [12, { name: 'Helmet', equipSlotId: 0, equipId: 8, maleModels_0: { id: 101 } }],
  ]);
  const source = { getObject: async (_, id) => items.get(id) };
  const gear = [importedGear(items.get(10), 10, 1, 'male'), importedGear(items.get(11), 11, 4, 'male')];
  const edit = (ids, hairstyle = 12) =>
    buildOutfit(source, 'rs3:' + JSON.stringify({ body: 'male', items: ids, hairstyle }), gear);
  assert.deepEqual(changedSlots(original, gear, await edit([10, 11])), new Set());
  assert.deepEqual(changedSlots(original, gear, await edit([10])), new Set([4, 6]));
  assert.deepEqual(changedSlots(original, gear, await edit([11, 12])), new Set([1, 0, 8]));
  assert.deepEqual(changedSlots(original, gear, await edit([10, 11], 1)), new Set([8]));
});

test('OSRS hairstyles respect body, kit data and wearable coverage', () => {
  const kit = (body) => Buffer.from([1, body, 2, 1, 0, 5, 0]);
  const kits = new Map([
    [0, kit(0)],
    [45, kit(7)],
    [14, kit(1)],
    [6, Buffer.from([1, 0, 2, 2])],
  ]);
  assert.deepEqual(oldStyles(kits, 'male'), [0]);
  assert.deepEqual(oldStyles(kits, 'female'), [45]);
  const helm = { id: 1163, wearpos1: 0, wearpos2: 8, wearpos3: 11, maleModel: 218 };
  assert.deepEqual(oldWearable(helm, 'male').uses, [0, 8, 11]);
  assert.equal(oldWearable(helm, 'female'), null);
});

test('OSRS icons use the jaw position and skip an empty first model', () => {
  const icon = { id: 10556, wearpos1: 11, maleModel: 596, maleModel1: 19260, femaleModel: 596 };
  assert.equal(oldWearable(icon, 'female'), null);
  assert.equal(oldWearable(icon, 'male').slot, 11);
  const kits = new Map([18, 26, 36, 0, 33, 42].map((k) => [k, Buffer.from([2, 1, 0, 5, 0])]));
  const parts = outfitParts('male', [icon], kits);
  assert.deepEqual(parts.filter((p) => p.slot === 'Icon').map((p) => p.id), [19260]);
  assert.ok(!parts.some((p) => p.slot === 'Jaw'));
  const helm = { id: 1163, wearpos1: 0, wearpos3: 11, maleModel: 218 };
  assert.throws(() => outfitParts('male', [helm, icon], kits), /jaw/);
});

test('smoothing history distinguishes level, method and visibility without changing the saved solid', async (t) => {
  let reply;
  globalThis.self = { postMessage: (r) => (reply = r) };
  t.after(() => delete globalThis.self);
  await import('../ui/work.js?history');
  const box = new BoxGeometry(4, 4, 4).toNonIndexed().attributes.position.array;
  const parts = [0, 1].map((i) => ({
    xyz: box,
    colors: new Uint32Array(12).fill(0xffcc00),
    group: i,
    visible: true,
    offset: [i * 8, 0, 0],
    factor: 1,
  }));
  async function run(patch) {
    await self.onmessage({
      data: { length: 40, wall: 0.5, preset: 'sla', smoothMethod: 'pn', levels: 0, ...patch },
    });
    assert.ifError(reply.error);
    return reply;
  }
  const visible = { visibility: [true, true] };
  const orig = await run({ parts });
  const four = await run({ ...visible, levels: 1 });
  assert.notDeepEqual(four.faces, orig.faces);
  assert.deepEqual(await run(visible), orig);
  assert.equal((await run({ ...visible, levels: 1 })).faces, four.faces);
  const partial = await run({ visibility: [true, false], levels: 1 });
  assert.equal(partial.shells, 1);
  const loop = await run({ ...visible, levels: 1, smoothMethod: 'loop' });
  assert.deepEqual(loop, await run({ parts, levels: 1, smoothMethod: 'loop' }));
  assert.deepEqual(four, await run({ parts, levels: 1 }));
});
