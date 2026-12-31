import { Vector3 } from 'three';
import { faceNormal } from './wallProbes.js';
import { wallScans } from './wallPool.js';
import { bounds } from './geometry.js';
import { crossings, spatial } from './intersections.js';

export function triangles({ verts, faces }) {
  const normals = [],
    areas = [],
    a = new Vector3(),
    b = new Vector3();
  for (let i = 0; i < faces.length; i += 3) {
    const n = faceNormal(new Vector3(), a, b, verts, faces, i);
    areas.push(n.length() / 2);
    normals.push(n.normalize());
  }
  return { normals, areas };
}

export async function walls(
  mesh,
  target,
  tree = spatial(mesh),
  info = triangles(mesh),
  protectedFaces,
  session,
) {
  if (!(target >= 0.1 && target <= 5)) throw Error('Wall target must be 0.1–5 mm.');
  const { verts, faces } = mesh;
  const { normals, areas } = info;
  // Both lanes use the same double-precision normal calculation.
  const packed = new Float64Array(faces.length);
  for (let i = 0; i < normals.length; i++) normals[i].toArray(packed, 3 * i);
  const epsilon = Math.max(...bounds(verts).size) * 1e-6;
  const results = await wallScans(
    { verts, faces, normals: packed, target, epsilon, protect: !!protectedFaces },
    tree,
    session,
  );
  const { values, opposite } = results[0];
  let thin = 0,
    unknown = 0,
    thinArea = 0;
  // Sum in the original order, independent of parallelism and completion
  // order. A ray can protect an opposite face owned by any other worker.
  for (let i = 0; i < normals.length; i++) {
    const lane = i % results.length;
    if (lane) {
      const slot = (i - lane) / results.length;
      values[i] = results[lane].values[slot];
      opposite[i] = results[lane].opposite[slot];
    }
    if (protectedFaces) for (const result of results) protectedFaces[i] |= result.protectedFaces[i];
    if (values[i] < 0) unknown++;
    else if (values[i] + 0.0001 < target) {
      thin++;
      thinArea += areas[i];
    }
  }
  return { values, opposite, thin, unknown, thinArea, target };
}

// Compare the proposal against the previous mesh. Roll back vertices of
// collapsed/flipped faces and new crossing pairs until the edit is local.
function guarded(mesh, verts, initial, old, workspace) {
  const { faces, verts: src } = mesh;
  const a = new Vector3(),
    b = new Vector3(),
    normal = new Vector3();
  const changed = (v) => src[v] !== verts[v] || src[v + 1] !== verts[v + 1] || src[v + 2] !== verts[v + 2];
  const known = new Set(initial.pairs.map(([a, b]) => a + ':' + b));
  const candidate = { ...mesh, verts };
  function undo(i) {
    for (let j = 0; j < 3; j++) {
      const v = 3 * faces[3 * i + j];
      for (let k = v; k < v + 3; k++) verts[k] = src[k];
    }
  }
  const original = { verts: src, pairs: initial.pairs };
  let tree = workspace.tree,
    snapshot,
    previous = original;
  // Only provisional queries can use an earlier partition. Refit its
  // bounds to the current positions and rebuild before committing any
  // order-sensitive pairs or using the tree for wall ray ties.
  if (tree) tree.geometry.attributes.position.array = verts;
  workspace.tree = null;
  const refitted = !!tree;
  for (let pass = 0; pass < 8; pass++) {
    // Evaluate the entire proposal before rolling anything back. Otherwise
    // adjacent faces would see different proposals depending on face order.
    const rejected = [];
    for (let i = 0; i < old.normals.length; i++) {
      const x = 3 * faces[3 * i],
        y = 3 * faces[3 * i + 1],
        z = 3 * faces[3 * i + 2];
      if (!old.areas[i] || (!changed(x) && !changed(y) && !changed(z))) continue;
      a.fromArray(verts, x);
      b.fromArray(verts, y).sub(a);
      normal.fromArray(verts, z).sub(a).cross(b).negate();
      if (normal.length() / 2 < old.areas[i] * 0.15 || normal.normalize().dot(old.normals[i]) < 0.35)
        rejected.push(i);
    }
    for (const i of rejected) undo(i);
    if (tree) tree.refit();
    else tree = spatial(candidate);
    const check = crossings(candidate, false, previous, tree);
    if (!check.complete) break;
    const conflicts = check.pairs.filter(([a, b]) => !known.has(a + ':' + b));
    if (!rejected.length && !conflicts.length) {
      // The final list must have the same ordering as a fresh query
      // against the original. This matters for equal-cost repairs.
      if ((pass || refitted) && check.pairs.length > 1) {
        workspace.tree = spatial(candidate);
        const ordered = crossings(candidate, false, original, workspace.tree);
        if (!ordered.complete || ordered.pairs.some(([a, b]) => !known.has(a + ':' + b))) break;
        return { mesh: candidate, check: ordered };
      }
      if (!pass && !refitted) workspace.tree = tree;
      return { mesh: candidate, check };
    }
    // Only vertices restored since the last scan can change its answer.
    // Keep the entire preceding result, including new pairs until undone.
    if (!snapshot) snapshot = verts.slice();
    else snapshot.set(verts);
    previous = { verts: snapshot, pairs: check.pairs };
    for (const [a, b] of conflicts) {
      undo(a);
      undo(b);
    }
  }
  return { mesh, check: initial };
}

function move(mesh, deltas, limit, expand = false) {
  const { verts } = mesh,
    output = verts.slice();
  const { min, max, size } = bounds(verts);
  const longest = Math.max(...size);
  for (const [id, d] of deltas) {
    d.clampLength(0, Math.min(limit, mesh.motionLimits?.[id] ?? Infinity));
    for (let j = 0; j < 3; j++) {
      const i = 3 * id + j;
      // Hold the longest dimension. Allow a thin slab to expand on shorter axes.
      if (expand && size[j] + 2 * limit < longest) {
        output[i] += d.getComponent(j);
      } else if (verts[i] !== min[j] && verts[i] !== max[j])
        output[i] = Math.max(min[j], Math.min(max[j], verts[i] + d.getComponent(j)));
    }
  }
  return output;
}

export function fixCrossings(mesh, check, workspace = {}) {
  if (!check) {
    workspace.tree = spatial(mesh);
    check = crossings(mesh, false, null, workspace.tree);
  }
  const before = check.pairs.length;
  if (!check.complete) return { mesh, check, before };
  const { faces } = mesh;
  const limit = Math.min(0.3, Math.max(...bounds(mesh.verts).size) * 0.003);
  // Resolve shallow piercings with the shortest translation of the
  // penetrating corners across the other face's plane. A shared vertex
  // must stay on the plane. Reject flips or newly created intersections.
  for (let pass = 0; pass < 3 && check.pairs.length; pass++) {
    const info = triangles(mesh),
      { normals } = info,
      deltas = new Map(),
      tmp = new Vector3(),
      center = new Vector3();
    const { verts } = mesh;
    for (const [a, b] of check.pairs) {
      let best,
        score = Infinity;
      for (const [i, j] of [
        [a, b],
        [b, a],
      ]) {
        const normal = normals[j];
        center.fromArray(verts, 3 * faces[3 * j]);
        const side = [];
        for (let k = 0; k < 3; k++) {
          const v = faces[3 * i + k];
          if (faces[3 * j] === v || faces[3 * j + 1] === v || faces[3 * j + 2] === v) continue;
          side.push([
            v,
            tmp
              .fromArray(verts, 3 * v)
              .sub(center)
              .dot(normal),
          ]);
        }
        for (const sign of [-1, 1]) {
          const epsilon = limit * 0.008,
            shifts = [];
          let cost = 0;
          for (const [id, d] of side)
            if (sign * d < epsilon) {
              const distance = sign * epsilon - d;
              shifts.push([id, normal.clone().multiplyScalar(distance)]);
              cost += distance * distance;
            }
          if (cost > 0 && cost < score && cost <= limit * limit) {
            best = shifts;
            score = cost;
          }
        }
      }
      if (best)
        for (const [v, d] of best) {
          if (!deltas.has(v) || deltas.get(v).lengthSq() < d.lengthSq()) deltas.set(v, d);
        }
    }
    const result = guarded(mesh, move(mesh, deltas, limit), check, info, workspace);
    if (result.check.pairs.length >= check.pairs.length) break;
    ({ mesh, check } = result);
  }
  // Relax only the smaller of the two pierced triangles first. The second
  // pass includes both sides of any residual intersection.
  for (const both of [false, true, true]) {
    if (!check.pairs.length) break;
    const info = triangles(mesh),
      { areas } = info,
      deltas = new Map(),
      { verts } = mesh;
    for (const [a, b] of check.pairs)
      for (const f of both ? [a, b] : [areas[a] < areas[b] ? a : b]) {
        for (let j = 0; j < 3; j++) deltas.set(faces[3 * f + j], new Vector3());
      }
    const weights = new Map(),
      tmp = new Vector3();
    for (let i = 0; i < faces.length; i++) {
      const id = faces[i],
        d = deltas.get(id);
      if (!d) continue;
      const next = faces[i % 3 === 2 ? i - 2 : i + 1];
      d.add(tmp.fromArray(verts, 3 * next));
      weights.set(id, (weights.get(id) || 0) + 1);
    }
    for (const [id, d] of deltas)
      d.divideScalar(weights.get(id))
        .sub(tmp.fromArray(verts, 3 * id))
        .multiplyScalar(0.45);
    const result = guarded(mesh, move(mesh, deltas, limit), check, info, workspace);
    if (result.check.pairs.length < check.pairs.length) ({ mesh, check } = result);
    else if (both) break; // Repeating the identical proposal cannot help.
  }
  return { mesh, check, before };
}

export async function reinforce(mesh, target, check, workspace = {}) {
  // A rejected improvement can leave a tree belonging to a discarded candidate.
  const tree = workspace.tree;
  if (tree?.geometry.attributes.position.array !== mesh.verts || tree.geometry.index.array !== mesh.faces)
    workspace.tree = spatial(mesh);
  check ??= crossings(mesh, false, null, workspace.tree);
  if (!check.complete)
    throw Error('Too many potential intersections for reinforcement. Reduce mesh smoothing.');
  const { faces } = mesh,
    info = triangles(mesh),
    { normals, areas } = info;
  const protectedFaces = new Uint8Array(normals.length);
  const session = Symbol();
  const report = await walls(mesh, target, workspace.tree, info, protectedFaces, session);
  const deltas = new Map(),
    weight = new Map(),
    deficit = new Float32Array(normals.length);
  for (let i = 0; i < normals.length; i++) {
    const j = report.opposite[i],
      gap = target - report.values[i];
    if (j < 0 || gap <= 0.0001) continue;
    deficit[i] = Math.max(deficit[i], gap);
    deficit[j] = Math.max(deficit[j], gap);
  }
  for (let i = 0; i < normals.length; i++)
    if (deficit[i]) {
      for (let j = 0; j < 3; j++) {
        const id = faces[3 * i + j];
        if (!deltas.has(id)) deltas.set(id, new Vector3());
        deltas.get(id).addScaledVector(normals[i], areas[i] * deficit[i] * 0.5);
        weight.set(id, (weight.get(id) || 0) + areas[i]);
      }
    }
  for (const [id, d] of deltas) d.divideScalar(weight.get(id));
  if (!deltas.size) return { mesh, check, moved: 0, report };
  const candidate = move(mesh, deltas, Math.min(0.5, target / 2), true);
  // A vertex on a thin face can also belong to a sound wall. Keep the
  // latter in its original plane, allowing only tangential motion there
  // (e.g. the side edges of a thin slab). Check the actual clamped move.
  const shift = new Vector3();
  for (let i = 0; i < normals.length; i++) {
    if (!protectedFaces[i]) continue;
    for (let k = 3 * i; k < 3 * i + 3; k++) {
      const j = 3 * faces[k];
      shift.set(
        candidate[j] - mesh.verts[j],
        candidate[j + 1] - mesh.verts[j + 1],
        candidate[j + 2] - mesh.verts[j + 2],
      );
      if (Math.abs(shift.dot(normals[i])) > 0.00001) candidate.set(mesh.verts.subarray(j, j + 3), j);
    }
  }
  const result = guarded(mesh, candidate, check, info, workspace);
  if (result.mesh === mesh) return { mesh, check, moved: 0, report };
  const after = await walls(result.mesh, target, workspace.tree ?? undefined, undefined, undefined, session);
  // Compare the same material patches at their original area. Increasing
  // a thin wall's thickness can increase its area while it is still thin.
  // Ignore missing samples and cap improvements at the target.
  let gain = 0;
  for (let i = 0; i < normals.length; i++) {
    const from = report.values[i],
      to = after.values[i];
    if (from < 0 || to < 0) continue;
    gain += areas[i] * (Math.min(target, to) - Math.min(target, from));
  }
  if (gain <= 0 || after.thin > report.thin || after.unknown > report.unknown + Math.ceil(report.thin * 0.1))
    return { mesh, check, moved: 0, report };
  let moved = 0;
  for (const id of deltas.keys())
    if ([0, 1, 2].some((j) => result.mesh.verts[3 * id + j] !== mesh.verts[3 * id + j])) moved++;
  if (moved) {
    const { min } = bounds(result.mesh.verts);
    if (min[2] !== 0) {
      for (let k = 2; k < result.mesh.verts.length; k += 3) result.mesh.verts[k] -= min[2];
      // Recheck after rounding to float32 at the new bed height.
      const translated = crossings(result.mesh);
      const known = new Set(check.pairs.map((pair) => pair.join('/')));
      if (!translated.complete || translated.pairs.some((pair) => !known.has(pair.join('/'))))
        return { mesh, check, moved: 0, report };
      result.check = translated;
      return { ...result, moved, report: after, translated: true };
    }
  }
  return { ...result, moved, report: after };
}
