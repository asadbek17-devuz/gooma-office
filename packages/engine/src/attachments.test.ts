import { describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { saveAttachment, MAX_ATTACHMENT_BYTES } from './attachments.js';

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const mk = () => mkdtempSync(path.join(tmpdir(), 'gooma-att-'));

describe('saveAttachment', () => {
  it('rasmni .gooma/attachments ga saqlaydi', async () => {
    const d = mk();
    const r = await saveAttachment(d, { name: 'Skrin shot.png', mime: 'image/png', dataBase64: png.toString('base64') });
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.rel).toMatch(/^\.gooma\/attachments\/\d{8}-\d{6}-[0-9a-f]{6}-Skrin-shot\.png$/); expect(existsSync(path.join(d, r.rel))).toBe(true); }
  });
  it('rasm bo‘lmagan mime / ichki mazmunni rad etadi', async () => {
    const d = mk();
    expect((await saveAttachment(d, { name: 'a.txt', mime: 'text/plain', dataBase64: 'aGk=' })).ok).toBe(false);
    expect((await saveAttachment(d, { name: 'a.svg', mime: 'image/svg+xml', dataBase64: 'aGk=' })).ok).toBe(false);
    expect((await saveAttachment(d, { name: 'a.png', mime: 'image/png', dataBase64: Buffer.from('not an image at all').toString('base64') })).ok).toBe(false);
    expect(existsSync(path.join(d, '.gooma'))).toBe(false);
  });
  it('katta hajmni rad etadi', async () => {
    const big = Buffer.concat([png, Buffer.alloc(MAX_ATTACHMENT_BYTES)]);
    const r = await saveAttachment(mk(), { name: 'a.png', mime: 'image/png', dataBase64: big.toString('base64') });
    expect(r.ok).toBe(false);
  });
  it('yo‘l chiqib ketishini (path traversal) rad etadi', async () => {
    const d = mk();
    for (const name of ['../../etc/passwd.png', '..\\x.png', 'a/b.png', '/abs.png', 'a\0.png']) expect((await saveAttachment(d, { name, mime: 'image/png', dataBase64: png.toString('base64') })).ok).toBe(false);
    expect(readdirSync(d)).toEqual([]);
  });
});
