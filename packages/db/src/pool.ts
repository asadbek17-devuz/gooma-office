import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';

/** pg.Pool'ning kodimiz ishlatadigan qismi — PostgreSQL ham, ichki baza (PGlite) ham shuni bajaradi. */
export interface QueryResult<R = any> { rows: R[]; rowCount: number | null }
export interface SqlClient { query<R = any>(text: string, params?: unknown[]): Promise<QueryResult<R>>; release(): void }
export interface SqlPool {
  readonly kind: 'pg' | 'pglite';
  /** Ko'rsatish uchun: "localhost:5432/gooma" yoki katalog. */
  readonly label: string;
  query<R = any>(text: string, params?: unknown[]): Promise<QueryResult<R>>;
  connect(): Promise<SqlClient>;
  end(): Promise<void>;
}

export const PGLITE_PREFIX = 'pglite:';
export const isPgliteUrl = (u: string) => u.startsWith(PGLITE_PREFIX);

// ───── PostgreSQL ─────
export function createPgPool(url: string, max?: number): SqlPool {
  const p = new pg.Pool({ connectionString: url, max });
  let label = url;
  try { const u = new URL(url); label = `${u.hostname}${u.port ? ':' + u.port : ''}${u.pathname}`; } catch { /* ignore */ }
  return {
    kind: 'pg', label,
    query: (t, params) => p.query(t, params as any[]) as Promise<QueryResult>,
    connect: async () => p.connect() as unknown as SqlClient,
    end: () => p.end(),
  };
}

/** Tez tekshiruv: PostgreSQL ga ulanib bo'ladimi (kutish ≤ ms). */
export async function probePostgres(url: string, ms = 1500): Promise<{ ok: boolean; error?: string }> {
  const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: ms });
  c.on('error', () => {});
  try {
    await Promise.race([c.connect(), new Promise((_, rej) => setTimeout(() => rej(new Error('vaqt tugadi')), ms + 200).unref())]);
    await c.query('SELECT 1');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: errMessage(e) };
  } finally { c.end().catch(() => {}); }
}

/** AggregateError (ECONNREFUSED) kabi xatolarni o'qiladigan matnga aylantiradi. */
export function errMessage(e: unknown): string {
  const x = e as { message?: string; code?: string; errors?: unknown[] } | undefined;
  if (x?.errors?.length) return [...new Set(x.errors.map((s) => errMessage(s)))].join('; ');
  const m = x?.message || String(e);
  return x?.code && !m.includes(x.code) ? `${x.code} ${m}` : m;
}

// ───── PGlite (ichki baza) ─────
interface Shared { db: PGlite; refs: number; ready: Promise<unknown> }
const registry = new Map<string, Shared>();

// pg bilan bir xil turlar: int8/numeric — satr, bytea — Buffer.
const parsers = {
  20: (v: string) => v,
  1700: (v: string) => v,
  17: (v: string) => Buffer.from(v.startsWith('\\x') ? v.slice(2) : v, 'hex'),
};

/** `pglite:memory` yoki `pglite:<katalog>`. Bir xil manzil jarayon ichida bitta nusxani bo'lishadi (hisoblagich bilan). */
export function createPglitePool(url: string): SqlPool {
  const where = url.slice(PGLITE_PREFIX.length);
  const key = where || 'memory';
  let sh = registry.get(key);
  if (!sh) {
    const db = new PGlite(key === 'memory' ? undefined : key, { parsers } as any);
    sh = { db, refs: 0, ready: db.waitReady };
    registry.set(key, sh);
  }
  sh.refs++;
  const shared = sh;
  let ended = false;
  // PGlite so'rovlarni ichki navbatda ketma-ket bajaradi; ko'p buyruqli (parametrsiz) matn uchun exec ishlatiladi.
  const query = async (text: string, params?: unknown[]): Promise<QueryResult> => {
    await shared.ready;
    if (!params || params.length === 0) {
      const rs = await shared.db.exec(text);
      const last = rs[rs.length - 1];
      return { rows: (last?.rows ?? []) as any[], rowCount: last ? (last.rows.length || last.affectedRows || 0) : 0 };
    }
    const r = await shared.db.query(text, params as any[]);
    return { rows: r.rows as any[], rowCount: r.rows.length || r.affectedRows || 0 };
  };
  return {
    kind: 'pglite', label: key === 'memory' ? 'xotira' : key,
    query,
    connect: async () => ({ query, release() {} }),
    async end() {
      if (ended) return; ended = true;
      if (--shared.refs <= 0) { registry.delete(key); await shared.db.close().catch(() => {}); }
    },
  };
}

/** URL bo'yicha tegishli pool. GOOMA_TEST_PGLITE=1 bo'lsa postgres URL lar ham xotiradagi PGlite ga yo'naltiriladi (testlar uchun). */
export function createPool(url: string, max?: number): SqlPool {
  if (process.env.GOOMA_TEST_PGLITE === '1' && !isPgliteUrl(url)) url = PGLITE_PREFIX + 'memory';
  return isPgliteUrl(url) ? createPglitePool(url) : createPgPool(url, max);
}
