// Haqiqiy claude bilan kichik sinov (limit sarflaydi!). Ishga tushirish:
// pnpm --filter @gooma/engine exec tsx src/real-smoke.ts <papka> "<vazifa>"
import { writeFileSync, appendFileSync } from 'node:fs';
import { createEngineInternal } from './engine.js';

const [path, ...rest] = process.argv.slice(2);
const text = rest.join(' ') || 'oddiy todo sahifa qil';
const log = '/tmp/claude-1000/s/890749941046/scratchpad/real-smoke.jsonl';
writeFileSync(log, '');
const t0 = Date.now();
const engine = await createEngineInternal({
  dryRun: false, maxParallel: 2, choiceTimeoutMs: 3000,
  onEvent: (e) => {
    appendFileSync(log, JSON.stringify({ t: Math.round((Date.now() - t0) / 1000), ...e }) + '\n');
    if (e.type === 'feed' || e.type === 'error') console.log(`[${Math.round((Date.now() - t0) / 1000)}s] ${e.type === 'feed' ? e.who + ': ' + e.text : 'XATO: ' + e.message}`);
  },
  onApproval: async (r) => { console.log('TASDIQ SO‘RALDI (rad etildi):', r.action); return false; },
});
const p = await engine.db.createProject({
  name: 'gooma-sinov', path, saverMode: 'saver', reportInterval: 'on_task_done',
  team: { pm: 1, architect: 1, frontend: 1, tester: 1, backend: 0, integration: 0, mobile: 0, designer: 0, server: 0, security: 0, secretary: 0, saver: 1 },
});
await engine.send({ type: 'project.open', projectId: p.id });
await engine.send({ type: 'user.prompt', projectId: p.id, text });
await engine.idle();
console.log(`TUGADI: ${Math.round((Date.now() - t0) / 1000)}s`);
await engine.shutdown();
