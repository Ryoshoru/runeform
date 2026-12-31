import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

test('Pages output is restricted to public files and works under a repository path', async () => {
  const names = [
    'app.js',
    'cache.js',
    'icon-192.png',
    'icon-512.png',
    'index.html',
    'inter.woff2',
    'jersey.woff2',
    'launcher.webp',
    'license.txt',
    'manifest.webmanifest',
    'manifold.wasm',
    'notices.txt',
    'offline.js',
    'style.css',
    'wallWorker.js',
    'work.js',
  ];
  assert.deepEqual((await readdir('site')).sort(), names);
  const base = new URL('https://example.org/runeform/');
  const [html, css, app, geometry] = await Promise.all(
    ['index.html', 'style.css', 'app.js', 'work.js'].map((file) => readFile('site/' + file, 'utf8')),
  );
  for (const [, link] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const target = new URL(link, base);
    assert.ok(target.href.startsWith(base.href) && names.includes(target.href.slice(base.href.length)), link);
  }
  assert.ok(css.includes('./jersey.woff2'));
  assert.ok(css.includes('./inter.woff2'));
  assert.ok(css.includes('./launcher.webp'));
  assert.ok(app.includes('./cache.js') && app.includes('./work.js'));
  assert.ok(!app.includes('/api/'));
  assert.ok(geometry.includes('manifold.wasm'));
  assert.ok(geometry.includes('./wallWorker.js'));
  assert.ok(WebAssembly.validate(await readFile('site/manifold.wasm')));
});

test('both builds include GPLv3 and the licences of bundled dependencies', async () => {
  const license = await readFile('LICENSE', 'utf8');
  assert.match(license, /Version 3, 29 June 2007/);
  for (const dir of ['site', 'dist']) {
    assert.equal(await readFile(dir + '/license.txt', 'utf8'), license);
    const notices = await readFile(dir + '/notices.txt', 'utf8');
    assert.match(notices, /GPL-3.0-only/);
    assert.ok(notices.includes(await readFile('docs/cache2.LICENSE', 'utf8')));
    assert.ok(notices.includes('https://github.com/Ryoshoru/runeform'));
    assert.ok(notices.includes('https://github.com/skillbert/rsmv/tree/'));
    for (const name of ['array-timsort', 'comment-json', 'esprima', 'three', 'seek-bzip', 'lzma']) {
      const file = name === 'esprima' ? 'LICENSE.BSD' : 'LICENSE';
      assert.ok(notices.includes(await readFile('node_modules/' + name + '/' + file, 'utf8')), name);
    }
  }
  const sw = await readFile('site/offline.js', 'utf8');
  assert.ok(sw.includes('launcher.webp'));
  assert.ok(sw.includes('license.txt') && sw.includes('notices.txt'));
});

test('bundled worker filters snapshots and searches without local storage or a server', async (t) => {
  const scope = new EventTarget();
  const row = {
    environment: 'live',
    language: 'en',
    game: 'runescape',
    builds: [{ major: 952 }],
    indexes: 60,
    valid_indexes: 60,
    timestamp: '2026-12-11T00:00:00Z',
    id: 2798,
  };
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, 'https://archive.openrs2.org/caches.json');
    const osrs = { ...row, id: 2796, game: 'oldschool', builds: [{ major: 243 }] };
    return Response.json([
      { ...osrs, id: 1, builds: [{ major: 229 }] },
      osrs,
      row,
      { ...row, id: 2, valid_indexes: 40 },
    ]);
  });
  globalThis.self = scope;
  t.after(() => delete globalThis.self);
  await import('../site/cache.js');
  const request = (endpoint, params = {}) =>
    new Promise((resolve) => {
      scope.postMessage = ({ result, error }) => resolve(error || result);
      scope.dispatchEvent(new MessageEvent('message', { data: { id: 1, endpoint, params } }));
    });
  assert.deepEqual(await request('sources'), {
    hasLocal: false,
    list: [
      { id: 2798, date: '2026-12-11', build: 952 },
      { id: 2796, date: '2026-12-11', build: 243, oldschool: true },
    ],
  });
  const osrs = { kind: 'npc', source: '2796' };
  assert.equal((await request('search', osrs))[0].id, 239);
  assert.match(await request('poses', { ...osrs, kind: 'item', id: 239 }), /NPC bodies/);
  assert.match(await request('model', { ...osrs, kind: 'player' }), /RS3 only/);
  const args = { kind: 'npc', source: '2798' };
  assert.equal((await request('search', args))[0].id, 50);
  assert.deepEqual(await request('search', { ...args, q: '5917' }), [{ id: 5917, name: 'NPC #5917' }]);
  assert.match(await request('search', { ...args, source: 'local' }), /Select a cache/);
  assert.match(await request('pose', { ...args, id: 50, sequence: 17778, percent: 101 }), /Invalid pose/);
  const avatar = { kind: 'player', id: 'avatar', source: '2798' };
  assert.match(await request('model', { ...avatar, name: 'Demo' }), /Paste a player appearance/);
  assert.match(await request('model', { ...avatar, appearance: '<html>missing</html>' }), /plain text/);
  assert.match(await request('model', { ...avatar, appearance: 'AAFSjg' }), /complete player/);
  assert.match(
    await request('model', { ...avatar, appearance: Buffer.alloc(64, 255).toString('base64') }),
    /Invalid appearance/,
  );
  assert.equal(fetch.mock.callCount(), 1);
});
