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
    expect((await db.updateProject(p.id, { saverMode: 'power' }))?.saverMode).toBe('power'); expect((await db.getProject(p.id))?.saverMode).toBe('power');
    expect((await db.createProject({ name: 'd', path: '/tmp/d', team: {} })).saverMode).toBe('balanced');
    await db.upsertAgent({ projectId: p.id, id: 'frontend-1', role: 'frontend', name: 'FE-1', sessionId: 's1' });
    const a = await db.upsertAgent({ projectId: p.id, id: 'frontend-1', role: 'frontend', name: 'FE-1', memoryOffset: 50 });
    expect(a.sessionId).toBe('s1'); expect(a.memoryOffset).toBe(50);
    const t1 = await db.createTask({ projectId: p.id, title: 'a', role: 'frontend', prompt: 'x' });
    const t2 = await db.createTask({ projectId: p.id, title: 'b', role: 'tester', prompt: 'y', dependsOn: [t1.id] });
    expect(t2.dependsOn).toEqual([t1.id]);
    const u = await db.updateTask(t1.id, { status: 'done', progress: 100, output: 'ok' });
    expect(u?.status).toBe('done'); expect(await db.getTaskOutput(t1.id)).toBe('ok');
    expect((await db.listTasks(p.id, 'queued')).length).toBe(1);
    const m1 = await db.createModule({ projectId: p.id, name: 'Katalog', ownerRole: 'frontend', layer: 'UI', estimateMin: 40, position: 0 });
    const m2 = await db.createModule({ projectId: p.id, name: 'Baza', ownerRole: 'backend', layer: 'Baza', estimateMin: 20, position: 1, dependsOn: [m1.id] });
    const tm = await db.createTask({ projectId: p.id, title: 'm', role: 'frontend', prompt: 'x', moduleId: m1.id, estimateMin: 15 });
    expect(tm.moduleId).toBe(m1.id); expect(tm.estimateMin).toBe(15);
    const um = await db.updateModule(m1.id, { status: 'in_progress', progress: 42.5, current: 'Yozmoqda: a.tsx', spentMin: 3 });
    expect(um).toMatchObject({ status: 'in_progress', progress: 42.5, current: 'Yozmoqda: a.tsx', spentMin: 3, estimateMin: 40 });
    expect((await db.updateModule(m1.id, { current: undefined }))?.current).toBeUndefined();
    const ms = await db.listModules(p.id);
    expect(ms.map((x) => x.name)).toEqual(['Katalog', 'Baza']); expect(ms[1].dependsOn).toEqual([m1.id]); expect(m2.remainingMin).toBe(20);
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
  it('sync sozlamalari: saqlash, qisman yangilash, o\'chirish', async () => {
    const p = await db.createProject({ name: 's', path: '/tmp/s', team: {} });
    expect(await db.getSyncSettings(p.id)).toEqual({});
    await db.setSyncSettings(p.id, { remoteUrl: 'git@github.com:a/b.git', branch: 'main', autoPush: false });
    const n = await db.setSyncSettings(p.id, { autoPush: true, me: { name: 'Ali', github: 'ali' } });
    expect(n).toMatchObject({ remoteUrl: 'git@github.com:a/b.git', autoPush: true, me: { github: 'ali' } });
    expect((await db.setSyncSettings(p.id, { remoteUrl: '' })).remoteUrl).toBeUndefined();
    await db.deleteProject(p.id);
  });
});
