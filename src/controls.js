// The cache exposes two different representations. A skeletal clip stores a
// hierarchy. A legacy frame map stores operations on sets of vertex groups.
// In a legacy clip the current type-0 group defines the rotation pivot.
import { Vector3 } from 'three';
const vec = (xyz) => new Vector3(...xyz);
const body = {
  7: ['Torso'],
  4: ['Head', 7],
  9: ['Left hip'],
  11: ['Left knee', 9],
  13: ['Left foot', 11],
  15: ['Right hip'],
  17: ['Right knee', 15],
  19: ['Right foot', 17],
  22: ['Left shoulder', 7],
  24: ['Left elbow', 22],
  27: ['Left hand', 24],
  30: ['Right shoulder', 7],
  32: ['Right elbow', 30],
  35: ['Right hand', 32],
  37: ['Cape', 7],
  39: ['Cape middle', 37],
  41: ['Cape hem', 39],
  43: ['Cape tip', 41],
};
// These labels belong to specific cache frame maps. Other skeletons retain
// their real joint numbers, hierarchy and bind-pose symmetry.
const known = {
  // OSRS Callisto and cub. Keep these out of the RS3 frame ID space.
  'skin-osrs-2109': {
    23: 'Head',
    26: 'Jaw',
    29: 'Neck',
    39: 'Chest',
    56: 'Hips',
    5: 'Right front shoulder',
    4: 'Right front elbow',
    2: 'Right front paw',
    36: 'Left front shoulder',
    35: 'Left front elbow',
    33: 'Left front paw',
    55: 'Left hip',
    54: 'Left hock',
    52: 'Left hind paw',
    50: 'Right hip',
    49: 'Right hock',
    47: 'Right hind paw',
  },
  'skin-5287': {
    1: 'Hips',
    12: 'Left hip',
    13: 'Left knee',
    14: 'Left foot',
    29: 'Right hip',
    30: 'Right knee',
    31: 'Right foot',
    47: 'Torso',
    52: 'Left shoulder',
    53: 'Left elbow',
    56: 'Left hand',
    135: 'Right shoulder',
    136: 'Right elbow',
    139: 'Right hand',
    84: 'Neck',
    97: 'Head',
  },
  'skin-5298': {
    1: 'Hips',
    3: 'Left hock',
    10: 'Right hock',
    5: 'Left hind paw',
    12: 'Right hind paw',
    21: 'Chest',
    24: 'Left elbow',
    25: 'Left front paw',
    68: 'Right elbow',
    69: 'Right front paw',
    34: 'Neck',
    43: 'Head',
    77: 'Tail tip',
  },
};
// Amascut and Amaskitty use the same limb hierarchy at different scales.
known['skin-5286'] = known['skin-5287'];
const dragon = {
  9: 'Right head',
  37: 'Centre head',
  63: 'Left head',
  27: 'Right neck',
  53: 'Centre neck',
  81: 'Left neck',
  178: 'Left wing',
  210: 'Right wing',
  171: 'Left wing joint',
  203: 'Right wing joint',
  95: 'Right front foot',
  114: 'Left front foot',
  97: 'Right front elbow',
  116: 'Left front elbow',
  127: 'Left hind foot',
  142: 'Right hind foot',
  225: 'Tail',
  233: 'Tail tip',
};
const oldDragon = {
  12: 'Left front foot',
  21: 'Right front foot',
  32: 'Left hind foot',
  43: 'Right hind foot',
  8: 'Left front elbow',
  17: 'Right front elbow',
  28: 'Left hock',
  39: 'Right hock',
  52: 'Centre neck',
  133: 'Right neck',
  150: 'Left neck',
  64: 'Centre head',
  145: 'Right head',
  162: 'Left head',
  84: 'Left wing',
  96: 'Right wing',
  86: 'Left wing joint',
  98: 'Right wing joint',
  68: 'Tail',
  82: 'Tail tip',
};
function legacy(joints, map, key) {
  const labels = key === 'osrs-1080' ? oldDragon : map?.$fileid === 3618 ? dragon : null;
  const points = new Map(joints.map((j) => [j.id, j.xyz]));
  const names = map?.$fileid === 0 && map.data[22]?.type === 2 && map.data[21].data.includes(25);
  const groups = [];
  let pivot = [];
  const identical = new Set();
  for (const [id, s] of (map?.data ?? []).entries()) {
    if (s.type !== 0 && s.type !== 2) continue;
    const ids = s.data.map((x) => x + 1).filter((x) => points.has(x));
    if (s.type === 0) {
      pivot = ids;
      continue;
    }
    if (!pivot.length || !ids.length || (names && !body[id])) continue;
    const key = ids.sort((a, b) => a - b).join(',');
    if (identical.has(key)) continue;
    identical.add(key);
    const xyz = pivot
      .reduce((v, k) => v.add(vec(points.get(k))), new Vector3())
      .divideScalar(pivot.length)
      .toArray();
    const label = names ? body[id][0] : labels?.[id];
    groups.push({ id, xyz, label, members: new Set(ids), pivot });
  }
  if (!groups.length) {
    return {
      nodes: joints.map(({ id, xyz }) => ({ id, xyz })),
      owner: Object.fromEntries(joints.map((j) => [j.id, j.id])),
      type: 'Pivots',
    };
  }
  // Prefer the smallest containing group, and never infer links between
  // adjacent vertices just because two parts happen to touch in this pose.
  groups.sort((a, b) => a.members.size - b.members.size || a.id - b.id);
  const owner = {};
  for (const g of groups) {
    for (const id of g.members) owner[id] ??= g.id;
    const parent = names
      ? groups.find((p) => p.id === body[g.id][1])
      : groups.find((p) => p.members.size > g.members.size && [...g.members].every((x) => p.members.has(x)));
    if (parent) g.parent = parent.id;
    if (g.label) {
      const other = g.label.replace(/^(Left|Right) /, (m) => (m === 'Left ' ? 'Right ' : 'Left '));
      if (other !== g.label) g.mirror = groups.find((n) => n.label === other)?.id;
    }
  }
  if (names && groups.some((g) => g.id === 7)) {
    const torso = groups.find((g) => g.id === 7);
    const xyz = torso.xyz.slice();
    const hips = groups.filter((g) => g.id === 9 || g.id === 15);
    if (hips.length) xyz[2] = Math.min(...hips.map((h) => h.xyz[2]));
    for (const n of groups) if ([7, 9, 15].includes(n.id)) n.parent = -1;
    groups.push({ id: -1, label: 'Hips', xyz });
    for (const j of joints) owner[j.id] ??= -1;
  }
  return {
    nodes: groups.map(({ members, pivot, ...n }) => n),
    owner,
    type: names ? 'Player rig' : 'Reconstructed rig',
  };
}
export function controls(joints, map, rest, key) {
  if (rest) {
    const nodes = joints.map(({ id, xyz, parent }) => ({ id, xyz, parent, label: known[key]?.[id] }));
    // Use bind positions, not the current (possibly asymmetric) animation.
    const pairs = new Map();
    const scale = Math.max(1, ...nodes.map((n) => vec(rest[n.id]).length()));
    for (const n of nodes) {
      const p = vec(rest[n.id]);
      if (Math.abs(p.x) < scale * 0.005) continue;
      p.x *= -1;
      let best = Math.min(Math.abs(p.x) * 0.35, scale * 0.02);
      for (const m of nodes) {
        const d = p.distanceTo(vec(rest[m.id]));
        if (d < best) {
          best = d;
          pairs.set(n.id, m.id);
        }
      }
    }
    for (const n of nodes) {
      const match = pairs.get(n.id);
      if (pairs.get(match) === n.id) n.mirror = match;
    }
    return { nodes, key, type: 'Skeletal rig', owner: Object.fromEntries(nodes.map((n) => [n.id, n.id])) };
  }
  return { ...legacy(joints, map, key), key };
}

// Legacy player limbs have a hard assignment on either side of the hinge.
// Feather only the seam, keeping hands, boots and carried objects rigid.
export function limbBlend(rig) {
  if (rig.type !== 'Player rig') return;
  const byId = new Map(rig.nodes.map((n) => [n.id, n]));
  const seams = new Map();
  for (const mid of rig.nodes) {
    if (!/elbow|knee/.test(mid.label)) continue;
    const root = byId.get(mid.parent),
      end = rig.nodes.find((n) => n.parent === mid.id);
    if (!root || !end) continue;
    const p = vec(mid.xyz),
      a = p.clone().sub(vec(root.xyz)),
      b = vec(end.xyz).sub(p);
    const length = Math.min(a.length(), b.length());
    if (length < 0.001) continue;
    const axis = a.normalize().add(b.normalize()).normalize();
    if (axis.length() < 0.5) continue;
    const seam = { p, axis, length, lo: root.id, hi: mid.id };
    seams.set(mid.id, seam);
    seams.set(root.id, seam);
  }
  const rel = new Vector3();
  return (weights, start, xyz, offset = xyz.length - 3) => {
    if (weights[start] !== 1) return;
    const seam = seams.get(weights[start + 1]);
    if (!seam) return;
    const { p, axis, length, lo, hi } = seam;
    rel.fromArray(xyz, offset).sub(p).divideScalar(length);
    const distance = rel.length();
    if (distance > 0.54) return;
    const f = Math.max(0, Math.min(1, 0.5 + rel.dot(axis) / 0.62));
    const t = Math.max(0, Math.min(1, (0.54 - distance) / 0.2));
    const w = mix(weights[start + 1] === hi ? 1 : 0, f * f * (3 - 2 * f), t);
    if (w > 0 && w < 1) weights.splice(start, 3, 2, lo, 1 - w, hi, w);
    else weights[start + 1] = w === 1 ? hi : lo;
  };
}
function mix(a, b, t) {
  return a + (b - a) * t;
}
