import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry } from 'three';
import { inspect, bounds } from '../ui/geometry.js';
import { subdivide } from '../ui/smooth.js';
import { repair } from '../ui/repair.js';
import { crosses } from '../ui/intersections.js';

const blue = 0x456789,
  red = 0xcc3311;
function box(x = 0) {
  return new BoxGeometry(10, 8, 6).translate(x, 0, 3).toNonIndexed().attributes.position.array;
}
function coloured(tri) {
  return inspect(
    tri,
    true,
    Array.from({ length: tri.length / 9 }, (_, i) => (i % 2 ? blue : red)),
  );
}
test('direct repair preserves a closed part and its sharp corners without inflating the surface', async () => {
  const src = coloured(box());
  for (const thickness of [0.4, 1.6]) {
    const m = await repair(src, 10, thickness);
    assert.deepEqual(bounds(m.verts).size, [10, 8, 6]);
    assert.equal(m.open + m.bad, 0);
    assert.equal(m.shells, 1);
    assert.deepEqual(new Set(m.colors), new Set([red, blue]));
    assert.equal(crosses(m), false);
    assert.equal(m.faces.length, 36);
  }
});
test('direct repair caps a hole, fuses overlaps and leaves a narrow gap open', async () => {
  const cap = await repair(coloured(box().slice(9)), 10, 0.8);
  assert.equal(cap.open + cap.bad, 0);
  assert.deepEqual(bounds(cap.verts).size, [10, 8, 6]);
  for (const x of [9.5, 10.3]) {
    const m = await repair(coloured([...box(), ...box(x)]), 10 + x, 0.8);
    assert.equal(m.open + m.bad, 0);
    assert.equal(m.shells, x < 10 ? 1 : 2);
  }
});
test('sheet thickness is measured in millimetres', async () => {
  const sheet = coloured([0, 0, 0, 30, 0, 0, 0, 20, 0]);
  const m = await repair(sheet, 30, 0.8);
  assert.equal(m.open + m.bad, 0);
  assert.equal(m.shells, 1);
  assert.ok(Math.abs(bounds(m.verts).size[2] - 0.8) < 1e-5);
  assert.deepEqual(new Set(m.colors), new Set([red]));
  await assert.rejects(repair(sheet, 30, 0), /thickness/);
});
test('paired wing surfaces fuse with only the source gap added to the sheet target', async () => {
  const mesh = coloured([0, 0, 0, 40, 0, 0, 0, 25, 0, 0, 0, 0.05, 0, 25, 0.05, 40, 0, 0.05]);
  for (const wall of [0.5, 0.8]) {
    const m = await repair(mesh, 40, wall);
    assert.equal(m.open + m.bad, 0);
    assert.equal(m.shells, 1);
    assert.ok(Math.abs(bounds(m.verts).size[2] - (wall + 0.05)) < 1e-5);
  }
});
test('subdivision keeps hard edges and face colours', () => {
  const src = coloured(box());
  const saved = src.verts.slice();
  for (const levels of [1, 2]) {
    const m = subdivide(src, levels, 10);
    assert.deepEqual(src.verts, saved);
    assert.equal(m.faces.length, src.faces.length * 4 ** levels);
    assert.equal(m.colors.length, m.faces.length / 3);
    assert.ok(m.colors.every((c, i) => c === src.colors[Math.floor(i / 4 ** levels)]));
    assert.deepEqual(bounds(m.verts).size, [10, 8, 6]);
    const welded = inspect(Array.from(m.faces, (i) => Array.from(m.verts.slice(3 * i, 3 * i + 3))).flat());
    assert.equal(welded.open + welded.bad, 0);
  }
});
test('print smoothing changes curved geometry while keeping original corners', () => {
  const roof = coloured([
    -1, -0.5, 0, 0, -0.5, 0.4, 0, 0.5, 0.4, -1, -0.5, 0, 0, 0.5, 0.4, -1, 0.5, 0, 0, -0.5, 0.4, 1, -0.5, 0,
    1, 0.5, 0, 0, -0.5, 0.4, 1, 0.5, 0, 0, 0.5, 0.4,
  ]);
  const m = subdivide(roof, 1, 2);
  assert.equal(m.open, roof.open * 2);
  assert.deepEqual(m.verts.slice(0, roof.verts.length), roof.verts);
  assert.ok(m.verts.some((x, i) => i % 3 === 2 && x > 0.2 && x < 0.39));
  assert.throws(() => subdivide(roof, 4, 2));
});
test('crossing warning distinguishes a piercing triangle from a shared edge', () => {
  const tri = [0, 0, 0, 4, 0, 0, 0, 4, 0];
  assert.equal(crosses(coloured([...tri, 1, 1, -1, 1, 1, 1, 5, 5, 0])), true);
  assert.equal(crosses(coloured([...tri, 4, 0, 0, 0, 0, 0, 0, 0, 3])), false);
});
