import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { mkdir } from './rootguard.js';
import { join } from 'node:path';
import {
  CLOUD_BRANCH_PREFIX, CLOUD_DEFAULT_MODEL, CLOUD_MODEL_LABELS, CLOUD_LABEL, CLOUD_SECRET, CLOUD_WORKFLOW_FILE, deriveStatus, parseRepo,
  type CloudInfo, type CloudTask, type GhIssue, type GhPull, type GhRun,
} from '@gooma/shared';

/** Bulut vazifalari: loyihaning o'z (yopiq) GitHub repo'sida anthropics/claude-code-action@v1 ishlaydi. */

export const workflowPath = (projectPath: string) => join(projectPath, '.github', 'workflows', CLOUD_WORKFLOW_FILE);

/** Bajarilmasligi shart bo'lgan deploy/nashr buyruqlari. */
export const DEPLOY_DENY = [
  'Bash(vercel:*)', 'Bash(netlify:*)', 'Bash(firebase deploy:*)', 'Bash(fly deploy:*)', 'Bash(flyctl deploy:*)', 'Bash(wrangler:*)',
  'Bash(kubectl:*)', 'Bash(helm:*)', 'Bash(terraform apply:*)', 'Bash(docker push:*)', 'Bash(npm publish:*)', 'Bash(pnpm publish:*)',
  'Bash(yarn publish:*)', 'Bash(gh release:*)', 'Bash(gh workflow run:*)', 'Bash(git push --force:*)', 'Bash(git push -f:*)',
];

/** Telefondan biriktirilgan rasmlar haqida agent qoidasi (.gooma/attachments). */
export const CLOUD_IMAGE_RULE = 'Vazifada \'Rasm fayli:\' bilan ko‘rsatilgan rasmlar bo‘lsa, ularni Read bilan oching va ko‘rib chiqing; vazifani rasmga qarab bajaring. .gooma/attachments ni o‘zgartirmang va PR ga qo‘shmang.';

const SAFE_MODEL = /^[A-Za-z0-9._:-]{1,80}$/;

/** Bulut agentiga ruxsat etilgan asboblar (faqat kerakli). */
export const CLOUD_ALLOWED_TOOLS = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash(git:*)', 'Bash(pnpm:*)', 'Bash(npm:*)', 'Bash(npx:*)', 'Bash(yarn:*)', 'Bash(node:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(mkdir:*)'];

export interface WorkflowOpts { model?: string; defaultBranch?: string }

/** Workflow YAML. Faqat repo egasi ishga tushira oladi (begonalar uchun hech qachon). */
export function buildWorkflow(opts: WorkflowOpts = {}): string {
  const model = opts.model && SAFE_MODEL.test(opts.model) ? opts.model : CLOUD_DEFAULT_MODEL;
  const rules = 'Siz gooma bulut agentisiz. Avval LOYIHA.md va ARXITEKTURA.md fayllarini (agar mavjud bo\'lsa) o\'qing va ularga amal qiling. '
    + 'Vazifani kichik, tekshirilgan o\'zgarishlar bilan bajaring, testlarni ishga tushiring. '
    + 'Deploy, nashr (publish), force-push va infratuzilmani o\'zgartiruvchi buyruqlarni HECH QACHON bajarmang. '
    + 'Qisqa va aniq bo\'ling: faqat vazifaga tegishli, markazlashgan o\'zgarishlar qiling, aloqasiz fayllarni o\'qib/kezib chiqmang. '
    + 'Javob va izohlarni o\'zbek tilida yozing. '
    + CLOUD_IMAGE_RULE;
  return `# gooma bulut vazifalari — gooma tomonidan yaratilgan (gooma uni qayta yozishi mumkin).
# Faqat repo egasi ishga tushira oladi: issue'ga "${CLOUD_LABEL}" yorlig'i qo'yganda yoki izohda @claude yozganda.
name: Gooma Bulut
run-name: gooma #\${{ github.event.issue.number }}

on:
  issues:
    types: [labeled]
  issue_comment:
    types: [created]

concurrency:
  group: gooma-cloud-\${{ github.event.issue.number }}
  cancel-in-progress: false

permissions:
  contents: write
  pull-requests: write
  issues: write
  actions: read
  id-token: write

jobs:
  claude:
    # Qo'riqchi: faqat repo egasi (github.actor == repository_owner / author_association OWNER). Begonalar uchun ishlamaydi.
    if: |
      (github.event_name == 'issues'
        && github.event.label.name == '${CLOUD_LABEL}'
        && github.actor == github.repository_owner
        && github.event.issue.user.login == github.repository_owner)
      || (github.event_name == 'issue_comment'
        && contains(github.event.comment.body, '@claude')
        && github.event.comment.user.login == github.repository_owner
        && github.event.comment.author_association == 'OWNER')
    runs-on: ubuntu-latest
    timeout-minutes: 60
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 1

      # Bog'liqliklar keshi (lock fayl bor bo'lsa)
      - uses: pnpm/action-setup@v4
        if: \${{ hashFiles('pnpm-lock.yaml') != '' }}
      - uses: actions/setup-node@v4
        if: \${{ hashFiles('pnpm-lock.yaml') != '' }}
        with:
          cache: pnpm
      - uses: actions/setup-node@v4
        if: \${{ hashFiles('pnpm-lock.yaml') == '' && hashFiles('package-lock.json') != '' }}
        with:
          cache: npm

      # Model: issue yorlig'idan (model:opus|sonnet|haiku) qat'iy jadval bo'yicha; yorliq matni hech qachon buyruq satriga qo'yilmaydi.
      - name: Model tanlash
        id: model
        env:
          LABELS: \${{ toJSON(github.event.issue.labels.*.name) }}
        run: |
          M='${model}'
          while IFS= read -r L; do
            case "$L" in
${Object.entries(CLOUD_MODEL_LABELS).map(([k, v]) => `              '${k}') M='${v}'; break ;;`).join('\n')}
            esac
          done < <(printf '%s' "$LABELS" | jq -r '.[]?' 2>/dev/null)
          echo "model=$M" >> "$GITHUB_OUTPUT"

      - uses: anthropics/claude-code-action@v1
        with:
          claude_code_oauth_token: \${{ secrets.${CLOUD_SECRET} }}
          github_token: \${{ secrets.GITHUB_TOKEN }}
          label_trigger: ${CLOUD_LABEL}
          trigger_phrase: '@claude'
          branch_prefix: ${CLOUD_BRANCH_PREFIX}
          additional_permissions: |
            actions: read
          claude_args: |
            --model \${{ steps.model.outputs.model }}
            --max-turns 30
            --append-system-prompt "${rules}"
            --allowedTools "${CLOUD_ALLOWED_TOOLS.join(',')}"
            --disallowedTools "${DEPLOY_DENY.join(',')}"

      # Claude branch'ni yuboradi; PR'ni biz ochamiz, shunda telefondan "Qabul qilish" ishlaydi.
      - name: PR ochish
        if: \${{ always() && github.event_name == 'issues' }}
        env:
          GH_TOKEN: \${{ github.token }}
          N: \${{ github.event.issue.number }}
          TITLE: \${{ github.event.issue.title }}
          BASE: \${{ github.event.repository.default_branch }}
        run: |
          BR=$(gh api "repos/$GITHUB_REPOSITORY/branches?per_page=100" --paginate --jq ".[].name | select(startswith(\\"${CLOUD_BRANCH_PREFIX}issue-$N-\\"))" | head -n1)
          [ -z "$BR" ] && { echo "Claude branch yaratmadi — PR kerak emas."; exit 0; }
          [ "$(gh pr list --repo "$GITHUB_REPOSITORY" --head "$BR" --state all --json number --jq length)" != "0" ] && exit 0
          gh pr create --repo "$GITHUB_REPOSITORY" --head "$BR" --base "$BASE" --title "$TITLE" --body "Closes #$N (gooma bulut vazifasi)" \\
            || echo "::warning::PR ochilmadi. Repo > Settings > Actions > General > 'Allow GitHub Actions to create and approve pull requests' ni yoqing."
`;
}

export type GhRunner = (args: string[], opts?: { input?: string; cwd?: string; timeout?: number }) => Promise<{ ok: boolean; stdout: string; stderr: string; missing?: boolean }>;

/** Haqiqiy gh/git chaqiruvi. Token faqat stdin orqali; hech qachon argv/log'ga tushmaydi. */
export const defaultGh: GhRunner = (args, o = {}) => new Promise((resolve) => {
  const cp = execFile('gh', args, { cwd: o.cwd, timeout: o.timeout ?? 30000, maxBuffer: 8 << 20, env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' } },
    (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout), stderr: String(stderr || (err as any)?.message || ''), missing: (err as any)?.code === 'ENOENT' }));
  cp.stdin?.on('error', () => {});
  if (o.input !== undefined) cp.stdin?.end(o.input); else cp.stdin?.end();
});

export type GitRunner = (args: string[], cwd: string, timeout?: number) => Promise<{ ok: boolean; stdout: string; stderr: string }>;
export const defaultGit: GitRunner = (args, cwd, timeout = 60000) => new Promise((resolve) => {
  execFile('git', args, { cwd, timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: 'true', GCM_INTERACTIVE: 'never' } },
    (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout).trim(), stderr: String(stderr || (err as any)?.message || '').trim() }));
});

const clean = (s: string, secret?: string) => { let t = s.replace(/\s+/g, ' ').trim().slice(0, 300); if (secret) t = t.split(secret).join('***'); return t; };

/** Workflow faylini yozadi. O'zgarish bo'lmasa qayta yozmaydi (idempotent). */
export async function writeWorkflow(projectPath: string, opts: WorkflowOpts = {}): Promise<{ changed: boolean; path: string }> {
  const f = workflowPath(projectPath);
  const next = buildWorkflow(opts);
  const prev = existsSync(f) ? await readFile(f, 'utf8') : undefined;
  if (prev === next) return { changed: false, path: f };
  await mkdir(join(projectPath, '.github', 'workflows'), { recursive: true });
  await writeFile(f, next);
  return { changed: true, path: f };
}

/** "git@github.com:a/b.git" / "https://github.com/a/b" -> "a/b" */
export const slugFromRemote = (url?: string): string | undefined => { const r = url ? parseRepo(url) : null; return r ? `${r.owner}/${r.repo}` : undefined; };

export interface EnableStep { id: 'gh' | 'repo' | 'workflow' | 'secret' | 'permissions' | 'label'; label: string; ok: boolean; detail?: string }
export interface EnableResult { ok: boolean; steps: EnableStep[]; repo?: string; url?: string }
export interface CloudDeps { gh?: GhRunner; git?: GitRunner }

export class Cloud {
  private gh: GhRunner; private git: GitRunner;
  constructor(deps: CloudDeps = {}) { this.gh = deps.gh ?? defaultGh; this.git = deps.git ?? defaultGit; }

  async info(projectPath: string, remoteUrl: string | undefined, model = CLOUD_DEFAULT_MODEL): Promise<CloudInfo> {
    const repo = slugFromRemote(remoteUrl);
    const v = await this.gh(['--version'], { timeout: 5000 });
    const out: CloudInfo = { repo, ghInstalled: v.ok, ghLoggedIn: false, workflow: existsSync(workflowPath(projectPath)), secret: null, model };
    if (!v.ok) return out;
    const u = await this.gh(['api', 'user', '--jq', '.login'], { timeout: 8000 });
    out.ghLoggedIn = u.ok; if (u.ok) out.ghUser = u.stdout.trim();
    if (u.ok && repo) {
      const s = await this.gh(['secret', 'list', '--repo', repo, '--json', 'name', '--jq', '.[].name'], { timeout: 10000 });
      out.secret = s.ok ? s.stdout.split('\n').includes(CLOUD_SECRET) : null;
    }
    return out;
  }

  /** `gh repo create --private` — faqat remote yo'q bo'lganda. Push qilmaydi. */
  async createRepo(projectPath: string, name: string): Promise<{ ok: boolean; error?: string; repo?: string; url?: string }> {
    const safe = name.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 90);
    if (!safe) return { ok: false, error: 'Repo nomi noto\'g\'ri' };
    const has = await this.git(['remote', 'get-url', 'origin'], projectPath);
    if (has.ok && has.stdout) return { ok: false, error: 'Bu loyihada allaqachon "origin" bor' };
    const r = await this.gh(['repo', 'create', safe, '--private', '--source', '.', '--remote', 'origin'], { cwd: projectPath, timeout: 60000 });
    if (!r.ok) return { ok: false, error: `Repo yaratilmadi: ${clean(r.stderr)}` };
    const url = (await this.git(['remote', 'get-url', 'origin'], projectPath)).stdout;
    return { ok: true, url, repo: slugFromRemote(url) };
  }

  /** Workflow'ni yozadi, commit qiladi va push qiladi (foydalanuvchi tugmasi bilan). */
  async installWorkflow(projectPath: string, repo: string | undefined, opts: WorkflowOpts & { push?: boolean } = {}): Promise<{ ok: boolean; error?: string; changed?: boolean; pushed?: boolean; note?: string }> {
    const w = await writeWorkflow(projectPath, opts);
    const rel = `.github/workflows/${CLOUD_WORKFLOW_FILE}`;
    const st = await this.git(['status', '--porcelain', '--', rel], projectPath);
    let pushed = false;
    if (st.ok && st.stdout) {
      const add = await this.git(['add', '--', rel], projectPath);
      if (!add.ok) return { ok: false, error: `git add: ${clean(add.stderr)}` };
      const c = await this.git(['commit', '-m', 'gooma: bulut workflow qo\'shildi', '--only', '--', rel], projectPath);
      if (!c.ok) return { ok: false, error: `git commit: ${clean(c.stderr)}` };
    }
    if (opts.push !== false) {
      const ahead = await this.git(['rev-list', '--count', '@{u}..HEAD'], projectPath);
      const needs = !ahead.ok || Number(ahead.stdout) > 0;
      if (needs) {
        const p = await this.git(['push', '-u', 'origin', 'HEAD'], projectPath, 120000);
        if (!p.ok) return { ok: false, changed: w.changed, error: `git push: ${clean(p.stderr)}` };
        pushed = true;
      }
    }
    let note: string | undefined;
    if (repo) { // PR ochish uchun Actions ruxsati (best-effort)
      const r = await this.gh(['api', '-X', 'PUT', `repos/${repo}/actions/permissions/workflow`, '-f', 'default_workflow_permissions=write', '-F', 'can_approve_pull_request_reviews=true'], { timeout: 15000 });
      if (!r.ok) note = 'Actions ruxsatini avtomatik yoqib bo\'lmadi: Settings > Actions > General > "Allow GitHub Actions to create and approve pull requests" ni qo\'lda yoqing.';
    }
    return { ok: true, changed: w.changed, pushed, note };
  }

  /** gh secret set — token stdin orqali; hech qayerda saqlanmaydi va log'ga yozilmaydi. */
  async setSecret(repo: string, token: string): Promise<{ ok: boolean; error?: string }> {
    const t = token.trim();
    if (!/^[\x21-\x7e]{20,}$/.test(t)) return { ok: false, error: 'Token noto\'g\'ri ko\'rinadi (`claude setup-token` natijasini to\'liq qo\'ying)' };
    if (!parseRepo(repo)) return { ok: false, error: 'Repo noto\'g\'ri' };
    const r = await this.gh(['secret', 'set', CLOUD_SECRET, '--repo', repo], { input: t, timeout: 20000 });
    return r.ok ? { ok: true } : { ok: false, error: `Secret yozilmadi: ${clean(r.stderr, t)}` };
  }

  private async api<T>(args: string[], input?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
    const r = await this.gh(['api', ...args, ...(input !== undefined ? ['--input', '-'] : [])], { input: input !== undefined ? JSON.stringify(input) : undefined, timeout: 30000 });
    if (!r.ok) return { ok: false, error: clean(r.stderr) || 'GitHub xatosi' };
    try { return { ok: true, data: (r.stdout.trim() ? JSON.parse(r.stdout) : {}) as T }; } catch { return { ok: false, error: 'GitHub javobi tushunarsiz' }; }
  }

  async tasks(repo: string): Promise<{ ok: boolean; error?: string; tasks: CloudTask[] }> {
    const [i, r, p] = await Promise.all([
      this.api<GhIssue[]>([`repos/${repo}/issues?labels=${CLOUD_LABEL}&state=all&per_page=50&sort=created&direction=desc`]),
      this.api<{ workflow_runs: GhRun[] }>([`repos/${repo}/actions/workflows/${CLOUD_WORKFLOW_FILE}/runs?per_page=60`]),
      this.api<GhPull[]>([`repos/${repo}/pulls?state=all&per_page=60&sort=created&direction=desc`]),
    ]);
    if (!i.ok) return { ok: false, error: i.error, tasks: [] };
    const runs = r.ok ? r.data.workflow_runs ?? [] : []; const pulls = p.ok ? p.data : [];
    const tasks = i.data.filter((x) => !x.pull_request).map((x): CloudTask => {
      const d = deriveStatus(x, runs, pulls, i.data);
      return { number: x.number, title: x.title, url: x.html_url, status: d.status, createdAt: x.created_at,
        pr: d.pull ? { number: d.pull.number, url: d.pull.html_url, merged: !!(d.pull.merged_at || d.pull.merged) } : undefined, runUrl: d.run?.html_url };
    });
    return { ok: true, tasks };
  }

  async createTask(repo: string, title: string, body: string): Promise<{ ok: boolean; error?: string; number?: number }> {
    if (!title.trim()) return { ok: false, error: 'Sarlavha bo\'sh' };
    const r = await this.api<{ number: number }>(['-X', 'POST', `repos/${repo}/issues`], { title: title.trim().slice(0, 200), body, labels: [CLOUD_LABEL] });
    return r.ok ? { ok: true, number: r.data.number } : { ok: false, error: r.error };
  }
  async merge(repo: string, pr: number): Promise<{ ok: boolean; error?: string }> {
    const r = await this.api<unknown>(['-X', 'PUT', `repos/${repo}/pulls/${Math.floor(pr)}/merge`], { merge_method: 'squash' });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  async comment(repo: string, issue: number, text: string): Promise<{ ok: boolean; error?: string }> {
    const body = text.trim(); if (!body) return { ok: false, error: 'Matn bo\'sh' };
    const r = await this.api<unknown>(['-X', 'POST', `repos/${repo}/issues/${Math.floor(issue)}/comments`], { body: /@claude/.test(body) ? body : `@claude ${body}` });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }

  /** `gooma` yorlig'ini yaratadi (bor bo'lsa yangilaydi). */
  async ensureLabel(repo: string): Promise<{ ok: boolean; error?: string }> {
    if (!parseRepo(repo)) return { ok: false, error: 'Repo noto\'g\'ri' };
    const r = await this.gh(['label', 'create', CLOUD_LABEL, '--repo', repo, '--force', '--color', '7c5cff', '--description', 'gooma bulut vazifasi'], { timeout: 20000 });
    return r.ok ? { ok: true } : { ok: false, error: clean(r.stderr) };
  }

  /** Actions PR ocha olishi uchun ruxsat (foydalanuvchi "Bulutni yoqish" tugmasini bosgan). */
  async enablePrPermission(repo: string): Promise<{ ok: boolean; error?: string }> {
    if (!parseRepo(repo)) return { ok: false, error: 'Repo noto\'g\'ri' };
    const r = await this.gh(['api', '-X', 'PUT', `repos/${repo}/actions/permissions/workflow`, '-f', 'default_workflow_permissions=write', '-F', 'can_approve_pull_request_reviews=true'], { timeout: 15000 });
    return r.ok ? { ok: true } : { ok: false, error: clean(r.stderr) };
  }

  /** Bir tugma: repo (kerak bo'lsa) > workflow > secret > Actions ruxsati > yorliq. Kalit faqat shu yerda, stdin orqali. */
  async enableAll(c: { path: string; name: string; url?: string; key: string; model?: string }): Promise<EnableResult> {
    const steps: EnableStep[] = []; let repo = slugFromRemote(c.url); let url = c.url;
    const push = (id: EnableStep['id'], label: string, r: { ok: boolean; error?: string }, okDetail?: string) => steps.push({ id, label, ok: r.ok, detail: r.ok ? okDetail : r.error });
    const fin = (): EnableResult => ({ ok: steps.every((s) => s.ok), steps, repo, url });
    const u = await this.gh(['api', 'user', '--jq', '.login'], { timeout: 8000 });
    if (!u.ok) { push('gh', 'GitHub (gh) ga kirilgan', { ok: false, error: u.missing ? 'gh CLI topilmadi (https://cli.github.com)' : 'gh tizimga kirmagan: terminalda `gh auth login` ni bajaring' }); return fin(); }
    if (!repo) {
      const r = await this.createRepo(c.path, c.name); push('repo', 'Yopiq repo', r, r.repo);
      if (!r.ok) return fin(); repo = r.repo; url = r.url; if (!repo) { steps[steps.length - 1] = { id: 'repo', label: 'Yopiq repo', ok: false, detail: 'Repo nomi aniqlanmadi' }; return fin(); }
    } else push('repo', 'Repo ulangan', { ok: true }, repo);
    const w = await this.installWorkflow(c.path, undefined, { model: c.model }); push('workflow', 'Workflow yozildi va push qilindi', w, w.pushed ? 'push qilindi' : 'o‘zgarishsiz');
    if (!w.ok) return fin();
    push('secret', 'Claude kaliti GitHub secret ga yozildi', await this.setSecret(repo, c.key));
    push('permissions', 'Actions PR ochish ruxsati', await this.enablePrPermission(repo));
    push('label', `“${CLOUD_LABEL}” yorlig‘i`, await this.ensureLabel(repo));
    return fin();
  }

  /** Kalit yaroqliligi: oxirgi gooma run natijasi/logida "Invalid bearer token" bormi. Hech narsa ishga tushirmaydi, log qaytarilmaydi. */
  async keyHealth(repo: string): Promise<{ state: 'invalid' | 'ok' | 'unknown'; detail: string }> {
    if (!parseRepo(repo)) return { state: 'unknown', detail: 'Repo noto‘g‘ri' };
    const l = await this.gh(['run', 'list', '--repo', repo, '--workflow', CLOUD_WORKFLOW_FILE, '--limit', '1', '--json', 'databaseId,conclusion,status'], { timeout: 20000 });
    if (!l.ok) return { state: 'unknown', detail: clean(l.stderr) || 'Run ro‘yxatini olib bo‘lmadi' };
    let run: { databaseId?: number; conclusion?: string; status?: string } | undefined;
    try { run = (JSON.parse(l.stdout || '[]') as typeof run[])[0]; } catch { /* ignore */ }
    if (!run?.databaseId) return { state: 'unknown', detail: 'Hali bulut vazifasi bajarilmagan — kalit sinab ko‘rilmagan' };
    if (run.status !== 'completed') return { state: 'unknown', detail: 'Oxirgi run hali tugamagan' };
    if (run.conclusion === 'success') return { state: 'ok', detail: 'Oxirgi run muvaffaqiyatli tugagan' };
    const log = await this.gh(['run', 'view', String(run.databaseId), '--repo', repo, '--log-failed'], { timeout: 30000 });
    if (log.ok && /invalid bearer token/i.test(log.stdout)) return { state: 'invalid', detail: 'Kalit yaroqsiz — yangilang' };
    return { state: 'unknown', detail: 'Oxirgi run xato bilan tugagan, lekin sababi kalit emas' };
  }
}
