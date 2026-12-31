// Per layer. Keep project replay bounded, including for untrusted files.
export const maxDabs = 32768;

// Store centres relative to the footprint. Heights and radii are mm.
export function validHills(hills) {
  return (
    Array.isArray(hills) &&
    hills.length <= maxDabs &&
    hills.every(
      (h) =>
        Array.isArray(h) &&
        h.length === 4 &&
        h.every(Number.isFinite) &&
        Math.abs(h[0]) <= 1 &&
        Math.abs(h[1]) <= 1 &&
        h[2] >= 2 &&
        h[2] <= 20 &&
        Math.abs(h[3]) >= 0.25 &&
        Math.abs(h[3]) <= 5,
    )
  );
}

// Shared by preview (query vertices per dab) and export (query dabs
// per vertex). Coordinates are in mm within the print-size bounds.
export const cell = (x) => Math.floor(x / 8);
export const keyXY = (i, j) => i * 65536 + j;

export function sculptField(hills, a, b) {
  if (!validHills(hills)) throw Error('Invalid terrain brush settings.');
  // Bucket the footprints in insertion order. Clamping after each dab means
  // a lower followed by a raise cannot be replaced by the sum of the two.
  const bins = new Map();
  for (const [u, v, r, h] of hills) {
    const x = a * u,
      y = b * v;
    const stamp = [x, y, r * r, h];
    for (let i = cell(x - r); i <= cell(x + r); i++) {
      for (let j = cell(y - r); j <= cell(y + r); j++) {
        const id = keyXY(i, j);
        if (!bins.has(id)) bins.set(id, []);
        bins.get(id).push(stamp);
      }
    }
  }
  return (x, y, edge) => {
    const stamps = bins.get(keyXY(cell(x), cell(y)));
    if (!stamps) return 0;
    let rise = 0;
    for (const [cx, cy, r2, h] of stamps) {
      const t = 1 - ((x - cx) ** 2 + (y - cy) ** 2) / r2;
      if (t > 0) rise = Math.max(0, Math.min(6, rise + h * t * t));
    }
    const f = Math.min(1, Math.max(0, edge / 1.5));
    return rise * f * f * (3 - 2 * f);
  };
}
