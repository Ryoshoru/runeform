import { inflateSync, deflateSync } from 'fflate';

// Inventory angles are rotations about the game's axes, in 2048ths of a
// turn. Undo the viewer's Z-up mapping, then apply roll, yaw and pitch.
export function inventoryIcon(parts, angles, size = 80) {
  const [pitch, yaw, roll] = angles.map((a) => ((a || 0) * Math.PI) / 1024);
  const c = Math.cos(pitch),
    s = Math.sin(pitch),
    u = Math.cos(yaw),
    v = Math.sin(yaw),
    r = Math.cos(roll),
    t = Math.sin(roll);
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const faces = [];
  for (const part of parts) {
    const layers = new Map(),
      decoded = new Map();
    for (const layer of part.layers ?? []) {
      const map = part.maps[layer.id];
      if (!decoded.has(map)) decoded.set(map, inflateSync(Buffer.from(map.pixels, 'base64')));
      const pixels = decoded.get(map);
      const texture = { ...layer, ...map, pixels };
      for (let j = 0; j < layer.corners.length; j += 18) layers.set(layer.first + j / 18, texture);
    }
    const hidden = new Set(part.markers);
    for (let i = 0; i < part.colors.length; i++) {
      if (hidden.has(i)) continue;
      const points = [];
      for (let j = i * 9; j < i * 9 + 9; j += 3) {
        const x = part.xyz[j],
          y = -part.xyz[j + 2],
          z = part.xyz[j + 1];
        const a = x * r + y * t,
          b = y * r - x * t,
          d = z * u - a * v;
        const X = a * u + z * v,
          Y = b * c - d * s;
        minX = Math.min(minX, X);
        maxX = Math.max(maxX, X);
        minY = Math.min(minY, Y);
        maxY = Math.max(maxY, Y);
        points.push([X, Y, b * s + d * c]);
      }
      faces.push({ points, rgb: part.colors[i], layer: layers.get(i), i });
    }
  }
  const scale = (size - 6) / Math.max(1, maxX - minX, maxY - minY);
  const depth = new Float32Array(size * size).fill(Infinity),
    pixels = new Uint8Array(size * size * 4);
  for (const { points, rgb, layer, i } of faces) {
    const [[x, y, z], [x1, y1, z1], [x2, y2, z2]] = points.map(([a, b, d]) => [
      (a - (minX + maxX) / 2) * scale + size / 2,
      (b - (minY + maxY) / 2) * scale + size / 2,
      d * scale,
    ]);
    const dx = x1 - x,
      dy = y1 - y,
      dz = z1 - z,
      ex = x2 - x,
      ey = y2 - y,
      ez = z2 - z,
      area = dx * ey - ex * dy;
    if (Math.abs(area) < 1e-6) continue;
    const nx = dy * ez - dz * ey,
      ny = dz * ex - dx * ez;
    const light =
      0.76 +
      0.4 * Math.max(0, (Math.sign(area) * (0.32 * nx + 0.6 * ny + 0.72 * area)) / Math.hypot(nx, ny, area));
    const j0 = (i - (layer?.first ?? 0)) * 18;
    const right = Math.min(size, Math.ceil(Math.max(x, x1, x2))),
      bottom = Math.min(size, Math.ceil(Math.max(y, y1, y2)));
    for (let row = Math.max(0, Math.floor(Math.min(y, y1, y2))); row < bottom; row++)
      for (let col = Math.max(0, Math.floor(Math.min(x, x1, x2))); col < right; col++) {
        const a = ((col + 0.5 - x) * ey - (row + 0.5 - y) * ex) / area,
          b = ((row + 0.5 - y) * dx - (col + 0.5 - x) * dy) / area;
        if (a < 0 || b < 0 || a + b > 1) continue;
        const k = row * size + col,
          d = z + a * dz + b * ez;
        if (depth[k] <= d) continue;
        let color = [rgb >> 16, (rgb >> 8) & 255, rgb & 255],
          alpha = 255;
        if (layer) {
          const q = layer.corners;
          const val = (j) => q[j0 + j] * (1 - a - b) + q[j0 + j + 6] * a + q[j0 + j + 12] * b;
          const coord = (f, n, mode) => {
            if (mode === 'clamp') return Math.max(0, Math.min(n - 1, Math.floor(f * n)));
            const whole = Math.floor(f),
              p = Math.floor((f - whole) * n);
            return mode === 'mirror' && whole & 1 ? n - 1 - p : p;
          };
          const at =
            4 *
            (coord(val(4), layer.width, layer.wrap[0]) +
              layer.width * coord(val(5), layer.height, layer.wrap[1]));
          alpha = (layer.alpha === 'opaque' ? 255 : layer.pixels[at + 3]) * val(3);
          if (alpha < Math.max(1, (layer.cutoff ?? 0) * 255)) continue;
          for (let j = 0; j < 3; j++)
            color[j] = layer.pixels[at + j] * Math.pow(Math.max(0, val(j)), 1 / 2.2);
        }
        depth[k] = d;
        for (let j = 0; j < 3; j++) pixels[k * 4 + j] = Math.min(255, Math.round(light * color[j]));
        pixels[k * 4 + 3] = Math.min(255, alpha);
      }
  }
  return { size, rgba: Buffer.from(deflateSync(pixels, { level: 1 })).toString('base64') };
}
