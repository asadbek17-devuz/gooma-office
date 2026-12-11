import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const alias = {};
const EXTERNAL = ['electron', 'better-sqlite3', 'pg-native', 'cpu-features', 'fsevents'];

export async function buildMain() {
  await esbuild({
    entryPoints: [path.join(root, 'src/main/index.ts')],
    outfile: path.join(root, 'out/main/index.js'),
    bundle: true, platform: 'node', format: 'esm', target: 'node22', sourcemap: true,
    external: EXTERNAL, alias, tsconfigRaw: '{}',
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  });
  await esbuild({
    entryPoints: [path.join(root, 'src/preload/index.ts')],
    outfile: path.join(root, 'out/preload/index.cjs'),
    bundle: true, platform: 'node', format: 'cjs', target: 'node22', sourcemap: true,
    external: ['electron'],
  });
}

export const rendererConfig = {
  root: path.join(root, 'src/renderer'),
  base: './',
  plugins: [react()],
  resolve: { alias },
};

export async function buildAll() {
  await buildMain();
  await viteBuild({
    ...rendererConfig,
    configFile: false,
    build: { outDir: path.join(root, 'out/renderer'), emptyOutDir: true, target: 'chrome140' },
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildAll().then(() => console.log('gooma: build tayyor -> out/'), (e) => { console.error(e); process.exit(1); });
}
