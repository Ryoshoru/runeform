import { bounded, partBytes } from './reuse.js';
const featured = {
  npc: [
    [50, 'King Black Dragon'],
    [53, 'Red dragon'],
    [5917, 'Stray dog'],
    [89, 'Unicorn'],
    [54, 'Black dragon'],
    [0, 'Hans'],
    [133, 'Black unicorn'],
    [1693, 'Giant lobster'],
  ],
  item: [
    [1038, 'Red partyhat'],
    [2353, 'Steel bar'],
    [995, 'Coins'],
    [379, 'Lobster'],
    [377, 'Raw lobster'],
    [1042, 'Blue partyhat'],
  ],
  loc: [
    [1276, 'Tree'],
    [47744, 'Ice sculpture unicorn'],
    [88714, 'Bandos golem'],
  ],
  model: [
    [77889, 'King Black Dragon body'],
    [49143, 'Red dragon body'],
    [139256, 'Stray dog body'],
    [1570, 'Tree'],
  ],
};
export const types = Object.keys(featured);
const title = (name) =>
  name
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/^./, (s) => s.toUpperCase());
export function search(names, kind, q, page, picks = featured) {
  const aliases = new Map(picks[kind]);
  const words = q
    .toLowerCase()
    .split(/[\s_-]+/)
    .filter(Boolean);
  if (!words.length && page == null) return picks[kind].map(([id, name]) => ({ id, name }));
  // The sidebar keeps its curated quick picks. A paged gallery also
  // includes every named entry from the selected snapshot.
  const hits = words.length ? [] : picks[kind].map(([id, name]) => ({ id, name }));
  for (const [id, label] of names) {
    if (!words.length && aliases.has(id)) continue;
    const name = aliases.get(id) || title(label);
    const text = (name + ' ' + label).toLowerCase();
    if (words.every((w) => text.includes(w))) hits.push({ id, name });
  }
  if (words.length) hits.sort((a, b) => a.name.length - b.name.length || a.id - b.id);
  if (page != null) return { entries: hits.slice(page * 12, page * 12 + 12), total: hits.length };
  return hits.slice(0, 60);
}

export function variants(kind, id, d) {
  const options = [];
  function add(name, ids) {
    ids = ids.filter((x) => Number.isSafeInteger(x) && x >= 0);
    if (ids.length) options.push({ name, ids });
  }
  if (kind === 'npc') {
    add('Body', d.models || []);
    add('Head', d.headModels || []);
  } else if (kind === 'item') {
    add('Item', [d.baseModel, ...(d.baseModelList || [])]);
    for (const sex of ['male', 'female']) {
      const field = sex + 'Models_';
      add('Worn · ' + sex, [d[field + 0]?.id, d[field + 1], d[field + 2]]);
    }
  } else if (kind === 'loc') {
    for (const shape of [...(d.models || []), ...(d.models_05?.models || [])]) {
      add('Shape ' + shape.type, shape.values);
    }
  } else add('Raw model', [id]);
  return options;
}

export async function resolve(source, kind, id, variant = 0) {
  const def = kind === 'model' ? {} : await source.definition(kind, id);
  const choices = variants(kind, id, def);
  if (!choices[variant]) throw Error('No static model for this selection. Try another ID or variant.');
  const scale =
    kind === 'npc'
      ? [def.scaleXZ, def.scaleY, def.scaleXZ]
      : kind === 'loc'
        ? [def.scaleX, def.scaleY, def.scaleZ]
        : [def.scale_0, def.scale_1, def.scale_2];
  const parts = await decodeParts(source, choices[variant].ids, def, scale);
  if (!parts.length) throw Error('No visible triangles in this model.');
  const angles =
    kind === 'item' ? [def.rotation_0 ?? 0, def.rotation_1 ?? 0, def.rotation_2 ?? 0] : undefined;
  return {
    angles,
    kind,
    id,
    name: def.name || 'Model ' + id,
    variant,
    choices: choices.map((o) => o.name),
    parts,
  };
}
export async function decodeParts(source, ids, def, scale) {
  const parts = new Array(ids.length);
  const decode = (source.decodedParts ??= bounded(96, 32 * 1024 * 1024, partBytes));
  const recipe = JSON.stringify([scale, def.color_replacements, def.material_replacements]);
  // Overlap independent archive reads, preserving the original index order
  // used by rigging, colours and saved assembly edits. Bound in-flight work.
  let next = 0;
  async function load(index) {
    const modelId = ids[index];
    parts[index] = await decode(modelId + '/' + recipe, async () => {
      const data = await source.mesh(modelId);
      const xyz = [];
      // Use only referenced vertices of the highest-detail index buffer. Several
      // materials can share one position buffer. Swap Y/Z and reverse winding for Z-up.
      for (const { attributes, indices } of data.meshes) {
        const pos = attributes.pos;
        if (indices.count % 3) throw Error('Incomplete triangle in model ' + modelId);
        for (let i = 0; i < indices.count; i += 3) {
          for (const j of [i, i + 2, i + 1]) {
            const v = indices.getX(j);
            xyz.push(
              (pos.getX(v) * (scale[0] ?? 128)) / 128,
              (pos.getZ(v) * (scale[2] ?? 128)) / 128,
              (pos.getY(v) * (scale[1] ?? 128)) / 128,
            );
          }
        }
      }
      if (!xyz.every(Number.isFinite)) throw Error('Invalid vertices in model ' + modelId);
      if (xyz.length) return { id: modelId, xyz, ...(await source.surface?.(data.meshes, def)) };
    });
  }
  await Promise.all(
    Array.from({ length: Math.min(ids.length, 4) }, async () => {
      while (next < ids.length) await load(next++);
    }),
  );
  return parts.filter(Boolean);
}
