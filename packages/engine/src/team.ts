import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { mkdir } from './rootguard.js';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { ROLES, type MemberProgress, type RoleId, type TeamFile, type TeamMember } from '@gooma/shared';

const exec = promisify(execFile);
const NOPROMPT = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: 'true', GCM_INTERACTIVE: 'never' };

export const teamPath = (p: string) => join(p, 'docs', 'gooma', 'team.json');
export const progressDir = (p: string) => join(p, 'docs', 'gooma', 'progress');
/** Fayl nomi uchun xavfsiz github login. */
export const safeLogin = (g: string) => g.trim().replace(/^@/, '').replace(/[^A-Za-z0-9_.-]/g, '').replace(/^[.-]+/, '');
export const sameUser = (a?: string, b?: string) => !!a && !!b && safeLogin(a).toLowerCase() === safeLogin(b).toLowerCase();

const emptyTeam = (): TeamFile => ({ members: [], modules: {} });

export function normalizeTeam(raw: any): TeamFile {
  const members: TeamMember[] = [];
  for (const m of Array.isArray(raw?.members) ? raw.members : []) {
    const github = safeLogin(String(m?.github ?? ''));
    if (!github || members.some((x) => sameUser(x.github, github))) continue;
    const roles = (Array.isArray(m?.roles) ? m.roles : []).filter((r: any): r is RoleId => typeof r === 'string' && r in ROLES);
    members.push({ name: String(m?.name ?? github).slice(0, 80), github, ...(m?.email ? { email: String(m.email).slice(0, 120) } : {}), ...(roles.length ? { roles: [...new Set<RoleId>(roles)] } : {}) });
  }
  const modules: Record<string, string> = {};
  if (raw?.modules && typeof raw.modules === 'object') for (const [k, v] of Object.entries(raw.modules)) { const g = safeLogin(String(v ?? '')); if (k && g) modules[k] = g; }
  const owner = safeLogin(String(raw?.owner ?? ''));
  return { members, modules, ...(owner ? { owner } : {}) };
}

export async function readTeam(projectPath: string): Promise<TeamFile> {
  try { return normalizeTeam(JSON.parse(await readFile(teamPath(projectPath), 'utf8'))); } catch { return emptyTeam(); }
}
export async function writeTeam(projectPath: string, team: TeamFile): Promise<void> {
  const t = normalizeTeam(team);
  const sorted: TeamFile = { ...(t.owner ? { owner: t.owner } : {}), members: t.members, modules: Object.fromEntries(Object.entries(t.modules).sort(([a], [b]) => a.localeCompare(b))) };
  await mkdir(dirname(teamPath(projectPath)), { recursive: true });
  await writeFile(teamPath(projectPath), JSON.stringify(sorted, null, 2) + '\n');
}

export async function readProgresses(projectPath: string): Promise<MemberProgress[]> {
  const dir = progressDir(projectPath);
  const out: MemberProgress[] = [];
  for (const f of await readdir(dir).catch(() => [] as string[])) {
    if (!f.endsWith('.json')) continue;
    try {
      const j = JSON.parse(await readFile(join(dir, f), 'utf8'));
      const github = safeLogin(String(j.github ?? f.slice(0, -5)));
      if (!github) continue;
      out.push({ github, updatedAt: String(j.updatedAt ?? ''), progress: Number(j.progress) || 0,
        modules: (Array.isArray(j.modules) ? j.modules : []).map((m: any) => ({ name: String(m.name ?? ''), status: m.status ?? 'planned', progress: Number(m.progress) || 0 })).filter((m: any) => m.name) });
    } catch { /* buzilgan fayl e'tiborsiz */ }
  }
  return out.sort((a, b) => a.github.localeCompare(b.github));
}
/** Faqat o'z faylini yozadi. O'zgarish bo'lmasa (updatedAt'dan tashqari) qayta yozmaydi. true = yozildi. */
export async function writeProgress(projectPath: string, mp: MemberProgress): Promise<boolean> {
  const f = join(progressDir(projectPath), `${safeLogin(mp.github)}.json`);
  const prev = await readFile(f, 'utf8').then((s) => JSON.parse(s), () => undefined);
  const strip = (x: any) => JSON.stringify({ g: x?.github, p: x?.progress, m: x?.modules });
  if (prev && strip(prev) === strip(mp)) return false;
  await mkdir(progressDir(projectPath), { recursive: true });
  await writeFile(f, JSON.stringify(mp, null, 2) + '\n');
  return true;
}

const run = async (cmd: string, args: string[], cwd?: string, timeout = 5000) => {
  try { return (await exec(cmd, args, { cwd, timeout, env: NOPROMPT })).stdout.trim(); } catch { return ''; }
};

/** Mahalliy foydalanuvchi: gh api user (bo'lsa), aks holda git config va noreply email. Hech qachon token saqlamaydi. */
export async function localIdentity(cwd?: string): Promise<TeamMember | null> {
  const name = await run('git', ['config', 'user.name'], cwd);
  const email = await run('git', ['config', 'user.email'], cwd);
  let github = await run('gh', ['api', 'user', '--jq', '.login'], cwd, 4000);
  if (!/^[A-Za-z0-9_.-]+$/.test(github)) github = '';
  if (!github) { const m = /^(?:\d+\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/i.exec(email); if (m) github = m[1]; }
  if (!github && name) github = safeLogin(name.toLowerCase().replace(/\s+/g, '-'));
  if (!github) return null;
  return { name: name || github, github, ...(email ? { email } : {}) };
}

/** Havola: https, ssh (ssh:// yoki git@host:), git:// yoki mahalliy yo'l. "-" bilan boshlanmasin. */
export const validRemote = (u: string) => !u.startsWith('-') && !/\s/.test(u) && /^(https?:\/\/[^/]+\/.+|ssh:\/\/.+|git:\/\/.+|file:\/\/\/.+|[\w.-]+@[\w.-]+:.+|\/.+)$/.test(u);

const errText = (e: any) => String(e?.stderr || e?.message || e).replace(/\s+/g, ' ').trim().slice(0, 300);

export async function verifyRemote(url: string): Promise<{ ok: boolean; error?: string; branches?: string[] }> {
  url = url.trim();
  if (!validRemote(url)) return { ok: false, error: "Havola noto'g'ri: https://github.com/<kim>/<repo>.git yoki git@github.com:<kim>/<repo>.git" };
  try {
    const { stdout } = await exec('git', ['ls-remote', '--heads', '--', url], { timeout: 25000, env: NOPROMPT });
    const branches = stdout.split('\n').map((l) => /refs\/heads\/(.+)$/.exec(l)?.[1]).filter((x): x is string => !!x);
    return { ok: true, branches };
  } catch (e: any) { return { ok: false, error: `Repoga ulanib bo'lmadi (git/gh kirish ma'lumotlarini tekshiring): ${errText(e)}` }; }
}

export async function cloneRepo(url: string, dest: string): Promise<{ ok: boolean; error?: string; branch?: string }> {
  url = url.trim();
  if (!validRemote(url)) return { ok: false, error: "Havola noto'g'ri" };
  if (existsSync(dest) && (await readdir(dest).catch(() => ['x'])).length) return { ok: false, error: "Tanlangan papka bo'sh emas" };
  try {
    await mkdir(dirname(dest), { recursive: true });
    await exec('git', ['clone', '-q', '--', url, dest], { timeout: 300000, env: NOPROMPT });
    const branch = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], dest);
    return { ok: true, branch: branch && branch !== 'HEAD' ? branch : undefined };
  } catch (e: any) { return { ok: false, error: `Klonlash xatosi: ${errText(e)}` }; }
}
