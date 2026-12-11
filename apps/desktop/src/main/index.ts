import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { startRemoteServer, type RemoteServer } from '@gooma/remote';
import type { ApprovalRequest, AuthResult, EngineCommand, ScopedEvent, UserPublic } from '@gooma/shared';
import { createEngine } from '@gooma/engine';
import { createAuth, type Auth, type Cipher } from '@gooma/auth';
import { registerNvim, closeAllNvim } from './nvim';

const dir = path.dirname(fileURLToPath(import.meta.url));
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
const dbUrl = () => process.env.GOOMA_DATABASE_URL ?? process.env.DATABASE_URL ?? 'postgres://localhost:5432/gooma';
const requireUser = () => { if (!user || locked) throw new Error('Avval tizimga kiring'); return user; };
const userDir = (id: string) => path.join(app.getPath('userData'), 'users', id);
const getAuth = async () => (auth ??= await createAuth(dbUrl()));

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
  try { const t = JSON.parse(fs.readFileSync(tokenFile(), 'utf8')).token; if (typeof t === 'string' && t.length >= 16) return t; } catch { /* yo'q */ }
  return saveToken(randomBytes(24).toString('hex'));
}
function saveToken(t: string): string { fs.mkdirSync(path.dirname(tokenFile()), { recursive: true, mode: 0o700 }); fs.writeFileSync(tokenFile(), JSON.stringify({ token: t }), { mode: 0o600 }); return t; }
function mobileDir(): string | undefined {
  const cands = [path.join(app.getAppPath(), 'out/mobile'), path.join(dir, '../mobile'), path.resolve(app.getAppPath(), '../mobile/dist'), path.resolve(app.getAppPath(), '../../apps/mobile/dist')];
  return cands.find((c) => fs.existsSync(path.join(c, 'index.html')));
}
async function remoteStatus() {
  requireUser();
  if (!remote) return { running: false };
  return { running: true, url: remote.url, pairingUrl: remote.pairingUrl, qrDataUrl: remote.qrDataUrl, clients: remote.clients };
}
async function remoteStart() {
  requireUser();
  if (!remote) {
    remote = await startRemoteServer({
      token: loadToken(), staticDir: mobileDir(),
      listProjects: async () => (await getEngine()).listProjects(),
      send: async (cmd) => { await (await getEngine()).send(cmd); },
    });
  }
  return remoteStatus();
}
async function remoteStop() { const r = remote; remote = null; await r?.stop().catch(() => {}); }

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
      onEvent, onApproval, dryRun: process.env.GOOMA_DRY_RUN === '1', databaseUrl: dbUrl(),
      ownerId: u.id, cipher, claudeEnv: { CLAUDE_CONFIG_DIR: claudeDir }, env: { CLAUDE_CONFIG_DIR: claudeDir },
    };
    const e = await createEngine(opts as unknown as Parameters<typeof createEngine>[0]);
    engine = e;
    void startLimits(e, u.id);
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

  // users.* — kirishsiz ishlaydi
  ipcMain.handle('gooma:users.hasUsers', async () => (await getAuth()).hasUsers());
  ipcMain.handle('gooma:users.register', async (_e, u: string, n: string, p: string): Promise<AuthResult> => (await getAuth()).register(String(u), String(n), String(p)));
  ipcMain.handle('gooma:users.login', async (_e, u: string, p: string): Promise<AuthResult> => {
    if (user) await endSession();
    const r = await (await getAuth()).login(String(u), String(p));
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
  h('gooma:remote.rotate', async () => { await remoteStop(); saveToken(randomBytes(24).toString('hex')); return remoteStart(); });
  // ───── GitHub jamoa ishi (git/gh mavjud kirish ma'lumotlari bilan; tokenlar saqlanmaydi) ─────
  h('gooma:github.verify', async (url: string) => (await getEngine()).github.verify(String(url)));
  h('gooma:github.clone', async (url: string, dest: string, name?: string) => (await getEngine()).github.clone(String(url), String(dest), name ? String(name) : undefined));
  h('gooma:github.identity', async () => (await getEngine()).github.identity());
  // ───── /GitHub ─────
  h('gooma:limits.refresh', async () => { await (await getEngine()).refreshLimits(); });
  h('gooma:auth.status', async () => (await getEngine()).authStatus());
  h('gooma:auth.login', async () => (await getEngine()).login());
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
