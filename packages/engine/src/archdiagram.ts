// Arxitektura sxemasi bo'limini docs/ARXITEKTURA.md ichida yangilab turadi (Claude chaqiruvisiz).
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { upsertSxema, type ArchModule } from '@gooma/shared';

export { archMermaid, layoutArch, upsertSxema, sxemaSection, SXEMA_START, SXEMA_END } from '@gooma/shared';
const DOC = 'docs/ARXITEKTURA.md';
const DEBOUNCE_MS = 30_000;

/** Fayl mavjud bo'lsa "## Sxema" bo'limini yozadi; o'zgarmagan bo'lsa tegmaydi. */
export async function writeSxema(projectPath: string, mods: ArchModule[]): Promise<boolean> {
  const file = join(projectPath, DOC);
  let md: string;
  try { md = await readFile(file, 'utf8'); } catch { return false; }
  const next = upsertSxema(md, mods);
  if (next === md) return false;
  await writeFile(file, next);
  return true;
}

const timers = new Map<string, NodeJS.Timeout>();
const latest = new Map<string, ArchModule[]>();
/** Progress/holat o'zgarganda chaqiriladi; 30 s da bir marta yozadi (oxirgi holat bilan). */
export function scheduleSxema(projectPath: string, mods: ArchModule[], delayMs = DEBOUNCE_MS): void {
  if (!mods.length) return;
  latest.set(projectPath, mods.map((m) => ({ ...m })));
  if (timers.has(projectPath)) return;
  const t = setTimeout(() => { timers.delete(projectPath); const m = latest.get(projectPath); if (m) void writeSxema(projectPath, m).catch(() => {}); }, delayMs);
  t.unref?.();
  timers.set(projectPath, t);
}
export function cancelSxema(projectPath: string): void { const t = timers.get(projectPath); if (t) clearTimeout(t); timers.delete(projectPath); latest.delete(projectPath); }
