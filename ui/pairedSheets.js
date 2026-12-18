import { Vector3 } from 'three';

// A double-sided item can use two independently triangulated skins. Even
// if most of their walls overlap, a small variation in spacing can leave
// narrow slots. Only stitch a complete, unambiguous pair of opposite rims.
export function pairSheets(a, b) {
  const count = a.verts.length / 6;
  const length = a.loop.length;
  const axis = b.center.clone().sub(a.center);
  const reach = (a.thickness + b.thickness) / 2;
  if (axis.length() > reach || axis.length() < 1e-5) return;
  const direction = axis.clone().normalize();
  const point = (s, i) => new Vector3().fromArray(s.verts, i * 3);
  const normal = (s, i) =>
    point(s, i)
      .sub(point(s, count + i))
      .normalize();
  for (let i = 0; i < count; i++) {
    if (normal(a, i).dot(direction) > -0.95 || normal(b, i).dot(direction) < 0.95) return;
  }

  // The starting vertex can differ, as can interior diagonals. Align by
  // the translated rim, then walk in opposite winding order. Check every
  // sample, including the new vertices from smoothing.
  const rim = (s) =>
    s.loop.map((edge) => {
      const i = s.faces[edge];
      return point(s, i).lerp(point(s, count + i), 0.5);
    });
  const left = rim(a),
    right = rim(b);
  const start = left[0].clone().add(axis);
  let nearest = 0;
  for (let i = 1; i < length; i++)
    if (start.distanceToSquared(right[i]) < start.distanceToSquared(right[nearest])) nearest = i;
  const other = (i) => (nearest + length - i) % length;
  // Most of the pair must already overlap at the effective sheet width.
  // Allow isolated deviations of at most 20% of that width or 0.1 mm.
  const slack = Math.min(0.1, reach * 0.2);
  let overlapping = 0;
  let previous = right[other(length - 1)].clone().sub(left[length - 1]);
  for (let i = 0; i < length; i++) {
    const delta = right[other(i)].clone().sub(left[i]);
    // Include edge midpoints even on a coarse two-triangle rectangle.
    if (delta.length() <= reach) overlapping++;
    if (previous.lerp(delta, 0.5).length() <= reach) overlapping++;
    previous = delta;
    if (delta.dot(direction) <= 0 || delta.length() > reach + slack || delta.distanceTo(axis) > reach * 0.4)
      return;
  }

  if (overlapping <= length) return;

  // Retain the two outside surfaces with their respective colours and
  // source face IDs. Replace the internal backs and stepped rims with
  // a single band of triangles, leaving the outside thickness untouched.
  const verts = new Float32Array(count * 6);
  verts.set(a.verts.subarray(0, count * 3));
  verts.set(b.verts.subarray(0, count * 3), count * 3);
  const size = a.source.length * 3;
  const faces = new Uint32Array(2 * size + 6 * length);
  faces.set(a.faces.subarray(0, size));
  for (let i = 0; i < size; i++) faces[size + i] = b.faces[i] + count;
  const colors = a.colors.slice(0, a.source.length).concat(b.colors.slice(0, b.source.length));
  for (let i = 0; i < length; i++) {
    const j = (i + 1) % length;
    const u = a.faces[a.loop[i]],
      v = a.faces[a.loop[j]];
    const p = b.faces[b.loop[other(i)]] + count,
      q = b.faces[b.loop[other(j)]] + count;
    faces.set([v, u, p, v, p, q], 2 * size + 6 * i);
    colors.push(a.colors[Math.floor(a.loop[i] / 3)], b.colors[Math.floor(b.loop[other(j)] / 3)]);
  }
  return { verts, faces, colors, source: a.source.concat(b.source) };
}
