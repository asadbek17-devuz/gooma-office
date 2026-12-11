import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMain, rendererConfig } from './build.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const electronPath = createRequire(import.meta.url)('electron');

await buildMain();
const server = await createServer({ ...rendererConfig, configFile: false, server: { port: 5173 } });
await server.listen();
const url = server.resolvedUrls?.local[0] ?? 'http://localhost:5173/';

const child = spawn(electronPath, [root], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url, GOOMA_DRY_RUN: process.env.GOOMA_DRY_RUN ?? '1' },
});
const stop = async () => { await server.close(); process.exit(0); };
child.on('exit', stop);
process.on('SIGINT', () => { child.kill(); });
