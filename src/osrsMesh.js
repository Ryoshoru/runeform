import { Color, SRGBColorSpace } from 'three';

// Static OSRS models store delta-coded positions and reuse edges between
// successive faces. The final two bytes identify the layout of the streams.
export function osrsMesh(data, id, def = {}, scale = [128, 128, 128]) {
  const error = () => Error('Unsupported or incomplete OSRS model #' + id + '.');
  if (data.length < 18) throw error();
  const tag = data.readUInt16BE(data.length - 2);
  const extended = tag === 0xfffd || tag === 0xffff;
  const weighted = tag === 0xfffd || tag === 0xfffe;
  const end = data.length - (extended ? (weighted ? 26 : 23) : weighted ? 23 : 18);
  if (end < 0) throw error();
  let cursor = end;
  const byte = () => data[cursor++];
  function short() {
    const v = data.readUInt16BE(cursor);
    cursor += 2;
    return v;
  }
  const points = short(),
    count = short(),
    textures = byte();
  const info = byte(),
    priority = byte(),
    hasAlpha = byte(),
    groups = byte();
  const hasTextures = extended && byte(),
    skin = byte();
  if (weighted) byte(); // Extra weights share a block with the vertex groups.
  const xBytes = short(),
    yBytes = short(),
    zBytes = short(),
    indexBytes = short();
  const uvBytes = extended ? short() : 0,
    skinBytes = weighted ? short() : skin * points;
  if (!points || !count || info > 1 || hasAlpha > 1 || groups > 1 || hasTextures > 1 || skin > 1)
    throw error();
  cursor = extended ? textures : 0;
  function take(length) {
    const from = cursor;
    cursor += length;
    if (cursor > end) throw error();
    return data.subarray(from, cursor);
  }
  function deltas(length) {
    const bytes = take(length);
    let pos = 0;
    return () => {
      if (pos >= length) throw error();
      if (bytes[pos] < 128) return bytes[pos++] - 64;
      if (pos + 2 > length) throw error();
      pos += 2;
      return bytes.readUInt16BE(pos - 2) - 49152;
    };
  }
  const axes = take(points);
  if (extended) take(info * count);
  const mode = take(count);
  if (priority === 255) take(count);
  take(groups * count);
  const flags = take(extended ? 0 : info * count);
  take(skinBytes);
  const alpha = take(hasAlpha * count);
  const next = deltas(indexBytes);
  const materials = take(hasTextures ? count * 2 : 0);
  take(uvBytes);
  const shades = take(2 * count);
  if (!extended) take(6 * textures);
  const dx = deltas(xBytes),
    dy = deltas(yBytes),
    dz = deltas(zBytes);
  const vertices = [];
  let x = 0,
    y = 0,
    z = 0;
  for (const mask of axes) {
    if (mask > 7) throw error();
    if (mask & 1) x += dx();
    if (mask & 2) y += dy();
    if (mask & 4) z += dz();
    vertices.push([(x * scale[0]) / 128, (z * scale[2]) / 128, (-y * scale[1]) / 128]);
  }
  const replacements = new Map(def.recolorFrom?.map((from, i) => [from, def.recolorTo[i]]));
  const color = new Color(),
    xyz = [],
    colors = [],
    markers = [];
  let a,
    b,
    c,
    last = 0,
    fallback = 0;
  const index = () => (last += next());
  for (let i = 0; i < count; i++) {
    // Start a new triangle or carry one of the three oriented edges forward.
    switch (mode[i]) {
      case 1:
        a = index();
        b = index();
        break;
      case 2:
        b = c;
        break;
      case 3:
        a = c;
        break;
      case 4:
        [a, b] = [b, a];
        break;
      default:
        throw error();
    }
    c = index();
    if (!vertices[a] || !vertices[b] || !vertices[c]) throw error();
    xyz.push(...vertices[a], ...vertices[b], ...vertices[c]);
    if (alpha[i] === 255) markers.push(i);
    const packed = shades.readUInt16BE(i * 2);
    const hsl = replacements.get(packed) ?? packed;
    if (flags[i] & 2 || (hasTextures && materials.readUInt16BE(i * 2))) {
      // Texture indices are not packed colours. Never present them as such.
      colors.push(0x92979c);
      fallback++;
    } else {
      colors.push(
        color
          .setHSL(((hsl >> 10) + 0.5) / 64, (((hsl >> 7) & 7) + 0.5) / 8, (hsl & 127) / 128, SRGBColorSpace)
          .getHex(),
      );
    }
  }
  return { id, xyz, colors, markers, fallback, layers: [], maps: {} };
}
