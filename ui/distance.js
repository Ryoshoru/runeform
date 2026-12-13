function chroma(rgb) {
  const r = rgb >> 16,
    g = (rgb >> 8) & 255,
    b = rgb & 255;
  return Math.max(r, g, b) - Math.min(r, g, b);
}

// Populate a narrow band of exact point-to-triangle distances in grid units.
// Keeping the closest triangle also avoids painting the surface with the last
// face that happened to visit a voxel.
export function sampleField(p, nx, ny, nz, radius, labels, accents) {
  const plane = nx * ny;
  const field = new Float32Array(plane * nz).fill(radius + 2);
  const band = radius + 1.75;
  let cost = 0;
  // A second pass can bring a saturated inset (e.g. an eye) forward by
  // up to one grid cell. This changes only paint, never the distance field.
  for (let pass = 0; pass < (accents ? 2 : 1); pass++)
    for (let i = 0; i < p.length; i += 9) {
      const start = (4 * i) / 9;
      if (pass && ![0, 1, 2, 3].some((j) => chroma(accents[start + j]) >= 96)) continue;
      const a = p[i],
        b = p[i + 1],
        c = p[i + 2];
      const u = p[i + 3] - a,
        v = p[i + 4] - b,
        w = p[i + 5] - c;
      const d = p[i + 6] - a,
        e = p[i + 7] - b,
        f = p[i + 8] - c;
      const aa = u * u + v * v + w * w,
        bb = d * d + e * e + f * f,
        ab = u * d + v * e + w * f;
      const det = aa * bb - ab * ab;
      if (det <= 1e-14 * aa * bb) continue;
      const lx = Math.ceil(a + Math.min(0, u, d) - band),
        hx = Math.floor(a + Math.max(0, u, d) + band);
      const ly = Math.ceil(b + Math.min(0, v, e) - band),
        hy = Math.floor(b + Math.max(0, v, e) + band);
      const lz = Math.ceil(c + Math.min(0, w, f) - band),
        hz = Math.floor(c + Math.max(0, w, f) + band);
      cost += (hx - lx + 1) * (hy - ly + 1) * (hz - lz + 1);
      if (cost > 220_000_000)
        throw Error('Too much surface overlap. Try a coarser grid or the classic surface.');
      for (let z = lz; z <= hz; z++)
        for (let y = ly; y <= hy; y++)
          for (let x = lx; x <= hx; x++) {
            const X = x - a,
              Y = y - b,
              Z = z - c;
            const h = u * X + v * Y + w * Z,
              k = d * X + e * Y + f * Z;
            let t = (h * bb - k * ab) / det,
              s = (k * aa - h * ab) / det;
            if (t < 0 || s < 0 || t + s > 1) {
              // The closest point on an exterior projection lies on one of the three segments.
              const ta = Math.min(1, Math.max(0, h / aa)),
                sb = Math.min(1, Math.max(0, k / bb));
              const da = ta * (ta * aa - 2 * h),
                db = sb * (sb * bb - 2 * k);
              const edge = aa + bb - 2 * ab,
                hc = k - h + aa - ab;
              const sc = Math.min(1, Math.max(0, hc / edge)),
                dc = aa - 2 * h + sc * (sc * edge - 2 * hc);
              if (dc < da && dc < db) {
                t = 1 - sc;
                s = sc;
              } else if (da <= db) {
                t = ta;
                s = 0;
              } else {
                t = 0;
                s = sb;
              }
            }
            const idx = x + nx * y + plane * z;
            const dx = X - u * t - d * s,
              dy = Y - v * t - e * s,
              dz = Z - w * t - f * s;
            const dist = dx * dx + dy * dy + dz * dz;
            if (pass) {
              if (!labels[idx] || dist > (field[idx] + 1) ** 2) continue;
              const next = start + (t > 0.5 ? 1 : s > 0.5 ? 2 : t + s < 0.5 ? 0 : 3);
              const strength = chroma(accents[next]);
              if (strength >= 96 && strength > chroma(accents[labels[idx] - 1]) + 65)
                labels[idx] = next + 1;
              continue;
            }
            if (dist >= field[idx] * field[idx]) continue;
            field[idx] = Math.sqrt(dist);
            if (labels) labels[idx] = 1 + 4 * (i / 9) + (t > 0.5 ? 1 : s > 0.5 ? 2 : t + s < 0.5 ? 0 : 3);
          }
    }
  return field;
}
