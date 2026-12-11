import jsQR from 'jsqr';

export const QR_NOT_FOUND = 'QR topilmadi — yaqinroq va aniqroq rasmga oling.';

/** Toza funksiya: RGBA piksellardan QR matnini o'qiydi (yo'q bo'lsa null). */
export function decodeFromImageData(d: { data: Uint8ClampedArray; width: number; height: number }): string | null {
  const r = jsQR(d.data, d.width, d.height, { inversionAttempts: 'attemptBoth' });
  return r?.data || null;
}

const rotate = (d: ImageData, ctx: CanvasRenderingContext2D, cv: HTMLCanvasElement): ImageData => {
  const t = document.createElement('canvas'); t.width = d.height; t.height = d.width;
  const tc = t.getContext('2d')!; tc.translate(t.width, 0); tc.rotate(Math.PI / 2); tc.drawImage(cv, 0, 0);
  void ctx; return tc.getImageData(0, 0, t.width, t.height);
};

/** Rasm faylidan QR o'qiydi: bir necha o'lcham (kichraytirilgan) va burilishlarda urinadi. */
export async function decodeQrFromFile(file: File): Promise<string | null> {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return null;
  try {
    for (const max of [1000, 1600, 600, 2400]) {
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
      const ctx = cv.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
      let d = ctx.getImageData(0, 0, cv.width, cv.height);
      const v = decodeFromImageData(d); if (v) return v;
      // burilgan rasm (jsQR odatda burilishga chidamli, lekin EXIF/perspektiva uchun zaxira)
      d = rotate(d, ctx, cv); const w = decodeFromImageData(d); if (w) return w;
    }
    return null;
  } finally { bmp.close?.(); }
}
