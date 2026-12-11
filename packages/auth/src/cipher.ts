import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export interface Cipher {
  encrypt(plain: string): string; // "v1:" + base64(iv|tag|ct)
  decrypt(s: string): string;
  encryptBuffer(b: Buffer): Buffer; // iv|tag|ct
  decryptBuffer(b: Buffer): Buffer;
  wipe(): void;
}

const PREFIX = 'v1:';

export function createCipher(dek: Buffer): Cipher {
  const key = Buffer.from(dek); // nusxa — wipe() asl kalitga tegmaydi
  let wiped = false;
  const k = () => { if (wiped) throw new Error('Kalit o‘chirilgan'); return key; };
  const encryptBuffer = (b: Buffer): Buffer => {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', k(), iv);
    const ct = Buffer.concat([c.update(b), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]);
  };
  const decryptBuffer = (b: Buffer): Buffer => {
    if (b.length < 28) throw new Error('Shifrlangan ma‘lumot buzilgan');
    const d = createDecipheriv('aes-256-gcm', k(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]);
  };
  return {
    encrypt: (plain) => PREFIX + encryptBuffer(Buffer.from(plain, 'utf8')).toString('base64'),
    decrypt: (s) => {
      if (!s.startsWith(PREFIX)) throw new Error('Noma‘lum shifr formati');
      return decryptBuffer(Buffer.from(s.slice(PREFIX.length), 'base64')).toString('utf8');
    },
    encryptBuffer, decryptBuffer,
    wipe: () => { key.fill(0); wiped = true; },
  };
}
