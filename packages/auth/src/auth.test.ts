import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { createAuth, DISABLED_ERR, GENERIC_ERR, type Auth } from './index';

const URL = process.env.GOOMA_TEST_DATABASE_URL ?? 'postgres://localhost:5432/gooma_test';
const PW = 'parol12345';
let auth: Auth;
const u = (s: string) => `${s}_${Math.random().toString(36).slice(2, 8)}`;

beforeAll(async () => {
  auth = await createAuth(URL);
  const p = new pg.Pool({ connectionString: URL });
  await p.query('DELETE FROM gooma_users'); await p.query('DELETE FROM gooma_login_events'); await p.end();
});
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

describe('admin', () => {
  it('birinchi foydalanuvchi admin, keyingilari yo‘q; admin API faqat adminga', async () => {
    const c = pool(); await c.query('DELETE FROM gooma_users'); await c.end();
    const a = (await auth.register(u('adm'), 'A', PW)).user!;
    const b = (await auth.register(u('usr'), 'B', PW)).user!;
    expect(a.isAdmin).toBe(true);
    expect(b.isAdmin).toBe(false);
    expect((await auth.listUsers(a.id)).length).toBeGreaterThanOrEqual(2);
    await expect(auth.listUsers(b.id)).rejects.toThrow();
    await expect(auth.loginHistory(b.id)).rejects.toThrow();
    expect((await auth.setAdmin(b.id, b.id, true)).ok).toBe(false);
    expect((await auth.deleteUser(b.id, a.id)).ok).toBe(false);
    expect((await auth.resetPassword(b.id, a.id, 'yangi12345678')).ok).toBe(false);
    expect((await auth.setAdmin(a.id, b.id, true)).ok).toBe(true);
    expect((await auth.setAdmin(a.id, b.id, false)).ok).toBe(true);
  });
  it('o‘zini / oxirgi adminni o‘chira olmaydi', async () => {
    const users = await auth.listUsers((await mkAdmin('adm2')).id).catch(() => []);
    void users;
    const admins = (await pool().query('SELECT id FROM gooma_users WHERE is_admin AND NOT disabled')).rows;
    const first = admins[0].id as string;
    expect((await auth.setDisabled(first, first, true)).ok).toBe(false);
    if (admins.length === 1) expect((await auth.setAdmin(first, first, false)).ok).toBe(false);
    expect((await auth.deleteUser(first, first)).ok).toBe(false);
  });
  it('o‘chirilgan foydalanuvchi kira olmaydi; hodisalar yoziladi', async () => {
    const adm = (await mkAdmin('adm3'));
    const n = u('dis');
    const d = (await auth.register(n, 'D', PW)).user!;
    expect((await auth.setDisabled(adm.id, d.id, true)).ok).toBe(true);
    const r = await auth.login(n, PW, 'unlock');
    expect(r.ok).toBe(false);
    expect(r.error).toBe(DISABLED_ERR);
    await auth.setDisabled(adm.id, d.id, false);
    expect((await auth.login(n, PW)).ok).toBe(true);
    await auth.login(n, 'notogri12345');
    await new Promise((r) => setTimeout(r, 100));
    const ev = (await auth.loginHistory(adm.id, 100)).filter((e) => e.username === n);
    expect(ev.map((e) => e.reason)).toEqual(expect.arrayContaining(['disabled', 'ok', 'wrong_password']));
    expect(ev.find((e) => e.reason === 'disabled')!.source).toBe('unlock');
  });
  it('parolni tiklash: eski shifr o‘qilmaydi, yangi parol bilan kirish ishlaydi', async () => {
    const adm = (await mkAdmin('adm4'));
    const n = u('rst');
    const t = (await auth.register(n, 'R', PW)).user!;
    const old = (await auth.login(n, PW)).cipher!;
    const ct = old.encrypt('sir');
    expect((await auth.resetPassword(adm.id, t.id, 'short')).ok).toBe(false);
    expect((await auth.resetPassword(adm.id, t.id, 'yangi12345678')).ok).toBe(true);
    expect((await auth.login(n, PW)).ok).toBe(false);
    const nw = (await auth.login(n, 'yangi12345678')).cipher!;
    expect(() => nw.decrypt(ct)).toThrow();
    expect(nw.decrypt(nw.encrypt('x'))).toBe('x');
  });
  it('blokdan chiqarish va o‘chirish', async () => {
    const adm = (await mkAdmin('adm5'));
    const n = u('blk');
    const t = (await auth.register(n, 'B', PW)).user!;
    for (let i = 0; i < 5; i++) await auth.login(n, 'wrongpass123');
    expect((await auth.listUsers(adm.id)).find((x) => x.id === t.id)!.lockedUntil).toBeDefined();
    await auth.unlock(adm.id, t.id);
    expect((await auth.login(n, PW)).ok).toBe(true);
    expect((await auth.deleteUser(adm.id, t.id)).ok).toBe(true);
  });
});
async function mkAdmin(p: string) {
  const user = (await auth.register(u(p), 'A', PW)).user!;
  const c = pool(); await c.query('UPDATE gooma_users SET is_admin=true WHERE id=$1', [user.id]); await c.end();
  return user;
}
const pool = () => new pg.Pool({ connectionString: URL });
