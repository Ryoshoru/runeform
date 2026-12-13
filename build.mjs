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
