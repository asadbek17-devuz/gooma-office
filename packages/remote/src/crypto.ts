// Umumiy kriptografiya (server va telefon bir xil kodni ishlatadi). Faqat tweetnacl — crypto.subtle KERAK EMAS
// (iOS Safari http:// LAN da crypto.subtle yo'q).
import nacl from 'tweetnacl';
import { decodeBase64, decodeUTF8, encodeBase64, encodeUTF8 } from 'tweetnacl-util';

export const SECRET_BYTES = 32;
const enc = (s: string) => decodeUTF8(s);
const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };

export const randomBytes = (n: number) => nacl.randomBytes(n);
export const b64 = encodeBase64;
export const unb64 = decodeBase64;

export function toHex(b: Uint8Array): string { return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''); }
export function fromHex(h: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/i.test(h)) return null;
  const o = new Uint8Array(h.length / 2);
  for (let i = 0; i < o.length; i++) o[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return o;
}
export const newSecret = () => randomBytes(SECRET_BYTES);
/** Berilgan matn (hex 32 bayt bo'lsa o'sha, aks holda hash) -> 32 bayt sir */
export function secretFrom(s: string): Uint8Array {
  const h = fromHex(s);
  return h && h.length === SECRET_BYTES ? h : nacl.hash(enc('gooma-secret:' + s)).slice(0, SECRET_BYTES);
}

/** Sir hech qachon yuborilmaydi: faqat challenge-javob isboti. */
export function authProof(secret: Uint8Array, serverNonce: Uint8Array, clientNonce: Uint8Array): Uint8Array {
  return nacl.hash(cat(enc('gooma-auth-v1'), secret, serverNonce, clientNonce)).slice(0, 32);
}
export function proofEq(a: Uint8Array, b: Uint8Array): boolean { return a.length === b.length && nacl.verify(a, b); }

/** Har ulanish uchun yangi kalitlar (har yo'nalishga alohida — aks ettirish hujumiga qarshi). */
export function deriveKeys(secret: Uint8Array, serverNonce: Uint8Array, clientNonce: Uint8Array) {
  const key = (d: string) => nacl.hash(cat(secret, serverNonce, clientNonce, enc(d))).slice(0, 32);
  return { c2s: key('c2s'), s2c: key('s2c') };
}

/** Bir yo'nalishli shifrlangan kanal: secretbox + 24 bayt nonce + monoton hisoblagich. */
export class Channel {
  private out = 0;
  private inn = 0;
  constructor(private sendKey: Uint8Array, private recvKey: Uint8Array) {}
  seal(msg: unknown): string {
    const nonce = randomBytes(nacl.secretbox.nonceLength);
    const box = nacl.secretbox(enc(JSON.stringify({ c: ++this.out, m: msg })), nonce, this.sendKey);
    return b64(cat(nonce, box));
  }
  /** Muvaffaqiyatsiz (buzilgan, takror, eski hisoblagich) bo'lsa null. */
  open(frame: string): unknown | null {
    try {
      const raw = unb64(frame);
      if (raw.length < nacl.secretbox.nonceLength + nacl.secretbox.overheadLength) return null;
      const pt = nacl.secretbox.open(raw.slice(24), raw.slice(0, 24), this.recvKey);
      if (!pt) return null;
      const o = JSON.parse(encodeUTF8(pt)) as { c?: unknown; m?: unknown };
      if (typeof o.c !== 'number' || !Number.isInteger(o.c) || o.c <= this.inn) return null;
      this.inn = o.c;
      return o.m ?? null;
    } catch { return null; }
  }
}
