import { ROLES, type RoleId, type Task } from '@gooma/shared';
import type { AgentState, ProjectCtx } from './types.js';

/** Bajarilgach tester/xavfsizlik tekshiruvi kerak bo'ladigan rollar. */
export const REVIEWED_ROLES: RoleId[] = ['frontend', 'backend', 'mobile', 'designer', 'server', 'integration'];
const FOLLOW_ROLES: RoleId[] = ['tester', 'security'];
/** Xavfsizlik auditi faqat shu mavzular bo'lsa. */
// Faqat vazifa SARLAVHALARIdan tekshiriladi (promptlarda "token", "baza" kabi so'zlar tasodifan uchraydi — kalkulyator tokenlari va h.k.).
const RISKY_RE = /\bauth|login|parol|password|to['‘’]?lov|payment|\bserver|\bapi\b|backend|ma['‘’]?lumotlar bazasi|database|\bsql\b|endpoint|jwt|session/i;
const SATISFIED = new Set(['done', 'testing', 'review']);

export type Executor = (agent: AgentState, task: Task) => Promise<{ ok: boolean; output: string }>;

export class Scheduler {
  paused = false;
  /** Reja tasdig'ini kutmoqda: dev vazifalar boshlanmaydi. */
  gated = false;
  /** shutdown: to'xtatilgan vazifalar holati o'zgartirilmaydi (keyingi ochilishda queued bo'ladi). */
  stopped = false;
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

  /** Ishlayotgan vazifalar tugashini (yoki muddatni) kutadi. */
  async settle(ms: number): Promise<void> { await Promise.race([Promise.allSettled([...this.active]), new Promise((r) => setTimeout(r, ms))]); }

  /** Byudjet: reja tuzilgach yagona yangi vazifa — yiqilgan test uchun modul boshiga BITTA tuzatish. */
  private async fixRound(task: Task): Promise<void> {
    const { ctx } = this;
    if (task.role !== 'tester' || !task.moduleId) return;
    const all = await ctx.db.listTasks(ctx.project.id);
    if (all.some((t) => t.moduleId === task.moduleId && t.title.startsWith('Tuzatish:'))) return;
    const dev = all.filter((t) => t.moduleId === task.moduleId && !FOLLOW_ROLES.includes(t.role));
    const role = dev.find((t) => [...ctx.agents.values()].some((a) => a.info.role === t.role))?.role;
    if (!role) return;
    const out = ((await ctx.db.getTaskOutput(task.id)) ?? '').slice(0, 1500);
    const fx = await ctx.db.createTask({ projectId: ctx.project.id, title: `Tuzatish: ${task.title}`, role, prompt: `Test yiqildi. Faqat yiqilgan testlarni tuzating, yangi funksiya qo'shmang.\n\nTest natijasi:\n${out}`, dependsOn: [task.id], moduleId: task.moduleId, estimateMin: Math.max(2, Math.round(((task as any).estimateMin || 5))) });
    ctx.emit({ type: 'task.created', task: fx }); ctx.progress.noteTask(fx);
    ctx.feed('PM', `Test yiqildi — "${task.title}" uchun bitta tuzatish vazifasi qo'shildi`, '#FF5A1F');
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
    if (this.paused || this.gated) return;
    const { ctx } = this;
    if (ctx.rootOk && !ctx.rootOk()) return;
    const tasks = await ctx.db.listTasks(ctx.project.id);
    const byId = new Map(tasks.map((t) => [t.id, t]));
    // Jamoa rejimi: faqat o'zimizga tegishli (yoki belgilanmagan) modullar vazifalari bajariladi
    const sync = ctx.sync?.active ? ctx.sync : undefined;
    const modName = sync ? new Map((await ctx.db.listModules(ctx.project.id)).map((m) => [m.id, m.name])) : undefined;
    for (const t of tasks) {
      if (t.status !== 'queued' || this.held.has(t.id)) continue;
      if (sync && t.moduleId && !sync.shouldRun(modName?.get(t.moduleId), t.moduleId)) continue;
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
      if (this.stopped) return;
      if (ctx.missing) { await this.set(task, { status: 'queued', progress: 0, assigneeId: undefined }); return; }
      await ctx.db.updateTask(task.id, { output: res.output });
      if (!res.ok) { await this.set(task, { status: 'failed' }); await this.settleParents(task); await this.fixRound(task); return; }
      if (REVIEWED_ROLES.includes(task.role)) {
        await this.createFollowUps(task);
        await this.set(task, { status: 'done', progress: 100 });
      } else await this.set(task, { status: 'done', progress: 100 });
      await this.settleParents(task);
      await this.onTaskDone?.(task, res.output);
    } catch (e: any) {
      if (this.stopped) return;
      if (ctx.missing) { await this.set(task, { status: 'queued', progress: 0, assigneeId: undefined }); return; }
      await this.set(task, { status: 'failed' });
      ctx.emit({ type: 'error', message: `${task.title}: ${e?.message ?? e}` });
    }
  }

  /** Modul tugaganda BITTA test vazifasi; barcha dev ishlar tugaganda (faqat xavfli mavzuda) BITTA xavfsizlik auditi. */
  private async createFollowUps(task: Task): Promise<void> {
    const { ctx } = this; const pid = ctx.project.id;
    const all = await ctx.db.listTasks(pid);
    const isDone = (t: Task) => t.id === task.id || t.status === 'done';
    const dev = all.filter((t) => !FOLLOW_ROLES.includes(t.role));
    const has = (r: RoleId) => [...ctx.agents.values()].some((a) => a.info.role === r);
    const mk = async (role: RoleId, title: string, prompt: string, deps: Task[], moduleId: string | undefined, estimateMin: number) => {
      const t = await ctx.db.createTask({ projectId: pid, title, role, prompt, dependsOn: deps.map((d) => d.id), moduleId, estimateMin });
      ctx.emit({ type: 'task.created', task: t }); ctx.progress.noteTask(t);
    };
    if (has('tester') && task.moduleId) {
      const mine = dev.filter((t) => t.moduleId === task.moduleId);
      if (mine.every(isDone) && !all.some((t) => t.moduleId === task.moduleId && t.role === 'tester')) {
        const est = mine.reduce((a, t) => a + ((t as any).estimateMin || 5), 0);
        await mk('tester', `Test: ${mine.length > 1 ? 'modul' : task.title}`, `Quyidagi vazifalar bajarildi: ${mine.map((t) => `"${t.title}"`).join(', ')}. O'zgarishlar uchun testlar yozing va ishga tushiring.\n\nVazifalar:\n${mine.map((t) => `- ${t.title}: ${t.prompt}`).join('\n').slice(0, 2500)}`, mine, task.moduleId, Math.max(1, Math.round(est * 0.2)));
      }
    }
    if (has('security') && dev.every(isDone) && !all.some((t) => t.role === 'security') && RISKY_RE.test(dev.map((t) => t.title).join(' '))) {
      await mk('security', 'Xavfsizlik auditi', `Loyiha o'zgarishlarini xavfsizlik nuqtai nazaridan tekshiring (faqat o'qing):\n${dev.map((t) => `- ${t.title}`).join('\n').slice(0, 1500)}`, dev, task.moduleId, 5);
    }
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
