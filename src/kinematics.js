import { Matrix4, Quaternion, Vector3 } from 'three';
const v = (xyz) => new Vector3(...xyz);
const unit = () => new Quaternion();
const eps = 1e-6;
const valid = (a, n) =>
  Array.isArray(a) && a.length === n && a.every((k) => Number.isFinite(k) && Math.abs(k) < 1e7);
const rounded = (a) => a.map((x) => Math.round(x * 1e7) / 1e7);

// Work in the Z-up, sampled frame, with identity local deltas. This keeps
// reflected roots and legacy groups in exactly the same space as the print.
export function skeleton(rig, saved) {
  const nodes = rig.nodes.map((n) => ({
    ...n,
    start: v(n.xyz),
    q: unit(),
    world: unit(),
    pos: new Vector3(),
    matrix: new Matrix4(),
  }));
  const index = new Map(nodes.map((n) => [n.id, n]));
  const order = [];
  const shift = new Vector3();
  function link(n) {
    if (n.ready) return;
    n.up = index.get(n.parent);
    if (n.up) link(n.up);
    n.twin = index.get(n.mirror);
    n.offset = n.start.clone().sub(n.up?.start ?? new Vector3());
    n.ready = true;
    order.push(n);
  }
  nodes.forEach(link);
  // A pelvis or shared root is never a passive IK link. In particular,
  // dragging a knee should rotate only the thigh, not all the other limbs.
  const children = new Map();
  for (const n of nodes) if (n.up) children.set(n.up, (children.get(n.up) ?? 0) + 1);
  function shared(n) {
    return n && (n.label === 'Hips' || (!n.up && children.get(n) > 1) || (!n.label && children.get(n) >= 3));
  }
  for (const n of nodes) {
    const mid = n.up;
    n.translate = n.label === 'Hips';
    n.movable =
      n.translate ||
      (!!mid &&
        !shared(mid) &&
        n.offset.length() > eps &&
        !['Torso', 'Left hip', 'Right hip'].includes(n.label));
    n.two =
      !n.translate &&
      n.movable &&
      !!mid.up &&
      !shared(mid.up) &&
      mid.offset.length() > eps &&
      !/knee|elbow|shoulder|hip|Head|^Cape$/.test(n.label ?? '');
  }
  function update() {
    for (const n of order) {
      n.world.copy(n.q);
      n.pos.copy(n.offset);
      if (n.up) {
        n.pos.applyQuaternion(n.up.world).add(n.up.pos);
        n.world.premultiply(n.up.world);
      }
      if (n.translate) n.pos.add(shift);
      n.matrix.makeRotationFromQuaternion(n.world);
      n.matrix.setPosition(n.pos.clone().sub(n.start.clone().applyQuaternion(n.world)));
    }
  }
  function save() {
    const turns = [],
      pins = [];
    for (const n of nodes) {
      if (Math.abs(n.q.w) < 1 - 1e-14) turns.push([n.id, ...rounded(n.q.toArray())]);
      if (n.pin) pins.push([n.id, ...rounded(n.pin.toArray()), ...rounded(n.lock.toArray())]);
    }
    return { key: rig.key, turns, pins, shift: rounded(shift.toArray()) };
  }
  function load(state) {
    for (const n of nodes) {
      n.q.identity();
      n.pin = null;
    }
    shift.set(0, 0, 0);
    if (state) {
      if (!valid(state.shift, 3)) throw Error('Invalid pose offset.');
      shift.fromArray(state.shift);
      if (
        state.key !== rig.key ||
        !Array.isArray(state.turns) ||
        !Array.isArray(state.pins) ||
        state.turns.length > nodes.length ||
        state.pins.length > nodes.length
      )
        throw Error('Pose does not match the rig.');
      for (const a of [...state.turns, ...state.pins]) {
        if (
          !Array.isArray(a) ||
          !index.has(a[0]) ||
          a.length !== (state.turns.includes(a) ? 5 : 8) ||
          !valid(a, a.length)
        )
          throw Error('Invalid pose control.');
        const n = index.get(a[0]);
        const q = unit().fromArray(a, a.length - 4);
        if (Math.abs(q.length() - 1) > 0.0001) throw Error('Invalid joint orientation.');
        if (a.length === 5) n.q.copy(q.normalize());
        else {
          n.pin = new Vector3().fromArray(a, 1);
          n.lock = q.normalize();
        }
      }
    }
    update();
  }
  function orient(n, q) {
    n.q.copy(q);
    if (n.up) n.q.premultiply(n.up.world.clone().invert());
    n.q.normalize();
    update();
  }
  // Keep known humanoid elbows and knees on the sampled hinge. Derive
  // its axis from the two links so a raised arm keeps the same bend plane.
  function rotate(n, world, limits) {
    const end =
      limits &&
      /elbow|knee/.test(n.label ?? '') &&
      nodes.find((e) => e.up === n && /hand|foot/.test(e.label ?? ''));
    if (!end) {
      orient(n, world);
      return;
    }
    const u = n.offset.clone().normalize(),
      v = end.offset.clone().normalize();
    const axis = u.clone().cross(v);
    if (axis.length() < 0.001) {
      orient(n, world);
      return;
    }
    axis.normalize();
    const request = world.clone().premultiply(n.up.world.clone().invert());
    const angle = Math.atan2(
      v.clone().applyQuaternion(request).dot(axis.clone().cross(u)),
      v.clone().applyQuaternion(request).dot(u),
    );
    n.q.setFromAxisAngle(axis, Math.max(0, Math.min(Math.PI * 0.84, angle)) - u.angleTo(v));
    update();
  }
  function aim(n, child, target) {
    const a = child.pos.clone().sub(n.pos),
      b = target.clone().sub(n.pos);
    if (a.lengthSq() < eps || b.lengthSq() < eps) return;
    orient(n, unit().setFromUnitVectors(a.normalize(), b.normalize()).multiply(n.world));
  }
  // Law of cosines with a pole derived from the starting bend. Clamp the
  // reachable sphere instead of lengthening limbs to reach a distant cursor.
  function reach(n, target, limits = true, twist = 0) {
    if (!n.movable) return;
    if (n.translate) {
      shift.add(target.clone().sub(n.pos));
      update();
      return;
    }
    const mid = n.up;
    if (!n.two) {
      aim(mid, n, target);
      return;
    }
    const root = mid.up;
    const a = mid.offset.length(),
      b = n.offset.length();
    const axis = target.clone().sub(root.pos);
    const distance = axis.length();
    if (distance < eps) return;
    axis.normalize();
    const old = n.pos.clone().sub(root.pos).normalize();
    const bend = mid.pos.clone().sub(root.pos);
    bend.addScaledVector(old, -bend.dot(old));
    if (bend.length() < 0.001 * a) {
      bend.set(0, n.label?.includes('foot') ? -1 : 1, 0);
      if (Math.abs(old.y) > 0.96) bend.set(1, 0, 0);
    }
    bend.applyQuaternion(unit().setFromUnitVectors(old, axis));
    bend.addScaledVector(axis, -bend.dot(axis)).normalize().applyAxisAngle(axis, twist);
    const flex = limits && /hand|foot/.test(n.label ?? '') ? Math.PI * 0.84 : Math.PI;
    const min = Math.sqrt(Math.max(0, a * a + b * b + 2 * a * b * Math.cos(flex)));
    const d = Math.min(a + b, Math.max(eps, min, distance));
    const u = (a * a - b * b + d * d) / (2 * d);
    const elbow = root.pos
      .clone()
      .addScaledVector(axis, u)
      .addScaledVector(bend, Math.sqrt(Math.max(0, a * a - u * u)));
    aim(root, mid, elbow);
    aim(mid, n, root.pos.clone().addScaledVector(axis, d));
  }
  function pins(limits = true) {
    const fixed = order.filter((n) => n.pin);
    if (!fixed.length) return;
    for (let i = 0; i < 3; i++) {
      for (const n of fixed) {
        if (n.pos.distanceTo(n.pin) > eps) reach(n, n.pin, limits);
        orient(n, n.lock);
      }
      if (fixed.every((n) => n.pos.distanceTo(n.pin) < 0.001)) break;
    }
  }
  // Lower a humanoid pelvis only as much as the reach of either leg
  // requires. Pin each foot in its current orientation at the floor.
  function plant(feet, gaps, limits = true) {
    const hips = nodes.find((n) => n.translate);
    let lower = 0;
    for (const [i, n] of feet.entries()) {
      n.pin = n.pos.clone();
      n.pin.z -= Math.max(0, gaps[i]);
      n.lock = n.world.clone();
      if (!hips || !n.two) continue;
      const root = n.up.up;
      const delta = root.pos.clone().sub(n.pin);
      const reach = n.offset.length() + n.up.offset.length();
      const height = Math.sqrt(Math.max(0, reach * reach - delta.x * delta.x - delta.y * delta.y));
      lower = Math.max(lower, Math.min(delta.z - height, reach * 0.45));
    }
    if (lower > 0) reach(hips, hips.pos.clone().add(new Vector3(0, 0, -lower)));
    pins(limits);
  }
  load(saved);
  return { nodes, index, save, load, update, rotate, reach, pins, plant };
}

// Count-prefixed, sparse per-corner weights in the exporter's triangle order.
// The editor and the file pipeline both deform the same sampled positions.
export function deform(points, weights, index, out = new Float32Array(points.length)) {
  let k = 0;
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i],
      y = points[i + 1],
      z = points[i + 2];
    let dx = 0,
      dy = 0,
      dz = 0;
    for (let j = weights[k++]; j > 0; j--) {
      const m = index.get(weights[k++]).matrix.elements,
        w = weights[k++];
      dx += w * ((m[0] - 1) * x + m[4] * y + m[8] * z + m[12]);
      dy += w * (m[1] * x + (m[5] - 1) * y + m[9] * z + m[13]);
      dz += w * (m[2] * x + m[6] * y + (m[10] - 1) * z + m[14]);
    }
    out[i] = x + dx;
    out[i + 1] = y + dy;
    out[i + 2] = z + dz;
  }
  return out;
}
