// @gooma/remote — telefon (PWA) uchun ulanish serveri.
// XAVFSIZLIK: server 0.0.0.0 da tinglaydi. Uyingizdan tashqarida ishlatish uchun Tailscale yoki
// Cloudflare Tunnel ishlating; token'siz hech qachon internetga ochmang.
import http from 'node:http';
import https from 'node:https';
import { readFile, stat } from 'node:fs/promises';
import { hostname, networkInterfaces } from 'node:os';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import QRCode from 'qrcode';
import { Channel, authProof, b64, deriveKeys, newSecret, proofEq, secretFrom, toHex, unb64, randomBytes } from './crypto';
import { validateCreate, type CreateRequest } from './create';
export * from './create';
export * from './discovery';
export * from './tunnel';
import type { DeviceInfo, EngineCommand, PlanStack, OfficeEvent, Project } from '@gooma/shared';

export interface RemoteOptions {
  port?: number;
  host?: string;
  listProjects(): Promise<Project[]>;
  send(cmd: EngineCommand): Promise<void>;
  /** Telefondan yangi loyiha: yo'l faqat kompyuter tomonida tanlanadi. */
  createProject?(req: CreateRequest): Promise<{ project: Project }>;
  staticDir?: string;
  /** Berilsa shu sir (64 hex belgi) ishlatiladi (persist uchun) */
  token?: string;
  /** Berilsa https/wss */
  tls?: { key: string | Buffer; cert: string | Buffer };
}
export interface RemoteServer {
  devices(): DeviceInfo[];
  kick(id: string): boolean;
  url: string;
  pairingUrl: string;
  qrDataUrl: string;
  token: string;
  port: number;
  readonly clients: number; // ulangan telefonlar soni
  broadcast(e: OfficeEvent): void;
  stop(): Promise<void>;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
const MAX_EVENTS = 200;
const MAX_MSG = 64 * 1024;

const str = (v: unknown, max = 8000): v is string => typeof v === 'string' && v.length <= max;
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Faqat ma'lum buyruqlar va to'g'ri shakl qabul qilinadi. */
export function validateCommand(c: unknown): EngineCommand | null {
  if (!obj(c) || typeof c.type !== 'string') return null;
  switch (c.type) {
    case 'user.prompt': return str(c.projectId, 200) && str(c.text) && c.text.trim() ? { type: c.type, projectId: c.projectId, text: c.text } : null;
    case 'agent.message': return str(c.projectId, 200) && str(c.agentId, 64) && c.agentId && str(c.text, 4000) && c.text.trim() ? { type: c.type, projectId: c.projectId, agentId: c.agentId, text: c.text } : null;
    case 'project.open':
    case 'project.pause':
    case 'project.resume': return str(c.projectId, 200) ? { type: c.type, projectId: c.projectId } : null;
    case 'project.delete': return str(c.projectId, 200) ? { type: c.type, projectId: c.projectId, deleteFiles: false } : null;
    case 'approval.answer': return str(c.requestId, 200) && typeof c.approved === 'boolean' ? { type: c.type, requestId: c.requestId, approved: c.approved } : null;
    case 'pm.choose': {
      if (!str(c.projectId, 200) || !str(c.choiceId, 200)) return null;
      if (c.optionId !== undefined && !str(c.optionId, 200)) return null;
      if (c.custom !== undefined && !str(c.custom)) return null;
      if (c.optionId === undefined && c.custom === undefined) return null;
      return { type: c.type, projectId: c.projectId, choiceId: c.choiceId, optionId: c.optionId as string | undefined, custom: c.custom as string | undefined };
    }
    case 'plan.cancel': return str(c.projectId, 200) ? { type: c.type, projectId: c.projectId } : null;
    case 'plan.revise': return str(c.projectId, 200) && str(c.text, 4000) && c.text.trim() ? { type: c.type, projectId: c.projectId, text: c.text } : null;
    case 'plan.approve': {
      if (!str(c.projectId, 200)) return null;
      if (c.stack === undefined) return { type: c.type, projectId: c.projectId };
      if (!obj(c.stack)) return null;
      const pick = (v: unknown) => (obj(v) && str(v.choice, 80) && v.choice.trim() ? { choice: v.choice, alternatives: [] as string[] } : undefined);
      const stack: PlanStack = {};
      for (const k of ['frontend', 'backend', 'database'] as const) { const x = pick(c.stack[k]); if (x) stack[k] = x; }
      if (Array.isArray(c.stack.other)) stack.other = c.stack.other.slice(0, 4).flatMap((o) => { const x = pick(o); return x ? [{ ...x, label: obj(o) && str(o.label, 40) ? o.label : undefined }] : []; });
      return { type: c.type, projectId: c.projectId, stack };
    }
    default: return null; // project.create (alohida, xavfsiz yo'l bilan), team.update, settings.update — masofadan ruxsat yo'q
  }
}

function projectIdOf(e: OfficeEvent): string | null {
  switch (e.type) {
    case 'task.created': case 'task.updated': return e.task.projectId;
    case 'report': return e.report.projectId;
    case 'progress': return e.progress.projectId;
    case 'pm.options': case 'plan.proposal': case 'plan.resolved': case 'project.missing': case 'project.removed': return e.projectId;
    default: return null;
  }
}

/** Brauzer WS Origin tekshiruvi (autentifikatsiya baribir E2E): o'zi, LAN/localhost, trycloudflare va GitHub Pages ilovasi. Origin yo'q (native) — ruxsat. */
export const PAGES_ORIGIN = 'https://asadbek17-devuz.github.io';
export function originAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true;
  let u: URL; try { u = new URL(origin); } catch { return false; }
  if (origin === PAGES_ORIGIN) return true;
  if (u.protocol === 'https:' && /^[a-z0-9-]+\.trycloudflare\.com$/.test(u.hostname)) return true;
  if (u.protocol === 'capacitor:' || u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
  if (host && u.host === host) return true; // o'z sahifasi (LAN IP yoki tunnel)
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname); // LAN
}

function lanIp(): string {
  for (const list of Object.values(networkInterfaces()))
    for (const n of list ?? []) if (n.family === 'IPv4' && !n.internal) return n.address;
  return '127.0.0.1';
}

export async function startRemoteServer(opts: RemoteOptions): Promise<RemoteServer> {
  const token = opts.token ?? toHex(newSecret());
  const secret = secretFrom(token);
  const host = opts.host ?? '0.0.0.0';
  const root = opts.staticDir ? path.resolve(opts.staticDir) : null;
  const history: OfficeEvent[] = []; // so'nggi hodisalar (ring)
  const authed = new Map<WebSocket, Channel>();
  const meta = new Map<WebSocket, DeviceInfo>();
  const fails = new Map<string, { n: number; until: number }>();

  const blocked = (ip: string) => (fails.get(ip)?.until ?? 0) > Date.now();
  const fail = (ip: string) => {
    const f = fails.get(ip) ?? { n: 0, until: 0 };
    f.n++;
    if (f.n >= 5) { f.until = Date.now() + 60_000; f.n = 0; }
    fails.set(ip, f);
  };

  const handler: http.RequestListener = async (req, res) => {
    try {
      if (!root) { res.writeHead(404).end('gooma remote'); return; }
      let p = decodeURIComponent((req.url ?? '/').split('?')[0]);
      if (p.endsWith('/')) p += 'index.html';
      let file = path.join(root, p);
      if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403).end(); return; }
      const st = await stat(file).catch(() => null);
      if (!st?.isFile()) file = path.join(root, 'index.html'); // SPA
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(data);
    } catch { res.writeHead(500).end(); }
  };
  const server: http.Server | https.Server = opts.tls ? https.createServer(opts.tls, handler) : http.createServer(handler);

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MSG });
  server.on('upgrade', (req, socket, head) => {
    const u = new URL(req.url ?? '/', 'http://x');
    if (u.pathname !== '/ws') { socket.destroy(); return; }
    if (!originAllowed(req.headers.origin, req.headers.host)) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    const ip = req.socket.remoteAddress ?? '?';
    if (blocked(ip)) { socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const sn = randomBytes(32);
      let ch: Channel | null = null;
      const deny = () => { fail(ip); ws.close(4401, 'unauthorized'); };
      const timer = setTimeout(() => { if (!ch) ws.close(4401, 'unauthorized'); }, 5000);
      ws.on('close', () => { clearTimeout(timer); authed.delete(ws); meta.delete(ws); });
      ws.send(JSON.stringify({ t: 'challenge', n: b64(sn) }));
      ws.on('message', async (raw) => {
        const text = raw.toString();
        if (!ch) {
          let m: unknown;
          try { m = JSON.parse(text); } catch { deny(); return; }
          if (!obj(m) || m.t !== 'auth' || typeof m.cn !== 'string' || typeof m.proof !== 'string') { deny(); return; }
          let cn: Uint8Array, proof: Uint8Array;
          try { cn = unb64(m.cn); proof = unb64(m.proof); } catch { deny(); return; }
          if (cn.length !== 32 || !proofEq(proof, authProof(secret, sn, cn))) { deny(); return; }
          const k = deriveKeys(secret, sn, cn);
          const c = new Channel(k.s2c, k.c2s);
          ch = c;
          const projects = await opts.listProjects().catch(() => []);
          if (ws.readyState !== 1) return;
          ws.send(c.seal({ t: 'ready', projects, history, name: hostname() }));
          const now = new Date().toISOString();
          meta.set(ws, { id: b64(randomBytes(9)).replace(/[^a-zA-Z0-9]/g, 'x'), ip, userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300), connectedAt: now, lastSeenAt: now });
          authed.set(ws, c); // tayyor xabaridan keyingina jonli hodisalar
          return;
        }
        const dv = meta.get(ws); if (dv) dv.lastSeenAt = new Date().toISOString();
        const m = ch.open(text);
        if (!obj(m)) { ws.close(4400, 'bad frame'); return; } // buzilgan / takror / eski kadr
        const reply = (x: unknown) => { if (ws.readyState === 1) ws.send(ch!.seal(x)); };
        if (m.t === 'projects') { reply({ t: 'projects', projects: await opts.listProjects().catch(() => []) }); return; }
        if (m.t === 'cmd' && obj(m.cmd) && m.cmd.type === 'project.create') {
          const req = validateCreate(m.cmd);
          if ('error' in req) { reply({ t: 'error', message: req.error }); return; }
          if (!opts.createProject) { reply({ t: 'error', message: 'Noto‘g‘ri buyruq' }); return; }
          try { const r = await opts.createProject(req); reply({ t: 'created', project: r.project }); reply({ t: 'projects', projects: await opts.listProjects().catch(() => []) }); }
          catch (err) { reply({ t: 'error', message: String((err as Error).message ?? err) }); }
          return;
        }
        if (m.t === 'cmd') {
          const cmd = validateCommand(m.cmd);
          if (!cmd) { reply({ t: 'error', message: 'Noto‘g‘ri buyruq' }); return; }
          try { await opts.send(cmd); } catch (err) { reply({ t: 'error', message: String((err as Error).message ?? err) }); }
        }
      });
    });
  });

  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(opts.port ?? 0, host, resolve); });
  const port = (server.address() as { port: number }).port;
  const url = `${opts.tls ? 'https' : 'http'}://${host === '0.0.0.0' || host === '::' ? lanIp() : host}:${port}`;
  const pairingUrl = `${url}/#t=${token}`;
  const qrDataUrl = await QRCode.toDataURL(pairingUrl, { margin: 1, width: 320 });

  return {
    url, pairingUrl, qrDataUrl, token, port,
    get clients() { return authed.size; },
    devices() { return [...meta.values()].map((d) => ({ ...d })); },
    kick(id) {
      for (const [ws, d] of meta) if (d.id === id) { ws.close(4403, 'kicked'); setTimeout(() => ws.terminate(), 500).unref(); authed.delete(ws); meta.delete(ws); return true; }
      return false;
    },
    broadcast(e) {
      history.push(e);
      // Har loyiha uchun ~200 ta; loyihasiz hodisalar umumiy ro'yxatda
      if (history.length > MAX_EVENTS * 4) history.splice(0, history.length - MAX_EVENTS * 4);
      const pid = projectIdOf(e);
      if (pid) {
        let n = 0;
        for (let i = history.length - 1; i >= 0; i--) if (projectIdOf(history[i]) === pid && ++n > MAX_EVENTS) { history.splice(i, 1); break; }
      }
      for (const [ws, c] of authed) if (ws.readyState === 1) ws.send(c.seal({ t: 'event', event: e }));
    },
    async stop() {
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}

/** Ixtiyoriy matnni QR (data URL) ga aylantiradi. */
export const qrDataUrl = (text: string): Promise<string> => QRCode.toDataURL(text, { margin: 1, width: 240 });
