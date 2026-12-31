import { Ray } from 'three/src/math/Ray.js';
import { Vector3 } from 'three/src/math/Vector3.js';
import { wallRay } from './wallRay.js';

const points = [
  [1 / 3, 1 / 3, 1 / 3],
  [0.6, 0.2, 0.2],
  [0.2, 0.6, 0.2],
  [0.2, 0.2, 0.6],
];
// Sample from the exterior into the part. Ignore grazing hits, nearby
// folds facing the wrong way and adjacent triangles at a sharp corner.
export function probeWalls({ verts, faces, normals, target, epsilon, protect, lanes }, tree, lane) {
  const count = faces.length / 3;
  const protectedFaces = protect ? new Uint8Array(count) : null;
  const normal = new Vector3();
  const a = new Vector3(),
    b = a.clone(),
    c = a.clone(),
    ray = new Ray();
  const values = new Float32Array(count).fill(-1),
    opposite = new Int32Array(count).fill(-1);
  const first = wallRay({ verts, faces }, tree, epsilon);
  // Interleave neighbouring faces so a dense or concave region cannot
  // concentrate all its long rays in one worker.
  for (let i = lane; i < count; i += lanes) {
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
      if (values[i] < 0 || hit.distance < values[i]) {
        values[i] = hit.distance;
        opposite[i] = hit.faceIndex;
      }
    }
  }
  return { values, opposite, protectedFaces };
}
