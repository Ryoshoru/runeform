import { exteriorFaces, separateContacts } from './repair.js';
import { Ray, Vector3, DoubleSide } from 'three';
import { spatial } from './intersections.js';
import { bounds, inspect } from './geometry.js';
import { getKernel } from './base.js';
import { triangles } from './analysis.js';

// A new local low point starts printing without support in this orientation.
// Collapse horizontal plateaus before looking for lower neighbours.
export function resinChecks(mesh) {
  const { verts, faces } = mesh,
    { normals } = triangles(mesh);
  const roots = Int32Array.from({ length: verts.length / 3 }, (_, i) => i);
  function root(i) {
    while (roots[i] !== i) {
      roots[i] = roots[roots[i]];
      i = roots[i];
    }
    return i;
  }
  const z = (i) => verts[3 * i + 2];
  const next = (i) => faces[i % 3 === 2 ? i - 2 : i + 1];
  for (let i = 0; i < faces.length; i++) {
    const a = faces[i],
      b = next(i);
    if (Math.abs(z(a) - z(b)) < 1e-5) roots[root(a)] = root(b);
  }
  const lower = new Set(),
    minima = new Set();
  for (let i = 0; i < faces.length; i++) {
    const a = faces[i],
      b = next(i);
    if (z(a) > z(b) + 1e-5 || z(a) < 0.001) lower.add(root(a));
    if (z(b) > z(a) + 1e-5 || z(b) < 0.001) lower.add(root(b));
  }
  let overhangs = 0;
  const risk = new Uint8Array(normals.length);
  for (let i = 0; i < normals.length; i++) {
    let onBed = true;
    for (let k = 0; k < 3; k++) {
      const id = faces[3 * i + k],
        r = root(id);
      if (z(id) > 0.001) onBed = false;
      if (!lower.has(r)) {
        minima.add(r);
        risk[i] = 2;
      }
    }
    if (!onBed && normals[i].z < -Math.SQRT1_2) {
      overhangs++;
      risk[i] ||= 1;
    }
  }
  return { risk, minima: minima.size, overhangs };
}

// Only the inside cutter is sampled. The exterior and its colour IDs pass
// through the subtraction unchanged except at the actual drain openings.
function cavity(mesh, wall, Manifold, keep) {
  const { min, max, size } = bounds(mesh.verts);
  const step = Math.max(
    0.35,
    wall * 0.45,
    Math.cbrt((size[0] * size[1] * size[2]) / 260000),
    Math.max(...size) / 320,
  );
  if (step > wall * 0.95 || Math.min(...size) <= 2 * wall)
    throw Error('Use a thicker resin wall or a different model scale for hollowing.');
  const tree = spatial(mesh);
  const point = new Vector3(),
    ray = new Ray(new Vector3(), new Vector3(0, 0, 1));
  const columns = new Map(),
    nearest = {};
  function distance([x, y, z]) {
    const key = x + ',' + y;
    let hits = columns.get(key);
    if (!hits) {
      // A tiny lateral perturbation avoids rays running along shared edges.
      ray.origin.set(x + step * 1.234e-5, y + step * 3.456e-5, min[2] - 1);
      const points = tree
        .raycast(ray, DoubleSide)
        .map((h) => h.point.z)
        .sort((a, b) => a - b);
      hits = points.filter((v, i) => !i || v - points[i - 1] > 1e-6);
      columns.set(key, hits);
    }
    let depth = 0;
    for (const h of hits)
      if (h < z) depth++;
      else break;
    if (!(depth & 1) || depth === hits.length) return 0;
    point.set(x, y, z);
    return tree.closestPointToPoint(point, nearest, 0, wall + 2 * step)?.distance ?? wall + 2 * step;
  }
  const inside = keep(Manifold.levelSet(distance, { min, max }, step, wall + step * 0.12));
  if (inside.isEmpty()) throw Error('No room for this cavity. Reduce wall thickness or enlarge the figure.');
  const pieces = inside
    .decompose()
    .map(keep)
    .sort((a, b) => b.volume() - a.volume());
  return keep(pieces[0].simplify(step * 0.05));
}

function openings(inner, outer, diameter, vent) {
  const { min, max } = inner.boundingBox();
  const floor = outer.boundingBox().min[2] - 1,
    roof = outer.boundingBox().max[2] + 1;
  const radius = diameter / 2,
    options = [];
  const pitch = Math.max(diameter / 4, (max[0] - min[0]) / 45, (max[1] - min[1]) / 45);
  for (let x = min[0] + radius; x < max[0] - radius; x += pitch)
    for (let y = min[1] + radius; y < max[1] - radius; y += pitch) {
      const hits = inner.rayCast([x, y, floor], [x, y, roof]);
      if (hits.length < 2) continue;
      const external = outer.rayCast([x, y, floor], [x, y, roof]);
      if (external.length < 2) continue;
      for (const up of [false, true]) {
        const z = hits.at(up ? -1 : 0).position[2],
          outside = external.at(up ? -1 : 0).position[2];
        const other = hits.at(up ? -2 : 1).position[2],
          depth = Math.abs(z - other);
        if (depth < radius || Math.abs(outside - z) < 0.1) continue;
        // Do not drill through another part (e.g. a base under a raised torso).
        const sign = up ? 1 : -1;
        if (external.some((h) => (h.position[2] - z) * sign > 0 && (outside - h.position[2]) * sign > 0.0001))
          continue;
        const end = z - sign * Math.min(depth * 0.45, diameter);
        options.push({ x, y, z, outside, up, end, score: z * sign - Math.abs(outside - z) * 0.2 });
      }
    }
  const valid = ({ x, y, end, up }) => {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8,
        u = x + radius * Math.cos(a),
        v = y + radius * Math.sin(a);
      if (inner.rayCast([u, v, floor], [u, v, end]).length % 2 !== 1) return false;
      if (outer.rayCast([u, v, end], [u, v, up ? roof : floor]).length !== 1) return false;
    }
    return true;
  };
  options.sort((a, b) => b.score - a.score);
  const drain = options.find((p) => !p.up && valid(p));
  if (!drain) throw Error('No clear drain. Change drill axis, reduce hole size or remove the base.');
  const ventHole = options
    .filter((p) => p.up === vent && Math.hypot(p.x - drain.x, p.y - drain.y) > diameter * 1.5)
    .sort(
      (a, b) =>
        b.score -
        a.score +
        0.25 * (Math.hypot(b.x - drain.x, b.y - drain.y) - Math.hypot(a.x - drain.x, a.y - drain.y)),
    )
    .find(valid);
  if (!ventHole) throw Error('No clear second hole. Reduce the diameter or change the vent side.');
  return [drain, ventHole];
}

// Cycle axes to drill along X or Y without changing winding or build orientation.
function cycle(data, offset) {
  if (!offset) return data;
  return data.map((_, i) => data[i - (i % 3) + ((i + offset) % 3)]);
}
export async function hollow(mesh, { wall, diameter, vent, axis = 'z' }) {
  const offset = ['z', 'x', 'y'].indexOf(axis);
  if (offset < 0) throw Error('Invalid drain axis.');
  mesh = { ...mesh, verts: cycle(mesh.verts, offset) };
  if (!(wall >= 0.6 && wall <= 10 && diameter >= 1 && diameter <= 12) || mesh.bad || mesh.open)
    throw Error('Hollowing needs closed edges and valid resin dimensions.');
  const { Manifold, Mesh } = await getKernel();
  const objects = [];
  const keep = (obj) => {
    objects.push(obj);
    return obj;
  };
  try {
    const id = Manifold.reserveIDs(1);
    const outer = keep(
      new Manifold(
        new Mesh({
          numProp: 3,
          vertProperties: mesh.verts,
          triVerts: mesh.faces,
          faceID: Uint32Array.from(mesh.colors, (_, i) => i),
          runIndex: new Uint32Array([0, mesh.faces.length]),
          runOriginalID: new Uint32Array([id]),
        }),
      ),
    );
    const inner = cavity(mesh, wall, Manifold, keep);
    const holes = openings(inner, outer, diameter, vent);
    let result = keep(outer.subtract(inner));
    const { min, max } = outer.boundingBox();
    for (const { x, y, end, up } of holes) {
      const start = up ? end : min[2] - 1;
      const tool = keep(Manifold.cylinder((up ? max[2] + 1 : end) - start, diameter / 2, diameter / 2, 40));
      result = keep(result.subtract(keep(tool.translate([x, y, start]))));
    }
    const out = result.getMesh();
    separateContacts(out, Math.max(...bounds(mesh.verts).size));
    const colors = new Uint32Array(out.triVerts.length / 3);
    const owners = mesh.owners && new Int32Array(colors.length);
    const tree = spatial(mesh),
      v = new Vector3();
    for (let k = 0; k < out.runOriginalID.length; k++) {
      for (let i = out.runIndex[k] / 3; i < out.runIndex[k + 1] / 3; i++) {
        const source =
          out.runOriginalID[k] === id
            ? out.faceID[i]
            : tree.closestPointToPoint(v.fromArray(out.vertProperties, 3 * out.triVerts[3 * i])).faceIndex;
        colors[i] = mesh.colors[source];
        if (owners) owners[i] = mesh.owners[source];
      }
    }
    // A pinched branch of the inset can split off as a sealed negative
    // shell. Fill those pockets, retaining only walls connected to an
    // exterior. Recheck the final coordinates, including both bore paths.
    const exterior = exteriorFaces(out);
    const xyz = Float32Array.from(
      { length: exterior.length * 9 },
      (_, i) =>
        out.vertProperties[
          3 * out.triVerts[3 * exterior[Math.floor(i / 9)] + (Math.floor(i / 3) % 3)] + (i % 3)
        ],
    );
    const shell = inspect(
      xyz,
      false,
      Uint32Array.from(exterior, (i) => colors[i]),
    );
    if (owners) shell.owners = Int32Array.from(exterior, (i) => owners[i]);
    if (shell.open || shell.bad || shell.shells !== mesh.shells)
      throw Error('Could not verify an open cavity. Change the drill axis, wall or hole diameter.');
    const final = keep(
      new Manifold(new Mesh({ numProp: 3, vertProperties: shell.verts, triVerts: shell.faces })),
    );
    const saved = outer.volume() - final.volume();
    if (!(saved >= inner.volume() * 0.9 && final.volume() > 0))
      throw Error('Cavity could not be verified. Adjust the resin settings.');
    for (const { x, y, up, end } of holes) {
      if (final.rayCast([x, y, end], [x, y, up ? max[2] + 1 : min[2] - 1]).length)
        throw Error('Drain path obstructed. Change hole diameter.');
    }
    const drains = holes.map(({ x, y, outside }) => cycle([x, y, outside], (3 - offset) % 3));
    return {
      ...shell,
      verts: cycle(shell.verts, (3 - offset) % 3),
      removed: mesh.removed,
      baseSize: mesh.baseSize,
      contactKey: mesh.contactKey,
      footprint: mesh.footprint,
      drains,
      saved,
    };
  } finally {
    for (const obj of objects.reverse()) obj.delete();
  }
}

// Simulate the growing part from the bed upwards. Empty samples must
// connect to a side through already built layers to vent a suction cup.
// The last layer opens the top for the final trapped-volume estimate.
export function cupCheck(mesh) {
  const tree = spatial(mesh),
    { min, size } = bounds(mesh.verts);
  const pitch = Math.max(0.15, Math.max(...size) / 115);
  const [nx, ny, nz] = size.map((n) => Math.ceil(n / pitch) + 2);
  const area = nx * ny;
  const air = new Uint8Array(area * nz);
  const ray = new Ray(new Vector3(), new Vector3(0, 0, 1));
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      ray.origin.set(min[0] + (x - 0.49998) * pitch, min[1] + (y - 0.49997) * pitch, min[2] - 1);
      const hits = tree
        .raycast(ray, DoubleSide)
        .map((h) => h.point.z)
        .sort((a, b) => a - b);
      let at = 0;
      for (let z = 0; z < nz; z++) {
        while (hits[at] < min[2] + (z + 0.5) * pitch) at++;
        air[x + y * nx + z * area] = 1 - (at & 1);
      }
    }
  const roots = new Int32Array(air.length).fill(-1);
  function root(i) {
    while (roots[i] >= 0) {
      if (roots[roots[i]] >= 0) roots[i] = roots[roots[i]];
      i = roots[i];
    }
    return i;
  }
  function link(i, j) {
    if (!air[j]) return;
    i = root(i);
    j = root(j);
    if (i === j) return;
    if (roots[i] > roots[j]) [i, j] = [j, i];
    roots[i] += roots[j];
    roots[j] = i;
  }
  let peak = 0,
    height = 0,
    volume = 0,
    total = 0;
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const i = x + y * nx + z * area;
        if (!air[i]) continue;
        total++;
        if (x) link(i, i - 1);
        if (y) link(i, i - nx);
        if (z) link(i, i - area);
      }
    let count = 0;
    const exterior = root(0);
    for (let i = area * z; i < area * (z + 1); i++) if (air[i] && root(i) !== exterior) count++;
    if (count > peak) {
      peak = count;
      height = (z + 0.5) * pitch;
    }
  }
  // After removal from the build plate the underside can drain too.
  for (let i = 0; i < area; i++) if (air[i]) link(i, 0);
  volume = total + roots[root(0)];
  return { pitch, peak: peak * pitch * pitch, height, trapped: volume * pitch ** 3 };
}
