// Vazifaga rasm biriktirish: telefonda kichraytirish (canvas) va base64 ga aylantirish.
export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_SIDE = 1600;
export const JPEG_QUALITY = 0.82;
/** Kichik PNG (skrinshot) o'zgarishsiz qoladi. */
export const KEEP_PNG_BYTES = 1024 * 1024;

export interface PreparedImage { ext: 'jpg' | 'png'; base64: string; bytes: number }
export class ImageError extends Error {}

/** Platforma qismi: rasm o'lchamini o'qish va qayta kodlash (testda almashtiriladi). */
export interface ImageIO {
  size(file: Blob): Promise<{ w: number; h: number }>;
  bytes(file: Blob): Promise<Uint8Array>;
  encodeJpeg(file: Blob, w: number, h: number, quality: number): Promise<Uint8Array>;
}

export function fitSize(w: number, h: number, max = MAX_SIDE): { w: number; h: number } {
  const longest = Math.max(w, h);
  if (longest <= max) return { w, h };
  const k = max / longest;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function prepareImage(file: Blob & { name?: string }, io: ImageIO = browserIO): Promise<PreparedImage> {
  if (!/^image\//.test(file.type) && file.type !== '') throw new ImageError('Faqat rasm biriktirish mumkin.');
  let dim: { w: number; h: number };
  try { dim = await io.size(file); } catch { throw new ImageError(`“${file.name ?? 'rasm'}” ni ochib bo‘lmadi. Boshqa rasm tanlang.`); }
  const fit = fitSize(dim.w, dim.h);
  const resized = fit.w !== dim.w || fit.h !== dim.h;
  let out: PreparedImage;
  if (file.type === 'image/png' && !resized && file.size <= KEEP_PNG_BYTES) {
    const b = await io.bytes(file); out = { ext: 'png', base64: toBase64(b), bytes: b.length };
  } else {
    let b: Uint8Array;
    try { b = await io.encodeJpeg(file, fit.w, fit.h, JPEG_QUALITY); } catch { throw new ImageError(`“${file.name ?? 'rasm'}” ni siqib bo‘lmadi.`); }
    out = { ext: 'jpg', base64: toBase64(b), bytes: b.length };
  }
  if (out.bytes > MAX_IMAGE_BYTES) throw new ImageError(`Rasm siqilgandan keyin ham 4 MB dan katta (${(out.bytes / 1048576).toFixed(1)} MB). Kichikroq rasm tanlang.`);
  return out;
}

export const browserIO: ImageIO = {
  async size(file) { const bm = await createImageBitmap(file); const r = { w: bm.width, h: bm.height }; bm.close?.(); return r; },
  async bytes(file) { return new Uint8Array(await file.arrayBuffer()); },
  async encodeJpeg(file, w, h, q) {
    const bm = await createImageBitmap(file);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); if (!ctx) throw new Error('canvas');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); // shaffof PNG -> oq fon
    ctx.drawImage(bm, 0, 0, w, h); bm.close?.();
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    if (!blob) throw new Error('toBlob');
    return new Uint8Array(await blob.arrayBuffer());
  },
};
