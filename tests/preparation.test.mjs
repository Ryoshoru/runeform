import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { deflateSync } from 'fflate';
import { bounds, inspect, stl } from '../ui/geometry.js';
import { fixCrossings, reinforce, triangles, walls } from '../ui/analysis.js';
import { crossings, spatial } from '../ui/intersections.js';
import { hollow, resinChecks, cupCheck } from '../ui/resin.js';
import { diagnose } from '../ui/diagnostics.js';
import { textureGeometry } from '../ui/textures.js';

const color = 0xab12ff;
function box(x = 20, y = 14, z = 12, bottom = 0) {
  return new BoxGeometry(x, y, z).translate(0, 0, bottom + z / 2).toNonIndexed().attributes.position.array;
}
const solid = (xyz) => inspect(xyz, true, new Uint32Array(xyz.length / 9).fill(color));

test('wall scan samples thickness, marks lone surfaces uncertain and never paints the export', async () => {
  const slab = solid(box(20, 14, 0.32));
  const saved = stl(slab);
  const a = await diagnose(slab, 'walls', 0.45);
  assert.equal(a.thin, 4);
  assert.equal(a.unknown, 0);
  assert.equal(a.colors.length, 12);
  assert.equal((await walls(slab, 0.22)).thin, 0);
  assert.equal((await walls(solid([0, 0, 0, 1, 0, 0, 0, 1, 0]), 0.45)).unknown, 1);
  assert.deepEqual(stl(slab), saved);
});

test('local reinforcement thickens only deficient walls and can be reverted from the original mesh', async () => {
  const src = solid(box(20, 14, 0.32));
  const before = src.verts.slice();
  const r = await reinforce(src, 0.45);
  assert.equal(r.moved, 8);
  assert.equal(r.translated, true, 'Re-grounding must invalidate the pre-translation wall report');
  assert.ok(Math.abs(bounds(r.mesh.verts).size[2] - 0.45) < 1e-5);
  assert.equal(bounds(r.mesh.verts).min[2], 0);
  assert.equal((await walls(r.mesh, 0.45)).thin, 0);
  assert.deepEqual(src.verts, before);
  assert.deepEqual(src.colors, r.mesh.colors);
  assert.deepEqual(src.faces, r.mesh.faces);
  assert.equal((await reinforce(solid(box()), 0.45)).moved, 0);
});

test('a thin tip sharing vertices with a thick wall cannot push the wall out', async () => {
  const xyz = new BoxGeometry(12, 6, 1, 6).translate(0, 0, 0.5).toNonIndexed().attributes.position.array;
  for (let i = 0; i < xyz.length; i += 3)
    if (xyz[i + 2]) xyz[i + 2] = xyz[i] < 0 ? 1.6 : 0.32;
  const mesh = solid(xyz);
  const { values } = await walls(mesh, 0.7);
  const { normals } = triangles(mesh);
  const { mesh: result, moved } = await reinforce(mesh, 0.7);
  assert.ok(moved > 0);
  // Subtract the uniform translation that puts the lowest point on the bed.
  const anchor = mesh.verts.indexOf(-6) + 2;
  const shift = result.verts[anchor] - mesh.verts[anchor];
  const delta = new Vector3();
  for (let i = 0; i < values.length; i++) {
    if (values[i] < 0.7) continue;
    for (let k = 3 * i; k < 3 * i + 3; k++) {
      const offset = mesh.faces[k] * 3;
      delta.fromArray(result.verts, offset).sub(new Vector3().fromArray(mesh.verts, offset));
      delta.z -= shift;
      assert.ok(Math.abs(delta.dot(normals[i])) < 0.0001);
    }
  }
});

test('shallow crossings can be repaired while preserving a remote part and all colour IDs', () => {
  const src = solid([0, 0, 0, 5, 0, 0, 0, 5, 0, 1, 1, -0.01, 1, 2, 1, 2, 1, 1, ...box(20, 14, 2, -4)]);
  const saved = src.verts.slice();
  const r = fixCrossings(src);
  assert.equal(r.before, 1);
  assert.equal(r.check.pairs.length, 0);
  assert.deepEqual(crossings(r.mesh), r.check);
  assert.deepEqual(src.verts, saved);
  assert.deepEqual(r.mesh.verts.slice(18), saved.slice(18));
  assert.deepEqual(r.mesh.colors, src.colors);
});

test('resin checks identify raised islands and an enclosed pocket before support generation', () => {
  const onBed = resinChecks(solid(box()));
  assert.equal(onBed.minima + onBed.overhangs, 0);
  const suspended = resinChecks(solid(box(8, 8, 2, 3)));
  assert.equal(suspended.minima, 1);
  assert.equal(suspended.overhangs, 2);
  const sealed = cupCheck(solid([...box(), ...box(8, 6, 6, 3)]));
  assert.ok(sealed.peak > 40 && sealed.trapped > 250);
  assert.equal(cupCheck(solid(box())).trapped, 0);
});

test('resin cavity keeps the exterior, drills two clear openings and preserves face colours', async () => {
  const source = solid(box());
  for (const [axis, vent] of [
    ['z', false],
    ['x', true],
    ['y', true],
  ]) {
    const r = await hollow(source, { wall: 1.6, diameter: 2, vent, axis });
    assert.equal(r.open + r.bad, 0);
    assert.equal(r.shells, 1);
    assert.equal(r.drains.length, 2);
    assert.ok(r.saved > 1100 && r.saved < 1800);
    assert.deepEqual(bounds(r.verts), bounds(source.verts));
    assert.deepEqual(new Set(r.colors), new Set([color]));
    assert.equal(crossings(r).pairs.length, 0);
    const tree = spatial(r);
    for (const [i, p] of r.drains.entries()) {
      const dir = new Vector3();
      dir[axis] = i === 1 && vent ? -1 : 1;
      const origin = new Vector3(...p).addScaledVector(dir, -0.1);
      const hit = tree.raycastFirst(new Ray(origin, dir), DoubleSide);
      assert.ok(!hit || hit.distance > 3);
    }
    const checks = cupCheck(r);
    assert.equal(checks.trapped, 0);
    if (axis === 'z') assert.ok(checks.peak > 10, 'bed blocks underside openings during printing');
  }
  await assert.rejects(hollow(source, { wall: 8, diameter: 3 }), /thicker|scale|room/);
  await assert.rejects(hollow(source, { wall: 2, diameter: 12 }), /drain|hole/);
});
test('source texture runs retain alpha, wrapping and UVs through marker removal and subdivision', () => {
  const pixels = Buffer.from(deflateSync(new Uint8Array([0, 12, 43, 0, 0, 12, 43, 245]))).toString(
    'base64',
  );
  const corners = [1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1];
  const layers = ['blend', 'opaque'].map((alpha, i) => ({
    first: i + 1,
    id: 2,
    wrap: ['mirror', 'repeat'],
    alpha,
    corners: Float32Array.from(corners),
  }));
  const parts = [
    {
      visible: true,
      colors: [1, 2, 3],
      markers: [0],
      layers,
      maps: { 2: { width: 2, height: 1, pixels } },
    },
  ];
  const g = new BoxGeometry().toNonIndexed();
  g.attributes.position.count = 24;
  const r = textureGeometry(g, parts, true, 1);
  assert.equal(r.geometry.groups.length, 2);
  assert.equal(r.geometry.groups[1].start, 12);
  assert.equal(r.materials[0].map.image.data[3], 0);
  assert.equal(r.materials[1].map.image.data[3], 255);
  assert.notEqual(r.materials[0].map.wrapS, r.materials[0].map.wrapT);
  assert.deepEqual([...r.geometry.attributes.uv.array.slice(0, 6)], [0, 0, 0.5, 0, 0, 0.5]);
  r.dispose();
});

test('wall ray agrees exactly with BVH first hits, including parallel rays and edge ties', async () => {
  const { wallRay, wallTree } = await import('../ui/wallRay.js');
  const mesh = solid(new BoxGeometry(12, 12, 12, 8, 8, 8).toNonIndexed().attributes.position.array);
  const tree = spatial(mesh);
  const probe = wallRay(mesh, wallTree(tree, mesh.faces.length / 3), 0.00001);
  const ray = new Ray();
  for (let i = 0; i < 3000; i++) {
    ray.origin.set((i % 15) - 7, ((i % 37) - 18) / 3, ((i % 41) - 20) / 3);
    if (i % 2) ray.direction.set(0, 0, 0).setComponent(i % 3, i % 5 ? 1 : -1);
    else ray.direction.set(Math.sin(i), Math.cos(i), Math.cos(i * 1.6)).normalize();
    const expected = tree.raycastFirst(ray, DoubleSide, 0.00001);
    const actual = probe(ray);
    assert.equal(actual?.faceIndex, expected?.faceIndex);
    assert.equal(actual?.distance, expected?.distance);
  }
});

test('full intersection traversal preserves shapecast pair order across separate clusters', () => {
  const mesh = solid(
    Array.from({ length: 10 }, (_, i) => {
      const x = 20 * i;
      const a = new BoxGeometry(10, 7, 4, 3, 2, 1).translate(x, 0, 0);
      const b = new BoxGeometry(8, 5, 6).rotateZ(0.7).translate(x + 2, 1, 0.3);
      return [...a.toNonIndexed().attributes.position.array, ...b.toNonIndexed().attributes.position.array];
    }).flat(),
  );
  // Mark every triangle dirty. Force the library shapecast reference
  // even when an edit is big enough for a flattened bounds traversal.
  const tree = spatial(mesh);
  const previous = { verts: mesh.verts.map((v) => v + 1), pairs: [] };
  const reference = crossings(mesh, false, previous, {
    shapecast: tree.shapecast.bind(tree),
    resolveTriangleIndex: tree.resolveTriangleIndex.bind(tree),
  });
  assert.deepEqual(crossings(mesh, false, previous, tree), reference);
  assert.ok(reference.complete && reference.pairs.length > 100);
  assert.deepEqual(crossings(mesh, false, null, tree), reference);
});
