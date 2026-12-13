import { Ray, Vector3 } from 'three';
import { bounds } from './geometry.js';

// Quick warning for a proper edge crossing the interior of a triangle.
// This is deliberately not a certificate. Tangencies, coplanar overlaps
// and very small intersections may not register.
export function crosses({ verts, faces }) {
  const { size } = bounds(verts);
  const x = size.indexOf(Math.max(...size)),
    y = (x + 1) % 3,
    z = (x + 2) % 3;
  const boxes = new Float32Array(faces.length * 2);
  const order = Uint32Array.from({ length: faces.length / 3 }, (_, i) => 6 * i);
  for (const offset of order) {
    const i = offset / 2,
      a = faces[i] * 3,
      b = faces[i + 1] * 3,
      c = faces[i + 2] * 3;
    for (let k = 0; k < 3; k++) {
      boxes[offset + k] = Math.min(verts[a + k], verts[b + k], verts[c + k]);
      boxes[offset + k + 3] = Math.max(verts[a + k], verts[b + k], verts[c + k]);
    }
  }
  order.sort((a, b) => boxes[a + x] - boxes[b + x]);
  const ray = new Ray(),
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
      ray.origin.fromArray(verts, 3 * faces[a + k]);
      end.fromArray(verts, 3 * faces[a + ((k + 1) % 3)]);
      ray.direction.subVectors(end, ray.origin);
      const length = ray.direction.length();
      if (!length) continue;
      ray.direction.divideScalar(length);
      if (!ray.intersectTriangle(p, q, r, false, point)) continue;
      const t = point.distanceTo(ray.origin) / length;
      if (t > 1e-5 && t < 1 - 1e-5) return true;
    }
    return false;
  }
  let budget = 10000000;
  for (let i = 0; i < order.length; i++) {
    const a = order[i];
    for (let j = i + 1; j < order.length; j++) {
      const b = order[j];
      if (boxes[b + x] > boxes[a + x + 3]) break;
      if (--budget === 0) return null;
      if (
        boxes[a + y] > boxes[b + y + 3] ||
        boxes[a + 3 + y] < boxes[b + y] ||
        boxes[a + z] > boxes[b + z + 3] ||
        boxes[a + 3 + z] < boxes[b + z]
      )
        continue;
      const left = a / 2,
        right = b / 2;
      let shared = 0;
      for (let k = 0; k < 3; k++) {
        const v = faces[left + k];
        if (v === faces[right] || v === faces[right + 1] || v === faces[right + 2]) shared++;
      }
      if (shared < 2 && (pierces(left, right) || pierces(right, left))) return true;
    }
  }
  return false;
}
