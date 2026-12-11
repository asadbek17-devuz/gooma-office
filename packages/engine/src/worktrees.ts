import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { appendFile, mkdir as fsMkdir, readFile } from 'node:fs/promises';
import { assertRoot, mkdir, RootMissingError } from './rootguard.js';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { RoleId } from '@gooma/shared';

const exec = promisify(execFile);
const G = ['-c', 'user.name=gooma', '-c', 'user.email=gooma@local'];
/** Jamoa rejimida: commitlar mahalliy foydalanuvchi nomidan (loyiha papkasi bo'yicha). */
const identities = new Map<string, { name: string; email: string }>();
export function setCommitIdentity(root: string, id?: { name: string; email: string }): void { if (id) identities.set(root, id); else identities.delete(root); }
const idArgs = (cwd: string) => {
  for (const [root, id] of identities) if (cwd === root || cwd.startsWith(root + '/')) return ['-c', `user.name=${id.name}`, '-c', `user.email=${id.email}`];
  return G;
};
export const git = (cwd: string, ...args: string[]) => exec('git', [...idArgs(cwd), ...args], { cwd, maxBuffer: 16 * 1024 * 1024 });

/** Worktree'da ishlaydigan (kod yozuvchi) rollar. */
export const WORKTREE_ROLES: RoleId[] = ['frontend', 'backend', 'mobile', 'designer'];

/** Mavjud loyiha uchun papka bo'lishi shart (qayta yaratilmaydi). `create` faqat loyiha yaratish/klonlashda. */
export async function ensureRepo(path: string, create = false): Promise<void> {
  if (create) await fsMkdir(path, { recursive: true });
  else if (!existsSync(path)) throw new RootMissingError(path);
  else assertRoot(path);
  if (!existsSync(join(path, '.git'))) await git(path, 'init', '-q');
  try { await git(path, 'rev-parse', '--verify', 'HEAD'); }
  catch { await git(path, 'add', '-A'); await git(path, 'commit', '-q', '--allow-empty', '-m', 'gooma: boshlang\'ich holat'); }
  const ex = join(path, '.git', 'info', 'exclude');
  const cur = await readFile(ex, 'utf8').catch(() => '');
  if (!cur.includes('.gooma/')) await appendFile(ex, '\n.gooma/\n');
}

export async function ensureWorktree(projectPath: string, agentId: string): Promise<string> {
  assertRoot(projectPath); if (!existsSync(projectPath)) throw new RootMissingError(projectPath);
  const dir = join(projectPath, '.gooma', 'worktrees', agentId);
  if (existsSync(dir)) return dir;
  await mkdir(join(projectPath, '.gooma', 'worktrees'), { recursive: true });
  await git(projectPath, 'worktree', 'add', '-q', '-B', `gooma/${agentId}`, dir);
  return dir;
}

export async function listAgentBranches(projectPath: string): Promise<string[]> {
  const { stdout } = await git(projectPath, 'branch', '--list', 'gooma/*', '--format=%(refname:short)');
  return stdout.split('\n').map((s) => s.trim()).filter(Boolean);
}

/** Branchlarni joriy branchga merge qiladi (integratsiya agenti uchun yordamchi). */
export async function mergeBranches(projectPath: string, branches: string[]): Promise<{ merged: string[]; conflicts: string[] }> {
  const merged: string[] = []; const conflicts: string[] = [];
  for (const b of branches) {
    try { await git(projectPath, 'merge', '--no-edit', b); merged.push(b); }
    catch { await git(projectPath, 'merge', '--abort').catch(() => {}); conflicts.push(b); }
  }
  return { merged, conflicts };
}

/** Agent ishini o'z branchida commit qiladi. O'zgarish bo'lmasa false. */
export async function commitWorktree(dir: string, message: string): Promise<boolean> {
  assertRoot(dir); if (!existsSync(dir)) throw new RootMissingError(dir);
  await git(dir, 'add', '-A');
  const { stdout } = await git(dir, 'status', '--porcelain');
  if (!stdout.trim()) return false;
  await git(dir, 'commit', '-q', '-m', message.slice(0, 200));
  return true;
}

const mergeLocks = new Map<string, Promise<unknown>>();
/** Agent branchini asosiy papkaga (joriy branch) merge qiladi; ketma-ket, loyiha bo'yicha qulf bilan.
 *  Ziddiyat bo'lsa merge bekor qilinadi va false qaytadi. Asosiy papkadagi commit qilinmagan
 *  o'zgarishlar (masalan LOYIHA.md) avval commit qilinadi. */
export function withProjectLock<T>(projectPath: string, fn: () => Promise<T>): Promise<T> {
  const prev = mergeLocks.get(projectPath) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  mergeLocks.set(projectPath, run);
  return run;
}
export function mergeAgentBranch(projectPath: string, branch: string): Promise<{ ok: boolean; error?: string }> {
  return withProjectLock(projectPath, async () => {
    assertRoot(projectPath); if (!existsSync(projectPath)) throw new RootMissingError(projectPath);
    await git(projectPath, 'add', '-A');
    const { stdout } = await git(projectPath, 'status', '--porcelain');
    if (stdout.trim()) await git(projectPath, 'commit', '-q', '-m', 'gooma: hujjatlar yangilandi');
    try { await git(projectPath, 'merge', '--no-edit', '-q', branch); return { ok: true }; }
    catch (e: any) { await git(projectPath, 'merge', '--abort').catch(() => {}); return { ok: false, error: String(e?.stderr || e?.message || e).slice(0, 300) }; }
  });
}

/** Worktree'ni asosiy branchdagi so'nggi holatga yangilaydi (boshqa agentlar ishi ko'rinsin). */
export async function syncWorktree(dir: string, mainBranch: string): Promise<void> {
  assertRoot(dir); if (!existsSync(dir)) throw new RootMissingError(dir);
  try { await git(dir, 'merge', '--no-edit', '-q', mainBranch); } catch { await git(dir, 'merge', '--abort').catch(() => {}); }
}

export async function currentBranch(path: string): Promise<string> {
  const { stdout } = await git(path, 'rev-parse', '--abbrev-ref', 'HEAD');
  return stdout.trim();
}
