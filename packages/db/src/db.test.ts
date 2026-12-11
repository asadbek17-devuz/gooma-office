import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from './index.js';

let db: Db;
beforeAll(async () => { db = await createDb(process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test'); });
afterAll(async () => { await db.close(); });

describe('db', () => {
  it('migratsiya idempotent', async () => {
    const { migrate } = await import('./index.js');
    await migrate(db.pool); await migrate(db.pool);
  });
  it('loyiha, agent, vazifa, feed, hisobot, usage', async () => {
    const p = await db.createProject({ name: 't', path: '/tmp/t', team: { frontend: 2 } });
    expect((await db.getProject(p.id))?.team.frontend).toBe(2);
    expect((await db.updateProject(p.id, { saverMode: 'saver' }))?.saverMode).toBe('saver');
    await db.upsertAgent({ projectId: p.id, id: 'frontend-1', role: 'frontend', name: 'FE-1', sessionId: 's1' });
    const a = await db.upsertAgent({ projectId: p.id, id: 'frontend-1', role: 'frontend', name: 'FE-1', memoryOffset: 50 });
    expect(a.sessionId).toBe('s1'); expect(a.memoryOffset).toBe(50);
    const t1 = await db.createTask({ projectId: p.id, title: 'a', role: 'frontend', prompt: 'x' });
    const t2 = await db.createTask({ projectId: p.id, title: 'b', role: 'tester', prompt: 'y', dependsOn: [t1.id] });
    expect(t2.dependsOn).toEqual([t1.id]);
    const u = await db.updateTask(t1.id, { status: 'done', progress: 100, output: 'ok' });
    expect(u?.status).toBe('done'); expect(await db.getTaskOutput(t1.id)).toBe('ok');
    expect((await db.listTasks(p.id, 'queued')).length).toBe(1);
    await db.appendFeed(p.id, 'FE-1', 'salom');
    expect((await db.listFeed(p.id))[0].text).toBe('salom');
    await db.saveReport({ id: 'r1' + p.id, projectId: p.id, at: new Date().toISOString(), summary: ['a'], needsFromUser: [], markdownPath: 'docs/reports/x.md' });
    expect((await db.listReports(p.id)).length).toBe(1);
    await db.addUsage(p.id, { inputTokens: 10, savedTokens: 5 });
    const us = await db.addUsage(p.id, { inputTokens: 5 });
    expect(us.inputTokens).toBe(15); expect(us.savedTokens).toBe(5);
    await db.deleteProject(p.id);
    expect(await db.getProject(p.id)).toBeUndefined();
  });
});
