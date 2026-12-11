import { CLOUD_WORKFLOW_FILE } from '@gooma/shared';
import { K_LAST, K_REPO, K_REPOS, type KV } from './storage';

/** Token ruxsat bergan repo. ready = .github/workflows/gooma-cloud.yml mavjud ("Bulut tayyor"). */
export interface RepoEntry { name: string; ready: boolean }
export interface RepoState { repos: RepoEntry[]; last: string }

/** Saqlangan repolar; eski bitta-repo sozlamasidan (K_REPO) avtomatik ko'chiradi. */
export async function loadRepoState(kv: KV): Promise<RepoState | null> {
  let repos: RepoEntry[] = [];
  try {
    const raw = await kv.get(K_REPOS);
    if (raw) repos = (JSON.parse(raw) as unknown[]).flatMap((x) => typeof (x as RepoEntry)?.name === 'string' ? [{ name: (x as RepoEntry).name, ready: !!(x as RepoEntry).ready }] : []);
  } catch { repos = []; }
  const legacy = await kv.get(K_REPO);
  if (legacy && !repos.some((r) => r.name === legacy)) repos = [{ name: legacy, ready: true }, ...repos];
  if (!repos.length) return null;
  const last = await kv.get(K_LAST);
  return { repos, last: last && repos.some((r) => r.name === last) ? last : (legacy && repos.some((r) => r.name === legacy) ? legacy : repos[0].name) };
}

export async function saveRepoState(kv: KV, st: RepoState): Promise<void> {
  await kv.set(K_REPOS, JSON.stringify(st.repos)); await kv.set(K_LAST, st.last); await kv.set(K_REPO, st.last); // K_REPO: eski versiyalar bilan moslik
}

export const readyLabel = (r: RepoEntry) => (r.ready ? 'Bulut tayyor' : 'Bulut yoqilmagan');
export const WORKFLOW_PATH = `.github/workflows/${CLOUD_WORKFLOW_FILE}`;
