import { execFile } from 'node:child_process';
import { createDb, type Db, type FieldCipher } from '@gooma/db';
import { ROLES, type AgentInfo, type ApprovalRequest, type EngineCommand, type PlanStack, type PlanProposal, type OfficeEvent, type Project, type ProjectLiveStatus, type ScopedEvent, type RoleId, type TeamConfig, type ClaudeLimits, type TeamMember, type CloudBridge, type GithubBridge } from '@gooma/shared';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { authStatus, login, logout } from './auth.js';
import { createClaudeRunner, type RunSpec, type Runner } from './claude-runner.js';
import { runAgentChat } from './chat.js';
import { runTask } from './executor.js';
import { createFakeRunner } from './fake-runner.js';
import { Decisions } from './decisions.js';
import { ensureMemory, mutateMemory, setTechSection, stackRows, updateMemory } from './memory.js';
import { buildFromArchitecture, groupIntoModules, runArchitectureFull, type NormModule } from './architect.js';
import { Limiter } from './limiter.js';
import { createPlanTasks, planFromPrompt, type Plan } from './pm.js';
import { Progress } from './progress.js';
import { Reports } from './reports.js';
import { Saver, hhmm, limitState } from './saver.js';
import { Scheduler } from './scheduler.js';
import { TeamSync } from './sync.js';
import { Cloud, slugFromRemote, type CloudDeps, type EnableResult } from './cloud.js';
import { cloneRepo, localIdentity, verifyRemote } from './team.js';
import type { AgentState, ProjectCtx } from './types.js';
import { ensureRepo } from './worktrees.js';
import { existsSync } from 'node:fs';
import { mkdir as fsMkdir, rm } from 'node:fs/promises';
import { registerRoot, rootOk as rootExists, unregisterRoot } from './rootguard.js';
import { GhTeam, repoSlug } from './gh-team.js';

/**
 * Eslatma (xavfsizlik): bazadagi maxfiy maydonlar shifrlanadi, LEKIN loyiha papkasidagi fayllar
 * (LOYIHA.md, ARXITEKTURA.md, docs/reports/*.md) ochiq matn bo'lib qoladi — agentlar ularni o'qishi shart.
 */
export interface EngineOptions { /** Loyiha papkasi tekshiruvi oralig'i (ms). Standart 30 soniya. */ rootCheckMs?: number; /** dryRun rejimida reja tasdig'i yoqiladi (default: dryRun'da o'chiq). */ planGate?: boolean; /** Foydalanuvchi id (loyihalar egasi). */ ownerId?: string; /** Maydon shifrlovchi (login'dan keyin @gooma/auth beradi). */ cipher?: FieldCipher; /** Har bir claude jarayoni muhitiga qo'shiladi (masalan CLAUDE_CONFIG_DIR). */ claudeEnv?: Record<string, string>; databaseUrl?: string; claudeBin?: string; onEvent: (e: ScopedEvent) => void; /** Bir vaqtdagi claude jarayonlari soni (barcha loyihalar bo'yicha). Standart: GOOMA_MAX_PARALLEL yoki 6. */ maxParallel?: number; onApproval?: (r: ApprovalRequest) => Promise<boolean>; dryRun?: boolean; /** Foydalanuvchi qarorga javob bermasa, PM tavsiyasi qo'llanadigan muddat (ms). Standart 10 daqiqa; 0 = o'chirilgan. */ choiceTimeoutMs?: number; /** Test/diagnostika: har bir claude ishga tushirilishida chaqiriladi. */ onRun?: (spec: RunSpec) => void; /** Test: gh/git almashtirish (bulut). */ cloudDeps?: CloudDeps; }
export interface Engine {
  send(cmd: EngineCommand): Promise<void>;
  listProjects(): Promise<Project[]>;
  authStatus(): Promise<{ loggedIn: boolean; account?: string }>;
  login(): Promise<{ ok: boolean; error?: string }>;
  /** Boshqa Claude akkauntiga o'tish: chiqadi, brauzerda qayta kiradi, limitlarni yangilaydi. */
  switchAccount(): Promise<{ ok: boolean; error?: string }>;
  liveStatus(): Promise<ProjectLiveStatus[]>;
  /** Claude akkaunt limitlarining oxirgi holati (akkaunt bo'yicha, loyihaga bog'liq emas). */
  limits(): ClaudeLimits | undefined;
  /** Saqlangan (oldingi) limitlarni tiklaydi va e'lon qiladi. */
  restoreLimits(l: ClaudeLimits): void;
  /** Haiku bilan 1 ta arzon so'rov yuborib, limitlarni yangilaydi (bir vaqtda bitta, kamida 2 daqiqa oraliq bilan). */
  refreshLimits(): Promise<ClaudeLimits | undefined>;
  shutdown(): Promise<void>;
  /** GitHub jamoa ishi: havolani tekshirish, klonlab loyiha yaratish, mahalliy identifikator. */
  /** Bulut vazifalari (GitHub Actions + claude-code-action). */
  cloud: CloudBridge;
  /** Bir tugmali bulut yoqish (kalit main jarayonidan keladi) va kalit sinovi. */
  cloudPlus: { enableAll(pid: string, key: string, model?: string): Promise<EnableResult>; keyHealth(pid: string): Promise<{ state: 'invalid' | 'ok' | 'unknown'; detail: string }> };
  github: Required<GithubBridge>;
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
  const rootTimer = setInterval(() => { for (const c of ctxs.values()) if (!c.missing && !c.scheduler.stopped) c.rootOk?.(); }, opts.rootCheckMs ?? 30_000);
  rootTimer.unref?.();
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
    ctx.aborts = new Set();
    ctx.rootOk = () => {
      if (ctx.missing) return false;
      if (rootExists(ctx.project.path)) return true;
      void markMissing(ctx); return false;
    };
    ctxs.set(projectId, ctx);
    if (!existsSync(project.path)) { registerRoot(project.path, true); await markMissing(ctx); }
    else {
      await ensureRepo(project.path).catch((e) => ctx.emit({ type: 'error', message: `git: ${e?.message ?? e}` }));
      registerRoot(project.path, existsSync(join(project.path, '.git')));
      await ensureMemory(project.path, project.name).catch(() => {});
    }
    await reconcileAgents(ctx);
    ctx.reconcile = () => reconcileAgents(ctx);
    ctx.sync = new TeamSync(ctx);
    await ctx.sync.load().catch((e) => ctx.emit({ type: 'error', message: `Jamoa: ${e?.message ?? e}` }));
    const saved = (await db.getPendingPlan(projectId).catch(() => undefined)) as Pending | undefined;
    if (saved && Array.isArray(saved.mods) && saved.stack) { proposePlan(ctx, saved); ctx.feed('PM', 'Tasdiqlanmagan reja tiklandi — tasdiqlang', PM_COLOR); }
    ctx.reports.start();
    return ctx;
  }

  /** Papka yo'qoldi: loyiha darhol to'xtatiladi, claude jarayonlari to'xtatiladi, papka QAYTA YARATILMAYDI. */
  async function markMissing(ctx: ProjectCtx): Promise<void> {
    if (ctx.missing && ctx.scheduler.paused) return;
    const first = !ctx.missing;
    ctx.missing = true; ctx.scheduler.paused = true;
    for (const ac of [...(ctx.aborts ?? [])]) ac.abort();
    ctx.project = (await db.updateProject(ctx.project.id, { status: 'paused' }).catch(() => undefined)) ?? { ...ctx.project, status: 'paused' };
    if (first) {
      ctx.emit({ type: 'project.missing', projectId: ctx.project.id, missing: true });
      ctx.feed('Tizim', 'Loyiha papkasi topilmadi — loyiha to‘xtatildi', '#FF5A5A');
    }
  }

  function track(ctx: ProjectCtx, fn: Promise<void>): void {
    const p: Promise<void> = fn.catch((e: any) => ctx.emit({ type: 'error', message: `Arxitektor: ${e?.message ?? e}` })).finally(() => ctx.bg.delete(p));
    ctx.bg.add(p);
  }

  interface Pending { request: string; plan: Plan; mods: NormModule[]; stack: PlanStack }
  interface PState { pmBusy: boolean; arch: boolean; addenda: string[]; queued: string[]; draining: boolean; proposal?: Pending }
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
    if (st.proposal && !st.arch) return 'Reja tasdiqlanishi kutilmoqda — kartadagi "Tasdiqlash" tugmasini bosing yoki o‘zgartirish yozing';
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
    if (st.proposal && !st.arch) {
      if (text.length < 80 && (/\?\s*$/.test(text) || STATUS_RE.test(text))) { ctx.feed('PM', await statusText(ctx), PM_COLOR); return true; }
      await revisePlan(ctx, text); return true;
    }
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
        await ctx.sync?.afterPlan().catch(() => {});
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
    const res = await runArchitectureFull(ctx, request, plan);
    if (res) {
      const tasks = await buildFromArchitecture(ctx, res.mods);
      ctx.feed('PM', `${tasks.length} ta vazifa arxitektor rejasi bo'yicha yaratildi`, '#FF5A1F');
      if (gateOn(ctx)) { proposePlan(ctx, { request, plan, mods: res.mods, stack: res.stack }); return; }
      await mutateMemory(ctx.project.path, ctx.project.name, (d) => setTechSection(d, res.stack)).catch(() => {});
    } else {
      const { tasks } = await createPlanTasks(ctx, plan);
      for (const t of tasks) ctx.emit({ type: 'task.created', task: t });
      await groupIntoModules(ctx, tasks);
      ctx.feed('PM', `${tasks.length} ta vazifa yaratildi`, '#FF5A1F');
    }
    ctx.progress.setBase('building');
    await ctx.sync?.afterPlan().catch(() => {});
    ctx.scheduler.kick();
  }

  // ── Reja tasdiqlash ──
  const gateOn = (ctx: ProjectCtx) => !ctx.project.autoApprovePlan && !(opts.dryRun && !opts.planGate);
  const canApprove = (ctx: ProjectCtx) => !ctx.sync?.active || ctx.sync.isOwner;
  const proposalOf = (ctx: ProjectCtx, p: Pending): PlanProposal => ({
    stack: p.stack, canApprove: canApprove(ctx),
    modules: p.mods.map((m) => ({ name: m.name, layer: m.layer, ownerRole: m.ownerRole, estimateMin: m.estimateMin, deps: m.dependsOn.map((d) => d + 1) })),
    totalMin: p.mods.reduce((a, m) => a + m.estimateMin, 0),
  });
  function proposePlan(ctx: ProjectCtx, p: Pending): void {
    pst(ctx).proposal = p;
    void db.setPendingPlan(ctx.project.id, p).catch(() => {});
    ctx.scheduler.gated = true;
    ctx.progress.setBase('awaiting_approval');
    ctx.emit({ type: 'plan.proposal', projectId: ctx.project.id, ...proposalOf(ctx, p) });
    ctx.feed('Arxitektor', canApprove(ctx) ? 'Reja tayyor — tasdiqlang' : 'Reja tayyor — egasi tasdiqlashi kutilmoqda', '#7FB2FF');
    ctx.emit({ type: 'agent.status', agentId: 'pm-1', status: 'waiting', bubble: 'Reja tayyor — tasdiqlang' });
    if (ctx.agents.has('architect-1')) { const t = setTimeout(() => ctx.emit({ type: 'agent.status', agentId: 'architect-1', status: 'waiting', bubble: 'Reja tayyor — tasdiqlang' }), ctx.delayMs * 2 + 20); t.unref?.(); }
  }
  async function finishApproved(ctx: ProjectCtx, stack: PlanStack): Promise<void> {
    const st = pst(ctx);
    await mutateMemory(ctx.project.path, ctx.project.name, (d) => setTechSection(d, stack));
    st.proposal = undefined; ctx.scheduler.gated = false;
    await db.setPendingPlan(ctx.project.id, null).catch(() => {});
    ctx.progress.setBase('building');
    ctx.emit({ type: 'plan.resolved', projectId: ctx.project.id, outcome: 'approved' });
    ctx.feed('PM', 'Reja tasdiqlandi — ishga tushmoqda', PM_COLOR);
    ctx.emit({ type: 'agent.status', agentId: 'pm-1', status: 'idle' });
    await ctx.sync?.afterPlan().catch(() => {});
    ctx.scheduler.kick();
  }
  const norm = (s?: string) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  function stackDiff(a: PlanStack, b: PlanStack): string[] {
    const A = stackRows(a), B = stackRows(b); const out: string[] = [];
    for (const r of B) { const o = A.find((x) => x.label === r.label); if (o && norm(o.item.choice) !== norm(r.item.choice)) out.push(r.label === 'Baza' ? `Bazani ${r.item.choice} ga almashtir` : `${r.label}ni ${r.item.choice} ga almashtir`); }
    return out;
  }
  const mergeStack = (base: PlanStack, edit: PlanStack): PlanStack => {
    const pick = (b?: PlanStack['frontend'], e?: PlanStack['frontend']) => (b ? { ...b, choice: e?.choice?.trim() || b.choice } : e);
    return { frontend: pick(base.frontend, edit.frontend), backend: pick(base.backend, edit.backend), database: pick(base.database, edit.database), other: base.other?.map((o, i) => pick(o, edit.other?.[i])!) };
  };
  async function approvePlan(ctx: ProjectCtx, edited?: PlanStack): Promise<void> {
    const st = pst(ctx); const p = st.proposal;
    if (!p || st.arch) return;
    if (!canApprove(ctx)) { ctx.emit({ type: 'error', message: 'Faqat loyiha egasi rejani tasdiqlay oladi' }); return; }
    const stack = edited ? mergeStack(p.stack, edited) : p.stack;
    const diff = stackDiff(p.stack, stack);
    if (diff.length) { await revisePlan(ctx, diff.join('. '), stack); return; }
    await finishApproved(ctx, stack);
  }
  async function dropNotStarted(ctx: ProjectCtx): Promise<void> {
    const tasks = await ctx.db.listTasks(ctx.project.id);
    const gone = tasks.filter((t) => t.status === 'queued' || t.status === 'blocked');
    for (const t of gone) { await ctx.db.deleteTask(t.id); ctx.emit({ type: 'task.removed', taskId: t.id }); }
    const left = new Set(tasks.filter((t) => !gone.includes(t)).map((t) => t.moduleId));
    const dead = (await ctx.db.listModules(ctx.project.id)).filter((m) => !left.has(m.id)).map((m) => m.id);
    for (const id of dead) await ctx.db.deleteModule(id);
    ctx.progress.removeModules(dead);
  }
  async function revisePlan(ctx: ProjectCtx, text: string, stack?: PlanStack): Promise<void> {
    const st = pst(ctx); const p = st.proposal;
    if (!p || st.arch || !text.trim()) return;
    if (!canApprove(ctx)) { ctx.emit({ type: 'error', message: 'Faqat loyiha egasi rejani o‘zgartira oladi' }); return; }
    st.arch = true;
    ctx.emit({ type: 'plan.resolved', projectId: ctx.project.id, outcome: 'revising' });
    ctx.feed('Siz', text, '#F2F2F2');
    ctx.feed('PM', 'O‘zgartirish arxitektorga yuborildi', PM_COLOR);
    track(ctx, (async () => {
      try {
        const res = await runArchitectureFull(ctx, p.request, p.plan, { text, prev: p.mods, stack: stack ?? p.stack });
        if (!res) { ctx.feed('PM', 'Reja o‘zgartirilmadi — oldingi reja kuchda', PM_COLOR); proposePlan(ctx, p); return; }
        await dropNotStarted(ctx);
        const tasks = await buildFromArchitecture(ctx, res.mods);
        ctx.feed('PM', `Reja yangilandi: ${tasks.length} ta vazifa`, PM_COLOR);
        const keep = stack ? mergeStack(res.stack, stack) : res.stack;
        proposePlan(ctx, { ...p, mods: res.mods, stack: keep });
      } finally { st.arch = false; }
    })());
  }
  async function cancelPlan(ctx: ProjectCtx): Promise<void> {
    const st = pst(ctx);
    if (!st.proposal || st.arch) return;
    if (!canApprove(ctx)) { ctx.emit({ type: 'error', message: 'Faqat loyiha egasi rejani bekor qila oladi' }); return; }
    await dropNotStarted(ctx);
    st.proposal = undefined; ctx.scheduler.gated = false;
    await db.setPendingPlan(ctx.project.id, null).catch(() => {});
    ctx.progress.setBase('planning');
    ctx.emit({ type: 'plan.resolved', projectId: ctx.project.id, outcome: 'cancelled' });
    ctx.feed('PM', 'Reja bekor qilindi — yangi so‘rov yozishingiz mumkin', PM_COLOR);
    ctx.emit({ type: 'agent.status', agentId: 'pm-1', status: 'idle' });
  }

  async function send(cmd: EngineCommand): Promise<void> {
    try {
      switch (cmd.type) {
        case 'project.create': {
          await fsMkdir(cmd.path, { recursive: true }); // yagona ruxsat etilgan joy: loyihani aniq yaratish
          const p = await db.createProject({ name: cmd.name, path: cmd.path, team: cmd.team });
          await load(p.id); return;
        }
        case 'project.open': {
          const ctx = await load(cmd.projectId);
          for (const t of await db.listTasks(cmd.projectId)) ctx.emit({ type: 'task.updated', task: t });
          ctx.emit({ type: 'usage', usage: await db.getUsage(cmd.projectId) });
          { const pp = pst(ctx).proposal; if (pp && !pst(ctx).arch) ctx.emit({ type: 'plan.proposal', projectId: ctx.project.id, ...proposalOf(ctx, pp) }); }
          await ctx.progress.flush();
          ctx.sync?.emitState(); ctx.sync?.emitStatusNow();
          if (ctx.sync?.active) void ctx.sync.syncNow().catch(() => {});
          ctx.scheduler.kick(); return;
        }
        case 'project.delete': {
          const ctx = ctxs.get(cmd.projectId);
          const proj = ctx?.project ?? (await db.getProject(cmd.projectId));
          if (!proj) return;
          if (ctx) {
            ctx.scheduler.stopped = true; ctx.scheduler.paused = true; ctx.missing = true;
            for (const ac of [...(ctx.aborts ?? [])]) ac.abort();
            ctx.reports.stop(); ctx.decisions.stop(); ctx.progress.stop(); ctx.sync?.stop();
            await ctx.scheduler.settle(3000);
            ctxs.delete(cmd.projectId); limitPaused.delete(ctx);
          }
          unregisterRoot(proj.path);
          await db.deleteProject(cmd.projectId);
          if (cmd.deleteFiles && proj.path.split('/').filter(Boolean).length >= 3 && proj.path !== homedir()) await rm(proj.path, { recursive: true, force: true }).catch(() => {});
          opts.onEvent({ type: 'project.removed', projectId: cmd.projectId });
          return;
        }
        case 'project.relocate': {
          const c = await load(cmd.projectId);
          if (!cmd.path || !existsSync(cmd.path)) { c.emit({ type: 'error', message: 'Yangi papka topilmadi' }); return; }
          unregisterRoot(c.project.path);
          c.project = (await db.updateProject(cmd.projectId, { path: cmd.path, status: 'paused' })) ?? { ...c.project, path: cmd.path };
          await ensureRepo(cmd.path).catch((e) => c.emit({ type: 'error', message: `git: ${e?.message ?? e}` }));
          registerRoot(cmd.path, existsSync(join(cmd.path, '.git')));
          await ensureMemory(cmd.path, c.project.name).catch(() => {});
          c.missing = false; c.scheduler.paused = true;
          c.emit({ type: 'project.missing', projectId: cmd.projectId, missing: false });
          c.feed('Tizim', 'Loyiha papkasi yangilandi — davom ettirish mumkin');
          return;
        }
        case 'project.close': return; // fon rejimida ishlashda davom etadi
        case 'projects.runAll':
        case 'projects.pauseAll': {
          const pause = cmd.type === 'projects.pauseAll';
          for (const p of await db.listProjects()) {
            if (pause ? p.status !== 'running' : p.status !== 'paused') continue;
            const c = await load(p.id);
            if (!pause && (c.missing || !c.rootOk!())) continue;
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
        case 'project.resume': { const c = await load(cmd.projectId); if (c.missing || !c.rootOk!()) { c.feed('Tizim', 'Loyiha papkasi topilmadi — avval papkani qayta tanlang', '#FF5A5A'); return; } c.scheduler.paused = false; c.project = (await db.updateProject(cmd.projectId, { status: 'running' })) ?? c.project; c.scheduler.kick(); c.feed('Tizim', 'Loyiha davom etmoqda'); return; }
        case 'team.update': {
          const c = await load(cmd.projectId);
          const team: TeamConfig = { ...cmd.team, pm: 1, ...(c.sync?.active && !cmd.team.git ? { git: 1 } : {}) };
          c.project = (await db.updateProject(cmd.projectId, { team })) ?? c.project;
          await reconcileAgents(c); c.scheduler.kick(); return;
        }
        case 'settings.update': {
          const c = await load(cmd.projectId);
          c.project = (await db.updateProject(cmd.projectId, { permissionMode: cmd.permissionMode, saverMode: cmd.saverMode, reportInterval: cmd.reportInterval, autoApprovePlan: canApprove(c) ? cmd.autoApprovePlan : undefined })) ?? c.project;
          c.reports.start();
          if (cmd.autoApprovePlan && canApprove(c) && pst(c).proposal && !pst(c).arch) await approvePlan(c);
          return;
        }
        case 'pm.choose': { const c = await load(cmd.projectId); await c.decisions.resolve(cmd.choiceId, cmd.optionId, cmd.custom); return; }
        case 'plan.approve': { const c = await load(cmd.projectId); await approvePlan(c, cmd.stack); return; }
        case 'plan.revise': { const c = await load(cmd.projectId); await revisePlan(c, cmd.text); return; }
        case 'plan.cancel': { const c = await load(cmd.projectId); await cancelPlan(c); return; }
        case 'sync.configure': { const c = await load(cmd.projectId); await c.sync!.configure(cmd.settings); return; }
        case 'sync.now': { const c = await load(cmd.projectId); await c.sync!.syncNow(); return; }
        case 'sync.push': { const c = await load(cmd.projectId); await c.sync!.push(); return; }
        case 'team.load': { const c = await load(cmd.projectId); c.sync!.emitState(); c.sync!.emitStatusNow(); return; }
        case 'team.setOwner': { const c = await load(cmd.projectId); await c.sync!.setOwner(cmd.moduleName, cmd.github); return; }
        case 'team.setMembers': { const c = await load(cmd.projectId); await c.sync!.setMembers(cmd.members); return; }
        case 'team.distribute': { const c = await load(cmd.projectId); await c.sync!.proposeDistribution(); return; }
        case 'team.applyOwners': { const c = await load(cmd.projectId); await c.sync!.applyOwners(cmd.owners); return; }
        case 'team.taklif': { const c = await load(cmd.projectId); await c.sync!.answerTaklif(cmd.id, cmd.accept); return; }
        case 'approval.answer': pending.get(cmd.requestId)?.(cmd.approved); return;
      }
    } catch (e: any) { emitScoped((cmd as any).projectId)({ type: 'error', message: String(e?.message ?? e) }); }
  }

  const execGitOut = (cwd: string, args: string[]) => new Promise<string>((res, rej) => execFile('git', args, { cwd, timeout: 10000 }, (e, out) => e ? rej(e) : res(String(out))));
  const cloudSvc = new Cloud(opts.cloudDeps);
  const cloudCtx = async (pid: string) => { const p = await db.getProject(pid); if (!p) throw new Error('Loyiha topilmadi'); const s = await db.getSyncSettings(pid);
    let url = s.remoteUrl;
    if (!url) { // repo gooma'dan tashqarida ulangan bo'lishi mumkin — papkadagi haqiqiy `origin` ni olamiz va eslab qolamiz
      try { url = (await execGitOut(p.path, ['remote', 'get-url', 'origin'])).trim() || undefined; } catch { url = undefined; }
      if (url && slugFromRemote(url)) await db.setSyncSettings(pid, { remoteUrl: url }).catch(() => {});
    }
    return { path: p.path, name: p.name, url, repo: slugFromRemote(url) }; };
  const noRepo = { ok: false as const, error: 'Avval GitHub repo ulang (1-qadam)' };
  const cloud: CloudBridge = {
    async info(pid) { const c = await cloudCtx(pid); return cloudSvc.info(c.path, c.url); },
    async createRepo(pid) {
      const c = await cloudCtx(pid); const r = await cloudSvc.createRepo(c.path, c.name);
      if (r.ok && r.url) await db.setSyncSettings(pid, { remoteUrl: r.url });
      return r.ok ? { ok: true, repo: r.repo } : { ok: false, error: r.error };
    },
    async installWorkflow(pid, model) { const c = await cloudCtx(pid); if (!c.repo) return noRepo; return cloudSvc.installWorkflow(c.path, c.repo, { model }); },
    async setSecret(pid, token) { const c = await cloudCtx(pid); if (!c.repo) return noRepo; return cloudSvc.setSecret(c.repo, token); },
    async tasks(pid) { const c = await cloudCtx(pid); if (!c.repo) return { ...noRepo, tasks: [] }; return cloudSvc.tasks(c.repo); },
    async merge(pid, pr) { const c = await cloudCtx(pid); if (!c.repo) return noRepo; return cloudSvc.merge(c.repo, pr); },
    async comment(pid, n, text) { const c = await cloudCtx(pid); if (!c.repo) return noRepo; return cloudSvc.comment(c.repo, n, text); },
    async createTask(pid, title, body) { const c = await cloudCtx(pid); if (!c.repo) return noRepo; return cloudSvc.createTask(c.repo, title, body); },
  };
  const cloudPlus: Engine['cloudPlus'] = {
    async enableAll(pid, key, model) {
      const c = await cloudCtx(pid); const r = await cloudSvc.enableAll({ path: c.path, name: c.name, url: c.url, key, model });
      if (r.url && r.url !== c.url) await db.setSyncSettings(pid, { remoteUrl: r.url }).catch(() => {});
      return r;
    },
    async keyHealth(pid) { const c = await cloudCtx(pid); if (!c.repo) return { state: 'unknown', detail: 'Repo ulanmagan' }; return cloudSvc.keyHealth(c.repo); },
  };
  const ghTeam = new GhTeam();
  const github: Engine['github'] = {
    verify: (url) => verifyRemote(url),
    identity: () => localIdentity(),
    searchUsers: (q) => ghTeam.searchUsers(q),
    async invite(pid, login, roles) {
      const c = await load(pid); const url = c.sync!.settings.remoteUrl;
      if (!c.sync!.isOwner) return { ok: false, error: "Faqat loyiha egasi jamoadosh taklif qila oladi" };
      const r = await ghTeam.invite(repoSlug(url), login);
      if (!r.ok) return r;
      try { await c.sync!.addMember({ name: login.replace(/^@/, ''), github: login.replace(/^@/, ''), roles: roles as RoleId[] }); c.feed('Jamoa', `${login} GitHub'da taklif qilindi (${roles.join(', ') || 'rol belgilanmagan'})`, '#7FB2FF'); return { ok: true }; }
      catch (e: any) { return { ok: false, error: String(e?.message ?? e) }; }
    },
    async inviteStatus(pid) {
      const c = await load(pid);
      return ghTeam.inviteStatus(repoSlug(c.sync!.settings.remoteUrl), c.sync!.team.members.map((m) => m.github));
    },
    invitations: () => ghTeam.invitations(),
    declineInvitation: (id) => ghTeam.decline(Number(id)),
    async acceptInvitation(id, dest) {
      const list = await ghTeam.invitations();
      const inv = list.items.find((x) => x.id === Number(id));
      if (!inv) return { ok: false, error: list.error ?? 'Taklif topilmadi (allaqachon qabul qilingan bo‘lishi mumkin)' };
      const a = await ghTeam.accept(inv.id);
      if (!a.ok) return a;
      const name = inv.repo.split('/').pop()!.replace(/\.git$/, '');
      return github.clone(inv.cloneUrl, dest?.trim() || join(homedir(), 'gooma-loyihalar', name), name);
    },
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
    db, send, limiter, github, cloud, cloudPlus,
    listProjects: () => db.listProjects(),
    authStatus: () => authStatus(opts.claudeBin, opts.claudeEnv),
    login: () => login(opts.claudeBin, opts.claudeEnv),
    async switchAccount() {
      if (opts.dryRun) return { ok: true };
      const out = await logout(opts.claudeBin, opts.claudeEnv);
      if (!out.ok) return out;
      latestLimits = undefined; lastRefresh = 0;
      const r = await login(opts.claudeBin, opts.claudeEnv);
      if (r.ok) void (this as unknown as Engine).refreshLimits().catch(() => {});
      return r;
    },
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
          out.push({ projectId: p.id, phase: p.status === 'done' ? 'done' : ms.length ? 'building' : 'planning', progress: w ? Math.round(ms.reduce((a, m) => a + m.estimateMin * m.progress, 0) / w) : 0, remainingMin: ms.reduce((a, m) => a + m.remainingMin, 0), activeAgents: 0, totalAgents: 0, needsUser: 0, ...(existsSync(p.path) ? {} : { missing: true }) });
          continue;
        }
        const s = c.progress.snapshot ?? (await c.progress.flush());
        const agents = [...c.agents.values()];
        out.push({ projectId: p.id, phase: s?.phase ?? 'planning', progress: s?.progress ?? 0, remainingMin: s?.remainingMin ?? 0, activeAgents: agents.filter((a) => a.busy).length, totalAgents: agents.length, lastActivity: c.lastActivity, needsUser: c.decisions.size, ...(c.missing || !existsSync(p.path) ? { missing: true } : {}) });
      }
      return out;
    },
    async shutdown() {
      if (limitTimer) clearTimeout(limitTimer); clearInterval(rootTimer);
      for (const c of ctxs.values()) { c.scheduler.stopped = true; c.scheduler.paused = true; c.reports.stop(); c.decisions.stop(); c.progress.stop(); c.sync?.stop(); }
      for (const ac of inflight) ac.abort();
      await Promise.all([...ctxs.values()].map((c) => c.scheduler.settle(4000)));
      ctxs.clear(); opts = { ...opts, cipher: undefined }; await db.close(); },
  };
}
