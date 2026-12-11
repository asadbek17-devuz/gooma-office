// Internet orqali topish: tunnel manzili (har ishga tushganda o'zgaradi) ntfy.sh ga SHIFRLANGAN holda e'lon qilinadi.
// ntfy faqat shifrmatn ko'radi; kalit juftlash siridan olinadi.
import nacl from 'tweetnacl';
import { decodeUTF8, encodeUTF8 } from 'tweetnacl-util';
import { b64, unb64, toHex } from './crypto';

export const NTFY = 'https://ntfy.sh';

// Sinxron SHA-256 (iOS http'da crypto.subtle yo'q).
const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
export function sha256(data: Uint8Array): Uint8Array {
  const h = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const len = data.length, padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(data); padded[len] = 0x80;
  const dv = new DataView(padded.buffer); dv.setUint32(padded.length - 8, Math.floor((len * 8) / 4294967296)); dv.setUint32(padded.length - 4, (len * 8) >>> 0);
  const w = new Uint32Array(64), r = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < padded.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) { const a = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3), b = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + a + w[i - 7] + b) | 0; }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  const out = new Uint8Array(32), ov = new DataView(out.buffer); h.forEach((x, i) => ov.setUint32(i * 4, x)); return out;
}

/** topic = hex(sha256("gooma-topic:" + secret)).slice(0, 32) */
export const topicFor = (secretHex: string): string => toHex(sha256(decodeUTF8('gooma-topic:' + secretHex))).slice(0, 32);
const keyFor = (secretHex: string) => sha256(decodeUTF8('gooma-relay:' + secretHex)).slice(0, 32);

export interface TunnelNote { url: string; at: number }
export function sealUrl(secretHex: string, note: TunnelNote): string {
  const nonce = nacl.randomBytes(24);
  const box = nacl.secretbox(decodeUTF8(JSON.stringify(note)), nonce, keyFor(secretHex));
  const o = new Uint8Array(24 + box.length); o.set(nonce); o.set(box, 24); return b64(o);
}
const TUNNEL_HOST = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/?$/;
export function openUrl(secretHex: string, msg: string): TunnelNote | null {
  try {
    const raw = unb64(msg.trim());
    const pt = nacl.secretbox.open(raw.slice(24), raw.slice(0, 24), keyFor(secretHex));
    if (!pt) return null;
    const n = JSON.parse(encodeUTF8(pt)) as TunnelNote;
    return typeof n.url === 'string' && TUNNEL_HOST.test(n.url) && typeof n.at === 'number' ? { url: n.url.replace(/\/$/, ''), at: n.at } : null;
  } catch { return null; }
}

type Fetch = (url: string, init?: { method?: string; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; text(): Promise<string> }>;
export async function publishUrl(secretHex: string, url: string, f: Fetch = fetch as unknown as Fetch, now = Date.now()): Promise<boolean> {
  try { const r = await f(`${NTFY}/${topicFor(secretHex)}`, { method: 'POST', body: sealUrl(secretHex, { url, at: now }) }); return r.ok; } catch { return false; }
}
/** Eng yangi to'g'ri shifrlangan xabar (ntfy json qatorlari). */
export async function fetchLatestUrl(secretHex: string, f: Fetch = fetch as unknown as Fetch, signal?: AbortSignal): Promise<TunnelNote | null> {
  try {
    const r = await f(`${NTFY}/${topicFor(secretHex)}/json?poll=1&since=12h`, { signal });
    if (!r.ok) return null;
    let best: TunnelNote | null = null;
    for (const line of (await r.text()).split('\n')) {
      if (!line.trim()) continue;
      try { const j = JSON.parse(line) as { event?: string; message?: string }; if (j.event === 'message' && j.message) { const n = openUrl(secretHex, j.message); if (n && (!best || n.at > best.at)) best = n; } } catch { /* */ }
    }
    return best;
  } catch { return null; }
}

/** Ulanish tartibi: LAN, so'ng oxirgi tunnel, so'ng (ntfy) yangi tunnel, so'ng qo'lda kiritilgan. */
export function candidateOrder(c: { host: string; lastTunnelUrl?: string; manualUrl?: string }, discovered?: string): { kind: 'lan' | 'tunnel'; url: string }[] {
  const out: { kind: 'lan' | 'tunnel'; url: string }[] = [{ kind: 'lan', url: c.host }];
  for (const u of [c.lastTunnelUrl, discovered, c.manualUrl]) if (u && !out.some((x) => x.url === u)) out.push({ kind: 'tunnel', url: u });
  return out;
}
