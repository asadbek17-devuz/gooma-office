import { useState, type ReactNode } from 'react';
import { ChevronDown, RefreshCw, Wifi, WifiOff, Loader2 } from 'lucide-react';
import { KEY_ROTATED, type ConnState } from './link';

export const fmtMin = (m: number) => (m < 1 ? '1 daq' : m < 60 ? `${Math.round(m)} daq` : `${Math.floor(m / 60)} soat${Math.round(m % 60) ? ` ${Math.round(m % 60)} daq` : ''}`);

/** Ulanish holati: har doim ko'rinadi (yashil / sariq / qizil). `host` — kompyuter nomi. */
export function ConnBar({ state, host, error, onRetry, menu, sub }: { state: ConnState; host: string; error: string | null; onRetry: () => void; menu?: ReactNode; sub?: string }) {
  const cfg = {
    online: { cls: 'ok', icon: <Wifi size={20} />, title: `Ulangan${host ? ` · ${host}` : ''}`, why: '' },
    connecting: { cls: 'warn', icon: <Loader2 size={20} className="spin" />, title: `Ulanmoqda…${host ? ` · ${host}` : ''}`, why: 'Kompyuter qidirilmoqda, biroz kuting.' },
    offline: { cls: 'bad', icon: <WifiOff size={20} />, title: `Ulanmadi${host ? ` · ${host}` : ''}`, why: error ?? 'Kompyuterga yetib bo‘lmadi. Ikkalasi bitta Wi‑Fi’da va kompyuterda gooma ochiq ekanini tekshiring.' },
  }[state];
  return (
    <div className={`conn ${cfg.cls}`} role="status" aria-live="polite">
      <div className="conn-row"><span className="conn-ic">{cfg.icon}</span><b>{cfg.title}</b>
        {state !== 'online' && !(state === 'offline' && error === KEY_ROTATED) && <button className="mini" onClick={onRetry}><RefreshCw size={16} />Qayta urinish</button>}{menu}</div>
      {cfg.why && <div className="conn-why">{cfg.why}</div>}
      {sub && <small className="conn-sub">{sub}</small>}
    </div>
  );
}

/** "Batafsil": texnik narsalar shu yerga yashiriladi. */
export function Details({ title = 'Batafsil', children, defaultOpen = false }: { title?: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="details">
      <button className="details-h" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{title}<ChevronDown size={20} className={open ? 'rot' : ''} /></button>
      {open && <div className="details-b">{children}</div>}
    </div>
  );
}

export const Bar = ({ pct, thin }: { pct: number; thin?: boolean }) => <div className={thin ? 'bar thin' : 'bar'} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>;
