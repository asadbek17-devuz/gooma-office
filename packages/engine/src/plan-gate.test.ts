import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultTeam, type PlanProposal, type ScopedEvent } from '@gooma/shared';
import { createEngineInternal } from './engine.js';
import { normalizeStack, normalizeArchitecture } from './architect.js';
import { keepTech, setTechSection } from './memory.js';

const URL = process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test';
const REQ = "Onlayn do'kon: mahsulotlar katalogi, savat, Click to'lov, buyurtmalar API va baza";
type Prop = PlanProposal & { projectId: string };

async function setup(auto = false) {
  const evs: ScopedEvent[] = [];
  const eng = await createEngineInternal({ databaseUrl: URL, dryRun: true, planGate: true, onEvent: (e) => evs.push(e) });
  const path = mkdtempSync(join(tmpdir(), 'gooma-gate-'));
  const name = `gate-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  await eng.send({ type: 'project.create', name, path, team: defaultTeam() });
  const p = (await eng.listProjects()).find((x) => x.name === name)!;
  if (auto) await eng.send({ type: 'settings.update', projectId: p.id, autoApprovePlan: true });
  await eng.send({ type: 'project.open', projectId: p.id });
  await eng.send({ type: 'user.prompt', projectId: p.id, text: REQ });
  await eng.send({ type: 'user.prompt', projectId: p.id, text: 'boshla' });
  await eng.idle();
  const proposals = () => evs.filter((e) => e.type === 'plan.proposal') as unknown as Prop[];
  return { eng, evs, p, path, proposals };
}

describe('Reja tasdiqlash', () => {
  it('tasdiqlanmaguncha dev vazifa boshlanmaydi; approve LOYIHA.md ga yozadi va ishga tushiradi', async () => {
    const { eng, p, path, proposals, evs } = await setup();
    try {
      expect(proposals().length).toBe(1);
      const pr = proposals()[0];
      expect(pr.stack.frontend?.alternatives.length).toBeGreaterThan(1);
      expect(pr.modules.length).toBeGreaterThan(2); expect(pr.totalMin).toBeGreaterThan(0); expect(pr.canApprove).toBe(true);
      const tasks = await eng.db.listTasks(p.id);
      expect(tasks.length).toBeGreaterThan(0);
      expect(tasks.every((t) => t.status === 'queued')).toBe(true);
      expect(evs.some((e) => e.type === 'progress' && e.progress.phase === 'awaiting_approval') || (await eng.liveStatus()).find((s) => s.projectId === p.id)?.phase === 'awaiting_approval').toBe(true);
      await eng.send({ type: 'plan.approve', projectId: p.id });
      await eng.idle();
      expect((await eng.db.listTasks(p.id)).some((t) => t.status === 'done')).toBe(true);
      const md = readFileSync(join(path, 'docs', 'LOYIHA.md'), 'utf8');
      expect(md).toContain('## Texnologiyalar (tasdiqlangan)');
      expect(md).toContain(`- Baza: ${pr.stack.database!.choice}`);
      expect(evs.some((e) => e.type === 'plan.resolved' && e.outcome === 'approved')).toBe(true);
    } finally { await eng.shutdown(); }
  }, 60_000);

  it('revise: faqat boshlanmagan vazifalar almashadi, yangi taklif; stack o\'zgarishi revise bo\'ladi', async () => {
    const { eng, p, proposals, evs } = await setup();
    try {
      const before = (await eng.db.listTasks(p.id)).map((t) => t.id);
      await eng.send({ type: 'plan.revise', projectId: p.id, text: 'Admin panel qo\'sh' });
      await eng.idle();
      expect(proposals().length).toBe(2);
      const after = await eng.db.listTasks(p.id);
      expect(after.some((t) => before.includes(t.id))).toBe(false);
      expect(after.every((t) => t.status === 'queued')).toBe(true);
      expect(proposals()[1].modules.some((m) => /Admin panel/.test(m.name))).toBe(true);
      expect(evs.filter((e) => e.type === 'task.removed').length).toBe(before.length);
      // dropdown orqali baza almashtirildi -> approve revise'ga aylanadi
      const st = proposals()[1].stack;
      await eng.send({ type: 'plan.approve', projectId: p.id, stack: { ...st, database: { ...st.database!, choice: 'SQLite' } } });
      await eng.idle();
      expect(proposals().length).toBe(3);
      expect(proposals()[2].stack.database?.choice).toBe('SQLite');
      expect((await eng.db.listTasks(p.id)).every((t) => t.status === 'queued')).toBe(true);
      expect(evs.some((e) => e.type === 'feed' && /Bazani SQLite ga almashtir/.test(e.text))).toBe(true);
    } finally { await eng.shutdown(); }
  }, 60_000);

  it('cancel: vazifalar tozalanadi, hech narsa ishlamaydi', async () => {
    const { eng, p, proposals } = await setup();
    try {
      await eng.send({ type: 'plan.cancel', projectId: p.id });
      await eng.idle();
      expect(proposals().length).toBe(1);
      expect(await eng.db.listTasks(p.id)).toHaveLength(0);
      expect(await eng.db.listModules(p.id)).toHaveLength(0);
    } finally { await eng.shutdown(); }
  }, 60_000);

  it('autoApprovePlan: darvoza o\'tkazib yuboriladi', async () => {
    const { eng, p, path, proposals } = await setup(true);
    try {
      await eng.idle();
      expect(proposals().length).toBe(0);
      expect((await eng.db.listTasks(p.id)).some((t) => t.status === 'done')).toBe(true);
      expect(readFileSync(join(path, 'docs', 'LOYIHA.md'), 'utf8')).toContain('## Texnologiyalar (tasdiqlangan)');
    } finally { await eng.shutdown(); }
  }, 60_000);
});

describe('Reja tasdigi saqlanadi', () => {
  it('dvigatel qayta ishga tushsa: darvoza yopiq, taklif qayta yuboriladi, approve ishlaydi', async () => {
    const a = await setup();
    const pid = a.p.id; const name = a.p.name;
    expect(a.proposals().length).toBe(1);
    await a.eng.shutdown();
    const evs: ScopedEvent[] = [];
    const eng = await createEngineInternal({ databaseUrl: URL, dryRun: true, planGate: true, onEvent: (e) => evs.push(e) });
    try {
      expect((await eng.listProjects()).some((x) => x.name === name)).toBe(true);
      await eng.send({ type: 'project.open', projectId: pid });
      await eng.idle();
      expect(evs.some((e) => e.type === 'plan.proposal')).toBe(true);
      expect((await eng.db.listTasks(pid)).every((t) => t.status === 'queued')).toBe(true);
      expect((await eng.liveStatus()).find((s) => s.projectId === pid)?.phase).toBe('awaiting_approval');
      await eng.send({ type: 'plan.approve', projectId: pid });
      await eng.idle();
      expect((await eng.db.listTasks(pid)).some((t) => t.status === 'done')).toBe(true);
      expect(await eng.db.getPendingPlan(pid)).toBeUndefined();
    } finally { await eng.shutdown(); }
  }, 60_000);
});

describe('stack yordamchilari', () => {
  it('normalizeStack: yo\'q bo\'lsa standart, bor bo\'lsa tozalanadi', () => {
    const d = normalizeStack(undefined, { frontend: 1, backend: 1 }, REQ);
    expect(d.frontend?.choice).toBeTruthy(); expect(d.database?.alternatives.length).toBeGreaterThanOrEqual(2);
    const s = normalizeStack({ database: { choice: 'SQLite', alternatives: ['SQLite', 'PostgreSQL', 5] } }, { frontend: 1 }, 'kalkulyator sahifa');
    expect(s.database?.alternatives).not.toContain('SQLite'); expect(s.database?.alternatives).toContain('PostgreSQL');
    expect(normalizeArchitecture({ modules: [] }, { frontend: 1 })).toEqual([]);
  });
  it('LOYIHA.md bo\'limi almashtiriladi va kotiba qayta yozganda saqlanadi', () => {
    const st = { frontend: { choice: 'Vue', alternatives: [] } };
    const a = setTechSection('# X\n\n## Maqsad\nq\n', st);
    const b = setTechSection(a, { frontend: { choice: 'Svelte', alternatives: [] } });
    expect(b).toContain('- Frontend: Svelte'); expect(b).not.toContain('Vue'); expect(b.match(/Texnologiyalar/g)).toHaveLength(1);
    expect(keepTech(b, '# X\n\n## Maqsad\nyangi\n')).toContain('- Frontend: Svelte');
  });
});
