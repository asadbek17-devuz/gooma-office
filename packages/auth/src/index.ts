import { randomBytes, scrypt, timingSafeEqual, createCipheriv, createDecipheriv, randomUUID } from 'node:crypto';
import pg from 'pg';
import { passwordProblems, type AdminOverview, type AdminProjectRow, type AdminUserDetail, type AdminUserRow, type AuditEntry, type AuthResult, type LoginEvent, type UserPublic } from '@gooma/shared';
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
);
ALTER TABLE gooma_users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;
ALTER TABLE gooma_users ADD COLUMN IF NOT EXISTS disabled boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS gooma_login_events (
  id bigserial PRIMARY KEY,
  user_id uuid,
  username text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  ok boolean NOT NULL,
  source text NOT NULL DEFAULT 'desktop',
  reason text
);
CREATE INDEX IF NOT EXISTS gooma_login_events_at ON gooma_login_events (at DESC);
CREATE TABLE IF NOT EXISTS gooma_audit (
  id bigserial PRIMARY KEY,
  actor_id uuid,
  actor text NOT NULL,
  action text NOT NULL,
  target text,
  at timestamptz NOT NULL DEFAULT now(),
  details text
);
CREATE INDEX IF NOT EXISTS gooma_audit_at ON gooma_audit (at DESC);
UPDATE gooma_users SET is_admin = true
 WHERE id = (SELECT id FROM gooma_users ORDER BY created_at, id LIMIT 1)
   AND NOT EXISTS (SELECT 1 FROM gooma_users WHERE is_admin)`;
export const DISABLED_ERR = 'Hisob o‘chirilgan — administratorga murojaat qiling';
export const FORBIDDEN_ERR = 'Bu amal faqat administratorga ruxsat etilgan';
export type LoginSource = 'desktop' | 'unlock';

interface Row {
  id: string; username: string; display_name: string; pw_hash: Buffer; pw_salt: Buffer; kdf_params: { kekSalt: string };
  wrapped_dek: Buffer; dek_iv: Buffer; dek_tag: Buffer; created_at: Date; last_login_at: Date | null; failed_attempts: number; locked_until: Date | null; is_admin: boolean; disabled: boolean;
}

const pub = (r: Row): UserPublic => ({
  id: r.id, username: r.username, displayName: r.display_name, createdAt: r.created_at.toISOString(),
  lastLoginAt: r.last_login_at?.toISOString(), isAdmin: r.is_admin,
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
  login(username: string, password: string, source?: LoginSource): Promise<AuthResult & { cipher?: Cipher }>;
  /** Admin API: actorId — joriy sessiya foydalanuvchisi; har safar serverda admin ekani tekshiriladi */
  isAdmin(userId: string): Promise<boolean>;
  listUsers(actorId: string): Promise<AdminUserRow[]>;
  loginHistory(actorId: string, limit?: number): Promise<LoginEvent[]>;
  setDisabled(actorId: string, userId: string, disabled: boolean): Promise<AuthResult>;
  setAdmin(actorId: string, userId: string, isAdmin: boolean): Promise<AuthResult>;
  unlock(actorId: string, userId: string): Promise<AuthResult>;
  /** Yangi DEK: eski shifrlangan ma'lumotlar o'qilmay qoladi */
  resetPassword(actorId: string, userId: string, newPassword: string): Promise<AuthResult>;
  deleteUser(actorId: string, userId: string): Promise<AuthResult>;
  overview(actorId: string): Promise<AdminOverview>;
  userDetail(actorId: string, userId: string): Promise<AdminUserDetail | null>;
  adminProjects(actorId: string): Promise<AdminProjectRow[]>;
  audit(actorId: string, limit?: number): Promise<AuditEntry[]>;
  changePassword(userId: string, oldPassword: string, newPassword: string): Promise<AuthResult>;
  close(): Promise<void>;
}

export async function createAuth(dbUrl: string): Promise<Auth> {
  const pool = new pg.Pool({ connectionString: dbUrl, max: 4 });
  await pool.query(SCHEMA);
  const ghost = new Map<string, { n: number; until: number }>(); // mavjud bo'lmagan loginlar uchun
  const dummySalt = randomBytes(16);

  const event = (userId: string | null, username: string, ok: boolean, source: LoginSource, reason: string) =>
    pool.query('INSERT INTO gooma_login_events (user_id, username, ok, source, reason) VALUES ($1,$2,$3,$4,$5)', [userId, username.slice(0, 64), ok, source, reason]).catch(() => {});
  const adminOk = async (id: string) => (await pool.query('SELECT 1 FROM gooma_users WHERE id=$1 AND is_admin AND NOT disabled', [id])).rowCount! > 0;
  const adminCount = async () => Number((await pool.query('SELECT count(*) FROM gooma_users WHERE is_admin AND NOT disabled')).rows[0].count);
  const nameOf = async (id: string) => (await pool.query('SELECT username FROM gooma_users WHERE id=$1', [id])).rows[0]?.username as string | undefined;
  const audit = async (actorId: string | null, action: string, target?: string, details?: string) => {
    const actor = (actorId && (await nameOf(actorId))) || 'tizim';
    await pool.query('INSERT INTO gooma_audit (actor_id, actor, action, target, details) VALUES ($1,$2,$3,$4,$5)', [actorId, actor, action, target ?? null, details ?? null]).catch(() => {});
  };
  const hasDb = async () => (await pool.query("SELECT to_regclass('public.projects') p, to_regclass('public.tasks') t, to_regclass('public.usage') u, to_regclass('public.modules') m, to_regclass('public.agents') a")).rows[0] as Record<string, string | null>;
  const dbReady = async () => Object.values(await hasDb()).every((v) => v != null);
  const PROJ_SQL = `SELECT p.id, p.owner_id, u.username AS owner_username, p.name, p.path, p.status, p.created_at, p.last_active_at,
      (SELECT count(*) FROM tasks t WHERE t.project_id=p.id)::int AS tt,
      (SELECT count(*) FROM tasks t WHERE t.project_id=p.id AND t.status='done')::int AS td,
      (SELECT count(*) FROM agents a WHERE a.project_id=p.id)::int AS ag,
      COALESCE((SELECT x.input_tokens + x.output_tokens FROM usage x WHERE x.project_id=p.id),0)::float8 AS tok,
      (SELECT count(*) FROM modules m WHERE m.project_id=p.id)::int AS mc,
      (SELECT count(*) FROM modules m WHERE m.project_id=p.id AND m.status='done')::int AS md,
      (SELECT count(*) FROM modules m WHERE m.project_id=p.id AND m.status='testing')::int AS mt,
      COALESCE((SELECT avg(m.progress) FROM modules m WHERE m.project_id=p.id),0)::float8 AS mp
    FROM projects p LEFT JOIN gooma_users u ON u.id = p.owner_id`;
  const mapProj = (x: Record<string, any>): AdminProjectRow => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const phase = x.mc === 0 ? (x.td > 0 && x.td === x.tt ? 'done' : x.tt > 0 ? 'building' : 'planning') : x.md === x.mc ? 'done' : x.mt > 0 ? 'testing' : 'building';
    const raw = x.mc > 0 ? Number(x.mp) : x.tt > 0 ? x.td / x.tt : 0;
    return {
      id: x.id, ownerId: x.owner_id ?? undefined, ownerUsername: x.owner_username ?? undefined, name: x.name, path: x.path, status: x.status, phase,
      progress: Math.max(0, Math.min(1, raw > 1 ? raw / 100 : raw)), tasksDone: x.td, tasksTotal: x.tt, agents: x.ag, tokens: Number(x.tok),
      createdAt: x.created_at.toISOString(), lastActiveAt: x.last_active_at.toISOString(),
    };
  };
  const NOPE: AuthResult = { ok: false, error: FORBIDDEN_ERR };

  const verify = async (r: Row, pw: string) => {
    const h = await kdf(pw, r.pw_salt);
    return h.length === r.pw_hash.length && timingSafeEqual(h, r.pw_hash);
  };

  const api: Auth = {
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
          `INSERT INTO gooma_users (id, username, display_name, pw_hash, pw_salt, kdf_params, wrapped_dek, dek_iv, dek_tag, is_admin)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, NOT EXISTS (SELECT 1 FROM gooma_users)) RETURNING *`,
          [randomUUID(), username, name, hash, salt, JSON.stringify({ alg: 'scrypt', N: KDF.N, r: KDF.r, p: KDF.p, kekSalt: kekSalt.toString('base64') }), w.wrapped, w.iv, w.tag]);
        await audit(r.rows[0].id, 'user.create', username);
        return { ok: true, user: pub(r.rows[0]) };
      } catch (e) {
        if ((e as { code?: string }).code === '23505') return { ok: false, error: 'Bu login band' };
        throw e;
      }
    },

    async login(usernameIn, password, source = 'desktop') {
      const username = usernameIn.trim().toLowerCase();
      const now = Date.now();
      const r = await pool.query<Row>('SELECT * FROM gooma_users WHERE username = $1', [username]);
      const row = r.rows[0];
      if (!row) {
        const g = ghost.get(username) ?? { n: 0, until: 0 };
        if (g.until > now) { void event(null, username, false, source, 'locked'); return { ok: false, error: LOCKED_ERR }; }
        await kdf(password, dummySalt); // vaqt farqini yashirish
        g.n += 1;
        if (g.n >= MAX_FAILS) { g.n = 0; g.until = now + LOCK_MS; }
        ghost.set(username, g);
        void event(null, username, false, source, 'unknown_user');
        return { ok: false, error: GENERIC_ERR };
      }
      if (row.locked_until && row.locked_until.getTime() > now) { void event(row.id, username, false, source, 'locked'); return { ok: false, error: LOCKED_ERR }; }
      if (!(await verify(row, password))) {
        const n = (row.locked_until ? 0 : row.failed_attempts) + 1; // bloklash muddati o'tgan bo'lsa qayta sanaladi
        const lock = n >= MAX_FAILS;
        await pool.query('UPDATE gooma_users SET failed_attempts=$2, locked_until=$3 WHERE id=$1',
          [row.id, lock ? 0 : n, lock ? new Date(now + LOCK_MS) : null]);
        void event(row.id, username, false, source, lock ? 'locked' : 'wrong_password');
        return { ok: false, error: lock ? LOCKED_ERR : GENERIC_ERR };
      }
      if (row.disabled) { void event(row.id, username, false, source, 'disabled'); return { ok: false, error: DISABLED_ERR }; }
      const kek = await kdf(password, Buffer.from(row.kdf_params.kekSalt, 'base64'));
      let dek: Buffer;
      try { dek = unwrap(kek, row); } catch { return { ok: false, error: 'Kalitni ochib bo‘lmadi (ma‘lumot buzilgan)' }; } finally { kek.fill(0); }
      const u = await pool.query<Row>('UPDATE gooma_users SET failed_attempts=0, locked_until=NULL, last_login_at=now() WHERE id=$1 RETURNING *', [row.id]);
      const cipher = createCipher(dek);
      dek.fill(0);
      await event(row.id, username, true, source, 'ok');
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

    isAdmin: adminOk,

    async listUsers(actorId) {
      if (!(await adminOk(actorId))) throw new Error(FORBIDDEN_ERR);
      const ready = await dbReady();
      const sel = ready
        ? `, (SELECT count(*) FROM projects p WHERE p.owner_id = u.id)::int AS pc,
           (SELECT count(*) FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.owner_id = u.id)::int AS tt,
           (SELECT count(*) FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.owner_id = u.id AND t.status='done')::int AS td,
           COALESCE((SELECT sum(x.input_tokens + x.output_tokens) FROM usage x JOIN projects p ON p.id=x.project_id WHERE p.owner_id = u.id),0)::float8 AS tok`
        : ', 0 AS pc, 0 AS tt, 0 AS td, 0 AS tok';
      const r = await pool.query(`SELECT u.*${sel} FROM gooma_users u ORDER BY u.created_at, u.id`);
      return r.rows.map((x: Row & { pc: number; tt: number; td: number; tok: number }): AdminUserRow => ({
        id: x.id, username: x.username, displayName: x.display_name, isAdmin: x.is_admin, disabled: x.disabled,
        createdAt: x.created_at.toISOString(), lastLoginAt: x.last_login_at?.toISOString(), failedAttempts: x.failed_attempts,
        lockedUntil: x.locked_until && x.locked_until.getTime() > Date.now() ? x.locked_until.toISOString() : undefined,
        projectCount: x.pc, online: x.id === actorId, tasksTotal: x.tt, tasksDone: x.td, tokensTotal: Number(x.tok),
      }));
    },

    async loginHistory(actorId, limit = 100) {
      if (!(await adminOk(actorId))) throw new Error(FORBIDDEN_ERR);
      const n = Math.max(1, Math.min(500, Math.floor(limit) || 100));
      const r = await pool.query('SELECT * FROM gooma_login_events ORDER BY at DESC, id DESC LIMIT $1', [n]);
      return r.rows.map((x): LoginEvent => ({
        id: Number(x.id), userId: x.user_id ?? undefined, username: x.username, at: x.at.toISOString(), ok: x.ok,
        source: x.source === 'unlock' ? 'unlock' : 'desktop', reason: x.reason ?? undefined,
      }));
    },

    async overview(actorId) {
      if (!(await adminOk(actorId))) throw new Error(FORBIDDEN_ERR);
      const ready = await dbReady();
      const one = async (q: string) => Number((await pool.query(q)).rows[0].n);
      const users = await one('SELECT count(*) n FROM gooma_users');
      const activeToday = await one("SELECT count(DISTINCT user_id) n FROM gooma_login_events WHERE ok AND at >= date_trunc('day', now())");
      const failedLogins24h = await one("SELECT count(*) n FROM gooma_login_events WHERE NOT ok AND at >= now() - interval '24 hours'");
      const loginRows = (await pool.query("SELECT to_char(date_trunc('day', at),'YYYY-MM-DD') d, count(*)::int n FROM gooma_login_events WHERE ok AND at >= date_trunc('day', now()) - interval '13 days' GROUP BY 1")).rows;
      const taskRows = ready ? (await pool.query("SELECT to_char(date_trunc('day', updated_at),'YYYY-MM-DD') d, count(*)::int n FROM tasks WHERE status='done' AND updated_at >= date_trunc('day', now()) - interval '13 days' GROUP BY 1")).rows : [];
      const days = (await pool.query("SELECT to_char(g,'YYYY-MM-DD') d FROM generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') g ORDER BY 1")).rows.map((x) => x.d as string);
      const lm = new Map(loginRows.map((x) => [x.d, x.n])), tm = new Map(taskRows.map((x) => [x.d, x.n]));
      const live = ready ? "p.status='running' AND p.last_active_at >= now() - interval '10 minutes'" : 'false';
      const runningProjects = ready ? await one("SELECT count(*) n FROM projects WHERE status='running'") : 0;
      const activeAgents = ready ? await one(`SELECT count(*) n FROM agents a JOIN projects p ON p.id=a.project_id WHERE ${live}`) : 0;
      const tasksDoneToday = ready ? await one("SELECT count(*) n FROM tasks WHERE status='done' AND updated_at >= date_trunc('day', now())") : 0;
      const tokensToday = ready ? await one("SELECT COALESCE(sum(x.input_tokens + x.output_tokens),0)::float8 n FROM usage x JOIN projects p ON p.id=x.project_id WHERE p.last_active_at >= date_trunc('day', now())") : 0;
      const onl = await pool.query(`SELECT id, username, display_name, last_login_at FROM gooma_users u WHERE NOT disabled AND (u.id = $1 ${ready ? `OR EXISTS (SELECT 1 FROM projects p WHERE p.owner_id = u.id AND ${live})` : ''}) ORDER BY username`, [actorId]);
      return {
        users, activeToday, runningProjects, activeAgents, tasksDoneToday, tokensToday, failedLogins24h,
        days: days.map((d) => ({ day: d, logins: lm.get(d) ?? 0, tasksDone: tm.get(d) ?? 0 })),
        online: onl.rows.map((x) => ({ id: x.id, username: x.username, displayName: x.display_name, lastLoginAt: x.last_login_at?.toISOString() })),
      } satisfies AdminOverview;
    },

    async adminProjects(actorId) {
      if (!(await adminOk(actorId))) throw new Error(FORBIDDEN_ERR);
      if (!(await dbReady())) return [];
      return (await pool.query(`${PROJ_SQL} ORDER BY p.last_active_at DESC`)).rows.map(mapProj);
    },

    async userDetail(actorId, userId) {
      if (!(await adminOk(actorId))) throw new Error(FORBIDDEN_ERR);
      const user = (await api.listUsers(actorId)).find((u) => u.id === userId);
      if (!user) return null;
      const ready = await dbReady();
      const projects = ready ? (await pool.query(`${PROJ_SQL} WHERE p.owner_id = $1 ORDER BY p.last_active_at DESC`, [userId])).rows.map(mapProj) : [];
      const rows = ready ? (await pool.query("SELECT to_char(date_trunc('day', t.updated_at),'YYYY-MM-DD') d, count(*)::int n FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.owner_id=$1 AND t.status='done' AND t.updated_at >= date_trunc('day', now()) - interval '6 days' GROUP BY 1", [userId])).rows : [];
      const m = new Map(rows.map((x) => [x.d, x.n]));
      const days = (await pool.query("SELECT to_char(g,'YYYY-MM-DD') d FROM generate_series(date_trunc('day', now()) - interval '6 days', date_trunc('day', now()), interval '1 day') g ORDER BY 1")).rows;
      const ev = await pool.query('SELECT * FROM gooma_login_events WHERE user_id=$1 ORDER BY at DESC, id DESC LIMIT 15', [userId]);
      return {
        user, projects, tasksByDay: days.map((d) => ({ day: d.d as string, done: m.get(d.d) ?? 0 })),
        logins: ev.rows.map((x): LoginEvent => ({ id: Number(x.id), userId: x.user_id ?? undefined, username: x.username, at: x.at.toISOString(), ok: x.ok, source: x.source === 'unlock' ? 'unlock' : 'desktop', reason: x.reason ?? undefined })),
      };
    },

    async audit(actorId, limit = 100) {
      if (!(await adminOk(actorId))) throw new Error(FORBIDDEN_ERR);
      const n = Math.max(1, Math.min(500, Math.floor(limit) || 100));
      const r = await pool.query('SELECT * FROM gooma_audit ORDER BY at DESC, id DESC LIMIT $1', [n]);
      return r.rows.map((x): AuditEntry => ({ id: Number(x.id), actorId: x.actor_id ?? undefined, actor: x.actor, action: x.action, target: x.target ?? undefined, at: x.at.toISOString(), details: x.details ?? undefined }));
    },

    async setDisabled(actorId, userId, disabled) {
      if (!(await adminOk(actorId))) return NOPE;
      if (disabled && actorId === userId) return { ok: false, error: 'O‘zingizni o‘chira olmaysiz' };
      const t = (await pool.query<Row>('SELECT * FROM gooma_users WHERE id=$1', [userId])).rows[0];
      if (!t) return { ok: false, error: 'Foydalanuvchi topilmadi' };
      if (disabled && t.is_admin && !t.disabled && (await adminCount()) <= 1) return { ok: false, error: 'Oxirgi administratorni o‘chirib bo‘lmaydi' };
      await pool.query('UPDATE gooma_users SET disabled=$2 WHERE id=$1', [userId, disabled]);
      await audit(actorId, disabled ? 'user.block' : 'user.unblock', t.username);
      return { ok: true };
    },

    async setAdmin(actorId, userId, isAdmin) {
      if (!(await adminOk(actorId))) return NOPE;
      const t = (await pool.query<Row>('SELECT * FROM gooma_users WHERE id=$1', [userId])).rows[0];
      if (!t) return { ok: false, error: 'Foydalanuvchi topilmadi' };
      if (!isAdmin && t.is_admin && !t.disabled && (await adminCount()) <= 1) return { ok: false, error: 'Oxirgi administratorni olib bo‘lmaydi' };
      await pool.query('UPDATE gooma_users SET is_admin=$2 WHERE id=$1', [userId, isAdmin]);
      await audit(actorId, isAdmin ? 'user.admin_on' : 'user.admin_off', t.username);
      return { ok: true };
    },

    async unlock(actorId, userId) {
      if (!(await adminOk(actorId))) return NOPE;
      await pool.query('UPDATE gooma_users SET failed_attempts=0, locked_until=NULL WHERE id=$1', [userId]);
      await audit(actorId, 'user.unlock', await nameOf(userId));
      return { ok: true };
    },

    async resetPassword(actorId, userId, newPassword) {
      if (!(await adminOk(actorId))) return NOPE;
      const probs = passwordProblems(newPassword);
      if (probs.length) return { ok: false, error: probs.join('; ') };
      const salt = randomBytes(16), kekSalt = randomBytes(16);
      const [hash, kek] = await Promise.all([kdf(newPassword, salt), kdf(newPassword, kekSalt)]);
      const dek = randomBytes(32); // YANGI kalit — eski ma'lumotlar o'qilmaydi
      const w = wrap(kek, dek);
      dek.fill(0); kek.fill(0);
      const u = await pool.query<Row>(
        `UPDATE gooma_users SET pw_hash=$2, pw_salt=$3, kdf_params=$4, wrapped_dek=$5, dek_iv=$6, dek_tag=$7, failed_attempts=0, locked_until=NULL WHERE id=$1 RETURNING *`,
        [userId, hash, salt, JSON.stringify({ alg: 'scrypt', N: KDF.N, r: KDF.r, p: KDF.p, kekSalt: kekSalt.toString('base64') }), w.wrapped, w.iv, w.tag]);
      if (!u.rowCount) return { ok: false, error: 'Foydalanuvchi topilmadi' };
      await audit(actorId, 'user.reset_password', u.rows[0].username, 'Yangi shifrlash kaliti yaratildi');
      return { ok: true, user: pub(u.rows[0]) };
    },

    async deleteUser(actorId, userId) {
      if (!(await adminOk(actorId))) return NOPE;
      if (actorId === userId) return { ok: false, error: 'O‘zingizni o‘chira olmaysiz' };
      const t = (await pool.query<Row>('SELECT * FROM gooma_users WHERE id=$1', [userId])).rows[0];
      if (!t) return { ok: false, error: 'Foydalanuvchi topilmadi' };
      await pool.query('DELETE FROM gooma_users WHERE id=$1', [userId]);
      await audit(actorId, 'user.delete', t.username);
      return { ok: true };
    },

    close: () => pool.end(),
  };
  return api;
}
