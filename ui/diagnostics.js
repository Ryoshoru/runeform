import { Vector3 } from 'three';
import { crossings, spatial } from './intersections.js';
import { walls } from './analysis.js';
import { cupCheck, resinChecks } from './resin.js';

export async function diagnose(mesh, mode, target, measured) {
  const colors = new Uint32Array(mesh.faces.length / 3);
  if (mode === 'walls') {
    const { values, thin, unknown, thinArea } = measured ?? (await walls(mesh, target));
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      colors[i] =
        v < 0 ? 0x858698 : v < target * 0.7 ? 0xf24752 : v + 0.0001 < target ? 0xffac41 : 0x47c5ad;
    }
    return { colors, mode, thin, unknown, thinArea, target, values };
  }
  if (mode === 'crossings') {
    const { pairs, complete } = crossings(mesh);
    colors.fill(0x677589);
    for (const [a, b] of pairs) colors[a] = colors[b] = 0xff485c;
    return { colors, mode, count: pairs.length, complete };
  }
  if (mode === 'resin') {
    const { minima, overhangs, risk } = resinChecks(mesh);
    for (let i = 0; i < risk.length; i++) colors[i] = [0x5c8294, 0xffac41, 0xff485c][risk[i]];
    return { colors, mode, minima, overhangs, ...cupCheck(mesh) };
  }
  return null;
}

export function deviation({ faces, verts }, original) {
  const tree = spatial(original),
    point = new Vector3(),
    v = new Vector3();
  const values = new Float32Array(faces.length / 3),
    colors = new Uint32Array(values.length);
  let peak = 0;
  for (let i = 0; i < values.length; i++) {
    point.set(0, 0, 0);
    for (let k = 0; k < 3; k++) point.add(v.fromArray(verts, 3 * faces[i * 3 + k]));
    const d = tree.closestPointToPoint(point.divideScalar(3)).distance;
    values[i] = d;
    peak = Math.max(peak, d);
    colors[i] = d < 0.1 ? 0x47c5ad : d <= 0.5 ? 0xffac41 : 0xf24752;
  }
  return { mode: 'deviation', colors, values, peak };
}

// Wall rays skip faces that share a vertex. For pointed details inspect the
// ring of incident edges instead. Estimate the diameter one target depth in.
export function tips({ faces, verts }, target) {
  const ring = Array.from({ length: verts.length / 3 }, () => []);
  for (let i = 0; i < faces.length; i++) ring[faces[i]].push(i);
  const colors = new Uint32Array(faces.length / 3).fill(0x697684);
  let count = 0;
  const axis = new Vector3(),
    tip = new Vector3();
  for (let i = 0; i < ring.length; i++) {
    const edges = ring[i];
    if (edges.length < 3 || edges.length > 100) continue;
    tip.fromArray(verts, i * 3);
    axis.set(0, 0, 0);
    const rays = edges.map((k) => {
      const v = faces[k % 3 === 2 ? k - 2 : k + 1];
      const ray = new Vector3().fromArray(verts, 3 * v).sub(tip);
      axis.add(ray.clone().normalize());
      return ray;
    });
    if (axis.length() < 0.85 * edges.length) continue;
    axis.normalize();
    if (!rays.every((v) => v.dot(axis) > target)) continue;
    for (const v of rays) v.multiplyScalar(target / v.dot(axis));
    if (rays.some((a) => rays.some((b) => a.distanceTo(b) >= target))) continue;
    count++;
    for (const k of edges) colors[Math.floor(k / 3)] = 0xffac41;
  }
  return { mode: 'tips', target, count, colors };
}
