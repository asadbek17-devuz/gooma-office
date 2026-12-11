import { useEffect, useRef, useState } from 'react';
import type { EngineCommand, OfficeEvent, Project } from '@gooma/shared';
// Yagona kriptografiya manbasi: server bilan bir xil modul (crypto.subtle kerak emas — iOS http:// da ishlaydi)
import { Channel, authProof, b64, deriveKeys, fromHex, randomBytes, unb64, SECRET_BYTES } from '../../../packages/remote/src/crypto';

import { Capacitor } from '@capacitor/core';

const KEY = 'gooma.secret';
const HOST_KEY = 'gooma.host';
/** APK ichida (Capacitor) fayllar mahalliy; kompyuter manzili juftlashda saqlanadi. Brauzerda — sahifa servisi hosti. */
const NATIVE = Capacitor.isNativePlatform();
const getHost = () => (NATIVE ? localStorage.getItem(HOST_KEY) : location.host);

/** Juftlash havolasini (http://192.168.1.5:8787/#t=...) tahlil qiladi. */
export function parsePairing(input: string): { host: string; secret: string } | null {
  const s = input.trim();
  const t = s.match(/[#&?]t=([0-9a-f]{64})/i);
  if (!t) return null;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `http://${s}`);
    return u.host ? { host: u.host, secret: t[1].toLowerCase() } : null;
  } catch { return null; }
}
let pending: string | null = null; // juftlashdan kelgan, hali tasdiqlanmagan sir (localStorage'ga yozilmaydi)

/** URL hash'dagi sirni o'qiydi (serverga yuborilmaydi) va manzil satridan olib tashlaydi. */
function readSecret(): string | null {
  const m = location.hash.match(/t=([0-9a-f]{64})/i);
  if (!NATIVE && m) { pending = m[1].toLowerCase(); history.replaceState(null, '', location.pathname); }
  return pending ?? localStorage.getItem(KEY);
}
export function forgetDevice() { pending = null; localStorage.removeItem(KEY); }

export function useRemote(onEvent: (e: OfficeEvent) => void, onReady: (hist: OfficeEvent[]) => void) {
  const [online, setOnline] = useState(false);
  const [secure, setSecure] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  const [unpaired, setUnpaired] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const chRef = useRef<Channel | null>(null);
  const stopRef = useRef<() => void>(() => {});
  const cb = useRef({ onEvent, onReady });
  cb.current = { onEvent, onReady };

  useEffect(() => {
    const hex = readSecret();
    const secret = hex ? fromHex(hex) : null;
    if (!secret || secret.length !== SECRET_BYTES || !getHost()) { setUnpaired(true); if (!NATIVE) setError('Qurilma juftlanmagan. Kompyuterdagi QR kodni skanerlang.'); return; }
    setUnpaired(false);
    let stop = false, tries = 0, timer: ReturnType<typeof setTimeout>;
    const connect = () => {
      const ws = new WebSocket(`${!NATIVE && location.protocol === 'https:' ? 'wss' : 'ws'}://${getHost()}/ws`);
      wsRef.current = ws;
      let ch: Channel | null = null, sn: Uint8Array | null = null;
      ws.onmessage = (m) => {
        const data = String(m.data);
        if (!ch) {
          try {
            const d = JSON.parse(data);
            if (d.t !== 'challenge' || sn) throw new Error('bad');
            sn = unb64(d.n);
            const cn = randomBytes(32);
            const k = deriveKeys(secret, sn, cn);
            ch = new Channel(k.c2s, k.s2c);
            ws.send(JSON.stringify({ t: 'auth', cn: b64(cn), proof: b64(authProof(secret, sn, cn)) }));
          } catch { ws.close(); }
          return;
        }
        const d = ch.open(data) as { t?: string; [k: string]: any } | null;
        if (!d || typeof d !== 'object') { ws.close(); return; } // buzilgan yoki takror kadr
        if (d.t === 'ready') {
          chRef.current = ch; tries = 0; setOnline(true); setSecure(true); setError(null); setProjects(d.projects);
          localStorage.setItem(KEY, hex!); pending = null; // faqat muvaffaqiyatli juftlashdan keyin saqlanadi
          cb.current.onReady(d.history);
        }
        else if (d.t === 'projects') setProjects(d.projects);
        else if (d.t === 'event') cb.current.onEvent(d.event);
        else if (d.t === 'error') setError(d.message);
      };
      ws.onclose = (ev) => {
        chRef.current = null; setOnline(false); setSecure(false);
        if (stop) return;
        if (ev.code === 4401) { setError('Juftlash kaliti noto‘g‘ri. QR kodni qayta skanerlang.'); forgetDevice(); setUnpaired(true); return; }
        timer = setTimeout(connect, Math.min(15000, 500 * 2 ** tries++));
      };
    };
    connect();
    stopRef.current = () => { stop = true; clearTimeout(timer); wsRef.current?.close(); };
    return () => stopRef.current();
  }, [rev]);

  /** Havola bo'yicha juftlash: host darhol saqlanadi, sir esa faqat muvaffaqiyatli qo'l siqishdan keyin. */
  const pair = (input: string) => {
    const p = parsePairing(input);
    if (!p) { setError('Havola noto‘g‘ri. Kompyuterdagi juftlash havolasini kiriting.'); return false; }
    localStorage.setItem(HOST_KEY, p.host); pending = p.secret; setError(null); setRev((r) => r + 1); return true;
  };
  const send = (cmd: EngineCommand) => {
    const ws = wsRef.current, ch = chRef.current;
    if (ws?.readyState === 1 && ch) ws.send(ch.seal({ t: 'cmd', cmd }));
  };
  const forget = () => { stopRef.current(); forgetDevice(); setOnline(false); setSecure(false); setProjects([]); setError('Ulanish o‘chirildi. QR kodni qayta skanerlang.'); setUnpaired(true); };
  return { online, secure, projects, error, send, forget, pair, unpaired };
}
