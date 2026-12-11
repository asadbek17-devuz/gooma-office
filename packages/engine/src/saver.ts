import { ROLES, modelForMode, type ClaudeLimits, type ModelTier, type OfficeEvent, type RoleId, type SaverMode, type Task, type UsageStats } from '@gooma/shared';
import type { ProjectCtx } from './types.js';

export const TOKEN_BUDGET = Number(process.env.GOOMA_TOKEN_BUDGET ?? 2_000_000);
const BUDGETS: Record<SaverMode, { memory: number; deps: number; maxTurns: number }> = {
  saver: { memory: 2500, deps: 1500, maxTurns: 25 },
  balanced: { memory: 6000, deps: 3000, maxTurns: 40 },
  power: { memory: 16000, deps: 8000, maxTurns: 80 },
};
export const budgets = (m: SaverMode) => BUDGETS[m];
export const estTokens = (s: string) => Math.ceil(s.length / 4);

export class LoopGuard {
  private last = ''; private repeats = 0; private turns = 0;
  constructor(private maxTurns: number, private maxRepeat = 4) {}
  /** Sabab matnini qaytaradi, agent to'xtatilishi kerak bo'lsa. */
  tool(name: string, input: unknown): string | undefined {
    const sig = name + JSON.stringify(input);
    this.repeats = sig === this.last ? this.repeats + 1 : 1; this.last = sig;
    if (++this.turns > this.maxTurns) return `juda ko'p qadam (${this.maxTurns})`;
    if (this.repeats >= this.maxRepeat) return `bir xil chaqiruv ${this.repeats} marta takrorlandi (${name})`;
  }
}

export class Saver {
  private totals = new Map<string, UsageStats>();
  private warnedGlobal = false;

  /** Barcha loyihalar bo'yicha jami sarf (foiz). */
  globalPct(): number {
    return Math.min(100, Math.round(([...this.totals.values()].reduce((a, x) => a + x.inputTokens + x.outputTokens, 0) / TOKEN_BUDGET) * 1000) / 10);
  }

  compress(text: string, max: number): { text: string; savedTokens: number } {
    if (text.length <= max) return { text, savedTokens: 0 };
    const head = Math.floor(max * 0.6); const tail = max - head;
    return { text: `${text.slice(0, head)}\n…[Tejamkor: ${text.length - max} belgi qisqartirildi]…\n${text.slice(-tail)}`, savedTokens: estTokens(text) - estTokens(text.slice(0, max)) };
  }

  isSimple(task: Pick<Task, 'title' | 'prompt'>): boolean {
    return task.prompt.length < 500 && /readme|docs?\b|hujjat|rename|typo|comment|izoh|format|lint|changelog/i.test(task.title);
  }

  /** Rol uchun model, "Model rejimi" bo'yicha (Kuchli: hammasi Opus; Tejamkor: PM/arxitektor Sonnet, qolgani Haiku). */
  roleModel(role: RoleId, mode: SaverMode, base: ModelTier = ROLES[role].model): ModelTier { return modelForMode(mode, role, base); }

  pickModel(role: RoleId, task: Pick<Task, 'title' | 'prompt'>, mode: SaverMode): { model: ModelTier; downgraded: boolean } {
    const base = ROLES[role].model;
    if (mode === 'power') return { model: 'opus', downgraded: false };
    if (mode === 'saver') { const m = modelForMode(mode, role, base); return { model: m, downgraded: m !== base }; }
    if (role === 'pm' || base === 'haiku') return { model: base, downgraded: false };
    if (this.isSimple(task)) return { model: 'haiku', downgraded: true };
    return { model: base, downgraded: false };
  }

  guard(mode: SaverMode) { return new LoopGuard(BUDGETS[mode].maxTurns); }

  private async totalsFor(ctx: ProjectCtx): Promise<UsageStats> {
    let t = this.totals.get(ctx.project.id);
    if (!t) { t = await ctx.db.getUsage(ctx.project.id); this.totals.set(ctx.project.id, t); }
    return t;
  }

  async record(ctx: ProjectCtx, u: { input: number; output: number; cacheRead: number }, savedTokens = 0): Promise<UsageStats> {
    const t = await this.totalsFor(ctx);
    t.inputTokens += u.input; t.outputTokens += u.output; t.cacheReadTokens += u.cacheRead; t.savedTokens += savedTokens;
    t.limitUsedPct = Math.min(100, Math.round(((t.inputTokens + t.outputTokens) / TOKEN_BUDGET) * 1000) / 10);
    await ctx.db.addUsage(ctx.project.id, { inputTokens: u.input, outputTokens: u.output, cacheReadTokens: u.cacheRead, savedTokens, limitUsedPct: t.limitUsedPct });
    const ev: OfficeEvent = { type: 'usage', usage: { ...t } };
    ctx.emit(ev);
    // Limit hamma loyihalar uchun umumiy: ogohlantirish global (bir marta)
    const global = [...this.totals.values()].reduce((a, x) => a + x.inputTokens + x.outputTokens, 0);
    const gPct = Math.min(100, Math.round((global / TOKEN_BUDGET) * 1000) / 10);
    if (gPct >= 80 && !this.warnedGlobal) {
      this.warnedGlobal = true;
      ctx.feed('Tejamkor', `Diqqat: umumiy limitning ${Math.round(gPct)}% ishlatildi (barcha loyihalar)`, '#5EE0D0');
    }
    return t;
  }
}

/** Unix soniya -> mahalliy HH:MM. */
export function hhmm(unixSec: number): string { const d = new Date(unixSec * 1000); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }

/** Limit holati: 5 soatlik oyna >= 90% yoki status 'allowed' emas -> bad; 'rejected' -> rejected. */
export function limitState(l: ClaudeLimits): { bad: boolean; rejected: boolean; pct: number; resetsAt?: number } {
  const fh = l.fiveHour;
  const rejected = l.status === 'rejected' || fh?.status === 'rejected';
  const bad = rejected || (fh ? fh.utilization >= 0.9 || fh.status !== 'allowed' : l.status !== 'allowed');
  return { bad, rejected, pct: Math.round((fh?.utilization ?? 0) * 100), resetsAt: fh?.resetsAt };
}
