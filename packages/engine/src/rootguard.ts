import { existsSync } from 'node:fs';
import { mkdir as fsMkdir } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Loyiha ildiz papkasi qo'riqchisi. Foydalanuvchi papkani o'chirsa, gooma uni QAYTA YARATMASLIGI kerak:
 * ro'yxatdagi loyiha papkasi ichida mkdir faqat ildiz mavjud bo'lsa ishlaydi.
 */
const roots = new Map<string, { git: boolean }>();
export class RootMissingError extends Error { constructor(public root: string) { super(`Loyiha papkasi topilmadi: ${root}`); this.name = 'RootMissingError'; } }

export function registerRoot(root: string, git = false): void { roots.set(root, { git }); }
export function unregisterRoot(root: string): void { roots.delete(root); }

/** Ildiz mavjudmi (va ilgari .git bo'lgan bo'lsa, u ham)? */
export function rootOk(root: string): boolean {
  if (!existsSync(root)) return false;
  const r = roots.get(root);
  return !(r?.git && !existsSync(join(root, '.git')));
}
function rootOf(p: string): string | undefined {
  for (const r of roots.keys()) if (p === r || p.startsWith(r + '/')) return r;
  return undefined;
}
/** `p` ro'yxatdagi loyiha ichida bo'lsa, ildizi borligini tekshiradi; yo'q bo'lsa xato tashlaydi. */
export function assertRoot(p: string): void {
  const r = rootOf(p);
  if (r && !rootOk(r)) throw new RootMissingError(r);
}
/** mkdir -p, lekin loyiha ildizini hech qachon qayta yaratmaydi. */
export async function mkdir(dir: string, opts?: { recursive?: boolean }): Promise<void> {
  assertRoot(dir);
  await fsMkdir(dir, opts);
}
