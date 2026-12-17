import { Matrix4, Vector3 } from 'three';
import { spatial } from './intersections.js';

// Keep anchors in the unjoined print mesh's millimetres. A union can
// replace the very faces on which the next edit needs to land.
export function bridgeSurface(mesh, review, id) {
  const sources = new Uint32Array(review.items[id].count);
  const faces = new Uint32Array(sources.length * 3);
  let at = 0;
  review.labels.forEach((piece, i) => {
    if (piece !== id) return;
    sources[at] = i;
    faces.set(mesh.faces.subarray(3 * i, 3 * i + 3), 3 * at++);
  });
  const tree = spatial({ verts: mesh.verts, faces });
  tree.geometry.boundsTree = tree;
  return { tree, sources };
}

export function nearestBridge(body, detail, piece, profile) {
  const a = {}, b = {};
  const hit = body.tree.closestPointToGeometry(detail.tree.geometry, new Matrix4(), a, b);
  if (!hit || !(hit.distance > 0 && hit.distance < Infinity))
    throw Error('No clear gap for piece ' + piece.id + '.');
  const radius = Math.min(
    2,
    Math.max(0.22, 0.45 * Math.max(...piece.max.map((x, i) => x - piece.min[i]))),
    Math.max(profile.sla ? 0.35 : 0.5, profile.wall, hit.distance / 12),
  );
  return {
    id: piece.id,
    body: a.point.toArray(),
    detail: b.point.toArray(),
    diameter: 2 * radius,
    depth: radius * 0.7,
  };
}

export function validBridges(bridges, attached) {
  const point = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
  const range = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
  return Array.isArray(attached) && Array.isArray(bridges) && bridges.length <= 128 &&
    bridges.every((b) => b && attached.includes(b.id) && point(b.body) && point(b.detail) &&
      range(b.diameter, 0.1, 8) && range(b.depth, 0.01, 4)) &&
    new Set(bridges.map((b) => b.id)).size === bridges.length;
}

export function pillar(bridge) {
  const start = new Vector3().fromArray(bridge.body);
  const direction = new Vector3().fromArray(bridge.detail).sub(start);
  const span = direction.length();
  direction.normalize();
  start.addScaledVector(direction, -bridge.depth);
  return { start, direction, span, length: span + 2 * bridge.depth, radius: bridge.diameter / 2 };
}

export function anchoredPillar(body, detail, bridge) {
  const rod = pillar(bridge);
  if (!(rod.span > 1e-5 && Number.isFinite(rod.span))) throw Error('Choose two distinct bridge points.');
  function anchor(surface, point) {
    const hit = surface.tree.closestPointToPoint(new Vector3().fromArray(point), {});
    if (!hit || hit.distance > 0.0001)
      throw Error('Bridge endpoint is off the selected surface. Place it again.');
    return surface.sources[hit.faceIndex];
  }
  anchor(body, bridge.body);
  return { ...rod, face: anchor(detail, bridge.detail) };
}
