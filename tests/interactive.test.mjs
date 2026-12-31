import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { deform } from '../src/kinematics.js';
import { poseSkin } from '../ui/poseSkin.js';
import { terrain } from '../ui/terrain.js';
import { deformBase } from '../ui/freeform.js';
import { sculptUpdates } from '../ui/sculptUpdates.js';

function upload(attribute, copy) {
  const ranges = attribute.updateRanges;
  if (!ranges.length) copy.set(attribute.array);
  for (const { start, count } of ranges) copy.set(attribute.array.subarray(start, start + count), start);
  attribute.clearUpdateRanges();
  attribute.onUploadCallback();
}

test('joint edits update only affected runs and match full weighted deformation through playback', () => {
  const nodes = [0, 1, 2].map((id) => ({ id, matrix: new Matrix4() }));
  const rig = { nodes, index: new Map(nodes.map((n) => [n.id, n])) };
  const xyz = Float32Array.from({ length: 3 * 153 }, (_, i) => Math.sin(i));
  const weights = [];
  for (let i = 0; i < xyz.length / 3; i++) {
    if (i === 74) weights.push(2, 0, 0.2, 2, 0.8);
    else if (i < 128) weights.push(1, i < 40 ? 1 : 0, 1);
    else weights.push(0);
  }
  const pos = new BufferAttribute(new Float32Array(xyz.length * 2), 3);
  const parts = [0, 1].map((i) => ({
    xyz,
    weights: i ? new Float32Array(weights) : weights,
    output: pos.array.subarray(xyz.length * i, xyz.length * (i + 1)),
  }));
  const transform = new Matrix4().makeRotationZ(0.7).setPosition(2, 3, 4);
  const skin = poseSkin(parts, rig, new Map([[1, transform]]), pos);
  const gpu = pos.array.slice();
  function verify(sparse) {
    skin.update();
    if (sparse) assert.ok(pos.updateRanges.reduce((n, r) => n + r.count, 0) < pos.array.length);
    upload(pos, gpu);
    for (const [i, p] of parts.entries()) {
      const expected = deform(xyz, p.weights, rig.index);
      if (i) new BufferAttribute(expected, 3).applyMatrix4(transform);
      assert.deepEqual(p.output, expected);
    }
    assert.deepEqual(gpu, pos.array);
  }
  verify(false);
  nodes[2].matrix.makeRotationX(0.8);
  verify(true);
  nodes[1].matrix.makeTranslation(1, -2, 3);
  verify(true);
  nodes[2].matrix.identity();
  verify(true);
  pos.array.fill(7);
  skin.reset();
  verify(false);
});

test('partial sculpt refits and uploads match full rebuilds on top, side and unlocked underside', () => {
  const frame = { shape: 'rectangle', x: 0, y: 0, a: 16, b: 14, height: 4, surface: 'plain' };
  const surface = terrain(null, null, frame);
  frame.bottom = surface.bottom;
  const create = () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(surface.verts.slice(), 3));
    geometry.setIndex(new BufferAttribute(surface.faces.slice(), 1));
    return new MeshBVH(geometry, { indirect: true });
  };
  const full = create(),
    local = create();
  const updates = sculptUpdates(local.geometry);
  const pos = local.geometry.attributes.position,
    gpu = pos.array.slice();
  upload(pos, gpu);
  for (const dab of [
    [0, 0, 1, 0, 0, 1, 4, 0.7, 1],
    [1, 0, 0.5, 1, 0, 0, 4, 0.8, 1],
    [1, 0.1, 0.6, 1, 0, 0, 4, -0.6, 1],
    [0.2, 0, 0, 0, 0, -1, 5, 0.6, 0],
    [0.9, 0.9, 1, 0, 0, 1, 4, 0.3, 1],
  ]) {
    deformBase(full.geometry.attributes.position.array, frame, dab);
    full.refit();
    deformBase(pos.array, frame, dab, undefined, updates.touch);
    updates.flush(local);
    assert.ok(pos.updateRanges.length);
    upload(pos, gpu);
    assert.deepEqual(gpu, full.geometry.attributes.position.array);
    for (let i = 0; i < 80; i++) {
      const origin = new Vector3(
        dab[0] * 16 + Math.sin(i) * 3,
        dab[1] * 14 + Math.cos(i) * 3,
        dab[2] * 4 + Math.sin(i) * 0.7,
      );
      const dir = new Vector3(...dab.slice(3, 6));
      const ray = new Ray(origin.addScaledVector(dir, 20), dir.negate());
      const a = full.raycastFirst(ray, DoubleSide);
      const b = local.raycastFirst(ray, DoubleSide);
      assert.equal(a?.faceIndex, b?.faceIndex);
      assert.equal(a?.distance, b?.distance);
    }
  }
  updates.rebuild();
  assert.equal(pos.updateRanges.length, 0);
});
