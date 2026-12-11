import { createServer } from 'vite';
import { rendererConfig } from './build.mjs';
const s = await createServer({ ...rendererConfig, configFile: false, server: { port: 5199 } });
await s.listen(); console.log('up'); 
