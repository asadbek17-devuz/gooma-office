import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { SCHEMA_SQL } from './schema';

export const DEFAULT_URL = 'postgres://localhost:5432/gooma';

export async function migrate(pool: pg.Pool): Promise<void> {
  await pool.query(SCHEMA_SQL);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const pool = new pg.Pool({ connectionString: process.env.GOOMA_DATABASE_URL ?? DEFAULT_URL });
  migrate(pool).then(() => { console.log('migratsiya tayyor'); return pool.end(); });
}
