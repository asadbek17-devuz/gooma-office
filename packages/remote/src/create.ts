// Telefondan yangi loyiha yaratish — XAVFSIZ qism: faqat nom + maqsad + jamoa preseti (+ ixtiyoriy GitHub URL).
// Yo'l HECH QACHON mijozdan olinmaydi: <home>/gooma-loyihalar/<slug>.
import path from 'node:path';

export type TeamPreset = 'small' | 'mid' | 'full';
export interface CreateRequest { name: string; goal: string; preset: TeamPreset; cloneUrl?: string }

const TRANSLIT: Record<string, string> = { 'ʻ': '', 'ʼ': '', '‘': '', '’': '', "'": '', '`': '' };
export function slugify(s: string): string {
  const t = [...s.toLowerCase()].map((ch) => TRANSLIT[ch] ?? ch).join('')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/g, '');
  return t || 'loyiha';
}

/** Faqat https://github.com/<owner>/<repo>[.git] — boshqa host, port, auth, query, flag yo'q. */
const GH = /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_][A-Za-z0-9._-]{0,99}?)(\.git)?\/?$/;
export function parseGithubUrl(u: unknown): string | null {
  if (typeof u !== 'string' || u.length > 200 || /[\s\x00-\x1f]/.test(u)) return null;
  const m = GH.exec(u); if (!m || m[2] === '.' || m[2] === '..' || m[2].endsWith('.git')) return null;
  return `https://github.com/${m[1]}/${m[2]}.git`;
}

/** Mijoz yuborgan so'rovni tekshiradi. `path` (yoki istalgan begona kalit) bo'lsa rad etadi. */
export function validateCreate(c: Record<string, unknown>): CreateRequest | { error: string } {
  const allowed = new Set(['type', 'name', 'goal', 'preset', 'cloneUrl']);
  for (const k of Object.keys(c)) if (!allowed.has(k)) return { error: k === 'path' ? 'Yo‘lni telefon belgilay olmaydi' : 'Noto‘g‘ri maydon' };
  if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > 80) return { error: 'Nom noto‘g‘ri' };
  if (c.goal !== undefined && (typeof c.goal !== 'string' || c.goal.length > 4000)) return { error: 'Tavsif noto‘g‘ri' };
  if (c.preset !== 'small' && c.preset !== 'mid' && c.preset !== 'full') return { error: 'Jamoa noto‘g‘ri' };
  let cloneUrl: string | undefined;
  if (c.cloneUrl !== undefined && c.cloneUrl !== '') { const u = parseGithubUrl(c.cloneUrl); if (!u) return { error: 'Faqat https://github.com/… manzili qabul qilinadi' }; cloneUrl = u; }
  return { name: c.name.trim(), goal: ((c.goal as string | undefined) ?? '').trim(), preset: c.preset, cloneUrl };
}

/** <home>/gooma-loyihalar/<slug>; mavjud bo'lsa -2, -3 ... */
export function pickProjectDir(home: string, name: string, exists: (p: string) => boolean): string {
  const base = path.join(home, 'gooma-loyihalar'); const s = slugify(name);
  let dir = path.join(base, s);
  for (let i = 2; exists(dir); i++) dir = path.join(base, `${s}-${i}`);
  return dir;
}
