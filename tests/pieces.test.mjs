import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { deflateSync, unzipSync, strFromU8 } from 'fflate';
import { inspect, bounds } from '../ui/geometry.js';
import { spatial } from '../ui/intersections.js';
import { repair, exteriorFaces } from '../ui/repair.js';
import { findPieces, selectPieces, keptColors, splitFiles } from '../ui/pieces.js';
import { subdivide } from '../ui/smooth.js';
import { makeMasks } from '../ui/cutouts.js';

function box(x, size = 2) {
  return new BoxGeometry(size, size, size).translate(x, 0, size / 2).toNonIndexed().attributes.position.array;
}

test('overlapping surfaces form one piece, exact gaps and shared coordinate frame survive exclusions', () => {
  const data = inspect([...box(7, 1), ...box(0), ...box(1.5, 1.8)]);
  const original = data.faces.slice();
  assert.equal(data.shells, 3);
  const review = findPieces(data);
  assert.equal(review.items.length, 2);
  assert.equal(review.items[0].shells, 2);
  assert.equal(review.items[0].count, 24);
  assert.ok(Math.abs(review.items[1].gap - 4.1) < 1e-5);
  assert.deepEqual(data.faces, original);
  const kept = selectPieces(data, review, [0]);
  assert.deepEqual(bounds(kept.verts).min, [6.5, -0.5, 0]);
  assert.equal(kept.faces.length, 36);
  assert.equal(kept.open + kept.bad, 0);
  assert.equal(selectPieces(data, review, []), data);
  assert.throws(() => selectPieces(data, review, [0, 1]), /at least one/);
});

test('piece ZIP preserves original face order, overrides and millimetre positions', () => {
  const data = inspect([...box(6, 1), ...box(0), ...box(-3, 0.5)]);
  const colors = Uint32Array.from({ length: 36 }, (_, i) =>
    i < 12 ? 0x223344 : i < 24 ? 0xabcdef : 0x001122,
  );
  const review = findPieces(data);
  const selected = selectPieces(data, review, [1]);
  assert.deepEqual(keptColors(colors, selected.sourceFaces), colors.slice(12));
  assert.equal(keptColors(undefined, selected.sourceFaces), undefined);
  const files = unzipSync(splitFiles(data, review, [2], colors, '3mf'));
  assert.equal(Object.keys(files).length, 2);
  const xml = (name) => strFromU8(unzipSync(files[name + '.3mf'])['3D/3dmodel.model']);
  assert.match(xml('main'), /#ABCDEF/);
  assert.doesNotMatch(xml('main'), /#223344/);
  assert.match(xml('piece-1'), /#223344/);
  assert.match(xml('piece-1'), /x="5.5"/);
  const binary = unzipSync(splitFiles(data, review, [], undefined, 'stl'));
  assert.equal(Object.keys(binary).length, 3);
  assert.equal(binary['main.stl'].length, 84 + 12 * 50);
});

test('very fragmented assets report connectivity only', () => {
  const data = inspect(Array.from({ length: 129 }, (_, i) => Array.from(box(i * 3))).flat());
  const review = findPieces(data);
  assert.equal(review.measured, false);
  assert.equal(review.items.length, 129);
  assert.equal(review.items[1].gap, null);
});

test('alpha mask cuts through a sealed sheet, leaving nearby material and colour intact', async () => {
  const xyz = new Float32Array([0, 0, 0, 20, 0, 0, 20, 20, 0, 0, 0, 0, 20, 20, 0, 0, 20, 0]);
  const rgba = new Uint8Array(32 * 32 * 4).fill(255);
  for (let y = 5; y < 12; y++) for (let x = 19; x < 26; x++) rgba[4 * (y * 32 + x) + 3] = 0;
  const layer = { first: 0, id: 1, alpha: 'cutoff', cutoff: 0.5, wrap: ['repeat', 'mirror'], corners: [] };
  for (let i = 0; i < xyz.length; i += 3)
    layer.corners.push(1, 1, 1, 1, 1 + xyz[i] / 20, 2 - xyz[i + 1] / 20);
  const colors = new Uint32Array([0xcd513e, 0x443399]);
  const part = {
    visible: true,
    markers: [],
    colors,
    layers: [layer],
    maps: { 1: { width: 32, height: 32, pixels: Buffer.from(deflateSync(rgba)).toString('base64') } },
  };
  const sheet = inspect(xyz, true, colors);
  const before = await repair(sheet, 20, 0.5);
  const masks = makeMasks([part], xyz, colors, true, 0.5);
  const after = await repair(sheet, 20, 0.5, masks);
  assert.equal(after.open + after.bad, 0);
  assert.equal(after.shells, 1);
  assert.ok(after.cutFaces > 0);
  assert.deepEqual(new Set(after.colors), new Set(colors));
  const hits = (mesh, x, y) =>
    spatial(mesh).raycast(new Ray(new Vector3(x, y, 5), new Vector3(0, 0, -1)), DoubleSide).length;
  assert.ok(hits(before, 4, -5) > 0);
  assert.equal(hits(after, 4, -5), 0);
  assert.ok(hits(after, -4, -5) > 0);
  // A second sheet is inside the cutter's depth, with a 0.1 mm gap.
  const behind = xyz.map((v, i) => (i % 3 === 2 ? v - 0.6 : v));
  const stack = inspect([...xyz, ...behind], true, [...colors, ...colors]);
  const layered = await repair(stack, 20, 0.5, masks);
  assert.equal(layered.open + layered.bad, 0);
  assert.equal(layered.shells, 2);
  assert.ok(layered.cutFaces > 0);
  assert.equal(hits(layered, 4, -5), 2);
  assert.equal(hits(layered, -4, -5), 4);
  // An earlier emblem face was replaced. Split each surviving face into
  // four and check that its UVs still address the same part of the sheet.
  const smoothed = subdivide(sheet, 1, 20);
  const mapped = makeMasks([part], xyz, colors, true, 0.5, false, {
    kept: [1, 2],
    parents: [null, 0, 1],
    smoothed,
    levels: 1,
  });
  assert.equal(mapped.length, 8);
  const curved = await repair(smoothed, 20, 0.5, mapped);
  assert.equal(curved.shells, 1);
  assert.equal(hits(curved, 4, -5), 0);
  assert.ok(hits(curved, -4, -5) > 0);
  layer.alpha = 'opaque';
  assert.equal(makeMasks([part], xyz, colors, true, 0.5).length, 0);
});

test('only cutter-touched near-zero volume shells are discarded', () => {
  const shell = inspect(box(0, 0.005), true);
  const out = { triVerts: shell.faces, vertProperties: shell.verts };
  assert.equal(exteriorFaces(out).length, 12);
  assert.equal(exteriorFaces(out, new Map([[2, 0]])).length, 0);
  const normal = inspect(box(0, 0.1), true);
  assert.equal(
    exteriorFaces({ triVerts: normal.faces, vertProperties: normal.verts }, new Map([[2, 0]])).length,
    12,
  );
});

test('body, gap, bridge and ZIP follow actor ownership even with a closer neighbour', async () => {
  const { attachPieces } = await import('../ui/joints.js');
  const scene = inspect([...box(0, 4), ...box(9), ...box(3, 0.5)]);
  scene.owners = Int32Array.from({ length: 36 }, (_, i) => (i < 12 ? 0 : 1));
  const review = findPieces(scene, true);
  assert.deepEqual(
    review.items.map((p) => p.body),
    [0, 1, 1],
  );
  assert.equal(review.items[2].gap, 4.75);
  const zip = unzipSync(splitFiles(scene, review, [], undefined, 'stl'));
  assert.ok(zip['model-1-body.stl'] && zip['model-2-body.stl'] && zip['model-2-piece-2.stl']);
  await assert.rejects(attachPieces(scene, review, [], [1], { wall: 0.4 }), /matching body/);
  const bridged = await attachPieces(scene, review, [0], [2], { wall: 0.4 });
  assert.equal(bridged.shells, 1);
  assert.equal(bridged.open + bridged.bad, 0);
  assert.ok(bounds(bridged.verts).min[0] > 2);
  assert.ok(bridged.sourceFaces.every((f) => f >= 12));
  assert.deepEqual(findPieces(bridged).items[0].groups, [1]);
});

test('touching actors remain a shared physical body', () => {
  const scene = inspect([...box(0, 4), ...box(2), ...box(6, 0.5)]);
  scene.owners = Int32Array.from({ length: 36 }, (_, i) => (i < 12 ? 0 : 1));
  const review = findPieces(scene, true);
  assert.deepEqual(review.items[0].groups, [0, 1]);
  assert.equal(review.items[0].shared, true);
  assert.equal(review.items[1].body, 0);
});

test('a narrow tear stays open to the rim while an isolated pinhole is filtered', async () => {
  const xyz = new Float32Array([0, 0, 0, 20, 0, 0, 20, 20, 0, 0, 0, 0, 20, 20, 0, 0, 20, 0]);
  const rgba = new Uint8Array(64 * 64 * 4).fill(255);
  for (let y = 0; y < 18; y++) for (const x of [31, 32]) rgba[4 * (64 * y + x) + 3] = 0;
  rgba[4 * (64 * 8 + 48) + 3] = 0;
  const layer = { first: 0, id: 1, alpha: 'cutoff', cutoff: 0.5, wrap: ['clamp', 'clamp'], corners: [] };
  for (let i = 0; i < xyz.length; i += 3) layer.corners.push(1, 1, 1, 1, xyz[i] / 20, xyz[i + 1] / 20);
  const colors = new Uint32Array([1, 1]);
  const part = {
    visible: true,
    markers: [],
    colors,
    layers: [layer],
    maps: { 1: { width: 64, height: 64, pixels: Buffer.from(deflateSync(rgba)).toString('base64') } },
  };
  const masks = makeMasks([part], xyz, colors, true, 0.8);
  const result = await repair(inspect(xyz, true, colors), 20, 0.8, masks);
  assert.equal(result.open + result.bad, 0);
  const tree = spatial(result);
  const hits = (x, y) =>
    tree.raycast(new Ray(new Vector3(x, y, 6), new Vector3(0, 0, -1)), DoubleSide).length;
  assert.equal(hits(0, -9.6), 0);
  assert.equal(hits(0, -6), 0);
  assert.ok(hits(1, -9.6) > 0);
  assert.ok(hits(5.15, -7.34) > 0);
});

test('adjusting a pillar keeps another figure and its automatic attachment separate', async () => {
  const { attachPieces } = await import('../ui/joints.js');
  const scene = inspect([...box(0, 4), ...box(5, 1), ...box(16, 4), ...box(21, 1)]);
  scene.owners = Int32Array.from({ length: 48 }, (_, i) => (i < 24 ? 0 : 1));
  const review = findPieces(scene, true);
  const edit = { id: 2, body: [2, 0, 1], detail: [4.5, 0, 0.5], diameter: 0.4, depth: 0.1 };
  const joined = await attachPieces(scene, review, [], [2, 3], { wall: 0.4 }, [edit]);
  assert.equal(joined.shells, 2);
  assert.equal(joined.bad + joined.open, 0);
  assert.deepEqual(joined.bridges.map((b) => b.manual), [true, false]);
  assert.deepEqual(findPieces(joined).items.map((p) => p.groups[0]).sort(), [0, 1]);
  await assert.rejects(
    attachPieces(scene, review, [], [2, 3], { wall: 0.4 }, [{ ...edit, body: [14, 0, 1] }]),
    /off the selected surface/,
  );
});
