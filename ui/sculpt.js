// Store centres relative to the footprint. Heights and radii are mm.
export function validHills(hills) {
  return (
    Array.isArray(hills) &&
    hills.length <= 256 &&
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

export function sculptField(hills, a, b) {
  if (!validHills(hills)) throw Error('Invalid terrain brush settings.');
  const stamps = hills.map(([u, v, r, h]) => [a * u, b * v, r * r, h]);
  return (x, y, edge) => {
    let rise = 0;
    for (const [cx, cy, r2, h] of stamps) {
      const t = 1 - ((x - cx) ** 2 + (y - cy) ** 2) / r2;
      if (t > 0) rise = Math.max(0, Math.min(6, rise + h * t * t));
    }
    const f = Math.min(1, Math.max(0, edge / 1.5));
    return rise * f * f * (3 - 2 * f);
  };
}
