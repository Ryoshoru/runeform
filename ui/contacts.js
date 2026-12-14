import { DoubleSide, Ray, Vector3 } from 'three';
import { bounds } from './geometry.js';
import { spatial } from './intersections.js';

// Default and animated triangle corners correspond, even when smoothing
// and sealing later replace the topology. Group low corners in the rest
// pose so a lifted foot is still identifiable after a step.
export function raisedContacts(rest, posed, mesh, embed, wall = 0.5) {
  if (rest.length !== posed.faces.length * 3) return [];
  const height = bounds(rest).size[2];
  const band = Math.max(0.35, height * 0.04);
  const cell = Math.max(1.5, height * 0.055);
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
  for (const group of groups.sort((a, b) => b.length - a.length).slice(0, 12)) {
    const center = new Vector3();
    let low = Infinity;
    for (const point of group) {
      center.add(point);
      low = Math.min(low, point.z);
    }
    center.divideScalar(group.length);
    if (low <= embed) continue;
    tree ??= spatial(mesh);
    // Probe the actual repaired underside, preferring a wide contact near
    // the centre. Never bridge up to an unrelated surface above the foot.
    const probes = [center];
    for (let i = 0; i < group.length; i += Math.ceil(group.length / 24))
      probes.push(group[i].clone().lerp(center, 0.28));
    let best;
    for (const { x, y, z } of probes) {
      ray.origin.set(x, y, -1);
      const hit = tree.raycastFirst(ray, DoubleSide);
      if (!hit || Math.abs(hit.point.z - z) > band + wall || hit.point.z <= embed) continue;
      const bottom = hit.point.z;
      const radius = Math.max(1.25, wall * 2, Math.min(5, height * 0.025 + bottom * 0.035));
      ray.origin.set(x, y, bottom + 0.001);
      const exit = tree.raycastFirst(ray, DoubleSide);
      if (!exit || exit.distance < 0.24) continue;
      const depth = Math.min(exit.distance * 0.65, radius * 0.6);
      const score = depth - 0.1 * Math.hypot(center.x - x, center.y - y) - 0.25 * (bottom - low);
      if (!best || score > best.score) best = { x, y, z: bottom + depth, bottom, radius, score };
    }
    if (!best || contacts.some((p) => Math.hypot(p.x - best.x, p.y - best.y) < p.core + best.radius))
      continue;
    // A broad shoulder blends into the selected relief. Grow the contact
    // patch with the sole width, limiting the influence of stray toes.
    const span = group.map((p) => Math.hypot(p.x - best.x, p.y - best.y)).sort((a, b) => a - b);
    const core = Math.max(best.radius, Math.min(best.radius * 2.2, span[Math.floor(span.length * 0.75)]));
    const radius = core + Math.max(3, core * 1.35, Math.min(best.bottom * 1.25, height * 0.28));
    contacts.push({ ...best, core, radius });
  }
  return contacts;
}

// Raise the terrain itself. Probe the sealed underside where the mound
// meets the foot, keeping the surface pattern on the sloping shoulders.
export function moundField(mesh, contacts, crown, embed) {
  const tree = spatial(mesh);
  const ray = new Ray(new Vector3(), new Vector3(0, 0, 1));
  const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  return (x, y, relief) => {
    let raised = relief;
    for (const c of contacts) {
      const d = Math.hypot(x - c.x, y - c.y);
      if (d >= c.radius) continue;
      const weight = 1 - ease((d - c.core * 0.45) / (c.radius - c.core * 0.45));
      let top = c.z;
      const fit = 1 - ease((d - c.core * 0.7) / (c.core * 0.65));
      if (fit > 0) {
        ray.origin.set(x, y, -1);
        const hit = tree.raycastFirst(ray, DoubleSide);
        if (hit && Math.abs(hit.point.z - c.bottom) < c.core * 0.8) {
          const overlap = Math.min(c.z - c.bottom, Math.max(embed, 0.28));
          top += (hit.point.z + overlap - top) * fit;
        }
      }
      const lift = top + crown - embed;
      const patterned = relief + (lift - crown) * weight;
      raised = Math.max(raised, patterned + (lift - patterned) * fit * weight);
    }
    return raised;
  };
}
