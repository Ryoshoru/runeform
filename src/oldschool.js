import { Reader, NPC, Item, Obj, Animation } from '@abextm/cache2';
import { unpackBufferArchive } from 'alt1cache/src/cache/index';
import { texturePart, textureSprite, spriteMap } from './osrsTexture.js';
import { osrsMesh } from './osrsMesh.js';
import { motion } from './motion.js';
import { readSkeleton } from './osrsSkeleton.js';
import { readBase, readFrame } from './osrsMotion.js';

const definitions = { npc: NPC, item: Item, loc: Obj, sequence: Animation };
export const oldPicks = {
  npc: [
    [239, 'King Black Dragon'],
    [2042, 'Zulrah'],
    [11278, 'Nex'],
    [6609, 'Callisto'],
    [7221, 'Scurrius'],
    [0, 'Tool Leprechaun'],
  ],
  item: [
    [4151, 'Abyssal whip'],
    [1038, 'Red partyhat'],
    [4153, 'Granite maul'],
    [11802, 'Armadyl godsword'],
  ],
  loc: [
    [1276, 'Tree'],
    [2091, 'Evergreen tree'],
  ],
  model: [
    [17414, 'King Black Dragon part'],
    [14408, 'Zulrah'],
    [1570, 'Tree'],
    [2635, 'Red partyhat'],
  ],
};

// OSRS uses its own build numbers, index layout and config groups. Keep
// those separate from the RS3 build-dependent readers and file mappings.
function index(data, major) {
  const r = new Reader(data);
  const protocol = r.u8();
  if (protocol !== 7) throw Error('Unsupported Old School cache index.');
  const revision = r.i32(),
    flags = r.u8();
  if (flags & ~5) throw Error('Unsupported Old School index flags.');
  const size = () => r.u32o16();
  const length = size();
  if (length > data.length / 8) throw Error('Invalid Old School index size.');
  let id = 0;
  const entries = Array.from({ length }, () => ({ id: (id += size()) }));
  if (flags & 1) r.array(length * 4);
  for (const entry of entries) entry.crc = r.i32() >>> 0;
  if (flags & 4) r.array(length * 8);
  for (const entry of entries) entry.version = r.i32();
  // Definitions, frames and textures are multi-file groups.
  if ([0, 2, 9, 22].includes(major)) {
    for (const entry of entries) entry.count = size();
    for (const entry of entries) {
      if (entry.count > data.length / 2) throw Error('Invalid Old School file count.');
      let file = 0;
      entry.ids = Array.from({ length: entry.count }, () => (file += size()));
    }
  }
  return { revision, entries: new Map(entries.map((e) => [e.id, e])) };
}
function options(kind, id, d) {
  const out = [];
  const add = (name, ids) => {
    const parts = ids?.filter((i) => Number.isSafeInteger(i) && i >= 0 && i !== 65535);
    if (parts?.length) out.push({ name, parts });
  };
  if (kind === 'npc') {
    add('Body', d.models);
    add('Head', d.chatheadModels);
  } else if (kind === 'item') {
    add('Item', [d.inventoryModel]);
    for (const sex of ['male', 'female']) {
      const key = sex + 'Model';
      add('Worn · ' + sex, [d[key], d[key + '1'], d[key + '2']]);
    }
  } else if (kind === 'loc') {
    const shapes = new Map();
    for (const { shape, model } of d.models ?? []) {
      if (!shapes.has(shape)) shapes.set(shape, []);
      shapes.get(shape).push(model);
    }
    for (const [shape, models] of shapes) add('Shape ' + shape, models);
  } else add('Raw model', [id]);
  return out;
}

export class OldSchool {
  constructor(source) {
    this.source = source;
    this.pending = new Map();
  }
  once(key, load) {
    if (!this.pending.has(key))
      this.pending.set(
        key,
        load().catch((e) => {
          this.pending.delete(key);
          throw e;
        }),
      );
    return this.pending.get(key);
  }
  index(major) {
    return this.once(major, async () => index(await this.source.getFile(255, major), major));
  }
  async entry(major, minor) {
    if (major === 255) {
      const root = await this.once('root', () => this.source.getFile(255, 255));
      return { crc: root.readUInt32BE(minor * 8), version: root.readInt32BE(minor * 8 + 4) };
    }
    const group = (await this.index(major)).entries.get(minor);
    if (!group) throw Error('No Old School cache group ' + major + '.' + minor + ' in this snapshot.');
    return group;
  }
  files(major, archive) {
    return this.once(major + '-' + archive, async () => {
      const group = await this.entry(major, archive);
      const data = await this.source.getFile(major, archive);
      const files = unpackBufferArchive(data, group.ids, null);
      return new Map(files.map((f) => [f.fileid, f.buffer]));
    });
  }
  configs(kind) {
    return this.files(2, definitions[kind].archive);
  }
  texture(id) {
    return this.once('texture-' + id, async () => {
      const record = (await this.files(9, 0)).get(id);
      if (!record) throw Error('No texture definition.');
      const sprite = textureSprite(record);
      const map = spriteMap(await this.source.getFile(8, sprite), sprite);
      // Both record layouts end with scroll direction and speed. Keep
      // the same phase in the preview, printable colours and GLB.
      map.scrolling = !!(record.at(-2) && record.at(-1));
      return map;
    });
  }
  definition(kind, id, files, version) {
    const data = files.get(id);
    if (!data) throw Error('No Old School ' + kind + ' #' + id + '.');
    return definitions[kind].decode(new Reader(data, version), id);
  }
  async version() {
    return { era: 'osrs', indexRevision: (await this.index(2)).revision };
  }
  catalog(kind) {
    return this.once(kind + '-names', async () => {
      if (kind === 'model')
        return Array.from((await this.index(7)).entries.keys(), (id) => [id, 'Model ' + id]);
      const files = await this.configs(kind),
        version = await this.version();
      const names = [];
      for (const id of files.keys()) {
        try {
          const d = this.definition(kind, id, files, version);
          if (d.name && d.name !== 'null' && options(kind, id, d).length) names.push([id, d.name]);
        } catch {
          /* An unknown opcode must not hide the rest of the catalogue. */
        }
      }
      return names;
    });
  }
  async poses(id) {
    if (typeof id === 'object')
      return [
        { id: 808, label: 'Idle' },
        { id: 819, label: 'Walk' },
        { id: 824, label: 'Run' },
      ];
    const version = await this.version();
    const d = this.definition('npc', id, await this.configs('npc'), version);
    const files = await this.configs('sequence');
    const choices = [];
    for (const [label, key] of [
      ['Idle', 'standing'],
      ['Walk', 'walking'],
      ['Run', 'run'],
      ['Turn left', 'rotateLeft'],
      ['Turn right', 'rotateRight'],
      ['Turn around', 'rotate180'],
      ['Crawl', 'crawl'],
    ]) {
      const sequence = d[key + 'Animation'];
      if (!files.has(sequence) || choices.some((p) => p.id === sequence)) continue;
      try {
        const anim = this.definition('sequence', sequence, files, version);
        if (anim.animMayaID != null ? anim.animMayaID >= 0 : anim.frameIDs?.length)
          choices.push({ id: sequence, label });
      } catch {
        /* Skip newer animation encodings while keeping other choices. */
      }
    }
    return choices;
  }
  async pose(id, sequence, percent, edit, live, timeline) {
    if (!(await this.poses(id)).some((p) => p.id === sequence))
      throw Error('No compatible animation for this OSRS body.');
    const version = await this.version();
    const d = typeof id === 'object' ? id : this.definition('npc', id, await this.configs('npc'), version);
    const anim = this.definition('sequence', sequence, await this.configs('sequence'), version);
    const skeletal = anim.animMayaID != null;
    const meshes = await Promise.all(
      d.models.map(async (model, index) => {
        const extra = { motion: true, skeletal };
        osrsMesh(await this.source.getFile(7, model), model, {}, undefined, extra);
        const { vertices, indices, weights, groups, faceGroups, alpha } = extra;
        if (d.offsets?.[index]) for (let j = 2; j < vertices.length; j += 3) vertices[j] -= d.offsets[index];
        if (!skeletal) return { id: model, vertices, indices, labels: groups, faceGroups, alpha };
        if (!weights) throw Error('Missing OSRS skeletal weights.');
        for (let i = 0; i < vertices.length; i += 3) {
          const z = vertices[i + 1];
          vertices[i + 1] = vertices[i + 2];
          vertices[i + 2] = -z;
        }
        return { id: model, xyz: vertices, indices, weights, faceGroups, alpha };
      }),
    );
    const scale = [d.widthScale / 128, d.heightScale / 128];
    let packet;
    if (skeletal) {
      const key = anim.animMayaID;
      const clip = (await this.files(22, key >>> 16)).get(key & 65535);
      if (!clip) throw Error('No OSRS skeletal clip.');
      const base = clip.readUInt16BE(1);
      const skeleton = readSkeleton(await this.source.getFile(1, base), clip, anim);
      packet = { type: 'osrs-skin', base, skeleton, meshes, scale };
    } else {
      const files = await Promise.all(
        anim.frameIDs.map(async ([group, file]) => (await this.files(0, group)).get(file)),
      );
      const base = files[0].readUInt16BE();
      const ops = readBase(await this.source.getFile(1, base));
      const frames = files.map((bytes) => readFrame(bytes, base, ops));
      packet = {
        type: 'oldschool',
        base,
        ops,
        frames,
        meshes,
        ticks: anim.frameLengths.map((t) => Math.max(1, t)),
        scale,
      };
    }
    if (timeline) return packet;
    const result = motion(packet).sample(percent, edit, live, true);
    for (const part of result.parts) part.xyz = Array.from(part.xyz);
    return result;
  }
  async resolve(kind, id, variant) {
    const d =
      kind === 'model' ? {} : this.definition(kind, id, await this.configs(kind), await this.version());
    const choices = options(kind, id, d);
    const choice = choices[variant];
    if (!choice) throw Error('No static Old School model for this selection.');
    const scale =
      kind === 'npc'
        ? [d.widthScale, d.heightScale, d.widthScale]
        : kind === 'loc'
          ? [d.modelSizeX, d.modelSizeHeight, d.modelSizeY]
          : kind === 'item' && !variant
            ? [d.resizeX, d.resizeY, d.resizeZ]
            : undefined;
    const parts = await Promise.all(
      choice.parts.map(async (model) => {
        const extra = {};
        const part = osrsMesh(await this.source.getFile(7, model), model, d, scale, extra);
        // NPC 239 includes a black, flat shadow just below the bed.
        // Keep the part and its index for animation and explicit opt-in.
        if (
          kind === 'npc' &&
          id === 239 &&
          model === 17423 &&
          part.colors.length === 28 &&
          part.xyz.every((v, i) => i % 3 !== 2 || v === part.xyz[2])
        ) {
          part.visible = false;
          part.slot = 'Shadow';
        }
        return texturePart(part, extra.textures, (id) => this.texture(id));
      }),
    );
    const name = d.name && d.name !== 'null' ? d.name : 'Model ' + id;
    const angles = kind === 'item' ? [d.xan2d, d.yan2d, d.zan2d] : undefined;
    return { angles, kind, id, name, variant, choices: choices.map((o) => o.name), parts, oldschool: true };
  }
}
