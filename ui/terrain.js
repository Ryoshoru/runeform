import { relief } from './relief.js';

// Square-to-disc concentric mapping keeps the rim evenly spaced, including
// near diagonal corners. Reuse its exact indices down the entire side wall.
export function terrain(kernel, keep, { shape, x, y, a, b, height, surface, border, wrap, seed }, paint) {
  const sample = relief(surface, seed);
  const curved = shape !== 'rectangle';
  const radius = wrap ? Math.min(0.62, height * 0.37) : 0;
  const depth = wrap ? Math.min(0.57, height * 0.33) : 0;
  const inset = radius + depth;
  const ax = a - inset,
    by = b - inset;
  const pitch = surface === 'grass' ? 0.24 : 0.31;
  // Cap total cost for very large displays, preserving a useful split/repair budget.
  const count = (d) => Math.min(204, Math.max(16, 2 * Math.ceil(d / pitch)));
  const nx = count(ax),
    ny = count(by);
  const v = [],
    f = [],
    inks = [];
  function vertex(px, py, z, ink) {
    inks.push(ink);
    return v.push(x + px, y + py, z) / 3 - 1;
  }
  function quad(a, b, c, d) {
    // Cut across the flatter diagonal to reduce spikes at chip edges.
    if (Math.abs(v[3 * a + 2] - v[3 * c + 2]) <= Math.abs(v[3 * b + 2] - v[3 * d + 2]))
      f.push(a, b, c, a, c, d);
    else f.push(a, b, d, b, c, d);
  }
  const rim = [];
  const borderSize = Math.min(1.9, Math.min(ax, by) * 0.38);
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const u = (2 * i) / nx - 1,
        w = (2 * j) / ny - 1;
      let dx = u,
        dy = w;
      if (curved && (u || w)) {
        const alongX = Math.abs(u) > Math.abs(w);
        const r = alongX ? u : w,
          t = alongX ? ((Math.PI / 4) * w) / u : Math.PI / 2 - ((Math.PI / 4) * u) / w;
        dx = r * Math.cos(t);
        dy = r * Math.sin(t);
      }
      const px = ax * dx,
        py = by * dy;
      const distance =
        curved && (dx || dy)
          ? ((1 - Math.hypot(dx, dy)) * Math.hypot(dx, dy)) / Math.max(0.00001, Math.hypot(dx / ax, dy / by))
          : Math.min(ax - Math.abs(px), by - Math.abs(py));
      let h = sample(px, py);
      if (border && distance < borderSize) {
        const t = distance / borderSize;
        h = h + (0.94 + 0.11 * Math.sin(t * Math.PI) - h) * Math.min(1, (1 - t) * 3.5);
      }
      const k = vertex(px, py, height + h, h);
      if (i && j) quad(k - nx - 2, k - nx - 1, k, k - 1);
      const slot =
        j === 0 ? i : i === nx ? nx + j : j === ny ? 2 * nx + ny - i : i === 0 ? 2 * nx + 2 * ny - j : -1;
      if (slot >= 0) rim[slot] = { dx, dy, k };
    }
  let prev = rim.map((p) => p.k);
  function ring(point) {
    const next = rim.map(point);
    for (let i = 0; i < rim.length; i++) {
      const j = (i + 1) % rim.length;
      quad(next[i], next[j], prev[j], prev[i]);
    }
    prev = next;
  }
  if (wrap) {
    // Roll the displaced top through 90 degrees. Both end rings use the
    // identical field as their neighbours. A small foot fades to a flat bed.
    const run = (radius * Math.PI) / 2;
    function at(dx, dy, d) {
      const s = sample(dx * (ax + d), dy * (by + d));
      return border ? s + (0.94 - s) * Math.max(0, 1 - d / 0.78) : s;
    }
    for (let i = 1; i <= 5; i++) {
      const t = (i * Math.PI) / 10;
      ring(({ dx, dy }) => {
        const h = at(dx, dy, radius * t);
        const r = (radius + depth * Math.min(1, h)) * Math.sin(t);
        return vertex(dx * (ax + r), dy * (by + r), height - radius + (radius + h) * Math.cos(t), h);
      });
    }
    const drop = height - radius,
      steps = Math.min(44, Math.max(2, Math.ceil(drop / 0.31)));
    for (let i = 1; i < steps; i++) {
      const d = (drop * i) / steps,
        z = drop - d;
      ring(({ dx, dy }) => {
        const h = at(dx, dy, run + d);
        const offset = depth * (1 - Math.min(1, h)) * Math.min(1, z / 0.75);
        return vertex(dx * (a - offset), dy * (b - offset), z, h);
      });
    }
  }
  const footStart = f.length;
  const neutral = surface === 'sand' || surface === 'grass' ? 0 : 1;
  ring(({ dx, dy }) => vertex(dx * a, dy * b, 0, neutral));
  const mid = vertex(0, 0, 0, neutral);
  for (let i = 0; i < prev.length; i++) f.push(mid, prev[(i + 1) % prev.length], prev[i]);
  const { Mesh, Manifold } = kernel;
  const props = { numProp: 3 };
  let indices = f;
  if (paint) {
    paint.id = Manifold.reserveIDs(1);
    // Cut the triangles along the relief contour. A shared cut vertex on
    // each crossed edge keeps the colour boundary smooth and watertight.
    const highlight = surface === 'grass' || surface === 'sand';
    const level = highlight ? 0.53 : 0.37;
    const tagged = inks.map((h) => (highlight ? h > level : h < level));
    const detail = [],
      cuts = new Map();
    indices = [];
    function split(u, w) {
      const key = Math.min(u, w) * 16777216 + Math.max(u, w);
      if (!cuts.has(key)) {
        const t = Math.max(0.045, Math.min(0.955, (level - inks[u]) / (inks[w] - inks[u])));
        cuts.set(key, v.length / 3);
        for (let d = 0; d < 3; d++) v.push(v[3 * u + d] + t * (v[3 * w + d] - v[3 * u + d]));
      }
      return cuts.get(key);
    }
    for (let i = 0; i < f.length; i += 3) {
      let a = f[i],
        b = f[i + 1],
        c = f[i + 2];
      const colour = wrap || i < footStart;
      if (tagged[a] === tagged[b] && tagged[b] === tagged[c]) {
        indices.push(a, b, c);
        detail.push(colour && tagged[a]);
        continue;
      }
      if (tagged[a] === tagged[b]) [a, b, c] = [c, a, b];
      else if (tagged[a] === tagged[c]) [a, b, c] = [b, c, a];
      const p = split(a, b),
        q = split(a, c);
      indices.push(a, p, q, p, b, c, p, c, q);
      detail.push(colour && tagged[a], colour && tagged[b], colour && tagged[b]);
    }
    paint.detail = Uint8Array.from(detail);
    props.faceID = Uint32Array.from(paint.detail, (_, i) => i);
    props.runIndex = new Uint32Array([0, indices.length]);
    props.runOriginalID = new Uint32Array([paint.id]);
  }
  props.triVerts = new Uint32Array(indices);
  props.vertProperties = new Float32Array(v);
  return keep(new Manifold(new Mesh(props)));
}

// Sample the bundled typeface at high resolution, then merge row spans
// into polygon contours. No external font or lettering service is needed.
export function lettering(text) {
  if (!text.trim()) return null;
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d');
  const font = '700 54px Inter, sans-serif';
  ctx.font = font;
  const width = (canvas.width = Math.ceil(ctx.measureText(text.trim()).width) + 12);
  const height = (canvas.height = 78);
  ctx.font = font;
  ctx.fillText(text.trim(), 6, 57);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const spans = [];
  for (let y = 0; y < height; y++) {
    let left = -1;
    for (let i = 0; i <= width; i++) {
      const ink = i < width && rgba[4 * (y * width + i) + 3] >= 128;
      if (ink && left < 0) left = i;
      if (!ink && left >= 0) {
        spans.push([
          [left, -y - 1],
          [i, -y - 1],
          [i, -y],
          [left, -y],
        ]);
        left = -1;
      }
    }
  }
  if (!spans.length) return null;
  return { spans, width };
}
export function plaque(kernel, keep, label, { x, y, a, b, height }) {
  const w = Math.min(Math.max(2 * a, 32), Math.max(20, label.width * 0.12));
  const scale = (w - 2) / label.width;
  const h = 78 * scale + 1;
  const ledge = keep(keep(kernel.Manifold.cube([w, h + 1.25, height])).translate([x - w / 2, y - b - h, 0]));
  const letters = keep(keep(keep(new kernel.CrossSection(label.spans)).simplify(0.8)).extrude(0.8));
  const raised = keep(
    keep(letters.scale([scale, scale, 1])).translate([x - w / 2 + 1, y - b - 0.5, height - 0.2]),
  );
  if (raised.isEmpty()) throw Error('Use a shorter name for this base.');
  return { ledge, raised, w, h };
}
