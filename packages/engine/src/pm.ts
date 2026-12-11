import { randomUUID } from 'node:crypto';
import { ROLES, type RoleId, type Task } from '@gooma/shared';
import { rolePrompt } from './roles.js';
import { readMemory } from './memory.js';
import { budgets } from './saver.js';
import type { ProjectCtx } from './types.js';

export interface PlanTask { title: string; role: RoleId; prompt: string; dependsOn: number[] }
export interface PlanChoice { question: string; options: { title: string; detail: string; recommended: boolean }[]; advice: string; affects?: number[] }
export interface Plan { tasks: PlanTask[]; questions: string[]; choices: PlanChoice[] }

/** PM qarorlarini tozalaydi: 0-3 ta, har birida 2+ variant va aynan bitta tavsiya. affects yo'q bo'lsa — barcha vazifalar kutadi. */
export function normalizeChoices(raw: any, taskCount: number): PlanChoice[] {
  const out: PlanChoice[] = [];
  for (const c of Array.isArray(raw?.choices) ? raw.choices : []) {
    if (!c || typeof c.question !== 'string' || !c.question.trim() || !Array.isArray(c.options)) continue;
    const options = c.options.filter((o: any) => o && typeof o.title === 'string' && o.title.trim())
      .map((o: any) => ({ title: o.title.trim(), detail: typeof o.detail === 'string' ? o.detail.trim() : '', recommended: o.recommended === true })).slice(0, 5);
    if (options.length < 2) continue;
    const rec = options.findIndex((o: any) => o.recommended);
    options.forEach((o: any, i: number) => { o.recommended = i === (rec < 0 ? 0 : rec); });
    const affects = Array.isArray(c.affects) ? [...new Set<number>(c.affects.filter((d: unknown) => Number.isInteger(d) && (d as number) >= 0 && (d as number) < taskCount))] : undefined;
    out.push({ question: c.question.trim(), options, advice: typeof c.advice === 'string' ? c.advice.trim() : '', affects });
    if (out.length >= 3) break;
  }
  return out;
}

/** Matndan birinchi to'liq JSON obyektini ajratib oladi (```json qo'rg'oni yoki ortiqcha matn bo'lsa ham). */
export function extractJson(text: string): any | undefined {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const cands = fence ? [fence[1], text] : [text];
  for (const c of cands) {
    try { return JSON.parse(c.trim()); } catch { /* keyingisi */ }
    for (let s = c.indexOf('{'); s >= 0; s = c.indexOf('{', s + 1)) {
      let depth = 0, inStr = false, esc = false;
      for (let i = s; i < c.length; i++) {
        const ch = c[i];
        if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
        if (ch === '"') inStr = true;
        else if (ch === '{') depth++;
        else if (ch === '}' && --depth === 0) { try { return JSON.parse(c.slice(s, i + 1)); } catch { break; } }
      }
    }
  }
  return undefined;
}

export function normalizePlan(raw: any, team: Record<string, number | undefined>): Plan {
  const questions: string[] = Array.isArray(raw?.questions) ? raw.questions.map(String).filter(Boolean) : [];
  const avail = (r: string) => (team[r] ?? 0) > 0;
  const fallbackRole: RoleId | undefined = (['backend', 'frontend', 'mobile', 'designer', 'server'] as RoleId[]).find(avail);
  const tasks: PlanTask[] = [];
  for (const t of Array.isArray(raw?.tasks) ? raw.tasks : []) {
    if (!t || typeof t.title !== 'string' || typeof t.prompt !== 'string') continue;
    let role = String(t.role) as RoleId;
    if (!(role in ROLES) || role === 'pm' || role === 'secretary' || role === 'saver') role = fallbackRole as RoleId;
    if (!role) continue;
    const i = tasks.length;
    const dependsOn = (Array.isArray(t.dependsOn) ? t.dependsOn : []).filter((d: unknown) => Number.isInteger(d) && (d as number) >= 0 && (d as number) < i);
    tasks.push({ title: t.title.trim(), role, prompt: t.prompt.trim(), dependsOn });
  }
  return { tasks, questions, choices: normalizeChoices(raw, tasks.length) };
}

export async function planFromPrompt(ctx: ProjectCtx, userText: string, create = true): Promise<{ plan: Plan; tasks: Task[]; questions: string[]; choices: (PlanChoice & { taskIds: string[] })[] }> {
  const team = ctx.project.team;
  const comp = Object.entries(team).filter(([r, n]) => r !== 'pm' && (n ?? 0) > 0).map(([r, n]) => `${r}: ${n}`).join(', ') || "yo'q";
  const memory = ctx.saver.compress(await readMemory(ctx.project.path), budgets(ctx.project.saverMode).memory).text;
  const prompt = `Foydalanuvchi so'rovi:\n"""${userText}"""\n\nJamoa tarkibi (rol: soni): ${comp}\nMavjud rollar: ${Object.keys(ROLES).filter((r) => (team[r as RoleId] ?? 0) > 0 && !['pm', 'secretary', 'saver'].includes(r)).join(', ')}\n\n=== LOYIHA.md ===\n${memory}\n=== END ===\n\nSo'rovni mustaqil vazifalarga bo'ling. Faqat QAT'IY JSON qaytaring, boshqa matn yo'q:\n{"tasks":[{"title":"qisqa nom","role":"<rol>","prompt":"kuchli, to'liq prompt (maqsad, kontekst, fayllar, qabul mezonlari)","dependsOn":[oldingi vazifa indekslari]}],"questions":["agar noaniq bo'lsa"],"choices":[{"question":"muhim qaror savoli","options":[{"title":"qisqa nom","detail":"afzallik/kamchilik","recommended":true}],"advice":"nega shu variant tavsiya etiladi (1-2 gap)","affects":[shu qarorga bog'liq vazifa indekslari]}]}\nchoices: 0-3 ta muhim qaror, FAQAT foydalanuvchi so'rovi noaniq bo'lgan joylarda (masalan to'lov tizimi Click/Payme/Uzum, faqat veb yoki mobil ham, dizayn uslubi, ma'lumotlar bazasi hosting). Har bir qarorda 2-4 variant va aynan bittasi recommended:true. Aniq narsalar uchun qaror so'ramang; bo'lmasa "choices":[].\nTester va xavfsizlik vazifalarini qo'shmang — ular avtomatik yaratiladi.`;
  let text = ''; const usage = { input: 0, output: 0, cacheRead: 0 };
  for await (const ev of ctx.runner.run({ prompt, cwd: ctx.project.path, model: ctx.saver.roleModel('pm', ctx.project.saverMode), systemPrompt: rolePrompt('pm'), permission: 'observe', role: 'pm', purpose: 'plan', meta: { team } })) {
    if (ev.kind === 'result') { text = ev.text; usage.input = ev.usage.input; usage.output = ev.usage.output; usage.cacheRead = ev.usage.cacheRead; if (ev.isError) throw new Error(`PM xatosi: ${ev.text.slice(0, 200)}`); }
  }
  await ctx.saver.record(ctx, usage);
  const raw = extractJson(text);
  if (!raw) throw new Error("PM javobi JSON emas");
  const plan = normalizePlan(raw, team);
  const { tasks: out, ids } = create ? await createPlanTasks(ctx, plan) : { tasks: [] as Task[], ids: [] as string[] };
  const choices = plan.choices.map((c) => ({ ...c, taskIds: create ? (c.affects ?? ids.map((_, i) => i)).map((i) => ids[i]) : [] }));
  return { plan, tasks: out, questions: plan.questions, choices };
}

/** PM rejasidagi vazifalarni bazaga yozadi (arxitektorsiz yoki arxitektor ishlamasa). */
export async function createPlanTasks(ctx: ProjectCtx, plan: Plan): Promise<{ tasks: Task[]; ids: string[] }> {
  const ids = plan.tasks.map(() => randomUUID());
  const out: Task[] = [];
  for (let i = 0; i < plan.tasks.length; i++) {
    const p = plan.tasks[i];
    out.push(await ctx.db.createTask({ id: ids[i], projectId: ctx.project.id, title: p.title, role: p.role, prompt: p.prompt, dependsOn: p.dependsOn.map((d) => ids[d]), estimateMin: 10 }));
  }
  return { tasks: out, ids };
}
