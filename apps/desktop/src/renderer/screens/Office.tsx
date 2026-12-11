import { useEffect, useRef, useState } from 'react';
import { kbEnabled, setKbEnabled } from '../hints';
import { createOffice } from '@gooma/office';
import type { ClaudeLimits, ApprovalRequest, OfficeEvent, Project } from '@gooma/shared';
import { MODEL_MODE_TITLES, ROLES, type SaverMode } from '@gooma/shared';
import { bridge } from '../bridge';
import { Logo } from '../Logo';
import { Pause, Play, Users, X, SquareTerminal, Settings, Smartphone, LayoutList, PanelRight, GitBranch, Cloud, Network, Trash2 } from 'lucide-react';
import { taskOfAgent } from '../state';
import { DeleteConfirm, MissingBar } from '../ProjectDanger';
import { Terminal } from '../Terminal';
import type { OfficeState } from '../state';
import { NvimPanel } from '../NvimPanel';
import { UserMenu } from '../auth';
import { RemoteModal } from '../RemoteModal';
import { ProgressPanel } from '../ProgressPanel';
import { ArchView } from '../ArchView';
import { LimitPill, hhmm } from '../LimitPill';
import { PHASES, fmtMin } from '../format';
import { SyncPill } from '../SyncPill';
import { TeamPanel } from '../TeamPanel';
import { CloudPanel } from '../CloudPanel';

const SW_KEY = 'gooma.sidebar.w';
const clampW = (n: number) => Math.min(720, Math.max(360, Math.round(n)));
type Handle = Awaited<ReturnType<typeof createOffice>>;
interface Props {
  project: Project;
  limits: ClaudeLimits | null;
  state: OfficeState;
  buffer: OfficeEvent[];
  sink: { current: ((e: OfficeEvent) => void) | null };
  paused: boolean;
  onTogglePause: () => void;
  approval: ApprovalRequest | null;
  onApprovalDone: () => void;
  onTeam: () => void;
  onChoiceDone: (id: string, answer?: string) => void;
  missing?: boolean; onDelete: () => void; onRelocate: () => void;
}

export function Office({ project, limits, state, buffer, sink, paused, onTogglePause, approval, onApprovalDone, onTeam, onChoiceDone, missing, onDelete, onRelocate }: Props) {
  const [delOpen, setDelOpen] = useState(false);
  const [tip, setTip] = useState<{ id: string; x: number; y: number } | null>(null);
  const stRef = useRef(state); stRef.current = state;
  const box = useRef<HTMLDivElement>(null);
  const [drawer, setDrawer] = useState<string | null>(null);
  const [recipient, setRecipient] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [nvAvail, setNvAvail] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [kb, setKb] = useState(kbEnabled);
  const [nvOn, setNvOn] = useState(() => localStorage.getItem('gooma.nvim.enabled') !== '0');
  const [nvOpen, setNvOpen] = useState(false);
  const [cfg, setCfg] = useState(false);
  const [autoPlan, setAutoPlan] = useState(!!project.autoApprovePlan);
  useEffect(() => setAutoPlan(!!project.autoApprovePlan), [project.id, project.autoApprovePlan]);
  const planOwner = state.team?.plan?.isOwner ?? true;
  const [dbLabel, setDbLabel] = useState('');
  useEffect(() => { void bridge.dbInfo?.().then((d) => setDbLabel(d.label), () => {}); }, []);
  const [pgOpen, setPgOpen] = useState(false);
  const [archOpen, setArchOpen] = useState(false);
  const [ghOpen, setGhOpen] = useState(false);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [side, setSide] = useState(false);
  const [sw, setSw] = useState(() => clampW(Number(localStorage.getItem(SW_KEY)) || 460));
  const nvReady = nvAvail && nvOn;

  useEffect(() => { void bridge.nvim?.available().then(setNvAvail).catch(() => {}); }, []);
  useEffect(() => { if (!nvReady) setNvOpen(false); }, [nvReady]);
  useEffect(() => {
    if (!nvReady) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'F' || e.altKey || e.metaKey) return;
      if (e.ctrlKey && e.shiftKey) { e.preventDefault(); e.stopPropagation(); setNvOpen((v) => !v); return; }
      if (e.ctrlKey || kbEnabled()) return; // Shift+F — klaviatura rejimida havola belgilari uchun
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], .nvim-panel'))) return;
      e.preventDefault(); setNvOpen((v) => !v);
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [nvReady]);
  const setEnabled = (v: boolean) => { setNvOn(v); localStorage.setItem('gooma.nvim.enabled', v ? '1' : '0'); };
  const showToast = (m: string) => { setToast(m); setTimeout(() => setToast(''), 3500); };
  const external = () => {
    setNvOpen(false); setToast('Nvim tashqi terminalda ochildi'); setTimeout(() => setToast(''), 3500);
  };

  useEffect(() => {
    let dead = false;
    let handle: Handle | null = null;
    let offClick: (() => void) | null = null; let offHover: (() => void) | null = null;
    let ro: ResizeObserver | null = null;
    const el = box.current!;
    createOffice(el, { width: el.clientWidth, height: el.clientHeight }).then((h) => {
      if (dead) { h.destroy(); return; }
      handle = h;
      for (const e of buffer) h.dispatch(e);
      sink.current = (e) => h.dispatch(e);
      offHover = h.onAgentHover((id, x, y) => setTip(id ? { id, x, y } : null));
      offClick = h.onAgentClick((id) => { setDrawer(id); setRecipient(id); setFocusTick((n) => n + 1); });
      ro = new ResizeObserver(() => h.setSize(el.clientWidth, el.clientHeight));
      ro.observe(el);
    });
    return () => {
      dead = true; sink.current = null; offClick?.(); offHover?.(); ro?.disconnect(); handle?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [mode, setMode] = useState<SaverMode>(project.saverMode ?? 'balanced');
  useEffect(() => { setMode(project.saverMode ?? 'balanced'); }, [project.id, project.saverMode]);
  const answer = (approved: boolean) => {
    if (approval) void bridge.send({ type: 'approval.answer', requestId: approval.requestId, approved });
    onApprovalDone();
  };
  const u = state.usage;
  const used = Math.min(100, u?.limitUsedPct ?? 0);
  const saved = u ? Math.min(100 - used, (u.savedTokens / Math.max(1, u.inputTokens + u.outputTokens + u.savedTokens)) * 100) : 0;
  const pg = state.progress;
  const ag = drawer ? state.agents[drawer] : undefined;
  const estimating = !!pg && (pg.phase === 'planning' || pg.phase === 'architecture' || (pg.remainingMin <= 0 && pg.progress < 100));

  return (
    <div className="office">
      <header className="top">
        <Logo size={24} /><b className="pname">{project.name}</b>
        <div className="limit" title="Limit">
          <div className="bar"><i className="used" style={{ width: used + '%' }} /><i className="saved" style={{ width: saved + '%' }} /></div>
          <span className="tiny">{Math.round(used)}% ishlatildi{u ? ` · ${u.savedTokens.toLocaleString()} tejaldi` : ''}</span>
        </div>
        <span className="chip" title={MODEL_MODE_TITLES[mode].long}>Model: {MODEL_MODE_TITLES[mode].name}</span>
        <LimitPill limits={limits} />
        <button className={'ppill' + (pgOpen ? ' on' : '')} title="Progress" onClick={() => setPgOpen((v) => !v)}>
          <LayoutList size={16} />
          {state.progress ? <><span>{PHASES.find(([id]) => id === state.progress!.phase)?.[1]}</span><b>{Math.round(state.progress.progress)}%</b>
            <span className="tiny muted">{estimating ? 'baholanmoqda…' : `~${fmtMin(state.progress.remainingMin)} qoldi`}</span></> : <span>Progress</span>}
        </button>
        <button className={'btn' + (archOpen ? ' on' : '')} title="Arxitektura sxemasi" onClick={() => setArchOpen((v) => !v)}><Network size={16} />Arxitektura</button>
        <SyncPill sync={state.sync} onClick={() => setGhOpen(true)} />
        <button className="btn" onClick={onTogglePause}>{paused ? <><Play size={16} />Davom</> : <><Pause size={16} />Pauza</>}</button>
        <button className="btn" onClick={onTeam}><Users size={16} />Jamoa</button>
        <button className="btn" title="Jamoa (GitHub)" onClick={() => setGhOpen(true)}><GitBranch size={16} />GitHub</button>
        <button className="btn" title="Bulut vazifalari" onClick={() => setCloudOpen(true)}><Cloud size={16} />Bulut</button>
        {nvReady && <button className="btn" title="Ctrl+Shift+F" onClick={() => setNvOpen((v) => !v)}><SquareTerminal size={16} />Nvim</button>}
        {(
          <div className="cfgwrap">
            <button className="btn" aria-label="Sozlamalar" onClick={() => setCfg((v) => !v)}><Settings size={16} /></button>
            {cfg && <div className="cfgpop">
              <div className="tiny muted" style={{ marginBottom: 6 }}>Model rejimi</div>
              <div style={{ display: 'grid', gap: 4, marginBottom: 10 }} role="radiogroup" aria-label="Model rejimi">
                {(['power', 'balanced', 'saver'] as const).map((m) => <label key={m}><input type="radio" name="mmode" checked={mode === m} onChange={() => { setMode(m); void bridge.send({ type: 'settings.update', projectId: project.id, saverMode: m }); }} /> {MODEL_MODE_TITLES[m].long}</label>)}
              </div>
              <label title={planOwner ? undefined : 'Faqat loyiha egasi o‘zgartira oladi'}><input type="checkbox" checked={autoPlan} disabled={!planOwner} onChange={(e) => { setAutoPlan(e.target.checked); void bridge.send({ type: 'settings.update', projectId: project.id, autoApprovePlan: e.target.checked }); }} /> Rejani avtomatik tasdiqlash</label>
              {nvAvail && <label><input type="checkbox" checked={nvOn} onChange={(e) => setEnabled(e.target.checked)} /> Nvim (Ctrl+Shift+F)</label>}
              <label><input type="checkbox" checked={kb} onChange={(e) => { setKb(e.target.checked); setKbEnabled(e.target.checked); }} /> Klaviatura rejimi (Vimium)</label>
              <button className="btn" style={{ marginTop: 10 }} onClick={() => { setPhoneOpen(true); setCfg(false); }}><Smartphone size={16} />Telefon</button>
              <button className="btn danger" style={{ marginTop: 10 }} onClick={() => { setDelOpen(true); setCfg(false); }}><Trash2 size={16} />Loyihani o‘chirish</button>
              {dbLabel && <div className="tiny muted" style={{ marginTop: 10 }}>Baza: {dbLabel}</div>}
            </div>}
          </div>
        )}
        <button className={'btn sidebtn' + (side ? ' on' : '')} aria-label="Yon panel" title="Yon panel" onClick={() => setSide((v) => !v)}>
          <PanelRight size={16} />{state.choices.length > 0 && <span className="cbadge">{state.choices.length}</span>}
        </button>
        <UserMenu />
      </header>
      {limits && (limits.status === 'rejected' || limits.fiveHour?.status === 'rejected' || limits.sevenDay?.status === 'rejected') && (() => {
        const w = limits.fiveHour?.status === 'rejected' ? limits.fiveHour : limits.sevenDay?.status === 'rejected' ? limits.sevenDay : limits.fiveHour ?? limits.sevenDay;
        return <div className="limban" role="alert">Limit tugadi{w ? ` — ${hhmm(w.resetsAt)} da avtomatik davom etadi` : ''}</div>;
      })()}
      {cloudOpen && <CloudPanel project={project} onClose={() => setCloudOpen(false)} />}
      {ghOpen && <TeamPanel project={project} state={state} onClose={() => setGhOpen(false)} />}
      {phoneOpen && <RemoteModal onClose={() => setPhoneOpen(false)} />}
      {delOpen && <DeleteConfirm project={project} onCancel={() => setDelOpen(false)} onConfirm={() => { setDelOpen(false); onDelete(); }} />}
      {missing && <div className="missbar wide"><MissingBar onRelocate={onRelocate} onDelete={() => setDelOpen(true)} /></div>}
      <div className="body" style={{ '--sw': sw + 'px' } as React.CSSProperties}>
        <div className="canvas" ref={box}>
          {tip && state.agents[tip.id] && <div className="robotip" style={{ left: tip.x + 14, top: tip.y + 14 }}>
            <b>{state.agents[tip.id].name}</b><div className="muted">{ROLES[state.agents[tip.id].role].title}</div>
            <div>{taskOfAgent(state.tasks, tip.id)?.title ?? 'Hozir bo‘sh'}</div></div>}
          {archOpen && <ArchView projectId={project.id} projectName={project.name} progress={state.progress} tasks={state.tasks} onClose={() => setArchOpen(false)} />}
          {pgOpen && <ProgressPanel onArch={() => { setPgOpen(false); setArchOpen(true); }} progress={state.progress} tasks={state.tasks} team={state.team} projectId={project.id} proposal={state.proposal} planBusy={state.planBusy} onClose={() => setPgOpen(false)} />}
          {toast && <div className="toast">{toast}</div>}
          {nvOpen && <NvimPanel cwd={project.path} onClose={() => setNvOpen(false)} onExternal={external} />}
        </div>
        {side && <div className="scrim" onClick={() => setSide(false)} />}
        <aside className={side ? 'show' : ''} aria-label="PM terminal">
          <div className="sresize" role="separator" aria-orientation="vertical" aria-label="Panel kengligi" aria-valuemin={360} aria-valuemax={720} aria-valuenow={sw} tabIndex={0}
            onPointerDown={(e) => {
              e.preventDefault(); const x0 = e.clientX, w0 = sw; const el = e.currentTarget; el.setPointerCapture(e.pointerId);
              const mv = (ev: PointerEvent) => setSw(clampW(w0 + x0 - ev.clientX));
              const up = (ev: PointerEvent) => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); localStorage.setItem(SW_KEY, String(clampW(w0 + x0 - ev.clientX))); };
              el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
            }}
            onDoubleClick={() => { setSw(460); localStorage.setItem(SW_KEY, '460'); }}
            onKeyDown={(e) => {
              const d = e.key === 'ArrowLeft' ? 24 : e.key === 'ArrowRight' ? -24 : 0; if (!d) return;
              e.preventDefault(); const w = clampW(sw + d); setSw(w); localStorage.setItem(SW_KEY, String(w));
            }} />
          <Terminal project={project} state={state} limits={limits} paused={paused} approval={approval}
            onTogglePause={onTogglePause} onTeam={onTeam} toast={showToast}
            onAnswerApproval={answer} onChoiceDone={onChoiceDone} recipient={recipient} onRecipient={setRecipient} focusTick={focusTick} />
        </aside>
        {drawer && (
          <div className="drawer">
            <div className="rhead"><b>{ag?.name ?? drawer}</b><button className="sq" aria-label="Yopish" onClick={() => setDrawer(null)}><X size={18} /></button></div>
            {ag && <div className="tiny muted">{ROLES[ag.role].title}{taskOfAgent(state.tasks, ag.id) ? ' · ' + taskOfAgent(state.tasks, ag.id)!.title : ''}</div>}
            {ag && <div className="tiny muted">{ag.status}{ag.bubble ? ' · ' + ag.bubble : ''}</div>}
            <div className="log mono">{(state.logs[drawer] ?? []).slice().reverse().map((l, i) => <div key={i}>{l}</div>)}
              {!state.logs[drawer]?.length && <span className="muted">Log hali yo'q</span>}</div>
          </div>
        )}
      </div>
    </div>
  );
}
