import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OfficeEvent, TeamState } from '@gooma/shared';
import { createEngineInternal, type EngineInternal } from './engine.js';
import { checkDeployCommand, extractDeployCommand, proposeDeploy, setDeployExec } from './deploy.js';
import { GhTeam, setGhRunner, type GhRun } from './gh-team.js';
import { distribute, mergeTable, readReja, slugKey } from './reja.js';

const URL = process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test';
const sh = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@x.io', ...a], { cwd, encoding: 'utf8' }).trim();
const tmp = (p: string) => mkdtempSync(join(tmpdir(), `gooma-plan-${p}-`));

describe('PM taqsimoti (evristika)', () => {
  const mods = [
    { key: 'ui', name: 'UI', estimateMin: 40, tasks: [{ role: 'frontend' as const, estimateMin: 40 }] },
    { key: 'api', name: 'API', estimateMin: 40, tasks: [{ role: 'backend' as const, estimateMin: 40 }] },
    { key: 'app', name: 'Mobil', estimateMin: 30, tasks: [{ role: 'mobile' as const, estimateMin: 30 }] },
    { key: 'qa', name: 'Test', estimateMin: 10, tasks: [{ role: 'tester' as const, estimateMin: 10 }] },
  ];
  const members = [{ name: 'A', github: 'ali', roles: ['frontend' as const] }, { name: 'B', github: 'vali', roles: ['backend' as const, 'tester' as const] }, { name: 'C', github: 'sami', roles: ['mobile' as const] }];
  it('rolga mos egalar tanlanadi, deterministik', () => {
    const r = distribute(mods, members);
    expect(Object.fromEntries(r.map((x) => [x.key, x.owner]))).toEqual({ ui: 'ali', api: 'vali', app: 'sami', qa: 'vali' });
    expect(distribute(mods, members)).toEqual(r);
  });
  it('yuklama muvozanati va mavjud egalar saqlanishi', () => {
    const two = [{ name: 'A', github: 'ali', roles: ['backend' as const] }, { name: 'B', github: 'vali', roles: ['backend' as const] }];
    const m = ['a', 'b', 'c', 'd'].map((k) => ({ key: k, name: k, estimateMin: 20, tasks: [{ role: 'backend' as const, estimateMin: 20 }] }));
    const r = distribute(m, two);
    expect(r.filter((x) => x.owner === 'ali').length).toBe(2);
    const kept = distribute(m, two, { a: 'vali' });
    expect(kept.find((x) => x.key === 'a')!.owner).toBe('vali');
    expect(distribute(m, [])[0].owner).toBeUndefined();
  });
  it('slug barqaror', () => { expect(slugKey("To‘lov (Click)")).toBe('tolov-click'); expect(slugKey('!!!')).toBe('modul'); });
  it('jadval: egasi progress fayli ustun, hamma uchun bir xil', () => {
    const base = [{ key: 'x', name: 'X', description: '', deps: [], status: 'planned' as const, progress: 0, tasks: [] }];
    const prog = [{ github: 'vali', updatedAt: '', progress: 80, modules: [{ name: 'X', status: 'in_progress' as const, progress: 80 }] }];
    const t = { members: [], modules: { X: 'vali' } };
    expect(mergeTable(base, t, prog, new Map(), 'ali').rows[0]).toMatchObject({ progress: 80, owner: 'vali', mine: false });
    expect(mergeTable(base, t, prog, new Map(), 'ali').overall).toBe(80);
  });
});

describe('Deploy: tasdiq eshigi', () => {
  it('faqat ruxsat etilgan buyruqlar', () => {
    for (const ok of ['vercel deploy --prod', 'vercel --prod', 'netlify deploy --prod --dir dist', 'npx gh-pages -d dist', 'npm run deploy', 'firebase deploy --only hosting', 'flyctl deploy']) expect(checkDeployCommand(ok).ok, ok).toBe(true);
    for (const bad of ['ssh me@host "docker compose up -d"', 'docker compose up -d', 'vercel deploy --prod; rm -rf /', 'npm run deploy && curl x', 'rm -rf /', 'vercel deploy $(whoami)', 'kubectl apply -f x', 'git push', '']) expect(checkDeployCommand(bad).ok, bad).toBe(false);
    expect(extractDeployCommand('Tayyor.\nDEPLOY_COMMAND: vercel deploy --prod')).toBe('vercel deploy --prod');
  });
  const mk = (answer: boolean) => { const asked: any[] = []; const feed: string[] = []; const ev: any[] = [];
    return { asked, feed, ev, ctx: { project: { path: '/tmp' }, askApproval: async (r: any) => { asked.push(r); return answer; }, feed: (_w: string, t: string) => { feed.push(t); }, emit: (e: any) => ev.push(e) } as any }; };
  it('tasdiqsiz bajarilmaydi; tasdiqlansa aynan o\'sha buyruq', async () => {
    const calls: string[][] = []; setDeployExec(async (argv) => { calls.push(argv); return { code: 0, output: 'https://x.vercel.app' }; });
    const no = mk(false);
    expect((await proposeDeploy(no.ctx, 'deploy-1', 'DEPLOY_COMMAND: vercel deploy --prod')).ran).toBe(false);
    expect(calls).toEqual([]); expect(no.asked[0]).toMatchObject({ action: 'vercel deploy --prod', reason: 'Saytni chiqaraymi?' });
    const bad = mk(true);
    expect((await proposeDeploy(bad.ctx, 'deploy-1', 'DEPLOY_COMMAND: ssh root@x "rm -rf /"')).ran).toBe(false);
    expect(bad.asked.length).toBe(0); expect(calls).toEqual([]);
    const yes = mk(true);
    expect((await proposeDeploy(yes.ctx, 'deploy-1', 'DEPLOY_COMMAND: vercel deploy --prod')).ran).toBe(true);
    expect(calls).toEqual([['vercel', 'deploy', '--prod']]); expect(yes.ev[0]).toMatchObject({ type: 'deploy.result', ok: true });
    expect(yes.feed.some((l) => l.includes('https://x.vercel.app'))).toBe(true);
    setDeployExec();
  });
});

describe('gh: qidirish, taklif, kelgan takliflar (mock)', () => {
  const calls: string[][] = [];
  const run: GhRun = async (args) => {
    calls.push(args); const j = args.join(' ');
    if (j.startsWith('api user --jq')) return { ok: true, stdout: 'ali', stderr: '' };
    if (j.includes('search/users')) return { ok: true, stdout: JSON.stringify({ items: [{ login: 'vali', avatar_url: 'u' }, { login: 'bad name', avatar_url: '' }] }), stderr: '' };
    if (j.includes('-X PUT repos/ali/proj/collaborators/vali')) return { ok: true, stdout: '{}', stderr: '' };
    if (j.includes('repos/ali/proj/collaborators') && j.includes('--paginate')) return { ok: true, stdout: 'ali\n', stderr: '' };
    if (j.includes('repos/ali/proj/invitations')) return { ok: true, stdout: 'vali\n', stderr: '' };
    if (j === 'api user/repository_invitations') return { ok: true, stdout: JSON.stringify([{ id: 7, repository: { full_name: 'ali/proj', clone_url: 'https://github.com/ali/proj.git' }, inviter: { login: 'ali' }, created_at: 'now' }]), stderr: '' };
    if (j.includes('-X PATCH user/repository_invitations/7') || j.includes('-X DELETE user/repository_invitations/7')) return { ok: true, stdout: '', stderr: '' };
    return { ok: false, stdout: '', stderr: 'not found' };
  };
  beforeAll(() => setGhRunner(run)); afterAll(() => setGhRunner());
  it('qidirish, taklif, holat', async () => {
    const g = new GhTeam();
    expect((await g.searchUsers('v')).items).toEqual([]); // juda qisqa
    const s = await g.searchUsers('val');
    expect(s.items.map((x) => x.login)).toEqual(['vali']); // noto'g'ri login tashlandi
    expect(calls.some((c) => c.includes('search/users') && c.includes('GET'))).toBe(true);
    expect((await g.invite('ali/proj', 'vali')).ok).toBe(true);
    expect(calls.some((c) => c.join(' ') === 'api -X PUT repos/ali/proj/collaborators/vali -f permission=push')).toBe(true);
    expect((await g.invite('ali/proj', 'x y; rm')).ok).toBe(false);
    expect((await g.invite(undefined, 'vali')).ok).toBe(false);
    expect((await g.inviteStatus('ali/proj', ['ali', 'vali', 'sami'])).status).toEqual({ ali: 'accepted', vali: 'pending', sami: 'unknown' });
  });
  it('kelgan takliflar: ro\'yxat, qabul, rad', async () => {
    const g = new GhTeam();
    expect((await g.invitations()).items).toEqual([{ id: 7, repo: 'ali/proj', cloneUrl: 'https://github.com/ali/proj.git', inviter: 'ali', at: 'now' }]);
    expect((await g.accept(7)).ok).toBe(true); expect((await g.decline(7)).ok).toBe(true);
    expect((await g.accept(-1)).ok).toBe(false);
  });
  it('gh yo\'q/kirilmagan: tushunarli xato', async () => {
    setGhRunner(async () => ({ ok: false, stdout: '', stderr: 'ENOENT', missing: true }));
    const r = await new GhTeam().invite('ali/proj', 'vali');
    expect(r.ok).toBe(false); expect(r.error).toContain('gh auth login');
    setGhRunner(run);
  });
});

describe('umumiy reja.json: egasi yozadi, jamoadosh import qiladi', () => {
  let engine: EngineInternal; const events: OfficeEvent[] = []; const ids: string[] = [];
  let bare: string; let dirA: string; let dirB: string; let a: string; let b: string;
  const asked: string[] = [];
  const cfg = (projectId: string, settings: any) => engine.send({ type: 'sync.configure', projectId, settings });
  const state = (pid: string) => ([...events].reverse().find((e) => e.type === 'team.state' && e.state.projectId === pid) as Extract<OfficeEvent, { type: 'team.state' }>).state as TeamState;
  const sync = (pid: string) => engine.send({ type: 'sync.now', projectId: pid });
  const bots = () => events.filter((e) => e.type === 'agent.status' && e.agentId === 'git-1').map((e: any) => e.bubble as string | undefined);
  beforeAll(async () => {
    engine = await createEngineInternal({ databaseUrl: URL, dryRun: true, onEvent: (e) => events.push(e), onApproval: async (r) => { asked.push(r.action); return false; } });
    bare = tmp('bare'); sh(bare, 'init', '-q', '--bare', '-b', 'main');
    dirA = join(tmp('a'), 'proj'); dirB = join(tmp('b'), 'proj'); mkdirSync(dirA, { recursive: true });
    a = (await engine.db.createProject({ name: 'RA', path: dirA, team: { pm: 1, backend: 1, frontend: 1, integration: 1 }, reportInterval: 'on_task_done' })).id; ids.push(a);
    const mk = async (name: string, role: 'backend' | 'frontend', titles: string[], pos: number) => {
      const m = await engine.db.createModule({ projectId: a, name, ownerRole: role, layer: 'API', estimateMin: 20, position: pos, tasksTotal: titles.length });
      let prev: string | undefined;
      for (const t of titles) prev = (await engine.db.createTask({ projectId: a, title: t, role, prompt: `${t} prompt`, moduleId: m.id, estimateMin: 10, dependsOn: prev ? [prev] : [] })).id;
    };
    await mk('Katalog', 'backend', ['Sxema', 'Endpointlar'], 0);
    await mk('Savat', 'frontend', ['Savat sahifasi'], 1);
  });
  afterAll(async () => { for (const i of ids) await engine.db.deleteProject(i); await engine.shutdown(); });

  it('egasi: reja.json yoziladi; git roboti qo\'shiladi; ishlar o\'z modullari bo\'yicha', async () => {
    await cfg(a, { remoteUrl: bare, branch: 'main', autoPush: true, intervalMin: 0, runUnassigned: false, me: { name: 'Ali', github: 'ali' } });
    await engine.send({ type: 'project.open', projectId: a });
    expect((await engine.db.listAgents(a)).some((x) => x.id === 'git-1')).toBe(true);
    await engine.send({ type: 'team.setMembers', projectId: a, members: [{ name: 'Ali', github: 'ali', roles: ['backend'] }, { name: 'Vali', github: 'vali', roles: ['frontend'] }] });
    await engine.send({ type: 'team.distribute', projectId: a });
    const prop = state(a).plan!.proposal!;
    expect(Object.fromEntries(prop.map((x) => [x.name, x.owner]))).toEqual({ Katalog: 'ali', Savat: 'vali' });
    await engine.send({ type: 'team.applyOwners', projectId: a, owners: Object.fromEntries(prop.map((x) => [x.key, x.owner!])) });
    await engine.idle();
    await sync(a);
    const reja = await readReja(dirA);
    expect(reja!.modules.map((m) => [m.key, m.owner, m.tasks.length])).toEqual([['katalog', 'ali', 2], ['savat', 'vali', 1]]);
    expect(reja!.updatedBy).toBe('ali');
    expect(JSON.parse(readFileSync(join(dirA, 'docs', 'gooma', 'team.json'), 'utf8')).owner).toBe('ali');
    const s = (await engine.db.listTasks(a)).reduce<Record<string, string>>((m, t) => ({ ...m, [t.title]: t.status }), {});
    expect(s).toMatchObject({ Sxema: 'done', Endpointlar: 'done', 'Savat sahifasi': 'queued' });
    expect(bots().some((x) => x === '↑ ' + 1 + ' commit yuborildi' || /^↑ \d+ commit yuborildi$/.test(x ?? ''))).toBe(true);
  });

  it('jamoadosh: klon -> reja import, bir xil egalar; o\'z moduli ishlaydi, progress egasiga qaytadi', async () => {
    const r = await engine.github.clone(bare, dirB, 'RB'); expect(r.ok).toBe(true); b = r.projectId!; ids.push(b);
    await cfg(b, { autoPush: true, intervalMin: 0, runUnassigned: false, me: { name: 'Vali', github: 'vali' } });
    const mods = await engine.db.listModules(b);
    expect(mods.map((m) => m.name).sort()).toEqual(['Katalog', 'Savat']);
    const ts = await engine.db.listTasks(b);
    expect(ts.length).toBe(3);
    const end = ts.find((t) => t.title === 'Endpointlar')!; expect(end.dependsOn).toEqual([ts.find((t) => t.title === 'Sxema')!.id]);
    expect(ts.find((t) => t.title === 'Sxema')!.status).toBe('done'); // egasi bajargan — ko'zgu
    await engine.send({ type: 'team.load', projectId: b });
    expect(state(b).team.modules).toEqual({ Katalog: 'ali', Savat: 'vali' });
    expect(state(b).plan!.isOwner).toBe(false);
    // qayta import: dublikat yaratilmaydi
    await sync(b); expect((await engine.db.listTasks(b)).filter((t) => !t.title.startsWith('Test:')).length).toBe(3); expect((await engine.db.listModules(b)).length).toBe(2);
    await engine.idle();
    const st = (await engine.db.listTasks(b)).reduce<Record<string, string>>((m, t) => ({ ...m, [t.title]: t.status }), {});
    expect(st['Savat sahifasi']).toBe('done');
    await sync(b);
    await sync(a); await sync(a);
    // hamma bir xil jadvalni ko'radi
    await sync(b);
    const pick = (s: TeamState) => s.plan!.rows.map((x) => ({ key: x.key, owner: x.owner, progress: x.progress, status: x.status }));
    expect(pick(state(a))).toEqual(pick(state(b)));
    expect(pick(state(a))).toEqual([{ key: 'katalog', owner: 'ali', progress: 100, status: 'done' }, { key: 'savat', owner: 'vali', progress: 100, status: 'done' }]);
    expect(state(a).plan!.overall).toBe(100); expect(state(b).plan!.overall).toBe(100);
    // git roboti: A tomonida "↓ Vali'dan N o'zgarish"
    expect(bots().some((x) => /^↓ Vali'dan \d+ o‘zgarish$/.test(x ?? ''))).toBe(true);
  });

  it('egasi bo\'lmagan o\'zgartirish -> taklif; egasi qabul qiladi', async () => {
    await engine.send({ type: 'team.setOwner', projectId: b, moduleName: 'Katalog', github: 'vali' });
    expect(state(b).team.modules.Katalog).toBe('ali');
    expect(existsSync(join(dirB, 'docs', 'gooma', 'takliflar', 'vali.json'))).toBe(true);
    await engine.send({ type: 'team.setMembers', projectId: b, members: [] }); // egasi emas: rad
    expect(events.some((e) => e.type === 'error' && /Faqat loyiha egasi/.test(e.message))).toBe(true);
    await sync(b); await sync(a);
    const tk = state(a).plan!.takliflar; expect(tk.length).toBe(1);
    expect(tk[0]).toMatchObject({ from: 'vali', moduleName: 'Katalog', owner: 'vali' });
    await engine.send({ type: 'team.taklif', projectId: a, id: tk[0].id, accept: true });
    expect(state(a).team.modules.Katalog).toBe('vali');
    expect(state(a).plan!.takliflar.length).toBe(0);
    expect((await readReja(dirA))!.resolved).toContain(tk[0].id);
  });

  it('ziddiyat: git roboti "integratsiyaga berildi" deydi', async () => {
    writeFileSync(join(dirB, 'shared.txt'), 'B\n'); await sync(b);
    writeFileSync(join(dirA, 'shared.txt'), 'A\n'); await sync(a); await sync(a);
    expect(bots()).toContain('Ziddiyat — integratsiyaga berildi');
  });
});

describe('Deploy agenti ofisda: tasdiqsiz hech narsa bajarilmaydi', () => {
  it('onApproval yo\'q/rad: exec chaqirilmaydi; tasdiqlansa aynan o\'sha buyruq', async () => {
    const calls: string[][] = []; setDeployExec(async (argv) => { calls.push(argv); return { code: 0, output: 'ok' }; });
    const run = async (answer: boolean | undefined) => {
      const asked: any[] = [];
      const e = await createEngineInternal({ databaseUrl: URL, dryRun: true, onEvent: () => {}, ...(answer === undefined ? {} : { onApproval: async (r) => { asked.push(r); return answer; } }) });
      const p = await e.db.createProject({ name: 'D', path: (() => { const d = join(tmp('d'), 'p'); mkdirSync(d, { recursive: true }); return d; })(), team: { pm: 1, deploy: 1 }, reportInterval: 'on_task_done' });
      const m = await e.db.createModule({ projectId: p.id, name: 'Chiqarish', ownerRole: 'deploy', layer: 'Infra', estimateMin: 5, tasksTotal: 1 });
      await e.db.createTask({ projectId: p.id, title: 'Vercel sozlash', role: 'deploy', prompt: 'x', moduleId: m.id, estimateMin: 5 });
      await e.send({ type: 'project.open', projectId: p.id }); await e.idle();
      await e.db.deleteProject(p.id); await e.shutdown();
      return asked;
    };
    expect(await run(undefined)).toHaveLength(1 - 1 + 0); expect(calls).toEqual([]);
    const denied = await run(false); expect(denied).toHaveLength(1); expect(denied[0]).toMatchObject({ action: 'vercel deploy --prod', reason: 'Saytni chiqaraymi?' }); expect(calls).toEqual([]);
    await run(true); expect(calls).toEqual([['vercel', 'deploy', '--prod']]);
    setDeployExec();
  });
});
