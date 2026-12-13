// Raised relief is part of the printable mesh. Limit the grid for large bases
// and use deterministic samples so repeated exports retain the same face IDs.
export function terrain(kernel, keep, { shape, x, y, a, b, height, surface, border }) {
  const pitch = surface === 'grass' || surface === 'cobbles' ? 0.55 : 0.9;
  const nx = Math.min(128, Math.max(14, Math.ceil((2 * a) / pitch)));
  const ny = Math.min(128, Math.max(14, Math.ceil((2 * b) / pitch)));
  const v = [],
    f = [];
  const fract = (n) => n - Math.floor(n);
  const noise = (p, q) => fract(Math.sin(p * 43.21 + q * 7.183) * 48941);
  function relief(p, q) {
    if (surface === 'sand') return 0.19 * (1 + Math.sin(2 * q + Math.sin(p * 0.8))) + noise(p, q) * 0.12;
    if (surface === 'grass') return noise(p, q) ** 3 * 1.1;
    if (surface === 'rock')
      return 0.4 + 0.25 * Math.cos(p * 1.3 + q) + 0.15 * Math.sin(2 * q - p) + noise(p, q) * 0.55;
    if (surface === 'cobbles' || surface === 'dungeon') {
      const d = surface === 'dungeon' ? 7 : 4;
      const row = Math.floor(q / d),
        col = Math.floor(p / d + 0.5 * (row % 2));
      const u = (fract(p / d + 0.5 * (row % 2)) - 0.5) * 2,
        w = (fract(q / d) - 0.5) * 2;
      const edge = surface === 'dungeon' ? Math.max(Math.abs(u), Math.abs(w)) : Math.hypot(u, w);
      return Math.max(0, Math.min(1, (1 - edge) * 4)) * (0.55 + 0.25 * noise(row, col));
    }
    return 0;
  }
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const u = (i * 2) / nx - 1,
        w = (j * 2) / ny - 1;
      const px = a * u * (shape === 'rectangle' ? 1 : Math.sqrt(1 - (w * w) / 2));
      const py = b * w * (shape === 'rectangle' ? 1 : Math.sqrt(1 - (u * u) / 2));
      const edge = Math.min(a * (1 - Math.abs(u)), b * (1 - Math.abs(w)));
      const rise = border && edge < 1.6 ? 1 : relief(px, py);
      const k = v.length / 3;
      v.push(x + px, y + py, height + rise);
      if (i && j) f.push(k - nx - 2, k - nx - 1, k, k - nx - 2, k, k - 1);
    }
  const rim = [];
  for (let i = 0; i < nx; i++) rim.push(i);
  for (let j = 0; j < ny; j++) rim.push(j * (nx + 1) + nx);
  for (let i = nx; i > 0; i--) rim.push(ny * (nx + 1) + i);
  for (let j = ny; j > 0; j--) rim.push(j * (nx + 1));
  const mid = v.length / 3;
  v.push(x, y, 0);
  rim.forEach((p, i) => {
    const j = (i + 1) % rim.length,
      q = rim[j],
      a = mid + 1 + i,
      b = mid + 1 + j;
    v.push(v[3 * p], v[3 * p + 1], 0);
    f.push(a, b, q, a, q, p, mid, b, a);
  });
  const { Mesh, Manifold } = kernel;
  return keep(
    new Manifold(
      new Mesh({ numProp: 3, triVerts: new Uint32Array(f), vertProperties: new Float32Array(v) }),
    ),
  );
}

// Sample the bundled typeface at high resolution, then merge row spans
// into polygon contours. No external font or lettering service is needed.
export function lettering(text) {
  if (!text.trim()) return null;
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d');
  const font = '700 54px Inter, sans-serif';
  ctx.font = font;
  const width = (canvas.width = Math.ceil(ctx.measureText(text.trim()).width) + 12);
  const height = (canvas.height = 78);
  ctx.font = font;
  ctx.fillText(text.trim(), 6, 57);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const spans = [];
  for (let y = 0; y < height; y++) {
    let left = -1;
    for (let i = 0; i <= width; i++) {
      const ink = i < width && rgba[4 * (y * width + i) + 3] >= 128;
      if (ink && left < 0) left = i;
      if (!ink && left >= 0) {
        spans.push([
          [left, -y - 1],
          [i, -y - 1],
          [i, -y],
          [left, -y],
        ]);
        left = -1;
      }
    }
  }
  if (!spans.length) return null;
  return { spans, width };
}
export function plaque(kernel, keep, label, { x, y, a, b, height }) {
  const w = Math.min(Math.max(2 * a, 32), Math.max(20, label.width * 0.12));
  const scale = (w - 2) / label.width;
  const h = 78 * scale + 1;
  const ledge = keep(
    keep(kernel.Manifold.cube([w, h + 1.25, height])).translate([x - w / 2, y - b - h, 0]),
  );
  const letters = keep(keep(keep(new kernel.CrossSection(label.spans)).simplify(0.8)).extrude(0.8));
  const raised = keep(
    keep(letters.scale([scale, scale, 1])).translate([x - w / 2 + 1, y - b - 0.5, height - 0.2]),
  );
  if (raised.isEmpty()) throw Error('Use a shorter name for this base.');
  return { ledge, raised, w, h };
}
