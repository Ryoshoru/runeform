import { pairSheets } from './pairedSheets.js';
import { carve } from './cutouts.js';
import { getKernel } from './base.js';
import { fit, inspect, expandFaces } from './geometry.js';
import { Vector3 } from 'three';

const pos = (a, i) => new Vector3().fromArray(a, 3 * i);
const flip = (f, i) => {
  const a = f[i];
  f[i] = f[i + 1];
  f[i + 1] = a;
};
const edgeKey = (a, b) => Math.min(a, b) * 16777216 + Math.max(a, b);
const next = (i) => (i % 3 === 2 ? i - 2 : i + 1);

// Traverse through ordinary shared edges only. A seam with three or more
// incident faces can be a sheet attached to the side of another part.
function* components({ faces: f, verts: v, colors }) {
  const edges = new Map();
  for (let i = 0; i < f.length; i++) {
    const key = edgeKey(f[i], f[next(i)]);
    const pair = edges.get(key);
    if (pair) pair.push(i);
    else edges.set(key, [i]);
  }
  const winding = new Int8Array(f.length / 3);
  for (let start = 0; start < winding.length; start++) {
    if (winding[start]) continue;
    const queue = [start],
      ids = new Map(),
      vertices = [],
      tri = [],
      paint = [];
    winding[start] = 1;
    let conflict = false;
    function id(i) {
      if (!ids.has(i)) {
        ids.set(i, vertices.length);
        vertices.push(pos(v, i));
      }
      return ids.get(i);
    }
    for (let k = 0; k < queue.length; k++) {
      const index = queue[k],
        base = index * 3;
      for (let i = base; i < base + 3; i++) {
        tri.push(id(f[i]));
        const pair = edges.get(edgeKey(f[i], f[next(i)]));
        if (pair.length !== 2) continue;
        const other = pair[0] === i ? pair[1] : pair[0];
        const j = Math.floor(other / 3),
          dir = winding[index] * (f[i] === f[other] ? -1 : 1);
        if (!winding[j]) {
          winding[j] = dir;
          queue.push(j);
        } else if (winding[j] !== dir) conflict = true;
      }
      if (winding[index] < 0) flip(tri, tri.length - 3);
      paint.push(colors[index]);
    }
    if (!conflict) yield { vertices, tri, paint, source: queue };
    else {
      // A non-orientable patch cannot be capped coherently. Solidify
      // its triangles individually, then let the union join their rims.
      if (paint.length > 1200)
        throw Error('Cannot seal this folded surface. Reduce mesh smoothing or hide the affected part.');
      for (let i = 0; i < tri.length; i += 3)
        yield {
          vertices: tri.slice(i, i + 3).map((j) => vertices[j].clone()),
          tri: [0, 1, 2],
          paint: [paint[i / 3]],
          source: [queue[i / 3]],
        };
    }
  }
}

function seal({ vertices: v, tri: f, paint, source }, thickness, player) {
  const boundary = new Map(),
    normal = v.map(() => new Vector3());
  let area = 0;
  for (let i = 0; i < f.length; i += 3) {
    const a = v[f[i]],
      b = v[f[i + 1]],
      c = v[f[i + 2]];
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    area += n.length();
    for (let j = i; j < i + 3; j++) {
      normal[f[j]].add(n);
      const key = edgeKey(f[j], f[next(j)]);
      if (!boundary.delete(key)) boundary.set(key, j);
    }
  }
  const rim = [...boundary.values()];
  const outgoing = new Map();
  for (const j of rim) {
    if (!outgoing.has(f[j])) outgoing.set(f[j], []);
    outgoing.get(f[j]).push(j);
  }
  const caps = [],
    seen = new Set();
  let filledArea = 0;
  for (const i of rim) {
    if (seen.has(i)) continue;
    const loop = [],
      center = new Vector3();
    let j = i;
    while (true) {
      seen.add(j);
      loop.push(j);
      center.add(v[f[j]]);
      const b = f[next(j)];
      if (b === f[i]) break;
      j = outgoing.get(b)?.find((k) => !seen.has(k));
      if (j === undefined) throw Error('Broken boundary loop.');
    }
    center.divideScalar(loop.length);
    for (const k of loop)
      filledArea += v[f[k]].clone().sub(center).cross(v[f[next(k)]].clone().sub(center)).length();
    caps.push({ loop, center });
  }
  const sheet = rim.length && filledArea > area * 0.52;
  let limited = false;
  if (sheet) {
    // At diorama scale one nozzle width can be wider than a whole
    // eyelid or a strip of trim. Bound the offset by the local feature
    // width. Use a single distance per patch so the two skins stay even.
    if (player && source.some(player.part)) {
      // Subdivision shortens edges without making a feature narrower. Measure
      // each original face once, or a joined pair of sheets can split apart.
      const { verts, faces } = player.mesh;
      const parents = new Set();
      for (const face of source) parents.add(Math.floor(face / player.children));
      const widths = [];
      for (const parent of parents) {
        const i = parent * 3,
          a = pos(verts, faces[i]),
          b = pos(verts, faces[i + 1]),
          c = pos(verts, faces[i + 2]);
        widths.push(Math.min(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)));
      }
      widths.sort((a, b) => a - b);
      const limit = Math.max(0.01, widths[Math.floor(widths.length / 2)] * 0.45);
      limited = thickness > limit;
      thickness = Math.min(thickness, limit);
    }
    // A broad boundary (wing membrane, fabric etc.) needs a back and
    // side walls. Keep the centre line fixed and offset only this patch.
    const count = v.length,
      size = f.length;
    for (let i = 0; i < count; i++) {
      const n = normal[i].setLength(thickness / 2);
      v.push(v[i].clone().sub(n));
      v[i].add(n);
    }
    for (let i = 0; i < size; i += 3) {
      f.push(f[i] + count, f[i + 2] + count, f[i + 1] + count);
      paint.push(paint[i / 3]);
    }
    for (const j of rim) {
      const a = f[j],
        b = f[next(j)],
        color = paint[Math.floor(j / 3)];
      f.push(b, a, a + count, b, a + count, b + count);
      paint.push(color, color);
    }
  } else {
    for (const { loop, center } of caps) {
      const point = v.length;
      v.push(center);
      for (const j of loop) {
        f.push(f[next(j)], f[j], point);
        paint.push(paint[Math.floor(j / 3)]);
      }
    }
  }
  let volume = 0;
  for (let i = 0; i < f.length; i += 3) volume += v[f[i]].dot(v[f[i + 1]].clone().cross(v[f[i + 2]]));
  if (volume < 0) for (let i = 0; i < f.length; i += 3) flip(f, i);
  return {
    verts: Float32Array.from(v.flatMap((a) => a.toArray())),
    faces: new Uint32Array(f),
    colors: paint,
    sheet,
    limited,
    source,
    thickness,
    ...(sheet && player && caps.length === 1 && volume > 0 ? caps[0] : null),
  };
}

export async function repair(mesh, length, thickness, masks = [], onFit, textureParents, player) {
  if (!(thickness >= 0.1 && thickness <= 5)) throw Error('Check the sheet thickness.');
  let limitedSheets = 0,
    pairedSheets = 0;
  const kernel = await getKernel();
  const { Manifold, Mesh } = kernel;
  const objects = [],
    colors = [],
    sources = [];
  try {
    // Cut each sealed component before union. A mask on a wing must never
    // punch the same hole into a separate surface just behind it.
    const solids = [],
      tints = new Map();
    const byFace = new Map(masks.map((p) => [p.face, p]));
    function solid({ verts, faces, colors: paint, sheet, source: front }, patches) {
      const start = colors.length;
      for (const c of paint) colors.push(c);
      if (textureParents || player) {
        for (let i = 0; i < paint.length; i++)
          sources.push(i < front.length * (sheet ? 2 : 1) ? front[i % front.length] : -1);
      }
      const body = new Manifold(
        new Mesh({
          numProp: 3,
          vertProperties: verts,
          triVerts: faces,
          faceID: Uint32Array.from(paint, (_, i) => i + start),
          runIndex: new Uint32Array([0, faces.length]),
          runOriginalID: new Uint32Array([Manifold.reserveIDs(1)]),
        }),
      );
      objects.push(body);
      if (!patches.length) return body;
      const cut = carve(kernel, body, patches, objects, thickness);
      for (const [id, color] of cut.tints) tints.set(id, color);
      return cut.body;
    }
    // Keep cutouts, distinct equipment parts and ambiguous stacks separate.
    // The pair must belong to a single source part, even in a shared scene.
    const candidates = new Map();
    for (const component of components(mesh)) {
      if (solids.length >= 4096) throw Error('Too many parts for a direct union.');
      const closed = seal(component, thickness, player);
      if (closed.limited) limitedSheets++;
      const patches = masks.length ? component.source.map((f) => byFace.get(f)).filter(Boolean) : [];
      const part = closed.loop && !patches.length && player.part(closed.source[0]);
      if (part && closed.source.every((face) => player.part(face) === part)) {
        const key = [part, closed.source.length, closed.verts.length, closed.loop.length].join(':');
        if (!candidates.has(key)) candidates.set(key, []);
        candidates.get(key).push({ index: solids.length, closed });
        solids.push(null);
      } else solids.push(solid(closed, patches));
    }
    for (const group of candidates.values()) {
      const pair = group.length === 2 && pairSheets(group[0].closed, group[1].closed);
      if (pair) {
        solids[group[0].index] = solid(pair, []);
        pairedSheets++;
      } else {
        for (const { index, closed } of group) solids[index] = solid(closed, []);
      }
    }
    const body = Manifold.union(solids.filter(Boolean));
    objects.push(body);
    const out = body.getMesh();
    const cutColors = new Map();
    for (let k = 0; k < out.runOriginalID.length; k++) {
      const color = tints.get(out.runOriginalID[k]);
      if (color != null)
        for (let f = out.runIndex[k] / 3; f < out.runIndex[k + 1] / 3; f++) cutColors.set(f, color);
    }
    // Manifold groups cavities with their outer shell. Split by actual
    // triangle connectivity and omit inward-facing walls and cut debris.
    const keep = exteriorFaces(out, cutColors);
    if (!keep.length) throw Error('No external surface after repair.');
    if (keep.length > 1000000)
      throw Error('More than one million faces after repair. Reduce mesh smoothing.');
    separateContacts(out, length);
    const xyz = new Float32Array(keep.length * 9);
    let cursor = 0;
    for (const face of keep) {
      for (let j = 0; j < 3; j++) {
        const index = 3 * out.triVerts[3 * face + j];
        xyz[cursor++] = out.vertProperties[index];
        xyz[cursor++] = out.vertProperties[index + 1];
        xyz[cursor++] = out.vertProperties[index + 2];
      }
    }
    const result = inspect(
      fit(xyz, length, onFit),
      false,
      Uint32Array.from(keep, (i) => cutColors.get(i) ?? colors[out.faceID[i]]),
    );
    if (textureParents)
      for (const f of keep) textureParents.push(cutColors.has(f) ? -1 : sources[out.faceID[f]]);
    if (player) {
      result.limitedSheets = limitedSheets;
      result.pairedSheets = pairedSheets;
      // Do not let the subsequent local repair undo that protection.
      const limits = new Float32Array(result.verts.length / 3).fill(Infinity);
      const { faces, verts } = result;
      for (let i = 0; i < keep.length; i++) {
        const source = sources[out.faceID[keep[i]]];
        if (source == null || source < 0 || !player.part(source)) continue;
        for (let j = i * 3; j < i * 3 + 3; j++) {
          const a = faces[j],
            b = faces[next(j)];
          const limit = pos(verts, a).distanceTo(pos(verts, b)) * 0.15;
          limits[a] = Math.min(limits[a], limit);
          limits[b] = Math.min(limits[b], limit);
        }
      }
      result.motionLimits = limits;
    }
    result.removed = mesh.removed;
    if (masks.length) {
      if (result.open || result.bad)
        throw Error('Cutouts left invalid edges. Disable texture cutouts or change the sheet thickness.');
      result.cutFaces = keep.reduce((n, f) => n + Number(cutColors.has(f)), 0);
    }
    return result;
  } finally {
    for (const body of objects) body.delete();
  }
}

export function exteriorFaces({ triVerts: f, vertProperties: v }, cutColors) {
  const roots = Int32Array.from({ length: v.length / 3 }, (_, i) => i);
  function root(i) {
    while (roots[i] !== i) {
      roots[i] = roots[roots[i]];
      i = roots[i];
    }
    return i;
  }
  for (let i = 0; i < f.length; i += 3) {
    const a = root(f[i]);
    roots[root(f[i + 1])] = a;
    roots[root(f[i + 2])] = a;
  }
  const volume = new Float64Array(roots.length);
  for (let i = 0; i < f.length; i += 3) {
    const k = root(f[i]),
      origin = pos(v, k);
    volume[k] += pos(v, f[i])
      .sub(origin)
      .dot(
        pos(v, f[i + 1])
          .sub(origin)
          .cross(pos(v, f[i + 2]).sub(origin)),
      );
  }
  // Tangential booleans can create closed slivers with near-zero volume.
  // Limit cleanup to shells touched by cutters, below a 0.01 mm cube.
  // The triple products above accumulate six times the volume in mm³.
  if (cutColors)
    for (const face of cutColors.keys()) {
      const k = root(f[3 * face]);
      if (volume[k] < 6e-6) volume[k] = 0;
    }
  const keep = [];
  for (let i = 0; i < f.length; i += 3) if (volume[root(f[i])] > 0) keep.push(i / 3);
  return keep;
}

// A boolean can leave separate vertex fans touching in a line. STL and
// coordinate-based welders otherwise join them into a four-face edge.
// Move only coincident fans towards their own one-ring by at most 5 microns.
export function separateContacts({ vertProperties: v, triVerts: f }, length) {
  const points = new Map(),
    fans = new Map(),
    ranks = new Map();
  for (let i = 0; i < v.length / 3; i++) {
    const key = v[3 * i] + ',' + v[3 * i + 1] + ',' + v[3 * i + 2];
    const same = points.get(key);
    if (same === undefined) points.set(key, i);
    else {
      if (!fans.has(same)) fans.set(same, new Vector3());
      fans.set(i, new Vector3());
      const rank = (ranks.get(same) ?? 0) + 1;
      ranks.set(same, rank);
      ranks.set(i, -rank);
    }
  }
  if (!fans.size) return;
  for (let i = 0; i < f.length; i++) {
    const fan = fans.get(f[i]);
    if (fan) fan.add(pos(v, f[next(i)]).sub(pos(v, f[i])).normalize());
  }
  for (const [i, fan] of fans) {
    const rank = ranks.get(i);
    if (!fan.lengthSq()) continue;
    const amount = Math.min(0.005, length * 0.00004) * (rank > 0 ? 1 : 1 / (1 - rank));
    pos(v, i)
      .add(fan.setLength(amount))
      .toArray(v, 3 * i);
  }
}

// Original mode preserves source face order and coordinates. Orient neighbours
// across ordinary shared edges, then patch small, unambiguous convex holes.
// Never bridge separate shells, cap sheets or guess across a non-manifold seam.
export function mendSurface(mesh, kept) {
  const { verts, faces, colors } = mesh;
  const edges = new Map();
  const key = (i) => edgeKey(faces[i], faces[next(i)]);
  for (let i = 0; i < faces.length; i++) {
    const edge = key(i);
    if (!edges.has(edge)) edges.set(edge, []);
    edges.get(edge).push(i);
  }
  const winding = new Int8Array(colors.length),
    fixed = faces.slice();
  let flipped = 0;
  for (let start = 0; start < colors.length; start++) {
    if (winding[start]) continue;
    const queue = [start];
    winding[start] = 1;
    let conflict = false,
      balance = 0;
    for (let k = 0; k < queue.length; k++) {
      const face = queue[k];
      balance += winding[face];
      for (let j = 3 * face; j < 3 * face + 3; j++) {
        const pair = edges.get(key(j));
        if (pair.length !== 2) continue;
        const other = pair[0] === j ? pair[1] : pair[0],
          adjacent = Math.floor(other / 3);
        const dir = faces[j] === faces[other] ? -winding[face] : winding[face];
        if (!winding[adjacent]) {
          winding[adjacent] = dir;
          queue.push(adjacent);
        } else if (winding[adjacent] !== dir) conflict = true;
      }
    }
    if (!conflict)
      for (const face of queue)
        if (winding[face] * (balance < 0 ? -1 : 1) < 0) {
          flip(fixed, face * 3);
          flipped++;
        }
  }
  const rim = new Map(),
    unsafe = new Set();
  for (let j = 0; j < fixed.length; j++) {
    const a = fixed[j],
      b = fixed[next(j)],
      count = edges.get(edgeKey(a, b)).length;
    if (count === 1) {
      if (rim.has(a)) unsafe.add(a);
      rim.set(a, { b, face: Math.floor(j / 3) });
    } else if (count > 2) {
      unsafe.add(a);
      unsafe.add(b);
    }
  }
  const patches = [],
    tints = [],
    visited = new Set();
  let filled = 0;
  for (const start of rim.keys()) {
    const loop = [];
    let i = start;
    while (rim.has(i) && !visited.has(i) && !unsafe.has(i) && loop.length < 8) {
      visited.add(i);
      loop.push(i);
      i = rim.get(i).b;
    }
    if (i !== start || loop.length < 3) continue;
    const adjacent = loop.map((k) => rim.get(k).face);
    if (new Set(adjacent).size < 3) continue;
    // Keep a fan only if the entire rim is nearly planar and convex,
    // with no existing interior diagonals or coincident back faces.
    const corners = loop.map((k) => pos(verts, k));
    const normal = new Vector3();
    let safe = true;
    for (let j = 0; j < loop.length; j++) {
      const a = corners[j],
        b = corners[(j + 1) % loop.length],
        c = corners[(j + 2) % loop.length];
      const n = b.clone().sub(a).cross(c.clone().sub(a));
      if (n.length() < 1e-10) {
        safe = false;
        break;
      }
      n.normalize();
      if (j === 0) normal.copy(n);
      else if (n.dot(normal) < 0.98) {
        safe = false;
        break;
      }
      if (j >= 2 && j < loop.length - 1 && edges.has(edgeKey(start, loop[j]))) {
        safe = false;
        break;
      }
    }
    if (!safe) continue;
    for (let j = 1; j < loop.length - 1; j++) {
      patches.push(start, loop[j + 1], loop[j]);
      tints.push(colors[adjacent[j]]);
    }
    filled++;
  }
  if (flipped || patches.length) {
    const joined = new Uint32Array(fixed.length + patches.length);
    joined.set(fixed);
    joined.set(patches, fixed.length);
    const paint = new Uint32Array(colors.length + tints.length);
    paint.set(colors);
    paint.set(tints, colors.length);
    const checked = inspect(expandFaces(verts, joined), false, paint);
    if (checked.bad <= mesh.bad && checked.open <= mesh.open) {
      mesh = { ...mesh, faces: joined, colors: paint, open: checked.open, bad: checked.bad };
      if (kept) {
        for (let i = 0; i < kept.length; i++) if (fixed[i * 3] !== faces[i * 3]) kept[i] = ~kept[i];
        for (const _ of tints) kept.push(-2147483648);
      }
    } else {
      flipped = filled = 0;
      tints.length = 0;
    }
  }
  if (kept && (mesh.removed || flipped || tints.length)) mesh.textureParents = Int32Array.from(kept);
  return { mesh, flipped, filled };
}
