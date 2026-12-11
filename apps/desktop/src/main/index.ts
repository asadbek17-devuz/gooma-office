import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { ApprovalRequest, EngineCommand, OfficeEvent } from '@gooma/shared';
import { createEngine } from '@gooma/engine';

const dir = path.dirname(fileURLToPath(import.meta.url));
let win: BrowserWindow | null = null;
type Engine = Awaited<ReturnType<typeof createEngine>>;
let engine: Engine | null = null;
const pending = new Map<string, (ok: boolean) => void>();

function emit(channel: string, payload: unknown) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}
const onEvent = (e: OfficeEvent) => emit('gooma:event', e);

function onApproval(r: ApprovalRequest): Promise<boolean> {
  return new Promise((resolve) => {
    pending.set(r.requestId, resolve);
    emit('gooma:approval', r);
  });
}

async function getEngine(): Promise<Engine> {
  if (!engine) {
    engine = await createEngine({ onEvent, onApproval, dryRun: process.env.GOOMA_DRY_RUN === '1', databaseUrl: process.env.DATABASE_URL });
  }
  return engine;
}

function registerIpc() {
  ipcMain.handle('gooma:send', async (_e, cmd: EngineCommand) => {
    if (cmd.type === 'approval.answer') {
      pending.get(cmd.requestId)?.(cmd.approved);
      pending.delete(cmd.requestId);
      return;
    }
    await (await getEngine()).send(cmd);
  });
  ipcMain.handle('gooma:listProjects', async () => (await getEngine()).listProjects());
  ipcMain.handle('gooma:auth.status', async () => (await getEngine()).authStatus());
  ipcMain.handle('gooma:auth.login', async () => (await getEngine()).login());
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 680,
    backgroundColor: '#0B0B0C', title: 'gooma', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(dir, '../preload/index.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(path.join(dir, '../renderer/index.html'));
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

let closing = false;
app.on('before-quit', (ev) => {
  if (closing || !engine) return;
  ev.preventDefault();
  closing = true;
  engine.shutdown().catch(() => {}).finally(() => app.quit());
});
