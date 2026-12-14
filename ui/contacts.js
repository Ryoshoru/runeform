import { DoubleSide, Ray, Vector3 } from 'three';
import { bounds, connectedVertices } from './geometry.js';
import { spatial } from './intersections.js';

// Default and animated triangle corners correspond, even when smoothing
// and sealing later replace the topology. Group low corners in the rest
// pose so a lifted foot is still identifiable after a step.
export function solePoints(rest, posed) {
  const points = [];
  if (rest.length !== posed.faces.length * 3) return points;
  const band = Math.max(0.5, bounds(rest).size[2] * 0.07);
  const seen = new Set();
  for (let i = 0; i < posed.faces.length; i++) {
    const j = posed.faces[i] * 3;
    if (rest[3 * i + 2] > band || seen.has(j)) continue;
    seen.add(j);
    points.push({ x: posed.verts[j], y: posed.verts[j + 1], radius: 0 });
  }
  return points;
}

// Keep the automatic pass out of the flat seat used by the base. A
// shoulder around a flattened sole otherwise becomes a hollow ring.
export const seatBand = 0.65;
export function raisedContacts(rest, posed, mesh, embed, wall = 0.5, marks = []) {
  // A marker-mask change can break corner correspondence. Still accept
  // explicit face selections on the prepared mesh.
  if (rest.length !== posed.faces.length * 3) rest = [];
  const height = bounds(rest.length ? rest : mesh.verts).size[2];
  const band = Math.max(0.35, height * 0.055);
  // A coarse cell can join neighbouring shoes in the bind pose. Small
  // cells bridge seams, while actual face edges join long sole triangles.
  const cell = Math.max(0.45, height * 0.014);
  const bins = new Map();
  const cornerBins = new Map();
  for (let i = 0; i < rest.length; i += 3) {
    if (rest[i + 2] > band) continue;
    const id = posed.faces[i / 3];
    if (cornerBins.has(id)) continue;
    const x = Math.round(rest[i] / cell),
      y = Math.round(rest[i + 1] / cell);
    // Distinguish neighbouring soles when only one lifts off the bed.
    // Edges below still link a single tilted sole across height bands.
    const z = Math.floor(posed.verts[3 * id + 2] / band);
    const key = [x, y, z].join(',');
    if (!bins.has(key)) bins.set(key, { x, y, z, key, links: new Set(), points: [] });
    cornerBins.set(id, bins.get(key));
    bins.get(key).points.push(new Vector3().fromArray(posed.verts, 3 * id));
  }
  // Keep the corners of a broad, sparsely triangulated sole together.
  for (let i = 0; i < posed.faces.length; i++) {
    const a = cornerBins.get(posed.faces[i]);
    const b = cornerBins.get(posed.faces[i % 3 === 2 ? i - 2 : i + 1]);
    if (a && b && a !== b) {
      a.links.add(b.key);
      b.links.add(a.key);
    }
  }
  const groups = [];
  for (const [key, bin] of bins) {
    bins.delete(key);
    const points = [],
      queue = [bin];
    while (queue.length) {
      const { x, y, z, links, points: local } = queue.pop();
      for (const point of local) points.push(point);
      for (let u = x - 1; u <= x + 1; u++)
        for (let v = y - 1; v <= y + 1; v++) {
          for (let w = z - 1; w <= z + 1; w++) links.add([u, v, w].join(','));
        }
      for (const k of links) {
        if (bins.has(k)) {
          queue.push(bins.get(k));
          bins.delete(k);
        }
      }
    }
    if (points.length >= 2) groups.push(points);
  }
  const contacts = [];
  const ray = new Ray(new Vector3(), new Vector3(0, 0, 1));
  let tree;
  const blocked = new Set();
  const selected = new Set();
  for (const [face, sign] of marks) {
    if (face * 3 >= mesh.faces.length) continue;
    (sign < 0 ? blocked : selected).add(face);
  }
  function probe(x, y, z, manual) {
    tree ??= spatial(mesh);
    ray.origin.set(x, y, -1);
    const hit = tree.raycastFirst(ray, DoubleSide);
    if (!hit || Math.abs(hit.point.z - z) > band + wall || hit.point.z <= embed + 0.02) return;
    if (manual && !selected.has(hit.faceIndex)) return;
    if (blocked.has(hit.faceIndex)) return { blocked: true };
    const bottom = hit.point.z;
    ray.origin.set(x, y, bottom + 0.001);
    const exit = tree.raycastFirst(ray, DoubleSide);
    if (!exit || exit.distance < 0.16) return;
    const depth = Math.min(exit.distance * 0.52, Math.max(0.38, wall));
    return { x, y, bottom, z: bottom + depth, manual };
  }
  function add(points, manual) {
    const center = new Vector3();
    let low = Infinity;
    for (const p of points) {
      center.add(p);
      low = Math.min(low, p.z);
    }
    center.divideScalar(points.length);
    if (!manual && low <= embed + seatBand) return;
    const probes = manual ? [] : [center];
    for (let i = 0; i < points.length; i += Math.ceil(points.length / 40)) {
      if (manual) {
        probes.push(points[i]);
        continue;
      }
      probes.push(points[i].clone().lerp(center, 0.24));
      probes.push(points[i].clone().lerp(center, 0.55));
    }
    const anchors = [];
    for (const { x, y, z } of probes) {
      const candidate = probe(x, y, z, manual);
      if (!candidate) continue;
      // A blocked sole should not simply move its rise to the next toe.
      if (candidate.blocked) return;
      if (anchors.some((p) => Math.hypot(p.x - x, p.y - y) < 0.38)) continue;
      anchors.push(candidate);
    }
    if (!anchors.length) return;
    anchors.sort((a, b) => a.bottom - b.bottom);
    const min = anchors[0].bottom;
    if (!manual && min <= embed + seatBand) return;
    const patch = anchors.filter((p) => p.bottom < min + Math.max(0.7, band * 0.5));
    const mean = patch
      .reduce((p, a) => p.add(new Vector3(a.x, a.y, 0)), new Vector3())
      .divideScalar(patch.length);
    const distance = (p) => Math.hypot(p.x - mean.x, p.y - mean.y);
    const best = patch.reduce((a, b) => (distance(a) < distance(b) ? a : b));
    const core = Math.max(
      1.5,
      wall * 2,
      Math.min(7, height * 0.036),
      ...patch.map(distance).map((d) => Math.min(d + 0.5, height * 0.09)),
    );
    if (contacts.some((p) => Math.hypot(p.x - best.x, p.y - best.y) < Math.max(core, p.core) * 1.25)) return;
    const radius = core + Math.max(3, core * 1.25, Math.min(best.bottom * 0.85, height * 0.14));
    contacts.push({ ...best, core, radius, patch });
  }
  // Manual strokes take priority and can pick an underside outside the
  // original ground band. Adjacent dabs share a single terrain shoulder.
  if (selected.size) {
    const faces = [];
    for (const f of selected) faces.push(mesh.faces[3 * f], mesh.faces[3 * f + 1], mesh.faces[3 * f + 2]);
    const roots = connectedVertices(mesh.verts.length / 3, faces);
    const islands = new Map(),
      tmp = new Vector3();
    for (let i = 0; i < faces.length; i += 3) {
      const root = roots[faces[i]];
      const p = new Vector3();
      for (let j = 0; j < 3; j++) p.add(tmp.fromArray(mesh.verts, faces[i + j] * 3));
      if (!islands.has(root)) islands.set(root, []);
      islands.get(root).push(p.divideScalar(3));
    }
    for (const island of [...islands.values()].sort((a, b) => b.length - a.length).slice(0, 32))
      add(island, true);
  }
  for (const group of groups.sort((a, b) => b.length - a.length).slice(0, 24)) add(group, false);
  return contacts;
}

// A wide, continuous shoulder runs up to the sampled sole patch. Blend
// neighbouring heights instead of switching abruptly at a toe silhouette.
export function moundField(contacts, crown, embed) {
  const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  return (x, y, relief) => {
    let raised = relief;
    for (const c of contacts) {
      const d = Math.hypot(x - c.x, y - c.y);
      if (d >= c.radius) continue;
      let sum = 0,
        w = 0;
      for (const p of c.patch ?? [c]) {
        const weight = 1 / (0.4 + (x - p.x) ** 2 + (y - p.y) ** 2);
        w += weight;
        sum += p.z * weight;
      }
      const top = sum / w + crown - embed;
      const weight = 1 - ease((d - c.core * 0.83) / (c.radius - c.core * 0.83));
      const pattern = ease((d - c.core * 0.5) / c.core);
      raised = Math.max(raised, relief + (top - relief + (relief - crown) * pattern) * weight);
    }
    return raised;
  };
}
