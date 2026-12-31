import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync, unzipSync, strFromU8, unzlibSync, deflateSync } from 'fflate';
import { inventoryIcon } from '../src/icon.js';
import { bounded } from '../src/reuse.js';
import {
  extent,
  placeBeside,
  poseParts,
  transform,
  visibleGroups,
  orientation,
  partMatrix,
  partInPreview,
  setRotation,
} from '../ui/layout.js';
import { studioMapping } from '../ui/framing.js';
import { Vector3 } from 'three';
import { movingBody } from '../ui/motionPreview.js';
import { arrange, bounds, threeMF } from '../ui/geometry.js';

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
test('three-axis placement rotates the whole actor, including hidden parts, about one fixed point', () => {
  const a = part(1),
    b = part(1, 4);
  b.visible = false;
  b.angle = 20;
  const pivot = [2, 0, 1];
  const sample = new Vector3(1, 2, -3);
  const local = sample.clone().applyMatrix4(partMatrix(b));
  const delta = orientation({ pitch: 39, roll: -44, angle: 71 });
  transform([a, b], pivot, delta);
  const expected = local
    .clone()
    .sub(new Vector3(...pivot))
    .applyQuaternion(delta)
    .add(new Vector3(...pivot));
  assert.ok(sample.clone().applyMatrix4(partMatrix(b)).distanceTo(expected) < 1e-8);
  assert.ok(orientation(a).angleTo(delta) < 1e-7);
  transform([a, b], pivot, delta.clone().invert());
  assert.ok(sample.applyMatrix4(partMatrix(b)).distanceTo(local) < 1e-8);
  setRotation([a, b], pivot, 'roll', 90);
  setRotation([a, b], pivot, 'pitch', 135);
  assert.equal(a.roll, 90);
  assert.equal(a.pitch, 135);
  assert.ok(orientation(a).angleTo(orientation(b)) > 0.3);
});
test('tilted preview, placement bounds and export share the same fitted coordinates', () => {
  const a = part(0);
  Object.assign(a, {
    pitch: 32,
    roll: -22,
    angle: 48,
    factor: 1.75,
    colors: [0xffffff],
    xyz: [-1, 2, 4, 0, 6, 0, 4, 5, 12],
  });
  const group = [a],
    print = arrange(group, 120);
  const box = extent(group);
  assert.ok(Math.abs(Math.max(...bounds(print).size) - 120) < 1e-5);
  const live = movingBody(group, 120, true, false, false, false);
  const vertices = live.mesh.geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const point = new Vector3().fromBufferAttribute(vertices, i);
    assert.ok(
      point
        .clone()
        .sub(new Vector3(...box.pivot))
        .multiplyScalar(120 / Math.max(...box.size))
        .distanceTo(new Vector3().fromArray(print, 3 * i)) < 1e-4,
    );
    assert.ok(
      point
        .multiply(live.mesh.scale)
        .add(live.mesh.position)
        .distanceTo(new Vector3().fromArray(print, 3 * i)) < 1e-4,
    );
  }
  live.dispose();
});

test('the studio camera maps to the refitted print after a change of extent and base height', () => {
  const eye = new Vector3(12, -623, 320);
  const before = studioMapping(
    { min: [20, -100, 0], size: [1200, 600, 300] },
    { min: [-60, -30, 6], size: [120, 60, 30] },
  );
  const world = before.intoScene(eye);
  assert.ok(before.intoPrint(world).distanceTo(eye) < 1e-8);
  const after = studioMapping(
    { min: [-100, -100, 40], size: [600, 600, 400] },
    { min: [-60, -60, 8], size: [120, 120, 80] },
  );
  assert.ok(after.intoScene(after.intoPrint(world)).distanceTo(world) < 1e-8);
  assert.deepEqual(after.intoPrint(new Vector3(200, 200, 40)).toArray(), [0, 0, 8]);
});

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

test('assembly highlights follow posed duplicate IDs through smoothing fits and a shifted base', () => {
  const actors = [
    { ...part(0, -5), id: 11 },
    { ...part(1, 7), id: 11, pitch: 25, roll: 60, factor: 0.72 },
    { ...part(2, 50), visible: false },
  ];
  let from;
  const xyz = arrange(actors, 90, (_, box) => (from = box));
  const placed = xyz.map((v, i) => v * 0.94 + [4, -2, 7][i % 3]);
  const to = bounds(placed);
  const actor = actors[1];
  const matrix = partInPreview(actor, from, to);
  for (let i = 0; i < actor.xyz.length; i += 3) {
    const p = new Vector3().fromArray(actor.xyz, i).applyMatrix4(matrix);
    assert.ok(p.distanceTo(new Vector3().fromArray(placed, i + actors[0].xyz.length)) < 1e-5);
  }
});
