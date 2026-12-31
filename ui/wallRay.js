import { Vector3 } from 'three/src/math/Vector3.js';

// Pack the public depth-first traversal once for all probe workers. The
// left child immediately follows its parent. Splits store an axis and
// right child, leaves store a triangle range. Preserve order for edge ties.
export function wallTree(tree, faceCount) {
  let size = 0;
  tree.traverse(() => {
    size++;
  });
  const boxes = new Float32Array(6 * size);
  const index = new Uint32Array(size),
    right = new Uint32Array(size),
    count = new Uint32Array(size);
  const path = [];
  let node = 0;
  tree.traverse((depth, leaf, box, offset, length) => {
    boxes.set(box, 6 * node);
    index[node] = offset;
    if (leaf) count[node] = length;
    if (depth && node !== path[depth - 1] + 1) right[path[depth - 1]] = node;
    path[depth] = node++;
  });
  const triangles = new Uint32Array(faceCount);
  for (let i = 0; i < faceCount; i++) triangles[i] = tree.resolveTriangleIndex(i);
  return { boxes, index, right, count, triangles };
}

export function wallRay({ verts, faces }, { boxes, index, right, count, triangles }, near) {
  const point = new Vector3(),
    a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  // Multiple rays visit each leaf. Resolve its corners once in BVH
  // order, with one Vector3 per vertex. Cap this scratch space per lane.
  const corners = faces.length <= 240000 ? new Array(faces.length) : null;
  if (corners) {
    const points = new Array(verts.length / 3);
    for (let j = 0; j < triangles.length; j++) {
      const k = 3 * triangles[j];
      for (let i = 0; i < 3; i++) {
        const v = faces[k + i];
        corners[j * 3 + i] = points[v] ??= new Vector3().fromArray(verts, 3 * v);
      }
    }
  }
  const closest = { faceIndex: -1, distance: Infinity };
  // Reuse the slab directions across every box visited by the ray.
  let ix, iy, iz, x, y, z;
  function visit(node, ray) {
    const base = 6 * node,
      origin = ray.origin;
    // A parallel ray on a boundary gives 0 * Infinity. In that case
    // the boundary adds no constraint, so leave that end of the range alone.
    let lo = near,
      hi = closest.distance;
    const x0 = (boxes[base + x] - origin.x) * ix,
      x1 = (boxes[base + 3 - x] - origin.x) * ix;
    if (x0 > lo) lo = x0;
    if (x1 < hi) hi = x1;
    if (lo > hi) return;
    const y0 = (boxes[base + y] - origin.y) * iy,
      y1 = (boxes[base + 5 - y] - origin.y) * iy;
    if (y0 > lo) lo = y0;
    if (y1 < hi) hi = y1;
    if (lo > hi) return;
    const z0 = (boxes[base + z] - origin.z) * iz,
      z1 = (boxes[base + 7 - z] - origin.z) * iz;
    if (z0 > hi || z1 < lo) return;
    const start = index[node],
      other = right[node];
    if (other) {
      const forward = ray.direction.getComponent(start) >= 0;
      visit(forward ? node + 1 : other, ray);
      visit(forward ? other : node + 1, ray);
      return;
    }
    for (let j = start; j < start + count[node]; j++) {
      if (corners) {
        const k = 3 * j;
        if (!ray.intersectTriangle(corners[k], corners[k + 1], corners[k + 2], false, point)) continue;
      } else {
        const k = 3 * triangles[j];
        a.fromArray(verts, 3 * faces[k]);
        b.fromArray(verts, 3 * faces[k + 1]);
        c.fromArray(verts, 3 * faces[k + 2]);
        if (!ray.intersectTriangle(a, b, c, false, point)) continue;
      }
      const distance = ray.origin.distanceTo(point);
      if (distance >= near && distance < closest.distance) {
        closest.distance = distance;
        closest.faceIndex = triangles[j];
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
    visit(0, ray);
    return closest.distance < Infinity ? closest : null;
  };
}
