import { describe, expect, it } from 'vitest';
import { GithubClient } from './api';
import { loadRepoState, saveRepoState } from './repos';
import { K_LAST, K_REPO, memoryKV } from './storage';

describe('repolar', () => {
  it('eski bitta-repo sozlamasi ko\'chiriladi', async () => {
    const kv = memoryKV({ [K_REPO]: 'ali/eski' });
    const st = await loadRepoState(kv);
    expect(st).toEqual({ repos: [{ name: 'ali/eski', ready: true }], last: 'ali/eski' });
    expect(await loadRepoState(memoryKV())).toBeNull();
  });
  it('oxirgi tanlangan repo eslab qolinadi', async () => {
    const kv = memoryKV(); await saveRepoState(kv, { repos: [{ name: 'a/x', ready: true }, { name: 'a/y', ready: false }], last: 'a/y' });
    expect((await loadRepoState(kv))?.last).toBe('a/y'); expect(await kv.get(K_LAST)).toBe('a/y');
  });
  it('discoverRepos: workflow bor repo "tayyor"', async () => {
    const f = (async (url: string) => {
      const ok = (json: unknown) => ({ ok: true, status: 200, headers: new Headers(), json: async () => json });
      if (url.includes('/user/repos')) return ok([{ full_name: 'a/x' }, { full_name: 'a/y' }, { full_name: 'a/old', archived: true }]);
      if (url.includes('/repos/a/x/contents/.github/workflows/gooma-cloud.yml')) return ok({});
      return { ok: false, status: 404, headers: new Headers(), json: async () => ({ message: 'Not Found' }) };
    }) as unknown as typeof fetch;
    expect(await new GithubClient('x/x', 'tok', f).discoverRepos()).toEqual([{ name: 'a/x', ready: true }, { name: 'a/y', ready: false }]);
  });
});
