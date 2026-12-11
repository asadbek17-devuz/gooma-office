import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultTeam } from '@gooma/shared';
import { createEngineInternal, type EngineInternal } from './engine.js';
import { fakeRunEnvs } from './fake-runner.js';

const URL = process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test';
// Sinov shifrlovchisi (AES-256-GCM; @gooma/auth Cipher bilan bir xil format).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
const key = randomBytes(32);
const cipher = {
  encrypt(s: string) { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); const ct = Buffer.concat([c.update(s, 'utf8'), c.final()]); return 'v1:' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64'); },
  decrypt(s: string) { const b = Buffer.from(s.slice(3), 'base64'); const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); },
};

describe('engine: egalik, shifrlash, claudeEnv', () => {
  let eA: EngineInternal, eB: EngineInternal; let pid: string;
  beforeAll(async () => {
    eA = await createEngineInternal({ databaseUrl: URL, dryRun: true, ownerId: randomUUID(), cipher, claudeEnv: { CLAUDE_CONFIG_DIR: '/tmp/userA/claude' }, onEvent: () => {} });
    eB = await createEngineInternal({ databaseUrl: URL, dryRun: true, ownerId: randomUUID(), cipher, onEvent: () => {} });
  });
  afterAll(async () => { await eA.db.deleteProject(pid); await eA.shutdown(); await eB.shutdown(); });

  it('A ishlaydi, B ko\'rmaydi, bazada shifrlangan, claudeEnv runnerga yetadi', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gooma-sec-'));
    pid = (await eA.db.createProject({ name: 'a', path: dir, team: { ...defaultTeam(), mobile: 0, designer: 0, architect: 0, frontend: 0 }, reportInterval: 'on_task_done' })).id;
    await eA.send({ type: 'project.open', projectId: pid });
    await eA.send({ type: 'user.prompt', projectId: pid, text: "api qil" });
    await eA.idle();
    const tasks = await eA.db.listTasks(pid);
    expect(tasks.length).toBeGreaterThan(0); expect(tasks.every((t) => t.status === 'done')).toBe(true);
    const raw = (await eA.db.pool.query('select prompt, output from tasks where project_id=$1', [pid])).rows;
    expect(raw.every((r) => r.prompt.startsWith('v1:') && r.output.startsWith('v1:'))).toBe(true);
    expect((await eA.db.getTaskOutput(tasks[0].id))).toContain('Bajarildi');
    const feedRaw = (await eA.db.pool.query('select text from events where project_id=$1', [pid])).rows;
    expect(feedRaw.length).toBeGreaterThan(0); expect(feedRaw.every((r) => r.text.startsWith('v1:'))).toBe(true);
    expect((await eB.listProjects()).some((p) => p.id === pid)).toBe(false);
    expect(await eB.db.listTasks(pid)).toEqual([]);
    expect(fakeRunEnvs.length).toBeGreaterThan(0);
    expect(fakeRunEnvs.every((e) => e.CLAUDE_CONFIG_DIR === '/tmp/userA/claude')).toBe(true);
  }, 30000);
});
