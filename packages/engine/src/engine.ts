import { createDb, type Db } from '@gooma/db';
import { ROLES, type AgentInfo, type ApprovalRequest, type EngineCommand, type OfficeEvent, type Project, type RoleId, type TeamConfig } from '@gooma/shared';
import { authStatus, login } from './auth.js';
import { createClaudeRunner, type Runner } from './claude-runner.js';
import { runTask } from './executor.js';
import { createFakeRunner } from './fake-runner.js';
import { Decisions } from './decisions.js';
import { ensureMemory, updateMemory } from './memory.js';
import { planFromPrompt } from './pm.js';
import { Reports } from './reports.js';
import { Saver } from './saver.js';
import { Scheduler } from './scheduler.js';
import type { AgentState, ProjectCtx } from './types.js';
import { ensureRepo } from './worktrees.js';

export interface EngineOptions { databaseUrl?: string; claudeBin?: string; onEvent: (e: OfficeEvent) => void; onApproval?: (r: ApprovalRequest) => Promise<boolean>; dryRun?: boolean; /** Foydalanuvchi qarorga javob bermasa, PM tavsiyasi qo'llanadigan muddat (ms). Standart 10 daqiqa; 0 = o'chirilgan. */ choiceTimeoutMs?: number; }
export interface Engine {
  send(cmd: EngineCommand): Promise<void>;
  listProjects(): Promise<Project[]>;
  authStatus(): Promise<{ loggedIn: boolean; account?: string }>;
  login(): Promise<{ ok: boolean; error?: string }>;
  shutdown(): Promise<void>;
}
/** Test va CLI uchun: Engine + idle(). */
export interface EngineInternal extends Engine { idle(): Promise<void>; db: Db }

export async function createEngineInternal(opts: EngineOptions): Promise<EngineInternal> {
  const db = await createDb(opts.databaseUrl);
  const delayMs = opts.dryRun ? 3 : 250;
  const runner: Runner = opts.dryRun ? createFakeRunner(delayMs) : createClaudeRunner(opts.claudeBin);
  const saver = new Saver();
  const ctxs = new Map<string, ProjectCtx>();
  const pending = new Map<string, (ok: boolean) => void>();
  const emit = opts.onEvent;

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
    const ctx = { project, db, runner, saver, agents: new Map<string, AgentState>(), delayMs, askApproval } as ProjectCtx;
    ctx.emit = emit;
    ctx.feed = (who, text, color) => {
      emit({ type: 'feed', at: new Date().toISOString(), who, text, color });
      db.appendFeed(project.id, who, text, color).catch(() => {});
    };
    ctx.scheduler = new Scheduler(ctx, (a, t) => runTask(ctx, a, t));
    ctx.reports = new Reports(ctx);
    ctx.decisions = new Decisions(ctx, opts.choiceTimeoutMs ?? 600_000);
    ctx.scheduler.onTaskDone = async (t, out) => { await updateMemory(ctx, t.title, out); await ctx.reports.onTaskDone(); };
    ctx.scheduler.paused = project.status === 'paused';
    ctxs.set(projectId, ctx);
    await ensureRepo(project.path).catch((e) => emit({ type: 'error', message: `git: ${e?.message ?? e}` }));
    await ensureMemory(project.path, project.name);
    await reconcileAgents(ctx);
    ctx.reports.start();
    return ctx;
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
          for (const t of await db.listTasks(cmd.projectId)) emit({ type: 'task.updated', task: t });
          emit({ type: 'usage', usage: await db.getUsage(cmd.projectId) });
          ctx.scheduler.kick(); return;
        }
        case 'user.prompt': {
          const ctx = await load(cmd.projectId);
          const pm = ctx.agents.get('pm-1')!;
          ctx.feed('Siz', cmd.text, '#F2F2F2');
          ctx.emit({ type: 'agent.status', agentId: pm.info.id, status: 'thinking', bubble: 'Reja tuzmoqda…' });
          try {
            const { tasks, questions, choices } = await planFromPrompt(ctx, cmd.text);
            for (const t of tasks) ctx.emit({ type: 'task.created', task: t });
            ctx.feed('PM', tasks.length ? `${tasks.length} ta vazifa yaratildi` : "Vazifa yaratilmadi", '#FF5A1F');
            await ctx.decisions.add(choices);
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
    } catch (e: any) { emit({ type: 'error', message: String(e?.message ?? e) }); }
  }

  return {
    db, send,
    listProjects: () => db.listProjects(),
    authStatus: () => authStatus(opts.claudeBin),
    login: () => login(opts.claudeBin),
    async idle() { await Promise.all([...ctxs.values()].map((c) => c.scheduler.drain())); },
    async shutdown() { for (const c of ctxs.values()) { c.reports.stop(); c.decisions.stop(); c.scheduler.paused = true; } await db.close(); },
  };
}
