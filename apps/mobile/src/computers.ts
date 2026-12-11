// Telefon bir nechta kompyuterni eslab qoladi: har biri {label, host, secret}. Bitta QR — doimiy kirish.
export type Computer = { id: string; label: string; host: string; secret: string; lastSeen?: number; custom?: boolean; lastTunnelUrl?: string; manualUrl?: string };
type St = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const LIST_KEY = 'gooma.computers';
export const ACTIVE_KEY = 'gooma.active';
const OLD_KEY = 'gooma.secret';
const OLD_HOST = 'gooma.host';

const valid = (c: unknown): c is Computer => !!c && typeof c === 'object' && typeof (c as Computer).host === 'string' && /^[0-9a-f]{64}$/i.test((c as Computer).secret ?? '');

/** Ro'yxatni o'qiydi; eski yagona yozuv (gooma.secret + gooma.host) bo'lsa ro'yxatga ko'chiradi. */
export function loadComputers(st: St, fallbackHost?: string | null): Computer[] {
  let list: Computer[] = [];
  try { const raw = st.getItem(LIST_KEY); if (raw) list = (JSON.parse(raw) as unknown[]).filter(valid); } catch { list = []; }
  const oldSecret = st.getItem(OLD_KEY);
  if (oldSecret) {
    const host = st.getItem(OLD_HOST) || fallbackHost;
    if (host && /^[0-9a-f]{64}$/i.test(oldSecret) && !list.some((c) => c.host === host)) list = upsert(list, { host, secret: oldSecret.toLowerCase() });
    st.removeItem(OLD_KEY); st.removeItem(OLD_HOST);
    saveComputers(st, list);
  }
  return list;
}
export function saveComputers(st: St, list: Computer[]) { st.setItem(LIST_KEY, JSON.stringify(list)); }

/** host bo'yicha qo'shadi yoki yangilaydi (kalit almashgan bo'lsa ham). Qo'lda yozilgan nom saqlanadi. */
export function upsert(list: Computer[], p: { id?: string; host: string; secret: string; label?: string; lastSeen?: number }): Computer[] {
  const i = list.findIndex((c) => c.host === p.host);
  if (i < 0) return [...list, { id: p.id ?? `${p.host}-${list.length}-${Math.random().toString(36).slice(2, 6)}`, label: p.label || p.host, host: p.host, secret: p.secret, lastSeen: p.lastSeen }];
  const c = list[i];
  const next = { ...c, secret: p.secret, lastSeen: p.lastSeen ?? c.lastSeen, label: c.custom ? c.label : p.label || c.label };
  return list.map((x, j) => (j === i ? next : x));
}
export const TUNNEL_URL = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;
/** Qo'lda kiritilgan tunnel manzilini tekshiradi (faqat trycloudflare https). */
export const parseTunnelInput = (s: string): string | null => { const m = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(s.trim()); return m && TUNNEL_URL.test(m[0]) ? m[0] : null; };
export const setTunnelFields = (list: Computer[], id: string, p: { lastTunnelUrl?: string; manualUrl?: string }): Computer[] => list.map((c) => (c.id === id ? { ...c, ...p } : c));
export const renameComputer = (list: Computer[], id: string, label: string): Computer[] => list.map((c) => (c.id === id && label.trim() ? { ...c, label: label.trim(), custom: true } : c));
export const removeComputer = (list: Computer[], id: string): Computer[] => list.filter((c) => c.id !== id);
export const getActive = (st: St) => st.getItem(ACTIVE_KEY);
export const setActive = (st: St, id: string | null) => (id ? st.setItem(ACTIVE_KEY, id) : st.removeItem(ACTIVE_KEY));

export function lastSeenText(ts?: number, now = Date.now()): string {
  if (!ts) return 'hali ulanmagan';
  const m = Math.max(0, Math.round((now - ts) / 60000));
  return m < 1 ? 'hozir' : m < 60 ? `${m} daq oldin` : m < 1440 ? `${Math.floor(m / 60)} soat oldin` : `${Math.floor(m / 1440)} kun oldin`;
}
