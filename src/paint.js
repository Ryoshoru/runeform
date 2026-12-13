// Vertex tints are linear in RSMV's shader. Diffuse maps and file colours are sRGB.
const linear = Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
});
const srgb = (x) =>
  Math.round(255 * Math.min(1, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
export const pack = (r, g, b) => r * 65536 + g * 256 + b;

function texel(x, n, mode) {
  if (mode === 'clamp') return Math.min(n - 1, Math.max(0, Math.floor(x * n)));
  const whole = Math.floor(x);
  const i = Math.floor((x - whole) * n);
  return mode === 'mirror' && whole & 1 ? n - 1 - i : i;
}

// Sample the centres of four equal subtriangles. Keep the four samples for
// voxel painting, and average in linear light for the unsplit source triangle.
export function paintMesh(mesh, material, image, replacements, colors, samples, markers = []) {
  const {
    attributes: { color, texuvs: uv },
    indices,
  } = mesh;
  const fraction = material?.baseColorFraction ?? 0;
  function vertex(i) {
    const v = indices.getX(i);
    const rgb = color
      ? [color.getX(v), color.getY(v), color.getZ(v)].map((x) => Math.round(x * 255))
      : [255, 255, 255];
    const value = replacements.get(pack(...rgb)) ?? rgb;
    const tint = value.map((x, j) => (x / 255) * (1 - fraction) + fraction * (material?.baseColor[j] ?? 1));
    return [...tint, uv?.getX(v) ?? 0, uv?.getY(v) ?? 0];
  }
  for (let i = 0; i < indices.count; i += 3) {
    if (color?.itemSize === 4 && [0, 1, 2].every((j) => color.getW(indices.getX(i + j)) === 0))
      markers.push(colors.length);
    const a = vertex(i),
      b = vertex(i + 2),
      c = vertex(i + 1);
    const mid = a.map((x, k) => (x + b[k] + c[k]) / 3);
    const sum = [0, 0, 0];
    for (const corner of [a, b, c, mid]) {
      const u = (mid[3] + corner[3]) / 2,
        v = (mid[4] + corner[4]) / 2;
      const pixel =
        image && Number.isFinite(u + v)
          ? 4 *
            (texel(u, image.width, material.texmodes) +
              image.width * texel(v, image.height, material.texmodet))
          : null;
      const rgb = [];
      for (let j = 0; j < 3; j++) {
        const x = ((mid[j] + corner[j]) / 2) * (pixel === null ? 1 : linear[image.data[pixel + j]]);
        sum[j] += x;
        rgb.push(srgb(x));
      }
      samples.push(pack(...rgb));
    }
    colors.push(pack(...sum.map((x) => srgb(x / 4))));
  }
}
