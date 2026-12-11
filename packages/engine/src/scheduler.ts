import { ROLES, type RoleId, type Task } from '@gooma/shared';
import type { AgentState, ProjectCtx } from './types.js';

/** Bajarilgach tester/xavfsizlik tekshiruvi kerak bo'ladigan rollar. */
export const REVIEWED_ROLES: RoleId[] = ['frontend', 'backend', 'mobile', 'designer', 'server', 'integration'];
const FOLLOW_ROLES: RoleId[] = ['tester', 'security'];
const SATISFIED = new Set(['done', 'testing', 'review']);

export type Executor = (agent: AgentState, task: Task) => Promise<{ ok: boolean; output: string }>;

export class Scheduler {
  paused = false;
  /** Foydalanuvchi qarorini kutayotgan vazifalar — ishga tushirilmaydi. */
  held = new Set<string>();
  onTaskDone?: (t: Task, output: string) => Promise<void> | void;
  private ticking = false; private again = false; private active = new Set<Promise<void>>();
  constructor(private ctx: ProjectCtx, private execute: Executor) {}

  kick(): void {
    if (this.ticking) { this.again = true; return; }
    this.ticking = true;
    this.tick().catch((e) => this.ctx.emit({ type: 'error', message: String(e?.message ?? e) }))
      .finally(() => { this.ticking = false; if (this.again) { this.again = false; this.kick(); } });
  }

  async drain(): Promise<void> {
    let quiet = 0;
    while (quiet < 3) {
      await new Promise((r) => setTimeout(r, 25));
      quiet = !this.ticking && !this.again && this.active.size === 0 ? quiet + 1 : 0;
    }
  }

  private async set(t: Task, patch: Parameters<ProjectCtx['db']['updateTask']>[1]): Promise<Task> {
    const u = (await this.ctx.db.updateTask(t.id, patch)) ?? t;
    this.ctx.emit({ type: 'task.updated', task: u });
    this.ctx.progress.noteTask(u);
    return u;
  }

  private async tick(): Promise<void> {
    if (this.paused) return;
    const { ctx } = this;
    const tasks = await ctx.db.listTasks(ctx.project.id);
    const byId = new Map(tasks.map((t) => [t.id, t]));
    for (const t of tasks) {
      if (t.status !== 'queued' || this.held.has(t.id)) continue;
      const deps = t.dependsOn.map((d) => byId.get(d));
      if (deps.some((d) => !d || d.status === 'failed' || d.status === 'blocked')) {
        await this.set(t, { status: 'blocked' });
        ctx.feed('PM', `"${t.title}" bloklandi: bog'liq vazifa bajarilmadi`, '#FF5A1F');
        continue;
      }
      if (!deps.every((d) => d && SATISFIED.has(d.status))) continue;
      const ofRole = [...ctx.agents.values()].filter((a) => a.info.role === t.role);
      if (!ofRole.length) {
        await this.set(t, { status: 'blocked' });
        ctx.feed('PM', `"${t.title}": ${ROLES[t.role].title} jamoada yo'q — vazifa bloklandi`, '#FF5A1F');
        continue;
      }
      const agent = ofRole.find((a) => !a.busy);
      if (!agent) continue;
      agent.busy = true;
      const running = await this.set(t, { status: 'in_progress', assigneeId: agent.info.id, progress: 10 });
      const p: Promise<void> = this.run(agent, running).finally(() => { agent.busy = false; this.active.delete(p); this.kick(); });
      this.active.add(p);
    }
  }

  private async run(agent: AgentState, task: Task): Promise<void> {
    const { ctx } = this;
    try {
      const res = await this.execute(agent, task);
      await ctx.db.updateTask(task.id, { output: res.output });
      if (!res.ok) { await this.set(task, { status: 'failed' }); await this.settleParents(task); return; }
      if (REVIEWED_ROLES.includes(task.role)) {
        const follow = await this.createFollowUps(task);
        await this.set(task, follow ? { status: 'testing', progress: 80 } : { status: 'done', progress: 100 });
      } else await this.set(task, { status: 'done', progress: 100 });
      await this.settleParents(task);
      await this.onTaskDone?.(task, res.output);
    } catch (e: any) {
      await this.set(task, { status: 'failed' });
      ctx.emit({ type: 'error', message: `${task.title}: ${e?.message ?? e}` });
    }
  }

  private async createFollowUps(task: Task): Promise<boolean> {
    const { ctx } = this;
    const has = (r: RoleId) => [...ctx.agents.values()].some((a) => a.info.role === r);
    let any = false;
    const mk = async (role: RoleId, title: string, prompt: string) => {
      const t = await ctx.db.createTask({ projectId: ctx.project.id, title, role, prompt, dependsOn: [task.id], moduleId: task.moduleId, estimateMin: task.moduleId ? Math.max(1, Math.round(((task as any).estimateMin || 5) * 0.2)) : 0 });
      ctx.emit({ type: 'task.created', task: t }); ctx.progress.noteTask(t); any = true;
    };
    if (has('tester')) await mk('tester', `Test: ${task.title}`, `"${task.title}" vazifasi bajarildi. O'zgarishlar uchun testlar yozing va ishga tushiring.\n\nAsl vazifa:\n${task.prompt}`);
    if (has('security')) await mk('security', `Xavfsizlik: ${task.title}`, `"${task.title}" o'zgarishlarini xavfsizlik nuqtai nazaridan tekshiring (faqat o'qing).\n\nAsl vazifa:\n${task.prompt}`);
    return any;
  }

  /** Tester/xavfsizlik vazifasi tugagach, asosiy vazifa holatini yangilaydi: testing → review → done. */
  private async settleParents(child: Task): Promise<void> {
    if (!FOLLOW_ROLES.includes(child.role)) return;
    const all = await this.ctx.db.listTasks(this.ctx.project.id);
    for (const pid of child.dependsOn) {
      const parent = all.find((t) => t.id === pid);
      if (!parent || !['testing', 'review'].includes(parent.status)) continue;
      const kids = all.filter((t) => t.dependsOn.includes(pid) && FOLLOW_ROLES.includes(t.role));
      const fresh = kids;
      if (fresh.some((k) => k.status === 'failed')) await this.set(parent, { status: 'failed' });
      else if (fresh.every((k) => k.status === 'done')) await this.set(parent, { status: 'done', progress: 100 });
      else if (fresh.some((k) => k.status === 'done')) await this.set(parent, { status: 'review', progress: 90 });
    }
  }
}
