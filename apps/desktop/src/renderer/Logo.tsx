import { BRAND_ORANGE, LOGO_OO_PATH } from '@gooma/shared';

// "g" + cheksizlik "oo" + "ma". Ilmoqlar harf balandligiga (x-height) mos, chiziq qalinligi harflarnikidek.
export function Logo({ size = 28, color = '#fff' }: { size?: number; color?: string }) {
  const h = size * 0.66;
  return (
    <span className="logo" style={{ fontSize: size, color }} aria-label="gooma" role="img">
      <span aria-hidden>g</span>
      <svg viewBox="0 0 120 60" style={{ height: h, width: h * 2, margin: `${size * 0.12}px ${size * 0.01}px 0` }} aria-hidden>
        <path d={LOGO_OO_PATH} fill="none" stroke={BRAND_ORANGE} strokeWidth="11" strokeLinejoin="round" />
      </svg>
      <span aria-hidden>ma</span>
    </span>
  );
}
