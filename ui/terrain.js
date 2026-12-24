import { deformBase } from './freeform.js';
import { relief } from './relief.js';

// Square-to-disc concentric mapping keeps the rim evenly spaced, including
// near diagonal corners. Reuse its exact indices down the entire side wall.
export function terrain(
  kernel,
  keep,
  { shape, x, y, a, b, height, surface, border, wrap, seed, deck, seat, raise, sculpt, freeform = [] },
  paint,
) {
  const reliefAt = relief(surface, seed);
  // One continuous height field and outline for the plinth and inscription.
  // Widen the shoulders gradually, without stretching the surface pattern.
  const front = (px, py) => (deck && py < 0 ? py * deck.factor(px) : py);
  const sample = (px, py) => reliefAt(px, front(px, py));
  const curved = shape !== 'rectangle';
  const radius = wrap ? Math.min(0.62, height * 0.37) : 0;
  const depth = wrap ? Math.min(0.57, height * 0.33) : 0;
  const inset = radius + depth;
  const ax = a - inset,
    by = b - inset;
  const pitch = surface === 'grass' ? 0.24 : 0.31;
  // Cap total cost for very large displays, preserving a useful split/repair budget.
  const count = (d) => Math.min(204, Math.max(16, 2 * Math.ceil(d / pitch)));
  const nx = Math.max(deck ? 120 : 0, count(ax)),
    ny = count(by + (deck?.depth ?? 0));
  const v = [],
    f = [],
    inks = [];
  function vertex(px, py, z, ink) {
    inks.push(ink);
    return v.push(x + px, y + front(px, py), z) / 3 - 1;
  }
  function orient(a, b, c) {
    return (
      (v[3 * b] - v[3 * a]) * (v[3 * c + 1] - v[3 * a + 1]) -
      (v[3 * b + 1] - v[3 * a + 1]) * (v[3 * c] - v[3 * a])
    );
  }
  function quad(a, b, c, d, top = false) {
    // Cut across the flatter diagonal to reduce spikes at chip edges.
    let ac = Math.abs(v[3 * a + 2] - v[3 * c + 2]) <= Math.abs(v[3 * b + 2] - v[3 * d + 2]);
    // The disc mapping changes direction at its diagonals. A curved
    // shoulder can turn a cell concave, leaving only one interior diagonal.
    if (top) {
      if (orient(a, b, c) <= 0 || orient(a, c, d) <= 0) ac = false;
      else if (orient(a, b, d) <= 0 || orient(b, c, d) <= 0) ac = true;
    }
    if (ac) f.push(a, b, c, a, c, d);
    else f.push(a, b, d, b, c, d);
  }
  // Plain sides and a triangle fan under the base cannot carry a local
  // stroke. Use matching grids in the editor and for deformed exports.
  const dense = !kernel || freeform.length > 0;
  const underside = [];
  const rim = [];
  const influence = [];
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
      const actualY = front(px, py);
      const ink = h;

      // Seat the relief first. In particular a deliberately painted
      // shallow connection must reach the sole, even within the seat.
      if (seat) h = seat(px, actualY, h);
      if (raise) {
        const fade = Math.max(0, Math.min(1, distance / 2));
        h += (raise(x + px, y + actualY, h) - h) * fade * fade * (3 - 2 * fade);
      }
      const before = h;
      const fit = (t) => {
        if (seat && t !== before) t = before + (seat(px, actualY, t) - seat(px, actualY, before));
        return deck ? deck.crown(px, actualY, t) : t;
      };
      h = fit(h);
      const edge = Math.max(0, Math.min(1, distance / 1.5));
      if (!kernel) influence.push((fit(before + 1) - h) * edge * edge * (3 - 2 * edge));
      if (sculpt) h = fit(before + sculpt(px, actualY, distance));
      const k = vertex(px, py, height + h, raise || sculpt ? ink : h);
      if (i && j) quad(k - nx - 2, k - nx - 1, k, k - 1, true);
      const slot =
        j === 0 ? i : i === nx ? nx + j : j === ny ? 2 * nx + ny - i : i === 0 ? 2 * nx + 2 * ny - j : -1;
      if (dense) underside.push([dx, dy]);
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
  } else if (dense) {
    const steps = Math.min(72, Math.max(4, Math.ceil(height / 0.32)));
    for (let i = 1; i < steps; i++)
      ring(({ dx, dy, k }) => vertex(dx * a, dy * b, v[3 * k + 2] * (1 - i / steps), inks[k]));
  }
  const footStart = f.length;
  const neutral = surface === 'sand' || surface === 'grass' ? 0 : 1;
  const bottom = v.length / 3;
  if (dense) {
    // Mirror the top grid with reversed winding. Share the outer row with
    // the wall. The name deck can change which diagonal is in the cell.
    const bottomIndex = [];
    let slot = 0;
    ring((p) => {
      const k = vertex(p.dx * a, p.dy * b, 0, neutral);
      bottomIndex[p.k] = k;
      return k;
    });
    for (const [dx, dy] of underside) {
      const k = slot++;
      bottomIndex[k] ??= vertex(dx * a, dy * b, 0, neutral);
      if (k > nx && k % (nx + 1)) {
        const start = f.length;
        quad(bottomIndex[k - nx - 2], bottomIndex[k - nx - 1], bottomIndex[k], bottomIndex[k - 1], true);
        for (let i = start; i < f.length; i += 3) [f[i], f[i + 1]] = [f[i + 1], f[i]];
      }
    }
  } else {
    ring(({ dx, dy }) => vertex(dx * a, dy * b, 0, neutral));
    const mid = vertex(0, 0, 0, neutral);
    for (let i = 0; i < prev.length; i++) f.push(mid, prev[(i + 1) % prev.length], prev[i]);
  }
  if (!kernel)
    return {
      verts: new Float32Array(v),
      faces: new Uint32Array(f),
      influence: new Float32Array(influence),
      bottom,
      height,
    };
  if (freeform.length) {
    const frame = { x, y, a, b, height, bottom };
    for (const dab of freeform) deformBase(v, frame, dab);
  }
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

// Keep inner contours and their winding intact, including counters in B and 8.
export function vectorLabel(text, glyphs) {
  const spans = [];
  let pen = 0;
  for (const char of text.trim().normalize('NFC')) {
    const glyph = glyphs[char];
    if (!glyph) return null;
    const [advance, paths] = glyph;
    for (const path of paths) spans.push(path.map(([x, y]) => [(pen + x) / 32, y / 32]));
    pen += advance + 64;
  }
  if (!spans.length) return null;
  const points = spans.flat(),
    xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const left = Math.min(...xs),
    top = Math.max(...ys);
  for (const point of points) {
    point[0] -= left;
    point[1] -= top;
  }
  return { spans, width: Math.max(...xs) - left, height: top - Math.min(...ys), vector: true };
}

// Sample the bundled typeface at high resolution, then merge row spans
// into polygon contours. No external font or lettering service is needed.
export function lettering(text, style = 'pixel') {
  if (!text.trim()) return null;
  if (style === 'smooth') {
    const label = vectorLabel(text, __LETTER_GLYPHS__);
    if (label) return label;
    // Keep characters outside the bundled Latin font via system fallback.
    style = 'modern';
  }
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d');
  const font = style === 'modern' ? '700 54px Inter, sans-serif' : '72px Jersey, Inter, sans-serif';
  ctx.font = font;
  const width = (canvas.width = Math.ceil(ctx.measureText(text.trim()).width) + 12);
  const height = (canvas.height = 96);
  ctx.font = font;
  ctx.fillText(text.trim(), 6, 71);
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
  const top = spans[0][2][1],
    bottom = spans.at(-1)[0][1];
  for (const span of spans) for (const point of span) point[1] -= top;
  return { spans, width, height: top - bottom };
}

// Profile of the front extension in plan view. A cubic joins the front
// lip with the ellipse tangent on either side. Its two bends form a rounded
// outer corner and a concave fillet at the root of each shoulder.
export function nameDeck(label, { a, b, shape, surface, height, wrap }) {
  const curved = shape !== 'rectangle';
  const lines = label.height ?? 78;
  const scale = Math.min(5.2 / lines, (1.24 * a - 2) / label.width);
  const half = (label.width * scale) / 2;
  const band = lines * scale;
  const depth = band + 5.4;
  const inset = wrap ? Math.min(0.62, height * 0.37) + Math.min(0.57, height * 0.33) : 0;
  const top = b + depth,
    flat = Math.min(a * 0.66, half + 1.25);
  const join = Math.min(0.94 * a, flat + Math.max(3, Math.min(11, depth * 1.05)));
  // Bow the front slightly on curved bases. Stay clear of the letter strokes.
  const bow = curved ? Math.min(0.65, flat * 0.05) : 0;
  const edge = (x) => (curved ? b * Math.sqrt(1 - (x / a) ** 2) : b);
  const slope = curved ? (-b * b * join) / (a * a * edge(join)) : 0;
  const level = surface && surface !== 'plain' ? 0.72 : 0;
  const centre = -b - depth / 2 + inset * 0.35;
  return {
    depth,
    scale,
    centre,
    level,
    band,
    factor(px) {
      const x = Math.abs(px);
      if (x >= join) return 1;
      if (x <= flat) return (top - bow * (x / flat) ** 2) / edge(x);
      const u = (x - flat) / (join - flat);
      const end = edge(join);
      const radius =
        top -
        bow +
        (end - top + bow) * u * u * (3 - 2 * u) +
        (join - flat) * (slope * u * u * (u - 1) - ((2 * bow) / flat) * u * (1 - u) ** 2);
      return radius / edge(x);
    },
    // Fade down to a level writing area. The surrounding stone and sides
    // use exactly the same relief and colours as the rest of the base.
    crown(px, py, h) {
      const d = Math.max(Math.abs(px) - half, Math.abs(py - centre) - band / 2);
      const t = Math.max(0, Math.min(1, (d - 0.5) / 1.1));
      return level + (h - level) * t * t * (3 - 2 * t);
    },
  };
}
export function raisedName(kernel, keep, label, { x, y, height, deck }) {
  const { scale, centre, level, band } = deck;
  const letters = keep(
    keep(keep(new kernel.CrossSection(label.spans)).simplify(label.vector ? 0.02 : 0.55)).extrude(1.05),
  );
  const raised = keep(
    keep(letters.scale([scale, scale, 1])).translate([
      x - (label.width * scale) / 2,
      y + centre + band / 2,
      height + level - 0.35,
    ]),
  );
  if (raised.isEmpty()) throw Error('Use a shorter name for this base.');
  return raised;
}
