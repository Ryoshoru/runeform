import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import { BufferAttribute } from 'three';
import { paintMesh } from '../src/paint.js';
import { inspect, threeMF, withoutMarkers } from '../ui/geometry.js';
import { solidify } from '../ui/solid.js';
import { paintSlots, printPalette, separate } from '../ui/palette.js';

const red = 0xff0000,
  blue = 0x0000ff;
const triangle = [0, 0, 0, 10, 0, 0, 0, 10, 0];
const other = [10, 0, 0, 0, 10, 0, 10, 10, 0];
const mesh = {
  indices: new BufferAttribute(new Uint16Array([0, 1, 2]), 1),
  attributes: {
    color: new BufferAttribute(new Uint8Array(Array(3).fill([255, 0, 0, 0]).flat()), 4, true),
    texuvs: new BufferAttribute(new Float32Array([1.25, 0, 1.25, 0, 1.25, 0]), 2),
  },
};
test('definition overrides and mirrored / repeated diffuse sampling', () => {
  const colors = [],
    samples = [],
    markers = [];
  paintMesh(mesh, null, null, new Map([[red, [0, 0, 255]]]), colors, samples, markers);
  const image = { width: 2, height: 1, data: [255, 0, 0, 255, 0, 0, 255, 255] };
  for (const mode of ['mirror', 'repeat', 'clamp']) {
    const mat = { baseColorFraction: 1, baseColor: [1, 1, 1], texmodes: mode, texmodet: mode };
    paintMesh(mesh, mat, image, new Map(), colors, samples, markers);
  }
  assert.deepEqual(colors, [blue, blue, red, blue]);
  assert.deepEqual(
    samples,
    colors.flatMap((c) => Array(4).fill(c)),
  );
  assert.deepEqual(markers, [0, 1, 2, 3]);
});
test('hidden and duplicate faces cannot shift subsequent colour assignments', () => {
  const part = {
    visible: true,
    markers: [1],
    xyz: new Float32Array([...triangle, ...triangle, ...triangle, ...other]),
    colors: new Uint32Array([red, 0, 1, blue]),
    samples: Uint32Array.from({ length: 16 }, (_, i) => i),
  };
  const filtered = withoutMarkers(part);
  const m = inspect(filtered.xyz, true, filtered.colors);
  assert.deepEqual([...m.colors], [red, blue]);
  assert.deepEqual([...filtered.samples], [0, 1, 2, 3, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.equal(m.removed, 1);
});
test('paint follows separated shells through thickening and filling, including black', () => {
  const xyz = [...triangle, ...triangle.map((n, i) => n + (i % 3 === 0 ? 30 : 0))];
  const paint = { samples: [0, 0, 0, 0, blue, blue, blue, blue], colors: [] };
  const out = solidify(xyz, 48, 2, paint);
  assert.equal(paint.colors.length, out.length / 9);
  assert.equal(new Set(paint.colors).size, 2);
  for (let i = 0; i < paint.colors.length; i++) assert.equal(paint.colors[i], out[i * 9] < 0 ? 0 : blue);
  const m = inspect(out, false, paint.colors);
  assert.equal(m.open + m.bad, 0);
  assert.equal(m.shells, 2);
});
test('palette is deterministic, area weighted and can remap an entire group', () => {
  const soup = [
    ...triangle,
    ...other,
    ...Array(20)
      .fill(triangle.map((n) => n * 0.001))
      .flat(),
  ];
  const m = inspect(soup, false, [red, 0xfe0000, ...Array(20).fill(blue)]);
  const s = separate(m, 2);
  assert.deepEqual(separate(m, 2), s);
  assert.equal(s.palette.length, 2);
  assert.deepEqual([...paintSlots(s.slots, [42, 71])], [42, 42, ...Array(20).fill(71)]);
  assert.throws(() => separate(m, 10));
});
test('tiny patches merge along an edge but disconnected details survive', () => {
  const m = inspect(
    [...triangle, 10, 0, 0, 0, 0, 0, 2, -0.01, 0, ...triangle.map((n) => n * 0.001 + 20)],
    false,
    [red, blue, blue],
  );
  for (const [threshold, expected] of [
    [0, [red, blue, blue]],
    [0.25, [red, red, blue]],
  ]) {
    const { palette, slots } = printPalette(m, 2, threshold);
    assert.deepEqual([...paintSlots(slots, palette)], expected);
  }
});
test('3MF uses a welded mesh and indexed per-face sRGB properties', () => {
  const m = inspect([...triangle, ...other], false, [blue, red]);
  const xml = strFromU8(unzipSync(threeMF(m))['3D/3dmodel.model']);
  assert.equal(xml.match(/<vertex /g).length, 4);
  assert.match(xml, /<m:colorgroup id="2"><m:color color="#0000FF"\/><m:color color="#FF0000"\/>/);
  for (const i of [0, 1]) assert.ok(xml.includes(`pid="2" p1="${i}" p2="${i}" p3="${i}"`));
  assert.doesNotMatch(
    strFromU8(unzipSync(threeMF({ ...m, colors: null }))['3D/3dmodel.model']),
    /colorgroup|pid=/,
  );
});
