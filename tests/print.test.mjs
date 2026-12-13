import test from 'node:test';
import assert from 'node:assert/strict';
import { addBase, footprint } from '../ui/base.js';
import { inspect, bounds } from '../ui/geometry.js';
import { repair } from '../ui/repair.js';
import { paintSurface, PaintLayer, meshKey } from '../ui/strokes.js';

const tri = [0, 0, 0, 10, 0, 0, 0, 10, 0];
const red = 0xff0000,
  blue = 0x0000ff;

test('repair gives a slanted sheet a 0.5 mm wall along its normal', async () => {
  const soup = [0, 0, 0, 15, 2, 2, 0, 12, 4, 0, 12, 4, 15, 2, 2, 15, 14, 6];
  const m = await repair(inspect(soup, true, [red, blue]), 15, 0.5);
  assert.equal(m.open + m.bad, 0);
  assert.equal(m.shells, 1);
  const projected = [];
  // Dot the points with the unit normal to both source triangles.
  for (let i = 0; i < m.verts.length; i += 3) {
    const [x, y, z] = m.verts.subarray(i, i + 3);
    projected.push((-16 * x - 60 * y + 180 * z) / Math.hypot(16, 60, 180));
  }
  assert.ok(Math.abs(Math.max(...projected) - Math.min(...projected) - 0.5) < 0.002);
  assert.deepEqual(new Set(m.colors), new Set([red, blue]));
});

test('footprint ignores raised parts and contains all near-bed corners', () => {
  const v = [-2, -1, 0, 4, -1, 0, -2, 3, 0, 4, 3, 0, 99, 80, 40];
  const { a, b, x, y } = footprint(v, 'oval', 3, 1);
  assert.equal(x, 1);
  assert.equal(y, 1);
  assert.ok(a < 10 && b < a);
  for (let i = 0; i < 12; i += 3) assert.ok(Math.hypot((v[i] - x) / a, (v[i + 1] - y) / b) < 1);
});

for (const shape of ['round', 'oval', 'rectangle'])
  test(shape + ' base fuses with body, retaining both colours and a flat floor', async () => {
    const body = await repair(inspect([0, 0, 0, 10, 0, 0, 0, 0, 10], true, [blue]), 10, 0.5);
    const settings = { shape, color: red, margin: 4, height: 3, embed: 1 };
    const m = await addBase(body, settings);
    const before = bounds(body.verts),
      after = bounds(m.verts);
    assert.equal(after.min[2], 0);
    assert.ok(Math.abs(after.max[2] - before.max[2] - 2) < 1e-5);
    assert.equal(m.bad + m.open, 0);
    assert.equal(m.shells, 1);
    assert.deepEqual(new Set(m.colors), new Set([red, blue]));
    assert.ok(m.verts.filter((z, i) => i % 3 === 2 && z === 0).length >= 4);
    await assert.rejects(addBase(body, { ...settings, embed: 3 }), /Embed/);
  });

test('brush and fill cross shared edges only and respect radius and region', () => {
  const m = inspect([
    ...tri,
    10,
    0,
    0,
    10,
    10,
    0,
    0,
    10,
    0,
    ...tri.map((n, i) => (i % 3 === 2 ? n + 0.001 : n)),
  ]);
  const visit = paintSurface(m);
  const run = (r, fill) => {
    const hits = [];
    visit(0, { x: 2, y: 2, z: 0 }, r, fill, (i) => hits.push(i));
    return hits;
  };
  assert.deepEqual(run(1), [0]);
  assert.deepEqual(run(20), [0, 1]);
  assert.deepEqual(
    run(0, (i) => i === 0),
    [0],
  );
  assert.deepEqual(
    run(0, () => true),
    [0, 1],
  );
  assert.notEqual(meshKey(m), meshKey({ ...m, verts: m.verts.map((n) => n * 2) }));
});

test('paint undo, redo, erase, slot remapping and clear never change source colours', () => {
  const l = new PaintLayer(2),
    src = new Uint32Array([blue, blue]);
  l.begin();
  l.set(0, 1);
  l.set(0, 0);
  l.finish();
  assert.deepEqual([...l.apply(src, [red, blue])], [red, blue]);
  assert.deepEqual([...l.apply(src, null)], [0, blue]);
  l.swap('undo', 'redo');
  assert.equal(l.count, 0);
  l.swap('redo', 'undo');
  assert.equal(l.count, 1);
  l.clear();
  assert.equal(l.count, 0);
  l.swap('undo', 'redo');
  l.begin();
  l.set(0, -1);
  l.finish();
  assert.equal(l.count, 0);
  assert.equal(l.redo.length, 0);
  assert.deepEqual([...src], [blue, blue]);
});
