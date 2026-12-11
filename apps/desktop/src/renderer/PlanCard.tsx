import { useEffect, useState } from 'react';
import { ROLES, type PlanProposal, type PlanStack, type StackChoice } from '@gooma/shared';
import { Check, Pencil, X } from 'lucide-react';
import { fmtMin } from './format';

type Row = { key: string; label: string; item: StackChoice };
const rowsOf = (s: PlanStack): Row[] => [
  ...(['frontend', 'backend', 'database'] as const).flatMap((k) => (s[k] ? [{ key: k, label: k === 'frontend' ? 'Frontend' : k === 'backend' ? 'Backend' : 'Baza', item: s[k]! }] : [])),
  ...(s.other ?? []).map((o, i) => ({ key: 'o' + i, label: o.label || 'Boshqa', item: o })),
];

/** Arxitektor rejasi: texnologiyalar (tahrirlanadi), modullar, jami vaqt va 3 tugma. Terminal va Progress panelida ishlatiladi. */
export function PlanCard({ proposal, busy, onApprove, onRevise, onCancel }: {
  proposal: PlanProposal; busy?: boolean;
  onApprove: (stack: PlanStack) => void; onRevise: (text: string) => void; onCancel: () => void;
}) {
  const [pick, setPick] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  useEffect(() => { setPick({}); setEditing(false); setText(''); }, [proposal]);
  const rows = rowsOf(proposal.stack);
  const stackOut = (): PlanStack => {
    const c = (k: string, it?: StackChoice) => (it ? { ...it, choice: pick[k] ?? it.choice } : undefined);
    return { frontend: c('frontend', proposal.stack.frontend), backend: c('backend', proposal.stack.backend), database: c('database', proposal.stack.database), other: proposal.stack.other?.map((o, i) => c('o' + i, o)!) };
  };
  const send = () => { const t = text.trim(); if (t) { onRevise(t); setText(''); setEditing(false); } };
  const can = proposal.canApprove && !busy;
  return (
    <div className="plancard" role="group" aria-label="Reja tasdiqlash">
      <div className="pc-q"><b>Arxitektor:</b> Shu reja bo‘yicha ketamizmi?</div>
      {rows.length > 0 && (<>
        <div className="pc-h">Texnologiyalar</div>
        <ul className="pc-stack">
          {rows.map((r) => (
            <li key={r.key}>
              <span className="pc-l">{r.label}</span>
              <select value={pick[r.key] ?? r.item.choice} disabled={!can} aria-label={r.label}
                onChange={(e) => setPick((p) => ({ ...p, [r.key]: e.target.value }))}>
                {[r.item.choice, ...r.item.alternatives].map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
              {r.item.why && <span className="pc-why dim">{r.item.why}</span>}
            </li>
          ))}
        </ul>
      </>)}
      <div className="pc-h">Modullar ({proposal.modules.length} ta, ~{fmtMin(proposal.totalMin)})</div>
      <ol className="pc-mods">
        {proposal.modules.map((m, i) => (
          <li key={i}>
            <span className="pc-n mono">{i + 1}.</span><span className="pc-name">{m.name}</span>
            <span className="pc-meta dim">{m.layer} · {ROLES[m.ownerRole]?.short ?? m.ownerRole} · {fmtMin(m.estimateMin)}{m.deps.length ? ` · ← ${m.deps.join(', ')}` : ''}</span>
          </li>
        ))}
      </ol>
      {!proposal.canApprove && <div className="pc-wait dim">Egasi tasdiqlashi kutilmoqda</div>}
      {busy && <div className="pc-wait dim">Arxitektor rejani qayta tuzmoqda…</div>}
      {editing && (
        <div className="pc-edit">
          <input autoFocus value={text} placeholder="Nimani o‘zgartiray? Masalan: admin panel qo‘sh" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') send(); else if (e.key === 'Escape') setEditing(false); }} />
          <button className="abtn yes" onClick={send} disabled={!text.trim()}>Yuborish</button>
        </div>
      )}
      <div className="abtns">
        <button className="abtn yes" disabled={!can} onClick={() => onApprove(stackOut())}><Check size={14} />Tasdiqlash</button>
        <button className="abtn" disabled={!can} onClick={() => setEditing((v) => !v)}><Pencil size={14} />O‘zgartirish…</button>
        <button className="abtn no" disabled={!can} onClick={onCancel}><X size={14} />Bekor qilish</button>
      </div>
    </div>
  );
}
