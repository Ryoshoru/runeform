import { Vector3 } from 'three';

// Wall probes need only the closest face and distance. Walk the single,
// ungrouped spatial() tree in its original split order so ties on an edge
// still select the same face. Use the same double-sided Three intersection.
export function wallRay({ verts, faces }, tree, near) {
  const path = [];
  tree.traverse((depth, leaf, box, index, count) => {
    const node = { box, axis: index, count: leaf ? count : 0, left: null, right: null };
    if (depth) {
      const parent = path[depth - 1];
      if (!parent.left) parent.left = node;
      else parent.right = node;
    }
    path[depth] = node;
  });
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    point = new Vector3();
  const closest = { faceIndex: -1, distance: Infinity };
  // Reuse the slab directions across every box visited by the ray.
  let ix, iy, iz, x, y, z;
  function visit(node, ray) {
    const { box } = node,
      { origin } = ray;
    // A parallel ray on a boundary gives 0 * Infinity. In that case
    // the boundary adds no constraint, so leave that end of the range alone.
    let lo = near,
      hi = closest.distance;
    const x0 = (box[x] - origin.x) * ix,
      x1 = (box[3 - x] - origin.x) * ix;
    if (x0 > lo) lo = x0;
    if (x1 < hi) hi = x1;
    if (lo > hi) return;
    const y0 = (box[y] - origin.y) * iy,
      y1 = (box[5 - y] - origin.y) * iy;
    if (y0 > lo) lo = y0;
    if (y1 < hi) hi = y1;
    if (lo > hi) return;
    const z0 = (box[z] - origin.z) * iz,
      z1 = (box[7 - z] - origin.z) * iz;
    if (z0 > hi || z1 < lo) return;
    if (node.left) {
      const forward = ray.direction.getComponent(node.axis) >= 0;
      visit(forward ? node.left : node.right, ray);
      visit(forward ? node.right : node.left, ray);
      return;
    }
    for (let j = node.axis; j < node.axis + node.count; j++) {
      const f = tree.resolveTriangleIndex(j);
      a.fromArray(verts, 3 * faces[3 * f]);
      b.fromArray(verts, 3 * faces[3 * f + 1]);
      c.fromArray(verts, 3 * faces[3 * f + 2]);
      if (!ray.intersectTriangle(a, b, c, false, point)) continue;
      const distance = ray.origin.distanceTo(point);
      if (distance >= near && distance < closest.distance) {
        closest.distance = distance;
        closest.faceIndex = f;
      }
    }
  }
  return (ray) => {
    closest.distance = Infinity;
    ix = 1 / ray.direction.x;
    iy = 1 / ray.direction.y;
    iz = 1 / ray.direction.z;
    x = ix < 0 ? 3 : 0;
    y = iy < 0 ? 4 : 1;
    z = iz < 0 ? 5 : 2;
    visit(path[0], ray);
    return closest.distance < Infinity ? closest : null;
  };
}
