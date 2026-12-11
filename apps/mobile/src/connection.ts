import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EngineCommand, OfficeEvent, Project } from '@gooma/shared';
import { Capacitor } from '@capacitor/core';
import { Link, type ConnState, type Route } from './link';
import { ACTIVE_KEY, setTunnelFields, parseTunnelInput, loadComputers, removeComputer, renameComputer, saveComputers, upsert, type Computer } from './computers';

export type { ConnState } from './link';
const HOSTED = /\.github\.io$/; // GitHub Pages nusxasi: kompyuterning o'zi emas, faqat ilova
const NATIVE = Capacitor.isNativePlatform();
/** Demo rejimi (?mock=office): haqiqiy ulanishsiz barcha ekranlarni ko'rsatish uchun. */
export const MOCK_OFFICE = typeof location !== 'undefined' && /[?&]mock=office/.test(location.search);

/** Juftlash havolasini (http://192.168.1.5:47321/#t=...) tahlil qiladi. */
export function parsePairing(input: string): { host: string; secret: string } | null {
  const s = input.trim();
  const t = s.match(/[#&?]t=([0-9a-f]{64})/i);
  if (!t) return null;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `http://${s}`);
    return u.host ? { host: u.host, secret: t[1].toLowerCase() } : null;
  } catch { return null; }
}

export type CInfo = { state: ConnState; failed: number; error: string | null; projects: Project[]; rotated?: boolean; route?: Route; created?: Project };
const blank: CInfo = { state: 'connecting', failed: 0, error: null, projects: [] };

/** Barcha juftlangan kompyuterlarga bir vaqtda ulanadi (har biriga bitta ulanish). */
export function useRemotes(onEvent: (cid: string, e: OfficeEvent) => void, onReady: (cid: string, hist: OfficeEvent[]) => void) {
  const [computers, setComputers] = useState<Computer[]>(() => (MOCK_OFFICE ? [] : loadComputers(localStorage, NATIVE ? null : location.host)));
  const [direct, setDirect] = useState<{ host: string; secret: string } | null>(null);
  const [pending, setPending] = useState<Computer | null>(null);
  const [info, setInfo] = useState<Record<string, CInfo>>({});
  const [pairError, setPairError] = useState<string | null>(null);
  const links = useRef(new Map<string, { sig: string; link: Link }>());
  const cb = useRef({ onEvent, onReady }); cb.current = { onEvent, onReady };

  // PWA: sahifa hash'idagi sir (QR dan kelgan) — muvaffaqiyatli qo'l siqishdan keyingina saqlanadi
  useEffect(() => {
    if (NATIVE || MOCK_OFFICE) return;
    const m = location.hash.match(/t=([0-9a-f]{64})/i);
    if (m) { setPending({ id: `p-${Date.now()}`, label: location.host, host: location.host, secret: m[1].toLowerCase() }); setDirect({ host: location.host, secret: m[1].toLowerCase() }); history.replaceState(null, '', location.pathname); }
  }, []);

  const all = useMemo(() => {
    if (!pending) return computers;
    const i = computers.findIndex((c) => c.host === pending.host);
    return i < 0 ? [...computers, pending] : computers.map((c, j) => (j === i ? { ...c, secret: pending.secret } : c));
  }, [computers, pending]);

  const patch = useCallback((id: string, p: Partial<CInfo>) => setInfo((m) => ({ ...m, [id]: { ...(m[id] ?? blank), ...p } })), []);
  const persist = useCallback((fn: (l: Computer[]) => Computer[]) => setComputers((l) => { const n = fn(l); saveComputers(localStorage, n); return n; }), []);

  useEffect(() => {
    if (MOCK_OFFICE) return;
    const want = new Map(all.map((c) => [c.id, c]));
    for (const [id, e] of links.current) { const c = want.get(id); if (!c || e.sig !== `${c.host}|${c.secret}|${c.manualUrl ?? ''}`) { e.link.stop(); links.current.delete(id); } }
    for (const c of all) {
      if (links.current.has(c.id)) continue;
      const link = new Link(c, {
        onState: (state, failed, error) => patch(c.id, { state, failed, error, rotated: error === 'Kompyuter kalitni yangiladi — QR ni qayta skanerlang.' }),
        onReady: (projects, hist, name) => {
          patch(c.id, { projects }); cb.current.onReady(c.id, hist);
          persist((l) => upsert(l, { id: c.id, host: c.host, secret: c.secret, label: name, lastSeen: Date.now() }));
          setPending((p) => (p && p.host === c.host ? null : p));
        },
        onProjects: (projects) => patch(c.id, { projects }),
        onRoute: (route, url) => { patch(c.id, { route }); if (route === 'tunnel') persist((l) => setTunnelFields(l, c.id, { lastTunnelUrl: url })); },
        onCreated: (created) => patch(c.id, { created }),
        onEvent: (e) => cb.current.onEvent(c.id, e),
        onRejected: () => { if (c.id.startsWith('p-')) { setPending(null); setPairError('Havola eskirgan yoki noto‘g‘ri. Kompyuterdagi yangi QR kodni skanerlang.'); } },
        onClosedOnline: () => persist((l) => l.map((x) => (x.id === c.id ? { ...x, lastSeen: Date.now() } : x))),
      }, !NATIVE && location.protocol === 'https:' && c.host === location.host && !HOSTED.test(location.host));
      links.current.set(c.id, { sig: `${c.host}|${c.secret}|${c.manualUrl ?? ''}`, link });
      link.start();
    }
  }, [all, patch, persist]);

  // Wi‑Fi qaytganda yoki ilova ochilganda darhol qayta ulanish
  useEffect(() => {
    if (MOCK_OFFICE) return;
    const kick = () => { if (!document.hidden) links.current.forEach((e) => e.link.kick()); };
    window.addEventListener('online', kick); document.addEventListener('visibilitychange', kick); window.addEventListener('pageshow', kick);
    return () => { window.removeEventListener('online', kick); document.removeEventListener('visibilitychange', kick); window.removeEventListener('pageshow', kick); };
  }, []);
  useEffect(() => () => { links.current.forEach((e) => e.link.stop()); links.current.clear(); }, []);

  /** Havola bo'yicha juftlash (har qanday kompyuter, bitta ilova ichida). */
  const pair = (input: string): boolean => {
    const p = parsePairing(input);
    if (!p) { setPairError('Havola noto‘g‘ri. Kompyuterdagi juftlash havolasini kiriting.'); return false; }
    setPairError(null);
    const ex = computers.find((c) => c.host === p.host);
    setPending({ id: ex?.id ?? `p-${Date.now()}`, label: ex?.label ?? p.host, host: p.host, secret: p.secret });
    return true;
  };
  const send = (cid: string, cmd: EngineCommand) => { links.current.get(cid)?.link.send(cmd); };
  const create = (cid: string, req: { name: string; goal: string; preset: 'small' | 'mid' | 'full'; cloneUrl?: string }) => links.current.get(cid)?.link.create(req) ?? false;
  const setManual = (id: string, raw: string) => { const u = parseTunnelInput(raw); if (raw.trim() && !u) return false; persist((l) => setTunnelFields(l, id, { manualUrl: u ?? undefined })); return true; };
  const retry = (cid?: string) => links.current.forEach((e, id) => { if (!cid || id === cid) { e.link.kick(); } });
  const rename = (id: string, label: string) => persist((l) => renameComputer(l, id, label));
  const remove = (id: string) => { links.current.get(id)?.link.stop(); links.current.delete(id); persist((l) => removeComputer(l, id)); setInfo((m) => { const n = { ...m }; delete n[id]; return n; }); localStorage.removeItem(ACTIVE_KEY); };
  const mock = (list: Computer[], inf: Record<string, CInfo>) => { setComputers(list); setInfo(inf); };

  return { direct, dismissDirect: () => setDirect(null), computers: all, info, pair, pairError, setPairError, send, create, setManual, clearCreated: (cid: string) => patch(cid, { created: undefined }), retry, rename, remove, mock };
}
