import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, validPin } from './crypto';

describe('PIN shifrlash', () => {
  it('roundtrip', async () => {
    const blob = await encryptSecret('1234', JSON.stringify({ token: 'github_pat_abc' }));
    expect(blob).not.toContain('github_pat_abc');
    expect(JSON.parse(await decryptSecret('1234', blob))).toEqual({ token: 'github_pat_abc' });
  });
  it('noto‘g‘ri PIN rad etiladi', async () => {
    const blob = await encryptSecret('1234', 'sir');
    await expect(decryptSecret('4321', blob)).rejects.toThrow('PIN noto‘g‘ri');
  });
  it('har safar boshqa salt/iv; buzilgan ma‘lumot', async () => {
    const a = await encryptSecret('1234', 'x'), b = await encryptSecret('1234', 'x');
    expect(a).not.toBe(b);
    await expect(decryptSecret('1234', '{bad')).rejects.toThrow('buzilgan');
  });
  it('PIN uzunligi', () => { expect(validPin('123')).toBe(false); expect(validPin('1234')).toBe(true); });
});
