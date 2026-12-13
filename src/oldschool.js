import { Reader, NPC, Item, Obj } from '@abextm/cache2';
import { unpackBufferArchive } from 'alt1cache/src/cache/index';
import { osrsMesh } from './osrsMesh.js';

const definitions = { npc: NPC, item: Item, loc: Obj };
export const oldPicks = {
  npc: [
    [239, 'King Black Dragon'],
    [2042, 'Zulrah'],
    [11278, 'Nex'],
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
  // Model groups each contain a single file. Only definitions need file IDs.
  if (major === 2) {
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
  configs(kind) {
    return this.once(kind, async () => {
      const archive = definitions[kind].archive;
      const group = await this.entry(2, archive);
      const data = await this.source.getFile(2, archive);
      const files = unpackBufferArchive(data, group.ids, null);
      return new Map(files.map((f) => [f.fileid, f.buffer]));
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
      choice.parts.map(async (model) => osrsMesh(await this.source.getFile(7, model), model, d, scale)),
    );
    const name = d.name && d.name !== 'null' ? d.name : 'Model ' + id;
    return { kind, id, name, variant, choices: choices.map((o) => o.name), parts, oldschool: true };
  }
}
