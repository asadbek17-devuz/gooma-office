import { ipcMain, type WebContents } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

interface Pty { onData(cb: (d: string) => void): void; onExit(cb: (e: { exitCode: number }) => void): void; write(d: string): void; resize(c: number, r: number): void; kill(): void }
type PtyMod = { spawn(file: string, args: string[], opts: Record<string, unknown>): Pty };

let ptyMod: PtyMod | null | undefined;
function loadPty(): PtyMod | null {
  if (ptyMod !== undefined) return ptyMod;
  try { ptyMod = require('@homebridge/node-pty-prebuilt-multiarch') as PtyMod; } catch { ptyMod = null; }
  return ptyMod;
}

export function findBin(name: string): string | null {
  const dirs = [...(process.env.PATH ?? '').split(':'), path.join(os.homedir(), '.local/bin'), '/usr/local/bin', '/usr/bin'];
  for (const d of dirs) {
    if (!d) continue;
    const p = path.join(d, name);
    try { fs.accessSync(p, fs.constants.X_OK); if (fs.statSync(p).isFile()) return p; } catch { /* keyingisi */ }
  }
  return null;
}

const sessions = new Map<string, Pty>();
let seq = 0;

function openExternal(cwd: string, nvim: string): string {
  const cands: [string, string[]][] = [
    ['foot', ['-D', cwd, nvim]],
    ['konsole', ['--workdir', cwd, '-e', nvim]],
    ['kitty', ['-d', cwd, nvim]],
    ['alacritty', ['--working-directory', cwd, '-e', nvim]],
    ['gnome-terminal', [`--working-directory=${cwd}`, '--', nvim]],
    ['xterm', ['-e', nvim]],
  ];
  for (const [bin, args] of cands) {
    const p = findBin(bin);
    if (!p) continue;
    spawn(p, args, { cwd, detached: true, stdio: 'ignore' }).unref();
    return 'external';
  }
  throw new Error('Terminal topilmadi');
}

export function registerNvim(getWeb: () => WebContents | null, guard: () => void = () => {}) {
  const send = (ch: string, v: unknown) => { const w = getWeb(); if (w && !w.isDestroyed()) w.send(ch, v); };
  ipcMain.handle('gooma:nvim.available', () => { guard(); return process.platform === 'linux' && !!findBin('nvim'); });
  ipcMain.handle('gooma:nvim.open', (_e, cwd: string) => {
    guard();
    const nvim = findBin('nvim');
    if (process.platform !== 'linux' || !nvim) throw new Error('nvim topilmadi');
    const dir = fs.existsSync(cwd) ? cwd : os.homedir();
    const pty = loadPty();
    if (!pty) return openExternal(dir, nvim);
    const id = 'nvim' + ++seq;
    const p = pty.spawn(nvim, [], {
      name: 'xterm-256color', cols: 100, rows: 30, cwd: dir,
      env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
    });
    sessions.set(id, p);
    p.onData((d) => send('gooma:nvim.data', { id, data: d }));
    p.onExit((e) => { sessions.delete(id); send('gooma:nvim.exit', { id, code: e.exitCode }); });
    return id;
  });
  ipcMain.on('gooma:nvim.write', (_e, id: string, data: string) => { try { guard(); } catch { return; } sessions.get(id)?.write(data); });
  ipcMain.on('gooma:nvim.resize', (_e, id: string, c: number, r: number) => { try { guard(); sessions.get(id)?.resize(Math.max(2, c), Math.max(2, r)); } catch { /* yopilgan */ } });
  ipcMain.on('gooma:nvim.close', (_e, id: string) => { try { guard(); } catch { return; } closeNvim(id); });
}

export function closeNvim(id: string) {
  const p = sessions.get(id); sessions.delete(id);
  try { p?.kill(); } catch { /* allaqachon yopilgan */ }
}
export function closeAllNvim() { for (const id of [...sessions.keys()]) closeNvim(id); }
