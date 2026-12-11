// Cloudflare quick tunnel (hisobsiz): cloudflared jarayonini boshqaradi. Binar yuklash faqat foydalanuvchi bosganda.
import { execFile, spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export const TUNNEL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;
export const parseTunnelUrl = (text: string): string | null => TUNNEL_RE.exec(text)?.[0] ?? null;

/** PATH va <userData>/bin da cloudflared qidiradi. */
export function findCloudflared(binDir: string, pathEnv = process.env.PATH ?? '', win = process.platform === 'win32', exists = existsSync): string | null {
  const exe = win ? 'cloudflared.exe' : 'cloudflared';
  for (const d of [...pathEnv.split(win ? ';' : ':').filter(Boolean), binDir]) { const p = path.join(d, exe); if (exists(p)) return p; }
  return null;
}
/** Rasmiy release asset nomi (faqat Linux/Windows amd64). */
export function assetName(platform = process.platform, arch = process.arch): string | null {
  if (arch !== 'x64') return null;
  return platform === 'linux' ? 'cloudflared-linux-amd64' : platform === 'win32' ? 'cloudflared-windows-amd64.exe' : null;
}

export type TunnelState = 'off' | 'starting' | 'on' | 'missing' | 'error';
type Spawn = (cmd: string, args: string[]) => Pick<ChildProcess, 'stderr' | 'stdout' | 'kill' | 'on'> & { pid?: number };

/** Jarayon guruhini (POSIX) yoki jarayonni o'ldiradi — yetim cloudflared qolmasin. */
function killTree(cp: { pid?: number; kill: (s?: NodeJS.Signals) => boolean } | null) {
  if (!cp) return;
  try { if (process.platform !== 'win32' && cp.pid && cp.pid > 1) process.kill(-cp.pid, 'SIGTERM'); else cp.kill(); } catch { try { cp.kill(); } catch { /* */ } }
}
/** Yuklangan binar haqiqiy cloudflared ekanini tekshirish: `--version` ishlaydi. */
export function checkBinary(bin: string, timeoutMs = 8000): Promise<boolean> {
  return new Promise((res) => {
    try { execFile(bin, ['--version'], { timeout: timeoutMs, windowsHide: true }, (e, out, err) => res(!e && /cloudflared/i.test(String(out) + String(err)))); } catch { res(false); }
  });
}

export class Tunnel {
  state: TunnelState = 'off'; url: string | null = null;
  private cp: ReturnType<Spawn> | null = null; private want = false; private timer?: ReturnType<typeof setTimeout>; private tries = 0;
  constructor(private o: { port: () => number; bin: () => string | null; onChange: (s: TunnelState, url: string | null) => void; spawn?: Spawn; restartMs?: number }) {}
  private set(s: TunnelState, url: string | null = this.url) { this.state = s; this.url = url; this.o.onChange(s, url); }
  start() {
    this.want = true; if (this.cp) return;
    const bin = this.o.bin(); if (!bin) { this.set('missing', null); return; }
    this.set('starting', null);
    const sp = this.o.spawn ?? ((c, a) => nodeSpawn(c, a, { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true }));
    const cp = sp(bin, ['tunnel', '--url', `http://127.0.0.1:${this.o.port()}`, '--no-autoupdate']); this.cp = cp;
    let buf = '';
    const feed = (d: Buffer | string) => { if (this.url) return; buf = (buf + String(d)).slice(-4000); const u = parseTunnelUrl(buf); if (u) { this.tries = 0; this.set('on', u); } };
    cp.stderr?.on('data', feed); cp.stdout?.on('data', feed);
    const died = () => {
      if (this.cp !== cp) return; this.cp = null; this.url = null;
      if (!this.want) { this.set('off', null); return; }
      this.set('error', null);
      this.timer = setTimeout(() => this.start(), Math.min(60_000, (this.o.restartMs ?? 2000) * 2 ** this.tries++));
    };
    cp.on('exit', died); cp.on('error', died);
  }
  stop() { this.want = false; clearTimeout(this.timer); const cp = this.cp; this.cp = null; killTree(cp); this.set('off', null); }
}
