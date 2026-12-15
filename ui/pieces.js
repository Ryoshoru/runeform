import { Ray, DoubleSide, Box3, BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { zipSync } from 'fflate';
import { connectedVertices, inspect, threeMF, stl } from './geometry.js';

// The cache often has overlapping armour, teeth and wings with no shared
// vertices. Group actual surface contacts before suggesting detached pieces.
export function findPieces({ verts, faces, owners }, checkInside = false) {
  const roots = connectedVertices(verts.length / 3, faces);
  const groups = new Map();
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  for (let i = 0; i < faces.length; i += 3) {
    const key = roots[faces[i]];
    if (groups.size >= 4096 && !groups.has(key))
      throw Error('More than 4,096 shells. Hide some source parts and retry.');
    if (!groups.has(key)) groups.set(key, { indices: [], box: new Box3(), area: 0 });
    const group = groups.get(key);
    group.indices.push(i / 3);
    a.fromArray(verts, 3 * faces[i]);
    b.fromArray(verts, 3 * faces[i + 1]);
    c.fromArray(verts, 3 * faces[i + 2]);
    group.box.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    group.area += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  const shells = [...groups.values()];
  // Bound pairwise work on unusually fragmented assets.
  const measured = shells.length <= 128 && faces.length / 3 <= 300000;
  const parent = shells.map((_, i) => i);
  function root(i) {
    while (parent[i] !== i) i = parent[i];
    return i;
  }
  const distances = [];
  if (measured && shells.length > 1) {
    const position = new BufferAttribute(verts, 3);
    const identity = new Matrix4();
    for (const shell of shells) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', position);
      const indices = new Uint32Array(3 * shell.indices.length);
      shell.indices.forEach((face, i) => indices.set(faces.subarray(3 * face, 3 * face + 3), 3 * i));
      geometry.setIndex(new BufferAttribute(indices, 1));
      geometry.boundingBox = shell.box;
      // Each tree can reorder its own private index, never the source faces.
      geometry.boundsTree = new MeshBVH(geometry);
      shell.geometry = geometry;
    }
    // Resolve overlaps first. Most game meshes collapse to a handful
    // of groups and we can skip expensive distances within each group.
    for (let i = 0; i < shells.length; i++)
      for (let j = 0; j < i; j++) {
        if (root(i) === root(j) || !shells[i].box.intersectsBox(shells[j].box)) continue;
        if (shells[i].geometry.boundsTree.intersectsGeometry(shells[j].geometry, identity))
          parent[root(i)] = root(j);
      }
    for (let i = 0; i < shells.length; i++)
      for (let j = 0; j < i; j++) {
        if (root(i) === root(j)) continue;
        const hit = shells[i].geometry.boundsTree.closestPointToGeometry(
          shells[j].geometry,
          identity,
          {},
          null,
          1e-5,
        );
        if (!hit || !Number.isFinite(hit.distance)) continue;
        if (hit.distance <= 1e-5) parent[root(i)] = root(j);
        else distances.push([i, j, hit.distance]);
      }
  }
  const pieces = new Map();
  shells.forEach((s, i) => {
    const id = root(i);
    if (!pieces.has(id)) pieces.set(id, { box: new Box3(), area: 0, count: 0, shells: 0, gap: Infinity });
    const piece = pieces.get(id);
    piece.box.union(s.box);
    piece.count += s.indices.length;
    piece.area += s.area;
    piece.shells++;
  });
  // A body is the largest surviving surface of *its own* actor. A base
  // or Boolean union can put multiple actors in one physical piece.
  const bodies = new Map();
  if (owners) {
    shells.forEach((s, i) => {
      const piece = pieces.get(root(i));
      piece.areas ??= new Map();
      for (const f of s.indices) {
        const owner = owners[f];
        if (owner == null || owner < 0) continue;
        a.fromArray(verts, 3 * faces[3 * f]);
        b.fromArray(verts, 3 * faces[3 * f + 1]);
        c.fromArray(verts, 3 * faces[3 * f + 2]);
        const area = b.sub(a).cross(c.sub(a)).length();
        piece.areas.set(owner, (piece.areas.get(owner) ?? 0) + area);
      }
    });
    for (const piece of pieces.values()) {
      piece.groups = [...piece.areas.keys()].sort((a, b) => a - b);
      for (const [group, area] of piece.areas) {
        if (!bodies.has(group) || area > bodies.get(group).areas.get(group)) bodies.set(group, piece);
      }
    }
  }
  for (const [i, j, d] of distances) {
    const left = pieces.get(root(i)),
      right = pieces.get(root(j));
    if (left === right || (owners && !left.groups.some((g) => right.areas.has(g)))) continue;
    left.gap = Math.min(left.gap, d);
    right.gap = Math.min(right.gap, d);
  }
  const ordered = [...pieces.values()].sort((a, b) => b.area - a.area);
  ordered.forEach((piece, id) => (piece.id = id));
  for (const piece of ordered) {
    piece.shared = !!owners && piece.groups.length !== 1;
    piece.body = !owners ? 0 : piece.shared ? piece.id : bodies.get(piece.groups[0]).id;
  }
  const labels = new Uint32Array(faces.length / 3);
  shells.forEach((s, i) => {
    const id = pieces.get(root(i)).id;
    for (const face of s.indices) labels[face] = id;
  });
  // A sealed figure can contain tiny redundant inner shells. A bridge to
  // one would run through solid material. Require agreement across rays.
  if (checkInside && measured && ordered.length > 1) {
    const directions = [
      [1, 0.213, 0.517],
      [-0.371, 1, 0.181],
      [0.107, -0.419, 1],
    ].map((d) => new Vector3(...d).normalize());
    for (const piece of ordered) {
      if (piece.id === piece.body || !ordered[piece.body].box.containsBox(piece.box)) continue;
      const main = shells.filter((_, i) => pieces.get(root(i)).id === piece.body);
      const point = new Vector3().fromArray(verts, 3 * faces[3 * labels.indexOf(piece.id)]);
      piece.internal = directions.every((direction) => {
        const ray = new Ray(point, direction);
        return main.some((s) => s.geometry.boundsTree.raycast(ray, DoubleSide).length % 2 === 1);
      });
    }
  }
  return {
    labels,
    measured,
    grouped: !!owners,
    items: ordered.map(({ id, count, box, gap, shells, internal, groups, body, shared }) => ({
      groups,
      body,
      shared,
      internal,
      id,
      count,
      shells,
      gap: Number.isFinite(gap) ? gap : null,
      min: box.min.toArray(),
      max: box.max.toArray(),
    })),
  };
}

function extract(mesh, ids, colors) {
  const xyz = new Float32Array(ids.length * 9);
  ids.forEach((f, i) => {
    for (let j = 0; j < 3; j++) {
      const v = 3 * mesh.faces[3 * f + j];
      xyz.set(mesh.verts.subarray(v, v + 3), i * 9 + j * 3);
    }
  });
  return inspect(xyz, false, keptColors(colors, ids));
}

// Filtering happens on the final triangles. Do not refit or weld across
// pieces. Keep original face numbers for UVs, brush strokes and filament IDs.
export function selectPieces(mesh, review, excluded) {
  const skip = new Set(excluded);
  if (!skip.size) return mesh;
  if ([...skip].some((id) => !review.items[id])) throw Error('Unknown piece.');
  if (skip.size === review.items.length) throw Error('Keep at least one piece.');
  const count = review.items.reduce((n, p) => (skip.has(p.id) ? n : n + p.count), 0);
  const sourceFaces = new Uint32Array(count);
  let k = 0;
  review.labels.forEach((id, i) => {
    if (!skip.has(id)) sourceFaces[k++] = i;
  });
  return { ...extract(mesh, sourceFaces), sourceFaces };
}

export function keptColors(colors, sourceFaces) {
  return colors && sourceFaces ? Uint32Array.from(sourceFaces, (i) => colors[i]) : colors;
}

export function splitFiles(mesh, review, excluded, colors, format) {
  const keep = review.items.filter((p) => !excluded.includes(p.id));
  if (!review.measured || keep.length < 2 || keep.length > 128)
    throw Error('Select between 2 and 128 pieces for separate files.');
  const files = {};
  const faces = Array.from({ length: review.items.length }, () => []);
  review.labels.forEach((id, i) => faces[id].push(i));
  for (const part of keep) {
    const ids = faces[part.id];
    const output = extract(mesh, ids, colors);
    const label = review.grouped
      ? (part.groups.length ? 'model-' + part.groups.map((g) => g + 1).join('-') : 'generated') +
        (part.id === part.body && !part.shared ? '-body' : '-piece-' + part.id)
      : part.id === 0
        ? 'main'
        : 'piece-' + part.id;
    files[label + '.' + format] = format === '3mf' ? threeMF(output) : new Uint8Array(stl(output));
  }
  return zipSync(files, { level: 1 });
}
