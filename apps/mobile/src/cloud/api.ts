import { MAX_IMAGES, type PreparedImage } from './image';
import { WORKFLOW_PATH, type RepoEntry } from './repos';
import { CLOUD_LABEL, CLOUD_MODEL_CHOICES, type CloudModelChoice, CLOUD_WORKFLOW_FILE, deriveStatus, parseRepo, type CloudStatus, type GhIssue, type GhPull, type GhRun } from '@gooma/shared';

export const ATTACH_DIR = '.gooma/attachments';
export function attachmentName(ext: string, now = new Date(), rand = Math.random().toString(36).slice(2, 8)): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}-${rand}.${ext}`;
}
/** Issue matni: har rasm uchun ko'rinadigan rasm + agent Read qila oladigan fayl yo'li. */
export function issueBody(body: string, files: { path: string; url: string }[]): string {
  if (!files.length) return body;
  return `${body.trim()}\n\n${files.map((f) => `![rasm](${f.url}?raw=true)\nRasm fayli: ${f.path}`).join('\n\n')}\n`.trimStart();
}

export class CloudError extends Error { constructor(msg: string, readonly status = 0) { super(msg); } }

export interface TaskItem { number: number; title: string; status: CloudStatus; createdAt: string; url: string; prNumber?: number }
export interface FileChange { filename: string; additions: number; deletions: number; status: string }
export interface TaskDetail {
  number: number; title: string; body: string; status: CloudStatus; url: string; createdAt: string;
  reason?: string; comment?: string; commentUrl?: string; run?: GhRun; pull?: GhPull; files: FileChange[]; additions: number; deletions: number;
}
type GhComment = { body?: string | null; html_url: string; user?: { type?: string; login?: string }; created_at: string; updated_at?: string };

const hhmm = (epochSec: number) => new Date(epochSec * 1000).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });

/** Xato javobini o'zbekcha xabarga aylantiradi. */
export function describeError(status: number, headers: { get(n: string): string | null }, apiMessage?: string): string {
  if (status === 401) return 'Token yaroqsiz yoki muddati tugagan. Sozlamalarda yangi token kiriting.';
  if (status === 403 || status === 429) {
    if (headers.get('x-ratelimit-remaining') === '0' || status === 429 || /rate limit/i.test(apiMessage ?? '')) {
      const reset = Number(headers.get('x-ratelimit-reset'));
      return `GitHub so‘rovlar limiti tugadi${reset ? `, ${hhmm(reset)} dan keyin qayta urinib ko‘ring` : ', birozdan keyin qayta urinib ko‘ring'}.`;
    }
    return 'Ruxsat yetarli emas. Token faqat shu repo uchun Issues, Pull requests, Contents (Read and write) va Actions (Read) ruxsatlariga ega bo‘lsin.';
  }
  if (status === 404) return 'Repo yoki vazifa topilmadi. Repo nomi va tokenning shu repoga ruxsatini tekshiring.';
  if (status === 405 || status === 409) return 'Birlashtirib bo‘lmadi (konflikt yoki tekshiruvlar tugamagan). “Tuzat” orqali Claudega ayting.';
  if (status === 422) return `GitHub so‘rovni qabul qilmadi${apiMessage ? `: ${apiMessage}` : ''}.`;
  if (status >= 500) return 'GitHub vaqtincha ishlamayapti. Birozdan keyin urinib ko‘ring.';
  return `Kutilmagan xato (${status})${apiMessage ? `: ${apiMessage}` : ''}.`;
}

/** Markdown/HTML ni oddiy matnga yaqinlashtiradi (Claude kuzatuv izohini ko'rsatish uchun). */
export function plainText(md: string): string {
  return md.replace(/<!--[\s\S]*?-->/g, '').replace(/<img[^>]*>/gi, '').replace(/<\/?(?:details|summary|br|p|div|span|a|b|i|strong|em)[^>]*>/gi, '\n')
    .replace(/\*\*(.+?)\*\*/g, '$1').replace(/`{3}[\w-]*\n?/g, '').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)').replace(/\n{3,}/g, '\n\n').trim();
}

export class GithubClient {
  readonly owner: string; readonly repo: string;
  constructor(repoName: string, private token: string, private f: typeof fetch = (...a) => fetch(...a)) {
    const p = parseRepo(repoName); if (!p) throw new CloudError('Repo nomi noto‘g‘ri. Format: egasi/nomi');
    this.owner = p.owner; this.repo = p.repo;
  }
  private get base() { return `https://api.github.com/repos/${this.owner}/${this.repo}`; }

  private async req<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    let res: Response;
    try {
      res = await this.f(path.startsWith('http') ? path : this.base + path, {
        method: init.method ?? 'GET',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
    } catch { throw new CloudError('Internetga ulanib bo‘lmadi.'); }
    if (!res.ok) {
      let msg: string | undefined; try { msg = (await res.json())?.message; } catch { /* ignore */ }
      throw new CloudError(describeError(res.status, res.headers, msg), res.status);
    }
    if (res.status === 204) return undefined as T;
    try { return (await res.json()) as T; } catch { return undefined as T; }
  }

  private runs() { return this.req<{ workflow_runs: GhRun[] }>(`/actions/workflows/${CLOUD_WORKFLOW_FILE}/runs?per_page=60`).then((r) => r.workflow_runs ?? [], (e) => { if (e instanceof CloudError && e.status === 404) return [] as GhRun[]; throw e; }); }
  private pulls() { return this.req<GhPull[]>('/pulls?state=all&per_page=60&sort=created&direction=desc'); }

  /** gooma yorlig'li issue'lar, yangisi birinchi. 3 ta so'rov. */
  async listTasks(): Promise<TaskItem[]> {
    const [issues, runs, pulls] = await Promise.all([
      this.req<GhIssue[]>(`/issues?labels=${CLOUD_LABEL}&state=all&per_page=50&sort=created&direction=desc`), this.runs(), this.pulls(),
    ]);
    return issues.filter((i) => !i.pull_request).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .map((i) => { const d = deriveStatus(i, runs, pulls, issues); return { number: i.number, title: i.title, status: d.status, createdAt: i.created_at, url: i.html_url, prNumber: d.pull?.number }; });
  }

  async getTask(n: number): Promise<TaskDetail> {
    const [issue, comments, runs, pulls] = await Promise.all([this.req<GhIssue>(`/issues/${n}`), this.req<GhComment[]>(`/issues/${n}/comments?per_page=100`), this.runs(), this.pulls()]);
    const d = deriveStatus(issue, runs, pulls, [issue]);
    const bot = [...comments].reverse().find((c) => c.user?.type === 'Bot' || /\[bot\]$/.test(c.user?.login ?? ''));
    let files: FileChange[] = [];
    if (d.pull) files = (await this.req<FileChange[]>(`/pulls/${d.pull.number}/files?per_page=100`).catch(() => [])).map((f) => ({ filename: f.filename, additions: f.additions, deletions: f.deletions, status: f.status }));
    return {
      number: n, title: issue.title, body: issue.body ?? '', status: d.status, url: issue.html_url, createdAt: issue.created_at,
      comment: bot?.body ? plainText(bot.body) : undefined, commentUrl: bot?.html_url, run: d.run, pull: d.pull, reason: d.reason, files,
      additions: files.reduce((s, f) => s + f.additions, 0), deletions: files.reduce((s, f) => s + f.deletions, 0),
    };
  }

  async createTask(title: string, body: string, images: PreparedImage[] = [], onProgress?: (done: number, total: number) => void, model: CloudModelChoice = 'opus'): Promise<number> {
    if (!title.trim()) throw new CloudError('Sarlavha bo‘sh');
    if (images.length > MAX_IMAGES) throw new CloudError(`Ko‘pi bilan ${MAX_IMAGES} ta rasm biriktirish mumkin.`);
    const uploaded: { path: string; url: string }[] = [];
    for (let i = 0; i < images.length; i++) {
      onProgress?.(i + 1, images.length);
      try { uploaded.push(await this.putAttachment(images[i])); }
      catch (e) { throw new CloudError(`Rasm yuklanmadi (${i + 1}/${images.length}): ${e instanceof Error ? e.message : String(e)}`, e instanceof CloudError ? e.status : 0); }
    }
    const mc = CLOUD_MODEL_CHOICES.find((c) => c.id === model) ?? CLOUD_MODEL_CHOICES[0];
    await this.ensureLabel(mc.label, mc.color, `gooma: ${mc.title}`);
    const r = await this.req<{ number: number }>('/issues', { method: 'POST', body: { title: title.trim().slice(0, 200), body: issueBody(body, uploaded), labels: [CLOUD_LABEL, mc.label] } });
    return r.number;
  }
  /** Yorliq yo'q bo'lsa yaratadi; 422 (allaqachon bor) e'tiborsiz. */
  async ensureLabel(name: string, color: string, description: string): Promise<void> {
    try { await this.req('/labels', { method: 'POST', body: { name, color, description } }); }
    catch { /* 422 = allaqachon bor; boshqa xatolar ham to'sqinlik emas: issue yaratilishi haqiqiy xatoni ko'rsatadi */ }
  }
  /** Rasmni asosiy branch'dagi .gooma/attachments/ ga yuklaydi (Contents API). */
  async putAttachment(img: PreparedImage, now = new Date()): Promise<{ path: string; url: string }> {
    const path = `${ATTACH_DIR}/${attachmentName(img.ext, now)}`;
    const r = await this.req<{ content?: { html_url?: string } }>(`/contents/${path}`, { method: 'PUT', body: { message: 'gooma: rasm biriktirildi', content: img.base64 } });
    return { path, url: r?.content?.html_url ?? `https://github.com/${this.owner}/${this.repo}/blob/HEAD/${path}` };
  }
  /** Squash merge; keyin branchni o'chirishga urinadi (xato bo'lsa e'tiborsiz). */
  async merge(pr: number): Promise<void> {
    const info = await this.req<GhPull>(`/pulls/${pr}`).catch(() => undefined);
    await this.req(`/pulls/${pr}/merge`, { method: 'PUT', body: { merge_method: 'squash' } });
    if (info?.head?.ref?.startsWith('claude/')) await this.req(`/git/refs/heads/${info.head.ref.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE' }).catch(() => {});
  }
  /** "Tuzat": PR bo'lsa PR ga, bo'lmasa issue ga `@claude ...` izohi. */
  async fix(target: number, text: string): Promise<void> {
    const t = text.trim(); if (!t) throw new CloudError('Matn bo‘sh');
    await this.req(`/issues/${target}/comments`, { method: 'POST', body: { body: `@claude ${t}` } });
  }
  async close(n: number): Promise<void> { await this.req(`/issues/${n}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'not_planned' } }); }
  /** Token ruxsat bergan repolar (fine-grained token faqat berilganlarini qaytaradi); gooma workflow bori "tayyor". */
  async discoverRepos(): Promise<RepoEntry[]> {
    const list = await this.req<{ full_name: string; archived?: boolean }[]>('https://api.github.com/user/repos?per_page=100&sort=updated');
    const names = list.filter((r) => !r.archived).map((r) => r.full_name);
    const out: RepoEntry[] = [];
    for (let i = 0; i < names.length; i += 10) {
      out.push(...await Promise.all(names.slice(i, i + 10).map(async (name) => {
        try { await this.req(`https://api.github.com/repos/${name}/contents/${WORKFLOW_PATH}`); return { name, ready: true }; } catch { return { name, ready: false }; }
      })));
    }
    return out;
  }
  /** Token va repo ishlashini tekshiradi. */
  async ping(): Promise<void> { await this.req(''); }
}
