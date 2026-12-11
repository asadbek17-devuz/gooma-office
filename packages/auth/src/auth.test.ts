import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { createAuth, GENERIC_ERR, type Auth } from './index';

const URL = process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test';
const PW = 'parol12345';
let auth: Auth;
const u = (s: string) => `${s}_${Math.random().toString(36).slice(2, 8)}`;

beforeAll(async () => { auth = await createAuth(URL); });
afterAll(async () => {
  const p = new pg.Pool({ connectionString: URL });
  await p.query('DELETE FROM gooma_users'); await p.end(); await auth.close();
});

describe('auth', () => {
  it('register + login', async () => {
    const n = u('ali');
    expect((await auth.register(n, 'Ali', PW)).ok).toBe(true);
    expect(await auth.hasUsers()).toBe(true);
    expect((await auth.register(n.toUpperCase(), 'Ali', PW)).ok).toBe(false);
    const r = await auth.login(n, PW);
    expect(r.ok).toBe(true);
    expect(r.cipher!.decrypt(r.cipher!.encrypt('salom'))).toBe('salom');
  });
  it('rejects weak password / bad username', async () => {
    expect((await auth.register(u('bad'), 'X', 'short')).ok).toBe(false);
    expect((await auth.register('A B', 'X', PW)).ok).toBe(false);
  });
  it('wrong password is generic', async () => {
    const n = u('vali');
    await auth.register(n, 'Vali', PW);
    expect((await auth.login(n, 'xxxxxxxxxx1')).error).toBe(GENERIC_ERR);
    expect((await auth.login(u('yoq'), PW)).error).toBe(GENERIC_ERR);
  });
  it('locks after 5 failures', async () => {
    const n = u('lock');
    await auth.register(n, 'L', PW);
    for (let i = 0; i < 5; i++) await auth.login(n, 'wrongpass123');
    const r = await auth.login(n, PW);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/5 daqiqa/);
  });
  it('changePassword keeps data readable', async () => {
    const n = u('chg');
    const reg = await auth.register(n, 'C', PW);
    const a = (await auth.login(n, PW)).cipher!;
    const ct = a.encrypt('maxfiy');
    expect((await auth.changePassword(reg.user!.id, 'wrongpass123', 'yangi12345678')).ok).toBe(false);
    expect((await auth.changePassword(reg.user!.id, PW, 'yangi12345678')).ok).toBe(true);
    expect((await auth.login(n, PW)).ok).toBe(false);
    const b = (await auth.login(n, 'yangi12345678')).cipher!;
    expect(b.decrypt(ct)).toBe('maxfiy');
  });
  it('detects tamper, wipe, buffers', async () => {
    const n = u('tam');
    await auth.register(n, 'T', PW);
    const c = (await auth.login(n, PW)).cipher!;
    const ct = c.encrypt('abc');
    const raw = Buffer.from(ct.slice(3), 'base64'); raw[raw.length - 1] ^= 1;
    expect(() => c.decrypt('v1:' + raw.toString('base64'))).toThrow();
    expect(c.decryptBuffer(c.encryptBuffer(Buffer.from('xyz'))).toString()).toBe('xyz');
    c.wipe();
    expect(() => c.encrypt('x')).toThrow();
  });
  it('users cannot decrypt each other', async () => {
    const a = u('ua'), b = u('ub');
    await auth.register(a, 'A', PW); await auth.register(b, 'B', PW);
    const ca = (await auth.login(a, PW)).cipher!, cb = (await auth.login(b, PW)).cipher!;
    expect(() => cb.decrypt(ca.encrypt('sir'))).toThrow();
  });
});
