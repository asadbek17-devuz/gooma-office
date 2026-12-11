import type { ModuleInfo, ModuleStatus, ProjectProgress, Task } from '@gooma/shared';
import type { ProjectCtx } from './types.js';
import { scheduleSxema } from './archdiagram.js';

const FOLLOW = new Set(['tester', 'security']);
const ACTIVE = new Set(['queued', 'in_progress', 'testing', 'review']);
const r2 = (n: number) => Math.round(n * 100) / 100;

export const INITIAL_SPEED = 0.08, MIN_SPEED = 0.02, MAX_SPEED = 1.5, MAX_ETA_MIN = 720;
/** Arxitektor baholari — odam dasturchi daqiqalari; agent tezlik koeffitsienti (haqiqiy/baho) EWMA bilan o'rganiladi. */
export class Speed {
  factor = INITIAL_SPEED;
  constructor(private alpha = 0.4) {}
  learn(actualMin: number, estimateMin: number): void {
    if (!(estimateMin > 0) || !(actualMin >= 0)) return;
    const r = Math.min(MAX_SPEED, Math.max(MIN_SPEED, actualMin / estimateMin));
    this.factor = Math.min(MAX_SPEED, Math.max(MIN_SPEED, this.factor * (1 - this.alpha) + r * this.alpha));
  }
}
export function niceMin(m: number): number { return m <= 0 ? 0 : m < 10 ? Math.ceil(m) : Math.round(m / 5) * 5; }
/** Qolgan vaqt (daqiqa): sum(qolgan baho*factor)/parallel, kamida eng uzun bog'liqlik zanjiri; <= 12 soat. */
export function etaMinutes(items: { id: string; remaining: number; dependsOn: string[] }[], factor: number, parallel: number): number {
  const live = new Map(items.filter((i) => i.remaining > 0).map((i) => [i.id, i]));
  if (!live.size) return 0;
  let sum = 0; for (const i of live.values()) sum += i.remaining;
  const memo = new Map<string, number>();
  const chain = (id: string, seen: Set<string>): number => {
    const known = memo.get(id); if (known !== undefined) return known;
    const it = live.get(id)!; if (seen.has(id)) return it.remaining; seen.add(id);
    let best = 0; for (const d of it.dependsOn) if (live.has(d)) best = Math.max(best, chain(d, seen));
    seen.delete(id); const v = best + it.remaining; memo.set(id, v); return v;
  };
  let longest = 0; for (const id of live.keys()) longest = Math.max(longest, chain(id, new Set()));
  const raw = Math.max(sum / Math.max(1, parallel), longest) * factor;
  return Math.min(MAX_ETA_MIN, Math.max(1, niceMin(raw)));
}

/** Loyiha progressi: modullar, vaqt baholari, bosqich. Hodisalar ≤ 1/intervalMs tezlikda yuboriladi. */
export class Progress {
  base: 'planning' | 'architecture' | 'awaiting_approval' | 'building' = 'planning';
  doc?: string;
  snapshot?: ProjectProgress;
  private mods: ModuleInfo[] = [];
  private times = new Map<string, { start?: number; end?: number }>();
  private bubbles = new Map<string, string>();
  private persisted = new Map<string, string>();
  private timer?: NodeJS.Timeout; private last = 0; private stopped = false;
  speed = new Speed();
  private learned = new Set<string>();
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private ctx: ProjectCtx, private intervalMs = 500) {}

  async load(): Promise<void> {
    this.mods = await this.ctx.db.listModules(this.ctx.project.id);
    for (const m of this.mods) this.persisted.set(m.id, JSON.stringify(m));
    if (this.mods.length) this.base = 'building';
  }
  removeModules(ids: string[]): void { const s = new Set(ids); this.mods = this.mods.filter((m) => !s.has(m.id)); for (const i of ids) this.persisted.delete(i); this.touch(); }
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
    for (const t of tasks) {
      const tm = this.times.get(t.id);
      if (t.moduleId && t.status === 'done' && !this.learned.has(t.id) && tm?.start !== undefined && tm.end !== undefined) { this.learned.add(t.id); this.speed.learn(mins(t), est(t)); }
    }
    const factor = this.speed.factor;
    let W = 0, P = 0, spent = 0, extra = 0;
    for (const m of this.mods) {
      const mt = tasks.filter((t) => t.moduleId === m.id);
      if (!mt.length) { extra += m.remainingMin; spent += m.spentMin; continue; }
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
      W += w; P += p; spent += m.spentMin;
    }
    const open = tasks.filter((t) => t.moduleId && ACTIVE.has(t.status));
    const roles = new Set(open.map((t) => t.role));
    const cap = Math.max(1, Math.min([...ctx.agents.values()].filter((a) => roles.has(a.info.role)).length, ctx.maxParallel ?? 6));
    const remaining = niceMin(etaMinutes(open.map((t) => ({ id: t.id, remaining: est(t) * (1 - pct(t) / 100), dependsOn: t.dependsOn })), factor, cap) + extra);
    const dev = tasks.filter((t) => !FOLLOW.has(t.role));
    let phase: ProjectProgress['phase'] = this.base;
    if (this.base === 'building') {
      if (!tasks.some((t) => ACTIVE.has(t.status))) phase = 'done';
      else if (!dev.some((t) => t.status === 'queued' || t.status === 'in_progress') && tasks.some((t) => FOLLOW.has(t.role) && ACTIVE.has(t.status))) phase = 'testing';
      else phase = 'building';
    }
    const snap: ProjectProgress = { projectId: ctx.project.id, phase, progress: W ? r2(P / W) : phase === 'done' && !this.mods.length ? 100 : 0, spentMin: r2(spent), remainingMin: Math.min(MAX_ETA_MIN, remaining), modules: this.mods.map((m) => ({ ...m })), architectureDoc: this.doc };
    this.snapshot = snap;
    ctx.emit({ type: 'progress', progress: snap });
    if (this.doc) scheduleSxema(ctx.project.path, snap.modules);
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
