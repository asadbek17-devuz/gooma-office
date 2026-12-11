import { LOGO_OO_PATH } from '@gooma/shared';

export function Logo() {
  return (
    <div className="logo" aria-label="gooma">
      <span>g</span>
      <svg viewBox="0 0 120 60" width="34" height="17"><path d={LOGO_OO_PATH} fill="none" stroke="#FF5A1F" strokeWidth="11" strokeLinejoin="round" /></svg>
      <span>ma</span>
    </div>
  );
}
