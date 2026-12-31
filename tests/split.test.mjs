import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry } from 'three';
import { unzipSync, strFromU8 } from 'fflate';
import { inspect, bounds } from '../ui/geometry.js';
import { crosses } from '../ui/intersections.js';
import { planSplit, previewSplit, exportSplit } from '../ui/split.js';
import { testGaps, toleranceTest } from '../ui/connectors.js';
import { SplitSession } from '../ui/splitSession.js';

const box = (n = 32) => inspect(new BoxGeometry(n, n, n).toNonIndexed().attributes.position.array);
const mesh = box(),
  colors = Uint32Array.from({ length: 12 }, (_, i) => 0x113300 + i),
  profile = { wall: 0.5 };
const options = { axis: 2, t: 0.5, type: 'keyed', diameter: 4, depth: 3, clearance: 0.18, extra: 0.27 };
function decode(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  assert.equal(bytes.length, 84 + 50 * count);
  return inspect(
    Float32Array.from({ length: count * 9 }, (_, i) =>
      view.getFloat32(96 + 50 * Math.floor(i / 9) + 4 * (i % 9), true),
    ),
  );
}
function closed(m, n = 1) {
  assert.equal(m.open + m.bad, 0);
  assert.equal(m.shells, n);
  assert.equal(crosses(m), false);
}
function ring(m, z) {
  const points = [];
  for (let i = 0; i < m.verts.length; i += 3)
    if (Math.abs(m.verts[i + 2] - z) < 1e-4) points.push(m.verts.slice(i, i + 3));
  assert.ok(points.length > 12);
  return bounds(points.flatMap((p) => [...p]));
}

test('D plug and socket match on the arc, flat and blind end, including asymmetric position', async () => {
  const [cut] = await planSplit(mesh, colors, profile, [], { ...options, t: 0.375 });
  assert.equal(cut.at, -4);
  assert.equal(cut.area, 1024);
  assert.equal(cut.seam, 128);
  const peg = ring(cut.pair[0], cut.at + cut.sign * 3),
    hole = ring(cut.pair[1], cut.at + cut.sign * 3.27);
  assert.ok(Math.abs(peg.max[0] - 0.9) < 1e-5);
  for (const key of ['min', 'max'])
    for (const i of [0, 1]) assert.ok(Math.abs(Math.abs(hole[key][i] - peg[key][i]) - 0.18) < 1e-4);
  for (const piece of cut.pair) closed(piece);
  assert.deepEqual(previewSplit(cut, true).size, [32, 32, 32]);
});

test('dowel is a separate, full-length part. All three axes retain scale and face colours', async () => {
  for (let axis = 0; axis < 3; axis++) {
    const [cut] = await planSplit(mesh, colors, profile, [], { ...options, axis, type: 'dowel' });
    const files = unzipSync(exportSplit(cut, colors, 'stl'));
    assert.equal(Object.keys(files).length, 3);
    const pin = decode(files['dowel-1.stl']);
    assert.equal(bounds(pin.verts).size[axis], 6);
    for (const bytes of Object.values(files)) closed(decode(bytes));
    const paint = unzipSync(exportSplit(cut, colors, '3mf'));
    for (const bytes of Object.values(paint)) {
      const xml = strFromU8(unzipSync(bytes)['3D/3dmodel.model']);
      assert.match(xml, /unit="millimeter"/);
      assert.match(xml, /#11330/);
      assert.doesNotMatch(xml, /#000000/);
    }
  }
});

test('do not silently shrink requested connectors, break walls or cut an existing joint', async () => {
  await assert.rejects(planSplit(box(5), colors, profile, [], options), /No safe/);
  const [plain] = await planSplit(box(5), colors, profile, [], { ...options, type: 'plain' });
  assert.equal(plain.diameter, 0);
  await assert.rejects(planSplit(mesh, colors, profile, [], { ...options, clearance: -0.1 }), /dimensions/);
  const session = new SplitSession();
  const run = (data) => session.request(mesh, colors, profile, [], { plan: 0, ...data });
  const first = await run({ action: 'start', options });
  await assert.rejects(run({ action: 'again', piece: 0, options: { ...options, axis: 0 } }), /No safe/);
  assert.equal(session.current.pair.length, 2);
  const next = await run({ action: 'again', piece: 1, options: { ...options, type: 'dowel', t: 0.6 } });
  assert.equal(next.sizes.length, 3);
  assert.equal(Object.keys(unzipSync(exportSplit(session.current, colors, 'stl'))).length, 4);
  const undo = await run({ action: 'undo' });
  assert.deepEqual(undo.preview.verts, first.preview.verts);
});

test('the tolerance strip has five labelled sockets, matching samples and a flat floor', async () => {
  assert.deepEqual(testGaps(0.2), [0.1, 0.15, 0.2, 0.25, 0.3]);
  assert.deepEqual(testGaps(0), [0, 0.05, 0.1, 0.15, 0.2]);
  assert.deepEqual(testGaps(1), [0.8, 0.85, 0.9, 0.95, 1]);
  for (const type of ['keyed', 'round', 'dowel']) {
    const strip = decode(await toleranceTest({ ...options, type }));
    closed(strip, 2);
    assert.equal(bounds(strip.verts).min[2], 0);
    for (const [i, gap] of testGaps(0.18).entries()) {
      const x = 13 * (i + 0.5);
      const points = [];
      for (let j = 0; j < strip.verts.length; j += 3) {
        const [u, v, z] = strip.verts.subarray(j, j + 3);
        if (z === 2 && Math.abs(u - x) < 5 && v > 7) points.push(Math.hypot(u - x, v - 12.5));
      }
      assert.ok(Math.abs(Math.max(...points) - (2 + gap)) < 1e-4);
    }
  }
});

test('automatic connector edits match a fresh solve and only reuse the unchanged target', async () => {
  const session = new SplitSession();
  const parts = [];
  const automatic = { ...options, axis: undefined, t: undefined };
  await session.request(mesh, colors, profile, parts, { action: 'start', options: automatic });
  const edited = { ...automatic, clearance: 0.25 };
  const second = await session.request(mesh, colors, profile, parts, { action: 'edit', options: edited });
  const fresh = new SplitSession();
  assert.deepEqual(
    second,
    await fresh.request(mesh, colors, profile, parts, { action: 'start', options: edited }),
  );
  assert.deepEqual(session.plans, fresh.plans);
  const other = box(25);
  assert.deepEqual(
    await session.request(other, colors, profile, parts, { action: 'start', options: edited }),
    await new SplitSession().request(other, colors, profile, parts, { action: 'start', options: edited }),
  );
});
