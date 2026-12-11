import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    writeFileSync(join(p, 'LOYIHA.md'), '# memo'); // asosiy papkadagi commit qilinmagan hujjat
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
});
