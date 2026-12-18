import { bounded } from './reuse.js';
import { deflateSync } from 'fflate';
import { PNG } from 'pngjs';
import { convertMaterial } from 'alt1cache/src/3d/materials/jmat';
import { loadDds } from 'alt1cache/src/3d/materials/ddsimage';
import { HSL2RGB, packedHSL2HSL } from 'alt1cache/src/utils';
import { cacheMajors } from 'alt1cache/src/constants';
import { pack, paintMesh } from './paint.js';

const hsl = (x) => HSL2RGB(packedHSL2HSL(x));

async function texture(source, id) {
  // Recent NXT groups prefix the mip chain with its count and the first
  // image length. DDS includes 32px atlas borders. PNG is already cropped.
  for (const major of [cacheMajors.texturesDds, cacheMajors.texturesPng]) {
    try {
      const file = await source.getFile(major, id);
      const bytes = file.subarray(5, 5 + file.readUInt32BE(1));
      const dds = major === cacheMajors.texturesDds;
      const width = dds ? bytes.readUInt32LE(16) : bytes.readUInt32BE(16);
      const height = dds ? bytes.readUInt32LE(12) : bytes.readUInt32BE(20);
      if (!width || !height || width * height > 4096 ** 2 || bytes.length !== file.readUInt32BE(1)) continue;
      if (dds && (width <= 64 || height <= 64 || bytes.toString('ascii', 0, 4) !== 'DDS ')) continue;
      return dds ? loadDds(bytes, 32, false) : PNG.sync.read(bytes);
    } catch {
      /* Partial local caches often have just one texture archive. */
    }
  }
  return null;
}

export async function surface(source, meshes, def) {
  const used = new Set();
  const replacements = new Map((def.color_replacements || []).map(([a, b]) => [pack(...hsl(a)), hsl(b)]));
  const swaps = new Map(def.material_replacements || []);
  const materialId = (m) => swaps.get(m.materialId) ?? m.materialId;
  const ids = new Set(meshes.map(materialId).filter((x) => x >= 0 && x !== 65535));
  const materials = new Map(),
    images = new Map();
  if (ids.size) {
    source.materialFiles ??= source
      .getArchiveById(cacheMajors.materials, 0)
      .then((files) => new Map(files.map((f) => [f.fileid, f.buffer])))
      .catch(() => {
        source.materialFiles = null;
        return new Map();
      });
    const files = await source.materialFiles;
    for (const id of ids) {
      if (!files.has(id)) continue;
      try {
        const mat = convertMaterial(files.get(id), id, source);
        materials.set(id, mat);
        if (mat.textures.diffuse != null) images.set(mat.textures.diffuse, null);
      } catch {
        /* Unknown material versions fall back to vertex tints. */
      }
    }
    const read = (source.diffuseImages ??= bounded(48, 16 * 1024 * 1024, (img) =>
      img ? img.data.byteLength + 2 * (img.packed?.length ?? 0) : 0,
    ));
    const queue = [...images.keys()];
    await Promise.all(
      Array.from({ length: Math.min(4, queue.length) }, async () => {
        while (queue.length) {
          const id = queue.pop();
          images.set(
            id,
            await read(id, async () => {
              const img = await texture(source, id);
              if (!img) return null;
              return {
                data: img.data,
                width: img.width,
                height: img.height,
                packed: Buffer.from(deflateSync(img.data, { level: 1 })).toString('base64'),
              };
            }),
          );
        }
      }),
    );
  }
  const colors = [],
    markers = [];
  const maps = {},
    layers = [];
  let fallback = 0;
  for (const mesh of meshes) {
    const id = materialId(mesh),
      mat = materials.get(id),
      tex = mat?.textures.diffuse;
    const image = mesh.attributes.texuvs && images.get(tex);
    if ((ids.has(id) && !mat) || (tex != null && !image)) fallback += mesh.indices.count / 3;
    // A diffuse-only material without its image would otherwise turn white.
    let corners;
    if (image) {
      // The desktop API also carries these through JSON. Share one lossless
      // image per diffuse ID across all material runs in a part.
      maps[tex] ??= {
        width: image.width,
        height: image.height,
        pixels: image.packed,
      };
      corners = [];
      layers.push({
        first: colors.length,
        id: tex,
        wrap: [mat.texmodes, mat.texmodet],
        alpha: mat.stripDiffuseAlpha ? 'opaque' : mat.alphamode,
        cutoff: mat.alphacutoff,
        corners,
      });
    }
    paintMesh(mesh, tex != null && !image ? null : mat, image, replacements, colors, markers, corners, used);
  }
  const channels = def.color_replacements
    ?.filter(([from]) => used.has(pack(...hsl(from))))
    .map(([from]) => from);
  return { colors, fallback, markers, maps, layers, ...(channels?.length ? { channels } : {}) };
}
