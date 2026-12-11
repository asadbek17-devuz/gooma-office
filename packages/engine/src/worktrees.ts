import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { RoleId } from '@gooma/shared';

const exec = promisify(execFile);
const G = ['-c', 'user.name=gooma', '-c', 'user.email=gooma@local'];
const git = (cwd: string, ...args: string[]) => exec('git', [...G, ...args], { cwd });

/** Worktree'da ishlaydigan (kod yozuvchi) rollar. */
export const WORKTREE_ROLES: RoleId[] = ['frontend', 'backend', 'mobile', 'designer'];

export async function ensureRepo(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
  if (!existsSync(join(path, '.git'))) await git(path, 'init', '-q');
  try { await git(path, 'rev-parse', '--verify', 'HEAD'); }
  catch { await git(path, 'add', '-A'); await git(path, 'commit', '-q', '--allow-empty', '-m', 'gooma: boshlang\'ich holat'); }
  const ex = join(path, '.git', 'info', 'exclude');
  const cur = await readFile(ex, 'utf8').catch(() => '');
  if (!cur.includes('.gooma/')) await appendFile(ex, '\n.gooma/\n');
}

export async function ensureWorktree(projectPath: string, agentId: string): Promise<string> {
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
