import { Triangle, Vector3, Color } from 'three';
import { inflateSync } from 'fflate';
import { expandFaces, inspect } from './geometry.js';
import { textureTriangles } from './textures.js';

function address(x, n, wrap) {
  if (wrap === 'clamp') return Math.min(n - 1, Math.max(0, Math.floor(x * n)));
  const whole = Math.floor(x),
    i = Math.floor((x - whole) * n);
  return wrap === 'mirror' && whole % 2 ? n - 1 - i : i;
}

// Build a map from the smoothed, pre-seal triangle to its own UV corners.
// Never project by global proximity: opposite wing skins can be closer
// than the thickness of a repaired sheet.
export function textureSources(parts, hide, kept, parents, levels) {
  const indices = new Map(),
    samples = new Map();
  kept.forEach((f, i) => {
    const parent = parents ? parents[f] : f;
    if (parent != null) indices.set(parent, i);
  });
  let offset = 0;
  for (const part of parts) {
    if (!part.visible) continue;
    const skip = new Set(hide ? part.markers : []);
    const faces = [];
    for (let i = 0; i < part.colors.length; i++) if (!skip.has(i)) faces[i] = indices.get(offset++);
    if (part.override != null) continue;
    const images = new Map();
    for (const layer of part.layers ?? []) {
      const image = part.maps[layer.id];
      if (!images.has(image))
        images.set(image, inflateSync(Uint8Array.from(atob(image.pixels), (c) => c.charCodeAt(0))));
      const pixels = images.get(image);
      for (let j = 0; j < layer.corners.length; j += 18) {
        const id = faces[layer.first + j / 18];
        if (id == null) continue;
        let child = id * 4 ** levels;
        textureTriangles(layer.corners, j, levels, (a, b, c) =>
          samples.set(child++, { a, b, c, layer, image, pixels }),
        );
      }
    }
  }
  return samples;
}

const edge = (a, b) => Math.min(a, b) * 16777216 + Math.max(a, b);
const point = (mesh, i) => new Vector3().fromArray(mesh.verts, 3 * i);
const tri = (mesh, f) => new Triangle(...[0, 1, 2].map((j) => point(mesh, mesh.faces[3 * f + j])));
const linear = Array.from({ length: 256 }, (_, i) => new Color(i * 0x010101).r);
const weights = new Vector3(),
  color = new Color();
function sample({ a, b, c, layer, image, pixels }, triangle, p, fallback, cutouts) {
  triangle.closestPointToPoint(p, p);
  if (!triangle.getBarycoord(p, weights)) return fallback;
  const mix = (k) => a[k] * weights.x + b[k] * weights.y + c[k] * weights.z;
  const { width, height } = image;
  const index = 4 * (address(mix(4), width, layer.wrap[0]) + width * address(mix(5), height, layer.wrap[1]));
  // A solid cannot carry alpha. Preserve membrane markings as a darkened
  // version of the face colour, without sampling undefined RGB under zero alpha.
  // With real cutouts enabled only the physical openings should read as holes.
  if (layer.alpha !== 'opaque') {
    const alpha = pixels[index + 3] / 255;
    const threshold = layer.alpha === 'cutoff' ? layer.cutoff || 0.5 : 0.1;
    if (alpha * mix(3) < threshold)
      return cutouts ? fallback : color.setHex(fallback).multiplyScalar(0.16).getHex();
  }
  return color
    .setRGB(
      linear[pixels[index]] * mix(0),
      linear[pixels[index + 1]] * mix(1),
      linear[pixels[index + 2]] * mix(2),
    )
    .getHex();
}

function contrast(a, b) {
  return Math.max(
    Math.abs((a >> 16) - (b >> 16)),
    Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)),
    Math.abs((a & 255) - (b & 255)),
  );
}

// Refine coarse faces, then concentrate the remaining budget on contrast. The opposite face must take every
// midpoint too, even across a material seam or on an untextured wall.
export function refinePrint(mesh, reference, sources, parents, pitch, cutouts = false) {
  if (!Number.isFinite(pitch) || pitch < 0.15 || pitch > 2) throw Error('Check the texture detail size.');
  if (!sources.size) return mesh;
  if (mesh.colors.length > 240000) throw Error('Reduce smoothing before adding texture detail.');
  let current = mesh,
    labels = Uint32Array.from(mesh.colors, (_, i) => i),
    limited = false;
  const budget = 280000;
  const triangles = new Map();
  const maxPass = 9;
  for (let pass = 0; pass <= maxPass; pass++) {
    const verts = Array.from(current.verts),
      mids = new Map(),
      colors = current.colors.slice();
    const { faces } = current;
    const mid = (a, b) => {
      const key = edge(a, b);
      if (mids.has(key)) return;
      if (colors.length + 2 * mids.size + 2 > budget) {
        limited = true;
        return;
      }
      mids.set(key, verts.length / 3);
      for (let j = 0; j < 3; j++) verts.push((verts[3 * a + j] + verts[3 * b + j]) / 2);
    };
    for (let f = 0; f < colors.length; f++) {
      const label = labels[f],
        parent = parents[label],
        texture = sources.get(parent);
      if (!texture) continue;
      if (!triangles.has(parent)) triangles.set(parent, tri(reference, parent));
      const src = triangles.get(parent),
        t = tri(current, f),
        center = t.getMidpoint(new Vector3());
      const read = (p) => sample(texture, src, p, mesh.colors[label], cutouts);
      const rgb = (colors[f] = read(center.clone()));
      const sides = [t.a, t.b, t.c];
      const lengths = sides.map((p, j) => p.distanceTo(sides[(j + 1) % 3]));
      if (Math.max(...lengths) <= pitch * 1.5 || t.getArea() < pitch * pitch * 0.18) continue;
      // A spot wholly inside a broad triangle can miss every edge probe.
      // Establish a coarse sampling grid before culling low contrast regions.
      const probe =
        texture.layer.alpha === 'opaque' || Math.max(...lengths) <= pitch * 4 || t.getArea() < pitch * pitch;
      if (
        probe &&
        !sides.some(
          (p, j) =>
            contrast(rgb, read(p.clone().lerp(center, 0.18))) >= 15 ||
            contrast(
              rgb,
              read(
                p
                  .clone()
                  .lerp(sides[(j + 1) % 3], 0.5)
                  .lerp(center, 0.1),
              ),
            ) >= 15,
        )
      )
        continue;
      if (pass === maxPass) {
        limited = true;
        continue;
      }
      for (let j = 0; j < 3; j++)
        if (lengths[j] > pitch * 1.5) mid(faces[3 * f + j], faces[3 * f + ((j + 1) % 3)]);
    }
    if (!mids.size) {
      current = { ...current, colors };
      break;
    }
    const next = [],
      paint = [],
      ids = [];
    for (let f = 0; f < colors.length; f++) {
      const emit = (a, b, c) => {
        next.push(a, b, c);
        paint.push(colors[f]);
        ids.push(labels[f]);
      };
      const v = [faces[3 * f], faces[3 * f + 1], faces[3 * f + 2]];
      const m = v.map((a, j) => mids.get(edge(a, v[(j + 1) % 3])));
      const n = m.filter((x) => x != null).length;
      if (!n) {
        emit(...v);
        continue;
      }
      if (n === 3) {
        for (let j = 0; j < 3; j++) emit(v[j], m[j], m[(j + 2) % 3]);
        emit(...m);
        continue;
      }
      const i = m.findIndex((x, k) => x != null && m[(k + 2) % 3] == null);
      const a = v[i],
        b = v[(i + 1) % 3],
        c = v[(i + 2) % 3],
        x = m[i],
        y = m[(i + 1) % 3];
      emit(a, x, c);
      if (n === 1) emit(x, b, c);
      else {
        emit(x, b, y);
        emit(x, y, c);
      }
    }
    current = {
      verts: new Float32Array(verts),
      faces: new Uint32Array(next),
      colors: new Uint32Array(paint),
    };
    labels = new Uint32Array(ids);
  }
  const verified = inspect(expandFaces(current.verts, current.faces), false, current.colors);
  if (verified.open !== mesh.open || verified.bad !== mesh.bad || verified.shells !== mesh.shells)
    throw Error('Texture refinement changed connectivity. Choose coarser detail.');
  return {
    ...mesh,
    ...verified,
    removed: mesh.removed,
    limited,
    owners: mesh.owners && Int32Array.from(labels, (f) => mesh.owners[f]),
  };
}
