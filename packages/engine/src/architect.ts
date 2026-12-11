import { randomUUID } from 'node:crypto';
import { stat, writeFile } from 'node:fs/promises';
import { mkdir } from './rootguard.js';
import { dirname, join } from 'node:path';
import { ROLES, type ModuleInfo, type PlanStack, type RoleId, type StackChoice, type Task, type TeamConfig } from '@gooma/shared';
import { mapRunEvent } from './events.js';
import { readMemory } from './memory.js';
import { extractJson, type Plan } from './pm.js';
import { rolePrompt } from './roles.js';
import { budgets } from './saver.js';
import type { ProjectCtx } from './types.js';
import { writeSxema } from './archdiagram.js';

export const ARCH_DOC = 'docs/ARXITEKTURA.md';
export interface NormTask { title: string; role: RoleId; prompt: string; estimateMin: number; deps: { m: number; t: number }[] }
export interface NormModule { name: string; description: string; layer: string; ownerRole: RoleId; estimateMin: number; dependsOn: number[]; tasks: NormTask[] }

const NOT_WORKERS: RoleId[] = ['pm', 'architect', 'secretary', 'saver', 'git'];
const DEV_FALLBACK: RoleId[] = ['backend', 'frontend', 'mobile', 'designer', 'server'];
const LAYER_ROLE: Record<string, RoleId> = { ui: 'frontend', api: 'backend', baza: 'backend', infra: 'server', deploy: 'deploy', xavfsizlik: 'security', test: 'tester' };
const clampMin = (v: unknown, def: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(480, Math.max(1, Math.round(n))) : def; };
const asIdx = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : undefined);

/** Arxitektor JSON'ini tozalaydi: noto'g'ri rol/bog'liqlik/sikllar tashlanadi, bo'sh modullar olib tashlanadi. */
export const MAX_TASKS_PER_MODULE = 6;
export const MAX_TASKS_TOTAL = 30;
const SIMPLE_RE = /sahifa|page|kalkulyator|calculator|todo|landing/i;
const SERVERY_RE = /backend|api|baza|server|database|\bdb\b|login|auth|ro'yxatdan|akkaunt|to'lov|payment/i;
/** Oddiy so'rov: qisqa, bir sahifali ilova belgilari bor, backend so'zlari yo'q. */
export function isSimpleRequest(request?: string): boolean { return !!request && request.length < 400 && SIMPLE_RE.test(request) && !SERVERY_RE.test(request); }

const strs = (v: unknown, max: number): string[] => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim().slice(0, 60)).slice(0, max);
const KINDS = { frontend: ['React + Vite', ['Vue + Vite', 'Svelte', 'Next.js']], backend: ['Node.js + Fastify', ['Express', 'NestJS', 'Go']], database: ['PostgreSQL', ['SQLite', 'MySQL', 'MongoDB']] } as const;
/** Arxitektor `stack` maydonini tozalaydi; yo'q yoki noto'g'ri bo'lsa, so'rov va jamoadan oqilona standart tanlaydi. */
export function normalizeStack(raw: unknown, team: TeamConfig, request?: string): PlanStack {
  const r: any = raw && typeof raw === 'object' ? raw : {};
  const simple = isSimpleRequest(request);
  const has = (...rs: RoleId[]) => rs.some((x) => (team[x] ?? 0) > 0);
  const one = (v: any, def: readonly [string, readonly string[]], label?: string): StackChoice => {
    const choice = typeof v?.choice === 'string' && v.choice.trim() ? v.choice.trim().slice(0, 60) : typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : def[0];
    const alts = [...strs(v?.alternatives, 4), ...def[1]].filter((a, i, arr) => a.toLowerCase() !== choice.toLowerCase() && arr.findIndex((x) => x.toLowerCase() === a.toLowerCase()) === i).slice(0, 4);
    return { ...(label ? { label } : {}), choice, why: typeof v?.why === 'string' ? v.why.trim().slice(0, 160) : undefined, alternatives: alts };
  };
  const out: PlanStack = {};
  if (r.frontend || has('frontend', 'designer', 'mobile')) out.frontend = one(r.frontend, KINDS.frontend);
  if (r.backend || (has('backend') && !simple)) out.backend = one(r.backend, KINDS.backend);
  if (r.database || (out.backend && !simple)) out.database = one(r.database, /sqlite/i.test(request ?? '') ? (['SQLite', ['PostgreSQL', 'MySQL']] as const) : KINDS.database);
  const other = (Array.isArray(r.other) ? r.other : []).slice(0, 4).map((o: any) => (o && typeof o === 'object' && typeof o.choice === 'string' && o.choice.trim() ? one(o, ['', []], typeof o.label === 'string' ? o.label.trim().slice(0, 40) : 'Boshqa') : undefined)).filter(Boolean) as StackChoice[];
  if (other.length) out.other = other;
  return out;
}

export function normalizeArchitecture(raw: any, team: TeamConfig, request?: string): NormModule[] {
  const simple = isSimpleRequest(request);
  const skip = new Set<RoleId>(['integration', ...(simple ? (['server', 'backend', 'mobile'] as RoleId[]).filter((r) => !new RegExp(r === 'mobile' ? 'mobil|android|ios' : r, 'i').test(request!)) : [])]);
  let total = 0;
  const avail = (r: RoleId) => (team[r] ?? 0) > 0 && !NOT_WORKERS.includes(r);
  const rawMods: any[] = Array.isArray(raw?.modules) ? raw.modules.slice(0, simple ? 4 : 12) : [];
  const mods: NormModule[] = []; const modMap = new Map<number, number>(); const taskMaps: Map<number, number>[] = [];
  const rawDeps: { mod: any; tasks: any[] }[] = [];
  rawMods.forEach((m, oi) => {
    if (!m || typeof m.name !== 'string' || !m.name.trim()) return;
    const layer = typeof m.layer === 'string' && m.layer.trim() ? m.layer.trim() : 'API';
    const pick = (r: unknown): RoleId | undefined => {
      const cands = [r, LAYER_ROLE[layer.toLowerCase()], m.ownerRole, ...DEV_FALLBACK] as RoleId[];
      return cands.find((c) => typeof c === 'string' && c in ROLES && avail(c));
    };
    const tasks: NormTask[] = []; const tmap = new Map<number, number>(); const keptRaw: any[] = [];
    (Array.isArray(m.tasks) ? m.tasks.slice(0, 12) : []).forEach((t: any, oj: number) => {
      if (!t || typeof t.title !== 'string' || typeof t.prompt !== 'string' || !t.title.trim()) return;
      if (tasks.length >= MAX_TASKS_PER_MODULE || total >= MAX_TASKS_TOTAL || skip.has(t.role)) return;
      const role = pick(t.role); if (!role) return;
      total++;
      tmap.set(oj, tasks.length); keptRaw.push(t);
      tasks.push({ title: t.title.trim(), role, prompt: t.prompt.trim(), estimateMin: clampMin(t.estimateMin, 10), deps: [] });
    });
    if (!tasks.length) return;
    const owner = pick(m.ownerRole) ?? tasks[0].role;
    modMap.set(oi, mods.length); taskMaps.push(tmap); rawDeps.push({ mod: m, tasks: keptRaw });
    mods.push({ name: m.name.trim(), description: typeof m.description === 'string' ? m.description.trim() : '', layer, ownerRole: owner, estimateMin: clampMin(m.estimateMin, tasks.reduce((a, t) => a + t.estimateMin, 0)), dependsOn: [], tasks });
  });
  // modul bog'liqliklari: sikl hosil qiladiganlari tashlanadi
  const reach = (from: number, to: number, seen = new Set<number>()): boolean => from === to || (!seen.has(from) && (seen.add(from), mods[from].dependsOn.some((d) => reach(d, to, seen))));
  mods.forEach((m, i) => {
    for (const d0 of Array.isArray(rawDeps[i].mod.dependsOn) ? rawDeps[i].mod.dependsOn : []) {
      const oi = asIdx(d0); const d = oi === undefined ? undefined : modMap.get(oi);
      if (d === undefined || d === i || m.dependsOn.includes(d) || reach(d, i)) continue;
      m.dependsOn.push(d);
    }
  });
  const closure = (i: number, seen = new Set<number>()): Set<number> => { for (const d of mods[i].dependsOn) if (!seen.has(d)) { seen.add(d); closure(d, seen); } return seen; };
  // vazifa bog'liqliklari: modul ichida faqat oldingilar; boshqa modulga faqat bog'liq modullar ichidan
  mods.forEach((m, i) => {
    const allowed = closure(i);
    rawDeps[i].tasks.forEach((rt, j) => {
      for (const d of Array.isArray(rt.dependsOn) ? rt.dependsOn : []) {
        const ref = typeof d === 'string' ? d.trim().match(/^m(\d+)\.t(\d+)$/i) : null;
        if (ref) {
          const mi = modMap.get(Number(ref[1])); if (mi === undefined || mi === i || !allowed.has(mi)) continue;
          const tj = taskMaps[mi].get(Number(ref[2])); if (tj !== undefined) m.tasks[j].deps.push({ m: mi, t: tj });
        } else {
          const tj = (() => { const x = asIdx(d); return x === undefined ? undefined : taskMaps[i].get(x); })();
          if (tj !== undefined && tj < j && !m.tasks[j].deps.some((x) => x.m === i && x.t === tj)) m.tasks[j].deps.push({ m: i, t: tj });
        }
      }
    });
  });
  return mods;
}

/** Arxitektura modullarini va vazifalarini bazaga yozadi (Task.moduleId bilan). */
export async function buildFromArchitecture(ctx: ProjectCtx, mods: NormModule[]): Promise<Task[]> {
  const pid = ctx.project.id;
  const mids = mods.map(() => randomUUID());
  const tids = mods.map((m) => m.tasks.map(() => randomUUID()));
  const sinks = (mi: number) => tids[mi].filter((_, j) => !mods[mi].tasks.some((t) => t.deps.some((d) => d.m === mi && d.t === j)));
  const base = (await ctx.db.listModules(pid)).length;
  for (let i = 0; i < mods.length; i++) {
    const m = mods[i];
    const info = await ctx.db.createModule({ id: mids[i], projectId: pid, position: base + i, name: m.name, description: m.description, layer: m.layer, ownerRole: m.ownerRole, estimateMin: m.estimateMin, remainingMin: m.estimateMin, tasksTotal: m.tasks.length, dependsOn: m.dependsOn.map((d) => mids[d]) });
    ctx.progress.addModule(info);
  }
  const out: Task[] = [];
  for (let i = 0; i < mods.length; i++) {
    for (let j = 0; j < mods[i].tasks.length; j++) {
      const t = mods[i].tasks[j];
      const deps = t.deps.map((d) => tids[d.m][d.t]);
      if (!t.deps.some((d) => d.m === i)) for (const d of mods[i].dependsOn) deps.push(...sinks(d));
      const row = await ctx.db.createTask({ id: tids[i][j], projectId: pid, moduleId: mids[i], title: t.title, role: t.role, prompt: t.prompt, dependsOn: [...new Set(deps)], estimateMin: t.estimateMin });
      out.push(row); ctx.emit({ type: 'task.created', task: row }); ctx.progress.noteTask(row);
    }
  }
  return out;
}

const LAYER_OF: Partial<Record<RoleId, string>> = { frontend: 'UI', designer: 'UI', mobile: 'UI', backend: 'API', integration: 'API', server: 'Infra', security: 'Xavfsizlik', tester: 'Test' };
/** Arxitektorsiz (yoki u ishlamasa): PM vazifalari har rol uchun bitta modulga guruhlanadi. */
export async function groupIntoModules(ctx: ProjectCtx, tasks: Task[]): Promise<void> {
  const pid = ctx.project.id;
  const roles = [...new Set(tasks.map((t) => t.role))];
  const modOf = new Map<RoleId, string>(roles.map((r) => [r, randomUUID()]));
  const base = (await ctx.db.listModules(pid)).length;
  for (let i = 0; i < roles.length; i++) {
    const r = roles[i]; const mine = tasks.filter((t) => t.role === r);
    const deps = new Set<string>();
    for (const t of mine) for (const d of t.dependsOn) { const dr = tasks.find((x) => x.id === d)?.role; if (dr && dr !== r) deps.add(modOf.get(dr)!); }
    const est = mine.reduce((a, t) => a + ((t as any).estimateMin || 10), 0);
    ctx.progress.addModule(await ctx.db.createModule({ id: modOf.get(r)!, projectId: pid, position: base + i, name: `${ROLES[r].title} ishlari`, description: ROLES[r].description, layer: LAYER_OF[r] ?? 'API', ownerRole: r, estimateMin: est, remainingMin: est, tasksTotal: mine.length, dependsOn: [...deps] }));
  }
  for (const t of tasks) {
    const u = await ctx.db.updateTask(t.id, { moduleId: modOf.get(t.role), estimateMin: (t as any).estimateMin || 10 });
    if (u) { ctx.emit({ type: 'task.updated', task: u }); ctx.progress.noteTask(u); }
  }
}

export function architectureMd(name: string, request: string, mods: NormModule[]): string {
  const row = (m: NormModule) => `| ${m.name} | ${m.layer} | ${ROLES[m.ownerRole].short} | ${m.estimateMin} daq | ${m.dependsOn.map((d) => mods[d].name).join(', ') || '-'} |`;
  return `# ${name} — arxitektura\n\n## Umumiy ko‘rinish\n${request.slice(0, 600)}\n\nLoyiha ${mods.length} ta modulga bo‘lingan; har modulning o‘z chegarasi va interfeysi bor.\n\n## Modullar jadvali\n| Modul | Qatlam | Rol | Baho | Bog‘liqlik |\n|---|---|---|---|---|\n${mods.map(row).join('\n')}\n\n## Ma’lumotlar modeli\n${mods.filter((m) => /baza/i.test(m.layer)).map((m) => `- ${m.name}: ${m.description}`).join('\n') || '- (modullar tavsifiga qarang)'}\n\n## Interfeyslar/API\n${mods.map((m) => `- ${m.name}: ${m.description}`).join('\n')}\n\n## Bog‘liqliklar\n${mods.map((m) => `- ${m.name} <- ${m.dependsOn.map((d) => mods[d].name).join(', ') || 'mustaqil'}`).join('\n')}\n\n## Xavflar\n- Modullar orasidagi interfeys o‘zgarsa, bog‘liq modullar qayta ishlanadi.\n- Baholar taxminiy; haqiqiy tezlik bo‘yicha yangilanadi.\n`;
}

/** Arxitektor agentini ishga tushiradi. Muvaffaqiyatda modullar; aks holda undefined (chaqiruvchi fallback qiladi). */
export async function runArchitecture(ctx: ProjectCtx, request: string, plan?: Plan): Promise<NormModule[] | undefined> {
  return (await runArchitectureFull(ctx, request, plan))?.mods;
}
export interface Revision { text: string; prev: NormModule[]; stack?: PlanStack }
const summarize = (mods: NormModule[]) => mods.map((m, i) => `${i}. ${m.name} [${m.layer}, ${m.ownerRole}, ${m.estimateMin} daq]: ${m.tasks.map((t) => t.title).join('; ')}`).join('\n');
export async function runArchitectureFull(ctx: ProjectCtx, request: string, plan?: Plan, revision?: Revision): Promise<{ mods: NormModule[]; stack: PlanStack } | undefined> {
  const agent = ctx.agents.get('architect-1');
  const proj = ctx.project;
  const id = agent?.info.id ?? 'architect-1';
  const set = (status: any, bubble?: string) => agent && ctx.emit({ type: 'agent.status', agentId: id, status, bubble });
  if (agent) agent.busy = true;
  const started = Date.now();
  ctx.progress.setBase('architecture');
  ctx.feed('Arxitektor', 'Loyiha arxitekturasini loyihalamoqda', ROLES.architect.color);
  if (agent) ctx.emit({ type: 'agent.move', agentId: id, to: 'architecture' });
  set('thinking', 'Arxitektura loyihalanmoqda…');
  const team = proj.team;
  const comp = Object.entries(team).filter(([r, n]) => !NOT_WORKERS.includes(r as RoleId) && (n ?? 0) > 0).map(([r, n]) => `${r}: ${n}`).join(', ');
  const memory = ctx.saver.compress(await readMemory(proj.path), budgets(proj.saverMode).memory).text;
  const draft = plan?.tasks.length ? `\n\nPM dastlabki vazifalari (faqat maslahat; sizning rejangiz ularni almashtiradi):\n${plan.tasks.map((t) => `- [${t.role}] ${t.title}`).join('\n')}` : '';
  const prompt = `Foydalanuvchi so'rovi:\n"""${request}"""\n\nJamoa (rol: soni): ${comp}${draft}\n\n=== LOYIHA.md (qarorlar shu yerda) ===\n${memory}\n=== END ===\n\n${revision ? `\n\n=== OLDINGI REJA ===\n${summarize(revision.prev)}\nTexnologiyalar: ${JSON.stringify(revision.stack ?? {})}\n=== FOYDALANUVCHI O'ZGARTIRISH SO'ROVI ===\n${revision.text}\n===\nRejani shu so'rovga ko'ra QAYTA tuzing (${ARCH_DOC} ni yangilang); so'ralmagan qismlarni saqlang.\n` : ''}\nTo'liq arxitekturani loyihalang va ${ARCH_DOC} faylini yozing. Keyin FAQAT qat'iy JSON qaytaring: {"stack":{"frontend":{"choice","why":"1 qator","alternatives":[2-4 ta]},"backend":{...},"database":{...},"other":[{"label","choice","why","alternatives"}]},"modules":[{"name","description","layer","ownerRole","estimateMin","dependsOn":[modul indekslari],"tasks":[{"title","role","prompt","estimateMin","dependsOn":[...]}]}]}. Reja hajmini so'rov murakkabligiga moslang, jamoa kattaligiga EMAS: oddiy bir sahifali ilova uchun jami 3-6 vazifa va 2-4 modul; murakkab loyiha uchun ko'pi bilan 8 modul, modulda ≤6 vazifa. So'ralmagan backend/server/xavfsizlik/mobil ishni o'ylab topmang. Rollar faqat jamoadagilardan; baholar AI agent uchun real daqiqalarda (kichik fayl 2-5 daq).`;
  let text = ''; let ok = true; const usage = { input: 0, output: 0, cacheRead: 0 };
  try {
    for await (const ev of ctx.runner.run({ prompt, cwd: proj.path, model: ctx.saver.roleModel('architect', proj.saverMode), systemPrompt: rolePrompt('architect'), permission: proj.permissionMode, sessionId: agent?.sessionId, role: 'architect', purpose: 'architecture', meta: { team, title: 'Arxitektura', request } })) {
      if (ev.kind === 'session' && agent) { agent.sessionId = ev.sessionId; agent.info.sessionId = ev.sessionId; await ctx.db.upsertAgent({ projectId: proj.id, id, role: 'architect', name: agent.info.name, sessionId: ev.sessionId }); }
      else if (ev.kind === 'tool' && /ARXITEKTURA/i.test(JSON.stringify(ev.input))) { set('working', 'ARXITEKTURA.md yozilmoqda'); ctx.emit({ type: 'agent.log', agentId: id, text: `[${ev.name}] ARXITEKTURA.md yozilmoqda` }); }
      else if (ev.kind === 'tool' || ev.kind === 'text') for (const e of mapRunEvent(id, ev, proj.path)) ctx.emit(e);
      else if (ev.kind === 'result') { text = ev.text; ok = !ev.isError; usage.input = ev.usage.input; usage.output = ev.usage.output; usage.cacheRead = ev.usage.cacheRead; }
    }
  } catch { ok = false; }
  await ctx.saver.record(ctx, usage);
  const json = ok ? extractJson(text) : undefined;
  const mods = ok ? normalizeArchitecture(json, team, request) : [];
  if (agent) agent.busy = false;
  if (!mods.length) { set('error', 'Arxitektura tuzilmadi'); setTimeout(() => set('idle'), ctx.delayMs * 2).unref?.(); ctx.feed('Arxitektor', "Arxitektura rejasi o'qilmadi — PM rejasi bilan davom etamiz", ROLES.architect.color); return undefined; }
  const file = join(proj.path, ARCH_DOC);
  const fresh = await stat(file).then((s) => s.mtimeMs >= started - 1000 && s.size > 0, () => false);
  if (!fresh) {
    set('working', 'ARXITEKTURA.md yozilmoqda');
    await mkdir(dirname(file), { recursive: true }); await writeFile(file, architectureMd(proj.name, request, mods));
  }
  await writeSxema(proj.path, mods.map((m, i) => ({ id: String(i), name: m.name, layer: m.layer, ownerRole: m.ownerRole, status: 'planned' as const, progress: 0, dependsOn: m.dependsOn.map(String) }))).catch(() => {});
  ctx.progress.doc = ARCH_DOC;
  set('done', 'Arxitektura tayyor!'); setTimeout(() => set('idle'), ctx.delayMs * 2).unref?.();
  ctx.feed('Arxitektor', `Arxitektura tayyor: ${mods.length} modul, ${mods.reduce((a, m) => a + m.tasks.length, 0)} vazifa (${ARCH_DOC})`, ROLES.architect.color);
  return { mods, stack: normalizeStack((json as any)?.stack, team, request) };
}
