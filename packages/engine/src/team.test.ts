import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OfficeEvent, SyncStatus } from '@gooma/shared';
import { createEngineInternal, type EngineInternal } from './engine.js';
import { readProgresses, readTeam, validRemote, verifyRemote, writeProgress, writeTeam } from './team.js';

const URL = process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test';
const sh = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@x.io', ...a], { cwd, encoding: 'utf8' }).trim();
const tmp = (p: string) => mkdtempSync(join(tmpdir(), `gooma-team-${p}-`));
const lastStatus = (ev: OfficeEvent[]) => [...ev].reverse().find((e): e is Extract<OfficeEvent, { type: 'sync.status' }> => e.type === 'sync.status')?.status as SyncStatus;

describe('team.json va progress fayllari', () => {
  it('yozish/o\'qish, normalizatsiya, o\'zgarmasa qayta yozmaydi', async () => {
    const p = tmp('f');
    expect(await readTeam(p)).toEqual({ members: [], modules: {} });
    await writeTeam(p, { members: [{ name: 'Ali', github: '@ali', email: 'a@x.io' }, { name: 'Dup', github: 'ALI' }, { name: 'Bad', github: '../' }], modules: { Zeta: 'ali', Alfa: 'vali', Bad: '' } });
    const t = await readTeam(p);
    expect(t.members).toEqual([{ name: 'Ali', github: 'ali', email: 'a@x.io' }]);
    expect(Object.keys(t.modules)).toEqual(['Alfa', 'Zeta']);
    expect(await writeProgress(p, { github: 'ali', updatedAt: 'a', progress: 40, modules: [{ name: 'Alfa', status: 'in_progress', progress: 40 }] })).toBe(true);
    expect(await writeProgress(p, { github: 'ali', updatedAt: 'b', progress: 40, modules: [{ name: 'Alfa', status: 'in_progress', progress: 40 }] })).toBe(false);
    expect((await readProgresses(p))[0]).toMatchObject({ github: 'ali', progress: 40, updatedAt: 'a' });
  });
  it('havola tekshiruvi', async () => {
    expect(validRemote('https://github.com/a/b.git')).toBe(true);
    expect(validRemote('git@github.com:a/b.git')).toBe(true);
    expect(validRemote('--upload-pack=x')).toBe(false);
    expect(validRemote('ftp://x')).toBe(false);
    expect((await verifyRemote('nima-bu')).ok).toBe(false);
  });
});

describe('GitHub jamoa ishi (mahalliy bare repo)', () => {
  let engine: EngineInternal; const events: OfficeEvent[] = [];
  let bare: string; let dirA: string; let dirB: string; let a: string; let b: string;
  const ids: string[] = [];
  const cfg = (projectId: string, settings: any) => engine.send({ type: 'sync.configure', projectId, settings });
  const team = () => ({ pm: 1, frontend: 1, backend: 1, integration: 1 });
  beforeAll(async () => {
    engine = await createEngineInternal({ databaseUrl: URL, dryRun: true, onEvent: (e) => events.push(e) });
    bare = tmp('bare'); sh(bare, 'init', '-q', '--bare', '-b', 'main');
    dirA = join(tmp('a'), 'proj'); dirB = join(tmp('b'), 'proj');
    mkdirSync(dirA, { recursive: true });
    a = (await engine.db.createProject({ name: 'A', path: dirA, team: team(), reportInterval: 'on_task_done' })).id; ids.push(a);
  });
  afterAll(async () => { for (const i of ids) await engine.db.deleteProject(i); await engine.shutdown(); });

  it('verify: haqiqiy bare repo ishlaydi, mavjud bo\'lmagani xato beradi', async () => {
    expect((await engine.github.verify(bare)).ok).toBe(true);
    expect((await engine.github.verify('/nonexistent/repo.git')).ok).toBe(false);
  });

  it('autoPush o\'chiq: commit ahead sifatida turadi, push tugmasi yuboradi', async () => {
    await engine.send({ type: 'project.open', projectId: a });
    await cfg(a, { remoteUrl: bare, branch: 'main', autoPush: false, intervalMin: 0, me: { name: 'Ali', github: 'ali' } });
    await engine.send({ type: 'team.setOwner', projectId: a, moduleName: 'Katalog', github: 'ali' });
    await engine.send({ type: 'sync.now', projectId: a });
    const st = lastStatus(events);
    expect(st.state).toBe('idle'); expect(st.ahead).toBeGreaterThan(0);
    expect(execFileSync('git', ['ls-remote', '--heads', bare], { encoding: 'utf8' })).toBe('');
    // commitlar mahalliy foydalanuvchi nomidan
    expect(sh(dirA, 'log', '-1', '--format=%an')).toBe('Ali');
    await engine.send({ type: 'sync.push', projectId: a });
    expect(execFileSync('git', ['ls-remote', '--heads', bare], { encoding: 'utf8' })).toContain('refs/heads/main');
    expect(lastStatus(events).ahead).toBe(0);
    expect(existsSync(join(dirA, 'docs', 'gooma', 'team.json'))).toBe(true);
  });

  it('GitHub\'dan ochish: klon, team.json yuklanadi; pull, dedupe, xotira qayta yuklanadi; autoPush', async () => {
    const r = await engine.github.clone(bare, dirB, 'B');
    expect(r.ok).toBe(true); b = r.projectId!; ids.push(b);
    await engine.send({ type: 'team.load', projectId: b });
    const ts = [...events].reverse().find((e) => e.type === 'team.state' && e.state.projectId === b) as Extract<OfficeEvent, { type: 'team.state' }>;
    expect(ts.state.team.modules.Katalog).toBe('ali'); expect(ts.state.settings.remoteUrl).toBe(bare);
    await cfg(b, { autoPush: true, intervalMin: 0, me: { name: 'Vali', github: 'vali' } });
    // B: hujjat o'zgartiradi (LOYIHA.md) + kod, A esa xotira offsetini nol bo'lmagan qiladi
    writeFileSync(join(dirB, 'docs', 'LOYIHA.md'), readFileSync(join(dirB, 'docs', 'LOYIHA.md'), 'utf8') + '\n- qaror: PostgreSQL\n');
    writeFileSync(join(dirB, 'api.ts'), 'export {}\n');
    await engine.send({ type: 'sync.now', projectId: b });
    expect(lastStatus(events)).toMatchObject({ state: 'idle', ahead: 0, behind: 0 });
    expect(sh(bare, 'log', '-1', '--format=%an', 'main')).toBe('Vali');
    await engine.db.upsertAgent({ projectId: a, id: 'frontend-1', role: 'frontend', name: 'FE-1', memoryOffset: 77 });
    const before = events.length;
    await engine.send({ type: 'sync.now', projectId: a });
    await engine.send({ type: 'sync.now', projectId: a });
    const feed = events.slice(before).filter((e) => e.type === 'feed' && e.who.startsWith('↓'));
    expect(feed.length).toBeGreaterThan(0);
    expect(feed.every((e) => e.type === 'feed' && e.who === '↓ Vali')).toBe(true);
    expect(new Set(feed.map((e) => e.type === 'feed' && e.text)).size).toBe(feed.length); // dedupe
    expect(existsSync(join(dirA, 'api.ts'))).toBe(true);
    expect(readFileSync(join(dirA, 'docs', 'LOYIHA.md'), 'utf8')).toContain('PostgreSQL');
    expect((await engine.db.listAgents(a)).find((x) => x.id === 'frontend-1')!.memoryOffset).toBe(0);
    // A ning progress fayli B da ko'rinadi, B niki A da
    await engine.send({ type: 'sync.now', projectId: b });
    const pa = (await readProgresses(dirB)).map((x) => x.github);
    expect(pa).toContain('ali'); expect(pa).toContain('vali');
  });

  it('ziddiyat: rebase bekor, bitta integratsiya vazifasi, kod joyida', async () => {
    writeFileSync(join(dirB, 'shared.txt'), 'B versiya\n'); await engine.send({ type: 'sync.now', projectId: b });
    writeFileSync(join(dirA, 'shared.txt'), 'A versiya\n');
    await engine.send({ type: 'sync.now', projectId: a });
    await engine.send({ type: 'sync.now', projectId: a });
    expect(lastStatus(events).state).toBe('conflict');
    expect(readFileSync(join(dirA, 'shared.txt'), 'utf8')).toBe('A versiya\n');
    expect(existsSync(join(dirA, '.git', 'rebase-merge'))).toBe(false);
    expect(existsSync(join(dirA, '.git', 'rebase-apply'))).toBe(false);
    const integ = (await engine.db.listTasks(a)).filter((t) => t.title.startsWith('Integratsiya: GitHub'));
    expect(integ.length).toBe(1);
    expect(integ[0].prompt).toContain('git push');
  });

  it('egalik filtri: faqat o\'z modullari; belgilanmaganlar sozlamaga bog\'liq', async () => {
    const c = tmp('o'); const pid = (await engine.db.createProject({ name: 'O', path: (mkdirSync(join(c, 'p'), { recursive: true }), join(c, 'p')), team: team(), reportInterval: 'on_task_done' })).id; ids.push(pid);
    const mk = async (name: string, pos: number) => {
      const m = await engine.db.createModule({ projectId: pid, name, ownerRole: 'backend', layer: 'API', estimateMin: 10, position: pos });
      return engine.db.createTask({ projectId: pid, title: `t-${name}`, role: 'backend', prompt: 'x', moduleId: m.id, estimateMin: 5 });
    };
    const mine = await mk('Mening', 0), theirs = await mk('Uning', 1), free = await mk('Egasiz', 2);
    await engine.send({ type: 'project.open', projectId: pid });
    await cfg(pid, { remoteUrl: bare, branch: 'main', intervalMin: 0, runUnassigned: false, me: { name: 'Ali', github: 'ali' } });
    await engine.send({ type: 'team.setOwner', projectId: pid, moduleName: 'Mening', github: 'ali' });
    await engine.send({ type: 'team.setOwner', projectId: pid, moduleName: 'Uning', github: 'vali' });
    await engine.idle();
    const st = async () => Object.fromEntries((await engine.db.listTasks(pid)).map((t) => [t.id, t.status]));
    let s = await st();
    expect(s[mine.id]).toBe('done'); expect(s[theirs.id]).toBe('queued'); expect(s[free.id]).toBe('queued');
    await cfg(pid, { runUnassigned: true });
    await engine.idle();
    s = await st();
    expect(s[free.id]).toBe('done'); expect(s[theirs.id]).toBe('queued');
    // egasi o'zgarsa Vali'ning moduli ham ishga tushadi
    await engine.send({ type: 'team.setOwner', projectId: pid, moduleName: 'Uning', github: 'ali' });
    await engine.idle();
    expect((await st())[theirs.id]).toBe('done');
    expect(JSON.parse(readFileSync(join(c, 'p', 'docs', 'gooma', 'team.json'), 'utf8')).modules).toEqual({ Mening: 'ali', Uning: 'ali' });
  });
});
