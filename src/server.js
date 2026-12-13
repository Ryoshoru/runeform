import { listPoses, pose } from './poses.js';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Source, snapshots } from './cache.js';
import { resolve, search, types } from './models.js';

const files = {
  '/manifold.wasm': 'manifold.wasm',
  '/inter.woff2': 'inter.woff2',
  '/': 'index.html',
  '/app.js': 'app.js',
  '/work.js': 'work.js',
  '/style.css': 'style.css',
};
const mime = {
  wasm: 'application/wasm',
  woff2: 'font/woff2',
  html: 'text/html',
  js: 'application/javascript',
  css: 'text/css',
};
const local =
  process.env.RS3_CACHE || join(process.env.ProgramData || 'C:/ProgramData', 'Jagex', 'RuneScape');
export async function start(port = 0) {
  let list, loading, active;
  const hasLocal = existsSync(join(local, 'js5-47.jcache'));
  const server = createServer(async (req, res) => {
    const host = '127.0.0.1:' + server.address().port;
    if (
      req.headers.host !== host ||
      req.method !== 'GET' ||
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return res.writeHead(403).end();
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'",
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const json = (obj, code = 200) =>
      res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(obj));
    try {
      const { pathname, searchParams: p } = new URL(req.url, 'http://' + host);
      if (Object.hasOwn(files, pathname)) {
        const name = files[pathname];
        const data = await readFile(join(__dirname, name));
        return res.writeHead(200, { 'Content-Type': mime[name.split('.').pop()] }).end(data);
      }
      if (pathname === '/api/sources') {
        loading ??= snapshots().catch((e) => {
          loading = null;
          if (hasLocal) return [];
          throw e;
        });
        list = await loading;
        return json({ list, hasLocal });
      }
      if (!['/api/search', '/api/model', '/api/poses', '/api/pose'].includes(pathname))
        return json({ error: 'Not found' }, 404);
      const kind = p.get('kind'),
        id = p.get('id'),
        q = (p.get('q') || '').trim(),
        key = p.get('source');
      const snapshot =
        key === 'local' && hasLocal
          ? { id: 'local', dir: local, build: Number(process.env.RS3_BUILD) || 952 }
          : list?.find((s) => String(s.id) === key);
      if (!snapshot || !types.includes(kind) || q.length > 100)
        throw Error('Select a cache and a valid category.');
      if (active?.snapshot.id !== snapshot.id) {
        active?.close();
        active = new Source(snapshot);
      }
      const source = active;
      if (pathname === '/api/search') {
        if (/^\d{1,7}$/.test(q)) return json([{ id: +q, name: kind.toUpperCase() + ' #' + q }]);
        return json(search(q ? await source.catalog(kind) : null, kind, q));
      }
      const v = p.get('variant') || '0';
      if (!/^\d{1,7}$/.test(id) || !/^\d{1,3}$/.test(v)) throw Error('Invalid ID or variant.');
      if (pathname === '/api/poses' || pathname === '/api/pose') {
        if (kind !== 'npc') throw Error('Pose selection is available for NPC bodies.');
        if (pathname === '/api/poses') return json(await listPoses(source, +id));
        const seq = p.get('sequence'),
          percent = p.get('percent');
        if (!/^\d{1,7}$/.test(seq) || !/^\d{1,3}$/.test(percent) || Number(percent) > 100)
          throw Error('Invalid pose selection.');
        try {
          return json(await pose(source, +id, +seq, +percent));
        } catch (e) {
          console.warn(e.message);
          throw Error('Could not apply this pose. Try another sequence or cache snapshot.');
        }
      }
      return json(await resolve(source, kind, +id, +v));
    } catch (e) {
      console.warn(e.message);
      json({ error: e.message + (e.cause?.message ? ' · ' + e.cause.message : '') }, 422);
    }
  });
  server.on('close', () => active?.close());
  await new Promise((ok, fail) => server.once('error', fail).listen(port, '127.0.0.1', ok));
  return { server, url: 'http://127.0.0.1:' + server.address().port };
}
if (require.main === module)
  start(Number(process.env.PORT) || 38673).then(({ url }) => console.log('Runeform running at ' + url));
