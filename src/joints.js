import { Euler, Quaternion, Vector3 } from 'three';

// All edits are relative to a freshly sampled frame. Never accumulate changes
// in the cached skeleton. Legacy rigs are independent pivots without a chain.
export function editRig(bones, edit, modern, scaleXZ, scaleY) {
  const rotations = edit?.rotations ?? {};
  const goal = edit?.goal;
  const valid = (v, limit) =>
    Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && Math.abs(n) <= limit);
  if (Object.keys(rotations).length > 128) throw Error('Too many bone edits.');
  const index = new Map(bones.map((b, i) => [b, i]));
  for (const [id, angles] of Object.entries(rotations)) {
    if (!/^\d+$/.test(id) || !bones[id] || !valid(angles, 180)) throw Error('Invalid joint rotation.');
    bones[id].quaternion.multiply(
      new Quaternion().setFromEuler(new Euler(...angles.map((n) => (n * Math.PI) / 180))),
    );
  }
  const pos = (b) => b.getWorldPosition(new Vector3());
  // Stop the compact editor's two-link solve at shared body pivots.
  const shared = (b) => b.children.filter((c) => index.has(c)).length >= 4;
  if (goal) {
    const end = bones[goal.id];
    if (!modern || !Number.isInteger(goal.id) || !end || !valid(goal.xyz, 1e7))
      throw Error('Invalid pose target.');
    const [x, y, z] = goal.xyz;
    const target = new Vector3(x / scaleXZ, z / scaleY, y / scaleXZ);
    // Cyclic coordinate descent in parent space also handles mirrored roots.
    for (let i = 0; i < 12 && pos(end).distanceToSquared(target) > 0.01; i++) {
      let parent = end.parent;
      for (let j = 0; j < 2 && index.has(parent) && index.has(parent.parent); j++, parent = parent.parent) {
        if (shared(parent)) break;
        const local = (point) => parent.parent.worldToLocal(point).sub(parent.position).normalize();
        const from = local(pos(end)),
          to = local(target.clone());
        if (!from.lengthSq() || !to.lengthSq()) continue;
        parent.quaternion.premultiply(new Quaternion().setFromUnitVectors(from, to));
      }
    }
  }
  return bones.flatMap((b, id) => {
    if (!b.name) return [];
    const p = pos(b);
    const parent = modern ? index.get(b.parent) : undefined;
    return [
      {
        id,
        parent,
        ik: parent != null && index.has(b.parent.parent) && !shared(b.parent),
        xyz: [p.x * scaleXZ, p.z * scaleXZ, p.y * scaleY],
      },
    ];
  });
}
