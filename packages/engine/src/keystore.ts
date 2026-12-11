import { chmodSync, existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkdir } from './rootguard.js';

/** Electron safeStorage'ning kerakli qismi (testda soxta). */
export interface SafeStorageLike { isEncryptionAvailable(): boolean; encryptString(s: string): Buffer; decryptString(b: Buffer): string }

const FILE = 'cloud-key.bin';
const OK = /^[\x21-\x7e]{20,}$/;

/** Claude kaliti: faqat OS shifrlashi (safeStorage) bilan; shifrlash yo'q bo'lsa RAD etiladi, ochiq matn hech qachon yozilmaydi. */
export function createKeyStore(ss: SafeStorageLike, userDir: string) {
  const file = join(userDir, FILE);
  return {
    status(): { saved: boolean; savedAt?: string } {
      try { return existsSync(file) ? { saved: true, savedAt: statSync(file).mtime.toISOString() } : { saved: false }; } catch { return { saved: false }; }
    },
    async save(token: string): Promise<{ ok: boolean; error?: string; saved?: boolean; savedAt?: string }> {
      const t = String(token ?? '').trim();
      if (!OK.test(t)) return { ok: false, error: 'Kalit noto‘g‘ri ko‘rinadi (`claude setup-token` natijasini to‘liq qo‘ying)' };
      if (!ss.isEncryptionAvailable()) return { ok: false, error: 'Bu tizimda xavfsiz shifrlash yo‘q (tizim kalit zanjiri/keyring topilmadi) — kalit saqlanmadi.' };
      try {
        await mkdir(userDir, { recursive: true });
        writeFileSync(file, ss.encryptString(t), { mode: 0o600 });
        try { chmodSync(file, 0o600); } catch { /* ignore */ }
      } catch { return { ok: false, error: 'Kalitni yozib bo‘lmadi' }; }
      return { ok: true, ...this.status() };
    },
    /** Faqat main jarayon ichida. Renderer'ga qaytarilmaydi. */
    read(): string | null {
      try { if (!existsSync(file) || !ss.isEncryptionAvailable()) return null; return ss.decryptString(readFileSync(file)); } catch { return null; }
    },
    remove(): { ok: boolean } { try { if (existsSync(file)) unlinkSync(file); } catch { return { ok: false }; } return { ok: true }; },
  };
}
export type KeyStore = ReturnType<typeof createKeyStore>;
