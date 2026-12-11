// PIN dan kalit (PBKDF2-SHA256) va AES-GCM bilan shifrlash. Faqat WebCrypto.
const ITER = 210_000;
const enc = new TextEncoder(); const dec = new TextDecoder();
const b64 = (u: Uint8Array) => { let s = ''; u.forEach((x) => { s += String.fromCharCode(x); }); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('Bu qurilmada xavfsiz saqlash (WebCrypto) mavjud emas. Ilovani APK orqali yoki https orqali oching.');
  return s;
}
async function key(pin: string, salt: Uint8Array, iter: number): Promise<CryptoKey> {
  const s = subtle();
  const base = await s.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
  return s.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export const PIN_MIN = 4;
export const validPin = (p: string) => p.length >= PIN_MIN && p.length <= 64;

/** Matnni PIN bilan shifrlaydi. Natija — JSON satr (salt, iv, shifrmatn). */
export async function encryptSecret(pin: string, plain: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16)); const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await key(pin, salt, ITER);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, k, enc.encode(plain)));
  return JSON.stringify({ v: 1, i: ITER, s: b64(salt), n: b64(iv), c: b64(ct) });
}

/** Noto'g'ri PIN yoki buzilgan ma'lumotda "PIN noto'g'ri" xatosini beradi. */
export async function decryptSecret(pin: string, blob: string): Promise<string> {
  let o: { v: number; i: number; s: string; n: string; c: string };
  try { o = JSON.parse(blob); if (o.v !== 1 || !o.s || !o.n || !o.c) throw 0; } catch { throw new Error('Saqlangan ma‘lumot buzilgan'); }
  try {
    const k = await key(pin, unb64(o.s), Math.min(Math.max(o.i | 0, 1000), 2_000_000));
    return dec.decode(await subtle().decrypt({ name: 'AES-GCM', iv: unb64(o.n) as BufferSource }, k, unb64(o.c) as BufferSource));
  } catch { throw new Error('PIN noto‘g‘ri'); }
}
