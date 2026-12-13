import { build } from 'esbuild';
import { mkdir, copyFile } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
await build({
  entryPoints: ['src/server.js'],
  outfile: 'dist/server.cjs',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  loader: { '.json': 'text', '.jsonc': 'text', '.glsl': 'text', '.c': 'text' },
  define: { __non_webpack_require__: 'require' },
  external: ['sharp', 'lzma-native', 'sqlite3', 'canvas', 'electron'],
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true } },
});
await build({
  entryPoints: ['ui/app.js', 'ui/work.js'],
  bundle: true,
  format: 'esm',
  external: ['node:module'],
  target: 'es2022',
  outdir: 'dist',
});
await Promise.all(['index.html', 'style.css'].map((name) => copyFile('ui/' + name, 'dist/' + name)));
await copyFile(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'dist/inter.woff2',
);

await copyFile('node_modules/manifold-3d/manifold.wasm', 'dist/manifold.wasm');
