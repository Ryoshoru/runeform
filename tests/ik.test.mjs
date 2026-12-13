import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Quaternion } from 'three';
import { skeleton, deform } from '../src/kinematics.js';
import { controls, limbBlend } from '../src/controls.js';
const arm = {
  key: 'arm',
  nodes: [
    { id: 0, label: 'Hips', xyz: [0, 0, 0] },
    { id: 1, label: 'Left shoulder', parent: 0, xyz: [0, 0, 1] },
    { id: 2, label: 'Left elbow', parent: 1, xyz: [1, 0, 1] },
    { id: 3, label: 'Left hand', parent: 2, xyz: [1, 0, 2] },
  ],
};
const close = (a, b) => assert.ok(a.distanceTo(b) < 0.00001, a.toArray() + ' vs ' + b.toArray());
test('3D IK preserves segment lengths, follows the pole and clamps unreachable targets', () => {
  const s = skeleton(arm),
    [, a, b, c] = s.nodes;
  const goal = new Vector3(0.8, 0.5, 1.9);
  s.reach(c, goal);
  close(c.pos, goal);
  const elbow = b.pos.clone();
  s.reach(c, goal, true, Math.PI / 2);
  close(c.pos, goal);
  assert.ok(b.pos.distanceTo(elbow) > 0.25);
  s.reach(c, new Vector3(0, 0, 100));
  assert.equal(a.pos.distanceTo(b.pos).toFixed(6), '1.000000');
  assert.equal(b.pos.distanceTo(c.pos).toFixed(6), '1.000000');
  close(c.pos, new Vector3(0, 0, 3));
});
test('pinning holds position and orientation through a hip shift and round trip', () => {
  const s = skeleton(arm),
    [hips, , , hand] = s.nodes;
  hand.pin = hand.pos.clone();
  hand.lock = hand.world.clone();
  s.reach(hips, new Vector3(0.3, 0.2, 0.1));
  s.pins();
  close(hand.pos, hand.pin);
  assert.ok(hand.world.angleTo(hand.lock) < 0.00001);
  const saved = JSON.parse(JSON.stringify(s.save()));
  const copy = skeleton(arm, saved);
  close(copy.nodes[3].pos, hand.pin);
  assert.deepEqual(copy.save(), saved);
  assert.throws(() => skeleton(arm, { ...saved, key: 'other' }));
  assert.throws(() => skeleton(arm, { ...saved, turns: [[2, 1, 1, 1, 1]] }));
  assert.throws(() => skeleton(arm, { ...saved, pins: [[99, 0, 0, 0, 0, 0, 0, 1]] }));
});
test('rotation limits constrain a humanoid elbow to the sampled hinge', () => {
  const s = skeleton(arm),
    elbow = s.nodes[2],
    hand = s.nodes[3];
  const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1.3);
  s.rotate(elbow, q, true);
  assert.ok(Math.abs(hand.pos.y) < 0.001);
  s.rotate(elbow, q, false);
  assert.ok(Math.abs(hand.pos.y) > 0.5);
});
test('sparse skin weights preserve fixed points and blend the affected vertices', () => {
  const s = skeleton(arm);
  s.reach(s.nodes[0], new Vector3(2, 0, 0));
  assert.deepEqual(
    [...deform([2, 0, 0, 2, 0, 0, 2, 0, 0], [0, 1, 1, 1, 2, 1, 0.25, 2, 0.75], s.index)],
    [2, 0, 0, 4, 0, 0, 4, 0, 0],
  );
  const blend = limbBlend({ ...arm, type: 'Player rig' }),
    w = [1, 1, 1];
  blend(w, 0, [1, 0, 1]);
  assert.deepEqual(w, [2, 1, 0.5, 2, 0.5]);
});
test('reconstruct legacy chains from nested rotation groups and leave unrelated pivots alone', () => {
  const joints = [1, 2, 3, 4].map((id) => ({ id, xyz: [id, 0, 0] }));
  const map = {
    data: [
      [0, [0]],
      [2, [0, 1, 2]],
      [0, [1]],
      [2, [1, 2]],
      [0, [2]],
      [2, [2]],
      [0, [3]],
      [2, [3]],
    ].map(([type, data]) => ({ type, data })),
  };
  const rig = controls(joints, map, null, 'legacy');
  const s = skeleton(rig),
    end = s.index.get(rig.owner[3]);
  assert.ok(end.two);
  assert.equal(end.up.id, 3);
  s.reach(end, new Vector3(2, 1, 0));
  close(end.pos, new Vector3(2, 1, 0));
  close(s.index.get(rig.owner[4]).pos, new Vector3(4, 0, 0));
  assert.equal(controls(joints, null, null, 'fallback').type, 'Pivots');
});
test('matched limbs are paired from the bind pose even if the frame is asymmetric', () => {
  const js = [
    { id: 0, xyz: [0, 0, 1] },
    { id: 1, parent: 0, xyz: [2, 3, 5] },
    { id: 2, parent: 0, xyz: [0, 0, 4] },
  ];
  const r = controls(
    js,
    null,
    [
      [0, 0, 1],
      [1, 0, 0],
      [-1, 0, 0],
    ],
    'skin',
  );
  assert.deepEqual(
    r.nodes.map((n) => n.mirror),
    [undefined, 2, 1],
  );
});
test('planting a raised foot lowers the hips and pins the sole without stretching', () => {
  const s = skeleton({
    ...arm,
    nodes: [
      { id: 0, label: 'Hips', xyz: [0, 0, 3] },
      { id: 1, label: 'Left hip', parent: 0, xyz: [0, 0, 3] },
      { id: 2, label: 'Left knee', parent: 1, xyz: [0, 0, 2] },
      { id: 3, label: 'Left foot', parent: 2, xyz: [0, 0, 1] },
    ],
  });
  const foot = s.nodes[3];
  s.plant([foot], [0.4]);
  close(foot.pos, new Vector3(0, 0, 0.6));
  close(foot.pos, foot.pin);
  close(s.nodes[0].pos, new Vector3(0, 0, 2.6));
});

test('dragging a knee leaves an unmapped shared pelvis and sibling limbs fixed', () => {
  const rig = skeleton({
    key: 'unknown',
    nodes: [
      { id: 0, xyz: [0, 0, 0] },
      { id: 1, parent: 0, xyz: [0, 0, 2] },
      { id: 2, parent: 1, xyz: [0, 0, 3] },
      { id: 3, parent: 1, xyz: [-1, 0, 2] },
      { id: 4, parent: 1, xyz: [0, 1, 2] },
      { id: 29, parent: 1, xyz: [1, 0, 2] },
      { id: 30, parent: 29, xyz: [1, 0, 1] },
    ],
  });
  const knee = rig.index.get(30);
  assert.equal(knee.two, false);
  rig.reach(knee, new Vector3(1, 1, 2));
  close(knee.pos, new Vector3(1, 1, 2));
  for (const id of [1, 2, 3, 4, 29]) close(rig.index.get(id).pos, rig.index.get(id).start);
});
