import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Source, snapshots } from './cache.js';
import { createApi } from './api.js';
const files = {
  '/notices.txt': 'notices.txt',
  '/license.txt': 'license.txt',
  '/manifold.wasm': 'manifold.wasm',
  '/jersey.woff2': 'jersey.woff2',
  '/inter.woff2': 'inter.woff2',
  '/': 'index.html',
  '/app.js': 'app.js',
  '/wallWorker.js': 'wallWorker.js',
  '/work.js': 'work.js',
  '/launcher.webp': 'launcher.webp',
  '/style.css': 'style.css',
};
const mime = {
  txt: 'text/plain; charset=utf-8',
  wasm: 'application/wasm',
  woff2: 'font/woff2',
  html: 'text/html',
  js: 'application/javascript',
  css: 'text/css',
  webp: 'image/webp',
};
const local =
  process.env.RS3_CACHE || join(process.env.ProgramData || 'C:/ProgramData', 'Jagex', 'RuneScape');
async function lookup(name) {
  const res = await fetch(
    'https://secure.runescape.com/m=avatar-rs/' + encodeURIComponent(name) + '/appearance.dat',
    { signal: AbortSignal.timeout(20000), redirect: 'error' },
  );
  if (!res.ok) throw Error('Player appearance unavailable. Check the name or paste a code.');
  const text = (await res.text()).trim();
  if (text.includes('<') || text.length > 2048) throw Error('No public appearance for this name.');
  return text;
}
export async function start(port = 0) {
  const api = createApi(
    (s) => new Source(s),
    snapshots,
    existsSync(join(local, 'js5-47.jcache'))
      ? { id: 'local', dir: local, build: Number(process.env.RS3_BUILD) || 952 }
      : null,
    lookup,
  );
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
      if (!['/api/sources', '/api/search', '/api/model', '/api/poses', '/api/pose'].includes(pathname))
        return json({ error: 'Not found' }, 404);
      return json(await api.request(pathname.slice(5), p));
    } catch (e) {
      console.warn(e.message);
      json({ error: e.message + (e.cause?.message ? ' · ' + e.cause.message : '') }, 422);
    }
  });
  server.on('close', api.close);
  await new Promise((ok, fail) => server.once('error', fail).listen(port, '127.0.0.1', ok));
  return { server, url: 'http://127.0.0.1:' + server.address().port };
}
if (require.main === module)
  start(Number(process.env.PORT) || 38673).then(({ url }) => console.log('Runeform running at ' + url));
