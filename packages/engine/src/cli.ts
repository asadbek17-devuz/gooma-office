import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultTeam } from '@gooma/shared';
import { createEngineInternal } from './engine.js';

// pnpm --filter @gooma/engine cli -- --dry-run [--path <papka>] "online do'kon qil"
const argv = process.argv.slice(2).filter((a) => a !== '--');
const dryRun = argv.includes('--dry-run');
const pi = argv.indexOf('--path');
const path = pi >= 0 ? argv[pi + 1] : mkdtempSync(join(tmpdir(), 'gooma-cli-'));
const text = argv.filter((a, i) => !a.startsWith('--') && i !== pi + 1).join(' ') || "online do'kon qil";

const engine = await createEngineInternal({
  dryRun, databaseUrl: process.env.GOOMA_DATABASE_URL,
  onEvent: (e) => console.log(JSON.stringify(e)),
  onApproval: async (r) => { console.log(JSON.stringify({ approval: r })); return false; },
});
const p = await engine.db.createProject({ name: 'cli-demo', path, team: { ...defaultTeam(), mobile: 0, designer: 0 }, reportInterval: 'on_task_done' });
await engine.send({ type: 'project.open', projectId: p.id });
await engine.send({ type: 'user.prompt', projectId: p.id, text });
await engine.idle();
await engine.db.deleteProject(p.id);
await engine.shutdown();
