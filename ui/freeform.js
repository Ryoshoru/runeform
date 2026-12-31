import { maxDabs } from './sculpt.js';

// Base-relative centre, unit surface normal, radius (mm), signed strength
// and bottom lock per dab. Replay uses no face IDs, so changing the relief,
// moving the figure or reopening a project does not invalidate the layer.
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
export function deformBase(
  verts,
  { x, y, a, b, height, bottom },
  [u, v, w, nx, ny, nz, r, strength, lock],
  blocks,
  touch,
) {
  const cx = x + u * a,
    cy = y + v * b,
    cz = w * height;
  const depth = Math.min(r, 0.8 / Math.hypot(nx / a, ny / b, nz / height));
  const extra = 1 / (depth * depth) - 1 / (r * r);
  const amplitude = strength * Math.min(2, depth * 0.42);
  const end = lock ? bottom * 3 : verts.length;
  const fade = Math.min(height, r * 0.65);
  function warp(start, stop) {
    for (let i = start; i < stop; i += 3) {
      const dx = verts[i] - cx;
      if (Math.abs(dx) >= r) continue;
      const dy = verts[i + 1] - cy,
        dz = verts[i + 2] - cz;
      const along = dx * nx + dy * ny + dz * nz;
      const t = 1 - (dx * dx + dy * dy + dz * dz) / (r * r) - along * along * extra;
      if (t <= 0) continue;
      const s = lock ? Math.max(0, Math.min(1, verts[i + 2] / fade)) : 1;
      const amount = amplitude * t * t * s * s * (3 - 2 * s);
      touch?.(i / 3);
      verts[i] += nx * amount;
      verts[i + 1] += ny * amount;
      verts[i + 2] += nz * amount;
    }
  }
  if (!blocks) return warp(0, end);
  for (const block of blocks) {
    if (block.start >= end) break;
    if (
      cx + r <= block.x0 ||
      cx - r >= block.x1 ||
      cy + r <= block.y0 ||
      cy - r >= block.y1 ||
      cz + r <= block.z0 ||
      cz - r >= block.z1
    )
      continue;
    warp(block.start, Math.min(end, block.end));
    refit(verts, block);
  }
}

// Base vertices follow grid rows and perimeter rings. Short contiguous runs
// give tight bounds without sorting. Refit after each hit because a brush
// can move a vertex into range of a later stroke.
function refit(verts, block) {
  let x0 = Infinity,
    y0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    z1 = -Infinity;
  for (let i = block.start; i < block.end; i += 3) {
    x0 = Math.min(x0, verts[i]);
    x1 = Math.max(x1, verts[i]);
    y0 = Math.min(y0, verts[i + 1]);
    y1 = Math.max(y1, verts[i + 1]);
    z0 = Math.min(z0, verts[i + 2]);
    z1 = Math.max(z1, verts[i + 2]);
  }
  block.x0 = x0;
  block.y0 = y0;
  block.z0 = z0;
  block.x1 = x1;
  block.y1 = y1;
  block.z1 = z1;
}

export function replayFreeform(verts, frame, dabs) {
  let blocks;
  if (dabs.length >= 16) {
    blocks = [];
    const step = 32 * 3;
    for (let start = 0; start < verts.length; start += step) {
      const block = { start, end: Math.min(start + step, verts.length) };
      refit(verts, block);
      blocks.push(block);
    }
  }
  for (const dab of dabs) deformBase(verts, frame, dab, blocks);
}
