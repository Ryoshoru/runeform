import { validFreeform } from './freeform.js';
import { constrainOffset } from './basePosition.js';
import { sculptField } from './sculpt.js';
import { moundField, seatBand } from './contacts.js';
import { terrain, nameDeck, raisedName } from './terrain.js';
import Module from 'manifold-3d';
import { connectedVertices, bounds, expandFaces, inspect } from './geometry.js';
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
export function footprint(verts, shape, margin, embed, contacts = [], near = []) {
  for (let i = 0; i < verts.length; i += 3)
    if (verts[i + 2] <= embed + 0.5) near.push(verts[i], verts[i + 1], 0);
  for (const { x, y, radius } of contacts) {
    if (!radius) {
      near.push(x, y, 0);
      continue;
    }
    for (const dx of [-radius, radius]) for (const dy of [-radius, radius]) near.push(x + dx, y + dy, 0);
  }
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

const contactHeight = 0.82;

// Stamp contact regions in local millimetres. Under the feet the surface
// levels out at a known height so neither cracks nor tufts set the overlap.
// A two-pass distance field blends those patches into the surrounding relief.
function contactField(mesh, { x, y, a, b }, embed, level) {
  const pitch = Math.max(0.35, a / 320, b / 320);
  const nx = Math.ceil((2 * a) / pitch) + 1,
    ny = Math.ceil((2 * b) / pitch) + 1;
  const dist = new Float32Array(nx * ny).fill(Infinity);
  const { verts, faces } = mesh;
  const col = (v) => Math.round((v - x + a) / pitch),
    row = (v) => Math.round((v - y + b) / pitch);
  const z = embed + seatBand;
  for (let i = 0; i < faces.length; i += 3) {
    const ids = [faces[i] * 3, faces[i + 1] * 3, faces[i + 2] * 3];
    if (ids.every((k) => verts[k + 2] > z)) continue;
    // Clip low triangles before rasterising so a long sloping tail does
    // not flatten the whole base.
    const points = [];
    for (let n = 0; n < 3; n++) {
      const k = ids[n],
        l = ids[(n + 1) % 3],
        h = verts[k + 2],
        other = verts[l + 2];
      if (h <= z) points.push([col(verts[k]), row(verts[k + 1])]);
      if (h <= z !== other <= z) {
        const t = (z - h) / (other - h);
        points.push([
          col(verts[k] + t * (verts[l] - verts[k])),
          row(verts[k + 1] + t * (verts[l + 1] - verts[k + 1])),
        ]);
      }
    }
    const rows = points.map((p) => p[1]);
    for (let j = Math.max(0, Math.min(...rows)); j <= Math.min(ny - 1, Math.max(...rows)); j++) {
      let lo = nx,
        hi = -1;
      for (let n = 0; n < points.length; n++) {
        const [u, v] = points[n],
          [r, s] = points[(n + 1) % points.length];
        if (v === j) {
          lo = Math.min(lo, u);
          hi = Math.max(hi, u);
        }
        if (v < j !== s < j) {
          const t = u + ((j - v) * (r - u)) / (s - v);
          lo = Math.min(lo, t);
          hi = Math.max(hi, t);
        }
      }
      if (hi >= 0 && lo < nx)
        dist.fill(0, j * nx + Math.max(0, Math.floor(lo)), j * nx + Math.min(nx, Math.ceil(hi) + 1));
    }
  }
  for (const step of [1, -1]) {
    for (let k = step === 1 ? 0 : dist.length - 1; k >= 0 && k < dist.length; k += step) {
      const prev = k - step * nx;
      if (prev >= 0 && prev < dist.length) dist[k] = Math.min(dist[k], dist[prev] + 1);
      for (const side of [-1, 1]) {
        if ((k % nx) + side < 0 || (k % nx) + side >= nx) continue;
        if (side === -step) dist[k] = Math.min(dist[k], dist[k + side] + 1);
        if (prev >= 0 && prev < dist.length) dist[k] = Math.min(dist[k], dist[prev + side] + Math.SQRT2);
      }
    }
  }
  return (px, py, h) => {
    const i = col(x + px),
      j = row(y + py);
    if (i < 0 || j < 0 || i >= nx || j >= ny) return h;
    const t = Math.min(1, Math.max(0, (dist[j * nx + i] * pitch - 0.65) / 1.2));
    return level + (h - level) * t * t * (3 - 2 * t);
  };
}

export async function addBase(
  mesh,
  {
    shape,
    margin,
    height,
    embed = 0.12,
    color,
    surface,
    border,
    wrap = false,
    seed = 0,
    detail,
    label,
    hills = [],
    freeform = [],
    offset = [0, 0],
    accent = color,
  },
  contacts = [],
  layout = contacts,
  preview = false,
) {
  if (mesh.open || mesh.bad)
    throw Error('Base requires a closed surface. Check for open edges and edge conflicts.');
  if (
    !['round', 'oval', 'rectangle'].includes(shape) ||
    !(margin >= 1 && margin <= 100 && height >= 1 && height <= 30 && embed > 0 && embed < height)
  )
    throw Error('Check base dimensions. Embed must be less than base height.');
  if (embed >= bounds(mesh.verts).size[2]) throw Error('The base covers the model. Reduce embed depth.');
  const scenic = !!surface && surface !== 'plain';
  const crown = scenic ? contactHeight : 0;
  const lift = height + crown - embed;
  const near = [];
  const footprintSize = footprint(
    mesh.verts,
    shape,
    Math.max(margin, scenic || border ? 2.5 : 1),
    embed,
    layout,
    near,
  );
  if (label) {
    footprintSize.a = Math.max(footprintSize.a, 10, Math.min(24, label.width * 0.034));
    footprintSize.b = Math.max(footprintSize.b, 8);
    if (shape === 'round') footprintSize.a = footprintSize.b = Math.max(footprintSize.a, footprintSize.b);
  }
  const { a, b } = footprintSize;
  const placing = preview === 'position';
  let limits,
    shift = [0, 0];
  if (placing || offset[0] || offset[1]) {
    const points = new Float64Array((near.length / 3) * 2);
    for (let i = 0, j = 0; i < near.length; i += 3) {
      points[j++] = near[i] - footprintSize.x;
      points[j++] = near[i + 1] - footprintSize.y;
    }
    const inset = scenic || border ? 2 : 0.5;
    limits = { points, a: a - inset, b: b - inset, rectangle: shape === 'rectangle' };
    shift = constrainOffset(offset, limits);
  }
  // Work in the figure's coordinates. Moving the plinth oppositely keeps
  // face paint, raised contacts and the comparison source registered.
  const x = footprintSize.x - shift[0],
    y = footprintSize.y - shift[1];
  const dims = { shape, x, y, a, b, height, surface, border, wrap: wrap && surface !== 'plain', seed };
  if (!placing && contacts.length) dims.raise = moundField(contacts, crown, embed);
  if (!validFreeform(freeform)) throw Error('Invalid freeform strokes.');
  if (freeform.length) dims.freeform = freeform;
  if (hills.length) dims.sculpt = sculptField(hills, a, b);
  if (!placing && (scenic || dims.sculpt || dims.freeform || contacts.length || preview))
    dims.seat = contactField(mesh, dims, embed, crown);
  if (label) dims.deck = nameDeck(label, dims);
  if (preview && !placing) {
    delete dims.sculpt;
    return { ...terrain(null, null, dims), x, y, a, b, lift, color };
  }
  const kernel = await getKernel();
  const { Manifold, Mesh } = kernel;
  const objects = [];
  function keep(obj) {
    objects.push(obj);
    return obj;
  }
  try {
    if (placing) {
      // Show the fixed terrain and actual lettering. The foot seats and
      // any connection ramps are rebuilt at the new location on Apply.
      let lettering;
      if (label) {
        const text = raisedName(kernel, keep, label, dims).getMesh();
        lettering = { verts: text.vertProperties.slice(), faces: text.triVerts.slice(), color: accent };
      }
      return { ...terrain(null, null, dims), x, y, a, b, lift, color, limits, shift, lettering };
    }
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
    const part = keep(body.translate([0, 0, lift]));
    const paint = detail != null && surface !== 'plain' ? {} : null;
    const base =
      label || border || scenic || contacts.length || dims.sculpt || dims.freeform
        ? terrain(kernel, keep, dims, paint)
        : shape === 'rectangle'
          ? keep(keep(Manifold.cube([2 * a, 2 * b, height])).translate([x - a, y - b, 0]))
          : keep(keep(keep(Manifold.cylinder(height, 1, 1, 128)).scale([a, b, 1])).translate([x, y, 0]));
    const solids = [part, base];
    let lettersId,
      width = a * 2,
      depth = b * 2;
    if (label) {
      depth += dims.deck.depth;
      const text = keep(raisedName(kernel, keep, label, dims).asOriginal());
      lettersId = text.originalID();
      solids.push(text);
    }
    const deformedSize = freeform.length ? bounds(base.getMesh().vertProperties).size : null;
    const joined = keep(Manifold.union(solids));
    const out = joined.getMesh();
    // Follow input face IDs through the boolean cut. Base triangles are a
    // separate origin in Manifold, including those split around the feet.
    const colors = new Uint32Array(out.triVerts.length / 3);
    const owners = mesh.owners && new Int32Array(colors.length).fill(-1);
    for (let k = 0; k < out.runOriginalID.length; k++) {
      for (let i = out.runIndex[k] / 3; i < out.runIndex[k + 1] / 3; i++) {
        if (owners && out.runOriginalID[k] === id) owners[i] = mesh.owners[out.faceID[i]];
        colors[i] =
          out.runOriginalID[k] === id
            ? mesh.colors[out.faceID[i]]
            : paint && out.runOriginalID[k] === paint.id && paint.detail[out.faceID[i]]
              ? detail
              : out.runOriginalID[k] === lettersId
                ? accent
                : color;
      }
    }
    const xyz = expandFaces(out.vertProperties, out.triVerts);
    const { min, size } = bounds(xyz);
    for (let i = 0; i < xyz.length; i += 3) {
      xyz[i] -= min[0] + size[0] / 2;
      xyz[i + 1] -= min[1] + size[1] / 2;
      if (freeform.length) xyz[i + 2] -= min[2];
    }
    let result = inspect(xyz, false, colors);
    if (owners) result.owners = owners;
    if (
      (contacts.length || hills.length || freeform.length) &&
      !result.bad &&
      !result.open &&
      result.shells > mesh.shells
    )
      result = fillContactPockets(result, out, id);
    if (result.bad || result.open || result.shells > mesh.shells)
      throw Error('Base did not fuse cleanly. Change the embed depth.');
    return {
      ...result,
      translation: [-(min[0] + size[0] / 2), -(min[1] + size[1] / 2), lift - (freeform.length ? min[2] : 0)],
      baseSize: deformedSize ?? [width, depth, height],
      footprint: { a, b, x, y, lift, shift },
    };
  } finally {
    for (const obj of objects.reverse()) obj.delete();
  }
}

// A concave sole can seal a tiny void against the mound. Only fill
// negative-volume shells created at the join, never an existing hollow
// interior, resin cavity or disconnected positive-volume model part.
function fillContactPockets(mesh, out, bodyId) {
  const { verts: v, faces, colors } = mesh;
  const roots = connectedVertices(v.length / 3, faces);
  const shells = new Map();
  for (let k = 0; k < out.runOriginalID.length; k++) {
    const source = out.runOriginalID[k] === bodyId ? 1 : 2;
    for (let i = out.runIndex[k]; i < out.runIndex[k + 1]; i += 3) {
      const root = roots[faces[i]];
      if (!shells.has(root)) shells.set(root, { volume: 0, sources: 0 });
      const shell = shells.get(root);
      shell.sources |= source;
      const a = 3 * faces[i],
        b = 3 * faces[i + 1],
        c = 3 * faces[i + 2];
      const area2 = (v[b] - v[a]) * (v[c + 1] - v[a + 1]) - (v[b + 1] - v[a + 1]) * (v[c] - v[a]);
      shell.volume += (area2 * (v[a + 2] + v[b + 2] + v[c + 2])) / 6;
    }
  }
  const remove = new Set();
  for (const [root, s] of shells) if (s.sources === 3 && s.volume < 0 && s.volume >= -1) remove.add(root);
  if (!remove.size) return mesh;
  const keep = (i) => !remove.has(roots[faces[i]]);
  const filtered = inspect(
    expandFaces(
      v,
      faces.filter((_, i) => keep(i)),
    ),
    false,
    colors.filter((_, i) => keep(3 * i)),
  );
  if (mesh.owners) filtered.owners = mesh.owners.filter((_, i) => keep(3 * i));
  return filtered;
}
