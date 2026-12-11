import { mkdtempSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLES, defaultTeam, modelForMode, parseModelMode, type OfficeEvent, type RoleId, type ScopedEvent } from '@gooma/shared';
import { normalizeArchitecture } from './architect.js';
import { buildArgs, parseLine } from './claude-runner.js';
import { createEngineInternal, type EngineInternal } from './engine.js';
import { extractJson, normalizePlan } from './pm.js';
import { Speed, etaMinutes } from './progress.js';
import { LoopGuard, Saver } from './saver.js';
import { mapRunEvent } from './events.js';

const URL = process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test';

describe('refreshLimits', () => {
  it('dryRun: limits emit, dedupe va 2 daqiqalik oraliq', async () => {
    const evs: ScopedEvent[] = [];
    const eng = await createEngineInternal({ databaseUrl: URL, dryRun: true, onEvent: (e) => evs.push(e) });
    try {
      const [a, b] = await Promise.all([eng.refreshLimits(), eng.refreshLimits()]);
      expect(a?.fiveHour).toBeDefined(); expect(b).toBe(a);
      expect(evs.some((e) => e.type === 'limits')).toBe(true);
      const n = evs.length; const c = await eng.refreshLimits();
      expect(c).toBe(a); expect(evs.length).toBe(n);
      expect(buildArgs({ prompt: 'ok', cwd: '/', model: 'haiku', systemPrompt: '', permission: 'observe', role: 'pm', purpose: 'limits' })).toContain('--max-turns');
    } finally { await eng.shutdown(); }
  });
});

describe('limitlar, ETA, reja hajmi', () => {
  it('parseLine: rate_limit_event', () => {
    const line = '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","resetsAt":1796983200,"rateLimitType":"five_hour","unifiedWindows":{"five_hour":{"utilization":0.55,"resetsAt":1796983200,"status":"allowed"},"seven_day":{"utilization":0.44,"resetsAt":1797422400,"status":"allowed"}}}}';
    const [ev] = parseLine(line);
    expect(ev.kind).toBe('limits');
    if (ev.kind === 'limits') { expect(ev.limits.fiveHour).toEqual({ utilization: 0.55, resetsAt: 1796983200, status: 'allowed' }); expect(ev.limits.sevenDay?.utilization).toBe(0.44); expect(ev.limits.status).toBe('allowed'); }
  });
  it('Speed: boshlang\'ich 0.08, o\'rganadi va qisqartiriladi', () => {
    const s = new Speed(); expect(s.factor).toBe(0.08);
    for (let i = 0; i < 20; i++) s.learn(4.5, 84);
    expect(s.factor).toBeGreaterThan(0.04); expect(s.factor).toBeLessThan(0.07);
    for (let i = 0; i < 50; i++) s.learn(0, 10); expect(s.factor).toBeGreaterThanOrEqual(0.02);
    for (let i = 0; i < 50; i++) s.learn(1000, 10); expect(s.factor).toBeLessThanOrEqual(1.5);
  });
  it('etaMinutes: parallellik, zanjir, 12 soat chegarasi', () => {
    const mk = (id: string, remaining: number, dependsOn: string[] = []) => ({ id, remaining, dependsOn });
    expect(etaMinutes([], 0.08, 4)).toBe(0);
    expect(etaMinutes([mk('a', 100), mk('b', 100), mk('c', 100), mk('d', 100)], 0.1, 4)).toBe(10);
    expect(etaMinutes([mk('a', 100), mk('b', 100, ['a']), mk('c', 100, ['b'])], 0.1, 3)).toBe(30);
    expect(etaMinutes([mk('a', 100000)], 1, 1)).toBe(720);
  });
  it('normalizeArchitecture: modulga <=6, jami <=30, oddiy so\'rovda backend tashlanadi', () => {
    const tasks = (n: number, role = 'frontend') => Array.from({ length: n }, (_, i) => ({ title: `t${i}`, role, prompt: 'p', estimateMin: 5 }));
    const raw = { modules: Array.from({ length: 8 }, (_, i) => ({ name: `m${i}`, layer: 'UI', ownerRole: 'frontend', tasks: tasks(10) })) };
    const mods = normalizeArchitecture(raw, { frontend: 2, backend: 1 });
    expect(mods.every((m) => m.tasks.length <= 6)).toBe(true);
    expect(mods.reduce((a, m) => a + m.tasks.length, 0)).toBe(30);
    const raw2 = { modules: [{ name: 'UI', layer: 'UI', tasks: [...tasks(2), ...tasks(2, 'backend'), ...tasks(1, 'server')] }] };
    const simple = normalizeArchitecture(raw2, { frontend: 1, backend: 1, server: 1 }, 'oddiy kalkulyator sahifa qil');
    expect(simple[0].tasks.map((t) => t.role)).toEqual(['frontend', 'frontend']);
    expect(normalizeArchitecture(raw2, { frontend: 1, backend: 1, server: 1 }, 'kalkulyator va backend api')[0].tasks.length).toBe(5);
  });
});

describe('birliklar', () => {
  it('extractJson: qo\'rg\'on va ortiqcha matn', () => {
    expect(extractJson('Mana:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('oldin {"a":{"b":"}"}} keyin')).toEqual({ a: { b: '}' } });
    expect(extractJson('hech narsa')).toBeUndefined();
  });
  it('normalizePlan: noto\'g\'ri dependsOn va rollar', () => {
    const p = normalizePlan({ tasks: [{ title: 'a', role: 'xyz', prompt: 'p', dependsOn: [5] }, { title: 'b', role: 'frontend', prompt: 'q', dependsOn: [0, 1] }] }, { backend: 1, frontend: 1 });
    expect(p.tasks[0].role).toBe('backend'); expect(p.tasks[0].dependsOn).toEqual([]); expect(p.tasks[1].dependsOn).toEqual([0]);
  });
  it('buildArgs: ruxsat rejimlari', () => {
    const base = { prompt: 'x', cwd: '/', model: 'sonnet' as const, systemPrompt: 's', role: 'backend' as const, purpose: 'task' as const };
    const o = buildArgs({ ...base, permission: 'observe' });
    expect(o).toContain('plan'); expect(o).not.toContain('--disallowedTools');
    const w = buildArgs({ ...base, permission: 'worker', sessionId: 'abc' });
    expect(w).toContain('acceptEdits'); expect(w.join(' ')).toContain('Bash(git push:*)'); expect(w).toContain('--resume');
    expect(w).not.toContain('--dangerously-skip-permissions');
  });
  it('parseLine', () => {
    expect(parseLine('{"type":"system","subtype":"init","session_id":"s"}')).toEqual([{ kind: 'session', sessionId: 's' }]);
    const r = parseLine('{"type":"assistant","message":{"content":[{"type":"text","text":"hi"},{"type":"tool_use","name":"Write","input":{"file_path":"a.ts"}}]}}');
    expect(r.map((x) => x.kind)).toEqual(['text', 'tool']);
    expect(parseLine('not json')).toEqual([]);
  });
  it('events: bubble', () => {
    const e = mapRunEvent('a', { kind: 'tool', name: 'Write', input: { file_path: 'src/CartPage.tsx' } });
    expect(e[0]).toMatchObject({ status: 'working', bubble: 'Yozmoqda: src/CartPage.tsx' });
    expect(mapRunEvent('a', { kind: 'tool', name: 'Bash', input: { command: 'pnpm test' } })[0]).toMatchObject({ bubble: 'Test ishga tushirmoqda' });
  });
  it('saver: siqish, model, loop', () => {
    const s = new Saver();
    expect(s.compress('x'.repeat(1000), 100).text.length).toBeLessThan(250);
    expect(s.pickModel('frontend', { title: 'README yangilash', prompt: 'q' }, 'balanced').model).toBe('haiku');
    expect(s.pickModel('frontend', { title: 'README yangilash', prompt: 'q' }, 'power').model).toBe('opus');
    expect(s.pickModel('tester', { title: 'x', prompt: 'q' }, 'balanced').model).toBe('sonnet');
    expect(s.pickModel('pm', { title: 'x', prompt: 'q' }, 'saver').model).toBe('sonnet');
    expect(s.pickModel('architect', { title: 'x', prompt: 'q' }, 'saver').model).toBe('sonnet');
    expect(s.pickModel('backend', { title: 'x', prompt: 'q' }, 'saver').model).toBe('haiku');
    expect(s.roleModel('security', 'power')).toBe('opus');
    expect(s.roleModel('architect', 'balanced')).toBe('opus');
  });
  it('model rejimi: modelForMode jadvali', () => {
    expect(parseModelMode('power')).toBe('power'); expect(parseModelMode('x')).toBe('balanced'); expect(parseModelMode(null)).toBe('balanced');
    for (const r of Object.keys(ROLES) as RoleId[]) {
      expect(modelForMode('power', r, ROLES[r].model)).toBe('opus');
      expect(modelForMode('balanced', r, ROLES[r].model)).toBe(ROLES[r].model);
      expect(modelForMode('saver', r, ROLES[r].model)).toBe(r === 'pm' || r === 'architect' ? 'sonnet' : 'haiku');
    }
    const g = new LoopGuard(10, 3);
    expect(g.tool('Read', { a: 1 })).toBeUndefined(); g.tool('Read', { a: 1 });
    expect(g.tool('Read', { a: 1 })).toMatch(/takrorlandi/);
  });
});

describe('dry-run pipeline', () => {
  let engine: EngineInternal; const events: OfficeEvent[] = []; let dir: string; let pid: string;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'gooma-test-'));
    engine = await createEngineInternal({ databaseUrl: URL, dryRun: true, onEvent: (e) => events.push(e) });
    const p = await engine.db.createProject({ name: 'demo', path: dir, team: { ...defaultTeam(), mobile: 0, designer: 0, architect: 0 }, reportInterval: 'on_task_done' });
    pid = p.id;
  });
  afterAll(async () => { await engine.db.deleteProject(pid); await engine.shutdown(); });

  it('agent.message: PMsiz to\'g\'ridan-to\'g\'ri javob', async () => {
    const before = events.length;
    await engine.send({ type: 'project.open', projectId: pid });
    await engine.send({ type: 'agent.message', projectId: pid, agentId: 'frontend-1', text: 'tugmani kattalashtir' });
    await engine.idle();
    const ev = events.slice(before);
    expect(ev.some((e) => e.type === 'feed' && e.who === 'Siz' && e.text === 'Siz → Frontend-1: tugmani kattalashtir')).toBe(true);
    expect(ev.some((e) => e.type === 'feed' && e.who === 'Frontend-1' && e.text.length > 20)).toBe(true);
    expect(ev.some((e) => e.type === 'feed' && e.who === 'PM')).toBe(false);
    expect((await engine.db.listTasks(pid)).length).toBe(0);
  });

  it('PM reja → vazifalar → tester/security → hisobot', async () => {
    await engine.send({ type: 'project.open', projectId: pid });
    await engine.send({ type: 'user.prompt', projectId: pid, text: "online do'kon qil" });
    await engine.idle();
    // frontend qarorni kutadi, backend esa darhol ishlaydi
    const early = await engine.db.listTasks(pid);
    expect(early.find((x) => x.role === 'backend')!.status).not.toBe('queued');
    expect(early.find((x) => x.role === 'frontend')!.status).toBe('queued');
    const opts = events.filter((e): e is Extract<OfficeEvent, { type: 'pm.options' }> => e.type === 'pm.options');
    expect(opts.length).toBe(2);
    const pay = opts[0].choice;
    expect(pay.question).toContain("To‘lov tizimi");
    expect(pay.options.filter((o) => o.recommended).length).toBe(1);
    expect(readFileSync(join(dir, 'docs', 'LOYIHA.md'), 'utf8')).toContain('[KUTILMOQDA] ' + pay.question);
    await engine.send({ type: 'pm.choose', projectId: pid, choiceId: pay.id, optionId: pay.options[1].id });
    await engine.send({ type: 'pm.choose', projectId: pid, choiceId: opts[1].choice.id, custom: 'Qora rejim' });
    await engine.idle();
    const memo = readFileSync(join(dir, 'docs', 'LOYIHA.md'), 'utf8');
    expect(memo).toContain(`${pay.question} -> Payme`); expect(memo).not.toContain('[KUTILMOQDA]');
    expect(events.some((e) => e.type === 'feed' && e.text === 'Siz tanladingiz: Payme')).toBe(true);
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    const tasks = await engine.db.listTasks(pid);
    const roles = tasks.map((t) => t.role);
    expect(roles).toContain('backend'); expect(roles).toContain('frontend');
    expect(roles).toContain('tester'); expect(roles).toContain('security');
    expect(tasks.every((t) => t.status === 'done')).toBe(true);
    // arxitektorsiz fallback: har rol uchun bitta modul
    const mods = await engine.db.listModules(pid);
    expect(mods.map((m) => m.ownerRole).sort()).toEqual(['backend', 'frontend', 'server']);
    expect(tasks.every((t) => t.moduleId)).toBe(true);
    const lastP = [...events].reverse().find((e): e is Extract<OfficeEvent, { type: 'progress' }> => e.type === 'progress')!;
    expect(lastP.progress.phase).toBe('done'); expect(lastP.progress.progress).toBe(100);
    const fe = tasks.find((t) => t.role === 'frontend')!;
    expect(fe.prompt).toContain('Payme'); expect(fe.prompt).toContain('Qora rejim');
    expect(fe.dependsOn.length).toBe(1);
    expect(events.some((e) => e.type === 'memory.read' && e.pct === 100)).toBe(true);
    expect(events.some((e) => e.type === 'agent.move' && e.to === 'library')).toBe(true);
    expect(events.some((e) => e.type === 'usage')).toBe(true);
    expect(events.some((e) => e.type === 'usage')).toBe(true);
    const lim = events.filter((e): e is Extract<OfficeEvent, { type: 'limits' }> => e.type === 'limits');
    expect(lim.length).toBeGreaterThan(0); expect(lim.length).toBeLessThan(5);
    expect(engine.limits()?.fiveHour?.utilization).toBeGreaterThan(0);
    expect(events.some((e) => e.type === 'report')).toBe(true);
    expect(readdirSync(join(dir, 'docs', 'reports')).length).toBeGreaterThan(0);
    expect(readFileSync(join(dir, 'docs', 'LOYIHA.md'), 'utf8')).toContain('bajarildi');
    expect(existsSync(join(dir, '.gooma', 'worktrees', 'backend-1'))).toBe(true);
    const agents = await engine.db.listAgents(pid);
    expect(agents.find((a) => a.id === 'backend-1')?.sessionId).toMatch(/^fake-/);
  }, 30000);
});

describe('oddiy so\'rov: kichik reja', () => {
  it('kalkulyator, to\'liq jamoa: <=8 vazifa, xavfsizlik va integratsiya yo\'q', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gooma-simple-'));
    const eng = await createEngineInternal({ databaseUrl: URL, dryRun: true, choiceTimeoutMs: 50, onEvent: () => {} });
    const p = await eng.db.createProject({ name: 'calc', path: dir, team: defaultTeam(), reportInterval: 'on_task_done' });
    try {
      await eng.send({ type: 'project.open', projectId: p.id });
      await eng.send({ type: 'user.prompt', projectId: p.id, text: 'oddiy kalkulyator sahifa qil' });
      await eng.idle();
      const tasks = await eng.db.listTasks(p.id);
      expect(tasks.length).toBeGreaterThan(0); expect(tasks.length).toBeLessThanOrEqual(8);
      expect(tasks.some((t) => t.role === 'security' || t.role === 'integration')).toBe(false);
      expect((await eng.db.listModules(p.id)).length).toBeLessThanOrEqual(4);
      expect(tasks.every((t) => t.status === 'done')).toBe(true);
    } finally { await eng.db.deleteProject(p.id); await eng.shutdown(); }
  }, 30000);
});

describe('byudjet va shutdown', () => {
  it('yiqilgan test: modul boshiga ko\'pi bilan 1 tuzatish, boshqa yangi vazifa yo\'q', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gooma-fix-'));
    const eng = await createEngineInternal({ databaseUrl: URL, dryRun: true, choiceTimeoutMs: 50, onEvent: () => {} });
    const p = await eng.db.createProject({ name: 'calc2', path: dir, team: defaultTeam(), reportInterval: 'on_task_done' });
    try {
      await eng.send({ type: 'project.open', projectId: p.id });
      await eng.send({ type: 'user.prompt', projectId: p.id, text: 'oddiy kalkulyator sahifa qil FAIL_TEST' });
      await eng.idle();
      const tasks = await eng.db.listTasks(p.id);
      const fixes = tasks.filter((t) => t.title.startsWith('Tuzatish:'));
      expect(fixes.length).toBeGreaterThanOrEqual(1);
      expect(new Set(fixes.map((t) => t.moduleId)).size).toBe(fixes.length);
      expect(tasks.length).toBeLessThanOrEqual(10);
      expect(tasks.some((t) => t.role === 'security')).toBe(false);
    } finally { await eng.db.deleteProject(p.id); await eng.shutdown(); }
  }, 30000);
  it('shutdown: yarim qolgan vazifa keyingi ochilishda queued', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gooma-sd-'));
    const eng = await createEngineInternal({ databaseUrl: URL, dryRun: true, onEvent: () => {} });
    const p = await eng.db.createProject({ name: 'sd', path: dir, team: defaultTeam(), reportInterval: 'on_task_done' });
    const t = await eng.db.createTask({ projectId: p.id, title: 'x', role: 'frontend', prompt: 'x', dependsOn: [] });
    await eng.db.updateTask(t.id, { status: 'in_progress', progress: 40 });
    const eng2 = await createEngineInternal({ databaseUrl: URL, dryRun: true, onEvent: () => {} });
    try {
      await eng2.send({ type: 'project.pause', projectId: p.id });
      expect((await eng2.db.listTasks(p.id)).find((x) => x.id === t.id)!.status).toBe('queued');
    } finally { await eng2.db.deleteProject(p.id); await eng2.shutdown(); await eng.shutdown(); }
  }, 30000);
});

describe('PM qarorlari: avtomatik tavsiya', () => {
  it('javob bermasa, tavsiya etilgan variant qo\'llanadi', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gooma-auto-'));
    const evs: OfficeEvent[] = [];
    const eng = await createEngineInternal({ databaseUrl: URL, dryRun: true, choiceTimeoutMs: 150, onEvent: (e) => evs.push(e) });
    const p = await eng.db.createProject({ name: 'auto', path: dir, team: { ...defaultTeam(), mobile: 0, designer: 0 } });
    try {
      await eng.send({ type: 'project.open', projectId: p.id });
      await eng.send({ type: 'user.prompt', projectId: p.id, text: "do'kon" });
      await new Promise((r) => setTimeout(r, 400));
      await eng.idle();
      const tasks = await eng.db.listTasks(p.id);
      expect(tasks.every((x) => x.status === 'done')).toBe(true);
      expect(tasks.find((x) => x.role === 'frontend')!.prompt).toContain('Click');
      expect(evs.some((e) => e.type === 'feed' && e.text.includes("tavsiyamni qo'lladim: Click"))).toBe(true);
      expect(readFileSync(join(dir, 'docs', 'LOYIHA.md'), 'utf8')).toContain('-> Click (PM tavsiyasi, avtomatik)');
    } finally { await eng.db.deleteProject(p.id); await eng.shutdown(); }
  }, 30000);
  it('normalizeChoices: bitta tavsiya, yaroqsizlar tashlanadi', async () => {
    const { normalizeChoices } = await import('./pm.js');
    const c = normalizeChoices({ choices: [{ question: 'q', options: [{ title: 'a', recommended: true }, { title: 'b', recommended: true }], advice: 'x', affects: [0, 9] }, { question: 'z', options: [{ title: 'a' }] }] }, 2);
    expect(c.length).toBe(1); expect(c[0].options.filter((o) => o.recommended).length).toBe(1); expect(c[0].affects).toEqual([0]);
  });
});

describe('arxitektura-birinchi oqim', () => {
  it('arxitektor modullar + ARXITEKTURA.md, moduleId, progress 100% va done', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gooma-arch-'));
    const evs: ScopedEvent[] = [];
    const eng = await createEngineInternal({ databaseUrl: URL, dryRun: true, choiceTimeoutMs: 100, onEvent: (e) => evs.push(e) });
    const p = await eng.db.createProject({ name: 'arch', path: dir, team: { ...defaultTeam(), mobile: 0, designer: 0 } });
    try {
      await eng.send({ type: 'project.open', projectId: p.id });
      await eng.send({ type: 'user.prompt', projectId: p.id, text: "online do'kon qil" });
      await new Promise((r) => setTimeout(r, 300));
      await eng.idle();
      expect(evs.filter((e) => e.type === 'error')).toEqual([]);
      const mods = await eng.db.listModules(p.id);
      expect(mods.length).toBe(6);
      expect(mods.map((m) => m.name)).toContain('To\u2018lov (Click)');
      const doc = readFileSync(join(dir, 'docs', 'ARXITEKTURA.md'), 'utf8');
      expect(doc.length).toBeGreaterThan(0);
      const tasks = await eng.db.listTasks(p.id);
      expect(tasks.every((t) => t.moduleId && mods.some((m) => m.id === t.moduleId))).toBe(true);
      expect(tasks.every((t) => t.status === 'done')).toBe(true);
      expect(tasks.find((t) => t.title === 'Katalog sahifasi')!.prompt).toContain('Click');
      expect(mods.every((m) => m.status === 'done' && m.progress === 100)).toBe(true);
      const prog = evs.filter((e): e is Extract<ScopedEvent, { type: 'progress' }> => e.type === 'progress');
      const phases = [...new Set(prog.map((e) => e.progress.phase))];
      expect(phases).toEqual(expect.arrayContaining(['architecture', 'building', 'done']));
      const last = prog[prog.length - 1].progress;
      expect(last.phase).toBe('done'); expect(last.progress).toBe(100); expect(last.remainingMin).toBe(0); expect(last.architectureDoc).toBe('docs/ARXITEKTURA.md');
      expect(prog.some((e) => e.progress.progress > 0 && e.progress.progress < 100)).toBe(true);
      expect(evs.some((e) => e.type === 'agent.move' && e.agentId === 'architect-1' && e.to === 'architecture')).toBe(true);
      expect(evs.some((e) => e.type === 'agent.status' && e.bubble === 'ARXITEKTURA.md yozilmoqda')).toBe(true);
      expect((await eng.liveStatus()).find((s) => s.projectId === p.id)).toMatchObject({ phase: 'done', progress: 100 });
    } finally { await eng.db.deleteProject(p.id); await eng.shutdown(); }
  }, 30000);

  it('normalizeArchitecture: yaroqsiz rol, sikl va bog\'liqliklar', () => {
    const m = normalizeArchitecture({ modules: [
      { name: 'A', layer: 'UI', dependsOn: [1], tasks: [{ title: 'a1', role: 'xyz', prompt: 'p', dependsOn: [3] }, { title: 'a2', role: 'frontend', prompt: 'p', dependsOn: [0, 'm1.t0'] }] },
      { name: 'B', layer: 'API', dependsOn: [0], tasks: [{ title: 'b1', role: 'backend', prompt: 'p', estimateMin: 99999 }] },
      { name: 'bo\'sh', tasks: [] },
    ] }, { frontend: 1, backend: 1 });
    expect(m.length).toBe(2); expect(m[0].tasks[0].role).toBe('frontend');
    expect(m[0].dependsOn).toEqual([1]); expect(m[1].dependsOn).toEqual([]); // sikl tashlandi
    expect(m[0].tasks[0].deps).toEqual([]); expect(m[0].tasks[1].deps).toEqual([{ m: 0, t: 0 }, { m: 1, t: 0 }]);
    expect(m[1].tasks[0].estimateMin).toBe(480);
  });

  it('2 loyiha bir vaqtda: ikkalasi done, hodisalar projectId bilan, global chegara', async () => {
    const evs: ScopedEvent[] = [];
    const eng = await createEngineInternal({ databaseUrl: URL, dryRun: true, choiceTimeoutMs: 50, maxParallel: 2, onEvent: (e) => evs.push(e) });
    const ps = await Promise.all([1, 2].map((i) => eng.db.createProject({ name: 'par' + i, path: mkdtempSync(join(tmpdir(), 'gooma-par-')), team: { ...defaultTeam(), mobile: 0, designer: 0 } })));
    try {
      for (const p of ps) await eng.send({ type: 'project.open', projectId: p.id });
      await Promise.all(ps.map((p) => eng.send({ type: 'user.prompt', projectId: p.id, text: "do'kon" })));
      await new Promise((r) => setTimeout(r, 300));
      await eng.idle();
      for (const p of ps) {
        expect((await eng.db.listTasks(p.id)).every((t) => t.status === 'done')).toBe(true);
        const mine = evs.filter((e) => e.projectId === p.id && e.type === 'progress') as Extract<ScopedEvent, { type: 'progress' }>[];
        expect(mine.length).toBeGreaterThan(0);
        expect(mine.every((e) => e.progress.projectId === p.id)).toBe(true);
        expect(mine[mine.length - 1].progress.phase).toBe('done');
        const tasksEv = evs.filter((e) => e.type === 'task.updated' && e.projectId === p.id) as Extract<ScopedEvent, { type: 'task.updated' }>[];
        expect(tasksEv.every((e) => e.task.projectId === p.id)).toBe(true);
      }
      expect(evs.filter((e) => e.projectId === undefined && e.type !== 'limits')).toEqual([]);
      expect(eng.limiter.peak).toBeLessThanOrEqual(2); expect(eng.limiter.peak).toBeGreaterThan(0);
      expect(eng.limiter.active).toBe(0);
      expect((await eng.liveStatus()).filter((s) => ps.some((p) => p.id === s.projectId)).every((s) => s.phase === 'done')).toBe(true);
    } finally { for (const p of ps) await eng.db.deleteProject(p.id); await eng.shutdown(); }
  }, 60000);
});

describe('rejalash bosqichida foydalanuvchi xabarlari', () => {
  it('holat savoli claude chaqirmaydi; boshla tavsiyani qo\'llaydi; qo\'shimcha talab arxitektorga boradi', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gooma-plan-'));
    const evs: OfficeEvent[] = []; const runs: { purpose: string; prompt: string }[] = [];
    const eng = await createEngineInternal({ databaseUrl: URL, dryRun: true, choiceTimeoutMs: 0, onRun: (r) => runs.push({ purpose: r.purpose, prompt: r.prompt }), onEvent: (e) => evs.push(e) });
    const p = await eng.db.createProject({ name: 'plan', path: dir, team: { ...defaultTeam(), mobile: 0, designer: 0 } });
    const n = (pur: string) => runs.filter((r) => r.purpose === pur).length;
    try {
      await eng.send({ type: 'project.open', projectId: p.id });
      await eng.send({ type: 'user.prompt', projectId: p.id, text: "do'kon" });
      expect(n('plan')).toBe(1);
      await eng.send({ type: 'user.prompt', projectId: p.id, text: 'boshladimi?' });
      expect(n('plan')).toBe(1);
      expect(evs.some((e) => e.type === 'feed' && e.who === 'PM' && e.text.includes('Hali boshlanmadi'))).toBe(true);
      await eng.send({ type: 'user.prompt', projectId: p.id, text: "admin panel ham kerak bo'ladi" });
      expect(n('plan')).toBe(1);
      expect(readFileSync(join(dir, 'docs', 'LOYIHA.md'), 'utf8')).toContain('## Qo‘shimcha talablar\n- admin panel ham kerak');
      await eng.send({ type: 'user.prompt', projectId: p.id, text: 'qilishni boshla kalkulyatorni' });
      expect(evs.some((e) => e.type === 'feed' && e.text.includes('Tavsiya etilgan variantlar qo‘llandi'))).toBe(true);
      await eng.idle();
      expect(n('plan')).toBe(1);
      expect(n('architecture')).toBe(1);
      expect(runs.find((r) => r.purpose === 'architecture')!.prompt).toContain('admin panel ham kerak');
      expect(evs.filter((e) => e.type === 'error')).toEqual([]);
    } finally { await eng.db.deleteProject(p.id); await eng.shutdown(); }
  }, 30000);
});
