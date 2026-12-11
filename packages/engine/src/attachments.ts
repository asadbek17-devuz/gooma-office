import { mkdir, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

/** Chat uchun rasm biriktirish: <loyiha>/.gooma/attachments/ ga xavfsiz saqlash. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const ATTACH_DIR = '.gooma/attachments';
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

const sniff = (b: Buffer, mime: string): boolean => {
  if (mime === 'image/png') return b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG';
  if (mime === 'image/jpeg') return b.length > 3 && b[0] === 0xff && b[1] === 0xd8;
  if (mime === 'image/gif') return b.toString('latin1', 0, 3) === 'GIF';
  if (mime === 'image/webp') return b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP';
  return false;
};
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

export type SaveResult = { ok: true; rel: string } | { ok: false; error: string };

export async function saveAttachment(projectPath: string, req: { name: unknown; mime: unknown; dataBase64: unknown }, now = new Date()): Promise<SaveResult> {
  const { name, mime, dataBase64 } = req;
  if (typeof mime !== 'string' || !EXT[mime]) return { ok: false, error: 'Faqat rasm (PNG, JPEG, GIF, WebP) biriktirish mumkin.' };
  if (typeof name !== 'string' || !name || name.length > 200 || /[\\/\0]|\.\./.test(name)) return { ok: false, error: 'Fayl nomi noto‘g‘ri.' };
  if (typeof dataBase64 !== 'string' || !dataBase64) return { ok: false, error: 'Rasm ma’lumoti bo‘sh.' };
  if (dataBase64.length > Math.ceil(MAX_ATTACHMENT_BYTES * 4 / 3) + 8) return { ok: false, error: 'Rasm juda katta (eng ko‘pi 10 MB).' };
  const buf = Buffer.from(dataBase64, 'base64');
  if (buf.length > MAX_ATTACHMENT_BYTES) return { ok: false, error: 'Rasm juda katta (eng ko‘pi 10 MB).' };
  if (!sniff(buf, mime)) return { ok: false, error: 'Fayl rasm emas yoki buzilgan.' };
  const stem = name.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'rasm';
  const file = `${stamp(now)}-${randomBytes(3).toString('hex')}-${stem}.${EXT[mime]}`;
  const dir = path.resolve(projectPath, ATTACH_DIR);
  const full = path.resolve(dir, file);
  if (path.dirname(full) !== dir) return { ok: false, error: 'Fayl nomi noto‘g‘ri.' };
  await mkdir(dir, { recursive: true });
  await writeFile(full, buf);
  return { ok: true, rel: `${ATTACH_DIR}/${file}` };
}
