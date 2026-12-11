import { mkdtempSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultTeam, type OfficeEvent } from '@gooma/shared';
import { buildArgs, parseLine } from './claude-runner.js';
import { createEngineInternal, type EngineInternal } from './engine.js';
import { extractJson, normalizePlan } from './pm.js';
import { LoopGuard, Saver } from './saver.js';
import { mapRunEvent } from './events.js';

const URL = process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test';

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
    expect(s.pickModel('frontend', { title: 'README yangilash', prompt: 'q' }, 'power').model).toBe('sonnet');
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
    const p = await engine.db.createProject({ name: 'demo', path: dir, team: { ...defaultTeam(), mobile: 0, designer: 0 }, reportInterval: 'on_task_done' });
    pid = p.id;
  });
  afterAll(async () => { await engine.db.deleteProject(pid); await engine.shutdown(); });

  it('PM reja → vazifalar → tester/security → hisobot', async () => {
    await engine.send({ type: 'project.open', projectId: pid });
    await engine.send({ type: 'user.prompt', projectId: pid, text: "online do'kon qil" });
    await engine.idle();
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    const tasks = await engine.db.listTasks(pid);
    const roles = tasks.map((t) => t.role);
    expect(roles).toContain('backend'); expect(roles).toContain('frontend');
    expect(roles).toContain('tester'); expect(roles).toContain('security');
    expect(tasks.every((t) => t.status === 'done')).toBe(true);
    const fe = tasks.find((t) => t.role === 'frontend')!;
    expect(fe.dependsOn.length).toBe(1);
    expect(events.some((e) => e.type === 'memory.read' && e.pct === 100)).toBe(true);
    expect(events.some((e) => e.type === 'agent.move' && e.to === 'library')).toBe(true);
    expect(events.some((e) => e.type === 'usage')).toBe(true);
    expect(events.some((e) => e.type === 'report')).toBe(true);
    expect(readdirSync(join(dir, 'docs', 'reports')).length).toBeGreaterThan(0);
    expect(readFileSync(join(dir, 'docs', 'LOYIHA.md'), 'utf8')).toContain('bajarildi');
    expect(existsSync(join(dir, '.gooma', 'worktrees', 'backend-1'))).toBe(true);
    const agents = await engine.db.listAgents(pid);
    expect(agents.find((a) => a.id === 'backend-1')?.sessionId).toMatch(/^fake-/);
  }, 30000);
});
