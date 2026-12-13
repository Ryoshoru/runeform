// Perceptual distance in OKLab (Björn Ottosson). RGB values in files are sRGB.
const linear = Array.from({ length: 256 }, (_, i) => {
  const s = i / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});
export function lab(c) {
  const r = linear[c >>> 16],
    g = linear[(c >> 8) & 255],
    b = linear[c & 255];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
export function distance(a, b) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}
function area(v, f, i) {
  const a = f[i] * 3,
    b = f[i + 1] * 3,
    c = f[i + 2] * 3;
  const x = v[b] - v[a],
    y = v[b + 1] - v[a + 1],
    z = v[b + 2] - v[a + 2];
  const u = v[c] - v[a],
    w = v[c + 1] - v[a + 1],
    h = v[c + 2] - v[a + 2];
  return Math.hypot(y * h - z * w, z * u - x * h, x * w - y * u);
}

// Weight by surface area, so dense tessellation alone cannot dominate the palette.
export function separate({ verts, faces, colors }, limit, keep = []) {
  if (!Number.isInteger(limit) || limit < 2 || limit > 9) throw Error('Choose 2–9 filaments.');
  const byColor = new Map();
  for (let i = 0; i < colors.length; i++) {
    const rgb = colors[i];
    if (!byColor.has(rgb)) byColor.set(rgb, { rgb, point: lab(rgb), weight: 0, dist: Infinity });
    byColor.get(rgb).weight += area(verts, faces, i * 3);
  }
  const entries = [...byColor.values()].sort((a, b) => b.weight - a.weight || a.rgb - b.rgb);
  // Source colours pinned by the user get fixed cluster centres. Ignore
  // absent colours so changing a pose or hiding equipment frees the slot.
  const fixed = [...new Set(keep)].filter((c) => byColor.has(c)).slice(0, limit);
  const centers = fixed.length ? fixed.map((c) => byColor.get(c).point) : [entries[0].point];
  for (const c of centers.slice(0, -1))
    for (const e of entries) e.dist = Math.min(e.dist, distance(e.point, c));
  // Deterministic farthest-point seeding gives small contrasting details a chance.
  while (centers.length < limit) {
    let best = 0,
      next;
    for (const e of entries) {
      e.dist = Math.min(e.dist, distance(e.point, centers.at(-1)));
      const score = e.dist * Math.sqrt(e.weight);
      if (score > best) {
        best = score;
        next = e.point;
      }
    }
    if (!next) break;
    centers.push(next);
  }
  let groups;
  for (let pass = 0; pass < 15; pass++) {
    groups = centers.map(() => ({ weight: 0, sum: [0, 0, 0], members: [] }));
    let changed = false;
    for (const e of entries) {
      let best = Infinity,
        chosen = 0;
      for (let k = 0; k < centers.length; k++) {
        const d = distance(e.point, centers[k]);
        if (d < best) {
          best = d;
          chosen = k;
        }
      }
      if (e.index !== chosen) changed = true;
      e.index = chosen;
      const g = groups[chosen];
      g.members.push(e);
      g.weight += e.weight;
      for (let k = 0; k < 3; k++) g.sum[k] += e.point[k] * e.weight;
    }
    if (!changed) break;
    for (const [k, g] of groups.entries())
      if (k >= fixed.length && g.weight) centers[k] = g.sum.map((x) => x / g.weight);
  }
  // Pick a real sample closest to each mean. Order swatches by coverage.
  const palette = groups
    .filter((g) => g.members.length)
    .sort((a, b) => b.weight - a.weight)
    .map((g, index) => {
      const center = centers[g.members[0].index];
      let best = Infinity,
        rgb;
      for (const e of g.members) {
        e.index = index;
        const d = distance(e.point, center);
        if (d < best) {
          best = d;
          rgb = e.rgb;
        }
      }
      return rgb;
    });
  return { palette, slots: Uint8Array.from(colors, (c) => byColor.get(c).index) };
}

export function paintSlots(slots, palette) {
  return Uint32Array.from(slots, (i) => palette[i]);
}

// Merge a small connected patch into a larger neighbour across its longest
// shared boundary. Strict growth prevents cycles. Never jump between shells.
export function mergeSpecks({ verts, faces, colors }, slots, threshold, keep = []) {
  const n = slots.length;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const sizes = new Float64Array(n);
  const edges = new Map(),
    borders = [];
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < n; i++) {
    sizes[i] = area(verts, faces, i * 3) / 2;
    for (let j = 0; j < 3; j++) {
      const v = faces[i * 3 + j],
        w = faces[i * 3 + ((j + 1) % 3)];
      const key = Math.min(v, w) * 16777216 + Math.max(v, w);
      const other = edges.get(key);
      if (other === undefined) {
        edges.set(key, i);
        continue;
      }
      edges.delete(key);
      if (slots[other] === slots[i]) parent[root(other)] = root(i);
      else borders.push(other, i, v * 3, w * 3);
    }
  }
  const totals = new Float64Array(n);
  for (let i = 0; i < n; i++) totals[root(i)] += sizes[i];
  const locked = new Set();
  if (keep.length) for (let i = 0; i < n; i++) if (keep.includes(colors[i])) locked.add(root(i));
  const boundary = new Map();
  for (let i = 0; i < borders.length; i += 4) {
    let a = root(borders[i]),
      b = root(borders[i + 1]);
    if (totals[a] > totals[b]) [a, b] = [b, a];
    if (locked.has(a) || totals[a] >= threshold || totals[a] === totals[b]) continue;
    if (!boundary.has(a)) boundary.set(a, new Map());
    const links = boundary.get(a),
      v = borders[i + 2],
      w = borders[i + 3];
    const length = Math.hypot(verts[v] - verts[w], verts[v + 1] - verts[w + 1], verts[v + 2] - verts[w + 2]);
    links.set(b, (links.get(b) || 0) + length);
  }
  for (const [a, links] of boundary) {
    let longest = 0;
    for (const [b, length] of links)
      if (length > longest) {
        parent[a] = b;
        longest = length;
      }
  }
  return Uint8Array.from(slots, (_, i) => slots[root(i)]);
}

export function printPalette(mesh, limit, threshold, keep = []) {
  const { palette, slots } = separate(mesh, limit, keep);
  if (!threshold) return { palette, slots };
  const merged = mergeSpecks(mesh, slots, threshold, keep),
    used = new Set(merged);
  const ids = palette.map((_, i) => i).filter((i) => used.has(i));
  return { palette: ids.map((i) => palette[i]), slots: merged.map((i) => ids.indexOf(i)) };
}
