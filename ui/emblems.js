import { Vector3 } from 'three';
import { inflateSync } from 'fflate';

// A cape emblem is often a tiny, separate alpha-tested patch over the cloth.
// Limit refinement to these patches. Never tessellate the entire costume.
export function isEmblem(part, layer) {
  if (part.slot !== 'Cape' || layer.alpha !== 'cutoff' || layer.corners.length > 64 * 18) return false;
  // Decals occupy the whole image. Ignore small trim pieces on a texture atlas.
  const uv = layer.corners;
  for (let axis = 4; axis < 6; axis++) {
    let lo = Infinity,
      hi = -Infinity;
    for (let i = axis; i < uv.length; i += 6) {
      lo = Math.min(lo, uv[i]);
      hi = Math.max(hi, uv[i]);
    }
    if (lo > 0.15 || hi < 0.85 || lo < -0.15 || hi > 1.15) return false;
  }
  return true;
}

// A flat decal disappears in monochrome. Extrude along the patch normal
// with a small overlap behind the cloth so the print union can attach it.
function relief(layer, vertices, colors, depth) {
  const { normal, triangles } = layer;
  normal.normalize();
  const rim = new Map(),
    heights = new Map();
  // Share one height at each corner across UV seams. A shallow bevel
  // exposes the outline even in a straight-on, unpainted view.
  for (const [a, b, c, , rgb] of triangles) {
    const light = (0.2126 * (rgb >> 16) + 0.7152 * ((rgb >> 8) & 255) + 0.0722 * (rgb & 255)) / 255;
    for (const point of [a, b, c]) {
      const key = point.join(',');
      const sample = heights.get(key) ?? { sum: 0, count: 0 };
      sample.sum += light;
      sample.count++;
      heights.set(key, sample);
    }
  }
  function add(a, b, c, color) {
    vertices.push(...a, ...b, ...c);
    colors.push(color);
  }
  const shift = (point, scale) => point.map((x, k) => x + normal.getComponent(k) * depth * scale);
  for (const [a, b, c, color] of triangles) {
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const x = u.join(','),
        y = v.join(',');
      const key = x < y ? x + '/' + y : y + '/' + x;
      if (!rim.delete(key)) rim.set(key, [u, v, color]);
    }
  }
  for (const [u, v] of rim.values()) {
    heights.get(u.join(',')).edge = true;
    heights.get(v.join(',')).edge = true;
  }
  function front(p) {
    const h = heights.get(p.join(','));
    return shift(p, h.edge ? 0.22 : 0.36 + (0.4 * h.sum) / h.count);
  }
  for (const [a, b, c, color] of triangles) {
    add(front(a), front(b), front(c), color);
    add(shift(c, -0.5), shift(b, -0.5), shift(a, -0.5), color);
  }
  for (const [u, v, color] of rim.values()) {
    const a = front(u),
      b = front(v),
      c = shift(u, -0.5),
      d = shift(v, -0.5);
    add(b, a, c, color);
    add(b, c, d, color);
  }
}

export function bakeEmblems(parts, xyz, input, hide, depth = 0.8) {
  const patches = new Map();
  const decals = [];
  let start = 0;
  for (const part of parts) {
    if (!part.visible) continue;
    const skip = new Set(hide ? part.markers : []);
    const images = new Map();
    for (const layer of part.layers ?? []) {
      if (!isEmblem(part, layer)) continue;
      const image = part.maps[layer.id];
      if (!images.has(image)) {
        const pixels = inflateSync(Uint8Array.from(atob(image.pixels), (c) => c.charCodeAt(0)));
        images.set(image, pixels.some((a, i) => i % 4 === 3 && a < 255) ? pixels : null);
      }
      const pixels = images.get(image);
      if (!pixels) continue;
      const decal = { normal: new Vector3(), triangles: [] };
      decals.push(decal);
      for (let j = 0; j < layer.corners.length; j += 18) {
        const i = layer.first + j / 18;
        if (!skip.has(i))
          patches.set(start + i - [...skip].filter((k) => k < i).length, {
            layer,
            j,
            image,
            pixels,
            override: part.override,
            decal,
          });
      }
    }
    start += part.colors.length - skip.size;
  }
  if (!patches.size) return null;
  const vertices = [],
    parents = [],
    colors = [];
  for (let f = 0; f < input.length; f++) {
    const patch = patches.get(f);
    if (!patch) {
      vertices.push(...xyz.subarray(f * 9, f * 9 + 9));
      colors.push(input[f]);
      parents.push(f);
      continue;
    }
    const { layer, j, image, pixels, override } = patch;
    const { width, height } = image;
    const at = (i) => new Vector3().fromArray(xyz, f * 9 + 3 * i);
    patch.decal.normal.add(
      at(1)
        .sub(at(0))
        .cross(at(2).sub(at(0))),
    );
    const steps = 24;
    const wrap = (v, mode) => {
      if (mode === 'clamp') return Math.max(0, Math.min(1, v));
      const n = Math.floor(v);
      return mode === 'mirror' && n % 2 ? 1 - (v - n) : v - n;
    };
    function point(s, t) {
      const weights = [steps - s - t, s, t];
      const mix = (src, base, stride) =>
        weights.reduce((sum, w, k) => sum + w * src[base + stride * k], 0) / steps;
      const corner = (k) => mix(layer.corners, j + k, 6);
      const x = Math.min(width - 1, Math.floor(wrap(corner(4), layer.wrap[0]) * width));
      const y = Math.min(height - 1, Math.floor(wrap(corner(5), layer.wrap[1]) * height));
      const p = 4 * (x + y * width);
      return {
        pos: [0, 1, 2].map((k) => mix(xyz, f * 9 + k, 3)),
        a: (pixels[p + 3] / 255) * corner(3) - (layer.cutoff || 0.5),
        rgb: [0, 1, 2].map((k) => pixels[p + k] * Math.pow(corner(k), 1 / 2.2)),
      };
    }
    function triangle(a, b, c) {
      const visible = [a, b, c].filter((v) => v.a >= 0);
      if (!visible.length) return;
      const poly = [];
      for (const [u, v] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        if (u.a >= 0) poly.push(u.pos);
        if (u.a >= 0 !== v.a >= 0) poly.push(u.pos.map((x, k) => (x * v.a - v.pos[k] * u.a) / (v.a - u.a)));
      }
      const rgb = [0, 1, 2].reduce(
        (color, k) =>
          color * 256 + Math.round(visible.reduce((sum, p) => sum + p.rgb[k], 0) / visible.length),
        0,
      );
      for (let i = 2; i < poly.length; i++) {
        patch.decal.triangles.push([poly[0], poly[i - 1], poly[i], override ?? rgb, rgb]);
      }
    }
    const grid = Array.from({ length: steps + 1 }, (_, x) =>
      Array.from({ length: steps + 1 - x }, (_, y) => point(x, y)),
    );
    for (let x = 0; x < steps; x++)
      for (let y = 0; y < steps - x; y++) {
        const b = grid[x + 1][y],
          c = grid[x][y + 1];
        triangle(grid[x][y], b, c);
        if (x + y + 1 < steps) triangle(b, grid[x + 1][y + 1], c);
      }
  }
  for (const decal of decals) relief(decal, vertices, colors, depth);
  return { parents, xyz: new Float32Array(vertices), colors: new Uint32Array(colors) };
}
