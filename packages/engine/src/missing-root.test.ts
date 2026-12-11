import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultTeam, type ScopedEvent } from '@gooma/shared';
import { createEngineInternal } from './engine.js';

const URL = process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test';

async function setup(onRun?: (path: string) => void) {
  const evs: ScopedEvent[] = [];
  const path = mkdtempSync(join(tmpdir(), 'gooma-miss-'));
  const eng = await createEngineInternal({ databaseUrl: URL, dryRun: true, planGate: false, rootCheckMs: 40, onEvent: (e) => evs.push(e), onRun: onRun ? () => onRun(path) : undefined });
  const name = `miss-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  await eng.send({ type: 'project.create', name, path, team: defaultTeam() });
  const p = (await eng.listProjects()).find((x) => x.name === name)!;
  return { eng, evs, p, path };
}

describe('loyiha papkasi yo\'qolsa', () => {
  it('loyiha to\'xtaydi, vazifalar queued, papka qayta yaratilmaydi, hodisa chiqadi', async () => {
    let fired = false;
    const ctl = { path: '' };
    const { eng, evs, p, path } = await setup((root) => { if (!fired) { fired = true; rmSync(root, { recursive: true, force: true }); } });
    ctl.path = path;
    try {
      await eng.db.createTask({ projectId: p.id, title: 'Sahifa', role: 'frontend', prompt: 'x', dependsOn: [] });
      await eng.db.createTask({ projectId: p.id, title: 'API', role: 'backend', prompt: 'x', dependsOn: [] });
      await eng.send({ type: 'project.open', projectId: p.id });
      await eng.idle();
      await new Promise((r) => setTimeout(r, 200));
      expect(fired).toBe(true);
      expect(existsSync(path)).toBe(false);
      expect((await eng.db.listProjects()).find((x) => x.id === p.id)!.status).toBe('paused');
      const tasks = await eng.db.listTasks(p.id);
      expect(tasks.every((t) => t.status === 'queued')).toBe(true);
      expect(evs.some((e) => e.type === 'project.missing' && e.missing)).toBe(true);
      expect(evs.some((e) => e.type === 'feed' && e.text.includes('Loyiha papkasi topilmadi'))).toBe(true);
      expect((await eng.liveStatus()).find((s) => s.projectId === p.id)?.missing).toBe(true);
      // resume va kick papkani qayta yaratmaydi
      await eng.send({ type: 'project.resume', projectId: p.id });
      await eng.send({ type: 'project.open', projectId: p.id });
      await eng.idle();
      expect(existsSync(path)).toBe(false);
    } finally { await eng.shutdown(); }
  }, 30_000);

  it('30s tekshiruvi (qisqartirilgan): bo\'sh turgan loyiha ham to\'xtatiladi', async () => {
    const { eng, evs, p, path } = await setup();
    try {
      rmSync(path, { recursive: true, force: true });
      await new Promise((r) => setTimeout(r, 200));
      expect(evs.some((e) => e.type === 'project.missing' && e.projectId === p.id)).toBe(true);
      expect(existsSync(path)).toBe(false);
    } finally { await eng.shutdown(); }
  });

  it('project.delete: bazadan o\'chadi, fayllar qoladi', async () => {
    const { eng, evs, p, path } = await setup();
    try {
      writeFileSync(join(path, 'keep.txt'), 'x');
      await eng.db.createTask({ projectId: p.id, title: 'T', role: 'frontend', prompt: 'x', dependsOn: [] });
      await eng.send({ type: 'project.delete', projectId: p.id });
      expect((await eng.listProjects()).some((x) => x.id === p.id)).toBe(false);
      expect(await eng.db.getProject(p.id)).toBeUndefined();
      expect(existsSync(join(path, 'keep.txt'))).toBe(true);
      expect(evs.some((e) => e.type === 'project.removed' && e.projectId === p.id)).toBe(true);
    } finally { await eng.shutdown(); }
  });

  it('project.relocate: yangi papka mavjud bo\'lsa ishlaydi, yo\'q bo\'lsa rad etiladi', async () => {
    const { eng, evs, p, path } = await setup();
    try {
      rmSync(path, { recursive: true, force: true });
      await new Promise((r) => setTimeout(r, 200));
      const bad = join(tmpdir(), 'gooma-nope-' + Date.now());
      await eng.send({ type: 'project.relocate', projectId: p.id, path: bad });
      expect(existsSync(bad)).toBe(false);
      expect((await eng.liveStatus()).find((s) => s.projectId === p.id)?.missing).toBe(true);
      const fresh = mkdtempSync(join(tmpdir(), 'gooma-miss2-'));
      await eng.send({ type: 'project.relocate', projectId: p.id, path: fresh });
      expect((await eng.db.getProject(p.id))!.path).toBe(fresh);
      expect((await eng.liveStatus()).find((s) => s.projectId === p.id)?.missing).toBeFalsy();
      expect(evs.some((e) => e.type === 'project.missing' && !e.missing)).toBe(true);
      await eng.send({ type: 'project.resume', projectId: p.id });
      expect((await eng.db.getProject(p.id))!.status).toBe('running');
    } finally { await eng.shutdown(); }
  }, 30_000);
});
