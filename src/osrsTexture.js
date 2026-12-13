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

function averageColour(image) {
  return image.average.reduce((c, n) => 256 * c + Math.round(n), 0);
}

// A regular grid of four samples can land on the same texel four times
// across repeated UVs. Stratify over the triangle with an irrational stride.
const samples = Array.from({ length: 24 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 24),
    t = (0.5 + i * 0.6180339887498949) % 1;
  return [1 - r, r * (1 - t), r * t];
});
const texel = (n, w) => Math.floor((n - Math.floor(n)) * w);
function sampled(image, uv) {
  const { width, height, data } = image;
  const sum = [0, 0, 0];
  let count = 0;
  for (const [a, b, c] of samples) {
    const x = texel(a * uv[0] + b * uv[2] + c * uv[4], width);
    const y = texel(a * uv[1] + b * uv[3] + c * uv[5], height);
    const at = 4 * (y * width + x);
    // Ignore transparent texels when choosing printable face colours.
    if (!data[at + 3]) continue;
    count++;
    for (let k = 0; k < 3; k++) sum[k] += data[at + k];
  }
  return count ? sum.reduce((c, n) => 256 * c + Math.round(n / count), 0) : averageColour(image);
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
    if (!uv) {
      // Preserve the material's colour without inventing UVs or holes.
      part.colors[face] = averageColour(image);
      part.averaged = (part.averaged ?? 0) + 1;
      continue;
    }
    part.maps[id] = image.packed;
    if (!layer || layer.id !== id || layer.first + layer.corners.length / 18 !== face) {
      layer = { first: face, id, wrap: ['repeat', 'repeat'], alpha: image.alpha, cutoff: 0.5, corners: [] };
      if (image.scrolling) layer.scrolling = true;
      part.layers.push(layer);
    }
    for (let i = 0; i < 6; i += 2) layer.corners.push(1, 1, 1, opacity, uv[i], uv[i + 1]);
    part.colors[face] = sampled(image, uv);
    part.fallback--;
  }
  return part;
}
