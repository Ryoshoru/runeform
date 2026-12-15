import { OldSchool } from './oldschool.js';
import { surface } from './materials.js';
import { decompress } from './compression.js';
import { crc32 } from 'alt1cache/src/libs/crc32util';
import { DirectCacheFileSource, parseFileNameList } from 'alt1cache/src/cache/index';
import { internalNameFiles, cacheMajors } from 'alt1cache/src/constants';
import { parseOb3Model } from 'alt1cache/src/3d/meshes/rt7model';
import { parse } from 'alt1cache/src/parser/jsondecoders';

const archive = 'https://archive.openrs2.org';
const kinds = {
  npc: [cacheMajors.npcs, internalNameFiles.npc, parse.npc],
  item: [cacheMajors.items, internalNameFiles.obj, parse.item],
  loc: [cacheMajors.locs, internalNameFiles.loc, parse.loc],
  model: [cacheMajors.models, internalNameFiles.model],
};
export async function download(path) {
  const r = await fetch(archive + path, {
    signal: AbortSignal.timeout(45000),
  });
  if (!r.ok) throw Error('OpenRS2 HTTP ' + r.status + ' on ' + path);
  return Buffer.from(await r.arrayBuffer());
}

export function selectSnapshots(rows) {
  return rows
    .filter(
      (s) =>
        ((s.game === 'runescape' && s.builds[0]?.major >= 910) ||
          (s.game === 'oldschool' && s.builds[0]?.major >= 230)) &&
        s.environment === 'live' &&
        s.language === 'en' &&
        s.timestamp &&
        s.valid_indexes === s.indexes,
    )
    .sort(
      (a, b) =>
        Number(a.game === 'oldschool') - Number(b.game === 'oldschool') ||
        Date.parse(b.timestamp) - Date.parse(a.timestamp),
    )
    .map((s) => ({
      id: s.id,
      build: s.builds[0].major,
      date: s.timestamp.slice(0, 10),
      ...(s.game === 'oldschool' ? { oldschool: true } : {}),
    }));
}

export class ArchiveSource extends DirectCacheFileSource {
  constructor(snapshot, storage) {
    super(false);
    this.snapshot = snapshot;
    this.storage = storage;
    if (snapshot.oldschool) this.oldschool = new OldSchool(this);
    this.names = new Map();
    this.pending = new Map();
  }
  getBuildNr() {
    return this.snapshot.build;
  }
  async getCacheIndex(major) {
    try {
      return await super.getCacheIndex(major);
    } catch (e) {
      this.indexMap.delete(major);
      throw e;
    }
  }
  async getFile(major, minor) {
    const key = major + '-' + minor;
    if (!this.pending.has(key)) {
      this.pending.set(
        key,
        this.readGroup(major, minor).finally(() => this.pending.delete(key)),
      );
    }
    return this.pending.get(key);
  }
  async readGroup(major, minor) {
    const { id } = this.snapshot;
    // Root metadata provides the signed checksum and version used by OpenRS2's fast endpoint.
    const root = major === 255 && minor === 255;
    const entry = root
      ? null
      : this.oldschool
        ? await this.oldschool.entry(major, minor)
        : await this.getIndexEntryById(major, minor);
    const path = root
      ? '/caches/runescape/' + id + '/archives/255/groups/255.dat'
      : '/caches/runescape/archives/' +
        major +
        '/groups/' +
        minor +
        '/versions/' +
        entry.version +
        '/checksums/' +
        (entry.crc | 0) +
        '.dat';
    const key = root ? 'root-' + id : [major, minor, entry.version, entry.crc].join('-');
    const bytes = await this.storage.read(key);
    if (bytes && (!entry || crc32(bytes) === entry.crc >>> 0)) {
      try {
        return decompress(bytes);
      } catch {
        /* Re-fetch a corrupt cached group once. */
      }
    }
    const fresh = await download(path);
    if (entry && crc32(fresh) !== entry.crc >>> 0)
      throw Error('Checksum mismatch for group ' + major + '.' + minor);
    const result = decompress(fresh);
    await this.storage.write(key, fresh);
    return result;
  }
  // Sequence lookups only need numeric references. Skip optional RSMV name tables.
  async getInternalName() {
    return undefined;
  }
  async catalog(kind) {
    if (this.oldschool) return this.oldschool.catalog(kind);
    const file = kinds[kind][1];
    if (!this.names.has(kind)) {
      this.names.set(
        kind,
        this.getFile(cacheMajors.filenames, file)
          .then((buf) => parseFileNameList(file, buf))
          .catch((e) => {
            this.names.delete(kind);
            throw e;
          }),
      );
    }
    return this.names.get(kind);
  }
  // The filename table contains developer aliases, often unrelated to
  // the displayed item name. Decode one archive at a time on request.
  async gearPage(index) {
    const groups = (await this.getCacheIndex(cacheMajors.items)).filter(Boolean);
    const group = groups[index];
    const entries = [];
    if (group)
      for (const file of await this.getFileArchive(group)) {
        try {
          const d = parse.item.read(file.buffer, this);
          if (d.name && d.equipSlotId != null) entries.push([group.minor * 256 + file.fileid, d]);
        } catch {
          /* Skip unknown opcodes without losing the rest of the archive. */
        }
      }
    return { entries, total: groups.length };
  }
  async definition(kind, id) {
    const [major, , parser] = kinds[kind];
    return parser.read(await this.getFileById(major, id), this);
  }
  surface(meshes, def) {
    return surface(this, meshes, def);
  }
  async mesh(id) {
    return parseOb3Model(await this.getFileById(cacheMajors.models, id), this);
  }
}
