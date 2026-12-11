import { readFile, writeFile } from 'node:fs/promises';
import { mkdir } from './rootguard.js';
import { dirname, join } from 'node:path';
import type { PlanStack, StackChoice } from '@gooma/shared';
import type { ProjectCtx, AgentState } from './types.js';
import { rolePrompt } from './roles.js';

export const SECTIONS = ['Maqsad', 'Qarorlar', 'Holat', 'Keyingi qadam'] as const;
export const memoryPath = (projectPath: string) => join(projectPath, 'docs', 'LOYIHA.md');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const template = (name: string) =>
  `# ${name}\n\n## Maqsad\n(hali belgilanmagan)\n\n## Qarorlar\n\n## Holat\n\n## Keyingi qadam\n`;

export async function ensureMemory(projectPath: string, name: string): Promise<string> {
  const p = memoryPath(projectPath);
  await mkdir(dirname(p), { recursive: true });
  try { return await readFile(p, 'utf8'); } catch { await writeFile(p, template(name)); return template(name); }
}

export async function readMemory(projectPath: string): Promise<string> {
  try { return await readFile(memoryPath(projectPath), 'utf8'); } catch { return ''; }
}

const locks = new Map<string, Promise<unknown>>();
/** LOYIHA.md ning yagona yozuvchisi: har bir yozuv navbat bilan, qulf ichida eng so'nggi holatni o'qib bajariladi. */
export function mutateMemory(projectPath: string, name: string, fn: (doc: string) => string): Promise<string> {
  const prev = locks.get(projectPath) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(async () => {
    const cur = (await readMemory(projectPath)) || template(name);
    const next = fn(cur);
    await mkdir(dirname(memoryPath(projectPath)), { recursive: true });
    if (next !== cur || !(await readMemory(projectPath))) await writeFile(memoryPath(projectPath), next);
    return next;
  });
  locks.set(projectPath, run);
  return run;
}

const qarorlarRe = /(## Qarorlar\n)([\s\S]*?)(?=\n## |$)/;
/** Kotiba hujjatida Qarorlar bo'limini dvigatel egaligidagi (so'nggi) qatorlar bilan birlashtiradi. */
export function mergeDecisions(latest: string, secretary: string): string {
  const L = latest.match(qarorlarRe);
  if (!L) return secretary;
  const mine = L[2].split('\n').filter((l) => l.trim());
  const S = secretary.match(qarorlarRe);
  const extra = (S ? S[2].split('\n') : []).filter((l) => l.trim() && !mine.includes(l) && !l.includes('[KUTILMOQDA]') && !l.includes(' -> '));
  const body = [...mine, ...extra].join('\n');
  const block = `${L[1]}${body ? body + '\n' : ''}`;
  return S ? secretary.replace(qarorlarRe, () => block) : `${secretary.trimEnd()}\n\n${block}`;
}

export const TECH_HEADING = '## Texnologiyalar (tasdiqlangan)';
const techRe = /## Texnologiyalar \(tasdiqlangan\)\n[\s\S]*?(?=\n## |$)/;
export const STACK_LABELS = { frontend: 'Frontend', backend: 'Backend', database: 'Baza' } as const;
export function stackRows(stack: PlanStack): { label: string; item: StackChoice }[] {
  return [...(['frontend', 'backend', 'database'] as const).flatMap((k) => (stack[k] ? [{ label: STACK_LABELS[k], item: stack[k]! }] : [])), ...(stack.other ?? []).map((o) => ({ label: o.label || 'Boshqa', item: o }))];
}
export const techSection = (stack: PlanStack) => `${TECH_HEADING}\n${stackRows(stack).map((r) => `- ${r.label}: ${r.item.choice}`).join('\n') || '- (belgilanmagan)'}\n`;
/** LOYIHA.md dagi tasdiqlangan texnologiyalar bo'limini yozadi (bor bo'lsa almashtiradi). */
export function setTechSection(doc: string, stack: PlanStack): string {
  const sec = techSection(stack);
  return techRe.test(doc) ? doc.replace(techRe, () => sec.trimEnd()) : `${doc.trimEnd()}\n\n${sec}`;
}
/** Kotiba hujjatni qayta yozganda tasdiqlangan texnologiyalar bo'limi yo'qolmasin. */
export function keepTech(latest: string, next: string): string {
  const m = latest.match(techRe);
  if (!m) return next;
  return techRe.test(next) ? next.replace(techRe, () => m[0]) : `${next.trimEnd()}\n\n${m[0]}\n`;
}

export const hasAllSections = (doc: string) => SECTIONS.every((s) => doc.includes(`## ${s}`));

/** Agent "o'qiydi": library'ga boradi, memory.read pct hodisalari; oxirgi o'qilgan joydan davom etadi. Yangi qismni qaytaradi. */
export async function readForAgent(ctx: ProjectCtx, a: AgentState): Promise<string> {
  const doc = await readMemory(ctx.project.path);
  const resumed = !!a.sessionId; // sessiya davom etsa, faqat yangi qism kerak
  let from = resumed ? a.memoryOffset : 0;
  if (from > doc.length) from = 0;
  const id = a.info.id;
  ctx.emit({ type: 'agent.move', agentId: id, to: 'library' });
  ctx.emit({ type: 'agent.status', agentId: id, status: 'reading', bubble: "LOYIHA.md o'qimoqda" });
  const steps = 4;
  for (let i = 0; i <= steps; i++) {
    ctx.emit({ type: 'memory.read', agentId: id, file: 'docs/LOYIHA.md', pct: Math.round((i / steps) * 100) });
    if (i < steps) await sleep(ctx.delayMs);
  }
  a.memoryOffset = doc.length;
  await ctx.db.upsertAgent({ projectId: ctx.project.id, id, role: a.info.role, name: a.info.name, memoryOffset: doc.length });
  return doc.slice(from);
}

/** Kotiba (haiku) LOYIHA.md ni yangilaydi; agent bo'lmasa yoki natija yaroqsiz bo'lsa — oddiy qo'shish. */
export async function updateMemory(ctx: ProjectCtx, taskTitle: string, taskOutput: string): Promise<void> {
  const path = ctx.project.path;
  const doc = await readMemory(path) || template(ctx.project.name);
  const sec = [...ctx.agents.values()].find((x) => x.info.role === 'secretary' && !x.busy);
  const line = `- ${taskTitle}: ${taskOutput.replace(/\s+/g, ' ').slice(0, 160)}`;
  const fallback = (d: string) => (d.includes('## Holat') ? d.replace(/## Holat\n/, () => `## Holat\n${line}\n`) : `${d}\n## Holat\n${line}\n`);
  let produced = '';
  if (sec) {
    sec.busy = true;
    ctx.emit({ type: 'agent.status', agentId: sec.info.id, status: 'working', bubble: 'LOYIHA.md yangilamoqda' });
    try {
      const prompt = `Vazifa bajarildi: ${taskTitle}\nNatija: ${ctx.saver.compress(taskOutput, 1200).text}\n\nQuyidagi hujjatni yangilang (Holat va kerak bo'lsa Qarorlar/Keyingi qadam). Faqat to'liq hujjatni qaytaring.\n=== LOYIHA.md ===\n${ctx.saver.compress(doc, 6000).text}\n=== END ===`;
      let out = '';
      const usage = { input: 0, output: 0, cacheRead: 0 };
      for await (const ev of ctx.runner.run({ prompt, cwd: path, model: 'haiku', systemPrompt: rolePrompt('secretary'), permission: 'observe', role: 'secretary', purpose: 'memory', meta: { title: taskTitle } })) {
        if (ev.kind === 'result' && !ev.isError) { out = ev.text.trim(); usage.input = ev.usage.input; usage.output = ev.usage.output; usage.cacheRead = ev.usage.cacheRead; }
      }
      await ctx.saver.record(ctx, usage);
      if (hasAllSections(out)) produced = out.endsWith('\n') ? out : out + '\n';
    } catch { /* fallback */ } finally {
      sec.busy = false;
      ctx.emit({ type: 'agent.status', agentId: sec.info.id, status: 'idle' });
    }
  }
  await mutateMemory(path, ctx.project.name, (latest) => (produced ? keepTech(latest, mergeDecisions(latest, produced)) : fallback(latest)));
  ctx.feed('Kotiba', 'LOYIHA.md yangilandi', '#F2F2F2');
}
