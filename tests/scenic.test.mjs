import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, IcosahedronGeometry } from 'three';
import { inspect, bounds } from '../ui/geometry.js';
import { crossings } from '../ui/intersections.js';
import { addBase, getKernel } from '../ui/base.js';
import { letterOutlines } from '../scripts/lettering.mjs';
import { terrain, nameDeck, vectorLabel } from '../ui/terrain.js';
import { measurements, changes } from '../ui/compare.js';
import { subdivide } from '../ui/smooth.js';
import { paintSlots, printPalette } from '../ui/palette.js';

function mesh(shape) {
  const v = shape.toNonIndexed().attributes.position.array;
  return inspect(v, true, new Uint32Array(v.length / 9).fill(0x151515));
}
const block = mesh(new BoxGeometry(4, 4, 10).translate(0, 0, 5));
const options = {
  shape: 'round',
  border: false,
  margin: 4,
  height: 3,
  embed: 0.55,
  color: 0x555555,
  detail: 0xb6772a,
  surface: 'lava',
  wrap: true,
  seed: 3,
};

test('scenic surfaces wrap printable walls with a flat floor and retain both paints', async () => {
  for (const surface of ['rock', 'sand', 'cobbles', 'grass', 'dungeon', 'timber', 'lava', 'temple']) {
    const base = await addBase(block, { ...options, surface });
    assert.equal(base.shells, 1);
    assert.equal(base.open + base.bad, 0);
    assert.equal(bounds(base.verts).min[2], 0);
    assert.deepEqual(new Set(base.colors), new Set([options.color, options.detail, block.colors[0]]));
    const scan = crossings(base);
    assert.ok(scan.complete && !scan.pairs.length, surface);
    const widths = [];
    for (let i = 0; i < base.verts.length; i += 3)
      if (base.verts[i + 2] > 0.5 && base.verts[i + 2] < 2)
        widths.push(Math.hypot(base.verts[i], base.verts[i + 1]));
    assert.ok(Math.max(...widths) - Math.min(...widths) > 0.1, surface);
  }
});
test('shuffle is repeatable and preserves the outline on narrow and rectangular bases', async () => {
  for (const shape of ['oval', 'rectangle']) {
    const o = { ...options, shape, height: 1, border: true };
    const a = await addBase(block, o),
      b = await addBase(block, o),
      c = await addBase(block, { ...o, seed: 8 });
    assert.deepEqual(a.verts, b.verts);
    assert.deepEqual(a.colors, b.colors);
    assert.notDeepEqual(a.verts, c.verts);
    assert.deepEqual(a.baseSize, c.baseSize);
    assert.equal(crossings(a).pairs.length, 0);
  }
});
test('Loop and Taubin preserve creases, face provenance and print size', () => {
  const round = new IcosahedronGeometry(10, 1).attributes.position.array;
  const body = inspect(
    round,
    true,
    Uint32Array.from({ length: round.length / 9 }, (_, i) => i),
  );
  const length = Math.max(...bounds(body.verts).size);
  for (const method of ['loop', 'taubin']) {
    const runs = method === 'loop' ? 16 : 1;
    const result = subdivide(body, 2, length, method);
    assert.equal(result.faces.length, body.faces.length * runs);
    assert.ok(result.colors.every((v, i) => v === Math.floor(i / runs)));
    assert.ok(result.verts.every(Number.isFinite));
    assert.ok(Math.abs(Math.max(...bounds(result.verts).size) - length) < 0.0001);
    assert.equal(crossings(result).pairs.length, 0);
    const box = subdivide(block, 1, 10, method);
    assert.deepEqual(box.verts.slice(0, block.verts.length), block.verts);
  }
  const dent = { ...body, verts: body.verts.slice() };
  dent.verts[0] += 1.5;
  assert.notDeepEqual(subdivide(dent, 1, length, 'taubin').verts, subdivide(dent, 2, length, 'taubin').verts);
});
test('protected source colours survive palette reduction and patch merging', () => {
  const tiny = inspect(
    [0, 0, 0, 1, 0, 0, 0.4, 0.05, 0, 1, 0, 0, 0, 0, 0, 0, -12, 0, 0, 0, 0, 0, -12, 0, -10, 0, 0],
    false,
    [0xaced00, 0x444444, 0xffffff],
  );
  const { slots, palette } = printPalette(tiny, 2, 1, [0xaced00]);
  assert.equal(paintSlots(slots, palette)[0], 0xaced00);
  assert.equal(palette.length, 2);
});
test('comparison metrics count volume in cubic centimetres and within-layer switches', () => {
  assert.equal(measurements(block).volume, 0.16);
  assert.equal(measurements({ ...block, open: 2 }).volume, null);
  const colors = Uint32Array.from(block.colors, (_, i) => (i < 2 ? 1 : 2));
  assert.equal(changes(block, colors, 0.2), 50);
  assert.equal(changes(block, block.colors, 0.2), 0);
});

test('wrapped nameplate and body share one shell with a controlled contact height', async () => {
  const accent = 0xebc47a;
  const label = {
    width: 112,
    height: 54,
    spans: [
      [
        [4, -54],
        [108, -54],
        [108, 0],
        [4, 0],
      ],
    ],
  };
  for (const shape of ['round', 'oval', 'rectangle']) {
    const base = await addBase(block, { ...options, shape, label, accent, embed: undefined });
    assert.equal(base.shells, 1);
    assert.equal(base.open + base.bad, 0);
    assert.deepEqual(new Set(base.colors), new Set([options.color, options.detail, accent, block.colors[0]]));
    const scan = crossings(base);
    assert.ok(scan.complete && !scan.pairs.length, shape + ' crossings ' + scan.pairs.length);
    const [x, y, z] = base.translation;
    assert.ok(Math.abs(z - 3.7) < 1e-5);
    assert.ok(Math.abs(bounds(base.verts).max[2] - 10 - z) < 1e-5);
    // The undisturbed source in the wipe should coincide with the body,
    // with just 0.12 mm concealed by the flattened terrain at the joint.
    const bottom = [];
    base.colors.forEach((c, i) => {
      if (c !== block.colors[0]) return;
      for (const index of base.faces.slice(3 * i, 3 * i + 3)) {
        const k = index * 3;
        assert.ok(Math.abs(base.verts[k] - x) <= 2.001 && Math.abs(base.verts[k + 1] - y) <= 2.001);
        bottom.push(base.verts[k + 2] - z);
      }
    });
    assert.ok(Math.abs(Math.min(...bottom) - 0.12) < 0.001);
  }
});

test('large curved shoulders keep all top faces pointing upwards', async () => {
  const kernel = await getKernel();
  const dims = { ...options, x: 0, y: 0, a: 43.45, b: 43.45, seed: 1 };
  dims.deck = nameDeck({ width: 191, height: 39 }, dims);
  const base = terrain(kernel, (value) => value, dims);
  try {
    const { triVerts: indices, vertProperties: v } = base.getMesh();
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3,
        b = indices[i + 1] * 3,
        c = indices[i + 2] * 3;
      if (Math.min(v[a + 2], v[b + 2], v[c + 2]) < dims.height) continue;
      assert.ok(
        (v[b] - v[a]) * (v[c + 1] - v[a + 1]) > (v[c] - v[a]) * (v[b + 1] - v[a + 1]),
        'folded face ' + i / 3,
      );
    }
  } finally {
    base.delete();
  }
});

test('smooth lettering uses real curved outlines with open counters and fuses with the deck', async () => {
  const glyphs = letterOutlines();
  const label = vectorLabel('O8', glyphs);
  assert.equal(label.spans.length, 5);
  assert.ok(label.spans[0].some(([x, y], i, path) => i && x !== path[i - 1][0] && y !== path[i - 1][1]));
  assert.deepEqual(vectorLabel('Rene\u0301', glyphs), vectorLabel('René', glyphs));
  const kernel = await getKernel();
  const section = new kernel.CrossSection(label.spans);
  try {
    assert.equal(section.numContour(), 5);
  } finally {
    section.delete();
  }
  const base = await addBase(block, { ...options, label, accent: 0xbbaa33 });
  assert.equal(base.open + base.bad, 0);
  assert.equal(base.shells, 1);
  assert.ok(base.colors.includes(0xbbaa33));
});
