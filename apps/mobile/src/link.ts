import type { EngineCommand, OfficeEvent, Project } from '@gooma/shared';
import { Channel, authProof, b64, deriveKeys, fromHex, randomBytes, unb64, SECRET_BYTES } from '../../../packages/remote/src/crypto';
import type { Computer } from './computers';

export type ConnState = 'connecting' | 'online' | 'offline';
export const KEY_ROTATED = 'Kompyuter kalitni yangiladi — QR ni qayta skanerlang.';
export interface LinkEvents {
  onState(s: ConnState, failed: number, error: string | null): void;
  onReady(projects: Project[], history: OfficeEvent[], name?: string): void;
  onProjects(p: Project[]): void;
  onEvent(e: OfficeEvent): void;
  onRejected(): void; // 4401: kalit noto'g'ri yoki kompyuter kalitni yangilagan
  onClosedOnline(): void;
}

/** Bitta kompyuterga doimiy ulanish: E2E qo'l siqish + avtomatik qayta ulanish (backoff). */
export class Link {
  private ws: WebSocket | null = null; private ch: Channel | null = null;
  private stopped = false; private tries = 0; private failed = 0; private timer: ReturnType<typeof setTimeout> | undefined; private rejected = false;
  constructor(readonly c: Computer, private ev: LinkEvents, private secure = false) {}

  start() {
    const sec = fromHex(this.c.secret);
    if (!sec || sec.length !== SECRET_BYTES) { this.rejected = true; this.ev.onState('offline', 9, KEY_ROTATED); return; }
    this.ev.onState('connecting', 0, null); this.connect(sec);
  }
  stop() { this.stopped = true; clearTimeout(this.timer); this.ch = null; try { this.ws?.close(); } catch { /* */ } }
  /** Tarmoq qaytganda / ilova ochilganda darhol qayta urinish. */
  kick() {
    if (this.stopped || this.rejected) return;
    const rs = this.ws?.readyState;
    if (rs === 0 || rs === 1) return;
    clearTimeout(this.timer); this.tries = 0; this.ev.onState('connecting', this.failed, null); const sec = fromHex(this.c.secret); if (sec) this.connect(sec);
  }
  send(cmd: EngineCommand): boolean { const ws = this.ws, ch = this.ch; if (ws?.readyState === 1 && ch) { ws.send(ch.seal({ t: 'cmd', cmd })); return true; } return false; }

  private connect(secret: Uint8Array) {
    if (this.stopped) return;
    let ws: WebSocket;
    try { ws = new WebSocket(`${this.secure ? 'wss' : 'ws'}://${this.c.host}/ws`); } catch { this.retry(secret); return; }
    this.ws = ws; this.ch = null;
    let ch: Channel | null = null, sn: Uint8Array | null = null, wasOnline = false;
    ws.onmessage = (m) => {
      const data = String(m.data);
      if (!ch) {
        try {
          const d = JSON.parse(data);
          if (d.t !== 'challenge' || sn) throw new Error('bad');
          sn = unb64(d.n); const cn = randomBytes(32); const k = deriveKeys(secret, sn, cn);
          ch = new Channel(k.c2s, k.s2c);
          ws.send(JSON.stringify({ t: 'auth', cn: b64(cn), proof: b64(authProof(secret, sn, cn)) }));
        } catch { ws.close(); }
        return;
      }
      const d = ch.open(data) as { t?: string; [k: string]: any } | null;
      if (!d || typeof d !== 'object') { ws.close(); return; }
      if (d.t === 'ready') { this.ch = ch; this.tries = 0; this.failed = 0; wasOnline = true; this.ev.onState('online', 0, null); this.ev.onReady(d.projects, d.history, typeof d.name === 'string' ? d.name : undefined); }
      else if (d.t === 'projects') this.ev.onProjects(d.projects);
      else if (d.t === 'event') this.ev.onEvent(d.event);
      else if (d.t === 'error') this.ev.onState('online', 0, String(d.message));
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ch = null;
      if (wasOnline) this.ev.onClosedOnline();
      if (this.stopped) return;
      if (e.code === 4401) { this.rejected = true; this.ev.onState('offline', 9, KEY_ROTATED); this.ev.onRejected(); return; }
      this.failed++; this.retry(secret);
    };
  }
  private retry(secret: Uint8Array) {
    if (this.stopped) return;
    // 1-2 urinishda "Ulanmoqda…", keyin "Ulanmadi" (lekin urinish to'xtamaydi)
    this.ev.onState(this.failed >= 2 ? 'offline' : 'connecting', this.failed, this.failed >= 2 ? 'Kompyuterga yetib bo‘lmadi. Ikkalasi bitta Wi‑Fi’da va kompyuterda gooma ochiq ekanini tekshiring.' : null);
    this.timer = setTimeout(() => this.connect(secret), Math.min(15000, 500 * 2 ** this.tries++));
  }
}
