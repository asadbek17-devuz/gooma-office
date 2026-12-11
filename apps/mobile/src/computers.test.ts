import { describe, expect, it } from 'vitest';
import { ACTIVE_KEY, LIST_KEY, getActive, lastSeenText, loadComputers, removeComputer, renameComputer, saveComputers, setActive, upsert } from './computers';

const mem = (init: Record<string, string> = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }; };
const S1 = 'a'.repeat(64), S2 = 'b'.repeat(64);

describe('kompyuterlar ro‘yxati', () => {
  it('eski yagona yozuvni (native host bilan) ko‘chiradi', () => {
    const st = mem({ 'gooma.secret': S1, 'gooma.host': '192.168.1.5:47321' });
    const l = loadComputers(st);
    expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ host: '192.168.1.5:47321', secret: S1 });
    expect(st.getItem('gooma.secret')).toBeNull(); expect(st.getItem('gooma.host')).toBeNull();
    expect(JSON.parse(st.m.get(LIST_KEY)!)).toHaveLength(1);
    expect(loadComputers(st)).toHaveLength(1); // qayta chaqirilsa ko‘paymaydi
  });
  it('PWA: host yo‘q bo‘lsa sahifa hostidan foydalanadi', () => {
    expect(loadComputers(mem({ 'gooma.secret': S1 }), '10.0.0.2:47321')[0].host).toBe('10.0.0.2:47321');
  });
  it('yaroqsiz yozuvlarni tashlab yuboradi', () => {
    expect(loadComputers(mem({ [LIST_KEY]: JSON.stringify([{ host: 'x', secret: 'bad' }, null]) }))).toEqual([]);
    expect(loadComputers(mem({ [LIST_KEY]: '{broken' }))).toEqual([]);
  });
  it('bir nechta kompyuter: qo‘shish, host bo‘yicha yangilash, nom saqlanishi', () => {
    let l = upsert([], { host: 'a:1', secret: S1, label: 'PC-A' });
    l = upsert(l, { host: 'b:1', secret: S2, label: 'PC-B' });
    expect(l.map((c) => c.label)).toEqual(['PC-A', 'PC-B']);
    l = renameComputer(l, l[0].id, 'Ish kompyuteri');
    l = upsert(l, { host: 'a:1', secret: S2, label: 'server-nomi', lastSeen: 5 }); // kalit yangilandi, nom o‘zgarmaydi
    expect(l).toHaveLength(2); expect(l[0]).toMatchObject({ label: 'Ish kompyuteri', secret: S2, lastSeen: 5 });
  });
  it('o‘chirish, saqlash va faol kompyuter', () => {
    const st = mem(); let l = upsert(upsert([], { host: 'a:1', secret: S1 }), { host: 'b:1', secret: S2 });
    saveComputers(st, l); setActive(st, l[1].id);
    expect(getActive(st)).toBe(l[1].id); expect(loadComputers(st)).toHaveLength(2);
    l = removeComputer(l, l[1].id); expect(l.map((c) => c.host)).toEqual(['a:1']);
    setActive(st, null); expect(st.getItem(ACTIVE_KEY)).toBeNull();
  });
  it('oxirgi ko‘rilgan vaqt matni', () => {
    expect(lastSeenText(undefined)).toBe('hali ulanmagan');
    expect(lastSeenText(1000, 1000 + 5 * 60000)).toBe('5 daq oldin');
    expect(lastSeenText(0 + 1, 1 + 3 * 3600000)).toBe('3 soat oldin');
  });
});
