import { randomUUID } from 'node:crypto';
import type { PmChoice } from '@gooma/shared';
import { mutateMemory } from './memory.js';
import type { PlanChoice } from './pm.js';
import type { ProjectCtx } from './types.js';

interface Pending { choice: PmChoice; taskIds: string[]; line: string; timer?: ReturnType<typeof setTimeout> }

/** LOYIHA.md "Qarorlar" bo'limiga qator qo'shadi yoki `old` qatorini almashtiradi. */
async function writeDecision(ctx: ProjectCtx, line: string, old?: string): Promise<void> {
  await mutateMemory(ctx.project.path, ctx.project.name, (doc) => {
    if (old && doc.includes(old)) return doc.replace(old, () => line);
    if (/## Qarorlar\n/.test(doc)) return doc.replace(/## Qarorlar\n/, () => `## Qarorlar\n${line}\n`);
    return `${doc.trimEnd()}\n\n## Qarorlar\n${line}\n`;
  });
}

/** Foydalanuvchi qarorlarini kutish, qo'llash va avtomatik tavsiyani boshqaradi. */
export class Decisions {
  private pending = new Map<string, Pending>();
  constructor(private ctx: ProjectCtx, private timeoutMs: number) {}

  /** Barcha qarorlar hal bo'lganda chaqiriladi (arxitektor shundan keyin boshlanadi). */
  onSettled?: () => void;
  get size(): number { return this.pending.size; }
  ids(): string[] { return [...this.pending.keys()]; }

  async add(plan: (PlanChoice & { taskIds: string[] })[]): Promise<void> {
    const { ctx } = this;
    for (const c of plan) {
      const choice: PmChoice = {
        id: randomUUID(), question: c.question, advice: c.advice, allowCustom: true,
        options: c.options.map((o, i) => ({ id: `o${i + 1}`, title: o.title, detail: o.detail, recommended: o.recommended })),
      };
      const line = `- [KUTILMOQDA] ${c.question}`;
      const p: Pending = { choice, taskIds: c.taskIds, line };
      for (const id of c.taskIds) ctx.scheduler.held.add(id);
      if (this.timeoutMs > 0) {
        p.timer = setTimeout(() => { this.resolve(choice.id, undefined, undefined, true).catch(() => {}); }, this.timeoutMs);
        p.timer.unref?.();
      }
      this.pending.set(choice.id, p);
      await writeDecision(ctx, line);
      ctx.emit({ type: 'pm.options', projectId: ctx.project.id, choice });
      const rec = choice.options.find((o) => o.recommended);
      ctx.feed('PM', `${c.question} Tavsiyam: ${rec?.title}. ${c.advice}`.trim(), '#FF5A1F');
    }
  }

  private chain: Promise<unknown> = Promise.resolve();
  /** Qarorlarni ketma-ket qo'llaydi: vazifa promptini o'qish-yozish poygasi (yo'qolgan yangilanish) bo'lmasin. */
  resolve(choiceId: string, optionId?: string, custom?: string, auto = false): Promise<void> {
    const run = this.chain.catch(() => {}).then(() => this.applyResolve(choiceId, optionId, custom, auto));
    this.chain = run;
    return run;
  }

  private async applyResolve(choiceId: string, optionId: string | undefined, custom: string | undefined, auto: boolean): Promise<void> {
    const { ctx } = this;
    const p = this.pending.get(choiceId);
    if (!p) return;
    this.pending.delete(choiceId);
    if (p.timer) clearTimeout(p.timer);
    const text = custom?.trim();
    const opt = p.choice.options.find((o) => o.id === optionId) ?? p.choice.options.find((o) => o.recommended) ?? p.choice.options[0];
    const answer = text || opt.title;
    const note = `Foydalanuvchi qarori: ${p.choice.question} -> ${answer}${text ? '' : opt.detail ? ` (${opt.detail})` : ''}`;
    await writeDecision(ctx, `- ${p.choice.question} -> ${answer}${auto ? ' (PM tavsiyasi, avtomatik)' : ''}`, p.line);
    ctx.feed(auto ? 'PM' : 'Siz', auto ? `Javob kelmadi, tavsiyamni qo'lladim: ${answer}` : `Siz tanladingiz: ${answer}`, auto ? '#FF5A1F' : '#F2F2F2');
    for (const id of p.taskIds) {
      const t = (await ctx.db.listTasks(ctx.project.id)).find((x) => x.id === id);
      if (t && t.status === 'queued') {
        const u = await ctx.db.updateTask(id, { prompt: `${t.prompt}\n\n${note}` });
        if (u) ctx.emit({ type: 'task.updated', task: u });
      }
      // boshqa kutilayotgan qaror bu vazifani hali ushlab turgan bo'lsa, ozod qilinmaydi
      if (![...this.pending.values()].some((q) => q.taskIds.includes(id))) ctx.scheduler.held.delete(id);
    }
    ctx.scheduler.kick();
    if (!this.pending.size) this.onSettled?.();
  }

  stop(): void { for (const p of this.pending.values()) if (p.timer) clearTimeout(p.timer); this.pending.clear(); }
}
