// Base-relative centre, unit surface normal, radius (mm), signed strength
// and bottom lock per dab. Replay uses no face IDs, so changing the relief,
// moving the figure or reopening a project does not invalidate the layer.
export const maxDabs = 256;
export function validFreeform(dabs) {
  return (
    Array.isArray(dabs) &&
    dabs.length <= maxDabs &&
    dabs.every(
      (d) =>
        Array.isArray(d) &&
        d.length === 9 &&
        d.every(Number.isFinite) &&
        Math.abs(d[0]) <= 16 &&
        Math.abs(d[1]) <= 16 &&
        Math.abs(d[2]) <= 64 &&
        Math.abs(Math.hypot(d[3], d[4], d[5]) - 1) < 1e-4 &&
        d[6] >= 1 &&
        d[6] <= 20 &&
        Math.abs(d[7]) >= 0.05 &&
        Math.abs(d[7]) <= 1 &&
        (d[8] === 0 || d[8] === 1),
    )
  );
}

// Warp a neighbourhood along one normal, rather than displacing individual
// triangle normals (which tears hard edges). Limit penetration on thin bases
// and taper the warp smoothly into the locked bed. The underside includes
// the shared edge, even if an earlier unlocked stroke moved it away from Z=0.
export function deformBase(verts, { x, y, a, b, height, bottom }, [u, v, w, nx, ny, nz, r, strength, lock]) {
  const cx = x + u * a,
    cy = y + v * b,
    cz = w * height;
  const depth = Math.min(r, 0.8 / Math.hypot(nx / a, ny / b, nz / height));
  const extra = 1 / (depth * depth) - 1 / (r * r);
  const amplitude = strength * Math.min(2, depth * 0.42);
  const end = lock ? bottom * 3 : verts.length;
  const fade = Math.min(height, r * 0.65);
  for (let i = 0; i < end; i += 3) {
    const dx = verts[i] - cx;
    if (Math.abs(dx) >= r) continue;
    const dy = verts[i + 1] - cy,
      dz = verts[i + 2] - cz;
    const along = dx * nx + dy * ny + dz * nz;
    const t = 1 - (dx * dx + dy * dy + dz * dz) / (r * r) - along * along * extra;
    if (t <= 0) continue;
    const s = lock ? Math.max(0, Math.min(1, verts[i + 2] / fade)) : 1;
    const amount = amplitude * t * t * s * s * (3 - 2 * s);
    verts[i] += nx * amount;
    verts[i + 1] += ny * amount;
    verts[i + 2] += nz * amount;
  }
}
