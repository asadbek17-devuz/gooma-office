import { defineConfig } from 'vitest/config';

// Ichki baza (PGlite) rejimi sekinroq: vaqt limitlari kengroq.
const pglite = process.env.GOOMA_TEST_PGLITE === '1';
export default defineConfig({ test: { testTimeout: pglite ? 60_000 : 5_000, hookTimeout: pglite ? 120_000 : 10_000 } });
