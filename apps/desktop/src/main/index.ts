import { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, safeStorage, session, shell } from 'electron';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { qrDataUrl, startRemoteServer, pickProjectDir, publishUrl, Tunnel, findCloudflared, assetName, checkBinary, type RemoteServer, type CreateRequest, type TeamPreset } from '@gooma/remote';
import { ROLES, type TeamConfig, type RoleId } from '@gooma/shared';
import type { ArchSaveRequest, ApprovalRequest, AuthResult, EngineCommand, ScopedEvent, UserPublic } from '@gooma/shared';
import { createEngine, createKeyStore, saveAttachment, connectClaude, type ConnectHandle } from '@gooma/engine';
import { createAuth, type Auth, type Cipher } from '@gooma/auth';
import { probePostgres, errMessage, isPgliteUrl, createPool, migrate } from '@gooma/db';
import { registerNvim, closeAllNvim } from './nvim';

const dir = path.dirname(fileURLToPath(import.meta.url));

// Menyu/ikonka orqali ochilganda PATH qisqa bo'ladi (~/.local/bin yo'q) — `claude` topilmay "spawn claude ENOENT" chiqadi.
// Odatiy o'rnatish joylarini va login-shell PATH ini qo'shamiz.
(function fixPath() {
  const home = os.homedir();
  const win = process.platform === 'win32';
  const sep = win ? ';' : ':';
  const extra = win
    ? [path.join(process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'npm'), path.join(home, '.local', 'bin'), path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'claude')]
    : [path.join(home, '.local', 'bin'), path.join(home, '.npm-global', 'bin'), path.join(home, '.bun', 'bin'), path.join(home, '.volta', 'bin'), path.join(home, '.claude', 'local'), '/usr/local/bin', '/opt/homebrew/bin', '/usr/bin'];
  if (!win) {
    try {
      const sh = process.env.SHELL || '/bin/bash';
      const out = execFileSync(sh, ['-ilc', 'printf "__P__%s__P__" "$PATH"'], { timeout: 4000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      const m = out.match(/__P__(.*)__P__/s); if (m) extra.push(...m[1].split(':'));
    } catch { /* shell yo'q yoki sekin — odatiy joylar yetadi */ }
  }
  const cur = (process.env.PATH ?? '').split(sep).filter(Boolean);
  process.env.PATH = [...new Set([...cur, ...extra.filter((d) => d && fs.existsSync(d))])].join(sep);
})();
let win: BrowserWindow | null = null;
type Engine = Awaited<ReturnType<typeof createEngine>>;
let engine: Engine | null = null;
let engineStarting: Promise<Engine> | null = null;
const pending = new Map<string, (ok: boolean) => void>();

// ───── Foydalanuvchi sessiyasi (faqat xotirada) ─────
let auth: Auth | null = null;
let user: UserPublic | null = null;
let cipher: Cipher | null = null;
let locked = false;
const pgLabel = (u: string) => { try { const x = new URL(u); return `${x.hostname}${x.port ? ':' + x.port : ''}${x.pathname}`; } catch { return 'noma’lum'; } };
const DEFAULT_PG = 'postgres://localhost:5432/gooma';
const logFile = () => path.join(app.getPath('userData'), 'main.log');
function log(...a: unknown[]) {
  const line = `${new Date().toISOString()} ${a.map((x) => (typeof x === 'string' ? x : x instanceof Error ? (x.stack ?? x.message) : JSON.stringify(x))).join(' ')}`;
  console.log(line);
  try { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.appendFileSync(logFile(), line + '\n'); } catch { /* ignore */ }
}
/** Baza manzili: aniq GOOMA_DATABASE_URL -> shu; aks holda mahalliy PostgreSQL tez tekshiriladi, bo'lmasa ichki baza (PGlite). */
let dbTarget: Promise<{ url: string; embedded: boolean; label: string }> | null = null;
const resolveDb = () => (dbTarget ??= (async () => {
  const explicit = process.env.GOOMA_DATABASE_URL ?? process.env.DATABASE_URL;
  let r: { url: string; embedded: boolean };
  if (explicit) r = { url: explicit, embedded: isPgliteUrl(explicit) };
  else {
    const pr = process.env.GOOMA_FORCE_EMBEDDED_DB === '1' ? { ok: false, error: 'GOOMA_FORCE_EMBEDDED_DB=1' } : await probePostgres(DEFAULT_PG, 1500);
    if (pr.ok) r = { url: DEFAULT_PG, embedded: false };
    else { log('PostgreSQL topilmadi, ichki baza (PGlite) ishlatiladi:', pr.error ?? ''); r = { url: 'pglite:' + path.join(app.getPath('userData'), 'db'), embedded: true }; }
  }
  const label = r.embedded ? 'Ichki baza (o‘rnatish shart emas)' : `PostgreSQL: ${pgLabel(r.url)}`;
  log('baza:', label);
  return { ...r, label };
})());
const dbUrl = async () => (await resolveDb()).url;
/** DB xatolarini tushunarli o'zbekcha xabarga aylantiradi (tafsilot logga yoziladi). */
async function dbGuard<T extends { ok: boolean; error?: string }>(what: string, fn: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  try { return await fn(); } catch (e) {
    log(`${what}: baza xatosi`, e instanceof Error ? e : errMessage(e));
    return { ok: false, error: `Ma'lumotlar bazasiga ulanib bo‘lmadi: ${errMessage(e)}` };
  }
}
const requireUser = () => { if (!user || locked) throw new Error('Avval tizimga kiring'); return user; };
const userDir = (id: string) => path.join(app.getPath('userData'), 'users', id);
const getAuth = async () => (auth ??= await createAuth(await dbUrl()));

function emit(channel: string, payload: unknown) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}
const limitsFile = (id: string) => path.join(userDir(id), 'limits.json');
const onEvent = (e: ScopedEvent) => {
  if (e.type === 'limits' && user) { try { fs.mkdirSync(userDir(user.id), { recursive: true, mode: 0o700 }); fs.writeFileSync(limitsFile(user.id), JSON.stringify(e.limits), { mode: 0o600 }); } catch { /* ignore */ } }
  emit('gooma:event', e); remote?.broadcast(e);
};
/** Saqlangan limitlarni darhol ko'rsatadi; eskirgan bo'lsa (30 daq) va Claude ulangan bo'lsa bir marta yangilaydi. */
async function startLimits(e: Engine, id: string) {
  let stored: { updatedAt?: number } | undefined;
  try { stored = JSON.parse(fs.readFileSync(limitsFile(id), 'utf8')); } catch { /* yo'q */ }
  if (stored && typeof stored.updatedAt === 'number') e.restoreLimits(stored as Parameters<Engine['restoreLimits']>[0]);
  if (stored?.updatedAt && Date.now() - stored.updatedAt < 30 * 60_000) return;
  try { if (!(await e.authStatus()).loggedIn) return; } catch { return; }
  if (engine === e) void e.refreshLimits().catch(() => {});
}

// ───── Telefondan boshqarish ─────
let remote: RemoteServer | null = null;
const tokenFile = () => path.join(userDir(requireUser().id), 'remote.json');
function loadToken(): string {
  // Telefon 32 baytli (64 hex) sir kutadi — eski 48 belgili kalitlar yangilanadi
  try { const t = JSON.parse(fs.readFileSync(tokenFile(), 'utf8')).token; if (typeof t === 'string' && /^[0-9a-f]{64}$/i.test(t)) return t; } catch { /* yo'q */ }
  return saveToken(randomBytes(32).toString('hex'));
}
type RemoteCfg = { token?: string; port?: number; enabled?: boolean; tunnel?: boolean; keepAwake?: boolean };
function readRemoteCfg(): RemoteCfg {
  try { return JSON.parse(fs.readFileSync(tokenFile(), 'utf8')) ?? {}; } catch { return {}; }
}
function writeRemoteCfg(patch: RemoteCfg) {
  fs.mkdirSync(path.dirname(tokenFile()), { recursive: true, mode: 0o700 });
  fs.writeFileSync(tokenFile(), JSON.stringify({ ...readRemoteCfg(), ...patch }), { mode: 0o600 });
}
function saveToken(t: string): string { writeRemoteCfg({ token: t }); return t; }
/** Telefon har safar QR skanerlamasligi uchun port doimiy: avval saqlangani, bo'lmasa 47321; band bo'lsa — bo'sh port va u saqlanadi. */
const DEFAULT_REMOTE_PORT = 47321;
function mobileDir(): string | undefined {
  const cands = [path.join(app.getAppPath(), 'out/mobile'), path.join(dir, '../mobile'), path.resolve(app.getAppPath(), '../mobile/dist'), path.resolve(app.getAppPath(), '../../apps/mobile/dist')];
  return cands.find((c) => fs.existsSync(path.join(c, 'index.html')));
}
const APP_URL = 'https://asadbek17-devuz.github.io/gooma-release/app/';
let appQrCache: [string, string] | null = null;
async function appQr(t: string) { if (appQrCache?.[0] !== t) appQrCache = [t, await qrDataUrl(`${APP_URL}#t=${t}`)]; return appQrCache[1]; }
async function remoteStatus() {
  requireUser();
  if (!remote) return { running: false };
  const c = readRemoteCfg();
  return { running: true, url: remote.url, pairingUrl: remote.pairingUrl, qrDataUrl: remote.qrDataUrl, clients: remote.clients,
    tunnel: tunnel?.state ?? 'off', tunnelUrl: tunnel?.url ?? undefined, tunnelWanted: !!c.tunnel, tunnelBinary: !!cfBin(), tunnelAsset: assetName(), keepAwake: keepAwakeWanted(c), tunnelProgress: dlProgress ?? undefined, appUrl: APP_URL, appPairingUrl: `${APP_URL}#t=${remote.token}`, appQrDataUrl: await appQr(remote.token) };
}

// ───── Internet orqali ulanish (Cloudflare quick tunnel) va "uxlab qolmasin" ─────
let tunnel: Tunnel | null = null; let republish: ReturnType<typeof setInterval> | undefined; let blockerId: number | null = null;
const binDir = () => path.join(app.getPath('userData'), 'bin');
const cfBin = () => findCloudflared(binDir());
const keepAwakeWanted = (c: RemoteCfg = readRemoteCfg()) => c.keepAwake ?? !!c.tunnel;
function applyKeepAwake() {
  const want = !!remote && keepAwakeWanted();
  if (want && blockerId === null) blockerId = powerSaveBlocker.start('prevent-app-suspension');
  else if (!want && blockerId !== null) { powerSaveBlocker.stop(blockerId); blockerId = null; }
}
function publishTunnel(u: string | null) { if (u && remote) void publishUrl(remote.token, u); }
function applyTunnel() {
  const want = !!remote && !!readRemoteCfg().tunnel;
  if (!want) { tunnel?.stop(); tunnel = null; clearInterval(republish); return; }
  if (tunnel) { if (tunnel.state === 'missing') tunnel.start(); return; }
  tunnel = new Tunnel({ port: () => remote!.port, bin: cfBin, onChange: (s, u) => { if (s === 'on') publishTunnel(u); } });
  tunnel.start();
  republish = setInterval(() => publishTunnel(tunnel?.url ?? null), 30 * 60_000);
}
let dlProgress: number | null = null; // 0..1 yuklanayotganda
async function downloadTunnelBinary(): Promise<{ ok: boolean; error?: string }> {
  // Faqat foydalanuvchi tugmani bosganda. Rasmiy release; hajm > 0, `--version` ishlashi va (mavjud bo'lsa) SHA256 tekshiriladi.
  const asset = assetName(); if (!asset) return { ok: false, error: 'Bu tizim uchun avtomatik yuklash yo\'q — cloudflared ni qo\'lda o\'rnating.' };
  if (dlProgress !== null) return { ok: false, error: 'Yuklash davom etmoqda' };
  const base = 'https://github.com/cloudflare/cloudflared/releases/latest/download';
  const dest = path.join(binDir(), process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared'); const tmp = dest + '.part';
  dlProgress = 0;
  try {
    const sums = await fetch(`${base}/${asset}.sha256`).then((r) => (r.ok ? r.text() : '')).catch(() => '');
    const want = /\b[0-9a-f]{64}\b/i.exec(sums)?.[0]?.toLowerCase();
    const res = await fetch(`${base}/${asset}`); if (!res.ok || !res.body) throw new Error('Yuklab bo\'lmadi');
    const total = Number(res.headers.get('content-length')) || 0; const chunks: Buffer[] = []; let got = 0;
    const reader = res.body.getReader();
    for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(Buffer.from(value)); got += value.length; if (total) dlProgress = Math.min(0.99, got / total); }
    if (got <= 0) throw new Error('Bo\'sh fayl yuklandi');
    const buf = Buffer.concat(chunks);
    if (want && (await import('node:crypto')).createHash('sha256').update(buf).digest('hex') !== want) return { ok: false, error: 'Checksum mos kelmadi — fayl o\'chirildi.' };
    fs.mkdirSync(binDir(), { recursive: true });
    fs.writeFileSync(tmp, buf, { mode: 0o755 });
    if (!(await checkBinary(tmp))) { fs.rmSync(tmp, { force: true }); return { ok: false, error: 'Yuklangan fayl ishlamadi (--version) — o\'chirildi.' }; }
    fs.renameSync(tmp, dest);
    return { ok: true };
  } catch (e) { fs.rmSync(tmp, { force: true }); return { ok: false, error: String((e as Error).message ?? e) }; }
  finally { dlProgress = null; }
}

const PRESET_TEAMS: Record<TeamPreset, Partial<Record<RoleId, number>> | null> = {
  small: { pm: 1, architect: 1, frontend: 1, tester: 1, secretary: 1, saver: 1 },
  mid: { pm: 1, architect: 1, frontend: 2, backend: 1, tester: 1, security: 1, secretary: 1, saver: 1, integration: 1, deploy: 1 },
  full: null,
};
function presetTeam(p: TeamPreset): TeamConfig {
  const pt = PRESET_TEAMS[p]; const t: TeamConfig = {};
  for (const r of Object.values(ROLES)) t[r.id] = pt ? pt[r.id] ?? 0 : r.defaultCount;
  if (!pt) t.deploy = 1;
  return t;
}
/** Telefondan yangi loyiha: yo'l faqat shu yerda tanlanadi (<home>/gooma-loyihalar/<slug>). */
async function createFromPhone(req: CreateRequest) {
  const eng = await getEngine();
  const parent = path.join(app.getPath('home'), 'gooma-loyihalar');
  fs.mkdirSync(parent, { recursive: true });
  const dir = pickProjectDir(app.getPath('home'), req.name, (p) => fs.existsSync(p));
  let id: string | undefined;
  if (req.cloneUrl) {
    const r = await eng.github.clone(req.cloneUrl, dir, req.name);
    if (!r.ok || !r.projectId) throw new Error(r.error ?? 'Klonlab bo\'lmadi');
    id = r.projectId;
  } else {
    await eng.send({ type: 'project.create', name: req.name, path: dir, team: presetTeam(req.preset) });
  }
  const list = await eng.listProjects();
  const project = list.find((p) => (id ? p.id === id : p.path === dir));
  if (!project) throw new Error('Loyiha yaratilmadi');
  if (req.goal) await eng.send({ type: 'user.prompt', projectId: project.id, text: req.goal });
  emit('gooma:remote.created', req.name);
  return { project };
}
async function remoteStart() {
  requireUser();
  if (!remote) {
    const base = {
      token: loadToken(), staticDir: mobileDir(), createProject: createFromPhone,
      listProjects: async () => (await getEngine()).listProjects(),
      send: async (cmd: Parameters<Engine['send']>[0]) => { await (await getEngine()).send(cmd); },
    };
    const want = readRemoteCfg().port ?? DEFAULT_REMOTE_PORT;
    try { remote = await startRemoteServer({ ...base, port: want }); }
    catch { remote = await startRemoteServer({ ...base, port: 0 }); }
    const port = Number(new URL(remote.url).port);
    writeRemoteCfg({ enabled: true, ...(port ? { port } : {}) });
  }
  applyTunnel(); applyKeepAwake();
  return remoteStatus();
}
async function remoteStop() { const r = remote; remote = null; applyTunnel(); applyKeepAwake(); await r?.stop().catch(() => {}); }

function onApproval(r: ApprovalRequest): Promise<boolean> {
  return new Promise((resolve) => {
    pending.set(r.requestId, resolve);
    emit('gooma:approval', r);
  });
}

/** Engine faqat kirgandan keyin yaratiladi; har foydalanuvchining o'z Claude akkaunti va shifr kaliti bor. */
async function getEngine(): Promise<Engine> {
  const u = requireUser();
  if (engine) return engine;
  engineStarting ??= (async () => {
    const claudeDir = path.join(userDir(u.id), 'claude');
    fs.mkdirSync(claudeDir, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(claudeDir, 0o700); } catch { /* ignore */ }
    process.env.CLAUDE_CONFIG_DIR = claudeDir; // spawn qilingan claude jarayonlari meros oladi
    const opts = {
      onEvent, onApproval, dryRun: process.env.GOOMA_DRY_RUN === '1', databaseUrl: await dbUrl(),
      ownerId: u.id, cipher, claudeEnv: { CLAUDE_CONFIG_DIR: claudeDir }, env: { CLAUDE_CONFIG_DIR: claudeDir },
    };
    const e = await createEngine(opts as unknown as Parameters<typeof createEngine>[0]);
    engine = e;
    void startLimits(e, u.id);
    // Telefon oldin ulangan bo'lsa — server o'zi yonadi (QR qayta kerak emas)
    if (readRemoteCfg().enabled) void remoteStart().catch(() => {});
    return e;
  })().finally(() => { engineStarting = null; });
  return engineStarting;
}

async function endSession() {
  const e = engine ?? (await engineStarting?.catch(() => null)) ?? null;
  engine = null;
  await remoteStop();
  closeAllNvim();
  for (const r of pending.values()) r(false);
  pending.clear();
  await e?.shutdown().catch(() => {});
  cipher?.wipe(); cipher = null;
  user = null; locked = false;
  delete process.env.CLAUDE_CONFIG_DIR;
}

function registerIpc() {
  const h = <A extends unknown[], R>(ch: string, fn: (...a: A) => R | Promise<R>) =>
    ipcMain.handle(ch, async (_e, ...a) => { requireUser(); return fn(...(a as A)); });

  h('gooma:os.homeDir', () => app.getPath('home'));
  h('gooma:dialog.pickFolder', async () => {
    const o = { properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
    const r = win ? await dialog.showOpenDialog(win, o) : await dialog.showOpenDialog(o);
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });

  // Arxitektura eksporti: yo'l faqat saqlash dialogidan olinadi; kengaytma va hajm tekshiriladi.
  h('gooma:arch.read', async (pid: string) => {
    const p = (await (await getEngine()).listProjects()).find((x) => x.id === String(pid));
    if (!p) return '';
    try { return fs.readFileSync(path.join(p.path, 'docs', 'ARXITEKTURA.md'), 'utf8').slice(0, 2_000_000); } catch { return ''; }
  });
  h('gooma:arch.save', async (req: ArchSaveRequest) => {
    const FILTER: Record<string, { name: string; ext: string }> = { pdf: { name: 'PDF', ext: 'pdf' }, png: { name: 'PNG', ext: 'png' }, svg: { name: 'SVG', ext: 'svg' }, md: { name: 'Markdown', ext: 'md' }, json: { name: 'JSON', ext: 'json' } };
    const f = FILTER[String(req?.kind)];
    if (!f) return { ok: false, error: 'Noto‘g‘ri tur' };
    const MAX = 40 * 1024 * 1024;
    const text = typeof req.text === 'string' ? req.text : undefined, html = typeof req.html === 'string' ? req.html : undefined, b64 = typeof req.base64 === 'string' ? req.base64 : undefined;
    if ((text?.length ?? 0) > MAX || (html?.length ?? 0) > MAX || (b64?.length ?? 0) > MAX * 1.4) return { ok: false, error: 'Fayl juda katta' };
    if (req.kind === 'pdf' ? html === undefined : req.kind === 'png' ? b64 === undefined : text === undefined) return { ok: false, error: 'Ma’lumot yo‘q' };
    const base = String(req.defaultName ?? 'arxitektura').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[^\p{L}\p{N}._ -]+/gu, '_').slice(0, 80) || 'arxitektura';
    const o = { defaultPath: path.join(app.getPath('documents'), `${base}.${f.ext}`), filters: [{ name: f.name, extensions: [f.ext] }] };
    const r = win ? await dialog.showSaveDialog(win, o) : await dialog.showSaveDialog(o);
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    const out = r.filePath.toLowerCase().endsWith('.' + f.ext) ? r.filePath : `${r.filePath}.${f.ext}`;
    try {
      if (req.kind === 'pdf') {
        const w = new BrowserWindow({ show: false, webPreferences: { partition: 'arch-pdf', sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
        try {
          w.webContents.on('will-navigate', (ev) => ev.preventDefault());
          w.webContents.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !d.url.startsWith('data:') }));
          await w.loadURL('data:text/html;charset=utf-8;base64,' + Buffer.from(html!, 'utf8').toString('base64'));
          fs.writeFileSync(out, await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } }));
        } finally { w.destroy(); }
      } else if (req.kind === 'png') fs.writeFileSync(out, Buffer.from(b64!, 'base64'));
      else fs.writeFileSync(out, text!, 'utf8');
      return { ok: true, path: out };
    } catch (e) { return { ok: false, error: errMessage(e) }; }
  });

  // users.* — kirishsiz ishlaydi
  ipcMain.handle('gooma:users.hasUsers', async () => (await getAuth()).hasUsers());
  ipcMain.handle('gooma:users.register', async (_e, u: string, n: string, p: string): Promise<AuthResult> => dbGuard('register', async () => (await getAuth()).register(String(u), String(n), String(p))));
  ipcMain.handle('gooma:app.dbInfo', async () => { const d = await resolveDb(); return { embedded: d.embedded, label: d.label }; });
  ipcMain.handle('gooma:users.login', async (_e, u: string, p: string): Promise<AuthResult> => {
    if (user) await endSession();
    const r = await dbGuard('login', async () => (await getAuth()).login(String(u), String(p))) as Awaited<ReturnType<Auth['login']>>;
    if (!r.ok || !r.user || !r.cipher) return { ok: false, error: r.error };
    user = r.user; cipher = r.cipher; locked = false;
    return { ok: true, user: r.user };
  });
  ipcMain.handle('gooma:users.logout', () => endSession());
  ipcMain.handle('gooma:users.current', () => (user && !locked ? user : null));
  ipcMain.handle('gooma:users.lockState', () => ({ user, locked }));
  ipcMain.handle('gooma:users.changePassword', async (_e, o: string, n: string): Promise<AuthResult> => {
    const u = requireUser();
    return (await getAuth()).changePassword(u.id, String(o), String(n));
  });
  ipcMain.handle('gooma:users.lock', () => { if (user) locked = true; });
  ipcMain.handle('gooma:users.unlock', async (_e, p: string): Promise<AuthResult> => {
    if (!user) return { ok: false, error: 'Avval tizimga kiring' };
    const r = await (await getAuth()).login(user.username, String(p), 'unlock');
    if (!r.ok) return { ok: false, error: r.error };
    r.cipher?.wipe(); // joriy sessiya kaliti o'zgarmaydi
    locked = false;
    return { ok: true, user };
  });

  // admin.* — kirgan, qulflanmagan VA admin bo'lgan foydalanuvchi (bazadan tekshiriladi)
  const adm = <A extends unknown[], R>(ch: string, fn: (actorId: string, a: Auth, ...x: A) => R | Promise<R>) =>
    ipcMain.handle(`gooma:admin.${ch}`, async (_e, ...x) => {
      const u = requireUser();
      const a = await getAuth();
      if (!(await a.isAdmin(u.id))) throw new Error('Bu amal faqat administratorga ruxsat etilgan');
      return fn(u.id, a, ...(x as A));
    });
  adm('listUsers', (id, a) => a.listUsers(id));
  adm('loginHistory', (id, a, limit?: number) => a.loginHistory(id, typeof limit === 'number' ? limit : 100));
  adm('setDisabled', (id, a, uid: string, d: boolean) => a.setDisabled(id, String(uid), !!d));
  adm('setAdmin', (id, a, uid: string, v: boolean) => a.setAdmin(id, String(uid), !!v));
  adm('unlock', (id, a, uid: string) => a.unlock(id, String(uid)));
  adm('resetPassword', (id, a, uid: string, pw: string) => a.resetPassword(id, String(uid), String(pw)));
  adm('deleteUser', async (id, a, uid: string) => {
    const r = await a.deleteUser(id, String(uid));
    if (r.ok) try { fs.rmSync(userDir(String(uid)), { recursive: true, force: true }); } catch { /* ignore */ }
    return r;
  });
  adm('overview', (id, a) => a.overview(id));
  adm('userDetail', (id, a, uid: string) => a.userDetail(id, String(uid)));
  adm('projects', (id, a) => a.adminProjects(id));
  adm('audit', (id, a, limit?: number) => a.audit(id, typeof limit === 'number' ? limit : 100));
  adm('devices', () => remote?.devices() ?? []);
  adm('kickDevice', (_id, _a, did: string) => { remote?.kick(String(did)); });

  h('gooma:send', async (cmd: EngineCommand) => {
    if (cmd.type === 'approval.answer') {
      pending.get(cmd.requestId)?.(cmd.approved);
      pending.delete(cmd.requestId);
      return;
    }
    await (await getEngine()).send(cmd);
  });
  h('gooma:listProjects', async () => (await getEngine()).listProjects());
  h('gooma:liveStatus', async () => {
    const eng = (await getEngine()) as { liveStatus?: () => Promise<unknown> };
    return eng.liveStatus ? eng.liveStatus() : [];
  });
  h('gooma:remote.status', remoteStatus);
  h('gooma:remote.start', remoteStart);
  h('gooma:remote.stop', remoteStop);
  h('gooma:remote.setTunnel', async (on: boolean) => { writeRemoteCfg({ tunnel: !!on, ...(on && readRemoteCfg().keepAwake === undefined ? { keepAwake: true } : {}) }); applyTunnel(); applyKeepAwake(); return remoteStatus(); });
  h('gooma:remote.installTunnel', async () => { const r = await downloadTunnelBinary(); if (r.ok) applyTunnel(); return r; });
  h('gooma:remote.setKeepAwake', async (on: boolean) => { writeRemoteCfg({ keepAwake: !!on }); applyKeepAwake(); return remoteStatus(); });
  h('gooma:remote.rotate', async () => { await remoteStop(); saveToken(randomBytes(32).toString('hex')); return remoteStart(); });
  // ───── GitHub jamoa ishi (git/gh mavjud kirish ma'lumotlari bilan; tokenlar saqlanmaydi) ─────
  h('gooma:github.verify', async (url: string) => (await getEngine()).github.verify(String(url)));
  h('gooma:github.clone', async (url: string, dest: string, name?: string) => (await getEngine()).github.clone(String(url), String(dest), name ? String(name) : undefined));
  h('gooma:github.identity', async () => (await getEngine()).github.identity());
  h('gooma:github.searchUsers', async (q: string) => (await getEngine()).github.searchUsers(String(q).slice(0, 60)));
  h('gooma:github.invite', async (pid: string, login: string, roles: string[]) => (await getEngine()).github.invite(String(pid), String(login), (Array.isArray(roles) ? roles : []).map(String) as never));
  h('gooma:github.inviteStatus', async (pid: string) => (await getEngine()).github.inviteStatus(String(pid)));
  h('gooma:github.invitations', async () => (await getEngine()).github.invitations());
  h('gooma:github.acceptInvitation', async (id: number, dest?: string) => (await getEngine()).github.acceptInvitation(Number(id), dest ? String(dest) : undefined));
  h('gooma:github.declineInvitation', async (id: number) => (await getEngine()).github.declineInvitation(Number(id)));
  // ───── Bulut vazifalari (GitHub Actions). Tokenlar saqlanmaydi/log'ga yozilmaydi ─────
  h('gooma:cloud.info', async (pid: string) => (await getEngine()).cloud.info(String(pid)));
  h('gooma:cloud.createRepo', async (pid: string) => (await getEngine()).cloud.createRepo(String(pid)));
  h('gooma:cloud.installWorkflow', async (pid: string, model?: string) => (await getEngine()).cloud.installWorkflow(String(pid), model ? String(model) : undefined));
  h('gooma:cloud.setSecret', async (pid: string, token: string) => (await getEngine()).cloud.setSecret(String(pid), String(token)));
  // Claude kalitini bir bosishda ulash. Token faqat shu jarayonda: log'ga, hodisaga, renderer'ga chiqmaydi.
  let connecting: ConnectHandle | null = null;
  h('gooma:cloud.connectClaude', async (pid: string) => {
    if (connecting) return { ok: false, error: 'Ulanish allaqachon davom etmoqda' };
    const eng = await getEngine(); const id = String(pid);
    const hd = connectClaude({
      setSecret: (t) => eng.cloud.setSecret(id, t),
      verify: async () => (await eng.cloud.info(id)).secret === true,
      emit: (s) => emit('gooma:cloud.connectState', s),
      openUrl: (u) => { void shell.openExternal(u); },
    });
    connecting = hd;
    try { return await hd.done; } finally { connecting = null; }
  });
  h('gooma:cloud.connectCancel', () => { connecting?.cancel(); });
  h('gooma:cloud.connectCode', (c: string) => { connecting?.submitCode(String(c)); });
  // Claude kaliti bir marta: safeStorage bilan shifrlanadi; renderer'ga faqat {saved, savedAt} qaytadi.
  const keys = () => createKeyStore(safeStorage, userDir(requireUser().id));
  h('gooma:cloud.keyStatus', () => keys().status());
  h('gooma:cloud.keySave', async (t: string) => { const r = await keys().save(String(t)); return r.ok ? { ok: true, saved: true, savedAt: r.savedAt } : { ok: false, error: r.error, saved: false }; });
  h('gooma:cloud.keyRemove', () => keys().remove());
  h('gooma:cloud.enableAll', async (pid: string) => {
    const key = keys().read(); if (!key) return { ok: false, steps: [], error: 'Avval Claude kalitini saqlang' };
    const r = await (await getEngine()).cloudPlus.enableAll(String(pid), key);
    return { ok: r.ok, steps: r.steps, repo: r.repo };
  });
  h('gooma:cloud.keyHealth', async (pid: string) => (await getEngine()).cloudPlus.keyHealth(String(pid)));
  h('gooma:cloud.tasks', async (pid: string) => (await getEngine()).cloud.tasks(String(pid)));
  h('gooma:cloud.merge', async (pid: string, pr: number) => (await getEngine()).cloud.merge(String(pid), Number(pr)));
  h('gooma:cloud.comment', async (pid: string, n: number, text: string) => (await getEngine()).cloud.comment(String(pid), Number(n), String(text)));
  h('gooma:attach.save', async (pid: string, name: string, mime: string, data: string) => {
    const p = (await (await getEngine()).listProjects()).find((x) => x.id === String(pid));
    if (!p) return { ok: false, error: 'Loyiha topilmadi.' };
    try { return await saveAttachment(p.path, { name, mime, dataBase64: data }); } catch { return { ok: false, error: 'Rasmni saqlab bo‘lmadi.' }; }
  });
  h('gooma:cloud.createTask', async (pid: string, t: string, b: string) => (await getEngine()).cloud.createTask(String(pid), String(t), String(b)));
  h('gooma:cloud.qr', async (t: string) => qrDataUrl(String(t).slice(0, 200)));
  // ───── /GitHub ─────
  h('gooma:limits.refresh', async () => { await (await getEngine()).refreshLimits(); });
  h('gooma:auth.status', async () => (await getEngine()).authStatus());
  h('gooma:auth.login', async () => (await getEngine()).login());
  h('gooma:auth.switch', async () => {
    if (user) { try { fs.rmSync(limitsFile(user.id), { force: true }); } catch { /* yo'q */ } }
    return (await getEngine()).switchAccount();
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 680,
    backgroundColor: '#0B0B0C', title: 'gooma', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(dir, '../preload/index.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false, experimentalFeatures: false,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  win.webContents.on('will-navigate', (ev, url) => {
    if (devUrl && url.startsWith(devUrl)) return;
    ev.preventDefault();
  });
  win.webContents.on('will-attach-webview', (ev) => ev.preventDefault());
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(path.join(dir, '../renderer/index.html'));
  win.on('closed', () => { closeAllNvim(); win = null; });
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  registerIpc();
  registerNvim(() => win?.webContents ?? null, () => { requireUser(); });
  createWindow();
  // Bazani oldindan ishga tushirish: sxema (migratsiya) va auth jadvallari; xato bo'lsa logga yoziladi.
  void (async () => {
    try {
      const p = createPool(await dbUrl()); await migrate(p); await p.end();
      await getAuth();
      log('baza tayyor: migratsiyalar bajarildi');
    } catch (e) { log('baza ishga tushmadi', e instanceof Error ? e : errMessage(e)); }
  })();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

app.on('will-quit', () => { closeAllNvim(); void remoteStop(); });
let closing = false;
app.on('before-quit', (ev) => {
  if (closing || (!engine && !user)) return;
  ev.preventDefault();
  closing = true;
  endSession().catch(() => {}).finally(() => { void auth?.close().catch(() => {}); app.quit(); });
});
