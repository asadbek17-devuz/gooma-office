import './plan.css';
import { useState } from 'react';
import type { ProjectProgress, TeamState } from '@gooma/shared';
import { Check, GitPullRequest, Wand2, X } from 'lucide-react';
import { bridge } from './bridge';

const ST: Record<string, string> = { planned: 'Rejada', in_progress: 'Ishda', testing: 'Testda', done: 'Tayyor', blocked: 'Bloklangan' };

/** Hamma a'zo bir xil ko'radigan umumiy jadval: reja.json + barcha progress fayllari. Egasi PM taqsimotini tasdiqlaydi, takliflarni hal qiladi. */
export function TeamPlan({ team, projectId, progress }: { team: TeamState; projectId: string; progress: ProjectProgress | null }) {
  const plan = team.plan; const members = team.team.members;
  const [edit, setEdit] = useState<Record<string, string>>({});
  if (!plan) return null;
  const nameOf = (g?: string) => (g ? members.find((m) => m.github.toLowerCase() === g.toLowerCase())?.name || g : 'Belgilanmagan');
  // O'zimizga tegishli qatorlar jonli (local) progress bilan almashtiriladi
  const live = (r: (typeof plan.rows)[number]) => (r.mine ? progress?.modules.find((m) => m.name === r.name) : undefined);
  const rows = plan.rows.map((r) => { const l = live(r); return l ? { ...r, progress: Math.round(l.progress), status: l.status } : r; });
  const overall = rows.length ? Math.round(rows.reduce((a, r) => a + r.progress, 0) / rows.length) : 0;
  const prop = plan.proposal;
  const pick = (key: string, def?: string) => edit[key] ?? def ?? '';
  return (
    <div className="tplan">
      <h3><GitPullRequest size={16} />Jamoa jadvali{plan.owner ? <span className="tiny muted">· loyiha egasi: {nameOf(plan.owner)}</span> : null}</h3>
      <div className="ovr"><b>{overall}%</b><div className="bar"><i className="used" style={{ width: overall + '%' }} /></div></div>
      <table><thead><tr><th>Modul</th><th>Egasi</th><th>Progress</th><th>Holat</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.key}><td><b>{r.name}</b></td><td>{nameOf(r.owner)}</td>
            <td><div className="pcell"><div className="bar thin"><i className={'used' + (r.status === 'done' ? ' done' : '')} style={{ width: r.progress + '%' }} /></div><span className="tiny">{r.progress}%</span></div></td>
            <td><span className={'chip st-' + r.status}>{ST[r.status] ?? r.status}</span></td></tr>))}
          {!rows.length && <tr><td colSpan={4} className="muted">Reja hali yo‘q</td></tr>}</tbody></table>
      {!plan.isOwner && <span className="note">Egasini o‘zgartirsangiz, bu taklif sifatida loyiha egasiga yuboriladi.</span>}
      {plan.isOwner && <div className="acts">
        <button className="btn" disabled={!members.length || !rows.length} title={members.length ? '' : 'Avval jamoadoshlarni qo‘shing'} onClick={() => { setEdit({}); void bridge.send({ type: 'team.distribute', projectId }); }}><Wand2 size={16} />PM ishni bo‘lib bersin</button>
        {!members.length && <span className="why">Jamoadoshlar qo‘shilmagan</span>}
      </div>}
      {plan.isOwner && prop && prop.length > 0 && (
        <div>
          <b>PM taklifi (tasdiqlang yoki o‘zgartiring)</b>
          <table><thead><tr><th>Modul</th><th>Egasi</th><th>Sabab</th></tr></thead><tbody>{prop.map((p) => (
            <tr key={p.key}><td>{p.name}</td>
              <td><select className="ownsel" aria-label={`${p.name} egasi`} value={pick(p.key, p.owner)} onChange={(e) => setEdit({ ...edit, [p.key]: e.target.value })}>
                <option value="">Belgilanmagan</option>{members.map((m) => <option key={m.github} value={m.github}>{m.name || m.github}</option>)}</select></td>
              <td className="why">{p.reason}</td></tr>))}</tbody></table>
          <div className="acts">
            <button className="btn primary" onClick={() => { void bridge.send({ type: 'team.applyOwners', projectId, owners: Object.fromEntries(prop.map((p) => [p.key, pick(p.key, p.owner)])) }); setEdit({}); }}><Check size={16} />Tasdiqlash</button>
          </div>
        </div>)}
      {plan.isOwner && plan.takliflar.length > 0 && (
        <div><b>Takliflar ({plan.takliflar.length})</b>{plan.takliflar.map((t) => (
          <div className="tk" key={t.id}><span><b>{nameOf(t.from)}</b>: “{t.moduleName}” egasi — {nameOf(t.owner)}</span>
            <span className="row" style={{ gap: 6 }}>
              <button className="btn primary" onClick={() => void bridge.send({ type: 'team.taklif', projectId, id: t.id, accept: true })}><Check size={14} />Qabul</button>
              <button className="btn" onClick={() => void bridge.send({ type: 'team.taklif', projectId, id: t.id, accept: false })}><X size={14} />Rad</button></span></div>))}</div>)}
    </div>
  );
}
