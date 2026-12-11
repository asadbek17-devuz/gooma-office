import { execFile } from 'node:child_process';
import type { GhUserHit, InviteState, RepoInvitation } from '@gooma/shared';

export type GhRun = (args: string[], o?: { cwd?: string; timeout?: number }) => Promise<{ ok: boolean; stdout: string; stderr: string; missing?: boolean }>;

/** Haqiqiy gh chaqiruvi. Token argv/logga tushmaydi (gh o'zi saqlaydi). */
export const realGh: GhRun = (args, o = {}) => new Promise((resolve) => {
  const cp = execFile('gh', args, { cwd: o.cwd, timeout: o.timeout ?? 20000, maxBuffer: 8 << 20, env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' } },
    (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout), stderr: String(stderr || (err as any)?.message || ''), missing: (err as any)?.code === 'ENOENT' }));
  cp.stdin?.on('error', () => {}); cp.stdin?.end();
});
let current: GhRun = realGh;
/** Faqat sinov uchun: gh o'rniga soxta. */
export function setGhRunner(r?: GhRun): void { current = r ?? realGh; }

const NO_GH = "GitHub CLI (gh) o'rnatilmagan yoki kirilmagan. Terminalda `gh auth login` bajaring";
const short = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 200);
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
export const repoSlug = (url?: string): string | undefined => {
  const m = url && /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(url.trim());
  return m ? `${m[1]}/${m[2]}` : undefined;
};
const SLUG = /^[\w.-]+\/[\w.-]+$/;

export class GhTeam {
  private run(args: string[], timeout?: number) { return current(args, { timeout }); }
  private async need(): Promise<string | undefined> {
    const r = await this.run(['api', 'user', '--jq', '.login'], 8000);
    return r.ok ? undefined : r.missing ? NO_GH : `${NO_GH} (${short(r.stderr)})`;
  }

  /** Login bo'yicha qidirish; so'rov kamida 2 belgi. */
  async searchUsers(q: string): Promise<{ ok: boolean; error?: string; items: GhUserHit[] }> {
    q = q.trim().replace(/^@/, '');
    if (q.length < 2 || !/^[\w.-]+$/.test(q)) return { ok: true, items: [] };
    const r = await this.run(['api', '-X', 'GET', 'search/users', '-f', `q=${q} in:login`, '-f', 'per_page=8']);
    if (!r.ok) return { ok: false, error: r.missing ? NO_GH : short(r.stderr), items: [] };
    try {
      const j = JSON.parse(r.stdout);
      return { ok: true, items: (Array.isArray(j.items) ? j.items : []).filter((u: any) => LOGIN.test(String(u.login))).map((u: any) => ({ login: String(u.login), ...(u.name ? { name: String(u.name) } : {}), ...(u.avatar_url ? { avatar: String(u.avatar_url) } : {}) })) };
    } catch { return { ok: false, error: "GitHub javobi noto'g'ri", items: [] }; }
  }

  /** Collaborator sifatida taklif (push huquqi). */
  async invite(repo: string | undefined, login: string): Promise<{ ok: boolean; error?: string }> {
    login = login.trim().replace(/^@/, '');
    if (!repo || !SLUG.test(repo)) return { ok: false, error: 'Avval GitHub repo ulang' };
    if (!LOGIN.test(login)) return { ok: false, error: "GitHub login noto'g'ri" };
    const bad = await this.need(); if (bad) return { ok: false, error: bad };
    const r = await this.run(['api', '-X', 'PUT', `repos/${repo}/collaborators/${login}`, '-f', 'permission=push']);
    return r.ok ? { ok: true } : { ok: false, error: short(r.stderr) || 'Taklif yuborilmadi (repo egasi bo‘lishingiz kerak)' };
  }

  /** a'zolar holati: accepted (collaborator) / pending (taklif kutilmoqda). */
  async inviteStatus(repo: string | undefined, logins: string[]): Promise<{ ok: boolean; error?: string; status: Record<string, InviteState> }> {
    const status: Record<string, InviteState> = {};
    for (const l of logins) status[l.toLowerCase()] = 'unknown';
    if (!repo || !SLUG.test(repo)) return { ok: false, error: 'Repo ulanmagan', status };
    const c = await this.run(['api', `repos/${repo}/collaborators`, '--paginate', '--jq', '.[].login']);
    if (!c.ok) return { ok: false, error: c.missing ? NO_GH : short(c.stderr), status };
    const acc = new Set(c.stdout.split('\n').map((x) => x.trim().toLowerCase()).filter(Boolean));
    const p = await this.run(['api', `repos/${repo}/invitations`, '--paginate', '--jq', '.[].invitee.login']);
    const pend = new Set(p.ok ? p.stdout.split('\n').map((x) => x.trim().toLowerCase()).filter(Boolean) : []);
    for (const l of Object.keys(status)) status[l] = acc.has(l) ? 'accepted' : pend.has(l) ? 'pending' : 'unknown';
    return { ok: true, status };
  }

  async invitations(): Promise<{ ok: boolean; error?: string; items: RepoInvitation[] }> {
    const r = await this.run(['api', 'user/repository_invitations']);
    if (!r.ok) return { ok: false, error: r.missing ? NO_GH : short(r.stderr), items: [] };
    try {
      const j = JSON.parse(r.stdout);
      return { ok: true, items: (Array.isArray(j) ? j : []).filter((x: any) => x?.id && x.repository?.full_name).map((x: any) => ({ id: Number(x.id), repo: String(x.repository.full_name), cloneUrl: String(x.repository.clone_url ?? `${x.repository.html_url}.git`), inviter: String(x.inviter?.login ?? ''), at: String(x.created_at ?? '') })) };
    } catch { return { ok: false, error: "GitHub javobi noto'g'ri", items: [] }; }
  }
  async accept(id: number): Promise<{ ok: boolean; error?: string }> {
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Taklif id noto'g'ri" };
    const r = await this.run(['api', '-X', 'PATCH', `user/repository_invitations/${id}`]);
    return r.ok ? { ok: true } : { ok: false, error: short(r.stderr) || 'Qabul qilinmadi' };
  }
  async decline(id: number): Promise<{ ok: boolean; error?: string }> {
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Taklif id noto'g'ri" };
    const r = await this.run(['api', '-X', 'DELETE', `user/repository_invitations/${id}`]);
    return r.ok ? { ok: true } : { ok: false, error: short(r.stderr) || 'Rad etilmadi' };
  }
}
