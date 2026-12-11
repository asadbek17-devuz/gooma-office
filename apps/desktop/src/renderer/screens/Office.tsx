import { useEffect, useRef, useState } from 'react';
import { createOffice } from '@gooma/office';
import type { ApprovalRequest, OfficeEvent, Project } from '@gooma/shared';
import { bridge } from '../bridge';
import { Logo } from '../Logo';
import { ChoiceStepper } from '../Choice';
import { Pause, Play, Users, SendHorizontal, X, ShieldAlert, FileText, ListChecks, Activity, SquareTerminal, Settings, Smartphone, LayoutList, ChevronDown, PanelRight, CheckCircle2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { OfficeState } from '../state';
import { NvimPanel } from '../NvimPanel';
import { UserMenu } from '../auth';
import { RemoteModal } from '../RemoteModal';
import { ProgressPanel } from '../ProgressPanel';
import { PHASES, fmtMin } from '../format';

function Section({ id, icon, title, count, open, onToggle, children }: { id: string; icon: ReactNode; title: string; count?: number; open: boolean; onToggle: (id: string) => void; children: ReactNode }) {
  return (
    <section className={'acc' + (open ? ' open' : '')}>
      <button type="button" className="acch" aria-expanded={open} onClick={() => onToggle(id)}>
        <span className="ih">{icon}{title}</span>
        {count !== undefined && count > 0 && <span className="cbadge">{count}</span>}
        <ChevronDown size={16} className="chev" />
      </button>
      <div className="accb"><div className="acci">{children}</div></div>
    </section>
  );
}

type Handle = Awaited<ReturnType<typeof createOffice>>;
interface Props {
  project: Project;
  state: OfficeState;
  buffer: OfficeEvent[];
  sink: { current: ((e: OfficeEvent) => void) | null };
  paused: boolean;
  onTogglePause: () => void;
  approval: ApprovalRequest | null;
  onApprovalDone: () => void;
  onTeam: () => void;
  onChoiceDone: (id: string) => void;
}

export function Office({ project, state, buffer, sink, paused, onTogglePause, approval, onApprovalDone, onTeam, onChoiceDone }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [drawer, setDrawer] = useState<string | null>(null);
  const [nvAvail, setNvAvail] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [nvOn, setNvOn] = useState(() => localStorage.getItem('gooma.nvim.enabled') !== '0');
  const [nvOpen, setNvOpen] = useState(false);
  const [cfg, setCfg] = useState(false);
  const [pgOpen, setPgOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [side, setSide] = useState(false);
  const [decided, setDecided] = useState<{ id: string; q: string; a: string }[]>([]);
  const [secs, setSecs] = useState<Record<string, boolean>>({ pm: true, dec: false, rep: false, tasks: false, feed: false });
  const toggle = (id: string) => setSecs((m) => ({ ...m, [id]: !m[id] }));
  const nvReady = nvAvail && nvOn;

  useEffect(() => { void bridge.nvim?.available().then(setNvAvail).catch(() => {}); }, []);
  useEffect(() => { if (!nvReady) setNvOpen(false); }, [nvReady]);
  useEffect(() => {
    if (!nvReady) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'F' || e.altKey || e.metaKey) return;
      if (e.ctrlKey && e.shiftKey) { e.preventDefault(); e.stopPropagation(); setNvOpen((v) => !v); return; }
      if (e.ctrlKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], .nvim-panel'))) return;
      e.preventDefault(); setNvOpen((v) => !v);
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [nvReady]);
  const setEnabled = (v: boolean) => { setNvOn(v); localStorage.setItem('gooma.nvim.enabled', v ? '1' : '0'); };
  const external = () => {
    setNvOpen(false); setToast('Nvim tashqi terminalda ochildi'); setTimeout(() => setToast(''), 3500);
  };

  useEffect(() => {
    let dead = false;
    let handle: Handle | null = null;
    let offClick: (() => void) | null = null;
    let ro: ResizeObserver | null = null;
    const el = box.current!;
    createOffice(el, { width: el.clientWidth, height: el.clientHeight }).then((h) => {
      if (dead) { h.destroy(); return; }
      handle = h;
      for (const e of buffer) h.dispatch(e);
      sink.current = (e) => h.dispatch(e);
      offClick = h.onAgentClick(setDrawer);
      ro = new ResizeObserver(() => h.setSize(el.clientWidth, el.clientHeight));
      ro.observe(el);
    });
    return () => {
      dead = true; sink.current = null; offClick?.(); ro?.disconnect(); handle?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = () => {
    const t = text.trim(); if (!t) return;
    void bridge.send({ type: 'user.prompt', projectId: project.id, text: t }); setText('');
  };
  const answer = (approved: boolean) => {
    if (approval) void bridge.send({ type: 'approval.answer', requestId: approval.requestId, approved });
    onApprovalDone();
  };
  const u = state.usage;
  const used = Math.min(100, u?.limitUsedPct ?? 0);
  const saved = u ? Math.min(100 - used, (u.savedTokens / Math.max(1, u.inputTokens + u.outputTokens + u.savedTokens)) * 100) : 0;
  const pg = state.progress;
  const estimating = !!pg && (pg.phase === 'planning' || pg.phase === 'architecture' || (pg.remainingMin <= 0 && pg.progress < 100));
  const ag = drawer ? state.agents[drawer] : undefined;

  return (
    <div className="office">
      <header className="top">
        <Logo size={24} /><b className="pname">{project.name}</b>
        <div className="limit" title="Limit">
          <div className="bar"><i className="used" style={{ width: used + '%' }} /><i className="saved" style={{ width: saved + '%' }} /></div>
          <span className="tiny">{Math.round(used)}% ishlatildi{u ? ` · ${u.savedTokens.toLocaleString()} tejaldi` : ''}</span>
        </div>
        <button className={'ppill' + (pgOpen ? ' on' : '')} title="Progress" onClick={() => setPgOpen((v) => !v)}>
          <LayoutList size={16} />
          {state.progress ? <><span>{PHASES.find(([id]) => id === state.progress!.phase)?.[1]}</span><b>{Math.round(state.progress.progress)}%</b>
            <span className="tiny muted">{estimating ? 'baholanmoqda…' : `~${fmtMin(state.progress.remainingMin)} qoldi`}</span></> : <span>Progress</span>}
        </button>
        <button className="btn" onClick={onTogglePause}>{paused ? <><Play size={16} />Davom</> : <><Pause size={16} />Pauza</>}</button>
        <button className="btn" onClick={onTeam}><Users size={16} />Jamoa</button>
        {nvReady && <button className="btn" title="Shift+F" onClick={() => setNvOpen((v) => !v)}><SquareTerminal size={16} />Nvim</button>}
        {(
          <div className="cfgwrap">
            <button className="btn" aria-label="Sozlamalar" onClick={() => setCfg((v) => !v)}><Settings size={16} /></button>
            {cfg && <div className="cfgpop">
              {nvAvail && <label><input type="checkbox" checked={nvOn} onChange={(e) => setEnabled(e.target.checked)} /> Nvim (Shift+F)</label>}
              <button className="btn" style={{ marginTop: nvAvail ? 10 : 0 }} onClick={() => { setPhoneOpen(true); setCfg(false); }}><Smartphone size={16} />Telefon</button>
            </div>}
          </div>
        )}
        <button className={'btn sidebtn' + (side ? ' on' : '')} aria-label="Yon panel" title="Yon panel" onClick={() => setSide((v) => !v)}>
          <PanelRight size={16} />{state.choices.length > 0 && <span className="cbadge">{state.choices.length}</span>}
        </button>
        <UserMenu />
      </header>
      {phoneOpen && <RemoteModal onClose={() => setPhoneOpen(false)} />}
      <div className="body">
        <div className="canvas" ref={box}>
          {pgOpen && <ProgressPanel progress={state.progress} tasks={state.tasks} onClose={() => setPgOpen(false)} />}
          {toast && <div className="toast">{toast}</div>}
          {nvOpen && <NvimPanel cwd={project.path} onClose={() => setNvOpen(false)} onExternal={external} />}
        </div>
        {side && <div className="scrim" onClick={() => setSide(false)} />}
        <aside className={side ? 'show' : ''}>
          {state.choices.length > 0 && (
            <ChoiceStepper choices={state.choices} onPick={(c, optionId, custom) => {
              void bridge.send({ type: 'pm.choose', projectId: project.id, choiceId: c.id, optionId, custom });
              const a = custom ?? c.options.find((o) => o.id === optionId)?.title ?? '';
              setDecided((d) => [{ id: c.id, q: c.question, a }, ...d].slice(0, 20));
              onChoiceDone(c.id);
            }} />
          )}
          {decided.length > 0 && (
            <Section id="dec" icon={<CheckCircle2 size={16} />} title="Qarorlar" count={decided.length} open={secs.dec} onToggle={toggle}>
              {decided.map((d) => <div className="dchip" key={d.id}><span className="tiny muted">{d.q}</span><b>Tanlandi: {d.a}</b></div>)}
            </Section>
          )}
          <Section id="rep" icon={<FileText size={16} />} title="PM hisoboti" count={state.report?.summary.length} open={secs.rep} onToggle={toggle}>
            {state.report ? (<>
              <ul className="rlist">{state.report.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
              {state.report.needsFromUser.length > 0 && <div className="needs"><b>Sizdan kerak:</b><ul className="rlist">{state.report.needsFromUser.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
            </>) : <p className="tiny muted">Hisobot hali yo'q</p>}
          </Section>
          <Section id="tasks" icon={<ListChecks size={16} />} title="Kvestlar" count={state.tasks.length} open={secs.tasks} onToggle={toggle}>
            {state.tasks.length === 0 && <p className="tiny muted">Vazifalar yo'q</p>}
            {state.tasks.map((t) => (
              <div className="task" key={t.id}>
                <div className="rhead"><span>{t.title}</span><span className="tiny muted">{t.progress}%</span></div>
                <div className="bar thin"><i className={'used ' + t.status} style={{ width: t.progress + '%' }} /></div>
              </div>
            ))}
          </Section>
          <Section id="feed" icon={<Activity size={16} />} title="Faollik" count={state.feed.length} open={secs.feed} onToggle={toggle}>
            {state.feed.map((f, i) => (
              <div className="fi" key={i}><b style={{ color: f.color }}>{f.who}</b> {f.text}</div>
            ))}
          </Section>
        </aside>
        {drawer && (
          <div className="drawer">
            <div className="rhead"><b>{ag?.name ?? drawer}</b><button className="sq" aria-label="Yopish" onClick={() => setDrawer(null)}><X size={18} /></button></div>
            {ag && <div className="tiny muted">{ag.status}{ag.bubble ? ' · ' + ag.bubble : ''}</div>}
            <div className="log mono">{(state.logs[drawer] ?? []).slice().reverse().map((l, i) => <div key={i}>{l}</div>)}
              {!state.logs[drawer]?.length && <span className="muted">Log hali yo'q</span>}</div>
          </div>
        )}
      </div>
      <form className="prompt" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="PM ga oddiy yozing — masalan: savatga promo-kod qo‘sh" />
        <button className="btn primary" type="submit">PM ga yuborish<SendHorizontal size={18} /></button>
      </form>
      {approval && (
        <div className="modal"><div className="card">
          <h2 className="ih"><ShieldAlert size={22} color="#FF8A5C" />Ruxsat so‘ralmoqda</h2>
          <p className="tiny muted">{approval.agentId}</p>
          <pre className="mono">{approval.action}</pre>
          <p>{approval.reason}</p>
          <div className="row"><button className="btn" onClick={() => answer(false)}>Rad etish</button><button className="btn primary" onClick={() => answer(true)}>Ruxsat berish</button></div>
        </div></div>
      )}
    </div>
  );
}
