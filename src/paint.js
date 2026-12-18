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

// Average the centres of four equal subtriangles in linear light.
export function paintMesh(mesh, material, image, replacements, colors, markers = [], corners, used) {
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
    const key = pack(...rgb);
    const value = replacements.get(key) ?? rgb;
    if (used && value !== rgb && fraction < 1 && (color?.itemSize !== 4 || color.getW(v) > 0)) used.add(key);
    const tint = value.map((x, j) => (x / 255) * (1 - fraction) + fraction * (material?.baseColor[j] ?? 1));
    const u = uv?.getX(v) ?? 0,
      t = uv?.getY(v) ?? 0;
    // Keep source corner order after the Z-up conversion, including UV seams.
    if (corners)
      corners.push(
        ...tint,
        color?.itemSize === 4 ? color.getW(v) : 1,
        Number.isFinite(u) ? u : 0,
        Number.isFinite(t) ? t : 0,
      );
    return [...tint, u, t];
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
      for (let j = 0; j < 3; j++) {
        const x = ((mid[j] + corner[j]) / 2) * (pixel === null ? 1 : linear[image.data[pixel + j]]);
        sum[j] += x;
      }
    }
    colors.push(pack(...sum.map((x) => srgb(x / 4))));
  }
}
