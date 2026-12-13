import { isEmblem } from './emblems.js';
import { Vector3 } from 'three';
import { inflateSync } from 'fflate';

function address(i, n, mode) {
  if (mode === 'clamp') return Math.min(n - 1, Math.max(i, 0));
  const index = ((i % n) + n) % n;
  return mode === 'mirror' && Math.floor(i / n) % 2 ? n - 1 - index : index;
}

function readAlpha(image) {
  const packed = Uint8Array.from(atob(image.pixels), (c) => c.charCodeAt(0));
  const rgba = inflateSync(packed);
  const { width: w, height: h } = image;
  if (rgba.length !== 4 * w * h) throw Error('Invalid texture dimensions.');
  const alpha = new Uint8Array(w * h);
  let min = 255,
    max = 0;
  for (let i = 0; i < alpha.length; i++) {
    const a = (alpha[i] = rgba[4 * i + 3]);
    min = Math.min(min, a);
    max = Math.max(max, a);
  }
  if (min === 255 || max < 128) return null;
  return (u, v, wrap) => {
    const x = u * w - 0.5,
      y = v * h - 0.5;
    const i = Math.floor(x),
      j = Math.floor(y);
    const value = (a, b) => alpha[address(b, h, wrap[1]) * w + address(a, w, wrap[0])] / 255;
    const row = (b) => value(i, b) * (1 - (x - i)) + value(i + 1, b) * (x - i);
    return row(j) * (1 - (y - j)) + row(j + 1) * (y - j);
  };
}

// Work in the source triangle's barycentric plane. Matching edge samples
// keep adjacent triangles aligned even on curved, mirrored wing membranes.
function trace(layer, start, sample, steps) {
  const raw = layer.corners;
  const cutoff = layer.alpha === 'cutoff' ? layer.cutoff || 0.5 : 0.1;
  let transparent = 0;
  function vertex(i, j) {
    const x = i / steps,
      y = j / steps;
    const mix = (k) => raw[start + k] * (1 - x - y) + raw[start + k + 6] * x + raw[start + k + 12] * y;
    const d = sample(mix(4), mix(5), layer.wrap) * mix(3) - cutoff;
    if (d < 0) transparent++;
    return [x, y, d];
  }
  const grid = Array.from({ length: steps + 1 }, (_, i) =>
    Array.from({ length: steps - i + 1 }, (_, j) => vertex(i, j)),
  );
  if (!transparent) return null;
  const holes = [];
  function clip(a, b, c) {
    if (a[2] >= 0 && b[2] >= 0 && c[2] >= 0) return;
    const poly = [];
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      if (p[2] < 0) poly.push([p[0], p[1]]);
      if (p[2] < 0 !== q[2] < 0) {
        const t = p[2] / (p[2] - q[2]);
        poly.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
    holes.push(poly);
  }
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < steps - i; j++) {
      const b = grid[i + 1][j],
        c = grid[i][j + 1];
      clip(grid[i][j], b, c);
      if (i + j + 1 < steps) clip(b, grid[i + 1][j + 1], c);
    }
  return holes;
}

export function makeMasks(parts, xyz, colors, hideMarkers, wall, baked = false) {
  const patches = [];
  let face = 0;
  for (const part of parts) {
    if (!part.visible) continue;
    const skip = new Set(hideMarkers ? part.markers : []);
    const ids = new Map();
    const images = new Map();
    for (const layer of part.layers ?? []) {
      if (baked && isEmblem(part, layer)) continue;
      if (layer.alpha !== 'cutoff' && layer.alpha !== 'blend') continue;
      if (!images.has(layer.id)) images.set(layer.id, readAlpha(part.maps[layer.id]));
      const sample = images.get(layer.id);
      if (!sample) continue;
      for (let j = 0; j < layer.corners.length; j += 18) ids.set(layer.first + j / 18, { layer, j, sample });
    }
    for (let i = 0; i < part.colors.length; i++) {
      if (skip.has(i)) continue;
      const index = face++;
      if (!ids.has(i)) continue;
      const { layer, j, sample } = ids.get(i);
      const v = [0, 3, 6].map((k) => new Vector3().fromArray(xyz, index * 9 + k));
      const a = v[0],
        x = v[1].clone().sub(a),
        y = v[2].clone().sub(a);
      const normal = x.clone().cross(y);
      if (normal.length() < wall * wall * 0.1) continue;
      if (patches.length >= 1500) throw Error('Too many masked surfaces. Disable texture cutouts.');
      patches.push({ v, x, y, normal, layer, j, sample, color: colors[index] });
    }
  }
  return patches;
}

export function carve(kernel, whole, patches, objects, wall) {
  function keep(obj) {
    objects.push(obj);
    return obj;
  }
  // Remove tiny mask islands before cutting. An extra 40 microns
  // of overlap avoids slivers at adjacent triangle boundaries.
  const radius = Math.max(0.2, Math.min(0.6, wall / 2));
  const tools = [],
    tints = new Map();
  for (const patch of patches) {
    const { v, x, y, normal, layer, j, sample, color } = patch;
    const holes = trace(layer, j, sample, 32);
    if (!holes) continue;
    const origin = v[0],
      axis = x.clone().normalize(),
      z = normal.clone().normalize(),
      b = z.clone().cross(axis);
    const length = x.length(),
      skew = y.dot(axis),
      height = y.dot(b);
    const polygons = holes.map((poly) => poly.map(([u, t]) => [length * u + skew * t, height * t]));
    const start = objects.length;
    try {
      const mask = keep(new kernel.CrossSection(polygons));
      const clean = keep(mask.simplify(0.035));
      const shrunk = keep(clean.offset(-radius, 'Round', 2, 8));
      const expanded = keep(shrunk.offset(radius + 0.04, 'Round', 2, 8));
      const final = keep(expanded.simplify(0.045));
      if (final.area() < 0.12) continue;
      // Limit the cut to a shallow band around this particular surface.
      const depth = wall + 0.15;
      const tool = keep(
        keep(final.extrude(2 * depth)).transform([
          ...axis.toArray(),
          0,
          ...b.toArray(),
          0,
          ...z.toArray(),
          0,
          ...origin.clone().addScaledVector(z, -depth).toArray(),
          1,
        ]),
      );
      const cutter = tool.asOriginal();
      tints.set(cutter.originalID(), color);
      tools.push(cutter);
    } finally {
      while (objects.length > start) objects.pop().delete();
    }
    objects.push(tools.at(-1));
  }
  const body = tools.length ? keep(whole.subtract(keep(kernel.Manifold.union(tools)))) : whole;
  return { body, tints };
}
