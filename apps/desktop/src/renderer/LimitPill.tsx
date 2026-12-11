import { useEffect, useState } from 'react';
import { Gauge } from 'lucide-react';
import type { ClaudeLimits, LimitWindow } from '@gooma/shared';

const MON = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];
const pad = (n: number) => String(n).padStart(2, '0');
export const hhmm = (sec: number) => { const d = new Date(sec * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dayTime = (sec: number) => { const d = new Date(sec * 1000); return `${d.getDate()}-${MON[d.getMonth()]}, ${hhmm(sec)}`; };
export const left = (w?: LimitWindow) => (w ? Math.max(0, Math.round((1 - w.utilization) * 100)) : null);
export const tone = (p: number) => (p > 40 ? '#4FD18B' : p >= 15 ? '#FFC861' : '#FF5A5A');
const STATUS: Record<string, string> = { allowed: 'Holat: ruxsat etilgan', allowed_warning: 'Holat: limit tugab bormoqda', rejected: 'Holat: limit tugadi' };

export function LimitPill({ limits }: { limits: ClaudeLimits | null }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open]);
  const p5 = left(limits?.fiveHour);
  const p7 = left(limits?.sevenDay);
  const main = p5 ?? p7;
  return (
    <div className="limwrap">
      <button className="ppill limpill" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        title={main == null ? 'Birinchi agent ishlagandan keyin ko‘rinadi' : 'Claude limiti'}>
        <Gauge size={16} />
        <span>{main == null ? 'Limit: —' : `Limit: ${main}% qoldi`}</span>
        {main != null && <i className="limbar"><i style={{ width: main + '%', background: tone(main) }} /></i>}
      </button>
      {open && <>
        <div className="limscrim" onClick={() => setOpen(false)} />
        <div className="limpop" role="dialog" aria-label="Limit">
          {limits && (limits.fiveHour || limits.sevenDay) ? <>
            {limits.fiveHour && <div>5 soatlik: <b>{p5}% qoldi</b> · {hhmm(limits.fiveHour.resetsAt)} da yangilanadi</div>}
            {limits.sevenDay && <div>Haftalik: <b>{p7}% qoldi</b> · {dayTime(limits.sevenDay.resetsAt)}</div>}
            <div className="tiny muted">{STATUS[limits.status] ?? 'Holat: ' + limits.status}</div>
          </> : <div className="tiny muted">Birinchi agent ishlagandan keyin ko‘rinadi</div>}
          <div className="tiny muted">Har bir agent javobidan keyin yangilanadi</div>
        </div>
      </>}
    </div>
  );
}
