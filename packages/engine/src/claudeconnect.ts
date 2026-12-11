import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

/** "Claude kalitini bir bosishda ulash": `claude setup-token` ni pseudo-terminal ostida ishga tushiradi.
 *  Xom chiqish (va token) hech qachon log'ga yozilmaydi, saqlanmaydi, hodisaga chiqmaydi — faqat holatlar ketadi. */

export type ConnectPhase = 'start' | 'browser' | 'code' | 'got' | 'writing' | 'done' | 'error' | 'cancelled';
export interface ConnectState { phase: ConnectPhase; text: string }
export interface ConnectResult { ok: boolean; error?: string; unsupported?: boolean; cancelled?: boolean }

const TEXT: Record<ConnectPhase, string> = {
  start: 'Claude ishga tushmoqda…',
  browser: 'Brauzer ochildi — Claude\'da Authorize ni bosing',
  code: 'Brauzerdagi kodni shu yerga qo\'ying',
  got: 'Kalit olindi',
  writing: 'GitHub\'ga yozilmoqda',
  done: 'Tayyor',
  error: 'Xato',
  cancelled: 'Bekor qilindi',
};

const ANSI = /\x1b\[[0-?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]|\x1b[()][A-Za-z0-9]/g;
/** ANSI/boshqaruv belgilarini olib tashlaydi; \r\n -> \n. */
export function stripAnsi(s: string): string {
  return s.replace(ANSI, '').replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
}

/** Kontinuatsiya qatorlarini qo'shib, `start` dan boshlangan "so'zni" (qatorlar bo'ylab o'ralgan) qaytaradi.
 *  Keyingi qator faqat bo'sh joysiz bo'lsa davom deb olinadi. */
function joinWrapped(text: string, startIdx: number, cls: RegExp): { value: string; complete: boolean } {
  const lines = text.slice(startIdx).split('\n');
  let value = lines[0].match(/^\S*/)![0];
  let complete = lines[0].length > value.length; // o'sha qatorda bo'sh joy bilan tugadi
  if (complete) return { value, complete };
  for (let i = 1; i < lines.length; i++) {
    const ln = lines[i];
    const isLast = i === lines.length - 1; // hali tugallanmagan qator bo'lishi mumkin
    if (ln !== '' && cls.test(ln)) { value += ln; if (isLast) return { value, complete: false }; continue; }
    if (isLast && ln === '') return { value, complete: false };
    return { value, complete: true };
  }
  return { value, complete: false };
}

const TOKEN_CHARS = /^[A-Za-z0-9_\-]+$/;
const URL_CHARS = /^\S+$/;

/** Tozalangan matndan token: o'ralgan qatorlarni ehtiyotkorlik bilan birlashtiradi. */
export function parseToken(text: string): { token: string; complete: boolean } | null {
  const m = /sk-ant-oat01-/.exec(text); if (!m) return null;
  const r = joinWrapped(text, m.index, TOKEN_CHARS);
  const t = /^sk-ant-oat01-[A-Za-z0-9_\-]+/.exec(r.value);
  return t ? { token: t[0], complete: r.complete } : null;
}
export function parseUrl(text: string): { url: string; complete: boolean } | null {
  const m = /https:\/\/\S/.exec(text); if (!m) return null;
  const r = joinWrapped(text, m.index, URL_CHARS);
  return { url: r.value.replace(/[)\].,;>]+$/, ''), complete: r.complete };
}
/** Faqat claude.ai, console.anthropic.com va *.anthropic.com (https). */
export function allowedAuthUrl(u: string): boolean {
  try {
    const x = new URL(u); if (x.protocol !== 'https:' || x.username || x.password) return false;
    const h = x.hostname.toLowerCase();
    return h === 'claude.ai' || h.endsWith('.claude.ai') || h === 'anthropic.com' || h.endsWith('.anthropic.com');
  } catch { return false; }
}
const CODE_PROMPT = /(paste|enter)[^\n]{0,40}code|code[^\n]{0,20}here/i;

export function findInPath(bin: string, pathStr = process.env.PATH ?? ''): string | undefined {
  for (const d of pathStr.split(delimiter)) { if (d && existsSync(join(d, bin))) return join(d, bin); }
  return undefined;
}
/** pty orqali ishga tushirish buyrug'i; `script` yo'q (masalan Windows) bo'lsa null. */
export function defaultLauncher(): { cmd: string; args: string[] } | null {
  if (process.platform === 'win32') return null;
  if (!findInPath('script')) {
    // Fedora'da `script` bo'lmasligi mumkin — python3 ning pty moduli bilan bir xil ish
    const py = findInPath('python3') ? 'python3' : findInPath('python') ? 'python' : null;
    return py ? { cmd: py, args: ['-c', 'import pty,sys; sys.exit(pty.spawn(["claude","setup-token"]) >> 8)'] } : null;
  }
  return process.platform === 'darwin'
    ? { cmd: 'script', args: ['-q', '/dev/null', 'claude', 'setup-token'] }
    : { cmd: 'script', args: ['-qfec', 'claude setup-token', '/dev/null'] };
}

export interface ConnectDeps {
  setSecret(token: string): Promise<{ ok: boolean; error?: string }>;
  verify(): Promise<boolean>;
  emit(s: ConnectState): void;
  openUrl(url: string): void | Promise<void>;
  launcher?: () => { cmd: string; args: string[] } | null;
  spawn?: typeof nodeSpawn;
  timeoutMs?: number; idleMs?: number;
}
export interface ConnectHandle { done: Promise<ConnectResult>; cancel(): void; submitCode(code: string): void }

export function connectClaude(d: ConnectDeps): ConnectHandle {
  const launch = (d.launcher ?? defaultLauncher)();
  const say = (phase: ConnectPhase, text?: string) => d.emit({ phase, text: text ?? TEXT[phase] });
  if (!launch) {
    return { done: Promise.resolve({ ok: false, unsupported: true, error: 'Bu tizimda avtomatik ulash yo\'q — qo\'lda qiling' }), cancel() {}, submitCode() {} };
  }
  const idleMs = d.idleMs ?? 1500; const spawnFn = d.spawn ?? nodeSpawn;
  let cp: ChildProcess | undefined; let settled = false; let cancelled = false;
  let buf = ''; let idle: NodeJS.Timeout | undefined; let openedUrl = '';
  let codeAsked = false; let finishing = false;
  let resolveDone!: (r: ConnectResult) => void;
  const done = new Promise<ConnectResult>((r) => { resolveDone = r; });

  const killGroup = () => {
    const p = cp?.pid; if (!p) return;
    try { process.kill(-p, 'SIGTERM'); } catch { try { cp?.kill('SIGTERM'); } catch { /* ignore */ } }
    const t = setTimeout(() => { try { process.kill(-p, 'SIGKILL'); } catch { try { cp?.kill('SIGKILL'); } catch { /* ignore */ } } }, 2000); t.unref?.();
  };
  const cleanup = () => { clearTimeout(timer); if (idle) clearTimeout(idle); buf = ''; };
  const finish = (r: ConnectResult) => {
    if (settled) return; settled = true; cleanup(); killGroup();
    say(r.ok ? 'done' : r.cancelled ? 'cancelled' : 'error', r.ok ? undefined : r.error);
    resolveDone(r);
  };
  const timer = setTimeout(() => finish({ ok: false, error: 'Vaqt tugadi (10 daqiqa). Qayta urinib ko\'ring.' }), d.timeoutMs ?? 600_000);

  const complete = async (token: string) => {
    if (finishing || settled) return; finishing = true;
    say('got'); say('writing');
    let r: { ok: boolean; error?: string };
    try { r = await d.setSecret(token); } catch { r = { ok: false, error: 'Secret yozilmadi' }; }
    token = ''; buf = '';
    if (!r.ok) return finish({ ok: false, error: (r.error ?? 'Secret yozilmadi').replace(/sk-ant-[A-Za-z0-9_\-]+/g, '***') });
    let ok = false; try { ok = await d.verify(); } catch { /* ignore */ }
    if (!ok) return finish({ ok: false, error: 'Yozildi, lekin GitHub\'da CLAUDE_CODE_OAUTH_TOKEN topilmadi' });
    finish({ ok: true });
  };

  const scan = (final: boolean) => {
    if (settled || finishing) return;
    const u = parseUrl(buf);
    if (u && (u.complete || final) && u.url !== openedUrl && allowedAuthUrl(u.url)) { openedUrl = u.url; try { void d.openUrl(u.url); } catch { /* ignore */ } say('browser'); }
    const tk = parseToken(buf);
    if (tk && (tk.complete || final)) { void complete(tk.token); return; }
    if (tk || (u && !u.complete)) { if (idle) clearTimeout(idle); idle = setTimeout(() => scan(true), idleMs); if (tk) return; }
    const tail = buf.slice(-300);
    if (!codeAsked && CODE_PROMPT.test(tail)) { codeAsked = true; say('code'); }
  };

  try {
    say('start');
    cp = spawnFn(launch.cmd, launch.args, { detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, TERM: 'xterm-256color', NO_COLOR: '1' } });
  } catch { finish({ ok: false, error: 'Claude ishga tushmadi' }); return { done, cancel() {}, submitCode() {} }; }
  cp.stdin?.on('error', () => {});
  const onData = (b: Buffer) => { if (settled) return; buf += stripAnsi(b.toString('utf8')); if (buf.length > 20000) buf = buf.slice(-10000); scan(false); };
  cp.stdout?.on('data', onData); cp.stderr?.on('data', onData);
  cp.on('error', () => finish({ ok: false, error: 'Claude topilmadi yoki ishga tushmadi' }));
  cp.on('close', (code) => {
    if (settled || finishing) return;
    scan(true);
    if (!finishing) finish({ ok: false, error: `Kalit olinmadi${code ? ` (kod ${code})` : ''}. Claude tizimga kirganini tekshiring.` });
  });

  return {
    done,
    cancel() { if (settled) return; cancelled = true; finish({ ok: false, cancelled: true, error: TEXT.cancelled }); },
    submitCode(code: string) {
      const c = String(code).trim(); if (!c || c.length > 500 || settled || /[\x00-\x1f]/.test(c)) return;
      try { cp?.stdin?.write(c + '\r'); } catch { /* ignore */ }
      codeAsked = false;
    },
  };
}
