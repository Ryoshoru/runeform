import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const rad = Math.PI / 180;
export function orientation({ pitch = 0, roll = 0, angle = 0 }) {
  // Existing projects store Z rotation as "angle".
  return new Quaternion().setFromEuler(new Euler(pitch * rad, roll * rad, angle * rad, 'ZYX'));
}
export function partMatrix(part) {
  return new Matrix4()
    .makeRotationFromQuaternion(orientation(part))
    .scale(new Vector3().setScalar(part.factor))
    .setPosition(...part.offset);
}

// All print fits and the final base placement are uniform scales and
// translations of the posed source. Register just one part on demand.
export function partInPreview(part, from, to) {
  const scale = Math.max(...to.size) / Math.max(...from.size);
  const offset = to.min.map((x, i) => x - scale * from.min[i]);
  return new Matrix4().makeScale(scale, scale, scale).setPosition(...offset).multiply(partMatrix(part));
}

// Scene edits are in cache space. The print stage fits the entire assembly
// to one target length, so it must never rescale the individual actors.
export function extent(group) {
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  const point = new Vector3();
  for (const part of group) {
    if (!part.visible) continue;
    const { xyz } = part,
      matrix = partMatrix(part);
    for (let i = 0; i < xyz.length; i += 3) {
      const { x, y, z } = point.fromArray(xyz, i).applyMatrix4(matrix);
      if (x < min[0]) min[0] = x;
      if (x > max[0]) max[0] = x;
      if (y < min[1]) min[1] = y;
      if (y > max[1]) max[1] = y;
      if (z < min[2]) min[2] = z;
      if (z > max[2]) max[2] = z;
    }
  }
  const size = max.map((n, i) => n - min[i]);
  return { min, max, size, pivot: [min[0] + size[0] / 2, min[1] + size[1] / 2, min[2]] };
}
export function shift(group, x, y, z = 0) {
  for (const p of group) {
    p.offset[0] += x;
    p.offset[1] += y;
    p.offset[2] += z;
  }
}
export function transform(group, pivot, rotation, scale = 1) {
  if (group.some((p) => p.factor * scale > 100 || p.factor * scale < 0.001)) return;
  const origin = new Vector3(...pivot),
    turn = typeof rotation === 'number' ? orientation({ angle: rotation }) : rotation;
  for (const p of group) {
    p.offset = new Vector3(...p.offset)
      .sub(origin)
      .applyQuaternion(turn)
      .multiplyScalar(scale)
      .add(origin)
      .toArray();
    p.factor *= scale;
    if (typeof rotation === 'number') p.angle = (p.angle + rotation) % 360;
    else {
      const e = new Euler().setFromQuaternion(orientation(p).premultiply(turn).normalize(), 'ZYX');
      p.pitch = e.x / rad;
      p.roll = e.y / rad;
      p.angle = e.z / rad;
    }
  }
}
export function setRotation(group, pivot, key, value) {
  const first = group[0],
    next = { ...first, [key]: value % 360 };
  const aligned = group.filter(
    (p) => p.pitch === first.pitch && p.roll === first.roll && p.angle === first.angle,
  );
  transform(group, pivot, orientation(next).multiply(orientation(first).invert()));
  // Keep the user's Euler representation, including at the poles.
  for (const p of aligned)
    Object.assign(p, { pitch: next.pitch ?? 0, roll: next.roll ?? 0, angle: next.angle });
}
export function visibleGroups(parts) {
  const groups = new Map();
  for (const p of parts) {
    if (!groups.has(p.group)) groups.set(p.group, []);
    groups.get(p.group).push(p);
  }
  return [...groups.values()].filter((g) => g.some((p) => p.visible && p.xyz.length));
}
// Test each neighbouring footprint in all four directions. The outermost
// candidates always have space, even with arbitrary prior translations.
export function placeBeside(parts, added) {
  const boxes = visibleGroups(parts).map(extent),
    next = extent(added);
  if (!boxes.length || !Number.isFinite(next.min[0])) return;
  const [w, d] = next.size;
  const gap = Math.max(...next.size, 1) * 0.075;
  const left = Math.min(...boxes.map((b) => b.min[0])),
    right = Math.max(...boxes.map((b) => b.max[0]));
  const front = Math.min(...boxes.map((b) => b.min[1])),
    back = Math.max(...boxes.map((b) => b.max[1]));
  let best = Infinity,
    at;
  for (const { min, max, pivot } of boxes) {
    const x = pivot[0] - w / 2,
      y = pivot[1] - d / 2;
    // Put the first companion beside the figure. A smaller footprint
    // behind a wide wing can hide the entire actor.
    const candidates = [
      [max[0] + gap, y],
      [min[0] - gap - w, y],
    ];
    if (boxes.length > 1) candidates.push([x, max[1] + gap], [x, min[1] - gap - d]);
    for (const [a, b] of candidates) {
      if (
        boxes.some(
          (o) =>
            a + w > o.min[0] - gap * 0.99 &&
            a < o.max[0] + gap * 0.99 &&
            b + d > o.min[1] - gap * 0.99 &&
            b < o.max[1] + gap * 0.99,
        )
      )
        continue;
      const score = Math.hypot(
        Math.max(right, a + w) - Math.min(left, a),
        1.25 * (Math.max(back, b + d) - Math.min(front, b)),
      );
      if (score < best) {
        best = score;
        at = [a, b];
      }
    }
  }
  const floor = Math.min(...boxes.map((b) => b.min[2]));
  shift(added, at[0] - next.min[0], at[1] - next.min[1], floor - next.min[2]);
}
export function poseParts(parts, frame, body) {
  for (const p of parts) {
    const f = frame.parts[p.index];
    if (f?.id !== p.id || f.xyz.length !== p.xyz.length) throw Error('Pose does not match these parts.');
    p.xyz = new Float32Array(f.xyz);
    p.markers = f.markers ?? body.parts[p.index].markers;
  }
}
