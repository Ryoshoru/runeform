import { Ray } from 'three/src/math/Ray.js';
import { Vector3 } from 'three/src/math/Vector3.js';
import { wallRay } from './wallRay.js';

// Shared by the print worker and helpers. Computing the unit normals
// here avoids sending three doubles per face to every helper.
export function faceNormal(n, a, b, verts, faces, i) {
  a.fromArray(verts, 3 * faces[i]);
  b.fromArray(verts, 3 * faces[i + 1]).sub(a);
  return n
    .fromArray(verts, 3 * faces[i + 2])
    .sub(a)
    .cross(b)
    .negate();
}

const points = [
  [1 / 3, 1 / 3, 1 / 3],
  [0.6, 0.2, 0.2],
  [0.2, 0.6, 0.2],
  [0.2, 0.2, 0.6],
];
// Sample from the exterior into the part. Ignore grazing hits, nearby
// folds facing the wrong way and adjacent triangles at a sharp corner.
export function probeWalls(
  { verts, faces, normals, target, epsilon, protect, lanes },
  tree,
  lane,
  compact = false,
) {
  const count = faces.length / 3;
  const protectedFaces = protect ? new Uint8Array(count) : null;
  const normal = new Vector3();
  const a = new Vector3(),
    b = a.clone(),
    c = a.clone(),
    ray = new Ray();
  if (!normals) {
    normals = new Float64Array(faces.length);
    for (let i = 0; i < faces.length; i += 3)
      faceNormal(normal, a, b, verts, faces, i).normalize().toArray(normals, i);
  }
  // The local lane owns the final arrays. Helpers return only their
  // samples, but protection can also affect faces outside their lane.
  const length = compact ? Math.ceil((count - lane) / lanes) : count;
  const values = new Float32Array(length).fill(-1),
    opposite = new Int32Array(length).fill(-1);
  const first = wallRay({ verts, faces }, tree, epsilon);
  // Interleave neighbouring faces so a dense or concave region cannot
  // concentrate all its long rays in one worker.
  for (let i = lane; i < count; i += lanes) {
    const slot = compact ? (i - lane) / lanes : i;
    a.fromArray(verts, 3 * faces[3 * i]);
    b.fromArray(verts, 3 * faces[3 * i + 1]);
    c.fromArray(verts, 3 * faces[3 * i + 2]);
    ray.direction.fromArray(normals, 3 * i).negate();
    for (const [x, y, z] of points) {
      ray.origin.copy(a).multiplyScalar(x).addScaledVector(b, y).addScaledVector(c, z);
      const hit = first(ray);
      if (
        !hit ||
        hit.faceIndex === i ||
        normal.fromArray(normals, 3 * hit.faceIndex).dot(ray.direction) < 0.35
      )
        continue;
      let adjacent = false;
      for (let j = 0; j < 3; j++)
        for (let k = 0; k < 3; k++) if (faces[3 * i + j] === faces[3 * hit.faceIndex + k]) adjacent = true;
      if (adjacent) continue;
      if (protectedFaces && hit.distance + 0.0001 >= target) {
        protectedFaces[i] = 1;
        protectedFaces[hit.faceIndex] = 1;
      }
      if (values[slot] < 0 || hit.distance < values[slot]) {
        values[slot] = hit.distance;
        opposite[slot] = hit.faceIndex;
      }
    }
  }
  return { values, opposite, protectedFaces };
}
