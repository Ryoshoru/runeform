import { Reader, Sprites } from '@abextm/cache2';
import { deflateSync } from 'fflate';

// Recent caches store one sprite ID, packed average colour, opacity,
// scroll direction and speed. Older records put the sprite after a count.
export function textureSprite(record) {
  if (record.length === 7) return record.readUInt16BE(0);
  if (record.length === 12 && record[3] === 1 && record.readUInt32BE(6) === 0) return record.readUInt16BE(4);
  throw Error('Unsupported Old School texture definition.');
}
export function spriteMap(bytes, id) {
  const { width, height, palette, sprites } = Sprites.decode(new Reader(bytes), id);
  const s = sprites[0];
  if (
    !s ||
    !width ||
    !height ||
    width > 1024 ||
    height > 1024 ||
    s.offsetX + s.pixelsWidth > width ||
    s.offsetY + s.pixelsHeight > height
  )
    throw Error('Invalid Old School texture sprite.');
  const data = new Uint8Array(width * height * 4);
  let opaque = 0,
    r = 0,
    g = 0,
    b = 0;
  for (let i = 0; i < s.pixels.length; i++) {
    const rgb = palette[s.pixels[i]];
    if (!rgb) continue;
    const j = 4 * ((Math.floor(i / s.pixelsWidth) + s.offsetY) * width + (i % s.pixelsWidth) + s.offsetX);
    r += data[j] = rgb >>> 16;
    g += data[j + 1] = (rgb >> 8) & 255;
    b += data[j + 2] = rgb & 255;
    data[j + 3] = 255;
    opaque++;
  }
  if (!opaque) throw Error('Empty texture sprite.');
  return {
    width,
    height,
    data,
    average: [r, g, b].map((n) => n / opaque),
    alpha: opaque === width * height ? 'opaque' : 'cutoff',
    packed: { width, height, pixels: Buffer.from(deflateSync(data, { level: 1 })).toString('base64') },
  };
}

function sampled(image, uv) {
  // Sample four subtriangles. Transparent texels should not darken a
  // printed leaf to black when the export uses flat triangle colours.
  const { width, height, data } = image;
  const sum = [0, 0, 0],
    u = (uv[0] + uv[2] + uv[4]) / 3,
    v = (uv[1] + uv[3] + uv[5]) / 3;
  const texel = (n, w) => Math.floor((n - Math.floor(n)) * w);
  let count = 0;
  for (let i = 0; i <= 6; i += 2) {
    const x = texel(i === 6 ? u : (u + uv[i]) / 2, width),
      y = texel(i === 6 ? v : (v + uv[i + 1]) / 2, height);
    const at = 4 * (y * width + x);
    if (!data[at + 3]) continue;
    count++;
    for (let k = 0; k < 3; k++) sum[k] += data[at + k];
  }
  return sum.reduce((c, n, i) => 256 * c + Math.round(count ? n / count : image.average[i]), 0);
}
export async function texturePart(part, faces, load) {
  const images = new Map();
  await Promise.all(
    [...new Set(faces.map((f) => f.id))].map(async (id) => {
      try {
        images.set(id, await load(id));
      } catch {
        /* Keep the counted grey fallback for missing sprites. */
      }
    }),
  );
  let layer;
  for (const { face, id, uv, opacity } of faces) {
    const image = images.get(id);
    if (!image) continue;
    part.maps[id] = image.packed;
    if (!layer || layer.id !== id || layer.first + layer.corners.length / 18 !== face) {
      layer = { first: face, id, wrap: ['repeat', 'repeat'], alpha: image.alpha, cutoff: 0.5, corners: [] };
      part.layers.push(layer);
    }
    for (let i = 0; i < 6; i += 2) layer.corners.push(1, 1, 1, opacity, uv[i], uv[i + 1]);
    part.colors[face] = sampled(image, uv);
    part.fallback--;
  }
  return part;
}
