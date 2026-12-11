import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { MODEL_IDS, type ClaudeLimits, type ModelTier, type PermissionMode, type RoleId, type TeamConfig } from '@gooma/shared';

export interface RunSpec {
  prompt: string;
  cwd: string;
  model: ModelTier;
  systemPrompt: string;
  permission: PermissionMode;
  sessionId?: string;
  role: RoleId;
  purpose: 'plan' | 'task' | 'memory' | 'report' | 'architecture' | 'chat' | 'limits';
  meta?: { team?: TeamConfig; title?: string; request?: string };
}
export interface Usage { input: number; output: number; cacheRead: number }
export type RunEvent =
  | { kind: 'session'; sessionId: string }
  | { kind: 'text'; text: string }
  | { kind: 'limits'; limits: ClaudeLimits }
  | { kind: 'tool'; name: string; input: Record<string, unknown> }
  | { kind: 'result'; text: string; isError: boolean; usage: Usage; turns: number; denials: { tool: string; input: Record<string, unknown> }[] };
export interface Runner { run(spec: RunSpec, signal?: AbortSignal): AsyncGenerator<RunEvent> }

// Xavfli Bash andozalari — doim taqiqlanadi (hech qachon --dangerously-skip-permissions ishlatilmaydi).
export const DANGEROUS_BASH = [
  'rm -rf', 'rm -fr', 'git push', 'git reset --hard', 'git clean -fd', 'sudo', 'su', 'chmod -R 777', 'mkfs', 'dd',
  'npm publish', 'npm run deploy', 'pnpm deploy', 'pnpm publish', 'yarn deploy', 'docker push', 'kubectl', 'terraform apply',
  'ssh', 'scp', 'rsync', 'vercel', 'fly deploy', 'netlify deploy', 'gh release', 'curl | sh', 'wget | sh',
  'netlify', 'firebase', 'flyctl', 'gh-pages', 'npx gh-pages', 'npx vercel', 'wrangler', 'docker compose', 'pnpm run deploy', 'yarn run deploy', 'npm run-script deploy',
];

// Xavfsiz, faqat loyiha ichida ishlaydigan buyruqlar — tasdiqsiz ruxsat (test, build, lint, git o'qish).
export const SAFE_BASH = [
  'node --test', 'node --check', 'npm test', 'npm run test', 'npm run build', 'npm run lint', 'npm install', 'npm ci',
  'pnpm test', 'pnpm run', 'pnpm install', 'yarn test', 'npx vitest', 'npx jest', 'npx tsc', 'npx eslint', 'npx prettier',
  'python3 -m pytest', 'pytest', 'python3 -m unittest', 'go test', 'go build', 'cargo test', 'cargo build',
  'ls', 'cat', 'head', 'tail', 'wc', 'grep', 'mkdir', 'git status', 'git diff', 'git log', 'git add', 'git commit',
];

export function buildArgs(spec: RunSpec): string[] {
  const args = ['-p', spec.prompt, '--output-format', 'stream-json', '--verbose', '--model', MODEL_IDS[spec.model]];
  if (spec.sessionId) args.push('--resume', spec.sessionId);
  args.push('--append-system-prompt', spec.systemPrompt);
  // observe → faqat reja rejimi; worker/full → fayl tahrirlash ruxsat, xavfli buyruqlar taqiqlangan.
  // MVP: 'full' ham xavfli amallarni bloklaydi; engine rad etilgan amallar uchun ApprovalRequest yuboradi (qayta ishga tushirmaydi).
  args.push('--permission-mode', spec.permission === 'observe' ? 'plan' : 'acceptEdits');
  if (spec.permission !== 'observe') args.push('--allowedTools', SAFE_BASH.map((p) => `Bash(${p}:*)`).join(','));
  if (spec.permission !== 'observe' && spec.purpose !== 'limits') args.push('--disallowedTools', DANGEROUS_BASH.map((p) => `Bash(${p}:*)`).join(','));
  if (spec.purpose === 'limits') args.push('--disallowedTools', LIMIT_PROBE_DENY.join(','), '--max-turns', '1');
  return args;
}
/** Limit tekshiruvi uchun barcha asboblar taqiqlanadi (eng arzon so'rov). */
const LIMIT_PROBE_DENY = ['Bash', 'Read', 'Write', 'Edit', 'MultiEdit', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Task', 'NotebookEdit', 'TodoWrite'];

export function parseLine(line: string): RunEvent[] {
  let j: any;
  try { j = JSON.parse(line); } catch { return []; }
  const out: RunEvent[] = [];
  if (j.type === 'system' && j.subtype === 'init' && j.session_id) out.push({ kind: 'session', sessionId: j.session_id });
  else if (j.type === 'assistant' && Array.isArray(j.message?.content)) {
    for (const b of j.message.content) {
      if (b.type === 'text' && b.text) out.push({ kind: 'text', text: b.text });
      else if (b.type === 'tool_use') out.push({ kind: 'tool', name: b.name, input: b.input ?? {} });
    }
  } else if (j.type === 'rate_limit_event' && j.rate_limit_info) {
    const info = j.rate_limit_info; const uw = info.unifiedWindows ?? {};
    const win = (w: any, fallbackType: string) => {
      const src = w ?? (info.rateLimitType === fallbackType ? info : undefined);
      if (!src || typeof (src.resetsAt) !== 'number') return undefined;
      return { utilization: Number(src.utilization ?? info.utilization ?? 0), resetsAt: src.resetsAt, status: String(src.status ?? info.status ?? 'allowed') };
    };
    const fiveHour = win(uw.five_hour, 'five_hour'); const sevenDay = win(uw.seven_day, 'seven_day');
    if (fiveHour || sevenDay) out.push({ kind: 'limits', limits: { fiveHour, sevenDay, status: String(info.status ?? 'allowed'), updatedAt: Date.now() } });
  } else if (j.type === 'result') {
    const u = j.usage ?? {};
    out.push({
      kind: 'result', text: String(j.result ?? ''), isError: !!j.is_error || (j.subtype && j.subtype !== 'success'),
      usage: { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0 },
      turns: j.num_turns ?? 0,
      denials: (j.permission_denials ?? []).map((d: any) => ({ tool: d.tool_name, input: d.tool_input ?? {} })),
    });
  }
  return out;
}

const liveChildren = new Set<import('node:child_process').ChildProcess>();
function killTree(child: import('node:child_process').ChildProcess, sig: NodeJS.Signals): void {
  try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, sig); else child.kill(sig); } catch { try { child.kill(sig); } catch { /* allaqachon tugagan */ } }
}
/** SIGTERM, 3 soniyadan keyin ham tirik bo'lsa SIGKILL. */
function terminate(child: import('node:child_process').ChildProcess): void {
  killTree(child, 'SIGTERM');
  const t = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) killTree(child, 'SIGKILL'); }, 3000); t.unref?.();
}
process.once('exit', () => { for (const c of liveChildren) killTree(c, 'SIGKILL'); });

export function createClaudeRunner(bin = 'claude', extraEnv?: Record<string, string>): Runner {
  return {
    async *run(spec, signal) {
      const child = spawn(bin, buildArgs(spec), { cwd: spec.cwd, env: { ...process.env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' }); // alohida guruh: butun daraxtni o'ldirish uchun
      liveChildren.add(child); child.once('close', () => liveChildren.delete(child));
      let stderr = ''; let spawnErr: Error | undefined; let gotResult = false;
      child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
      child.on('error', (e) => { spawnErr = e; });
      const closed = new Promise<number | null>((res) => child.on('close', res));
      const onAbort = () => terminate(child);
      if (signal?.aborted) onAbort();
      signal?.addEventListener('abort', onAbort);
      try {
        for await (const line of createInterface({ input: child.stdout })) {
          for (const ev of parseLine(line)) { if (ev.kind === 'result') gotResult = true; yield ev; }
        }
        const code = await closed;
        if (!gotResult) {
          const msg = spawnErr?.message ?? (signal?.aborted ? 'to\'xtatildi' : `claude kod ${code}: ${stderr.trim()}`);
          yield { kind: 'result', text: msg, isError: true, usage: { input: 0, output: 0, cacheRead: 0 }, turns: 0, denials: [] };
        }
      } finally {
        signal?.removeEventListener('abort', onAbort);
        if (child.exitCode === null) terminate(child);
      }
    },
  };
}
