import { mkdtempSync, writeFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { DEFAULT_SYNC } from '@gooma/shared';
import { describe, expect, it } from 'vitest';
import { commitWorktree, currentBranch, ensureRepo, ensureWorktree, mergeAgentBranch, syncWorktree } from './worktrees.js';

describe('worktree → asosiy papka', () => {
  it('agent ishi commit qilinib, asosiy papkaga merge bo‘ladi; ikkinchi agent uni ko‘radi', async () => {
    const p = mkdtempSync(join(tmpdir(), 'gooma-wt-'));
    await ensureRepo(p);
    const main = await currentBranch(p);
    const a = await ensureWorktree(p, 'frontend-1');
    writeFileSync(join(a, 'index.html'), '<h1>todo</h1>');
    expect(await commitWorktree(a, 'FE-1: sahifa')).toBe(true);
    mkdirSync(join(p, 'docs'), { recursive: true }); writeFileSync(join(p, 'docs', 'LOYIHA.md'), '# memo'); // asosiy papkadagi commit qilinmagan hujjat
    expect((await mergeAgentBranch(p, 'gooma/frontend-1')).ok).toBe(true);
    expect(existsSync(join(p, 'index.html'))).toBe(true);
    const b = await ensureWorktree(p, 'frontend-2');
    await syncWorktree(b, main);
    expect(existsSync(join(b, 'index.html'))).toBe(true);
    expect(await commitWorktree(b, 'bo‘sh')).toBe(false);
  });
  it('ziddiyatda merge bekor qilinadi', async () => {
    const p = mkdtempSync(join(tmpdir(), 'gooma-wt-'));
    await ensureRepo(p);
    const a = await ensureWorktree(p, 'a'); const b = await ensureWorktree(p, 'b');
    writeFileSync(join(a, 'x.txt'), 'A'); await commitWorktree(a, 'a');
    writeFileSync(join(b, 'x.txt'), 'B'); await commitWorktree(b, 'b');
    expect((await mergeAgentBranch(p, 'gooma/a')).ok).toBe(true);
    expect((await mergeAgentBranch(p, 'gooma/b')).ok).toBe(false);
  });
  it('asosiy papkadagi begona o‘zgarishlar commit QILINMAYDI; gooma hujjatlari qilinadi', async () => {
    const p = mkdtempSync(join(tmpdir(), 'gooma-wt-'));
    await ensureRepo(p);
    const a = await ensureWorktree(p, 'a');
    writeFileSync(join(a, 'x.txt'), 'A'); await commitWorktree(a, 'a');
    writeFileSync(join(p, 'mening.txt'), 'foydalanuvchi fayli');
    mkdirSync(join(p, 'docs', 'reports'), { recursive: true }); writeFileSync(join(p, 'docs', 'reports', 'r.md'), '# r');
    expect((await mergeAgentBranch(p, 'gooma/a')).ok).toBe(true);
    const files = execFileSync('git', ['show', '--name-only', '--format=', 'HEAD~1'], { cwd: p }).toString() + execFileSync('git', ['log', '--name-only', '--format='], { cwd: p }).toString();
    expect(files).toContain('docs/reports/r.md'); expect(files).not.toContain('mening.txt');
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: p }).toString()).toContain('?? mening.txt');
  });
  it('begona saqlanmagan o‘zgarish merge ni to‘sa olsa — bekor qilinadi va aniq xabar', async () => {
    const p = mkdtempSync(join(tmpdir(), 'gooma-wt-'));
    await ensureRepo(p);
    writeFileSync(join(p, 'f.txt'), 'v1'); execFileSync('git', ['add', 'f.txt'], { cwd: p }); execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'f'], { cwd: p });
    const a = await ensureWorktree(p, 'a');
    writeFileSync(join(a, 'f.txt'), 'agent'); await commitWorktree(a, 'a');
    writeFileSync(join(p, 'f.txt'), 'foydalanuvchi tahriri');
    const r = await mergeAgentBranch(p, 'gooma/a');
    expect(r.ok).toBe(false); expect(r.dirty).toBe(true); expect(r.error).toContain('avval ularni commit qiling');
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: p }).toString()).toContain('M f.txt');
    expect(readFileSync(join(p, 'f.txt'), 'utf8')).toBe('foydalanuvchi tahriri');
  });
  it('sync autoPush standart bo‘yicha o‘chiq', () => { expect(DEFAULT_SYNC.autoPush).toBe(false); });
});
