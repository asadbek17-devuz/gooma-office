import { useEffect, useState } from 'react';
import { Gauge, RefreshCw, UserRoundCog } from 'lucide-react';
import { bridge } from './bridge';
import type { ClaudeLimits, LimitWindow } from '@gooma/shared';

const MON = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];
const pad = (n: number) => String(n).padStart(2, '0');
export const hhmm = (sec: number) => { const d = new Date(sec * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dayTime = (sec: number) => { const d = new Date(sec * 1000); return `${d.getDate()}-${MON[d.getMonth()]}, ${hhmm(sec)}`; };
export const left = (w?: LimitWindow) => (w ? Math.max(0, Math.round((1 - w.utilization) * 100)) : null);
export const tone = (p: number) => (p > 40 ? '#4FD18B' : p >= 15 ? '#FFC861' : '#FF5A5A');
const STATUS: Record<string, string> = { allowed: 'Holat: ruxsat etilgan', allowed_warning: 'Holat: limit tugab bormoqda', rejected: 'Holat: limit tugadi' };

const STALE_MS = 10 * 60_000;
const clock = (ms: number) => hhmm(Math.floor(ms / 1000));

function Row({ label, w, reset }: { label: string; w: LimitWindow; reset: string }) {
  const p = left(w) ?? 0;
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <div>{label}: <b style={{ color: tone(p) }}>{100 - p}% ishlatildi</b> <span className="muted">· {p}% qoldi</span></div>
      <i className="limbar" style={{ width: '100%' }}><i style={{ width: (100 - p) + '%', background: tone(p) }} /></i>
      <div className="tiny muted">{reset}</div>
    </div>
  );
}

export function LimitPill({ limits }: { limits: ClaudeLimits | null }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [account, setAccount] = useState<string | undefined>();
  const [switching, setSwitching] = useState(false);
  const [switchMsg, setSwitchMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    bridge.auth.status().then((s) => { if (live) { setConnected(s.loggedIn); setAccount(s.account); } }).catch(() => {});
    return () => { live = false; };
  }, [open, switching]);
  const switchAccount = async () => {
    if (switching || !bridge.auth.switchAccount) return;
    setSwitching(true); setSwitchMsg('Brauzer ochiladi — yangi Claude akkauntingiz bilan kiring…');
    try {
      const r = await bridge.auth.switchAccount();
      setSwitchMsg(r.ok ? 'Akkaunt almashtirildi' : (r.error ?? 'Almashtirib bo‘lmadi'));
    } catch (e) { setSwitchMsg(String((e as Error)?.message ?? e)); }
    finally { setSwitching(false); }
  };
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open]);
  useEffect(() => {
    if (limits) return;
    let live = true;
    bridge.auth.status().then((s) => live && setConnected(s.loggedIn)).catch(() => {});
    return () => { live = false; };
  }, [limits]);
  const refresh = async () => {
    if (busy || !bridge.limits) return;
    setBusy(true);
    try { await bridge.limits.refresh(); } catch { /* ignore */ } finally { setBusy(false); }
  };
  const p5 = left(limits?.fiveHour);
  const p7 = left(limits?.sevenDay);
  const main = p5 ?? p7;
  const stale = limits != null && Date.now() - limits.updatedAt > STALE_MS;
  const empty = connected === false ? 'Claude ulanmagan' : 'Yuklanmoqda…';
  return (
    <div className="limwrap">
      <button className="ppill limpill" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        title={main == null ? empty : stale ? `Claude limiti (oxirgi: ${clock(limits!.updatedAt)})` : 'Claude limiti'}>
        <Gauge size={16} />
        <span>{main == null ? (connected === false ? 'Limit: ulanmagan' : 'Limit: …') : <>Limit: <b style={{ color: tone(main) }}>{100 - main}%</b> ishlatildi{stale ? <span className="tiny muted"> · oxirgi: {clock(limits!.updatedAt)}</span> : null}</>}</span>
        {main != null && <i className="limbar"><i style={{ width: (100 - main) + '%', background: tone(main) }} /></i>}
      </button>
      {open && <>
        <div className="limscrim" onClick={() => setOpen(false)} />
        <div className="limpop" role="dialog" aria-label="Limit">
          {limits && (limits.fiveHour || limits.sevenDay) ? <>
            {limits.fiveHour && <Row label="5 soatlik" w={limits.fiveHour} reset={`${hhmm(limits.fiveHour.resetsAt)} da yangilanadi`} />}
            {limits.sevenDay && <Row label="Haftalik" w={limits.sevenDay} reset={`${dayTime(limits.sevenDay.resetsAt)} da yangilanadi`} />}
            <div className="tiny muted">{STATUS[limits.status] ?? 'Holat: ' + limits.status}{stale ? ` · oxirgi: ${clock(limits.updatedAt)}` : ''}</div>
          </> : <div className="tiny muted">{busy ? 'Yuklanmoqda…' : empty}</div>}
          {bridge.limits && <button className="btn" onClick={refresh} disabled={busy}><RefreshCw size={14} className={busy ? 'spin' : undefined} />{busy ? 'Yuklanmoqda…' : 'Yangilash'}</button>}
          <div className="tiny muted">Claude ilovasidagi “Usage” bilan bir xil hisob: qancha ishlatilgani. Yangilash juda kam limit sarflaydi (Haiku, 1 so‘rov)</div>
          <hr style={{ border: 0, borderTop: '1px solid var(--line, #2a2a2e)', margin: '4px 0' }} />
          <div className="tiny muted">Claude akkaunti: <b>{account ?? (connected === false ? 'ulanmagan' : '…')}</b></div>
          {bridge.auth.switchAccount && <button className="btn" onClick={switchAccount} disabled={switching}>
            <UserRoundCog size={14} className={switching ? 'spin' : undefined} />{switching ? 'Kutilmoqda…' : 'Claude akkauntini almashtirish'}
          </button>}
          {switchMsg ? <div className="tiny muted">{switchMsg}</div> : <div className="tiny muted">Limit tugasa — boshqa akkauntga o‘ting. Loyihalar joyida qoladi.</div>}
        </div>
      </>}
    </div>
  );
}
