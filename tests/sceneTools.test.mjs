import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync, unzipSync, strFromU8, unzlibSync, deflateSync } from 'fflate';
import { inventoryIcon } from '../src/icon.js';
import { bounded } from '../src/reuse.js';
import { extent, placeBeside, poseParts, transform, visibleGroups } from '../ui/layout.js';
import { threeMF } from '../ui/geometry.js';

function part(group, x = 0) {
  return {
    group,
    visible: true,
    offset: [x, 0, 0],
    factor: 1,
    angle: 0,
    xyz: [-1, -1, 0, 1, 1, 2, -1, 1, 2, 1, -1, 0],
  };
}
test('first companion stands beside a wide figure, with hidden parts kept together', () => {
  const base = part(0);
  base.xyz = [-20, -4, -1, 20, 4, 9];
  base.offset = [12, 81, 4];
  const before = structuredClone(base);
  const a = part(1),
    b = part(1, 2);
  b.visible = false;
  placeBeside([base], [a, b]);
  assert.deepEqual(base, before);
  assert.ok(extent([a]).min[0] > extent([base]).max[0]);
  assert.equal(a.offset[1], 81);
  assert.equal(a.offset[2], 3);
  assert.equal(b.offset[0] - a.offset[0], 2);
});
test('all 32 mixed footprints fit without touching after manual transforms', () => {
  const scene = [];
  for (let i = 0; i < 32; i++) {
    const p = part(i);
    p.angle = i * 11;
    p.factor = 1 + (i % 5);
    placeBeside(scene, [p]);
    const a = extent([p]);
    for (const g of visibleGroups(scene)) {
      const b = extent(g);
      assert.ok([0, 1].some((k) => a.min[k] > b.max[k] || a.max[k] < b.min[k]));
    }
    scene.push(p);
  }
});
test('whole-actor turn and scale preserve relative offsets and enforce scale bounds', () => {
  const a = part(0),
    b = part(0, 2);
  b.offset[2] = 1;
  transform([a, b], [0, 0, 0], 90, 2);
  assert.ok(Math.abs(b.offset[0]) < 1e-8);
  assert.deepEqual(b.offset.slice(1), [4, 2]);
  transform([a, b], [0, 0, 0], 0, 99);
  assert.equal(a.factor, 2);
  assert.equal(b.factor, 2);
});
test('companion samples use original part indices and never retain mutable clip buffers', () => {
  const p = { ...part(2), id: 22, index: 1 };
  const frame = { parts: [null, { id: 22, xyz: p.xyz.slice(), markers: [2] }] };
  poseParts([p], frame, frame);
  frame.parts[1].xyz.fill(17);
  assert.equal(p.xyz[0], -1);
  assert.deepEqual(p.markers, [2]);
  assert.throws(() => poseParts([p], { parts: [] }, frame), /does not match/);
});
test('bounded cache joins simultaneous reads, evicts by byte budget and retries failures', async () => {
  const read = bounded(3, 5, (v) => v.length);
  let n = 0;
  const load = () => {
    n++;
    return 'abc';
  };
  await Promise.all([read(1, load), read(1, load)]);
  assert.equal(n, 1);
  await read(2, load);
  await read(1, load);
  assert.equal(n, 3);
  await assert.rejects(
    read(3, () => {
      throw Error('temporary');
    }),
  );
  assert.equal(await read(3, load), 'abc');
  await read(4, () => 'oversized');
  assert.equal(await read(4, load), 'abc');
});
test('item thumbnail uses inventory yaw, real texture, depth and transparent surroundings', () => {
  const layer = {
    first: 0,
    id: 1,
    wrap: ['repeat', 'repeat'],
    alpha: 'opaque',
    corners: Array(3).fill([1, 1, 1, 1, 0.5, 0.5]).flat(),
  };
  const p = {
    xyz: [0, -1, 1, 0, 1, 1, 0, -1, -1],
    colors: [0xff0000],
    markers: [],
    layers: [layer],
    maps: {
      1: {
        width: 1,
        height: 1,
        pixels: Buffer.from(deflateSync(new Uint8Array([0, 255, 0, 255]))).toString('base64'),
      },
    },
  };
  const pixels = (angles) => inflateSync(Buffer.from(inventoryIcon([p], angles, 32).rgba, 'base64'));
  assert.ok(pixels([0, 0, 0]).every((n) => !n));
  const result = pixels([0, 512, 0]);
  assert.equal(result[3], 0);
  assert.ok(result.some((v, i) => i % 4 === 1 && v > 128));
  assert.ok(result.every((v, i) => i % 4 !== 0 || v === 0));
  p.markers = [0];
  assert.ok(pixels([0, 512, 0]).every((n) => !n));
});
const mesh = {
  verts: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
  faces: [0, 1, 2, 0, 2, 3],
  colors: [0x112233, 0x112233],
};
const packet = {
  uv: [0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0],
  tint: [1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0.5, ...Array(12).fill(1)],
  images: [{ width: 1, height: 1, u: 'wrap', v: 'mirror', data: new Uint8Array([21, 45, 103, 127]) }],
  groups: [
    { start: 0, count: 3, image: 0 },
    { start: 3, count: 3, image: -1 },
  ],
};
test('3MF preserves UV seams, tint, alpha, tiling and plain repairs on one welded mesh', () => {
  const zip = unzipSync(threeMF(mesh, false, packet));
  const xml = strFromU8(zip['3D/3dmodel.model']);
  assert.equal((xml.match(/<vertex /g) ?? []).length, 4);
  assert.match(xml, /tilestyleu="wrap" tilestylev="mirror"/);
  assert.match(xml, /color="#0000FF80"/);
  assert.match(xml, /tex2coord u="0" v="1"/);
  assert.match(xml, /pids="2 4" blendmethods="multiply"/);
  assert.match(xml, /v3="2" pid="5" p1="0" p2="1" p3="2"/);
  assert.match(xml, /v3="3" pid="2" p1="3" p2="3" p3="3"/);
  assert.match(strFromU8(zip['3D/_rels/3dmodel.model.rels']), /Textures\/texture-1.png/);
  const png = zip['3D/Textures/texture-1.png'];
  assert.deepEqual([...unzlibSync(png.slice(41, -16))], [0, 21, 45, 103, 127]);
});
test('3MF texture export is opt-in and rejects invalid topology and filament templates', () => {
  assert.equal(Object.keys(unzipSync(threeMF(mesh))).length, 3);
  assert.throws(() => threeMF(mesh, false, { ...packet, uv: [] }), /lengths/);
  assert.throws(() => threeMF(mesh, false, { ...packet, groups: [] }), /missing/);
  assert.throws(() => threeMF(mesh, true, packet), /either/);
});
