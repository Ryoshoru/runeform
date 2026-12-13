import { build } from 'esbuild';
import { mkdir, copyFile, rm, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const pages = process.argv.includes('--pages');
const outdir = pages ? 'site' : 'dist';
if (pages) await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const decoder = {
  bundle: true,
  loader: { '.json': 'text', '.jsonc': 'text', '.glsl': 'text', '.c': 'text' },
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true } },
};
if (!pages)
  await build({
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
  await build({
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
await build({
  entryPoints: ['ui/app.js', 'ui/work.js'],
  bundle: true,
  format: 'esm',
  external: ['node:module'],
  target: 'es2022',
  define: { __PAGES__: String(pages) },
  minify: pages,
  outdir,
});
await Promise.all(['index.html', 'style.css'].map((name) => copyFile('ui/' + name, outdir + '/' + name)));
await copyFile(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  outdir + '/inter.woff2',
);
await copyFile('node_modules/manifold-3d/manifold.wasm', outdir + '/manifold.wasm');

if (pages) {
  const notices = [
    'Runeform uses Skillbert’s RSMV (alt1cache). Its package metadata lists GPL-4.\nhttps://github.com/skillbert/rsmv/tree/a92b8920b9b9842adde78822646ecad1a6f4fc15',
  ];
  for (const name of [
    '@fontsource-variable/inter',
    'autobind-decorator',
    'base64-js',
    'buffer',
    'fflate',
    'ieee754',
    'lucide',
    'lzma',
    'manifold-3d',
    'pngjs',
    'seek-bzip',
    'three',
    'three-mesh-bvh',
  ]) {
    const dir = 'node_modules/' + name + '/';
    const file = name === 'autobind-decorator' ? 'LICENCE' : 'LICENSE';
    const { version } = JSON.parse(await readFile(dir + 'package.json', 'utf8'));
    notices.push(name + ' ' + version + '\n\n' + (await readFile(dir + file, 'utf8')));
  }
  await writeFile(outdir + '/notices.txt', notices.join('\n\n------------\n\n'));
}

if (pages) {
  const { createHash } = await import('node:crypto');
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
      name: 'Runeform · RS3 model exporter',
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
    'work.js',
    'index.html',
    'style.css',
    'inter.woff2',
    'notices.txt',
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
      .replace('__HASH__', hash.digest('hex').slice(0, 16))
      .replace('__FILES__', JSON.stringify(files)),
  );
}
