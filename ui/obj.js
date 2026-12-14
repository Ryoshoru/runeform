import { MirroredRepeatWrapping, ClampToEdgeWrapping } from 'three';
import { strToU8, zipSync } from 'fflate';

// DataTexture row zero corresponds to v=0. PNG readers use the top row,
// so invert v in the OBJ and expand mirrored repeats into ordinary tiles.
async function png(map) {
  const { width, height, data } = map.image;
  const u = map.wrapS === MirroredRepeatWrapping ? 2 : 1;
  const v = map.wrapT === MirroredRepeatWrapping ? 2 : 1;
  const canvas = document.createElement('canvas');
  canvas.width = width * u;
  canvas.height = height * v;
  const ctx = canvas.getContext('2d');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  if (u === 2) {
    ctx.setTransform(-1, 0, 0, 1, width * 2, 0);
    ctx.drawImage(canvas, 0, 0, width, height, 0, 0, width, height);
  }
  if (v === 2) {
    ctx.setTransform(1, 0, 0, -1, 0, height * 2);
    ctx.drawImage(canvas, 0, 0, canvas.width, height, 0, 0, canvas.width, height);
  }
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('Could not encode the texture map.');
  return new Uint8Array(await blob.arrayBuffer());
}

export async function texturedOBJ(surface, encode = png) {
  if (!surface) throw Error('Enable original textures first.');
  const { geometry, materials, topology, mono } = surface;
  const { position, uv, color } = geometry.attributes;
  const files = {},
    maps = new Map(),
    paint = new Map();
  const obj = ['# Runeform | millimetres | Z up', 'mtllib model.mtl', 'o Figure'],
    mtl = [];
  const vertices = topology.attributes.position;
  for (let i = 0; i < vertices.count; i++)
    obj.push('v ' + vertices.getX(i) + ' ' + vertices.getY(i) + ' ' + vertices.getZ(i));
  let active;
  const groups = geometry.groups.length
    ? geometry.groups
    : [{ start: 0, count: position.count, materialIndex: 0 }];
  for (const { start, count, materialIndex } of groups) {
    const map = materials[materialIndex].map;
    if (map && !maps.has(map)) {
      const name = 'map-' + (maps.size + 1) + '.png';
      maps.set(map, name);
      files[name] = await encode(map);
    }
    const coord = (x, wrap) =>
      wrap === MirroredRepeatWrapping
        ? x / 2
        : wrap === ClampToEdgeWrapping
          ? Math.min(1, Math.max(0, x))
          : x;
    for (let i = start; i < start + count; i += 3) {
      // Wavefront MTL has one diffuse tint per face. Preserve the image
      // itself and approximate only the interpolated vertex tint.
      const tint = mono
        ? [0.8, 0.8, 0.8, 1]
        : [0, 1, 2, 3].map((k) =>
            k >= color.itemSize
              ? 1
              : Number(
                  (
                    (color.getComponent(i, k) + color.getComponent(i + 1, k) + color.getComponent(i + 2, k)) /
                    3
                  ).toFixed(5),
                ),
          );
      const key = [maps.get(map), ...tint].join('/');
      if (!paint.has(key)) {
        const name = 'm' + paint.size;
        paint.set(key, name);
        mtl.push('newmtl ' + name, 'Kd ' + tint.slice(0, 3).join(' '), 'd ' + tint[3], 'illum 1');
        if (map) mtl.push('map_Kd ' + maps.get(map));
      }
      if (active !== key) {
        active = key;
        obj.push('usemtl ' + paint.get(key));
      }
      const refs = [];
      for (let j = i; j < i + 3; j++) {
        if (uv) obj.push('vt ' + coord(uv.getX(j), map?.wrapS) + ' ' + (1 - coord(uv.getY(j), map?.wrapT)));
        refs.push(topology.index.getX(j) + 1 + (uv ? '/' + (j + 1) : ''));
      }
      obj.push('f ' + refs.join(' '));
    }
  }
  files['model.obj'] = strToU8(obj.join('\n') + '\n');
  files['model.mtl'] = strToU8(mtl.join('\n') + '\n');
  return zipSync(files, { level: 1 });
}
