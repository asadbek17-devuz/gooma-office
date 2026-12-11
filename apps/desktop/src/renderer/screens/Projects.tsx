import { useEffect, useState } from 'react';
import { bridge } from '../bridge';
import type { ClaudeLimits, Project, ProjectLiveStatus } from '@gooma/shared';
import { UserMenu } from '../auth';
import { RemoteModal } from '../RemoteModal';
import { LimitPill } from '../LimitPill';
import { Logo } from '../Logo';
import { GithubClone } from '../GithubClone';
import { Invitations } from '../Invitations';
import { PHASES, fmtMin } from '../format';
import { ArrowRight, ArrowLeft, Plus, FolderOpen, Play, Pause, Bot, Clock, Activity, MessageCircleQuestion, Layers, Smartphone, ShieldCheck, GitBranch, Mail, MoreHorizontal, Trash2 } from 'lucide-react';
import { DeleteConfirm, MissingBar } from '../ProjectDanger';

const ST = { running: 'Ishlayapti', paused: 'Pauzada', done: 'Tugagan' } as const;
interface Props {
  list: Project[]; live: Record<string, ProjectLiveStatus>; openIds: string[];
  statusOf: (p: Project) => Project['status'];
  usage: number | null;
  limits: ClaudeLimits | null;
  onNew: () => void; onOpen: (p: Project) => void; onOpenMany: (ps: Project[]) => void;
  onToggle: (p: Project) => void; onRunAll: () => void; onPauseAll: () => void; onBack?: () => void; onAdmin?: () => void;
  /** GitHub'dan klonlangan loyiha tayyor bo'lganda. */
  onCloned?: (projectId: string) => void;
  onDelete: (p: Project) => void; onRelocate: (p: Project) => void;
}

export function Projects({ limits, list, live, openIds, statusOf, usage, onNew, onOpen, onOpenMany, onToggle, onRunAll, onPauseAll, onBack, onAdmin, onCloned, onDelete, onRelocate }: Props) {
  const [menu, setMenu] = useState<string | null>(null);
  const [del, setDel] = useState<Project | null>(null);
  const [ghOpen, setGhOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [invOpen, setInvOpen] = useState(false); const [invCount, setInvCount] = useState(0);
  useEffect(() => { void bridge.github?.invitations?.().then((r) => setInvCount(r.ok ? r.items.length : 0)).catch(() => {}); }, []);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const running = list.filter((p) => statusOf(p) === 'running');
  const agents = running.reduce((a, p) => a + (live[p.id]?.activeAgents ?? 0), 0);
  const remain = running.reduce((a, p) => a + (live[p.id]?.remainingMin ?? 0), 0);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div className="page">
      <div className="wrap">
        <header className="top">
          <Logo size={30} />
          <div className="row">
            <LimitPill limits={limits} />
            {onBack && <button className="btn" onClick={onBack}><ArrowLeft size={16} />Ofisga qaytish</button>}
            {list.length >= 2 && <button className="btn" onClick={onRunAll}><Play size={16} />Barchasini ishga tushirish</button>}
            {list.length >= 2 && <button className="btn" onClick={onPauseAll}><Pause size={16} />Barchasini pauza</button>}
            <button className="btn" onClick={() => setPhoneOpen(true)}><Smartphone size={16} />Telefon</button>
            {onAdmin && <button className="btn" onClick={onAdmin}><ShieldCheck size={16} />Boshqaruv paneli</button>}
            <button className="btn" onClick={() => setGhOpen(true)}><GitBranch size={16} />GitHub’dan ochish</button>
            <button className="btn" onClick={() => setInvOpen(true)}><Mail size={16} />Takliflar{invCount > 0 && <span className="badgecount">{invCount}</span>}</button>
            <button className="btn primary" onClick={onNew}><Plus size={16} />Yangi loyiha</button>
            <UserMenu />
          </div>
        </header>
        {del && <DeleteConfirm project={del} onCancel={() => setDel(null)} onConfirm={() => { onDelete(del); setDel(null); }} />}
        {ghOpen && <GithubClone onClose={() => setGhOpen(false)} onDone={(id) => { setGhOpen(false); onCloned?.(id); }} />}
        {invOpen && <Invitations onClose={() => setInvOpen(false)} onCount={setInvCount} onCloned={(id) => { setInvOpen(false); onCloned?.(id); }} />}
        {phoneOpen && <RemoteModal onClose={() => setPhoneOpen(false)} />}
        <div className="hero"><div><div className="eyebrow">Ofislaringiz</div><h1>Loyihalar</h1><p>Bir nechta loyiha parallel ishlaydi — har biri o‘z jamoasi bilan.</p></div>
          {sel.size > 0 && <button className="btn primary" onClick={() => { onOpenMany(list.filter((p) => sel.has(p.id))); setSel(new Set()); }}><Layers size={16} />Tanlanganlarni ochish ({sel.size})</button>}
        </div>
        <div className="cards sumstrip">
          <div className="card sum"><span className="tiny muted ih"><Activity size={14} />Ishlayotgan loyihalar</span><b>{running.length}</b></div>
          <div className="card sum"><span className="tiny muted ih"><Bot size={14} />Faol agentlar</span><b>{agents}</b></div>
          <div className="card sum"><span className="tiny muted ih"><Clock size={14} />Umumiy qolgan vaqt</span><b>{fmtMin(remain)}</b></div>
          {usage != null && <div className="card sum"><span className="tiny muted">Global limit</span><b>{Math.round(usage)}%</b>
            <div className="bar thin"><i className="used" style={{ width: Math.min(100, usage) + '%' }} /></div></div>}
        </div>
        {list.length === 0 && (
          <div className="empty"><h2>Hali loyiha yo‘q</h2><span>Birinchi jamoangizni tuzing — PM qolganini o‘zi tashkil qiladi.</span><button className="btn primary big" onClick={onNew}>Jamoa tuzish</button></div>
        )}
        <div className="grid">
          {list.map((p) => {
            const l = live[p.id]; const st = statusOf(p); const miss = !!l?.missing;
            return (
              <div className={'card proj' + (sel.has(p.id) ? ' sel' : '') + (miss ? ' miss' : '')} key={p.id}>
                <div className="rhead">
                  <label className="ih"><input type="checkbox" checked={sel.has(p.id)} onChange={() => toggle(p.id)} /><b>{p.name}</b></label>
                  <div className="row" style={{ gap: 6 }}>
                    {miss ? <span className="pill missing"><i className="dot" />Papka topilmadi</span> : <span className={'pill ' + st}><i className="dot" />{ST[st]}</span>}
                    <div className="cardmenu">
                      <button className="btn" aria-label="Loyiha menyusi" onClick={() => setMenu(menu === p.id ? null : p.id)}><MoreHorizontal size={16} /></button>
                      {menu === p.id && <div className="menupop"><button className="btn danger" onClick={() => { setMenu(null); setDel(p); }}><Trash2 size={16} />Loyihani o‘chirish</button></div>}
                    </div>
                  </div>
                </div>
                <div className="tiny muted mono ih"><FolderOpen size={14} />{p.path}</div>
                <div className="rhead tiny"><span>{PHASES.find(([id]) => id === l?.phase)?.[1] ?? '—'}</span><b>{Math.round(l?.progress ?? 0)}%</b></div>
                <div className="bar"><i className="used" style={{ width: (l?.progress ?? 0) + '%' }} /></div>
                <div className="rhead tiny muted"><span>~{fmtMin(l?.remainingMin ?? 0)} qoldi</span><span>Agentlar: {l?.activeAgents ?? 0}/{l?.totalAgents ?? 0}</span></div>
                <div className="tiny muted last">{l?.lastActivity ?? 'Faollik hali yo‘q'}</div>
                {(l?.needsUser ?? 0) > 0 && <span className="needbadge"><MessageCircleQuestion size={14} />PM javob kutyapti ({l!.needsUser})</span>}
                {miss && <MissingBar onRelocate={() => onRelocate(p)} onDelete={() => setDel(p)} />}
                <div className="row">
                  <button className="btn primary" onClick={() => onOpen(p)}>{openIds.includes(p.id) ? 'Ofisga o‘tish' : 'Ofisga kirish'}<ArrowRight size={16} /></button>
                  {st !== 'done' && !miss && <button className="btn" onClick={() => onToggle(p)}>{st === 'paused' ? <><Play size={16} />Davom</> : <><Pause size={16} />Pauza</>}</button>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
