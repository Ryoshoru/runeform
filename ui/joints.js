import { Matrix4, Vector3 } from 'three';
import { getKernel } from './base.js';
import { inspect } from './geometry.js';
import { bridgeSurface, nearestBridge, anchoredPillar, validBridges } from './bridge.js';
import { findPieces, selectPieces } from './pieces.js';

// Keep a reference to the original painted face, even through multiple booleans.
// Generated faces inherit a nearby colour without introducing another filament.
export async function withSolid(mesh, operation) {
  if (mesh.open || mesh.bad) throw Error('A closed surface is required for this edit.');
  const { Manifold, Mesh } = await getKernel();
  const objects = [];
  function keep(object) {
    objects.push(object);
    return object;
  }
  const id = Manifold.reserveIDs(1);
  function output(body, tint) {
    const out = body.getMesh();
    const sourceFaces = new Uint32Array(out.triVerts.length / 3);
    for (let k = 0; k < out.runOriginalID.length; k++) {
      const original = out.runOriginalID[k] === id;
      for (let f = out.runIndex[k] / 3; f < out.runIndex[k + 1] / 3; f++) {
        const mapped = original ? out.faceID[f] : (tint.get(out.runOriginalID[k]) ?? tint.get('default'));
        if (mapped == null) throw Error('Missing source colour for the new surface.');
        sourceFaces[f] = mapped;
      }
    }
    const xyz = Float32Array.from(
      { length: out.triVerts.length * 3 },
      (_, i) => out.vertProperties[3 * out.triVerts[Math.floor(i / 3)] + (i % 3)],
    );
    const result = inspect(xyz);
    if (result.open || result.bad || (result.shells > 1 && findPieces(result).items.length > 1))
      throw Error('The operation would leave disconnected or invalid edges.');
    return { ...result, sourceFaces };
  }
  function rod(start, direction, length, radius, sides) {
    const x = new Vector3(Math.abs(direction.x) < 0.9 ? 1 : 0, Math.abs(direction.x) < 0.9 ? 0 : 1, 0)
      .cross(direction)
      .normalize();
    const y = direction.clone().cross(x);
    const transform = new Matrix4().makeBasis(x, y, direction).setPosition(start);
    return keep(keep(Manifold.cylinder(length, radius, radius, sides)).transform(transform.elements));
  }
  try {
    const body = keep(
      new Manifold(
        new Mesh({
          numProp: 3,
          vertProperties: mesh.verts,
          triVerts: mesh.faces,
          faceID: mesh.sourceFaces ?? Uint32Array.from({ length: mesh.faces.length / 3 }, (_, i) => i),
          runIndex: new Uint32Array([0, mesh.faces.length]),
          runOriginalID: new Uint32Array([id]),
        }),
      ),
    );
    function releaseTools() {
      while (objects.length > 1) objects.pop().delete();
    }
    return operation({ body, keep, output, rod, Manifold, releaseTools });
  } finally {
    for (const obj of objects.reverse()) obj.delete();
  }
}

export async function attachPieces(mesh, review, excluded, attached, profile, manual = []) {
  if (
    !profile ||
    !review.measured ||
    attached.some((i) => {
      const p = review.items[i];
      return !p || p.body === i || p.internal || excluded.includes(i) || excluded.includes(p.body);
    })
  )
    throw Error('Include the matching body to attach a piece.');
  const ids = review.items.map((p) => p.id);
  if (!validBridges(manual, attached)) throw Error('Invalid bridge settings.');
  // Check each body independently. Two separate actors with valid
  // bridges should never be required to form one connected shell.
  const groups = new Map();
  for (const id of attached) {
    const body = review.items[id].body;
    if (!groups.has(body)) groups.set(body, []);
    groups.get(body).push(id);
  }
  const bridges = [], outputs = [];
  for (const [bodyId, details] of groups) {
    const surface = bridgeSurface(mesh, review, bodyId);
    const pillars = details.map((id) => {
      const detail = bridgeSurface(mesh, review, id);
      const override = manual.find((b) => b.id === id);
      const bridge = override ?? nearestBridge(surface, detail, review.items[id], profile);
      const rod = anchoredPillar(surface, detail, bridge);
      bridges.push({ ...bridge, manual: !!override });
      return rod;
    });
    const skip = ids.filter((i) => i !== bodyId && !details.includes(i));
    const selected = selectPieces(mesh, review, skip);
    const joined = await withSolid(selected, ({ body, keep, rod, output, Manifold }) => {
      const tint = new Map();
      const rods = pillars.map((b) => {
        const support = keep(rod(b.start, b.direction, b.length, b.radius, 20).asOriginal());
        tint.set(support.getMesh().runOriginalID[0], b.face);
        return support;
      });
      return output(keep(Manifold.union([...body.decompose().map(keep), ...rods])), tint);
    });
    outputs.push(joined);
  }
  const used = ids.filter((i) => groups.has(i) || attached.includes(i) || excluded.includes(i));
  if (used.length < ids.length) outputs.push(selectPieces(mesh, review, used));
  const output = outputs.length === 1 ? outputs[0] : combine(outputs);
  if (mesh.owners) output.owners = Int32Array.from(output.sourceFaces, (f) => mesh.owners[f]);
  return { ...output, bridges };
}

export function combine(meshes) {
  const count = meshes.reduce((n, m) => n + m.faces.length / 3, 0);
  const xyz = new Float32Array(count * 9),
    sourceFaces = new Uint32Array(count);
  let at = 0;
  for (const mesh of meshes) {
    sourceFaces.set(mesh.sourceFaces, at / 9);
    for (const v of mesh.faces) for (let k = 0; k < 3; k++) xyz[at++] = mesh.verts[3 * v + k];
  }
  return { ...inspect(xyz), sourceFaces };
}
