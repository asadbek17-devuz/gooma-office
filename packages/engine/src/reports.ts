import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { mkdir } from './rootguard.js';
import { dirname, join } from 'node:path';
import type { PmReport, ReportInterval } from '@gooma/shared';
import { rolePrompt } from './roles.js';
import { extractJson } from './pm.js';
import type { ProjectCtx } from './types.js';

const pad = (n: number) => String(n).padStart(2, '0');

export class Reports {
  private timer?: NodeJS.Timeout;
  private busy = false;
  constructor(private ctx: ProjectCtx) {}

  start(): void {
    this.stop();
    const iv: ReportInterval = this.ctx.project.reportInterval;
    const every = iv === '15m' ? 15 * 60_000 : iv === '30m' ? 30 * 60_000 : 0;
    if (every) this.timer = setInterval(() => void this.generate(), every);
    else if (iv === 'end_of_day') {
      const t = new Date(); t.setHours(18, 0, 0, 0);
      if (t.getTime() < Date.now()) t.setDate(t.getDate() + 1);
      this.timer = setTimeout(() => { void this.generate(); this.start(); }, t.getTime() - Date.now());
    }
    this.timer?.unref?.();
  }
  stop(): void { if (this.timer) { clearInterval(this.timer); clearTimeout(this.timer); this.timer = undefined; } }

  async onTaskDone(): Promise<void> { if (this.ctx.project.reportInterval === 'on_task_done') await this.generate(); }

  async generate(): Promise<PmReport | undefined> {
    if (this.busy) return;
    this.busy = true;
    const { ctx } = this;
    try {
      const tasks = await ctx.db.listTasks(ctx.project.id);
      if (!tasks.length) return;
      const lines = tasks.map((t) => `- [${t.status}] ${t.role}: ${t.title}`);
      const stuck = tasks.filter((t) => t.status === 'failed' || t.status === 'blocked');
      let summary: string[] = []; let needs: string[] = [];
      try {
        let text = '';
        const prompt = `Vazifalar holati:\n${lines.join('\n')}\n\nQisqa hisobot bering. Faqat JSON: {"summary":["nuqta"],"needsFromUser":["foydalanuvchidan nima kerak"]}`;
        for await (const ev of ctx.runner.run({ prompt, cwd: ctx.project.path, model: ctx.saver.roleModel('pm', ctx.project.saverMode), systemPrompt: rolePrompt('pm'), permission: 'observe', role: 'pm', purpose: 'report' })) {
          if (ev.kind === 'result' && !ev.isError) { text = ev.text; await ctx.saver.record(ctx, ev.usage); }
        }
        const j = extractJson(text);
        summary = Array.isArray(j?.summary) ? j.summary.map(String) : []; needs = Array.isArray(j?.needsFromUser) ? j.needsFromUser.map(String) : [];
      } catch { /* quyida zaxira */ }
      if (!summary.length) summary = [`Jami ${tasks.length} vazifa, bajarildi: ${tasks.filter((t) => t.status === 'done').length}`];
      for (const s of stuck) needs.push(`"${s.title}" (${s.status}) — e'tibor kerak`);
      const d = new Date();
      const rel = join('docs', 'reports', `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.md`);
      const md = `# PM hisoboti — ${d.toLocaleString('uz-UZ')}\n\n## Xulosa\n${summary.map((s) => `- ${s}`).join('\n')}\n\n## Vazifalar\n${lines.join('\n')}\n\n## Sizdan kerak\n${needs.length ? needs.map((s) => `- ${s}`).join('\n') : "- Hech narsa"}\n`;
      const abs = join(ctx.project.path, rel);
      await mkdir(dirname(abs), { recursive: true }); await writeFile(abs, md);
      const report: PmReport = { id: randomUUID(), projectId: ctx.project.id, at: d.toISOString(), summary, needsFromUser: needs, markdownPath: rel };
      await ctx.db.saveReport(report);
      ctx.emit({ type: 'report', report });
      ctx.feed('PM', 'Hisobot tayyor', '#FF5A1F');
      return report;
    } finally { this.busy = false; }
  }
}
