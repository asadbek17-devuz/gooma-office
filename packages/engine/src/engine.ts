import { createDb, type Db, type FieldCipher } from '@gooma/db';
import { ROLES, type AgentInfo, type ApprovalRequest, type EngineCommand, type OfficeEvent, type Project, type ProjectLiveStatus, type ScopedEvent, type RoleId, type TeamConfig } from '@gooma/shared';
import { authStatus, login } from './auth.js';
import { createClaudeRunner, type Runner } from './claude-runner.js';
import { runTask } from './executor.js';
import { createFakeRunner } from './fake-runner.js';
import { Decisions } from './decisions.js';
import { ensureMemory, updateMemory } from './memory.js';
import { buildFromArchitecture, groupIntoModules, runArchitecture } from './architect.js';
import { Limiter } from './limiter.js';
import { createPlanTasks, planFromPrompt, type Plan } from './pm.js';
import { Progress } from './progress.js';
import { Reports } from './reports.js';
import { Saver } from './saver.js';
import { Scheduler } from './scheduler.js';
import type { AgentState, ProjectCtx } from './types.js';
import { ensureRepo } from './worktrees.js';

/**
 * Eslatma (xavfsizlik): bazadagi maxfiy maydonlar shifrlanadi, LEKIN loyiha papkasidagi fayllar
 * (LOYIHA.md, ARXITEKTURA.md, docs/reports/*.md) ochiq matn bo'lib qoladi — agentlar ularni o'qishi shart.
 */
export interface EngineOptions { /** Foydalanuvchi id (loyihalar egasi). */ ownerId?: string; /** Maydon shifrlovchi (login'dan keyin @gooma/auth beradi). */ cipher?: FieldCipher; /** Har bir claude jarayoni muhitiga qo'shiladi (masalan CLAUDE_CONFIG_DIR). */ claudeEnv?: Record<string, string>; databaseUrl?: string; claudeBin?: string; onEvent: (e: ScopedEvent) => void; /** Bir vaqtdagi claude jarayonlari soni (barcha loyihalar bo'yicha). Standart: GOOMA_MAX_PARALLEL yoki 6. */ maxParallel?: number; onApproval?: (r: ApprovalRequest) => Promise<boolean>; dryRun?: boolean; /** Foydalanuvchi qarorga javob bermasa, PM tavsiyasi qo'llanadigan muddat (ms). Standart 10 daqiqa; 0 = o'chirilgan. */ choiceTimeoutMs?: number; }
export interface Engine {
  send(cmd: EngineCommand): Promise<void>;
  listProjects(): Promise<Project[]>;
  authStatus(): Promise<{ loggedIn: boolean; account?: string }>;
  login(): Promise<{ ok: boolean; error?: string }>;
  liveStatus(): Promise<ProjectLiveStatus[]>;
  shutdown(): Promise<void>;
}
/** Test va CLI uchun: Engine + idle(). */
export interface EngineInternal extends Engine { idle(): Promise<void>; db: Db; limiter: Limiter }

export async function createEngineInternal(opts: EngineOptions): Promise<EngineInternal> {
  const db = await createDb({ url: opts.databaseUrl, ownerId: opts.ownerId, cipher: opts.cipher });
  const delayMs = opts.dryRun ? 3 : 250;
  const runner: Runner = opts.dryRun ? createFakeRunner(delayMs, opts.claudeEnv) : createClaudeRunner(opts.claudeBin, opts.claudeEnv);
  const saver = new Saver();
  const ctxs = new Map<string, ProjectCtx>();
  const pending = new Map<string, (ok: boolean) => void>();
  const limiter = new Limiter(Math.max(1, opts.maxParallel ?? (Number(process.env.GOOMA_MAX_PARALLEL) || 6)));
  const emitScoped = (projectId?: string) => (e: OfficeEvent) => opts.onEvent(projectId ? { ...e, projectId } : e);
  const emit = emitScoped();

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
    const ctx = { project, db, runner: limiter.wrap(runner, projectId), saver, bg: new Set<Promise<unknown>>(), agents: new Map<string, AgentState>(), delayMs, askApproval } as ProjectCtx;
    const scoped = emitScoped(projectId);
    ctx.emit = (e) => { scoped(e); if (e.type === 'agent.status' && e.bubble) ctx.progress.noteBubble(e.agentId, e.bubble); };
    ctx.progress = new Progress(ctx, opts.dryRun ? 15 : 500);
    await ctx.progress.load();
    ctx.feed = (who, text, color) => {
      ctx.lastActivity = `${who}: ${text}`;
      scoped({ type: 'feed', at: new Date().toISOString(), who, text, color });
      db.appendFeed(project.id, who, text, color).catch(() => {});
    };
    ctx.scheduler = new Scheduler(ctx, (a, t) => runTask(ctx, a, t));
    ctx.reports = new Reports(ctx);
    const afterDecisions: (() => void)[] = [];
    ctx.afterDecisions = afterDecisions;
    ctx.decisions = new Decisions(ctx, opts.choiceTimeoutMs ?? 600_000);
    ctx.decisions.onSettled = () => { for (const f of afterDecisions.splice(0)) f(); };
    ctx.scheduler.onTaskDone = async (t, out) => { await updateMemory(ctx, t.title, out); await ctx.reports.onTaskDone(); };
    ctx.scheduler.paused = project.status === 'paused';
    ctxs.set(projectId, ctx);
    await ensureRepo(project.path).catch((e) => ctx.emit({ type: 'error', message: `git: ${e?.message ?? e}` }));
    await ensureMemory(project.path, project.name);
    await reconcileAgents(ctx);
    ctx.reports.start();
    return ctx;
  }

  function track(ctx: ProjectCtx, fn: Promise<void>): void {
    const p: Promise<void> = fn.catch((e: any) => ctx.emit({ type: 'error', message: `Arxitektor: ${e?.message ?? e}` })).finally(() => ctx.bg.delete(p));
    ctx.bg.add(p);
  }

  async function startArchitecture(ctx: ProjectCtx, request: string, plan: Plan): Promise<void> {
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
          const pm = ctx.agents.get('pm-1')!;
          ctx.feed('Siz', cmd.text, '#F2F2F2');
          ctx.emit({ type: 'agent.status', agentId: pm.info.id, status: 'thinking', bubble: 'Reja tuzmoqda…' });
          try {
            ctx.progress.setBase('planning');
            const hasArch = (ctx.project.team.architect ?? 0) > 0 && ctx.agents.has('architect-1');
            const { plan, tasks, questions, choices } = await planFromPrompt(ctx, cmd.text, !hasArch);
            await ctx.decisions.add(choices);
            if (hasArch) {
              ctx.feed('PM', 'Talablar va qarorlar arxitektorga topshirildi', '#FF5A1F');
              const go = () => track(ctx, startArchitecture(ctx, cmd.text, plan));
              if (ctx.decisions.size === 0) go(); else ctx.afterDecisions.push(go);
            } else {
              for (const t of tasks) ctx.emit({ type: 'task.created', task: t });
              ctx.feed('PM', tasks.length ? `${tasks.length} ta vazifa yaratildi` : "Vazifa yaratilmadi", '#FF5A1F');
              await groupIntoModules(ctx, tasks);
              ctx.progress.setBase('building');
            }
            for (const q of questions) ctx.feed('PM', `Savol: ${q}`, '#FF5A1F');
            ctx.emit({ type: 'agent.status', agentId: pm.info.id, status: questions.length ? 'waiting' : 'idle', bubble: questions[0] });
            ctx.scheduler.kick();
          } catch (e: any) {
            ctx.emit({ type: 'agent.status', agentId: pm.info.id, status: 'error', bubble: 'Reja tuzilmadi' });
            ctx.emit({ type: 'error', message: `PM: ${e?.message ?? e}` });
          }
          return;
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
        case 'approval.answer': pending.get(cmd.requestId)?.(cmd.approved); return;
      }
    } catch (e: any) { emitScoped((cmd as any).projectId)({ type: 'error', message: String(e?.message ?? e) }); }
  }

  return {
    db, send, limiter,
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
    async shutdown() { for (const c of ctxs.values()) { c.reports.stop(); c.decisions.stop(); c.progress.stop(); c.scheduler.paused = true; } ctxs.clear(); opts = { ...opts, cipher: undefined }; await db.close(); },
  };
}
