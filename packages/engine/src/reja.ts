import { randomUUID } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { mkdir } from './rootguard.js';
import { dirname, join } from 'node:path';
import {
  REJA_VERSION, ROLES, type DistributionRow, type MemberProgress, type MergedRow, type ModuleInfo, type ModuleStatus, type PlanView,
  type RejaFile, type RejaModule, type RoleId, type Task, type TaskStatus, type Taklif, type TaklifFile, type TeamFile, type TeamMember,
} from '@gooma/shared';
import { safeLogin, sameUser } from './team.js';
import type { ProjectCtx } from './types.js';

export const rejaPath = (p: string) => join(p, 'docs', 'gooma', 'reja.json');
export const taklifDir = (p: string) => join(p, 'docs', 'gooma', 'takliflar');

/** Barqaror kalit: nomdan slug (apostroflar tushiriladi). */
export function slugKey(s: string): string {
  const k = s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[‘’ʻʼ'`]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return k || 'modul';
}
const uniq = (base: string, used: Set<string>) => { let k = base; for (let i = 2; used.has(k); i++) k = `${base}-${i}`; used.add(k); return k; };

const MODULE_STATUS: ModuleStatus[] = ['planned', 'in_progress', 'testing', 'done', 'blocked'];
const TASK_STATUS: TaskStatus[] = ['queued', 'in_progress', 'testing', 'review', 'done', 'failed', 'blocked'];

export function normalizeReja(raw: any): RejaFile | undefined {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.modules)) return undefined;
  const used = new Set<string>(); const mods: RejaModule[] = [];
  for (const m of raw.modules) {
    if (!m || typeof m.name !== 'string' || !m.name.trim()) continue;
    const key = uniq(slugKey(String(m.key || m.name)), used); const tu = new Set<string>();
    const owner = safeLogin(String(m.owner ?? ''));
    mods.push({
      key, name: m.name.trim().slice(0, 120), description: String(m.description ?? '').slice(0, 500),
      ...(m.layer ? { layer: String(m.layer).slice(0, 30) } : {}), ...(m.ownerRole in ROLES ? { ownerRole: m.ownerRole as RoleId } : {}), ...(owner ? { owner } : {}),
      deps: (Array.isArray(m.deps) ? m.deps : []).map(String), status: MODULE_STATUS.includes(m.status) ? m.status : 'planned', progress: Math.max(0, Math.min(100, Number(m.progress) || 0)),
      ...(Number(m.estimateMin) > 0 ? { estimateMin: Math.round(Number(m.estimateMin)) } : {}),
      tasks: (Array.isArray(m.tasks) ? m.tasks : []).filter((t: any) => t && typeof t.title === 'string' && t.title.trim() && t.role in ROLES).map((t: any) => ({
        key: uniq(slugKey(String(t.key || t.title)), tu), title: t.title.trim().slice(0, 200), role: t.role as RoleId, status: TASK_STATUS.includes(t.status) ? t.status : 'queued',
        ...(typeof t.prompt === 'string' ? { prompt: t.prompt.slice(0, 6000) } : {}), ...(Number(t.estimateMin) > 0 ? { estimateMin: Math.round(Number(t.estimateMin)) } : {}),
        ...(Array.isArray(t.deps) && t.deps.length ? { deps: t.deps.map(String) } : {}),
      })),
    });
  }
  return { version: Number(raw.version) || REJA_VERSION, updatedAt: String(raw.updatedAt ?? ''), updatedBy: safeLogin(String(raw.updatedBy ?? '')), modules: mods, ...(Array.isArray(raw.resolved) ? { resolved: raw.resolved.map(String).slice(-500) } : {}) };
}

export async function readReja(projectPath: string): Promise<RejaFile | undefined> {
  try { return normalizeReja(JSON.parse(await readFile(rejaPath(projectPath), 'utf8'))); } catch { return undefined; }
}
const strip = (r?: RejaFile) => JSON.stringify(r ? { v: r.version, m: r.modules, x: r.resolved ?? [] } : null);
/** Faqat mazmun o'zgarganda yozadi (updatedAt/updatedBy hisobga olinmaydi). true = yozildi. */
export async function writeReja(projectPath: string, next: RejaFile): Promise<boolean> {
  const prev = await readReja(projectPath);
  if (prev && strip(prev) === strip(next)) return false;
  await mkdir(dirname(rejaPath(projectPath)), { recursive: true });
  await writeFile(rejaPath(projectPath), JSON.stringify(next, null, 2) + '\n');
  return true;
}

/** Mahalliy bazadan reja tuzilmasi (egasi/progress keyin qo'shiladi). */
export function structureFromDb(mods: ModuleInfo[], tasks: Task[], team: TeamFile): RejaModule[] {
  const used = new Set<string>(); const keyOf = new Map<string, string>();
  for (const m of mods) keyOf.set(m.id, uniq(slugKey(m.name), used));
  const taskKey = new Map<string, string>(); // task id -> "<modul>/<vazifa>"
  for (const m of mods) { const tu = new Set<string>(); for (const t of tasks.filter((x) => x.moduleId === m.id)) taskKey.set(t.id, `${keyOf.get(m.id)}/${uniq(slugKey(t.title), tu)}`); }
  return mods.map((m) => {
    const mk = keyOf.get(m.id)!;
    const owner = team.modules[m.name] ?? team.modules[m.id] ?? team.modules[mk];
    return {
      key: mk, name: m.name, description: m.description, layer: m.layer, ownerRole: m.ownerRole, ...(owner ? { owner } : {}),
      deps: m.dependsOn.map((d) => keyOf.get(d)).filter((x): x is string => !!x), status: m.status, progress: Math.round(m.progress), estimateMin: m.estimateMin,
      tasks: tasks.filter((t) => t.moduleId === m.id).map((t) => {
        const deps = t.dependsOn.map((d) => taskKey.get(d)).filter((x): x is string => !!x);
        return { key: taskKey.get(t.id)!.split('/')[1], title: t.title, role: t.role, status: t.status, prompt: t.prompt, ...((t as any).estimateMin ? { estimateMin: (t as any).estimateMin } : {}), ...(deps.length ? { deps } : {}) };
      }),
    };
  });
}

export interface LocalMod { progress: number; status: ModuleStatus; done: number; total: number }

/** Reja + hamma progress fayllari -> hamma uchun BIR XIL jadval. */
export function mergeTable(base: RejaModule[], team: TeamFile, progresses: MemberProgress[], local: Map<string, LocalMod>, me?: string): { rows: MergedRow[]; overall: number } {
  const rows: MergedRow[] = base.map((m) => {
    const owner = team.modules[m.name] ?? team.modules[m.key] ?? m.owner;
    const theirs = owner ? progresses.find((p) => sameUser(p.github, owner))?.modules.find((x) => x.name === m.name) : undefined;
    const mine = !owner || sameUser(owner, me);
    const loc = local.get(m.key);
    const total = m.tasks.length || loc?.total || 0;
    let progress = m.progress, status = m.status, done = m.tasks.filter((t) => t.status === 'done').length;
    if (theirs && !sameUser(owner, me)) { progress = theirs.progress; status = theirs.status; if (status === 'done') done = total; }
    else if (mine && loc) { progress = loc.progress; status = loc.status; done = loc.done; }
    return { key: m.key, name: m.name, description: m.description, ...(owner ? { owner } : {}), progress: Math.round(progress), status, tasksTotal: total, tasksDone: done, mine };
  });
  const overall = rows.length ? Math.round(rows.reduce((a, r) => a + r.progress, 0) / rows.length) : 0;
  return { rows, overall };
}

export function localMods(mods: ModuleInfo[]): Map<string, LocalMod> {
  const used = new Set<string>(); const m = new Map<string, LocalMod>();
  for (const x of mods) m.set(uniq(slugKey(x.name), used), { progress: x.progress, status: x.status, done: x.tasksDone, total: x.tasksTotal });
  return m;
}

// ───────────── Takliflar ─────────────
export async function readTakliflar(projectPath: string): Promise<Taklif[]> {
  const out: Taklif[] = []; const dir = taklifDir(projectPath);
  for (const f of await readdir(dir).catch(() => [] as string[])) {
    if (!f.endsWith('.json')) continue;
    try {
      const j = JSON.parse(await readFile(join(dir, f), 'utf8'));
      const from = safeLogin(String(j.github ?? f.slice(0, -5)));
      for (const i of Array.isArray(j.items) ? j.items : []) {
        if (!i?.id || !i.moduleName) continue;
        out.push({ id: String(i.id), from, at: String(i.at ?? ''), moduleKey: String(i.moduleKey ?? slugKey(String(i.moduleName))), moduleName: String(i.moduleName), ...(i.owner ? { owner: safeLogin(String(i.owner)) } : {}), ...(i.note ? { note: String(i.note).slice(0, 200) } : {}) });
      }
    } catch { /* buzilgan fayl */ }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
/** Faqat o'z faylingiz: shu modul uchun avvalgi taklif almashtiriladi. */
export async function writeTaklif(projectPath: string, me: string, t: Omit<Taklif, 'id' | 'from' | 'at'>): Promise<Taklif> {
  const g = safeLogin(me); const f = join(taklifDir(projectPath), `${g}.json`);
  const prev: TaklifFile = await readFile(f, 'utf8').then((s) => JSON.parse(s), () => ({ github: g, updatedAt: '', items: [] }));
  const item: Taklif = { ...t, id: `${g}-${Date.now().toString(36)}-${randomUUID().slice(0, 4)}`, from: g, at: new Date().toISOString() };
  const items = (Array.isArray(prev.items) ? prev.items : []).filter((i: any) => i.moduleKey !== t.moduleKey).concat(item);
  await mkdir(taklifDir(projectPath), { recursive: true });
  await writeFile(f, JSON.stringify({ github: g, updatedAt: item.at, items }, null, 2) + '\n');
  return item;
}

export function pendingTakliflar(all: Taklif[], resolved: string[] | undefined, team: TeamFile): Taklif[] {
  const done = new Set(resolved ?? []);
  return all.filter((t) => !done.has(t.id) && !sameUser(team.modules[t.moduleName], t.owner) && (t.owner || team.modules[t.moduleName]));
}

// ───────────── Import ─────────────
const LOCAL_STATUS = (s: TaskStatus): TaskStatus => (s === 'done' || s === 'failed' ? s : 'queued');

/** reja.json ni mahalliy bazaga qo'shadi: kalit bo'yicha yaratadi/yangilaydi, hech narsani o'chirmaydi.
 *  Boshqalarga tegishli modul vazifalari faqat o'qish uchun (holati ko'zgu sifatida yangilanadi, ishga tushmaydi). */
export async function importReja(ctx: ProjectCtx, reja: RejaFile, team: TeamFile, me?: string): Promise<{ modules: number; tasks: number; updated: number }> {
  const pid = ctx.project.id; const res = { modules: 0, tasks: 0, updated: 0 };
  const mods = await ctx.db.listModules(pid); const tasks = await ctx.db.listTasks(pid);
  const used = new Set<string>(); const modId = new Map<string, string>();
  for (const m of mods) modId.set(uniq(slugKey(m.name), used), m.id);
  const fresh = new Map<string, string>();
  for (const rm of reja.modules) if (!modId.has(rm.key)) { const id = randomUUID(); modId.set(rm.key, id); fresh.set(rm.key, id); }
  let pos = mods.length;
  for (const rm of reja.modules) {
    const id = fresh.get(rm.key); if (!id) continue;
    const est = rm.estimateMin ?? rm.tasks.reduce((a, t) => a + (t.estimateMin ?? 5), 0);
    const info = await ctx.db.createModule({ id, projectId: pid, position: pos++, name: rm.name, description: rm.description, layer: rm.layer ?? 'API', ownerRole: rm.ownerRole ?? rm.tasks[0]?.role ?? 'backend', estimateMin: est, remainingMin: est, tasksTotal: rm.tasks.length, dependsOn: rm.deps.map((d) => modId.get(d)).filter((x): x is string => !!x) });
    ctx.progress.addModule(info); res.modules++;
  }
  // vazifalar
  const tkeyOf = new Map<string, string>(); // `${mk}/${tk}` -> task id
  const byMod = new Map<string, Task[]>();
  for (const t of tasks) if (t.moduleId) byMod.set(t.moduleId, [...(byMod.get(t.moduleId) ?? []), t]);
  const localTask = new Map<string, Task>();
  for (const [mk, mid] of modId) { const tu = new Set<string>(); for (const t of byMod.get(mid) ?? []) { const k = `${mk}/${uniq(slugKey(t.title), tu)}`; tkeyOf.set(k, t.id); localTask.set(k, t); } }
  const plan: { rm: RejaModule; rt: RejaModule['tasks'][number]; k: string; id: string }[] = [];
  for (const rm of reja.modules) for (const rt of rm.tasks) { const k = `${rm.key}/${rt.key}`; if (!tkeyOf.has(k)) { const id = randomUUID(); tkeyOf.set(k, id); plan.push({ rm, rt, k, id }); } }
  const owned = (rm: RejaModule) => { const o = team.modules[rm.name] ?? team.modules[rm.key] ?? rm.owner; return !o || sameUser(o, me); };
  for (const { rm, rt, id } of plan) {
    const row = await ctx.db.createTask({ id, projectId: pid, moduleId: modId.get(rm.key), title: rt.title, role: rt.role, prompt: rt.prompt ?? rt.title, estimateMin: rt.estimateMin ?? 5, dependsOn: (rt.deps ?? []).map((d) => tkeyOf.get(d)).filter((x): x is string => !!x) });
    const st = LOCAL_STATUS(rt.status);
    const u = st === 'queued' ? row : ((await ctx.db.updateTask(id, { status: st, progress: st === 'done' ? 100 : 0 })) ?? row);
    ctx.emit({ type: 'task.created', task: u }); ctx.progress.noteTask(u); res.tasks++;
  }
  // boshqalarning modullari: holat ko'zgusi
  for (const rm of reja.modules) {
    if (owned(rm)) continue;
    for (const rt of rm.tasks) {
      const t = localTask.get(`${rm.key}/${rt.key}`); if (!t) continue;
      const st = LOCAL_STATUS(rt.status);
      if (t.status === st || t.status === 'in_progress') continue;
      const u = await ctx.db.updateTask(t.id, { status: st, progress: st === 'done' ? 100 : 0 });
      if (u) { ctx.emit({ type: 'task.updated', task: u }); ctx.progress.noteTask(u); res.updated++; }
    }
  }
  return res;
}

// ───────────── PM taqsimoti (evristika, limit sarflamaydi) ─────────────
const FAMILY: Partial<Record<RoleId, RoleId[]>> = {
  frontend: ['designer'], designer: ['frontend'], backend: ['server', 'integration'], server: ['deploy', 'backend'], deploy: ['server'],
  mobile: ['frontend'], tester: ['security'], security: ['tester', 'backend'], integration: ['backend'],
};
const affinity = (role: RoleId, m: TeamMember): number => {
  const rs = m.roles ?? [];
  if (!rs.length) return 0.25;
  if (rs.includes(role)) return 1;
  return (FAMILY[role] ?? []).some((r) => rs.includes(r)) ? 0.5 : 0;
};
export interface DistModule { key: string; name: string; ownerRole?: RoleId; estimateMin?: number; tasks: { role: RoleId; estimateMin?: number }[] }
/** Rol moslik + yuklama muvozanati. Mavjud egalar (keepOwners) saqlanadi va yuklamaga qo'shiladi. Deterministik. */
export function distribute(mods: DistModule[], members: TeamMember[], current: Record<string, string> = {}, keepOwners = true): DistributionRow[] {
  const ms = members.filter((m) => m.github).slice().sort((a, b) => a.github.localeCompare(b.github));
  if (!ms.length) return mods.map((m) => ({ key: m.key, name: m.name, owner: current[m.name], reason: "A'zolar yo'q" }));
  const est = (m: DistModule) => m.estimateMin ?? (m.tasks.reduce((a, t) => a + (t.estimateMin ?? 5), 0) || 5);
  const load = new Map(ms.map((m) => [m.github, 0]));
  const rows = new Map<string, DistributionRow>();
  const todo: DistModule[] = [];
  for (const m of mods) {
    const cur = current[m.name];
    if (keepOwners && cur && ms.some((x) => sameUser(x.github, cur))) { load.set(ms.find((x) => sameUser(x.github, cur))!.github, (load.get(ms.find((x) => sameUser(x.github, cur))!.github) ?? 0) + est(m)); rows.set(m.key, { key: m.key, name: m.name, owner: cur, reason: 'Mavjud egasi saqlandi' }); }
    else todo.push(m);
  }
  const target = Math.max(1, mods.reduce((a, m) => a + est(m), 0) / ms.length);
  for (const m of todo.slice().sort((a, b) => est(b) - est(a) || a.name.localeCompare(b.name))) {
    const w = m.tasks.length ? m.tasks : [{ role: m.ownerRole ?? ('backend' as RoleId), estimateMin: est(m) }];
    const tw = w.reduce((a, t) => a + (t.estimateMin ?? 5), 0) || 1;
    let best: { who: TeamMember; value: number; aff: number } | undefined;
    for (const who of ms) {
      const aff = w.reduce((a, t) => a + affinity(t.role, who) * (t.estimateMin ?? 5), 0) / tw;
      const value = aff - 0.5 * ((load.get(who.github) ?? 0) / target);
      if (!best || value > best.value + 1e-9) best = { who, value, aff };
    }
    const b = best!;
    load.set(b.who.github, (load.get(b.who.github) ?? 0) + est(m));
    const roles = [...new Set(w.map((t) => ROLES[t.role]?.title ?? t.role))].join(', ');
    rows.set(m.key, { key: m.key, name: m.name, owner: b.who.github, reason: `${roles}${b.aff >= 1 ? ' — roli mos' : b.aff > 0 ? ' — yaqin rol' : ' — yuklama bo‘yicha'}; yuklama ${load.get(b.who.github)} daq` });
  }
  return mods.map((m) => rows.get(m.key)!);
}

export function planView(args: { reja?: RejaFile; base: RejaModule[]; team: TeamFile; progresses: MemberProgress[]; local: Map<string, LocalMod>; me?: string; takliflar: Taklif[]; proposal?: DistributionRow[]; isOwner: boolean }): PlanView {
  const { rows, overall } = mergeTable(args.base, args.team, args.progresses, args.local, args.me);
  return { isOwner: args.isOwner, owner: args.team.owner, rows, overall, takliflar: pendingTakliflar(args.takliflar, args.reja?.resolved, args.team), proposal: args.proposal, updatedAt: args.reja?.updatedAt, updatedBy: args.reja?.updatedBy };
}
