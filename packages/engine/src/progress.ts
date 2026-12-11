import type { ModuleInfo, ModuleStatus, ProjectProgress, Task } from '@gooma/shared';
import type { ProjectCtx } from './types.js';

const FOLLOW = new Set(['tester', 'security']);
const ACTIVE = new Set(['queued', 'in_progress', 'testing', 'review']);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Loyiha progressi: modullar, vaqt baholari, bosqich. Hodisalar ≤ 1/intervalMs tezlikda yuboriladi. */
export class Progress {
  base: 'planning' | 'architecture' | 'building' = 'planning';
  doc?: string;
  snapshot?: ProjectProgress;
  private mods: ModuleInfo[] = [];
  private times = new Map<string, { start?: number; end?: number }>();
  private bubbles = new Map<string, string>();
  private persisted = new Map<string, string>();
  private timer?: NodeJS.Timeout; private last = 0; private stopped = false;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private ctx: ProjectCtx, private intervalMs = 500) {}

  async load(): Promise<void> {
    this.mods = await this.ctx.db.listModules(this.ctx.project.id);
    for (const m of this.mods) this.persisted.set(m.id, JSON.stringify(m));
    if (this.mods.length) this.base = 'building';
  }
  addModule(m: ModuleInfo): void { this.mods.push(m); this.touch(); }
  setBase(b: Progress['base']): void { this.base = b; this.touch(); }
  noteTask(t: Task): void {
    const tm = this.times.get(t.id) ?? {}; const now = Date.now();
    if (t.status !== 'queued' && t.status !== 'blocked' && tm.start === undefined) tm.start = now;
    if ((t.status === 'done' || t.status === 'failed') && tm.end === undefined) tm.end = now;
    this.times.set(t.id, tm); this.touch();
  }
  noteBubble(agentId: string, text: string): void { if (this.bubbles.get(agentId) !== text) { this.bubbles.set(agentId, text); this.touch(); } }
  stop(): void { this.stopped = true; if (this.timer) clearTimeout(this.timer); }

  touch(): void {
    if (this.stopped || this.timer) return;
    const wait = this.last + this.intervalMs - Date.now();
    this.timer = setTimeout(() => { this.timer = undefined; void this.flush(); }, Math.max(0, wait));
    this.timer.unref?.();
  }

  /** Hozirgi holatni hisoblab, hodisa yuboradi (idle() va liveStatus() ham shuni chaqiradi). */
  flush(): Promise<ProjectProgress | undefined> {
    this.chain = this.chain.then(() => this.compute()).catch(() => undefined);
    return this.chain as Promise<ProjectProgress | undefined>;
  }

  private async compute(): Promise<ProjectProgress | undefined> {
    if (this.stopped) return this.snapshot;
    const { ctx } = this; const now = Date.now();
    this.last = now;
    const tasks = await ctx.db.listTasks(ctx.project.id);
    for (const t of tasks) if (t.status !== 'queued') this.noteTimes(t, now);
    const est = (t: { estimateMin?: number }) => (t.estimateMin && t.estimateMin > 0 ? t.estimateMin : 5);
    const pct = (t: Task) => (t.status === 'done' ? 100 : t.status === 'queued' || t.status === 'blocked' || t.status === 'failed' ? 0 : Math.min(99, Math.max(0, t.progress)));
    const mins = (t: Task) => { const tm = this.times.get(t.id); return tm?.start === undefined ? 0 : ((tm.end ?? now) - tm.start) / 60000; };
    // kuzatilgan tezlik koeffitsienti: haqiqiy/baho (tugagan vazifalar bo'yicha), 0.5..3
    let act = 0, planned = 0;
    for (const t of tasks) { const tm = this.times.get(t.id); if (t.moduleId && t.status === 'done' && tm?.start !== undefined && tm.end !== undefined) { act += mins(t); planned += est(t); } }
    const factor = planned > 0 ? Math.min(3, Math.max(0.5, act / planned)) : 1;
    let W = 0, P = 0, spent = 0, remaining = 0;
    for (const m of this.mods) {
      const mt = tasks.filter((t) => t.moduleId === m.id);
      if (!mt.length) { remaining += m.remainingMin; spent += m.spentMin; continue; }
      const w = mt.reduce((a, t) => a + est(t), 0);
      const p = mt.reduce((a, t) => a + est(t) * pct(t), 0);
      const dev = mt.filter((t) => !FOLLOW.has(t.role));
      const done = mt.filter((t) => t.status === 'done').length;
      let status: ModuleStatus = 'planned';
      if (done === mt.length) status = 'done';
      else if (mt.some((t) => t.status === 'failed' || t.status === 'blocked')) status = 'blocked';
      else if (dev.every((t) => t.status === 'done' || t.status === 'testing' || t.status === 'review')) status = 'testing';
      else if (mt.some((t) => t.status !== 'queued')) status = 'in_progress';
      const running = mt.find((t) => t.status === 'in_progress' && t.assigneeId && this.bubbles.get(t.assigneeId));
      m.status = status; m.progress = r2(p / w); m.tasksDone = done; m.tasksTotal = mt.length;
      m.current = status === 'done' ? undefined : running ? this.bubbles.get(running.assigneeId!) : undefined;
      m.spentMin = r2(mt.reduce((a, t) => a + mins(t), 0));
      m.remainingMin = r2(mt.reduce((a, t) => a + est(t) * (1 - pct(t) / 100), 0) * factor);
      if (m.estimateMin < w) m.estimateMin = w;
      W += w; P += p; spent += m.spentMin; remaining += m.remainingMin;
    }
    const dev = tasks.filter((t) => !FOLLOW.has(t.role));
    let phase: ProjectProgress['phase'] = this.base;
    if (this.base === 'building') {
      if (!tasks.some((t) => ACTIVE.has(t.status))) phase = 'done';
      else if (!dev.some((t) => t.status === 'queued' || t.status === 'in_progress') && tasks.some((t) => FOLLOW.has(t.role) && ACTIVE.has(t.status))) phase = 'testing';
      else phase = 'building';
    }
    const snap: ProjectProgress = { projectId: ctx.project.id, phase, progress: W ? r2(P / W) : phase === 'done' && !this.mods.length ? 100 : 0, spentMin: r2(spent), remainingMin: r2(remaining), modules: this.mods.map((m) => ({ ...m })), architectureDoc: this.doc };
    this.snapshot = snap;
    ctx.emit({ type: 'progress', progress: snap });
    for (const m of this.mods) {
      const j = JSON.stringify(m);
      if (this.persisted.get(m.id) !== j) { this.persisted.set(m.id, j); ctx.db.updateModule(m.id, m).catch(() => {}); }
    }
    return snap;
  }

  private noteTimes(t: Task, now: number): void {
    const tm = this.times.get(t.id) ?? {};
    if (tm.start === undefined) tm.start = now;
    if ((t.status === 'done' || t.status === 'failed') && tm.end === undefined) tm.end = now;
    this.times.set(t.id, tm);
  }
}
