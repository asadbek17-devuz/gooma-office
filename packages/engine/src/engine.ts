import { createDb, type Db, type FieldCipher } from '@gooma/db';
import { ROLES, type AgentInfo, type ApprovalRequest, type EngineCommand, type OfficeEvent, type Project, type ProjectLiveStatus, type ScopedEvent, type RoleId, type TeamConfig, type ClaudeLimits, type TeamMember } from '@gooma/shared';
import { tmpdir } from 'node:os';
import { authStatus, login } from './auth.js';
import { createClaudeRunner, type RunSpec, type Runner } from './claude-runner.js';
import { runAgentChat } from './chat.js';
import { runTask } from './executor.js';
import { createFakeRunner } from './fake-runner.js';
import { Decisions } from './decisions.js';
import { ensureMemory, mutateMemory, updateMemory } from './memory.js';
import { buildFromArchitecture, groupIntoModules, runArchitecture } from './architect.js';
import { Limiter } from './limiter.js';
import { createPlanTasks, planFromPrompt, type Plan } from './pm.js';
import { Progress } from './progress.js';
import { Reports } from './reports.js';
import { Saver, hhmm, limitState } from './saver.js';
import { Scheduler } from './scheduler.js';
import { TeamSync } from './sync.js';
import { cloneRepo, localIdentity, verifyRemote } from './team.js';
import type { AgentState, ProjectCtx } from './types.js';
import { ensureRepo } from './worktrees.js';

/**
 * Eslatma (xavfsizlik): bazadagi maxfiy maydonlar shifrlanadi, LEKIN loyiha papkasidagi fayllar
 * (LOYIHA.md, ARXITEKTURA.md, docs/reports/*.md) ochiq matn bo'lib qoladi — agentlar ularni o'qishi shart.
 */
export interface EngineOptions { /** Foydalanuvchi id (loyihalar egasi). */ ownerId?: string; /** Maydon shifrlovchi (login'dan keyin @gooma/auth beradi). */ cipher?: FieldCipher; /** Har bir claude jarayoni muhitiga qo'shiladi (masalan CLAUDE_CONFIG_DIR). */ claudeEnv?: Record<string, string>; databaseUrl?: string; claudeBin?: string; onEvent: (e: ScopedEvent) => void; /** Bir vaqtdagi claude jarayonlari soni (barcha loyihalar bo'yicha). Standart: GOOMA_MAX_PARALLEL yoki 6. */ maxParallel?: number; onApproval?: (r: ApprovalRequest) => Promise<boolean>; dryRun?: boolean; /** Foydalanuvchi qarorga javob bermasa, PM tavsiyasi qo'llanadigan muddat (ms). Standart 10 daqiqa; 0 = o'chirilgan. */ choiceTimeoutMs?: number; /** Test/diagnostika: har bir claude ishga tushirilishida chaqiriladi. */ onRun?: (spec: RunSpec) => void; }
export interface Engine {
  send(cmd: EngineCommand): Promise<void>;
  listProjects(): Promise<Project[]>;
  authStatus(): Promise<{ loggedIn: boolean; account?: string }>;
  login(): Promise<{ ok: boolean; error?: string }>;
  liveStatus(): Promise<ProjectLiveStatus[]>;
  /** Claude akkaunt limitlarining oxirgi holati (akkaunt bo'yicha, loyihaga bog'liq emas). */
  limits(): ClaudeLimits | undefined;
  /** Saqlangan (oldingi) limitlarni tiklaydi va e'lon qiladi. */
  restoreLimits(l: ClaudeLimits): void;
  /** Haiku bilan 1 ta arzon so'rov yuborib, limitlarni yangilaydi (bir vaqtda bitta, kamida 2 daqiqa oraliq bilan). */
  refreshLimits(): Promise<ClaudeLimits | undefined>;
  shutdown(): Promise<void>;
  /** GitHub jamoa ishi: havolani tekshirish, klonlab loyiha yaratish, mahalliy identifikator. */
  github: {
    verify(url: string): Promise<{ ok: boolean; error?: string; branches?: string[] }>;
    clone(url: string, dest: string, name?: string): Promise<{ ok: boolean; error?: string; projectId?: string }>;
    identity(): Promise<TeamMember | null>;
  };
}
/** Test va CLI uchun: Engine + idle(). */
export interface EngineInternal extends Engine { idle(): Promise<void>; db: Db; limiter: Limiter }

export async function createEngineInternal(opts: EngineOptions): Promise<EngineInternal> {
  const db = await createDb({ url: opts.databaseUrl, ownerId: opts.ownerId, cipher: opts.cipher });
  const delayMs = opts.dryRun ? 3 : 250;
  const baseRunner: Runner = opts.dryRun ? createFakeRunner(delayMs, opts.claudeEnv) : createClaudeRunner(opts.claudeBin, opts.claudeEnv);
  const runner0: Runner = opts.onRun ? { run: (spec, signal) => { opts.onRun!(spec); return baseRunner.run(spec, signal); } } : baseRunner;
  const inflight = new Set<AbortController>();
  const runner: Runner = {
    async *run(spec, signal) {
      const ac = new AbortController(); inflight.add(ac);
      const fwd = () => ac.abort(); signal?.addEventListener('abort', fwd); if (signal?.aborted) ac.abort();
      try { for await (const ev of runner0.run(spec, ac.signal)) { if (ev.kind === 'limits') onLimits(ev.limits); yield ev; } }
      finally { signal?.removeEventListener('abort', fwd); inflight.delete(ac); }
    },
  };
  const saver = new Saver();
  const ctxs = new Map<string, ProjectCtx>();
  const pending = new Map<string, (ok: boolean) => void>();
  const limiter = new Limiter(Math.max(1, opts.maxParallel ?? (Number(process.env.GOOMA_MAX_PARALLEL) || 6)));
  const emitScoped = (projectId?: string) => (e: OfficeEvent) => opts.onEvent(projectId ? { ...e, projectId } : e);
  const emit = emitScoped();

  // ── Claude akkaunt limitlari (akkaunt bo'yicha global) ──
  let refreshing: Promise<ClaudeLimits | undefined> | undefined; let lastRefresh = 0;
  let latestLimits: ClaudeLimits | undefined; let lastLimitEmit = 0; let limitTimer: NodeJS.Timeout | undefined;
  const limitPaused = new Set<ProjectCtx>(); const warnedFor = new Set<string>(); let rejectedFor = '';
  function resumeLimited(): void {
    if (limitTimer) { clearTimeout(limitTimer); limitTimer = undefined; }
    for (const c of limitPaused) if (c.scheduler.paused && c.project.status !== 'paused') { c.scheduler.paused = false; c.scheduler.kick(); c.feed('Tejamkor', 'Limit tiklandi — loyiha davom etmoqda', '#5EE0D0'); }
    limitPaused.clear(); rejectedFor = '';
  }
  function onLimits(l: ClaudeLimits): void {
    const prev = latestLimits; const now = Date.now();
    latestLimits = { fiveHour: l.fiveHour ?? prev?.fiveHour, sevenDay: l.sevenDay ?? prev?.sevenDay, status: l.status, updatedAt: l.updatedAt || now };
    if (!prev || prev.status !== latestLimits.status || now - lastLimitEmit >= 5000) { lastLimitEmit = now; emit({ type: 'limits', limits: latestLimits }); }
    const st = limitState(latestLimits);
    if (!st.bad) { if (limitPaused.size) resumeLimited(); return; }
    const at = st.resetsAt ? hhmm(st.resetsAt) : undefined; const key = String(st.resetsAt ?? 'x');
    const all = [...ctxs.values()];
    if (!warnedFor.has(key)) { warnedFor.add(key); for (const c of all) c.feed('Tejamkor', `Diqqat: 5 soatlik limit ${st.pct}% ishlatildi${at ? ` — ${at} da yangilanadi` : ''}`, '#5EE0D0'); }
    const hold = (c: ProjectCtx, msg: string) => { if (!limitPaused.has(c)) { if (c.scheduler.paused) return; c.scheduler.paused = true; limitPaused.add(c); } c.feed('Tejamkor', msg, '#5EE0D0'); };
    if (st.rejected) {
      if (rejectedFor === key) return; rejectedFor = key;
      for (const c of all) hold(c, `Limit tugadi — ${at ?? 'limit tiklanganda'} da davom etadi`);
    } else for (const c of all) if (c.project.saverMode === 'saver' && !limitPaused.has(c)) hold(c, `Limit ${st.pct}% — yangi vazifalar ${at ?? 'limit tiklanguncha'} gacha to'xtatildi`);
    if (limitPaused.size && st.resetsAt) {
      if (limitTimer) clearTimeout(limitTimer);
      limitTimer = setTimeout(() => { limitTimer = undefined; resumeLimited(); }, Math.max(1000, st.resetsAt * 1000 - now + 1000)); limitTimer.unref?.();
    }
  }

  const askApproval = (r: ApprovalRequest) =>
    new Promise<boolean>((resolve) => {
      pending.set(r.requestId, resolve);
      if (opts.onApproval) opts.onApproval(r).then(resolve, () => resolve(false)); else resolve(false);
    }).finally(() => pending.delete(r.requestId));

  async function reconcileAgents(ctx: ProjectCtx): Promise<void> {
    const team = ctx.project.team;
    const want = new Set<string>();
    for (const role of Object.keys(ROLES) as RoleId[]) {
      const n = role === 'pm' ? 1 : team[role] ?? 0;
      for (let i = 1; i <= n; i++) {
        const id = `${role}-${i}`; want.add(id);
        if (ctx.agents.has(id)) continue;
        const info: AgentInfo = { id, role, name: `${ROLES[role].short}-${i}`, status: 'idle' };
        const row = await ctx.db.upsertAgent({ projectId: ctx.project.id, id, role, name: info.name });
        info.sessionId = row.sessionId;
        ctx.agents.set(id, { info, busy: false, sessionId: row.sessionId, memoryOffset: row.memoryOffset });
        ctx.emit({ type: 'agent.spawned', agent: info });
      }
    }
    for (const [id, a] of [...ctx.agents]) {
      if (!want.has(id) && !a.busy) { ctx.agents.delete(id); await ctx.db.deleteAgent(ctx.project.id, id); ctx.emit({ type: 'agent.removed', agentId: id }); }
    }
  }

  async function load(projectId: string): Promise<ProjectCtx> {
    const have = ctxs.get(projectId);
    if (have) return have;
    const project = await db.getProject(projectId);
    if (!project) throw new Error(`Loyiha topilmadi: ${projectId}`);
    const ctx = { project, db, runner: limiter.wrap(runner, projectId), saver, bg: new Set<Promise<unknown>>(), agents: new Map<string, AgentState>(), delayMs, askApproval, maxParallel: limiter.max } as ProjectCtx;
    const scoped = emitScoped(projectId);
    ctx.emit = (e) => { scoped(e); if (e.type === 'agent.status' && e.bubble) ctx.progress.noteBubble(e.agentId, e.bubble); };
    ctx.progress = new Progress(ctx, opts.dryRun ? 15 : 500);
    await ctx.progress.load();
    ctx.feed = (who, text, color) => {
      ctx.lastActivity = `${who}: ${text}`;
      scoped({ type: 'feed', at: new Date().toISOString(), who, text, color });
      db.appendFeed(project.id, who, text, color).catch(() => {});
    };
    // oldingi sessiya to'xtatilganda yarim qolgan vazifalar qayta navbatga qo'yiladi
    for (const t of await db.listTasks(projectId)) if (['in_progress', 'review', 'testing'].includes(t.status)) await db.updateTask(t.id, { status: 'queued', progress: 0, assigneeId: undefined });
    ctx.scheduler = new Scheduler(ctx, (a, t) => runTask(ctx, a, t));
    ctx.reports = new Reports(ctx);
    const afterDecisions: (() => void)[] = [];
    ctx.afterDecisions = afterDecisions;
    ctx.decisions = new Decisions(ctx, opts.choiceTimeoutMs ?? 600_000);
    ctx.decisions.onSettled = () => { for (const f of afterDecisions.splice(0)) f(); };
    ctx.scheduler.onTaskDone = async (t, out) => { await updateMemory(ctx, t.title, out); await ctx.reports.onTaskDone(); void drainQueue(ctx).catch(() => {}); };
    ctx.scheduler.paused = project.status === 'paused';
    ctxs.set(projectId, ctx);
    await ensureRepo(project.path).catch((e) => ctx.emit({ type: 'error', message: `git: ${e?.message ?? e}` }));
    await ensureMemory(project.path, project.name);
    await reconcileAgents(ctx);
    ctx.sync = new TeamSync(ctx);
    await ctx.sync.load().catch((e) => ctx.emit({ type: 'error', message: `Jamoa: ${e?.message ?? e}` }));
    ctx.reports.start();
    return ctx;
  }

  function track(ctx: ProjectCtx, fn: Promise<void>): void {
    const p: Promise<void> = fn.catch((e: any) => ctx.emit({ type: 'error', message: `Arxitektor: ${e?.message ?? e}` })).finally(() => ctx.bg.delete(p));
    ctx.bg.add(p);
  }

  interface PState { pmBusy: boolean; arch: boolean; addenda: string[]; queued: string[]; draining: boolean }
  const pstates = new WeakMap<ProjectCtx, PState>();
  const pst = (ctx: ProjectCtx): PState => { let s = pstates.get(ctx); if (!s) { s = { pmBusy: false, arch: false, addenda: [], queued: [], draining: false }; pstates.set(ctx, s); } return s; };
  const STATUS_RE = /boshla(n|d)|qachon|nima bo'?l|holat|tayyormi|qancha qoldi|ishlayapti/i;
  const GO_RE = /boshla|davom et|start|qil(ib ber)?$/i;
  const PM_COLOR = '#FF5A1F';

  async function addAddendum(ctx: ProjectCtx, text: string): Promise<void> {
    pst(ctx).addenda.push(text);
    const line = `- ${text.replace(/\s+/g, ' ').trim()}`;
    await mutateMemory(ctx.project.path, ctx.project.name, (doc) => {
      const H = '## Qo‘shimcha talablar\n';
      return doc.includes(H) ? doc.replace(H, () => `${H}${line}\n`) : `${doc.trimEnd()}\n\n${H}${line}\n`;
    });
  }

  async function statusText(ctx: ProjectCtx): Promise<string> {
    const st = pst(ctx);
    if (st.pmBusy) return 'PM reja tuzmoqda — ~1 daqiqa';
    if (ctx.decisions.size > 0) return `Hali boshlanmadi: ${ctx.decisions.size} ta savolimga javob kutyapman (o‘ng tomonda). Yoki "boshla" deb yozing — tavsiyamni qo'llayman`;
    if (st.arch || ctx.progress.base === 'architecture') return 'Arxitektor reja tuzmoqda — ~1–2 daqiqa';
    const tasks = await ctx.db.listTasks(ctx.project.id);
    if (!tasks.length) return 'Hali vazifa yo‘q — so‘rovingizni yozing';
    const snap = await ctx.progress.flush();
    const done = tasks.filter((t) => t.status === 'done').length;
    if (snap?.phase === 'done' || done === tasks.length) return `Hammasi tayyor: ${done}/${tasks.length} vazifa bajarildi`;
    return `Qurilmoqda: ${done}/${tasks.length} vazifa, ~${Math.ceil(snap?.remainingMin ?? 0)} daq qoldi`;
  }

  /** Reja bosqichi: PM ishlayapti, javob kutilmoqda yoki arxitektor ishlayapti. */
  const isPlanning = (ctx: ProjectCtx) => { const st = pst(ctx); return st.pmBusy || st.arch || ctx.decisions.size > 0 || ctx.progress.base === 'architecture'; };
  const hasActive = async (ctx: ProjectCtx) => (await ctx.db.listTasks(ctx.project.id)).some((t) => t.status !== 'done' && t.status !== 'failed');

  /** Navbatdagi qo'shimcha talablar: joriy reja tugagach oddiy PM yo'li bilan. */
  async function drainQueue(ctx: ProjectCtx): Promise<void> {
    const st = pst(ctx);
    if (st.draining || !st.queued.length || isPlanning(ctx) || await hasActive(ctx)) return;
    st.draining = true;
    try {
      const text = st.queued.splice(0).join('\n');
      ctx.feed('PM', 'Navbatdagi qo‘shimcha talablar rejalashtirilmoqda', PM_COLOR);
      await runPlanning(ctx, text);
    } finally { st.draining = false; }
  }

  async function handlePrompt(ctx: ProjectCtx, text: string): Promise<boolean> {
    const st = pst(ctx);
    const planning = isPlanning(ctx);
    const building = !planning && ctx.progress.base === 'building' && await hasActive(ctx);
    if (!planning && !building) {
      if (ctx.progress.base === 'building' && text.length < 80 && (/\?\s*$/.test(text) || STATUS_RE.test(text))) { ctx.feed('PM', await statusText(ctx), PM_COLOR); return true; }
      return false;
    }
    const short = text.length < 80;
    if (planning && short && ctx.decisions.size > 0 && GO_RE.test(text) && !/\?\s*$/.test(text)) {
      ctx.feed('PM', 'Tavsiya etilgan variantlar qo‘llandi, boshlayapmiz', PM_COLOR);
      for (const id of ctx.decisions.ids()) await ctx.decisions.resolve(id, undefined, undefined, true);
      return true;
    }
    if (short && (/\?\s*$/.test(text) || STATUS_RE.test(text) || (planning && GO_RE.test(text)))) { ctx.feed('PM', await statusText(ctx), PM_COLOR); return true; }
    if (planning) { await addAddendum(ctx, text); ctx.feed('PM', 'Qo‘shimcha talab qabul qilindi — rejaga qo‘shiladi', PM_COLOR); }
    else { await addAddendum(ctx, text); st.queued.push(text); ctx.feed('PM', 'Qo‘shimcha talab qabul qilindi — joriy reja tugagach rejalashtiraman', PM_COLOR); }
    return true;
  }

  async function runPlanning(ctx: ProjectCtx, text: string): Promise<void> {
    const pm = ctx.agents.get('pm-1')!;
    const st = pst(ctx);
    ctx.emit({ type: 'agent.status', agentId: pm.info.id, status: 'thinking', bubble: 'Reja tuzmoqda…' });
    st.pmBusy = true;
    try {
      ctx.progress.setBase('planning');
      const hasArch = (ctx.project.team.architect ?? 0) > 0 && ctx.agents.has('architect-1');
      const { plan, tasks, questions, choices } = await planFromPrompt(ctx, text, !hasArch);
      await ctx.decisions.add(choices);
      if (hasArch) {
        ctx.feed('PM', 'Talablar va qarorlar arxitektorga topshirildi', PM_COLOR);
        st.arch = true;
        const go = () => track(ctx, startArchitecture(ctx, text, plan));
        if (ctx.decisions.size === 0) go(); else ctx.afterDecisions.push(go);
      } else {
        for (const t of tasks) ctx.emit({ type: 'task.created', task: t });
        ctx.feed('PM', tasks.length ? `${tasks.length} ta vazifa yaratildi` : "Vazifa yaratilmadi", PM_COLOR);
        await groupIntoModules(ctx, tasks);
        ctx.progress.setBase('building');
      }
      for (const q of questions) ctx.feed('PM', `Savol: ${q}`, PM_COLOR);
      ctx.emit({ type: 'agent.status', agentId: pm.info.id, status: questions.length ? 'waiting' : 'idle', bubble: questions[0] });
      ctx.scheduler.kick();
    } catch (e: any) {
      st.arch = false;
      ctx.emit({ type: 'agent.status', agentId: pm.info.id, status: 'error', bubble: 'Reja tuzilmadi' });
      ctx.emit({ type: 'error', message: `PM: ${e?.message ?? e}` });
    } finally { st.pmBusy = false; }
  }

  async function startArchitecture(ctx: ProjectCtx, request0: string, plan: Plan): Promise<void> {
    const st = pst(ctx);
    const extra = st.addenda.splice(0);
    const request = extra.length ? `${request0}\n\nQo'shimcha talablar (foydalanuvchi keyin yozgan):\n${extra.map((a) => `- ${a}`).join('\n')}` : request0;
    try { await startArchitecture0(ctx, request, plan); } finally { st.arch = false; }
  }

  async function startArchitecture0(ctx: ProjectCtx, request: string, plan: Plan): Promise<void> {
    const mods = await runArchitecture(ctx, request, plan);
    if (mods) {
      const tasks = await buildFromArchitecture(ctx, mods);
      ctx.feed('PM', `${tasks.length} ta vazifa arxitektor rejasi bo'yicha yaratildi`, '#FF5A1F');
    } else {
      const { tasks } = await createPlanTasks(ctx, plan);
      for (const t of tasks) ctx.emit({ type: 'task.created', task: t });
      await groupIntoModules(ctx, tasks);
      ctx.feed('PM', `${tasks.length} ta vazifa yaratildi`, '#FF5A1F');
    }
    ctx.progress.setBase('building');
    ctx.scheduler.kick();
  }

  async function send(cmd: EngineCommand): Promise<void> {
    try {
      switch (cmd.type) {
        case 'project.create': {
          const p = await db.createProject({ name: cmd.name, path: cmd.path, team: cmd.team });
          await load(p.id); return;
        }
        case 'project.open': {
          const ctx = await load(cmd.projectId);
          for (const t of await db.listTasks(cmd.projectId)) ctx.emit({ type: 'task.updated', task: t });
          ctx.emit({ type: 'usage', usage: await db.getUsage(cmd.projectId) });
          await ctx.progress.flush();
          ctx.sync?.emitState(); ctx.sync?.emitStatusNow();
          if (ctx.sync?.active) void ctx.sync.syncNow().catch(() => {});
          ctx.scheduler.kick(); return;
        }
        case 'project.close': return; // fon rejimida ishlashda davom etadi
        case 'projects.runAll':
        case 'projects.pauseAll': {
          const pause = cmd.type === 'projects.pauseAll';
          for (const p of await db.listProjects()) {
            if (pause ? p.status !== 'running' : p.status !== 'paused') continue;
            const c = await load(p.id);
            c.scheduler.paused = pause;
            c.project = (await db.updateProject(p.id, { status: pause ? 'paused' : 'running' })) ?? c.project;
            c.feed('Tizim', pause ? "Loyiha to'xtatildi" : 'Loyiha davom etmoqda');
            if (!pause) c.scheduler.kick();
          }
          return;
        }
        case 'user.prompt': {
          const ctx = await load(cmd.projectId);
          ctx.feed('Siz', cmd.text, '#F2F2F2');
          if (await handlePrompt(ctx, cmd.text)) return;
          await runPlanning(ctx, cmd.text);
          return;
        }
        case 'agent.message': {
          const ctx = await load(cmd.projectId);
          if (!ctx.agents.has(cmd.agentId)) { ctx.emit({ type: 'error', message: `Agent topilmadi: ${cmd.agentId}` }); return; }
          const p = runAgentChat(ctx, cmd.agentId, cmd.text).catch((e) => ctx.emit({ type: 'error', message: String(e?.message ?? e) })).finally(() => ctx.bg.delete(p));
          ctx.bg.add(p); return;
        }
        case 'project.pause': { const c = await load(cmd.projectId); c.scheduler.paused = true; c.project = (await db.updateProject(cmd.projectId, { status: 'paused' })) ?? c.project; c.feed('Tizim', 'Loyiha to\'xtatildi'); return; }
        case 'project.resume': { const c = await load(cmd.projectId); c.scheduler.paused = false; c.project = (await db.updateProject(cmd.projectId, { status: 'running' })) ?? c.project; c.scheduler.kick(); c.feed('Tizim', 'Loyiha davom etmoqda'); return; }
        case 'team.update': {
          const c = await load(cmd.projectId);
          const team: TeamConfig = { ...cmd.team, pm: 1 };
          c.project = (await db.updateProject(cmd.projectId, { team })) ?? c.project;
          await reconcileAgents(c); c.scheduler.kick(); return;
        }
        case 'settings.update': {
          const c = await load(cmd.projectId);
          c.project = (await db.updateProject(cmd.projectId, { permissionMode: cmd.permissionMode, saverMode: cmd.saverMode, reportInterval: cmd.reportInterval })) ?? c.project;
          c.reports.start(); return;
        }
        case 'pm.choose': { const c = await load(cmd.projectId); await c.decisions.resolve(cmd.choiceId, cmd.optionId, cmd.custom); return; }
        case 'sync.configure': { const c = await load(cmd.projectId); await c.sync!.configure(cmd.settings); return; }
        case 'sync.now': { const c = await load(cmd.projectId); await c.sync!.syncNow(); return; }
        case 'sync.push': { const c = await load(cmd.projectId); await c.sync!.push(); return; }
        case 'team.load': { const c = await load(cmd.projectId); c.sync!.emitState(); c.sync!.emitStatusNow(); return; }
        case 'team.setOwner': { const c = await load(cmd.projectId); await c.sync!.setOwner(cmd.moduleName, cmd.github); return; }
        case 'team.setMembers': { const c = await load(cmd.projectId); await c.sync!.setMembers(cmd.members); return; }
        case 'approval.answer': pending.get(cmd.requestId)?.(cmd.approved); return;
      }
    } catch (e: any) { emitScoped((cmd as any).projectId)({ type: 'error', message: String(e?.message ?? e) }); }
  }

  const github: Engine['github'] = {
    verify: (url) => verifyRemote(url),
    identity: () => localIdentity(),
    async clone(url, dest, name) {
      const r = await cloneRepo(url, dest);
      if (!r.ok) return { ok: false, error: r.error };
      try {
        const nm = (name?.trim() || url.replace(/\/+$/, '').replace(/\.git$/, '').split(/[/:]/).pop() || 'loyiha');
        const p = await db.createProject({ name: nm, path: dest, team: { pm: 1, architect: 1, frontend: 1, backend: 1, integration: 1, tester: 1, secretary: 1 } });
        await db.setSyncSettings(p.id, { remoteUrl: url.trim(), branch: r.branch ?? 'main' });
        await load(p.id);
        return { ok: true, projectId: p.id };
      } catch (e: any) { return { ok: false, error: String(e?.message ?? e) }; }
    },
  };
  return {
    db, send, limiter, github,
    listProjects: () => db.listProjects(),
    authStatus: () => authStatus(opts.claudeBin, opts.claudeEnv),
    login: () => login(opts.claudeBin, opts.claudeEnv),
    async idle() {
      const all = () => [...ctxs.values()];
      for (let i = 0; i < 100; i++) {
        await Promise.all(all().flatMap((c) => [...c.bg]));
        await Promise.all(all().map((c) => c.scheduler.drain()));
        if (!all().some((c) => c.bg.size)) break;
      }
      await Promise.all(all().map((c) => c.progress.flush()));
    },
    limits: () => latestLimits,
    restoreLimits(l) { if (latestLimits && latestLimits.updatedAt >= l.updatedAt) return; latestLimits = l; emit({ type: 'limits', limits: l }); },
    refreshLimits() {
      if (refreshing) return refreshing;
      if (Date.now() - lastRefresh < 120_000) return Promise.resolve(latestLimits);
      lastRefresh = Date.now();
      const p = (async () => {
        if (opts.dryRun) {
          const now = Date.now(); const u = 0.3 + (now % 1000) / 5000;
          onLimits({ status: 'allowed', updatedAt: now, fiveHour: { utilization: u, resetsAt: Math.floor(now / 1000) + 3 * 3600, status: 'allowed' }, sevenDay: { utilization: u * 0.8, resetsAt: Math.floor(now / 1000) + 3 * 86400, status: 'allowed' } });
        } else {
          const ac = new AbortController(); inflight.add(ac); const timer = setTimeout(() => ac.abort(), 60_000);
          try {
            const spec: RunSpec = { prompt: 'ok', cwd: tmpdir(), model: 'haiku', systemPrompt: 'Faqat "ok" deb javob ber.', permission: 'observe', role: 'pm', purpose: 'limits' };
            for await (const ev of runner0.run(spec, ac.signal)) { if (ev.kind === 'limits') { onLimits(ev.limits); break; } }
          } catch { /* tarmoq/CLI xatosi: eski qiymat qoladi */ } finally { clearTimeout(timer); ac.abort(); inflight.delete(ac); }
        }
        if (latestLimits) emit({ type: 'limits', limits: latestLimits });
        return latestLimits;
      })().finally(() => { refreshing = undefined; });
      refreshing = p; return p;
    },
    async liveStatus(): Promise<ProjectLiveStatus[]> {
      const out: ProjectLiveStatus[] = [];
      for (const p of await db.listProjects()) {
        const c = ctxs.get(p.id);
        if (!c) {
          const ms = await db.listModules(p.id); const w = ms.reduce((a, m) => a + m.estimateMin, 0);
          out.push({ projectId: p.id, phase: p.status === 'done' ? 'done' : ms.length ? 'building' : 'planning', progress: w ? Math.round(ms.reduce((a, m) => a + m.estimateMin * m.progress, 0) / w) : 0, remainingMin: ms.reduce((a, m) => a + m.remainingMin, 0), activeAgents: 0, totalAgents: 0, needsUser: 0 });
          continue;
        }
        const s = c.progress.snapshot ?? (await c.progress.flush());
        const agents = [...c.agents.values()];
        out.push({ projectId: p.id, phase: s?.phase ?? 'planning', progress: s?.progress ?? 0, remainingMin: s?.remainingMin ?? 0, activeAgents: agents.filter((a) => a.busy).length, totalAgents: agents.length, lastActivity: c.lastActivity, needsUser: c.decisions.size });
      }
      return out;
    },
    async shutdown() {
      if (limitTimer) clearTimeout(limitTimer);
      for (const c of ctxs.values()) { c.scheduler.stopped = true; c.scheduler.paused = true; c.reports.stop(); c.decisions.stop(); c.progress.stop(); c.sync?.stop(); }
      for (const ac of inflight) ac.abort();
      await Promise.all([...ctxs.values()].map((c) => c.scheduler.settle(4000)));
      ctxs.clear(); opts = { ...opts, cipher: undefined }; await db.close(); },
  };
}
