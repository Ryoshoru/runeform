import { mkdir, readFile, writeFile, rename, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { unpackSqliteBufferArchive } from 'alt1cache/src/cache/index';
import { decompress } from './compression.js';
import { ArchiveSource, selectSnapshots, download } from './archive.js';
const folder = process.env.RS3_DATA || join(homedir(), '.rs3-printable');
async function save(file, bytes) {
  const temp = file + '.' + randomUUID();
  await writeFile(temp, bytes);
  await rename(temp, file).catch(async (e) => {
    await rm(temp, { force: true });
    throw e;
  });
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
  return selectSnapshots(rows);
}

export class Source extends ArchiveSource {
  constructor(snapshot) {
    super(snapshot, {
      read: (key) => readFile(join(folder, key)).catch(() => null),
      write: (key, bytes) => save(join(folder, key), bytes),
    });
    this.tables = new Map();
  }
  async readGroup(major, minor) {
    const { dir } = this.snapshot;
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
    return super.readGroup(major, minor);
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
}
