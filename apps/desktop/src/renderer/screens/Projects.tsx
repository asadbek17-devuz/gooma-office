import { useEffect, useRef, useState } from 'react';
import { kbEnabled, setKbEnabled } from '../hints';
import { bridge } from '../bridge';
import type { ClaudeLimits, Project, ProjectLiveStatus } from '@gooma/shared';
import { UserMenu } from '../auth';
import { RemoteModal } from '../RemoteModal';
import { LimitPill } from '../LimitPill';
import { Logo } from '../Logo';
import { GithubClone } from '../GithubClone';
import { Invitations } from '../Invitations';
import { fmtMin } from '../format';
import { ArrowRight, ArrowLeft, Plus, FolderOpen, Play, Pause, Bot, Clock, Activity, MessageCircleQuestion, Smartphone, GitBranch, Mail, MoreHorizontal, Trash2, ChevronDown, FilePlus2, UserRoundCog, FolderSearch, CircleCheck } from 'lucide-react';
import { DeleteConfirm, MissingBar } from '../ProjectDanger';

const ST = { running: 'Ishlayapti', paused: 'Pauzada', done: 'Tayyor' } as const;
function ago(iso?: string): string {
  const t = iso ? Date.parse(iso) : NaN; if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'hozirgina'; if (m < 60) return `${m} daq oldin`;
  const h = Math.round(m / 60); if (h < 24) return `${h} soat oldin`;
  return `${Math.round(h / 24)} kun oldin`;
}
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

export function Projects({ limits, list, live, openIds, statusOf, usage, onNew, onOpen, onToggle, onRunAll, onPauseAll, onBack, onCloned, onDelete, onRelocate }: Props) {
  const [menu, setMenu] = useState<string | null>(null);
  const [newMenu, setNewMenu] = useState(false);
  const [del, setDel] = useState<Project | null>(null);
  const [ghOpen, setGhOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [invOpen, setInvOpen] = useState(false); const [invCount, setInvCount] = useState(0);
  const [switching, setSwitching] = useState(false);
  const newRef = useRef<HTMLDivElement>(null);
  useEffect(() => { void bridge.github?.invitations?.().then((r) => setInvCount(r.ok ? r.items.length : 0)).catch(() => {}); }, []);
  useEffect(() => {
    if (!menu && !newMenu) return;
    const h = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.cardmenu, .splitwrap')) { setMenu(null); setNewMenu(false); } };
    window.addEventListener('mousedown', h); return () => window.removeEventListener('mousedown', h);
  }, [menu, newMenu]);
  const running = list.filter((p) => statusOf(p) === 'running' && !live[p.id]?.missing);
  const agents = running.reduce((a, p) => a + (live[p.id]?.activeAgents ?? 0), 0);
  const remain = running.reduce((a, p) => a + (live[p.id]?.remainingMin ?? 0), 0);
  const switchAcc = () => { setSwitching(true); void Promise.resolve(bridge.auth?.switchAccount?.()).catch(() => {}).finally(() => setSwitching(false)); };
  return (
    <div className="page">
      <div className="wrap">
        <header className="top ptop">
          <Logo size={30} />
          <div className="row">
            {onBack && <button className="btn sm ghost" onClick={onBack}><ArrowLeft size={16} />Ofisga qaytish</button>}
            <LimitPill limits={limits} />
            <button className="btn sm" onClick={() => setPhoneOpen(true)}><Smartphone size={16} />Telefon</button>
            <div className="splitwrap" ref={newRef}>
              <div className="split">
                <button className="btn sm primary" onClick={onNew}><Plus size={16} />Yangi loyiha</button>
                <button className="btn sm primary caret" aria-label="Boshqa variantlar" onClick={() => setNewMenu((v) => !v)}><ChevronDown size={16} /></button>
              </div>
              {newMenu && <div className="menupop pop-r">
                <button className="btn ghost wide" onClick={() => { setNewMenu(false); onNew(); }}><FilePlus2 size={16} />Bo‘sh loyiha</button>
                <button className="btn ghost wide" onClick={() => { setNewMenu(false); onNew(); }}><FolderOpen size={16} />Papkadan</button>
                <button className="btn ghost wide" onClick={() => { setNewMenu(false); setGhOpen(true); }}><GitBranch size={16} />GitHub’dan ochish</button>
              </div>}
            </div>
            <UserMenu>{(close) => <>
              <button className="btn wide" onClick={() => { close(); setInvOpen(true); }}><Mail size={16} />Takliflar{invCount > 0 && <span className="badgecount">{invCount}</span>}</button>
              <button className="btn wide" disabled={switching} onClick={() => { close(); switchAcc(); }}><UserRoundCog size={16} />Claude akkaunti</button>
              <label className="tiny" style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '4px 2px' }}><input type="checkbox" defaultChecked={kbEnabled()} onChange={(e) => setKbEnabled(e.target.checked)} /> Klaviatura rejimi (Vimium)</label>
            </>}</UserMenu>
          </div>
        </header>
        {del && <DeleteConfirm project={del} onCancel={() => setDel(null)} onConfirm={() => { onDelete(del); setDel(null); }} />}
        {ghOpen && <GithubClone onClose={() => setGhOpen(false)} onDone={(id) => { setGhOpen(false); onCloned?.(id); }} />}
        {invOpen && <Invitations onClose={() => setInvOpen(false)} onCount={setInvCount} onCloned={(id) => { setInvOpen(false); onCloned?.(id); }} />}
        {phoneOpen && <RemoteModal onClose={() => setPhoneOpen(false)} />}
        <div className="phead"><h1>Loyihalar</h1>
          {list.length >= 2 && <div className="row">
            <button className="btn sm ghost" onClick={onRunAll}><Play size={14} />Barchasini ishga tushirish</button>
            <button className="btn sm ghost" onClick={onPauseAll}><Pause size={14} />Barchasini pauza</button>
          </div>}
        </div>
        {list.length > 0 && (running.length === 0
          ? <div className="strip idle"><i className="dot" />Hozir hech narsa ishlamayapti</div>
          : <div className="strip">
            <span><Activity size={14} /><b>{running.length}</b> ishlayapti</span>
            <span><Bot size={14} /><b>{agents}</b> faol agent</span>
            <span><Clock size={14} />~<b>{fmtMin(remain)}</b> qoldi</span>
            {usage != null && <span className="lim">Global limit <b>{Math.round(usage)}%</b><span className="bar thin"><i className="used" style={{ width: Math.min(100, usage) + '%' }} /></span></span>}
          </div>)}
        {list.length === 0 && (
          <div className="empty firstrun"><h2>Birinchi loyihangizni yarating</h2><span>Jamoani tuzing — PM qolganini o‘zi tashkil qiladi. Yangi loyiha boshlang yoki tayyor omboringizni oching.</span>
            <div className="row"><button className="btn primary big" onClick={onNew}><Plus size={18} />Yangi loyiha</button><button className="btn big" onClick={() => setGhOpen(true)}><GitBranch size={18} />GitHub’dan ochish</button></div></div>
        )}
        <div className="grid">
          {list.map((p) => {
            const l = live[p.id]; const st = statusOf(p); const miss = !!l?.missing;
            const chip = miss ? ['missing', 'Papka topilmadi'] : [st, ST[st]];
            return (
              <div className={'card proj' + (miss ? ' miss' : '')} key={p.id}>
                <div className="rhead">
                  <b className="pnm" title={p.name}>{p.name}</b>
                  <span className={'schip ' + chip[0]}><i className="dot" />{chip[1]}</span>
                </div>
                <div className="ppath mono" title={p.path}><FolderOpen size={13} /><span>{p.path}</span></div>
                <div className="pbody">
                  {miss ? <MissingBar onRelocate={() => onRelocate(p)} onDelete={() => setDel(p)} />
                    : st === 'running' ? <>
                      <div className="rhead tiny"><span className="muted">{l?.lastActivity ?? 'Ishlayapti'}</span><b>{Math.round(l?.progress ?? 0)}%</b></div>
                      <div className="bar slim"><i className="used" style={{ width: (l?.progress ?? 0) + '%' }} /></div>
                      <div className="tiny muted">{(l?.activeAgents ?? 0) > 0 ? `${l!.activeAgents} agent ishlayapti · ` : ''}~{fmtMin(l?.remainingMin ?? 0)} qoldi</div>
                    </>
                    : st === 'done' ? <div className="pnote ok"><CircleCheck size={14} />Tayyor</div>
                    : <div className="pnote muted">Pauzada{ago(p.lastActiveAt) ? ` · oxirgi faollik ${ago(p.lastActiveAt)}` : ''}</div>}
                  {(l?.needsUser ?? 0) > 0 && <span className="needbadge"><MessageCircleQuestion size={14} />PM javob kutyapti ({l!.needsUser})</span>}
                </div>
                <div className="pact">
                  <button className="btn sm primary grow" onClick={() => onOpen(p)}>{openIds.includes(p.id) ? 'Ofisga o‘tish' : 'Ofisga kirish'}<ArrowRight size={16} /></button>
                  {st !== 'done' && !miss && <button className="btn sm icon" aria-label={st === 'paused' ? 'Davom ettirish' : 'Pauza'} title={st === 'paused' ? 'Davom ettirish' : 'Pauza'} onClick={() => onToggle(p)}>{st === 'paused' ? <Play size={16} /> : <Pause size={16} />}</button>}
                  <div className="cardmenu">
                    <button className="btn sm icon" aria-label="Loyiha menyusi" onClick={() => setMenu(menu === p.id ? null : p.id)}><MoreHorizontal size={16} /></button>
                    {menu === p.id && <div className="menupop pop-up">
                      <button className="btn ghost wide" onClick={() => { setMenu(null); onRelocate(p); }}><FolderSearch size={16} />Papkani qayta tanlash</button>
                      <button className="btn ghost danger wide" onClick={() => { setMenu(null); setDel(p); }}><Trash2 size={16} />Loyihani o‘chirish</button>
                    </div>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
