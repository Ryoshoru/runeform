import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationClip, VectorKeyframeTrack, Matrix4, Bone } from 'three';
import { motion, packHierarchy } from '../src/motion.js';

test('animation seeks backwards after the last key and keeps the original bind transforms', () => {
  const bone = new Bone();
  bone.name = 'bone_0';
  const hierarchy = packHierarchy([bone]);
  bone.position.set(105, 0, 0);
  assert.deepEqual(hierarchy.nodes[0].p, [0, 0, 0]);
  const clip = new AnimationClip('sample', 1, [
    new VectorKeyframeTrack('bone_0.position', [0, 1], [0, 0, 0, 2, 4, 6]),
  ]);
  const packet = {
    ...hierarchy,
    clip: AnimationClip.toJSON(clip),
    inverse: [new Matrix4().toArray()],
    used: [0],
    type: 'skin',
    scaleXZ: 1,
    scaleY: 1,
    meshes: [{ id: 2, xyz: [1, 0, 0], weights: [1, 0, 1], indices: [0] }],
  };
  const track = motion(packet);
  const original = motion(packet, [{ id: 2, xyz: [8, 9, 10] }]);
  for (const percent of [0, 50, 100, 12.5, 0]) {
    const bind = original.sample(percent, {}, false, true);
    assert.deepEqual([...bind.parts[0].xyz], [8, 9, 10]);
    assert.deepEqual(bind.joints[0].xyz, [0, 0, 0]);
    const t = percent / 100;
    const frame = track.sample(percent, {}, false, true);
    assert.deepEqual([...frame.parts[0].xyz], [1 + 2 * t, 6 * t, 4 * t]);
    assert.deepEqual(frame.joints[0].xyz, [2 * t, 6 * t, 4 * t]);
  }
});
