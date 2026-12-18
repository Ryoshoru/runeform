import { Color, SRGBColorSpace } from 'three';

// Static OSRS models store delta-coded positions and reuse edges between
// successive faces. The final two bytes identify the layout of the streams.
export function osrsMesh(data, id, def = {}, scale = [128, 128, 128], extra) {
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
  const hasWeights = weighted && byte();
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
  const faceGroups = take(groups * count);
  const flags = take(extended ? 0 : info * count);
  const vertexGroups = take(skinBytes);
  const alpha = take(hasAlpha * count);
  const next = deltas(indexBytes);
  const materials = take(hasTextures ? count * 2 : 0);
  const mapping = take(uvBytes);
  const shades = take(2 * count);
  let triangles = extended ? null : take(6 * textures);
  const dx = deltas(xBytes),
    dy = deltas(yBytes),
    dz = deltas(zBytes);
  if (extended) {
    // Type zero references a triangle in the vertex table. The other
    // projection types have separate streams outside this table.
    const simple = data.subarray(0, textures).filter((type) => type === 0).length;
    triangles = take(simple * 6);
  }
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
  if (extra) {
    extra.textures = [];
    if (extra.motion) {
      if (groups) {
        extra.faceGroups = Array.from(faceGroups);
        extra.alpha = Array.from(alpha);
      }
      extra.groups = skin ? Array.from(vertexGroups.subarray(0, points)) : [];
      if (hasWeights && extra.skeletal) {
        let k = skin * points;
        const weights = [];
        for (let i = 0; i < points; i++) {
          const n = vertexGroups[k++];
          if (k + n * 2 > vertexGroups.length) throw error();
          weights.push(n || -1);
          let total = 0;
          for (let j = 0; j < n; j++) {
            const joint = vertexGroups[k++],
              w = vertexGroups[k++];
            weights.push(joint, w / 255);
            total += w;
          }
          if (n && total !== 255) throw error();
        }
        if (k !== vertexGroups.length) throw error();
        extra.weights = weights;
      }
      extra.indices = [];
      extra.vertices = vertices.flat();
    }
  }
  let textureIndex = 0;
  const swaps = new Map(def.retextureFrom?.map((t, i) => [t, def.retextureTo[i]]));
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
    extra?.indices?.push(a, b, c);
    xyz.push(...vertices[a], ...vertices[b], ...vertices[c]);
    if (alpha[i] === 255) markers.push(i);
    const packed = shades.readUInt16BE(i * 2);
    const hsl = replacements.get(packed) ?? packed;
    if (flags[i] & 2 || (hasTextures && materials.readUInt16BE(i * 2))) {
      // Texture indices are not packed colours. Never present them as such.
      if (extra && !extra.motion) {
        const tex = extended ? materials.readUInt16BE(i * 2) - 1 : packed;
        const ref = extended ? (mapping[textureIndex++] ?? 0) - 1 : flags[i] >> 2;
        const uv = projection(
          vertices,
          [a, b, c],
          triangles,
          ref,
          extended ? data.subarray(0, textures) : null,
        );
        extra.textures.push({ face: i, id: swaps.get(tex) ?? tex, uv, opacity: 1 - (alpha[i] ?? 0) / 255 });
      }
      colors.push(0x92979c);
      fallback++;
    } else {
      if (extra?.used && replacements.has(packed)) extra.used.add(packed);
      colors.push(
        extra?.dyes?.get(hsl) ??
          color
            .setHSL(((hsl >> 10) + 0.5) / 64, (((hsl >> 7) & 7) + 0.5) / 8, (hsl & 127) / 128, SRGBColorSpace)
            .getHex(),
      );
    }
  }
  return { id, xyz, colors, markers, fallback, layers: [], maps: {} };
}

// Project a face onto the two axes of its texture triangle. The reference
// can be shared by arbitrarily many faces, including mirrored UVs outside 0..1.
function projection(vertices, face, triangles, ref, types) {
  if (types && ref >= types.length) return null;
  // The Old School software renderer retains only type-zero references.
  // Non-triangle mappings use the face's own three corners, just like
  // an absent reference. Keep the sprite, including its transparency.
  if (ref < 0 || types?.[ref]) return [0, 0, 1, 0, 0, 1];
  let offset = ref * 6;
  if (types) for (let k = 0; k < ref; k++) if (types[k]) offset -= 6;
  if (offset + 6 > triangles.length) return null;
  const [a, b, c] = [0, 2, 4].map((k) => vertices[triangles.readUInt16BE(offset + k)]);
  if (!a || !b || !c) return null;
  const delta = (p) => p.map((x, i) => x - a[i]);
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const u = delta(b),
    v = delta(c),
    uu = dot(u, u),
    uv = dot(u, v),
    vv = dot(v, v),
    det = uu * vv - uv * uv;
  if (det <= 0) return null;
  return face.flatMap((i) => {
    const d = delta(vertices[i]),
      x = dot(d, u),
      y = dot(d, v);
    return [(x * vv - y * uv) / det, (y * uu - x * uv) / det];
  });
}
