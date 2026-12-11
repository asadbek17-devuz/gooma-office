import { randomBytes, scrypt, timingSafeEqual, createCipheriv, createDecipheriv, randomUUID } from 'node:crypto';
import pg from 'pg';
import { passwordProblems, type AuthResult, type UserPublic } from '@gooma/shared';
import { createCipher, type Cipher } from './cipher';

export { createCipher };
export type { Cipher };

const KDF = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60_000;
export const GENERIC_ERR = 'Login yoki parol noto‘g‘ri';
export const LOCKED_ERR = 'Juda ko‘p urinish — 5 daqiqadan keyin qayta urinib ko‘ring';
const USERNAME_RE = /^[a-z0-9_.-]{3,32}$/;

const kdf = (pw: string, salt: Buffer): Promise<Buffer> =>
  new Promise((res, rej) => scrypt(pw.normalize('NFKC'), salt, 32, KDF, (e, k) => (e ? rej(e) : res(k))));

const SCHEMA = `
CREATE TABLE IF NOT EXISTS gooma_users (
  id uuid PRIMARY KEY,
  username text NOT NULL UNIQUE CHECK (username = lower(username)),
  display_name text NOT NULL,
  pw_hash bytea NOT NULL,
  pw_salt bytea NOT NULL,
  kdf_params jsonb NOT NULL,
  wrapped_dek bytea NOT NULL,
  dek_iv bytea NOT NULL,
  dek_tag bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz
)`;

interface Row {
  id: string; username: string; display_name: string; pw_hash: Buffer; pw_salt: Buffer; kdf_params: { kekSalt: string };
  wrapped_dek: Buffer; dek_iv: Buffer; dek_tag: Buffer; created_at: Date; last_login_at: Date | null; failed_attempts: number; locked_until: Date | null;
}

const pub = (r: Row): UserPublic => ({
  id: r.id, username: r.username, displayName: r.display_name, createdAt: r.created_at.toISOString(),
  lastLoginAt: r.last_login_at?.toISOString(),
});

function wrap(kek: Buffer, dek: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', kek, iv);
  const ct = Buffer.concat([c.update(dek), c.final()]);
  return { wrapped: ct, iv, tag: c.getAuthTag() };
}
function unwrap(kek: Buffer, r: Row): Buffer {
  const d = createDecipheriv('aes-256-gcm', kek, r.dek_iv);
  d.setAuthTag(r.dek_tag);
  return Buffer.concat([d.update(r.wrapped_dek), d.final()]);
}

export interface Auth {
  hasUsers(): Promise<boolean>;
  register(username: string, displayName: string, password: string): Promise<AuthResult>;
  login(username: string, password: string): Promise<AuthResult & { cipher?: Cipher }>;
  changePassword(userId: string, oldPassword: string, newPassword: string): Promise<AuthResult>;
  close(): Promise<void>;
}

export async function createAuth(dbUrl: string): Promise<Auth> {
  const pool = new pg.Pool({ connectionString: dbUrl, max: 4 });
  await pool.query(SCHEMA);
  const ghost = new Map<string, { n: number; until: number }>(); // mavjud bo'lmagan loginlar uchun
  const dummySalt = randomBytes(16);

  const verify = async (r: Row, pw: string) => {
    const h = await kdf(pw, r.pw_salt);
    return h.length === r.pw_hash.length && timingSafeEqual(h, r.pw_hash);
  };

  return {
    async hasUsers() {
      const r = await pool.query('SELECT 1 FROM gooma_users LIMIT 1');
      return r.rowCount! > 0;
    },

    async register(usernameIn, displayName, password) {
      const username = usernameIn.trim().toLowerCase();
      if (!USERNAME_RE.test(username)) return { ok: false, error: 'Login 3–32 belgi: a-z, 0-9, _ . -' };
      const name = displayName.trim();
      if (!name || name.length > 64) return { ok: false, error: 'Ism 1–64 belgi bo‘lishi kerak' };
      const probs = passwordProblems(password);
      if (probs.length) return { ok: false, error: probs.join('; ') };
      const salt = randomBytes(16), kekSalt = randomBytes(16);
      const [hash, kek] = await Promise.all([kdf(password, salt), kdf(password, kekSalt)]);
      const dek = randomBytes(32);
      const w = wrap(kek, dek);
      dek.fill(0); kek.fill(0);
      try {
        const r = await pool.query<Row>(
          `INSERT INTO gooma_users (id, username, display_name, pw_hash, pw_salt, kdf_params, wrapped_dek, dek_iv, dek_tag)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [randomUUID(), username, name, hash, salt, JSON.stringify({ alg: 'scrypt', N: KDF.N, r: KDF.r, p: KDF.p, kekSalt: kekSalt.toString('base64') }), w.wrapped, w.iv, w.tag]);
        return { ok: true, user: pub(r.rows[0]) };
      } catch (e) {
        if ((e as { code?: string }).code === '23505') return { ok: false, error: 'Bu login band' };
        throw e;
      }
    },

    async login(usernameIn, password) {
      const username = usernameIn.trim().toLowerCase();
      const now = Date.now();
      const r = await pool.query<Row>('SELECT * FROM gooma_users WHERE username = $1', [username]);
      const row = r.rows[0];
      if (!row) {
        const g = ghost.get(username) ?? { n: 0, until: 0 };
        if (g.until > now) return { ok: false, error: LOCKED_ERR };
        await kdf(password, dummySalt); // vaqt farqini yashirish
        g.n += 1;
        if (g.n >= MAX_FAILS) { g.n = 0; g.until = now + LOCK_MS; }
        ghost.set(username, g);
        return { ok: false, error: GENERIC_ERR };
      }
      if (row.locked_until && row.locked_until.getTime() > now) return { ok: false, error: LOCKED_ERR };
      if (!(await verify(row, password))) {
        const n = (row.locked_until ? 0 : row.failed_attempts) + 1; // bloklash muddati o'tgan bo'lsa qayta sanaladi
        const lock = n >= MAX_FAILS;
        await pool.query('UPDATE gooma_users SET failed_attempts=$2, locked_until=$3 WHERE id=$1',
          [row.id, lock ? 0 : n, lock ? new Date(now + LOCK_MS) : null]);
        return { ok: false, error: lock ? LOCKED_ERR : GENERIC_ERR };
      }
      const kek = await kdf(password, Buffer.from(row.kdf_params.kekSalt, 'base64'));
      let dek: Buffer;
      try { dek = unwrap(kek, row); } catch { return { ok: false, error: 'Kalitni ochib bo‘lmadi (ma‘lumot buzilgan)' }; } finally { kek.fill(0); }
      const u = await pool.query<Row>('UPDATE gooma_users SET failed_attempts=0, locked_until=NULL, last_login_at=now() WHERE id=$1 RETURNING *', [row.id]);
      const cipher = createCipher(dek);
      dek.fill(0);
      return { ok: true, user: pub(u.rows[0]), cipher };
    },

    async changePassword(userId, oldPassword, newPassword) {
      const probs = passwordProblems(newPassword);
      if (probs.length) return { ok: false, error: probs.join('; ') };
      const r = await pool.query<Row>('SELECT * FROM gooma_users WHERE id = $1', [userId]);
      const row = r.rows[0];
      if (!row) return { ok: false, error: GENERIC_ERR };
      if (row.locked_until && row.locked_until.getTime() > Date.now()) return { ok: false, error: LOCKED_ERR };
      if (!(await verify(row, oldPassword))) {
        const n = row.failed_attempts + 1, lock = n >= MAX_FAILS;
        await pool.query('UPDATE gooma_users SET failed_attempts=$2, locked_until=$3 WHERE id=$1', [row.id, lock ? 0 : n, lock ? new Date(Date.now() + LOCK_MS) : null]);
        return { ok: false, error: lock ? LOCKED_ERR : 'Joriy parol noto‘g‘ri' };
      }
      const oldKek = await kdf(oldPassword, Buffer.from(row.kdf_params.kekSalt, 'base64'));
      const dek = unwrap(oldKek, row);
      const salt = randomBytes(16), kekSalt = randomBytes(16);
      const [hash, kek] = await Promise.all([kdf(newPassword, salt), kdf(newPassword, kekSalt)]);
      const w = wrap(kek, dek);
      dek.fill(0); kek.fill(0); oldKek.fill(0);
      const u = await pool.query<Row>(
        `UPDATE gooma_users SET pw_hash=$2, pw_salt=$3, kdf_params=$4, wrapped_dek=$5, dek_iv=$6, dek_tag=$7, failed_attempts=0, locked_until=NULL WHERE id=$1 RETURNING *`,
        [row.id, hash, salt, JSON.stringify({ alg: 'scrypt', N: KDF.N, r: KDF.r, p: KDF.p, kekSalt: kekSalt.toString('base64') }), w.wrapped, w.iv, w.tag]);
      return { ok: true, user: pub(u.rows[0]) };
    },

    close: () => pool.end(),
  };
}
