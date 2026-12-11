// ───────────── Bulut vazifalari (GitHub Actions + anthropics/claude-code-action) ─────────────
// Telefon va kompyuter uchun umumiy toza mantiq: holatni aniqlash, nomlar. Tarmoq/IO yo'q.
export const CLOUD_LABEL = 'gooma';
export const CLOUD_WORKFLOW_FILE = 'gooma-cloud.yml';
export const CLOUD_SECRET = 'CLAUDE_CODE_OAUTH_TOKEN';
export const CLOUD_DEFAULT_MODEL = 'claude-sonnet-5-5';
export const CLOUD_BRANCH_PREFIX = 'claude/';

export type CloudStatus = 'queued' | 'running' | 'ready' | 'error' | 'merged' | 'closed';
export const CLOUD_STATUS_LABEL: Record<CloudStatus, string> = {
  queued: 'Navbatda', running: 'Ishlayapti', ready: 'Tayyor', error: 'Xato', merged: 'Qabul qilingan', closed: 'Bekor qilingan',
};

/** GitHub REST javoblaridan kerakli maydonlar (ikkala ilova ham shu shaklga keltiradi). */
export interface GhLabel { name: string }
export interface GhIssue { number: number; title: string; body?: string | null; state: 'open' | 'closed'; created_at: string; updated_at: string; html_url: string; labels: GhLabel[]; user?: { login: string }; pull_request?: unknown }
export interface GhRun { id: number; name?: string | null; display_title?: string | null; status: string | null; conclusion: string | null; created_at: string; updated_at?: string; html_url: string; head_branch?: string | null }
export interface GhPull { number: number; title: string; state: 'open' | 'closed'; merged_at?: string | null; merged?: boolean; html_url: string; head: { ref: string }; body?: string | null; draft?: boolean }

/** Workflow `run-name: gooma #<raqam>` — runni vazifaga bog'laydi. */
export const runIssueNumber = (r: GhRun): number | null => {
  const m = /gooma\s+#(\d+)/i.exec(`${r.display_title ?? ''} ${r.name ?? ''}`);
  return m ? Number(m[1]) : null;
};

/** Claude yaratgan branch: claude/issue-<N>-... */
export const branchIssueNumber = (ref: string): number | null => {
  const m = /^claude\/issue-(\d+)(?:-|$)/.exec(ref);
  return m ? Number(m[1]) : null;
};

/** Vazifaga tegishli PR: branch nomi yoki "#N" (Closes/Fixes) bo'yicha. Eng yangisi. */
export function findPull(issueNumber: number, pulls: GhPull[]): GhPull | undefined {
  const re = new RegExp(`(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s+#${issueNumber}\\b`, 'i');
  return pulls.filter((p) => branchIssueNumber(p.head.ref) === issueNumber || re.test(p.body ?? '')).sort((a, b) => b.number - a.number)[0];
}

export interface CloudTaskState { status: CloudStatus; pull?: GhPull; run?: GhRun }

/** Vazifa holati: oxirgi run (issue yoki uning PR raqami bo'yicha) + PR + issue holatidan. */
export function deriveStatus(issue: GhIssue, runs: GhRun[], pulls: GhPull[]): CloudTaskState {
  const pull = findPull(issue.number, pulls);
  const nums = new Set([issue.number, ...(pull ? [pull.number] : [])]);
  const run = runs.filter((r) => { const n = runIssueNumber(r); return n !== null && nums.has(n); })
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  if (pull && (pull.merged_at || pull.merged)) return { status: 'merged', pull, run };
  if (issue.state === 'closed') return { status: 'closed', pull, run };
  if (!run) return { status: 'queued', pull };
  if (run.status !== 'completed') return { status: run.status === 'in_progress' ? 'running' : 'queued', pull, run };
  if (run.conclusion === 'success' || run.conclusion === 'neutral' || run.conclusion === 'skipped') return { status: 'ready', pull, run };
  return { status: 'error', pull, run };
}

/** Repo nomi "egasi/nomi" yoki GitHub havolasidan. */
export function parseRepo(input: string): { owner: string; repo: string } | null {
  const s = input.trim().replace(/\.git$/, '').replace(/\/+$/, '');
  const m = /^(?:https?:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/.exec(s);
  return m && !m[2].startsWith('-') ? { owner: m[1], repo: m[2] } : null;
}

/** Desktop <-> engine ko'prigi uchun turlar. */
export interface CloudCheck { id: 'repo' | 'workflow' | 'secret' | 'gh'; ok: boolean; detail?: string }
export interface CloudInfo { repo?: string; ghInstalled: boolean; ghLoggedIn: boolean; ghUser?: string; workflow: boolean; secret: boolean | null; model: string }
export interface CloudTask { number: number; title: string; url: string; status: CloudStatus; createdAt: string; pr?: { number: number; url: string; merged: boolean }; runUrl?: string }
export interface ClaudeConnectState { phase: 'start' | 'browser' | 'code' | 'got' | 'writing' | 'done' | 'error' | 'cancelled'; text: string }
export interface ClaudeConnectResult { ok: boolean; error?: string; unsupported?: boolean; cancelled?: boolean }
export interface CloudBridge {
  /** `claude setup-token` ni ko'rinmas terminalda ishga tushirib, tokenni GitHub secret'ga yozadi. Token renderer'ga o'tmaydi. */
  connectClaude?(projectId: string): Promise<ClaudeConnectResult>;
  connectCancel?(): Promise<void>;
  connectCode?(code: string): Promise<void>;
  onConnectState?(cb: (s: ClaudeConnectState) => void): () => void;
  info(projectId: string): Promise<CloudInfo>;
  createRepo(projectId: string): Promise<{ ok: boolean; error?: string; repo?: string }>;
  installWorkflow(projectId: string, model?: string): Promise<{ ok: boolean; error?: string; changed?: boolean; pushed?: boolean }>;
  setSecret(projectId: string, token: string): Promise<{ ok: boolean; error?: string }>;
  tasks(projectId: string): Promise<{ ok: boolean; error?: string; tasks: CloudTask[] }>;
  merge(projectId: string, pr: number): Promise<{ ok: boolean; error?: string }>;
  comment(projectId: string, issue: number, text: string): Promise<{ ok: boolean; error?: string }>;
  createTask(projectId: string, title: string, body: string): Promise<{ ok: boolean; error?: string; number?: number }>;
  /** Matnni QR (data URL) ga aylantiradi — telefonga repo nomini ko'chirish uchun. */
  qr?(text: string): Promise<string>;
}
