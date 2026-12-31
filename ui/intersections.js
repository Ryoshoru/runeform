import { Ray, Vector3, BufferGeometry, BufferAttribute, Box3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export function spatial(mesh) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(mesh.verts, 3));
  g.setIndex(new BufferAttribute(mesh.faces, 1));
  return new MeshBVH(g, { indirect: true });
}
// Quick warning for a proper edge crossing the interior of a triangle.
// This is deliberately not a certificate. Tangencies, coplanar overlaps
// and very small intersections may not register.
export function crosses(mesh) {
  const result = crossings(mesh, true);
  return result.complete ? result.pairs.length > 0 : null;
}

export function crossings(
  { verts, faces },
  first = false,
  previous = null,
  tree = spatial({ verts, faces }),
) {
  // A pair of untouched triangles has exactly the same intersection as
  // before. During a local edit only query triangles whose vertices moved.
  let dirty = null,
    changes = 0;
  if (previous) {
    dirty = new Uint8Array(faces.length / 3);
    const old = previous.verts;
    for (let i = 0; i < faces.length; i++) {
      const v = 3 * faces[i];
      if (verts[v] !== old[v] || verts[v + 1] !== old[v + 1] || verts[v + 2] !== old[v + 2]) {
        dirty[Math.floor(i / 3)] = 1;
        changes++;
        i += 2 - (i % 3);
      }
    }
  }
  const pairs = previous ? previous.pairs.filter(([a, b]) => !dirty[a] && !dirty[b]) : [];
  const box = new Box3(),
    tmp = new Vector3();
  const ray = new Ray(),
    normal = new Vector3(),
    edge = new Vector3(),
    point = new Vector3(),
    p = new Vector3(),
    q = new Vector3(),
    r = new Vector3(),
    end = new Vector3();
  function pierces(a, b) {
    p.fromArray(verts, 3 * faces[b]);
    q.fromArray(verts, 3 * faces[b + 1]);
    r.fromArray(verts, 3 * faces[b + 2]);
    for (let k = 0; k < 3; k++) {
      // An edge ending on a shared corner cannot pierce that triangle's
      // interior. Near-coplanar rays can otherwise give numerical false hits.
      const i = faces[a + k],
        j = faces[a + ((k + 1) % 3)];
      if (
        i === faces[b] ||
        i === faces[b + 1] ||
        i === faces[b + 2] ||
        j === faces[b] ||
        j === faces[b + 1] ||
        j === faces[b + 2]
      )
        continue;
      ray.origin.fromArray(verts, 3 * faces[a + k]);
      end.fromArray(verts, 3 * faces[a + ((k + 1) % 3)]);
      ray.direction.subVectors(end, ray.origin);
      const length = ray.direction.length();
      if (!length) continue;
      ray.direction.divideScalar(length);
      if (!ray.intersectTriangle(p, q, r, false, point)) continue;
      normal.subVectors(q, p).cross(edge.subVectors(r, p));
      if (Math.abs(normal.dot(ray.direction)) <= normal.length() * 1e-10) continue;
      const t = point.distanceTo(ray.origin) / length;
      if (t > 1e-5 && t < 1 - 1e-5) return true;
    }
    return false;
  }
  let budget = 30000000,
    left = 0;
  const query = {
    intersectsBounds: (b) => box.intersectsBox(b),
    intersectsRange: (offset, count) => {
      for (let index = offset; index < offset + count; index++) {
        const right = tree.resolveTriangleIndex(index) * 3;
        if (right === left || (right < left && (!dirty || dirty[right / 3]))) continue;
        const pa = 3 * faces[right],
          pb = 3 * faces[right + 1],
          pc = 3 * faces[right + 2];
        if (
          (verts[pa] < box.min.x && verts[pb] < box.min.x && verts[pc] < box.min.x) ||
          (verts[pa] > box.max.x && verts[pb] > box.max.x && verts[pc] > box.max.x) ||
          (verts[pa + 1] < box.min.y && verts[pb + 1] < box.min.y && verts[pc + 1] < box.min.y) ||
          (verts[pa + 1] > box.max.y && verts[pb + 1] > box.max.y && verts[pc + 1] > box.max.y) ||
          (verts[pa + 2] < box.min.z && verts[pb + 2] < box.min.z && verts[pc + 2] < box.min.z) ||
          (verts[pa + 2] > box.max.z && verts[pb + 2] > box.max.z && verts[pc + 2] > box.max.z)
        )
          continue;
        if (--budget === 0 || pairs.length >= 50000) return true;
        let shared = 0;
        for (let k = 0; k < 3; k++) {
          const v = faces[left + k];
          if (v === faces[right] || v === faces[right + 1] || v === faces[right + 2]) shared++;
        }
        if (shared < 2 && (pierces(left, right) || pierces(right, left))) {
          pairs.push([Math.min(left, right) / 3, Math.max(left, right) / 3]);
          if (first) return true;
        }
      }
      return false;
    },
  };
  // Flatten the depth-first traversal for full scans and edits touching
  // over 2.5% of faces. Small rollbacks cost less with direct shapecasts.
  // Skip a disjoint subtree in one step without constructing per-query
  // Box3 objects. Visit leaves in the same order as shapecast.
  const scan =
    !first && tree.traverse && (!previous || changes > faces.length / 120)
      ? boxQuery(tree, box, query.intersectsRange)
      : () => tree.shapecast(query);
  for (; left < faces.length; left += 3) {
    if (dirty && !dirty[left / 3]) continue;
    box.makeEmpty();
    for (let k = 0; k < 3; k++) box.expandByPoint(tmp.fromArray(verts, 3 * faces[left + k]));
    if (scan()) return { pairs, complete: budget > 0 && pairs.length < 50000 };
  }
  return { pairs, complete: true };
}

function boxQuery(tree, target, range) {
  const nodes = [],
    parents = [];
  tree.traverse((depth, leaf, box, offset, count) => {
    while (parents.length > depth) parents.pop().end = nodes.length;
    const node = { box, offset, count: leaf ? count : 0, end: nodes.length + 1 };
    if (!leaf) parents.push(node);
    nodes.push(node);
  });
  for (const n of parents) n.end = nodes.length;
  const { min, max } = target;
  return () => {
    let i = 0;
    while (i < nodes.length) {
      const n = nodes[i],
        b = n.box;
      if (b[0] > max.x || b[3] < min.x || b[1] > max.y || b[4] < min.y || b[2] > max.z || b[5] < min.z) {
        i = n.end;
        continue;
      }
      if (n.count && range(n.offset, n.count)) return true;
      i++;
    }
    return false;
  };
}
