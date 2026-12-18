// The offset is measured in print mm from the automatic stance centre.
// Keep the original sole and connection samples inside the usable top,
// even after a project changes shape, pose, scale or rim allowance.
export function constrainOffset([dx, dy], { points, a, b, rectangle }) {
  if (!dx && !dy) return [0, 0];
  let scale = 1;
  const u = dx / a,
    v = dy / b,
    length2 = u * u + v * v;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i] / a,
      y = points[i + 1] / b;
    if (rectangle) {
      if (Math.abs(x + u * scale) > 1) scale = (Math.sign(u) - x) / u;
      if (Math.abs(y + v * scale) > 1) scale = (Math.sign(v) - y) / v;
    } else if ((x + u * scale) ** 2 + (y + v * scale) ** 2 > 1) {
      // Intersect this sample's travel ray with the unit circle.
      const dot = x * u + y * v;
      scale = (Math.sqrt(dot * dot + length2 * Math.max(0, 1 - x * x - y * y)) - dot) / length2;
    }
  }
  return [dx * scale, dy * scale];
}
