import type { EngineCommand, OfficeEvent, Project } from '@gooma/shared';
import { Channel, authProof, b64, deriveKeys, fromHex, randomBytes, unb64, SECRET_BYTES } from '../../../packages/remote/src/crypto';
import type { Computer } from './computers';
import { candidateOrder, fetchLatestUrl } from '../../../packages/remote/src/discovery';

export type ConnState = 'connecting' | 'online' | 'offline';
export type Route = 'lan' | 'tunnel';
export const KEY_ROTATED = 'Kompyuter kalitni yangiladi — QR ni qayta skanerlang.';
export interface LinkEvents {
  onState(s: ConnState, failed: number, error: string | null): void;
  onReady(projects: Project[], history: OfficeEvent[], name?: string): void;
  onProjects(p: Project[]): void;
  onEvent(e: OfficeEvent): void;
  onRejected(): void; // 4401: kalit noto'g'ri yoki kompyuter kalitni yangilagan
  onClosedOnline(): void;
  onRoute?(r: Route, url: string): void;
  onCreated?(p: Project): void;
}

/** Bitta kompyuterga doimiy ulanish: E2E qo'l siqish + avtomatik qayta ulanish (backoff). */
export class Link {
  private ws: WebSocket | null = null; private ch: Channel | null = null;
  private cands: { kind: Route; url: string }[]; private idx = 0; private discovered: string | undefined; private looked = false; route: Route = 'lan';
  private stopped = false; private tries = 0; private failed = 0; private timer: ReturnType<typeof setTimeout> | undefined; private rejected = false;
  constructor(readonly c: Computer, private ev: LinkEvents, private secure = false) { this.cands = this.build(); }
  private build() {
    // https sahifadan ws:// (LAN) ga ulanib bo'lmaydi (mixed content) — faqat o'sha host https bo'lsa
    const httpsPage = typeof location !== 'undefined' && location.protocol === 'https:';
    return candidateOrder(this.c, this.discovered).filter((x) => x.kind === 'tunnel' || !httpsPage || this.secure);
  }
  private wsUrl(x: { kind: Route; url: string }) { return x.kind === 'tunnel' ? `${x.url.replace(/^https/, 'wss')}/ws` : `${this.secure ? 'wss' : 'ws'}://${x.url}/ws`; }
  /** Kompyuter tunnel manzilini ntfy orqali topish (LAN 2 marta muvaffaqiyatsiz bo'lgandan keyin, bir marta). */
  private async discover() {
    if (this.looked) return; this.looked = true;
    const n = await fetchLatestUrl(this.c.secret);
    if (n && !this.stopped) { this.discovered = n.url; this.cands = this.build(); }
  }
  /** Qo'lda tunnel manzili kiritilganda. */
  setManual(url: string | undefined) { this.c.manualUrl = url; this.cands = this.build(); }

  start() {
    const sec = fromHex(this.c.secret);
    if (!sec || sec.length !== SECRET_BYTES) { this.rejected = true; this.ev.onState('offline', 9, KEY_ROTATED); return; }
    this.ev.onState('connecting', 0, null);
    this.connect(sec);
  }
  stop() { this.stopped = true; clearTimeout(this.timer); this.ch = null; try { this.ws?.close(); } catch { /* */ } }
  /** Tarmoq qaytganda / ilova ochilganda darhol qayta urinish. */
  kick() {
    if (this.stopped || this.rejected) return;
    const rs = this.ws?.readyState;
    if (rs === 0 || rs === 1) return;
    clearTimeout(this.timer); this.tries = 0; this.idx = 0; this.ev.onState('connecting', this.failed, null); const sec = fromHex(this.c.secret); if (sec) this.connect(sec);
  }
  create(req: { name: string; goal: string; preset: 'small' | 'mid' | 'full'; cloneUrl?: string }): boolean {
    const ws = this.ws, ch = this.ch; if (ws?.readyState === 1 && ch) { ws.send(ch.seal({ t: 'cmd', cmd: { type: 'project.create', ...req } })); return true; } return false;
  }
  send(cmd: EngineCommand): boolean { const ws = this.ws, ch = this.ch; if (ws?.readyState === 1 && ch) { ws.send(ch.seal({ t: 'cmd', cmd })); return true; } return false; }

  private connect(secret: Uint8Array) {
    if (this.stopped) return;
    if (!this.cands.length) { // https sahifa: LAN yo'q — avval ntfy orqali tunnel manzilini topamiz
      this.looked = false;
      void this.discover().then(() => { if (this.stopped) return; if (this.cands.length) this.connect(secret); else { this.failed++; this.retry(secret); } });
      return;
    }
    let ws: WebSocket;
    const cand = this.cands[this.idx % this.cands.length];
    try { ws = new WebSocket(this.wsUrl(cand)); } catch { this.next(secret); return; }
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
      if (d.t === 'ready') { this.ch = ch; this.tries = 0; this.failed = 0; wasOnline = true; this.route = cand.kind; this.ev.onRoute?.(cand.kind, cand.url); this.ev.onState('online', 0, null); this.ev.onReady(d.projects, d.history, typeof d.name === 'string' ? d.name : undefined); }
      else if (d.t === 'created') this.ev.onCreated?.(d.project);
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
      this.failed++; this.next(secret);
    };
  }
  /** Keyingi nomzodga o'tadi (LAN -> tunnel -> ...). */
  private next(secret: Uint8Array) {
    this.idx++;
    if (this.failed >= 2) void this.discover();
    this.retry(secret);
  }
  private retry(secret: Uint8Array) {
    if (this.stopped) return;
    // 1-2 urinishda "Ulanmoqda…", keyin "Ulanmadi" (lekin urinish to'xtamaydi)
    this.ev.onState(this.failed >= 2 ? 'offline' : 'connecting', this.failed, this.failed >= 2 ? 'Kompyuterga yetib bo‘lmadi. Ikkalasi bitta Wi‑Fi’da va kompyuterda gooma ochiq ekanini tekshiring.' : null);
    this.timer = setTimeout(() => this.connect(secret), this.cands.length > 1 && this.idx % this.cands.length !== 0 ? 300 : Math.min(15000, 500 * 2 ** this.tries++));
  }
}
