import * as T from 'three';
import { inflateSync } from 'fflate';

const wrap = { clamp: T.ClampToEdgeWrapping, mirror: T.MirroredRepeatWrapping, repeat: T.RepeatWrapping };

function diffuse(image, layer) {
  const packed = Uint8Array.from(atob(image.pixels), (c) => c.charCodeAt(0));
  const pixels = inflateSync(packed);
  if (layer.alpha === 'opaque') for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  const map = new T.DataTexture(pixels, image.width, image.height);
  map.wrapS = wrap[layer.wrap[0]];
  map.wrapT = wrap[layer.wrap[1]];
  map.colorSpace = T.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Each subdivision emits four children in this order. Interpolate within
// the parent triangle so UV seams never leak across material boundaries.
const mid = (a, b) => a.map((x, i) => (x + b[i]) / 2);
function emitTriangle(a, b, c, depth, visit) {
  if (!depth) return visit(a, b, c);
  const ab = mid(a, b),
    bc = mid(b, c),
    ca = mid(c, a);
  emitTriangle(a, ab, ca, depth - 1, visit);
  emitTriangle(ab, b, bc, depth - 1, visit);
  emitTriangle(ca, bc, c, depth - 1, visit);
  emitTriangle(ab, bc, ca, depth - 1, visit);
}
export function textureTriangles(data, j, levels, visit) {
  const view = (i) => (data.subarray ? data.subarray(i, i + 6) : data.slice(i, i + 6));
  emitTriangle(view(j), view(j + 6), view(j + 12), levels, visit);
}

export function textureGeometry(original, parts, hideMarkers, levels, sourceFaces, textureParents) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', original.attributes.position);
  if (original.attributes.normal) geometry.setAttribute('normal', original.attributes.normal);
  const count = original.attributes.position.count;
  const uv = new Float32Array(count * 2),
    tint = new Float32Array(count * 4);
  const materials = [],
    maps = new Map();
  let cursor = 0,
    parent = 0;
  // All four children touch, so a connected piece always contains
  // either the entire original triangle or none of its subdivisions.
  let flipped;
  function included() {
    const index = parent++;
    const child = sourceFaces ? sourceFaces[cursor / 3] : cursor / 3;
    const kept = child / 4 ** levels;
    const mapped = textureParents ? textureParents[kept] : kept;
    flipped = mapped < 0;
    return index === (flipped ? ~mapped : mapped);
  }
  function corner(v) {
    tint.set(v.subarray(0, 4), cursor * 4);
    uv.set(v.subarray(4, 6), cursor * 2);
    cursor++;
  }
  function emit(a, b, c) {
    corner(a);
    corner(b);
    corner(c);
  }
  function group(start, layer, image, translucent) {
    if (start === cursor) return;
    let map = null;
    if (layer) {
      if (!maps.has(image)) maps.set(image, new Map());
      const key = [...layer.wrap, layer.alpha].join('/');
      const cache = maps.get(image);
      if (!cache.has(key)) cache.set(key, diffuse(image, layer));
      map = cache.get(key);
    }
    const blend = layer?.alpha === 'blend' || !!translucent;
    geometry.addGroup(start, cursor - start, materials.length);
    materials.push(
      new T.MeshStandardMaterial({
        map,
        vertexColors: true,
        roughness: 0.72,
        flatShading: true,
        side: T.DoubleSide,
        transparent: blend,
        alphaTest: layer?.alpha === 'cutoff' ? layer.cutoff || 0.5 : blend ? 0.1 : 0,
      }),
    );
  }
  for (const part of parts) {
    if (!part.visible) continue;
    const skip = new Set(hideMarkers ? part.markers : []);
    const layers = part.override == null ? (part.layers ?? []) : [];
    let index = 0;
    function plain(end) {
      const start = cursor;
      for (; index < end; index++)
        if (!skip.has(index) && included()) {
          for (let j = 0; j < 3 * 4 ** levels; j++) {
            const k = 3 * cursor;
            tint.set(original.attributes.color.array.subarray(k, k + 3), 4 * cursor);
            tint[4 * cursor + 3] = 1;
            cursor++;
          }
        }
      group(start);
    }
    for (const layer of layers) {
      plain(layer.first);
      const start = cursor,
        data = layer.corners;
      let translucent = false;
      for (let j = 0; j < data.length; j += 18, index++)
        if (!skip.has(index) && included()) {
          translucent ||= Math.min(data[j + 3], data[j + 9], data[j + 15]) < 1;
          if (flipped)
            emitTriangle(
              data.subarray(j + 6, j + 12),
              data.subarray(j, j + 6),
              data.subarray(j + 12, j + 18),
              levels,
              emit,
            );
          else textureTriangles(data, j, levels, emit);
        }
      group(start, layer, part.maps[layer.id], translucent);
    }
    plain(part.colors.length);
  }
  const patchStart = cursor;
  while (
    cursor < count &&
    textureParents?.[(sourceFaces?.[cursor / 3] ?? cursor / 3) / 4 ** levels] === -2147483648
  ) {
    for (let j = 0; j < 3 * 4 ** levels; j++, cursor++) {
      tint.set(original.attributes.color.array.subarray(3 * cursor, 3 * cursor + 3), 4 * cursor);
      tint[4 * cursor + 3] = 1;
    }
  }
  group(patchStart);
  if (cursor !== count) throw Error('Texture coordinates do not match this surface.');
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
  geometry.setAttribute('color', new T.BufferAttribute(tint, 4));
  return {
    geometry,
    materials,
    dispose() {
      for (const m of materials) m.dispose();
      for (const cache of maps.values()) for (const map of cache.values()) map.dispose();
      geometry.dispose();
    },
  };
}
