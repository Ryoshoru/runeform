import { fit } from './geometry.js';

// Corners share a normal only across a two-sided edge below the crease angle.
// Weight by corner angle so skinny triangles after a boolean cut have little influence.
const next = (i) => (i % 3 === 2 ? i - 2 : i + 1);
function surface({ verts: v, faces: f }, interpolate = false) {
  const bend = interpolate ? new Float32Array(f.length / 3) : null;
  const normals = new Float32Array(f.length * 3);
  const weights = new Float32Array(f.length);
  const edge = new Map(),
    mate = new Int32Array(f.length).fill(-1);
  const roots = Int32Array.from({ length: f.length }, (_, i) => i);
  function root(i) {
    while (roots[i] !== i) {
      roots[i] = roots[roots[i]];
      i = roots[i];
    }
    return i;
  }
  for (let i = 0; i < f.length; i++) {
    const j = next(i),
      k = next(j),
      a = f[i] * 3,
      b = f[j] * 3,
      c = f[k] * 3;
    const x = v[b] - v[a],
      y = v[b + 1] - v[a + 1],
      z = v[b + 2] - v[a + 2];
    const u = v[c] - v[a],
      w = v[c + 1] - v[a + 1],
      h = v[c + 2] - v[a + 2];
    const nx = y * h - z * w,
      ny = z * u - x * h,
      nz = x * w - y * u;
    const r = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (r) {
      normals[3 * i] = nx / r;
      normals[3 * i + 1] = ny / r;
      normals[3 * i + 2] = nz / r;
      if (bend && i % 3 === 0) {
        // On a tapered point, normals from the wider end can bow the long
        // edges outwards. Twice the area divided by the longest side squared
        // gives the shortest altitude / longest side, independent of scale.
        const longest2 = Math.max(
          x * x + y * y + z * z,
          u * u + w * w + h * h,
          (x - u) ** 2 + (y - w) ** 2 + (z - h) ** 2,
        );
        // Split strips of 5:1 or slimmer linearly. Ease up to full curvature
        // on well-proportioned triangles without a hard change at the cutoff.
        const t = Math.max(0, Math.min(1, (r / longest2 - 0.2) / 0.45));
        bend[i / 3] = t * t * (3 - 2 * t);
      }
      weights[i] = Math.atan2(r, x * u + y * w + z * h);
    }
    const key = Math.min(f[i], f[j]) * 16777216 + Math.max(f[i], f[j]);
    const other = edge.get(key);
    if (other == null) edge.set(key, i);
    else if (other >= 0) {
      if (mate[other] !== -1) {
        mate[mate[other]] = mate[other] = -1;
        edge.set(key, -1);
      } else {
        mate[other] = i;
        mate[i] = other;
      }
    }
  }
  const cutoff = Math.cos((55 * Math.PI) / 180);
  for (let i = 0; i < f.length; i++) {
    const j = mate[i];
    if (j < i) continue;
    let dot = 0;
    for (let d = 0; d < 3; d++) dot += normals[3 * i + d] * normals[3 * j + d];
    if (dot < cutoff || f[i] !== f[next(j)]) {
      mate[i] = mate[j] = -1;
      continue;
    }
    roots[root(i)] = root(next(j));
    roots[root(next(i))] = root(j);
  }
  const sums = new Float32Array(normals.length);
  for (let i = 0; i < f.length; i++) {
    const a = root(i) * 3;
    for (let d = 0; d < 3; d++) sums[a + d] += normals[3 * i + d] * weights[i];
  }
  for (let i = 0; i < f.length; i++) {
    const a = root(i) * 3,
      r = Math.hypot(sums[a], sums[a + 1], sums[a + 2]);
    if (r) for (let d = 0; d < 3; d++) normals[3 * i + d] = sums[a + d] / r;
  }
  return { normals, mate, bend };
}
// Interpolating subdivision using the cubic point-normal triangle edge midpoint.
// Original corners stay put. An edge gets exactly one midpoint across colour seams.
export function subdivide(mesh, levels, length, method = 'pn', onFit) {
  if (method === 'taubin') {
    if (!Number.isInteger(levels) || levels < 0 || levels > 2) throw Error('Invalid smoothing strength.');
    if (!levels) return mesh;
    const { mate } = surface(mesh);
    const relax = neighbourhood(mesh, mate);
    let coords = mesh.verts;
    for (let i = 0; i < levels * 2; i++) {
      coords = relax(coords, 0.5);
      coords = relax(coords, -0.53);
    }
    return { ...mesh, verts: fit(coords, length, onFit) };
  }
  if (
    !Number.isInteger(levels) ||
    levels < 0 ||
    levels > 2 ||
    (mesh.faces.length / 3) * 4 ** levels > 1000000
  )
    throw Error('Too many faces for subdivision. Reduce mesh smoothing.');
  for (let step = 0; step < levels; step++) {
    const { verts: v, faces: f, colors } = mesh;
    const { normals: n, mate, bend } = surface(mesh, method !== 'loop');
    const coords = Array.from(method === 'loop' ? neighbourhood(mesh, mate)(v) : v),
      mids = new Map(),
      faces = new Uint32Array(f.length * 4);
    const paint = new Uint32Array(colors.length * 4);
    function mid(i) {
      const j = next(i),
        a = f[i] * 3,
        b = f[j] * 3;
      const key = Math.min(f[i], f[j]) * 16777216 + Math.max(f[i], f[j]);
      if (mids.has(key)) return mids.get(key);
      const id = coords.length / 3;
      mids.set(key, id);
      if (method === 'loop' && mate[i] >= 0) {
        const c = 3 * f[next(j)],
          d = 3 * f[next(next(mate[i]))];
        for (let k = 0; k < 3; k++) coords.push((3 * (v[a + k] + v[b + k]) + v[c + k] + v[d + k]) / 8);
        return id;
      }
      let da = 0,
        db = 0,
        weight = 0;
      if (mate[i] >= 0) {
        // Both faces must agree on one midpoint, including across colour seams.
        weight = Math.min(bend[Math.floor(i / 3)], bend[Math.floor(mate[i] / 3)]) / 8;
      }
      if (weight) {
        for (let d = 0; d < 3; d++) {
          da += (v[b + d] - v[a + d]) * n[3 * i + d];
          db += (v[b + d] - v[a + d]) * n[3 * j + d];
        }
      }
      for (let d = 0; d < 3; d++)
        coords.push((v[a + d] + v[b + d]) / 2 + weight * (db * n[3 * j + d] - da * n[3 * i + d]));
      return id;
    }
    for (let i = 0; i < f.length; i += 3) {
      const a = mid(i),
        b = mid(i + 1),
        c = mid(i + 2);
      faces.set([f[i], a, c, a, f[i + 1], b, c, b, f[i + 2], a, b, c], 4 * i);
      paint.fill(colors[i / 3], (4 * i) / 3, (4 * i) / 3 + 4);
    }
    mesh = {
      ...mesh,
      verts: fit(coords, length, onFit),
      faces,
      colors: paint,
      open: 2 * mesh.open,
      bad: 2 * mesh.bad,
    };
  }
  return mesh;
}

// A closed, oriented vertex fan visits each neighbour exactly once. Freeze
// both ends of open edges, non-manifold joins and hard creases.
function neighbourhood({ verts, faces }, mate) {
  const size = verts.length / 3,
    locked = new Uint8Array(size),
    degree = new Uint32Array(size);
  for (let i = 0; i < faces.length; i++) {
    degree[faces[i]]++;
    if (mate[i] < 0) locked[faces[i]] = locked[faces[next(i)]] = 1;
  }
  return function relax(input, amount) {
    const sum = new Float64Array(input.length);
    for (let i = 0; i < faces.length; i++) {
      const a = faces[i] * 3,
        b = faces[next(i)] * 3;
      for (let k = 0; k < 3; k++) sum[a + k] += input[b + k];
    }
    for (let j = 0; j < size; j++) {
      const n = degree[j];
      const alpha =
        locked[j] || n < 3 ? 0 : (amount ?? 5 / 8 - (3 / 8 + Math.cos((2 * Math.PI) / n) / 4) ** 2);
      for (let k = 3 * j; k < 3 * j + 3; k++) sum[k] = input[k] + alpha * (sum[k] / (n || 1) - input[k]);
    }
    return sum;
  };
}
