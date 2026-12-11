export function relTime(iso?: string): string {
  if (!iso) return 'hali kirmagan';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 45) return 'hozir';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} daqiqa oldin`;
  if (s < 86400) return `${Math.round(s / 3600)} soat oldin`;
  return `${Math.round(s / 86400)} kun oldin`;
}
export const clock = (iso: string) => new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
export const dateOnly = (iso: string) => new Date(iso).toLocaleDateString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric' });
export const shortDay = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7);
export const fmtNum = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + ' mln' : n >= 1e4 ? Math.round(n / 1e3) + ' ming' : n >= 1e3 ? (n / 1e3).toFixed(1) + ' ming' : String(Math.round(n)));

export function deviceName(ua: string): string {
  if (!ua) return 'Noma‘lum qurilma';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ') || 'Noma‘lum qurilma';
}

export const REASON: Record<string, string> = {
  ok: 'Muvaffaqiyatli', wrong_password: 'Parol noto‘g‘ri', locked: 'Juda ko‘p urinish — bloklangan',
  disabled: 'Hisob o‘chirilgan', unknown_user: 'Bunday login yo‘q',
};
export const ACTION: Record<string, string> = {
  'user.create': 'Foydalanuvchi yaratildi', 'user.block': 'Foydalanuvchi bloklandi', 'user.unblock': 'Blokdan chiqarildi', 'user.unlock': 'Urinishlar bloki olib tashlandi',
  'user.admin_on': 'Admin qilindi', 'user.admin_off': 'Adminlik olib tashlandi', 'user.reset_password': 'Parol tiklandi', 'user.delete': 'Foydalanuvchi o‘chirildi',
};
export const PHASE: Record<string, string> = { planning: 'Rejalashtirish', building: 'Qurilmoqda', testing: 'Sinov', done: 'Tugagan' };
export const PSTATUS: Record<string, string> = { running: 'Ishlayapti', paused: 'To‘xtatilgan', done: 'Tugagan' };
