import { describe, expect, it } from 'vitest';
import QRCode from 'qrcode';
import { decodeFromImageData } from './qrImage';

function render(text: string, scale: number, invert = false) {
  const q = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = q.modules.size, quiet = 4, w = (n + quiet * 2) * scale;
  const data = new Uint8ClampedArray(w * w * 4);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const mx = Math.floor(x / scale) - quiet, my = Math.floor(y / scale) - quiet;
    const dark = mx >= 0 && my >= 0 && mx < n && my < n && q.modules.get(my, mx) === 1;
    const v = dark !== invert ? 0 : 255, i = (y * w + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  return { data, width: w, height: w };
}

describe('decodeFromImageData', () => {
  const link = `http://192.168.1.5:47321/#t=${'ab'.repeat(32)}`;
  it('QR ni o‘qiydi', () => { expect(decodeFromImageData(render(link, 4))).toBe(link); });
  it('kichik masshtabda ham', () => { expect(decodeFromImageData(render(link, 2))).toBe(link); });
  it('teskari ranglarda', () => { expect(decodeFromImageData(render(link, 4, true))).toBe(link); });
  it('QR yo‘q bo‘lsa null', () => { expect(decodeFromImageData({ data: new Uint8ClampedArray(100 * 100 * 4).fill(255), width: 100, height: 100 })).toBeNull(); });
});
