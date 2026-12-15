import { strToU8, zlibSync } from 'fflate';

// RGBA8 rows with PNG filter 0. Keep encoding off the interactive thread
// and preserve RGB underneath transparent texels (canvas premultiplies).
const crc = Uint32Array.from({ length: 256 }, (_, v) => {
  for (let i = 0; i < 8; i++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0);
  return v;
});
function png({ width, height, data }) {
  if (!width || !height || data.length !== width * height * 4) throw Error('Incomplete 3MF texture.');
  const stride = width * 4,
    rows = new Uint8Array((stride + 1) * height);
  for (let i = 0; i < height; i++)
    rows.set(data.subarray(i * stride, (i + 1) * stride), i * (stride + 1) + 1);
  const packed = zlibSync(rows, { level: 4 });
  const result = new Uint8Array(packed.length + 57),
    view = new DataView(result.buffer);
  result.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let offset = 8;
  function chunk(name, bytes) {
    view.setUint32(offset, bytes.length);
    result.set(strToU8(name), offset + 4);
    result.set(bytes, offset + 8);
    let sum = -1;
    for (let i = offset + 4; i < offset + 8 + bytes.length; i++)
      sum = crc[(sum ^ result[i]) & 255] ^ (sum >>> 8);
    offset += 8 + bytes.length;
    view.setUint32(offset, ~sum);
    offset += 4;
  }
  const header = new Uint8Array(13),
    size = new DataView(header.buffer);
  size.setUint32(0, width);
  size.setUint32(4, height);
  header.set([8, 6], 8);
  chunk('IHDR', header);
  chunk('IDAT', packed);
  chunk('IEND', new Uint8Array());
  return result;
}
const hex = (v) =>
  Math.max(0, Math.min(255, Math.round(v * 255)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
const srgb = (v) => hex(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
function lookup(map, key) {
  if (!map.has(key)) map.set(key, map.size);
  return map.get(key);
}
// 3MF Materials and Properties, sections 3–6. Properties are indexed
// by corner, independently of position. This keeps UV seams welded.
export function textureResources({ uv, tint, images, groups }, count) {
  if (count !== uv.length / 2 || count !== tint.length / 4) throw Error('Texture and mesh lengths differ.');
  const files = {},
    resources = [],
    rels = [],
    colors = new Map();
  const maps = images.map(() => ({ coords: new Map(), pairs: new Map() }));
  const indices = new Uint32Array(count),
    properties = new Uint32Array(count / 3);
  let cursor = 0;
  for (const { start, count: n, image } of groups) {
    if (cursor !== start || n % 3 || n < 0 || start + n > count)
      throw Error('Texture groups are out of order.');
    const map = maps[image];
    properties.fill(map ? 5 + 3 * image : 2, start / 3, (start + n) / 3);
    for (; cursor < start + n; cursor++) {
      const i = cursor * 4;
      const color = lookup(colors, srgb(tint[i]) + srgb(tint[i + 1]) + srgb(tint[i + 2]) + hex(tint[i + 3]));
      if (!map) {
        indices[cursor] = color;
        continue;
      }
      const u = uv[2 * cursor],
        v = 1 - uv[2 * cursor + 1];
      if (!Number.isFinite(u + v)) throw Error('Invalid texture coordinates.');
      const coord = lookup(map.coords, `u="${u}" v="${v}"`);
      indices[cursor] = lookup(map.pairs, color + ' ' + coord);
    }
  }
  if (cursor !== count) throw Error('Some triangles are missing texture properties.');
  resources.push('<m:colorgroup id="2">');
  for (const color of colors.keys()) resources.push(`<m:color color="#${color}"/>`);
  resources.push('</m:colorgroup>');
  images.forEach((image, i) => {
    const id = 3 + 3 * i,
      path = '3D/Textures/texture-' + (i + 1) + '.png';
    files[path] = [png(image), { level: 0 }];
    rels.push(
      `<Relationship Target="/${path}" Id="tex${id}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dtexture"/>`,
    );
    resources.push(
      `<m:texture2d id="${id}" path="/${path}" contenttype="image/png" tilestyleu="${image.u}" tilestylev="${image.v}" filter="linear"/><m:texture2dgroup id="${id + 1}" texid="${id}">`,
    );
    for (const coord of maps[i].coords.keys()) resources.push(`<m:tex2coord ${coord}/>`);
    resources.push(
      `</m:texture2dgroup><m:multiproperties id="${id + 2}" pids="2 ${id + 1}" blendmethods="multiply">`,
    );
    for (const pair of maps[i].pairs.keys()) resources.push(`<m:multi pindices="${pair}"/>`);
    resources.push('</m:multiproperties>');
  });
  if (rels.length)
    files['3D/_rels/3dmodel.model.rels'] = strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        rels.join('') +
        '</Relationships>',
    );
  return {
    files,
    xml: resources.join(''),
    face: (i) =>
      ` pid="${properties[i / 3]}" p1="${indices[i]}" p2="${indices[i + 1]}" p3="${indices[i + 2]}"`,
  };
}
