import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db, type FieldCipher } from './index.js';

const URL = process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test';
export function testCipher(): FieldCipher {
  const key = randomBytes(32);
  return {
    encrypt(s) { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); const ct = Buffer.concat([c.update(s, 'utf8'), c.final()]); return 'v1:' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64'); },
    decrypt(s) { const b = Buffer.from(s.slice(3), 'base64'); const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); },
  };
}

describe('ko\'p foydalanuvchi va shifrlash', () => {
  let a: Db, b: Db, legacy: Db; const ids: string[] = [];
  beforeAll(async () => {
    a = await createDb({ url: URL, ownerId: randomUUID(), cipher: testCipher() });
    b = await createDb({ url: URL, ownerId: randomUUID(), cipher: testCipher() });
    legacy = await createDb(URL);
  });
  afterAll(async () => { for (const id of ids) await a.deleteProject(id); await a.close(); await b.close(); await legacy.close(); });

  it('B egasi A loyihasini ko\'ra olmaydi, o\'zgartira olmaydi', async () => {
    const p = await a.createProject({ name: 'maxfiy', path: '/tmp/a', team: {} }); ids.push(p.id);
    const t = await a.createTask({ projectId: p.id, title: 't', role: 'backend', prompt: 'SIR-PROMPT' });
    expect(await b.getProject(p.id)).toBeUndefined();
    expect((await b.listProjects()).find((x) => x.id === p.id)).toBeUndefined();
    expect((await legacy.listProjects()).find((x) => x.id === p.id)).toBeUndefined();
    expect(await b.getTask(t.id)).toBeUndefined();
    expect(await b.listTasks(p.id)).toEqual([]);
    expect(await b.updateTask(t.id, { status: 'done' })).toBeUndefined();
    expect(await b.updateProject(p.id, { name: 'hack' })).toBeUndefined();
    await expect(b.createTask({ projectId: p.id, title: 'x', role: 'backend', prompt: 'x' })).rejects.toThrow();
    await expect(b.appendFeed(p.id, 'x', 'x')).rejects.toThrow();
    await b.deleteProject(p.id);
    expect((await a.getProject(p.id))?.name).toBe('maxfiy');
    expect((await a.getTask(t.id))?.status).toBe('queued');
  });

  it('maydonlar bazada shifrlangan, o\'qishda ochiladi', async () => {
    const p = await a.createProject({ name: 'enc', path: '/tmp/e', team: {} }); ids.push(p.id);
    const t = await a.createTask({ projectId: p.id, title: 't', role: 'backend', prompt: 'SIR-PROMPT' });
    await a.updateTask(t.id, { output: 'SIR-OUTPUT', status: 'done' });
    await a.appendFeed(p.id, 'PM', 'SIR-FEED');
    await a.saveReport({ id: 'r' + p.id, projectId: p.id, at: new Date().toISOString(), summary: ['SIR-SUM', 'ikkinchi'], needsFromUser: ['SIR-NEED'], markdownPath: 'docs/reports/x.md' });
    const raw = async (sql: string) => JSON.stringify((await a.pool.query(sql, [p.id])).rows);
    for (const [sql, secret] of [
      ['select prompt, output from tasks where project_id=$1', 'SIR-'], ['select text from events where project_id=$1', 'SIR-FEED'],
      ['select summary, needs_from_user from reports where project_id=$1', 'SIR-'],
    ]) { const r = await raw(sql); expect(r).toContain('v1:'); expect(r).not.toContain(secret); }
    expect((await a.pool.query('select prompt from tasks where project_id=$1', [p.id])).rows[0].prompt.startsWith('v1:')).toBe(true);
    expect((await a.getTask(t.id))?.prompt).toBe('SIR-PROMPT');
    expect(await a.getTaskOutput(t.id)).toBe('SIR-OUTPUT');
    expect((await a.listFeed(p.id))[0].text).toBe('SIR-FEED');
    const [r] = await a.listReports(p.id);
    expect(r.summary).toEqual(['SIR-SUM', 'ikkinchi']); expect(r.needsFromUser).toEqual(['SIR-NEED']);
  });

  it('shifrsiz (dev) qatorlar va aralash ma\'lumot', async () => {
    const p = await legacy.createProject({ name: 'dev', path: '/tmp/d', team: {} });
    const t = await legacy.createTask({ projectId: p.id, title: 't', role: 'backend', prompt: 'ochiq' });
    expect((await legacy.pool.query('select prompt, enc from tasks where id=$1', [t.id])).rows[0]).toEqual({ prompt: 'ochiq', enc: 0 });
    expect((await legacy.getTask(t.id))?.prompt).toBe('ochiq');
    await legacy.deleteProject(p.id);
  });
});
