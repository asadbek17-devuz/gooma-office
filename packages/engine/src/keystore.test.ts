import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createKeyStore, type SafeStorageLike } from './keystore.js';

const fake = (avail: boolean): SafeStorageLike => ({
  isEncryptionAvailable: () => avail,
  encryptString: (s) => Buffer.from(Buffer.from(s).toString('base64').split('').reverse().join('')),
  decryptString: (b) => Buffer.from(b.toString().split('').reverse().join(''), 'base64').toString(),
});
const KEY = 'sk-ant-oat01-' + 'Z'.repeat(40);

describe('kalit saqlash', () => {
  it('shifrlangan yoziladi, ochiq matn fayl da yo\'q, status faqat saved/savedAt', async () => {
    const d = mkdtempSync(join(tmpdir(), 'gooma-key-')); const ks = createKeyStore(fake(true), d);
    const r = await ks.save(KEY); expect(r.ok).toBe(true); expect(Object.keys(r).sort()).toEqual(['ok', 'saved', 'savedAt']);
    expect(readFileSync(join(d, 'cloud-key.bin')).toString()).not.toContain('sk-ant'); expect(ks.read()).toBe(KEY);
    expect(ks.status().saved).toBe(true); expect(JSON.stringify(ks.status())).not.toContain('sk-ant');
    ks.remove(); expect(ks.status().saved).toBe(false); expect(ks.read()).toBeNull();
  });
  it('shifrlash yo\'q bo\'lsa rad etadi va hech narsa yozmaydi', async () => {
    const d = mkdtempSync(join(tmpdir(), 'gooma-key-')); const r = await createKeyStore(fake(false), d).save(KEY);
    expect(r.ok).toBe(false); expect(r.error).toMatch(/shifrlash/); expect(readdirSync(d)).toEqual([]);
  });
  it('noto\'g\'ri kalit rad', async () => { expect((await createKeyStore(fake(true), tmpdir()).save('qisqa')).ok).toBe(false); });
});
