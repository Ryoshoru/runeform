import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { bounds, arrange, inspect, stl, threeMF } from '../ui/geometry.js';
import { repair } from '../ui/repair.js';
import { variants, search, resolve } from '../src/models.js';

const tri = [0, 0, 0, 1, 0, 0, 0, 1, 0];
const part = { xyz: tri, visible: true, offset: [0, 0, 0], factor: 1, angle: 0 };

test('shared scaling, offsets, rotation, bed alignment and visibility', () => {
  const full = arrange(
    [part, { ...part, offset: [4, 0, 2], angle: 90 }, { ...part, visible: false, offset: [200, 0, 0] }],
    120,
  );
  assert.equal(full.length, 18);
  assert.deepEqual(bounds(full).size, [120, 30, 60]);
  assert.equal(bounds(full).min[2], 0);
  assert.throws(() => arrange([], 120));
});
test('clean removes reversed duplicates and collapsed faces', () => {
  const soup = [...tri, ...tri.slice(0, 3), ...tri.slice(6), ...tri.slice(3, 6), ...Array(9).fill(0)];
  const original = inspect(soup),
    clean = inspect(soup, true);
  assert.equal(original.faces.length, 9);
  assert.equal(clean.removed, 2);
  assert.equal(clean.open, 3);
  assert.equal(clean.faces.length, 3);
  assert.equal(clean.shells, 1);
});
test('float hashing preserves coincident corners, signed zero and distinct colliding points', () => {
  // Swapping the signs of two non-zero coordinates collides in the bit hash.
  const data = new Float32Array([1, 1, 0, -1, -1, 0, 0, 1, 0, 1, 1, -0, 0, 1, 0, -1, -1, 0]);
  const raw = inspect(data);
  assert.deepEqual([...raw.faces], [0, 1, 2, 0, 2, 1]);
  const flat = new Float32Array([1, 1, 0, -1, -1, 0, 0, 0, 0, ...data]);
  const cleaned = inspect(flat, true);
  assert.deepEqual([...cleaned.faces], [0, 1, 2]);
  assert.equal(cleaned.removed, 2);
});
test('separated open triangles become two closed oriented shells', async () => {
  const data = arrange([part, { ...part, offset: [3, 0, 0] }], 100);
  const m = await repair(inspect(data, true, [0, 0]), 100, 0.5);
  assert.equal(m.open, 0);
  assert.equal(m.bad, 0);
  assert.equal(m.shells, 2);
  assert.equal(Math.max(...bounds(m.verts).size), 100);
  const file = stl(m);
  assert.equal(file.byteLength, 84 + (50 * m.faces.length) / 3);
  const view = new DataView(file);
  assert.equal(view.getUint32(80, true), m.faces.length / 3);
  let volume = 0;
  for (let offset = 96; offset < file.byteLength; offset += 50) {
    const [x, y, z, a, b, c, d, e, f] = Array.from({ length: 9 }, (_, i) =>
      view.getFloat32(offset + 4 * i, true),
    );
    volume += x * (b * f - c * e) - y * (a * f - c * d) + z * (a * e - b * d);
  }
  assert.ok(volume > 0);
});
test('3MF package links to millimetre geometry', () => {
  const zip = unzipSync(threeMF(inspect(tri)));
  assert.match(strFromU8(zip['_rels/.rels']), /3D\/3dmodel.model/);
  const xml = strFromU8(zip['3D/3dmodel.model']);
  assert.match(xml, /unit="millimeter"/);
  assert.equal(xml.match(/<triangle /g).length, 1);
  assert.equal(xml.match(/<vertex /g).length, 3);
});
test('search accepts aliases and reordered internal names', () => {
  const names = new Map([
    [5917, 'DOG_STRAY'],
    [50, 'KING_DRAGON'],
    [200, 'DRAGON_SMALL'],
  ]);
  assert.equal(search(names, 'npc', 'stray dog')[0].id, 5917);
  assert.equal(search(names, 'npc', 'King Black')[0].id, 50);
  assert.equal(search(names, 'npc', 'small dragon')[0].id, 200);
});
test('keep different shapes and equipment variants apart', () => {
  assert.deepEqual(
    variants('loc', 0, {
      models: [
        { type: 10, values: [1, 2] },
        { type: 22, values: [3] },
      ],
    }).map((o) => o.ids),
    [[1, 2], [3]],
  );
  assert.deepEqual(
    variants('item', 0, { baseModelList: [5], maleModels_0: { id: 4 }, maleModels_1: 6 }).map((o) => o.ids),
    [[5], [4, 6]],
  );
  assert.deepEqual(
    variants('npc', 0, { models: [1, -1, 2], headModels: [3] }).map((o) => o.ids),
    [[1, 2], [3]],
  );
});
test('model conversion reflects winding and converts Y-up into Z-up', async () => {
  const source = {
    mesh: () => ({
      meshes: [
        {
          indices: { getX: (i) => i, count: 3 },
          attributes: {
            pos: { getX: (i) => tri[i * 3], getY: (i) => tri[i * 3 + 1], getZ: (i) => tri[i * 3 + 2] },
          },
        },
      ],
    }),
  };
  const model = await resolve(source, 'model', 33);
  assert.deepEqual(model.parts[0].xyz, [0, 0, 0, 0, 0, 1, 1, 0, 0]);
});

test('the worker exports the displayed triangles after smoothing and sheet repair', async (t) => {
  let reply;
  globalThis.self = {
    postMessage: (value) => {
      reply = structuredClone(value);
    },
  };
  t.after(() => {
    delete globalThis.self;
  });
  await import('../ui/work.js');
  const run = async (data) => {
    reply = undefined;
    await self.onmessage({ data });
    assert.ok(reply && !reply.error, reply?.error);
    return reply;
  };
  const parts = [{ ...part, colors: new Uint32Array([0x4455ff]) }];
  for (const preset of ['raw', 'clean', 'solid']) {
    for (const levels of [0, 1, 2]) {
      const preview = await run({ parts, length: 10, preset, levels, wall: 0.5 });
      if (preset === 'solid') {
        assert.equal(preview.open + preview.bad, 0);
        assert.equal(preview.size[2], 0.5);
      } else assert.equal(preview.faces.length, 3 * 4 ** levels);
      const exported = await run({ format: 'stl', mode: 'mono' });
      assert.deepEqual(exported.bytes, stl(preview));
      const colour = await run({ format: '3mf', mode: 'full' });
      const model = (bytes) => unzipSync(bytes)['3D/3dmodel.model'];
      assert.deepEqual(model(colour.bytes), model(threeMF(preview)));
    }
  }
});
