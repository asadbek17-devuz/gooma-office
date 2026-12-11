import { useEffect, useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { ROLES, type PlanProposal, type PlanStack, type StackChoice } from '@gooma/shared';

type Row = { key: string; label: string; item: StackChoice };
const rowsOf = (s: PlanStack): Row[] => [
  ...(['frontend', 'backend', 'database'] as const).flatMap((k) => (s[k] ? [{ key: k, label: k === 'frontend' ? 'Frontend' : k === 'backend' ? 'Backend' : 'Baza', item: s[k]! }] : [])),
  ...(s.other ?? []).map((o, i) => ({ key: 'o' + i, label: o.label || 'Boshqa', item: o })),
];
const fmt = (m: number) => (m < 60 ? `${m} daq` : `${Math.floor(m / 60)} soat${m % 60 ? ` ${m % 60} daq` : ''}`);

/** Telefon: arxitektor rejasi kartasi — tasdiqlash / o'zgartirish / bekor qilish. */
export function PlanCard({ proposal, busy, onApprove, onRevise, onCancel }: {
  proposal: PlanProposal; busy?: boolean; onApprove: (s: PlanStack) => void; onRevise: (t: string) => void; onCancel: () => void;
}) {
  const [pick, setPick] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState('');
  useEffect(() => { setPick({}); setEdit(false); setText(''); }, [proposal]);
  const can = proposal.canApprove && !busy;
  const out = (): PlanStack => {
    const c = (k: string, it?: StackChoice) => (it ? { ...it, choice: pick[k] ?? it.choice } : undefined);
    return { frontend: c('frontend', proposal.stack.frontend), backend: c('backend', proposal.stack.backend), database: c('database', proposal.stack.database), other: proposal.stack.other?.map((o, i) => c('o' + i, o)!) };
  };
  return (
    <section className="card plan">
      <h3>Reja tayyor. Tasdiqlaysizmi?</h3>
      <p className="advice">Arxitektor shu reja bo‘yicha ishlashni taklif qilmoqda. Kerak bo‘lsa texnologiyani o‘zgartiring.</p>
      {rowsOf(proposal.stack).map((r) => (
        <div key={r.key} className="plrow">
          <span>{r.label}</span>
          <select disabled={!can} value={pick[r.key] ?? r.item.choice} onChange={(e) => setPick((p) => ({ ...p, [r.key]: e.target.value }))}>
            {[r.item.choice, ...r.item.alternatives].map((o) => <option key={o}>{o}</option>)}
          </select>
          {r.item.why && <small>{r.item.why}</small>}
        </div>
      ))}
      <b className="h2">Modullar ({proposal.modules.length} ta, ~{fmt(proposal.totalMin)})</b>
      <ol className="plmods">
        {proposal.modules.map((m, i) => (
          <li key={i}>{m.name} <small>{m.layer} · {ROLES[m.ownerRole]?.short ?? m.ownerRole} · {fmt(m.estimateMin)}{m.deps.length ? ` · ← ${m.deps.join(', ')}` : ''}</small></li>
        ))}
      </ol>
      {!proposal.canApprove && <small>Egasi tasdiqlashi kutilmoqda</small>}
      {busy && <small>Arxitektor rejani qayta tuzmoqda…</small>}
      {edit && (
        <div className="row"><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Nimani o‘zgartiray?" />
          <button className="send" disabled={!text.trim()} aria-label="Yuborish" onClick={() => { onRevise(text.trim()); setEdit(false); }}><Check size={22} /></button></div>
      )}
      <div className="plbtns">
        <button className="big pri" disabled={!can} onClick={() => onApprove(out())}><Check size={22} />Tasdiqlash</button>
        <button className="big" disabled={!can} onClick={() => setEdit((v) => !v)}><Pencil size={20} />O‘zgartirish</button>
        <button className="big bad" disabled={!can} onClick={onCancel}><X size={20} />Bekor qilish</button>
      </div>
    </section>
  );
}
