import { useEffect, useRef, useState } from 'react';
import { ROLES, type AgentInfo, type Task } from '@gooma/shared';
import { taskOfAgent } from './state';

const fmtEl = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return s >= 60 ? `${Math.floor(s / 60)}d ${String(s % 60).padStart(2, '0')}s` : `${s}s`; };

/** "Kim nima qilyapti": ishlayotgan har bir agent bir qatorda; bo'shlari yig'ilgan. */
export function WhoDoes({ agents, tasks, recipient, onPick }: { agents: Record<string, AgentInfo>; tasks: Task[]; recipient: string | null; onPick: (id: string) => void }) {
  const [now, setNow] = useState(Date.now());
  const since = useRef<Record<string, { task: string; at: number }>>({});
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const list = Object.values(agents);
  const rows = list.map((a) => ({ a, task: taskOfAgent(tasks, a.id) }));
  const busy = rows.filter((r) => r.task || (a_busy(r.a)));
  const idle = rows.filter((r) => !busy.includes(r));
  for (const r of busy) { const k = r.task?.id ?? r.a.status; const cur = since.current[r.a.id]; if (!cur || cur.task !== k) since.current[r.a.id] = { task: k, at: Date.now() }; }
  for (const r of idle) delete since.current[r.a.id];
  if (!list.length) return null;
  return (
    <div className="who" aria-label="Kim nima qilyapti">
      <div className="whoh">Kim nima qilyapti</div>
      {busy.length === 0 && <div className="tiny muted">Hozir hech kim ishlamayapti</div>}
      {busy.map(({ a, task }) => {
        const def = ROLES[a.role];
        return (
          <button type="button" key={a.id} className={'whor' + (recipient === a.id ? ' on' : '')} onClick={() => onPick(a.id)} title={`${def.title} — ${def.description}`}>
            <i className="rdot" style={{ background: def.color }} />
            <b>{a.name}</b>
            <span className="muted rt">{def.title} — {def.description.split(/[,.]/)[0].toLowerCase()}</span>
            <span className="wt">{task?.title ?? a.bubble ?? a.status}</span>
            <span className="tiny muted mono">{fmtEl(now - (since.current[a.id]?.at ?? now))}</span>
          </button>
        );
      })}
      {idle.length > 0 && <div className="tiny muted whoi">Bo‘sh: {idle.map((r) => r.a.name).join(', ')}</div>}
    </div>
  );
}
const a_busy = (a: AgentInfo) => a.status !== 'idle' && a.status !== 'done';
