import { terrain, plaque } from './terrain.js';
import Module from 'manifold-3d';
import { bounds, inspect } from './geometry.js';
let wasm;
export function getKernel() {
  return (wasm ??= library());
}
async function library() {
  const m = await Module();
  m.setup();
  return m;
}

// Bound just the contact area. Wings and raised arms should not force
// an oversized base. Expand ellipses until they also cover the corners.
export function footprint(verts, shape, margin, embed) {
  const near = [];
  for (let i = 0; i < verts.length; i += 3)
    if (verts[i + 2] <= embed + 0.5) near.push(verts[i], verts[i + 1], 0);
  if (!near.length) throw Error('No bed contact for this base.');
  const { min, size } = bounds(near);
  const x = min[0] + size[0] / 2,
    y = min[1] + size[1] / 2;
  let a = Math.max(1, size[0] / 2),
    b = Math.max(1, size[1] / 2);
  if (shape === 'round') a = b = Math.max(a, b);
  if (shape !== 'rectangle') {
    let scale = 1;
    for (let i = 0; i < near.length; i += 3)
      scale = Math.max(scale, Math.hypot((near[i] - x) / a, (near[i + 1] - y) / b));
    a *= scale;
    b *= scale;
  }
  return { x, y, a: a + margin, b: b + margin };
}

export async function addBase(
  mesh,
  {
    shape,
    margin,
    height,
    embed,
    color,
    surface,
    border,
    wrap = false,
    seed = 0,
    detail,
    label,
    accent = color,
  },
) {
  if (mesh.open || mesh.bad)
    throw Error('Base requires a closed surface. Check for open edges and edge conflicts.');
  if (
    !['round', 'oval', 'rectangle'].includes(shape) ||
    !(margin >= 1 && margin <= 100 && height >= 1 && height <= 30 && embed > 0 && embed < height)
  )
    throw Error('Check base dimensions. Embed must be less than base height.');
  if (embed >= bounds(mesh.verts).size[2]) throw Error('The base covers the model. Reduce embed depth.');
  const { x, y, a, b } = footprint(mesh.verts, shape, margin, embed);
  const kernel = await getKernel();
  const { Manifold, Mesh } = kernel;
  const objects = [];
  function keep(obj) {
    objects.push(obj);
    return obj;
  }
  try {
    const id = Manifold.reserveIDs(1);
    const input = new Mesh({
      numProp: 3,
      vertProperties: mesh.verts,
      triVerts: mesh.faces,
      faceID: Uint32Array.from(mesh.colors, (_, i) => i),
      runIndex: new Uint32Array([0, mesh.faces.length]),
      runOriginalID: new Uint32Array([id]),
    });
    const body = keep(new Manifold(input));
    const part = keep(body.translate([0, 0, height - embed]));
    const dims = { shape, x, y, a, b, height, surface, border, wrap: wrap && surface !== 'plain', seed };
    const paint = detail != null && surface !== 'plain' ? {} : null;
    const base =
      border || (surface && surface !== 'plain')
        ? terrain(kernel, keep, dims, paint)
        : shape === 'rectangle'
          ? keep(keep(Manifold.cube([2 * a, 2 * b, height])).translate([x - a, y - b, 0]))
          : keep(keep(keep(Manifold.cylinder(height, 1, 1, 128)).scale([a, b, 1])).translate([x, y, 0]));
    const solids = [part, base];
    let lettersId,
      width = a * 2,
      depth = b * 2;
    if (label) {
      const { ledge, raised, w, h } = plaque(kernel, keep, label, dims);
      width = Math.max(width, w);
      depth += h;
      const text = keep(raised.asOriginal());
      lettersId = text.originalID();
      solids.push(ledge, text);
    }
    const joined = keep(Manifold.union(solids));
    const out = joined.getMesh();
    // Follow input face IDs through the boolean cut. Base triangles are a
    // separate origin in Manifold, including those split around the feet.
    const colors = new Uint32Array(out.triVerts.length / 3);
    for (let k = 0; k < out.runOriginalID.length; k++) {
      for (let i = out.runIndex[k] / 3; i < out.runIndex[k + 1] / 3; i++)
        colors[i] =
          out.runOriginalID[k] === id
            ? mesh.colors[out.faceID[i]]
            : paint && out.runOriginalID[k] === paint.id && paint.detail[out.faceID[i]]
              ? detail
              : out.runOriginalID[k] === lettersId
                ? accent
                : color;
    }
    const xyz = Float32Array.from(
      { length: out.triVerts.length * 3 },
      (_, i) => out.vertProperties[out.triVerts[Math.floor(i / 3)] * 3 + (i % 3)],
    );
    const { min, size } = bounds(xyz);
    for (let i = 0; i < xyz.length; i += 3) {
      xyz[i] -= min[0] + size[0] / 2;
      xyz[i + 1] -= min[1] + size[1] / 2;
    }
    const result = inspect(xyz, false, colors);
    if (result.bad || result.open || result.shells > mesh.shells)
      throw Error('Base did not fuse cleanly. Change the embed depth.');
    return {
      ...result,
      translation: [-(min[0] + size[0] / 2), -(min[1] + size[1] / 2), height - embed],
      baseSize: [width, depth, height],
    };
  } finally {
    for (const obj of objects.reverse()) obj.delete();
  }
}
