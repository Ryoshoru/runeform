import { letterOutlines } from './scripts/lettering.mjs';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { mkdir, copyFile, rm, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const pages = process.argv.includes('--pages');
const outdir = pages ? 'site' : 'dist';
if (pages) await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const packages = new Set(['@fontsource-variable/inter', '@fontsource/jersey-10', 'manifold-3d']);
async function bundle(options) {
  const { metafile } = await build({ ...options, metafile: true });
  for (const output of Object.values(metafile.outputs)) {
    for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
      if (!bytesInOutput) continue;
      const module = file.split('node_modules/').at(-1);
      if (module === file) continue;
      if (
        /^alt1cache\/src\/(?:3d\/(?:modeltothree|classicmap|meshes\/rt[25]model)\.ts|rs3shaders\/|libs\/(?:proctexes\.js|bzip2))/.test(
          module,
        )
      )
        throw Error('Unexpected legacy viewer code in ' + output.entryPoint + ' — ' + file);
      packages.add(
        module
          .split('/')
          .slice(0, module.startsWith('@') ? 2 : 1)
          .join('/'),
      );
    }
  }
}

const decoder = {
  plugins: [
    {
      name: 'runeform-cache',
      setup(ctx) {
        ctx.onResolve({ filter: /^\.\/compression$/ }, ({ importer }) => {
          if (importer === resolve('node_modules/alt1cache/src/cache/legacycache.ts'))
            return { path: resolve('src/compression.js') };
        });
      },
    },
  ],
  bundle: true,
  loader: { '.json': 'text', '.jsonc': 'text', '.glsl': 'text', '.c': 'text' },
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true } },
};
if (!pages)
  await bundle({
    ...decoder,
    entryPoints: ['src/server.js'],
    outfile: 'dist/server.cjs',
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    define: { __non_webpack_require__: 'require' },
    external: ['sharp', 'lzma-native', 'sqlite3', 'canvas', 'electron'],
  });
else
  await bundle({
    ...decoder,
    entryPoints: ['browser/cache.js'],
    outdir,
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    alias: { pngjs: 'pngjs/browser.js', zlib: resolve('browser/zlib.js') },
    inject: ['browser/globals.js'],
    external: ['sharp'],
    minify: true,
  });
await bundle({
  entryPoints: ['ui/app.js', 'ui/work.js', 'ui/wallWorker.js'],
  bundle: true,
  format: 'esm',
  external: ['node:module'],
  target: 'es2022',
  define: { __PAGES__: String(pages), __LETTER_GLYPHS__: JSON.stringify(letterOutlines()) },
  minify: pages,
  outdir,
});
await Promise.all(['index.html', 'launcher.webp'].map((name) => copyFile('ui/' + name, outdir + '/' + name)));
// Keep the decorative frames self-contained in both offline builds.
let css = await readFile('ui/style.css', 'utf8');
for (const name of ['slab.svg', 'castle.svg', 'pillar.svg']) {
  const svg = await readFile('ui/' + name);
  css = css.replace('./' + name, 'data:image/svg+xml;base64,' + svg.toString('base64'));
}
await writeFile(outdir + '/style.css', css);
await copyFile(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  outdir + '/inter.woff2',
);
await copyFile(
  'node_modules/@fontsource/jersey-10/files/jersey-10-latin-400-normal.woff2',
  outdir + '/jersey.woff2',
);
await copyFile('node_modules/manifold-3d/manifold.wasm', outdir + '/manifold.wasm');

const { license, dependencies, version } = JSON.parse(await readFile('package.json', 'utf8'));
// Identify the actual running bundle, including private builds and offline copies.
const revision = process.env.GITHUB_SHA;
const fingerprint = createHash('sha256');
for (const file of ['app.js', 'work.js', 'wallWorker.js', 'style.css', 'index.html', pages ? 'cache.js' : 'server.cjs']) {
  fingerprint.update(await readFile(outdir + '/' + file));
}
const buildId = `${version}+${fingerprint.digest('hex').slice(0, 12)}${/^[a-f0-9]{40}$/.test(revision) ? '.' + revision.slice(0, 12) : ''}`;
const html = await readFile(outdir + '/index.html', 'utf8');
await writeFile(
  outdir + '/index.html',
  html.replace(
    '</head>',
    `<meta name="runeform-build" content="${buildId}"/></head>`,
  ),
);
const rsmvRef = dependencies.alt1cache.split('/').pop();
const source = 'https://github.com/Ryoshoru/runeform';
const notices = [
  [
    'Runeform — Copyright (C) 2026 Runeform contributors',
    'Original Runeform code: ' + license + '. See license.txt. No warranty.',
    'Source and build instructions: ' + source + (/^[a-f0-9]{40}$/.test(revision) ? '/tree/' + revision : ''),
    'Game assets and third-party software retain their own terms.',
    'RuneScape and Old School game icons from the Jagex Launcher © Jagex Ltd.',
  ].join('\n'),
];
for (const name of [...packages].sort()) {
  const dir = 'node_modules/' + name + '/';
  const info = JSON.parse(await readFile(dir + 'package.json', 'utf8'));
  if (name === 'alt1cache') {
    notices.push(
      [
        'RSMV (alt1cache) by Skillbert and contributors',
        'https://github.com/skillbert/rsmv/tree/' + rsmvRef,
        'Upstream package metadata: ' + info.license + '. Licence clarification pending.',
        'https://github.com/skillbert/rsmv/issues/18',
        'Runeform bundles selected decoder and animation modules and supplies its own bzip2 adapter.',
      ].join('\n'),
    );
    continue;
  }
  if (name === '@abextm/cache2') {
    const bzip = (await readFile(dir + 'src/bz2.ts', 'utf8')).split('*/')[0].slice(2);
    notices.push(
      name +
        ' ' +
        info.version +
        ' · https://github.com/abextm/cache2\n\n' +
        (await readFile('docs/cache2.LICENSE', 'utf8')) +
        bzip,
    );
    continue;
  }
  const file =
    name === 'tslib'
      ? 'LICENSE.txt'
      : name === 'base64-arraybuffer-es6'
        ? 'LICENSE-MIT.txt'
        : name === 'esprima'
          ? 'LICENSE.BSD'
          : name === 'autobind-decorator'
            ? 'LICENCE'
            : 'LICENSE';
  notices.push(name + ' ' + info.version + '\n\n' + (await readFile(dir + file, 'utf8')));
}
await writeFile(outdir + '/notices.txt', notices.join('\n\n------------\n\n'));
await copyFile('LICENSE', outdir + '/license.txt');

if (pages) {
  const { PNG } = await import('pngjs');
  const icons = [];
  // Rasterise the same hexagonal outline as the app header at install sizes.
  const strokes = [
    [
      [18, 2],
      [33, 11],
      [33, 28],
      [18, 37],
      [3, 28],
      [3, 11],
      [18, 2],
    ],
    [
      [3, 11],
      [18, 20],
      [18, 37],
    ],
    [
      [11, 7],
      [26, 16],
      [26, 33],
    ],
    [
      [18, 20],
      [33, 11],
    ],
    [
      [11, 16],
      [11, 24],
      [18, 28],
    ],
  ];
  for (const size of [192, 512]) {
    const png = new PNG({ width: size, height: size });
    for (let i = 0; i < size * size; i++) {
      const x = (((i % size) + 0.5) * 48) / size - 6,
        y = ((Math.floor(i / size) + 0.5) * 48) / size - 4;
      let d = 99;
      for (const path of strokes)
        for (let k = 1; k < path.length; k++) {
          const [u, v] = path[k - 1],
            a = path[k][0] - u,
            b = path[k][1] - v;
          const t = Math.max(0, Math.min(1, ((x - u) * a + (y - v) * b) / (a * a + b * b)));
          d = Math.min(d, Math.hypot(x - u - a * t, y - v - b * t));
        }
      const m = Math.max(0, Math.min(1, 0.5 + ((1.35 - d) * size) / 48));
      png.data.set([20 + 85 * m, 25 + 199 * m, 31 + 164 * m, 255], i * 4);
    }
    const src = 'icon-' + size + '.png';
    await writeFile(outdir + '/' + src, PNG.sync.write(png));
    icons.push({ src, sizes: size + 'x' + size, type: 'image/png' });
  }
  await writeFile(
    outdir + '/manifest.webmanifest',
    JSON.stringify({
      name: 'Runeform · RuneScape model exporter',
      short_name: 'Runeform',
      start_url: './',
      scope: './',
      display: 'standalone',
      background_color: '#14191f',
      theme_color: '#14191f',
      icons,
    }),
  );
  const index = await readFile(outdir + '/index.html', 'utf8');
  await writeFile(
    outdir + '/index.html',
    index.replace(
      '</head>',
      '<link rel="manifest" href="./manifest.webmanifest"/><link rel="icon" href="./icon-192.png"/><meta name="theme-color" content="#14191f"/></head>',
    ),
  );
  const files = [
    'app.js',
    'cache.js',
    'wallWorker.js',
    'work.js',
    'index.html',
    'style.css',
    'inter.woff2',
    'jersey.woff2',
    'launcher.webp',
    'notices.txt',
    'license.txt',
    'manifold.wasm',
    'manifest.webmanifest',
    ...icons.map((i) => i.src),
  ];
  const hash = createHash('sha256');
  for (const file of files) hash.update(await readFile(outdir + '/' + file));
  const service = await readFile('browser/offline.js', 'utf8');
  await writeFile(
    outdir + '/offline.js',
    service
      .replace('__HASH__', hash.update(service).digest('hex').slice(0, 16))
      .replace('__BUILD__', buildId)
      .replace('__FILES__', JSON.stringify(files)),
  );
}
