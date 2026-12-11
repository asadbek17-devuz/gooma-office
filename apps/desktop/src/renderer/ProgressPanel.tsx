import { Fragment, useMemo, useState } from 'react';
import { ROLES, type PlanProposal, type ModuleInfo, type ModuleStatus, type ProjectProgress, type Task, type TeamState } from '@gooma/shared';
import { bridge } from './bridge';
import { Check, ChevronDown, ChevronRight, ChevronUp, FileText, X } from 'lucide-react';
import { PHASES, fmtMin } from './format';
import './team.css';
import { TeamPlan } from './TeamPlan';
import { PlanCard } from './PlanCard';

const ST: Record<ModuleStatus, string> = { planned: 'Rejada', in_progress: 'Ishda', testing: 'Testda', done: 'Tayyor', blocked: 'Bloklangan' };
const TST: Record<string, string> = { queued: 'Navbatda', in_progress: 'Ishda', testing: 'Testda', review: 'Tekshiruvda', done: 'Tayyor', failed: 'Xato', blocked: 'Bloklangan' };
type Key = 'default' | 'progress' | 'remainingMin';

export function ProgressPanel({ progress, tasks, team, projectId, proposal, planBusy, onClose, onArch }: { onArch?: () => void; progress: ProjectProgress | null; tasks: Task[]; team?: TeamState | null; projectId?: string; proposal?: PlanProposal | null; planBusy?: boolean; onClose: () => void }) {
  const teamMode = !!team?.settings.remoteUrl;
  const members = team?.team.members ?? [];
  const ownerOf = (m: ModuleInfo) => team?.team.modules[m.name] ?? team?.team.modules[m.id] ?? '';
  const other = (m: ModuleInfo) => {
    const o = ownerOf(m); if (!o || o.toLowerCase() === team?.settings.me?.github.toLowerCase()) return null;
    const mp = team?.progresses.find((p) => p.github.toLowerCase() === o.toLowerCase())?.modules.find((x) => x.name === m.name);
    const nm = members.find((x) => x.github.toLowerCase() === o.toLowerCase())?.name ?? o;
    return `${nm} bajaryapti${mp ? ` · ${Math.round(mp.progress)}%` : ''}`;
  };
  const [sort, setSort] = useState<{ k: Key; dir: 1 | -1 }>({ k: 'default', dir: 1 });
  const [open, setOpen] = useState<string | null>(null);
  const mods = progress?.modules ?? [];
  const rows = useMemo(() => {
    if (sort.k === 'default') return mods;
    return mods.slice().sort((a, b) => (a[sort.k as 'progress'] - b[sort.k as 'progress']) * sort.dir);
  }, [mods, sort]);
  const nameOf = (id: string) => mods.find((m) => m.id === id)?.name ?? id;
  const toggleSort = (k: Key) => setSort((s) => (s.k === k ? { k, dir: (s.dir * -1) as 1 | -1 } : { k, dir: -1 }));
  const th = (k: Key, label: string) => (
    <th className="sortable" onClick={() => toggleSort(k)}>{label}{sort.k === k && (sort.dir === 1 ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}</th>
  );
  const cur = progress ? PHASES.findIndex(([id]) => id === progress.phase) : -1;
  const doneN = mods.filter((m) => m.status === 'done').length;
  const sum = (f: (m: ModuleInfo) => number) => mods.reduce((a, m) => a + f(m), 0);

  return (
    <div className="pgov">
      <div className="pghead"><h2>Loyiha progressi</h2><button className="sq" aria-label="Yopish" onClick={onClose}><X size={18} /></button></div>
      {proposal && projectId && <PlanCard proposal={proposal} busy={planBusy}
        onApprove={(stack) => void bridge.send({ type: 'plan.approve', projectId, stack })}
        onRevise={(text) => void bridge.send({ type: 'plan.revise', projectId, text })}
        onCancel={() => void bridge.send({ type: 'plan.cancel', projectId })} />}
      {!progress ? (
        <div className="pgempty">Arxitektor hali reja tuzmagan — PM ga vazifa yozing</div>
      ) : (<>
        <div className="stepper">
          {PHASES.map(([id, label], i) => (
            <div key={id} className={'step' + (i < cur || progress.phase === 'done' ? ' done' : i === cur ? ' cur' : '')}>
              <span className="dot">{i < cur || progress.phase === 'done' ? <Check size={14} /> : i + 1}</span>{label}
            </div>
          ))}
        </div>
        <div className="cards">
          <div className="pcard"><span className="tiny muted">Umumiy progress</span><b className="big">{Math.round(progress.progress)}%</b>
            <div className="bar"><i className="used" style={{ width: progress.progress + '%' }} /></div></div>
          <div className="pcard"><span className="tiny muted">Sarflandi</span><b>{fmtMin(progress.spentMin)}</b></div>
          <div className="pcard"><span className="tiny muted">Qoldi (taxminan)</span><b>~{fmtMin(progress.remainingMin)}</b></div>
          <div className="pcard"><span className="tiny muted">Modullar</span><b>{doneN} / {mods.length}</b>
            {progress.architectureDoc && <span className="tiny doclink mono" data-hint style={{ cursor: onArch ? 'pointer' : undefined }} onClick={onArch}><FileText size={13} />{progress.architectureDoc}</span>}</div>
        </div>
        {teamMode && team && projectId && <TeamPlan team={team} projectId={projectId} progress={progress} />}
        <div className="twrap">
          <table className="mtable">
            <thead><tr>
              <th>Modul</th><th>Qatlam</th><th>Mas’ul</th>{teamMode && <th>Egasi</th>}<th>Holat</th><th>Hozir nima qilinyapti</th>
              {th('progress', 'Bajarildi')}<th>Vazifalar</th><th>Sarflandi</th>{th('remainingMin', 'Qoldi')}<th>Bog‘liq</th>
            </tr></thead>
            <tbody>
              {rows.map((m) => {
                const role = ROLES[m.ownerRole];
                const isOpen = open === m.id;
                const mt = tasks.filter((t) => t.moduleId === m.id);
                return (
                  <Fragment key={m.id}>
                    <tr data-hint className={'mrow' + (isOpen ? ' open' : '')} onClick={() => setOpen(isOpen ? null : m.id)}>
                      <td><div className="mname">{isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}<div><b>{m.name}</b><div className="tiny muted">{m.description}</div></div></div></td>
                      <td><span className="chip">{m.layer}</span></td>
                      <td><span className="rdot" style={{ background: role?.color }} />{role?.title ?? m.ownerRole}</td>
                      {teamMode && <td onClick={(e) => e.stopPropagation()}>
                        <select className="ownsel" aria-label="Modul egasi" value={ownerOf(m)} onChange={(e) => void bridge.send({ type: 'team.setOwner', projectId: projectId ?? m.projectId, moduleName: m.name, github: e.target.value || undefined })}>
                          <option value="">Belgilanmagan</option>
                          {members.map((x) => <option key={x.github} value={x.github}>{x.name || x.github}</option>)}
                          {ownerOf(m) && !members.some((x) => x.github.toLowerCase() === ownerOf(m).toLowerCase()) && <option value={ownerOf(m)}>{ownerOf(m)}</option>}
                        </select>
                        {other(m) && <span className="otherprog">{other(m)}</span>}
                      </td>}
                      <td><span className={'chip st-' + m.status}>{ST[m.status]}</span></td>
                      <td className={m.current ? '' : 'muted'}>{m.current ?? '—'}</td>
                      <td><div className="pcell"><div className="bar thin"><i className={'used' + (m.status === 'done' ? ' done' : '')} style={{ width: m.progress + '%' }} /></div><span className="tiny">{Math.round(m.progress)}%</span></div></td>
                      <td>{m.tasksDone}/{m.tasksTotal}</td>
                      <td>{fmtMin(m.spentMin)}</td><td>{fmtMin(m.remainingMin)}</td>
                      <td className="tiny">{m.dependsOn.length ? m.dependsOn.map(nameOf).join(', ') : <span className="muted">—</span>}</td>
                    </tr>
                    {isOpen && (
                      <tr className="mtasks"><td colSpan={teamMode ? 11 : 10}>
                        {mt.length === 0 ? <span className="tiny muted">Bu modulda vazifalar hali yo‘q</span> : mt.map((t) => (
                          <div className="trow" key={t.id}><span>{t.title}</span><span className="chip">{TST[t.status] ?? t.status}</span>
                            <div className="bar thin"><i className={'used ' + t.status} style={{ width: t.progress + '%' }} /></div><span className="tiny">{t.progress}%</span></div>
                        ))}
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot><tr>
              <td colSpan={teamMode ? 6 : 5}><b>Jami</b></td>
              <td><b>{Math.round(progress.progress)}%</b></td>
              <td><b>{sum((m) => m.tasksDone)}/{sum((m) => m.tasksTotal)}</b></td>
              <td><b>{fmtMin(sum((m) => m.spentMin))}</b></td><td><b>{fmtMin(sum((m) => m.remainingMin))}</b></td><td />
            </tr></tfoot>
          </table>
        </div>
      </>)}
    </div>
  );
}
