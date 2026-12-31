// Run manually with node tests/interaction-bench.mjs. The browser replay in
// profile-interactions.py measures draw calls and uploads separately.
import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { deform } from '../src/kinematics.js';
import { poseSkin } from '../ui/poseSkin.js';
import { terrain } from '../ui/terrain.js';
import { deformBase } from '../ui/freeform.js';
import { sculptUpdates } from '../ui/sculptUpdates.js';

function compare(name, setup) {
  const times = [[], []];
  for (let i = 0; i <= 5; i++) {
    const results = [];
    for (const local of i % 2 ? [1, 0] : [0, 1]) {
      const run = setup(local);
      const start = process.cpuUsage();
      results[local] = run();
      const { user, system } = process.cpuUsage(start);
      if (i) times[local].push((user + system) / 1000);
    }
    assert.deepStrictEqual(results[1], results[0]);
  }
  console.log(name, 'CPU ms, full vs local', ...times.map((t) => t.sort((a, b) => a - b)[2].toFixed(1)));
}

// Synthetic 100-joint rig. A local gesture rotates one joint, while all
// corners use two weights. Include the lazy index build on the first move.
compare('100 joint updates', (local) => {
  const nodes = Array.from({ length: 100 }, (_, id) => ({ id, matrix: new Matrix4() }));
  const rig = { nodes, index: new Map(nodes.map((n) => [n.id, n])) };
  const xyz = Float32Array.from({ length: 27000 * 3 }, (_, i) => Math.sin(i));
  const weights = new Float32Array(27000 * 5);
  for (let i = 0; i < 27000; i++) {
    const bone = Math.floor(i / 270);
    weights.set([2, bone, 0.7, (bone + 1) % 100, 0.3], 5 * i);
  }
  const pos = new BufferAttribute(new Float32Array(xyz.length), 3);
  const skin = poseSkin([{ xyz, weights, output: pos.array }], rig, new Map(), pos);
  skin.update();
  pos.clearUpdateRanges();
  return () => {
    for (let i = 1; i <= 100; i++) {
      nodes[45].matrix.makeRotationY(i / 50);
      if (local) skin.update();
      else deform(xyz, weights, rig.index, pos.array);
      pos.clearUpdateRanges();
    }
    return pos.array;
  };
});

const frame = { shape: 'rectangle', x: 0, y: 0, a: 40, b: 40, height: 4, surface: 'plain' };
const surface = terrain(null, null, frame);
frame.bottom = surface.bottom;
const dabs = Array.from({ length: 100 }, (_, i) => [
  0.8 * Math.sin(i / 15),
  0.8 * Math.cos(i / 15),
  1,
  0,
  0,
  1,
  4,
  0.2,
  1,
]);
compare('100 freeform dabs', (local) => {
  const geometry = new BufferGeometry();
  const pos = new BufferAttribute(surface.verts.slice(), 3);
  geometry.setAttribute('position', pos);
  geometry.setIndex(new BufferAttribute(surface.faces.slice(), 1));
  const tree = new MeshBVH(geometry, { indirect: true });
  const updates = sculptUpdates(geometry);
  pos.onUploadCallback();
  return () => {
    for (const dab of dabs) {
      deformBase(pos.array, frame, dab, undefined, local ? updates.touch : undefined);
      if (local) {
        updates.flush(tree);
        pos.clearUpdateRanges();
      } else {
        tree.refit();
        geometry.computeBoundingSphere();
      }
    }
    return pos.array;
  };
});
