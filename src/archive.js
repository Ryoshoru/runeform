import { surface } from './materials.js';
import Bzip from 'seek-bzip';
import { crc32 } from 'alt1cache/src/libs/crc32util';
import { DirectCacheFileSource, parseFileNameList } from 'alt1cache/src/cache/index';
import { decompress as unpack } from 'alt1cache/src/cache/compression';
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
        s.game === 'runescape' &&
        s.environment === 'live' &&
        s.language === 'en' &&
        s.builds[0]?.major >= 910 &&
        s.timestamp &&
        s.valid_indexes === s.indexes,
    )
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .map((s) => ({ id: s.id, build: s.builds[0].major, date: s.timestamp.slice(0, 10) }));
}

export class ArchiveSource extends DirectCacheFileSource {
  constructor(snapshot, storage) {
    super(false);
    this.snapshot = snapshot;
    this.storage = storage;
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
    const entry = root ? null : await this.getIndexEntryById(major, minor);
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

// RSMV's browser bzip2 backend uses a Webpack-only WASM URL.
export function decompress(data) {
  if (data[0] !== 1) return unpack(data);
  const bytes = data.subarray(9, 9 + data.readUInt32BE(1));
  return Buffer.from(Bzip.decode(Buffer.concat([Buffer.from('BZh9'), bytes]), data.readUInt32BE(5)));
}
