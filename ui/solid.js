import { sampleField } from './distance.js';
import { bounds, fit } from './geometry.js';

// Reconstruct from a sampled distance field or the original occupancy grid.
// Both methods fill enclosed air. The grid pitch controls the smallest gap.
export function solidify(data, resolution, radius, paint, precise = false) {
  const { min, size } = bounds(data),
    length = Math.max(...size);
  const pitch = length / resolution;
  if (
    !Number.isInteger(radius) ||
    radius < 0 ||
    radius > 3 ||
    !Number.isInteger(resolution) ||
    resolution < 16 ||
    resolution > 300
  )
    throw Error('Invalid voxel settings.');
  const pad = radius + 4;
  const [nx, ny, nz] = size.map((s) => Math.ceil(s / pitch) + 2 * pad + 1);
  if (nx * ny * nz > 24_000_000) throw Error('Grid is too large for this shape. Lower the detail level.');
  const plane = nx * ny,
    total = plane * nz;
  // Index the nearest sampled subtriangle per occupied cell. Zero means
  // unpainted, so even pure black is a valid sample.
  const labels = paint && new Uint32Array(total);
  const cells = new Uint8Array(total),
    queue = new Int32Array(total);
  const p = Float64Array.from(data, (x, i) => (x - min[i % 3]) / pitch + pad);
  const adjacent = [1, -1, nx, -nx, plane, -plane];
  const iso = 0.76 + radius * 0.5;
  let field,
    end = 0;
  if (precise) {
    field = sampleField(p, nx, ny, nz, iso, labels, paint?.protect ? paint.samples : null);
    for (let i = 0; i < total; i++) if (field[i] <= iso) cells[i] = 1;
  } else {
    const vector = (i, j) => [p[j] - p[i], p[j + 1] - p[i + 1], p[j + 2] - p[i + 2]];
    // Barycentric rows spaced by at most half a cell in either direction.
    let cost = 0;
    for (let i = 0; i < p.length; i += 9) {
      const a = vector(i, i + 3),
        b = vector(i, i + 6);
      const rows = Math.max(1, Math.ceil(2 * Math.hypot(...a)));
      const cols = Math.max(1, Math.ceil(2 * Math.hypot(...b)));
      cost += rows * cols;
      if (cost > 100_000_000) throw Error('Too much surface overlap. Reduce resolution or hide parts.');
      for (let j = 0; j <= rows; j++) {
        const t = j / rows,
          x = p[i] + t * a[0],
          y = p[i + 1] + t * a[1],
          z = p[i + 2] + t * a[2];
        const n = Math.max(1, Math.ceil((1 - t) * cols));
        for (let k = 0; k <= n; k++) {
          const u = ((1 - t) * k) / n;
          const cell =
            Math.round(x + u * b[0]) + nx * Math.round(y + u * b[1]) + plane * Math.round(z + u * b[2]);
          cells[cell] = 1;
          if (labels) labels[cell] = 1 + 4 * (i / 9) + (t > 0.5 ? 1 : u > 0.5 ? 2 : t + u < 0.5 ? 0 : 3);
        }
      }
    }

    for (let i = 0; i < total; i++) if (cells[i]) queue[end++] = i;
    let start = 0;
    for (let layer = 0; layer < radius; layer++) {
      const limit = end;
      for (; start < limit; start++)
        for (const d of adjacent) {
          const q = queue[start] + d;
          if (!cells[q]) {
            cells[q] = 1;
            if (labels) labels[q] = labels[queue[start]];
            queue[end++] = q;
          }
        }
    }
  }
  // Exterior flood fill. Boundary planes are empty, so wrapping across
  // adjacent rows only connects cells already on the exterior.
  queue[0] = 0;
  cells[0] = 2;
  end = 1;
  for (let i = 0; i < end; i++)
    for (const d of adjacent) {
      const q = queue[i] + d;
      if (cells[q] === 0) {
        cells[q] = 2;
        queue[end++] = q;
      }
    }
  // A consistent tetrahedral split avoids ambiguous marching-cubes saddles.
  const offsets = [0, 1, nx, nx + 1, plane, plane + 1, plane + nx, plane + nx + 1];
  const ring = [1, 3, 2, 6, 4, 5, 1],
    inside = [],
    outside = [],
    out = [];
  const point = Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, i >> 2]);
  const mid = (a, b) => {
    const pt = point[a].map((x, i) => (x + point[b][i]) * 0.5);
    pt.inCorner = a;
    pt.outCorner = b;
    return pt;
  };
  const table = Array.from({ length: 256 }, (_, mask) => {
    const pts = [];
    for (let j = 0; j < 6; j++) {
      inside.length = outside.length = 0;
      for (const q of [0, ring[j], ring[j + 1], 7]) ((mask >> q) & 1 ? inside : outside).push(q);
      if (!inside.length || !outside.length) continue;
      function face(a, b, c) {
        const u = b.map((x, k) => x - a[k]),
          v = c.map((x, k) => x - a[k]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const dot = n.reduce((s, x, k) => s + x * (point[outside[0]][k] - a[k]), 0);
        // Each output facet inherits the nearest inside corner of its tetrahedron.
        const distance = (q) => point[q].reduce((s, x, k) => s + (3 * x - a[k] - b[k] - c[k]) ** 2, 0);
        const nearest = inside.reduce((q, r) => (distance(q) <= distance(r) ? q : r));
        pts.push({ corner: offsets[nearest], points: [a, ...(dot > 0 ? [b, c] : [c, b])] });
      }
      const m = inside.flatMap((a) => outside.map((b) => mid(a, b)));
      face(m[0], m[1], m[2]);
      if (m.length === 4) face(m[1], m[2], m[3]);
    }
    return pts;
  });
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        const idx = x + y * nx + z * plane;
        let mask = 0;
        for (let i = 0; i < 8; i++) if (cells[idx + offsets[i]] !== 2) mask |= 1 << i;
        if (mask === 0 || mask === 255) continue;
        for (const { corner, points } of table[mask]) {
          for (const pt of points) {
            if (!field) {
              out.push(x + pt[0], y + pt[1], z + pt[2]);
              continue;
            }
            // Interpolate consistently from inside to outside. Limit tiny edges
            // near exact grid hits so the surface remains weldable.
            const a = pt.inCorner,
              b = pt.outCorner;
            const da = Math.min(field[idx + offsets[a]], iso - 0.001),
              db = field[idx + offsets[b]];
            const t = Math.max(0.06, Math.min(0.94, (iso - da) / (db - da)));
            const A = point[a],
              B = point[b];
            out.push(
              x + A[0] + t * (B[0] - A[0]),
              y + A[1] + t * (B[1] - A[1]),
              z + A[2] + t * (B[2] - A[2]),
            );
          }
          if (labels) {
            // A diagonal can touch a filled void with no original surface label.
            let label = labels[idx + corner];
            if (field) {
              const a = labels[idx + offsets[points[0].outCorner]],
                b = labels[idx + offsets[points[1].outCorner]],
                c = labels[idx + offsets[points[2].outCorner]];
              label = (a === b || a === c ? a : b === c ? b : label) || label;
            }
            if (!label) for (const d of offsets) if ((label = labels[idx + d])) break;
            paint.colors.push(paint.samples[label - 1] ?? 0xaaaaaa);
          }
        }
        if (out.length > 9_000_000) throw Error('Mesh exceeds one million faces. Lower the resolution.');
      }
  if (!out.length) throw Error('No geometry after voxelization.');
  return fit(out, length);
}

// Relax voxel steps with a bounded Laplacian pass. The original manifold
// connectivity is unchanged. Refit afterwards to preserve the requested size.
export function relax(mesh, length, passes = 6) {
  const { faces, verts } = mesh,
    sums = new Float32Array(verts.length);
  const counts = new Uint32Array(verts.length / 3);
  for (const i of faces) counts[i] += 2;
  for (let pass = 0; pass < passes; pass++) {
    sums.fill(0);
    for (let i = 0; i < faces.length; i += 3) {
      const a = 3 * faces[i],
        b = 3 * faces[i + 1],
        c = 3 * faces[i + 2];
      for (let j = 0; j < 3; j++) {
        sums[a + j] += verts[b + j] + verts[c + j];
        sums[b + j] += verts[a + j] + verts[c + j];
        sums[c + j] += verts[a + j] + verts[b + j];
      }
    }
    for (let i = 0; i < verts.length; i++)
      verts[i] += 0.58 * (sums[i] / counts[Math.floor(i / 3)] - verts[i]);
  }
  mesh.verts = fit(verts, length);
}
