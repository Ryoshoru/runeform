import { surface } from './materials.js';
import Bzip from 'seek-bzip';
import { mkdir, readFile, writeFile, rename, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { crc32 } from 'node:zlib';
import {
  DirectCacheFileSource,
  parseFileNameList,
  unpackSqliteBufferArchive,
} from 'alt1cache/src/cache/index';
import { decompress as unpack } from 'alt1cache/src/cache/compression';
import { internalNameFiles, cacheMajors } from 'alt1cache/src/constants';
import { parseOb3Model } from 'alt1cache/src/3d/meshes/rt7model';
import { parse } from 'alt1cache/src/parser/jsondecoders';

const archive = 'https://archive.openrs2.org';
const folder = process.env.RS3_DATA || join(homedir(), '.rs3-printable');
const kinds = {
  npc: [cacheMajors.npcs, internalNameFiles.npc, parse.npc],
  item: [cacheMajors.items, internalNameFiles.obj, parse.item],
  loc: [cacheMajors.locs, internalNameFiles.loc, parse.loc],
  model: [cacheMajors.models, internalNameFiles.model],
};
async function save(file, bytes) {
  const temp = file + '.' + randomUUID();
  await writeFile(temp, bytes);
  await rename(temp, file).catch(async (e) => {
    await rm(temp, { force: true });
    throw e;
  });
}
async function download(path) {
  const r = await fetch(archive + path, {
    signal: AbortSignal.timeout(path === '/caches.json' ? 12000 : 45000),
  });
  if (!r.ok) throw Error('OpenRS2 HTTP ' + r.status + ' on ' + path);
  return Buffer.from(await r.arrayBuffer());
}

export async function snapshots() {
  await mkdir(folder, { recursive: true });
  const file = join(folder, 'snapshots.json');
  let rows;
  const age =
    Date.now() -
    (await stat(file).then(
      (s) => s.mtimeMs,
      () => 0,
    ));
  if (age < 3600000)
    rows = await readFile(file)
      .then((b) => JSON.parse(b))
      .catch(() => null);
  if (!rows)
    try {
      rows = JSON.parse(await download('/caches.json'));
      await save(file, JSON.stringify(rows));
    } catch (e) {
      try {
        rows = JSON.parse(await readFile(file));
      } catch {
        throw e;
      }
    }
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

export class Source extends DirectCacheFileSource {
  constructor(snapshot) {
    super(false);
    this.snapshot = snapshot;
    this.tables = new Map();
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
    const { id, dir } = this.snapshot;
    if (dir) {
      const index = major === 255;
      const number = index ? minor : major;
      if (!this.tables.has(number)) {
        const { DatabaseSync } = await import('node:sqlite');
        this.tables.set(
          number,
          new DatabaseSync(join(dir, 'js5-' + number + '.jcache'), { readOnly: true }),
        );
      }
      const db = this.tables.get(number);
      const row = index
        ? db.prepare('SELECT DATA FROM cache_index').get()
        : db.prepare('SELECT DATA FROM cache WHERE KEY=?').get(minor);
      if (!row)
        throw Error('Missing local cache group ' + major + '.' + minor + '. Try an OpenRS2 snapshot.');
      return decompress(Buffer.from(row.DATA));
    }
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
    const file = join(folder, root ? 'root-' + id : [major, minor, entry.version, entry.crc].join('-'));
    let bytes = await readFile(file).catch(() => null);
    if (bytes && (!entry || crc32(bytes) === entry.crc >>> 0)) return decompress(bytes);
    bytes = await download(path);
    if (entry && crc32(bytes) !== entry.crc >>> 0)
      throw Error('Checksum mismatch for group ' + major + '.' + minor);
    const result = decompress(bytes);
    await save(file, bytes);
    return result;
  }
  async getFileArchive(index) {
    if (!this.snapshot.dir) return super.getFileArchive(index);
    return unpackSqliteBufferArchive(
      await this.getFile(index.major, index.minor),
      index.subindices,
      index.subnames,
    );
  }
  close() {
    for (const db of this.tables.values()) db.close();
    this.tables.clear();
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
function decompress(data) {
  if (data[0] !== 1) return unpack(data);
  const bytes = data.subarray(9, 9 + data.readUInt32BE(1));
  return Buffer.from(Bzip.decode(Buffer.concat([Buffer.from('BZh9'), bytes]), data.readUInt32BE(5)));
}
