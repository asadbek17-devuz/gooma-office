import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Send, Monitor, Sparkles, Check, Lock, Settings, X } from 'lucide-react';
import { createOffice, type OfficeHandle } from '@gooma/office';
import { LOGO_OO_PATH, type AgentInfo, type OfficeEvent, type PlanProposal, type PmChoice, type PmReport, type ClaudeLimits, type ProjectProgress } from '@gooma/shared';
import { Capacitor } from '@capacitor/core';
import { useRemote } from './connection';
import { Logo } from './Logo';
import { PairScreen } from './PairScreen';
import { ArchSheet } from './ArchSheet';
import { PlanCard } from './PlanCard';

type Feed = { at: string; who: string; text: string; color?: string };
const PHASE: Record<string, string> = { planning: 'Rejalash', architecture: 'Arxitektura', awaiting_approval: 'Tasdiq kutilmoqda', building: 'Qurilish', testing: 'Test', done: 'Tayyor' };

export function App() {
  const [pid, setPid] = useState<string | null>(null);
  const [feed, setFeed] = useState<Feed[]>([]);
  const [report, setReport] = useState<PmReport | null>(null);
  const [choice, setChoice] = useState<PmChoice | null>(null);
  const [progress, setProgress] = useState<ProjectProgress | null>(null);
  const [logs, setLogs] = useState<Record<string, string[]>>({});
  const [agents, setAgents] = useState<Record<string, AgentInfo>>({});
  const [sel, setSel] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [custom, setCustom] = useState('');
  const [limits, setLimits] = useState<ClaudeLimits | null>(null);
  const [settings, setSettings] = useState(false);
  const [arch, setArch] = useState(false);
  const [proposal, setProposal] = useState<PlanProposal | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const office = useRef<OfficeHandle | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const pidRef = useRef<string | null>(null);
  pidRef.current = pid;

  const apply = useCallback((e: OfficeEvent) => {
    office.current?.dispatch(e);
    switch (e.type) {
      case 'limits': setLimits(e.limits); break;
      case 'feed': setFeed((f) => [...f.slice(-80), e]); break;
      case 'report': if (!pidRef.current || e.report.projectId === pidRef.current) setReport(e.report); break;
      case 'pm.options': if (!pidRef.current || e.projectId === pidRef.current) setChoice(e.choice); break;
      case 'plan.proposal': if (!pidRef.current || e.projectId === pidRef.current) { const { type: _t, projectId: _p, ...pr } = e; setProposal(pr); setPlanBusy(false); } break;
      case 'plan.resolved': if (!pidRef.current || e.projectId === pidRef.current) { if (e.outcome === 'revising') setPlanBusy(true); else { setProposal(null); setPlanBusy(false); } } break;
      case 'progress': if (!pidRef.current || e.progress.projectId === pidRef.current) setProgress(e.progress); break;
      case 'agent.spawned': setAgents((a) => ({ ...a, [e.agent.id]: e.agent })); break;
      case 'agent.removed': setAgents((a) => { const n = { ...a }; delete n[e.agentId]; return n; }); break;
      case 'agent.log': setLogs((l) => ({ ...l, [e.agentId]: [...(l[e.agentId] ?? []).slice(-7), e.text] })); break;
    }
  }, []);
  const buffer = useRef<OfficeEvent[]>([]);
  const onEvent = useCallback((e: OfficeEvent) => { if (office.current) apply(e); else buffer.current.push(e); }, [apply]);
  const onReady = useCallback((h: OfficeEvent[]) => { for (const e of h) onEvent(e); }, [onEvent]);
  const { online, secure, projects, error, send, forget, pair, unpaired } = useRemote(onEvent, onReady);

  useEffect(() => { if (!pid && projects.length) setPid(projects[0].id); }, [projects, pid]);
  useEffect(() => {
    let h: OfficeHandle | undefined, dead = false;
    createOffice(box.current!).then((o) => {
      if (dead) { o.destroy(); return; }
      h = o; office.current = o;
      o.onAgentClick((id) => setSel(id));
      const b = buffer.current; buffer.current = []; b.forEach(apply);
    });
    return () => { dead = true; office.current = null; h?.destroy(); };
  }, [apply]);

  const project = projects.find((p) => p.id === pid);
  const paused = project?.status === 'paused';
  const toggle = () => { if (!pid) return; send({ type: paused ? 'project.resume' : 'project.pause', projectId: pid }); };
  const prompt = () => { if (!pid || !text.trim()) return; send({ type: 'user.prompt', projectId: pid, text: text.trim() }); setFeed((f) => [...f, { at: new Date().toISOString(), who: 'Siz', text: text.trim() }]); setText(''); };
  const choose = (optionId?: string, c?: string) => { if (!pid || !choice) return; send({ type: 'pm.choose', projectId: pid, choiceId: choice.id, optionId, custom: c }); setChoice(null); setCustom(''); };
  const selLog = useMemo(() => (sel ? logs[sel] ?? [] : []), [sel, logs]);

  if (unpaired && Capacitor.isNativePlatform()) return <PairScreen onPair={pair} error={error} />;
  return (
    <div className="app">
      <header>
        <Logo />
        <div className={`status ${online ? 'on' : 'off'}`}><Monitor size={14} />{online ? 'Kompyuter ulangan' : 'Ulanmagan'}</div>
        {limits?.fiveHour && <div className="status on" title="Claude limiti">Limit: {Math.max(0, Math.round((1 - limits.fiveHour.utilization) * 100))}% qoldi</div>}
        {secure && <div className="secure"><Lock size={13} />Shifrlangan ulanish</div>}
        <button className="icon gear" aria-label="Sozlamalar" onClick={() => setSettings(true)}><Settings size={16} /></button>
      </header>
      {settings && (
        <div className="modal" onClick={() => setSettings(false)}>
          <div className="panel" onClick={(e) => e.stopPropagation()}>
            <div className="between"><h3>Sozlamalar</h3><button className="icon" aria-label="Yopish" onClick={() => setSettings(false)}><X size={16} /></button></div>
            <p className="dim">{secure ? 'Ulanish uchdan-uchga shifrlangan.' : 'Hozir ulanmagan.'}</p>
            <button className="danger" onClick={() => { if (confirm('Bu qurilma kompyuterdan uziladi. Davom etasizmi?')) { forget(); setSettings(false); } }}>Ulanishni o‘chirish</button>
          </div>
        </div>
      )}
      {arch && progress && <ArchSheet progress={progress} name={project?.name ?? ''} onClose={() => setArch(false)} />}
      {error && <div className="err">{error}</div>}
      <div className="chips">
        {projects.map((p) => <button key={p.id} className={p.id === pid ? 'chip on' : 'chip'} onClick={() => { setPid(p.id); setProgress(null); setChoice(null); setProposal(null); setPlanBusy(false); setReport(null); }}>{p.name}</button>)}
        {pid && <button className="chip ctl" onClick={toggle}>{paused ? <><Play size={14} />Davom</> : <><Pause size={14} />Pauza</>}</button>}
      </div>

      {report && (
        <section className="card orange">
          <h3><Sparkles size={15} />PM hisoboti</h3>
          <ul>{report.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
          {report.needsFromUser.length > 0 && <><b>Sizdan kerak:</b><ul>{report.needsFromUser.map((s, i) => <li key={i}>{s}</li>)}</ul></>}
        </section>
      )}

      {proposal && pid && <PlanCard proposal={proposal} busy={planBusy}
        onApprove={(stack) => send({ type: 'plan.approve', projectId: pid, stack })}
        onRevise={(t) => send({ type: 'plan.revise', projectId: pid, text: t })}
        onCancel={() => send({ type: 'plan.cancel', projectId: pid })} />}

      {choice && (
        <section className="card">
          <h3>{choice.question}</h3>
          {choice.options.map((o) => (
            <button key={o.id} className="opt" onClick={() => choose(o.id)}>
              <div><b>{o.title}</b>{o.recommended && <span className="tag">Tavsiya</span>}</div>
              <small>{o.detail}</small>
            </button>
          ))}
          <p className="advice">{choice.advice}</p>
          {choice.allowCustom && (
            <div className="row"><input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Boshqa javob..." />
              <button className="icon" disabled={!custom.trim()} onClick={() => choose(undefined, custom.trim())}><Check size={18} /></button></div>
          )}
        </section>
      )}

      {progress && (
        <section className="card">
          <div className="between"><h3>{PHASE[progress.phase] ?? progress.phase}</h3><b className="pct">{Math.round(progress.progress)}%</b></div>
          <div className="bar"><i style={{ width: `${progress.progress}%` }} /></div>
          <small>Sarflandi {progress.spentMin} daq · Qoldi ~{progress.remainingMin} daq</small>
          {progress.modules.length > 0 && <button className="chip" style={{ marginTop: 8 }} onClick={() => setArch(true)}>Arxitektura</button>}
          <div className="mods">{progress.modules.map((m) => (
            <div key={m.id} className="mod"><div className="between"><span>{m.name}</span><small>{m.progress}%</small></div><div className="bar thin"><i style={{ width: `${m.progress}%` }} /></div></div>
          ))}</div>
        </section>
      )}

      <section className="office">
        <div ref={box} className="stage" />
        {sel && (
          <div className="sheet" onClick={() => setSel(null)}>
            <b>{agents[sel]?.name ?? sel}</b>
            {selLog.length ? selLog.map((l, i) => <div key={i}>{l}</div>) : <div className="dim">Hozircha yozuv yo‘q</div>}
          </div>
        )}
      </section>

      <section className="chat">
        {feed.slice(-30).map((f, i) => <div key={i} className="msg"><b style={{ color: f.color ?? '#FF5A1F' }}>{f.who}</b> {f.text}</div>)}
      </section>

      <form className="input" onSubmit={(e) => { e.preventDefault(); prompt(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="PM ga yozing..." enterKeyHint="send" />
        <button className="icon" disabled={!text.trim() || !online}><Send size={18} /></button>
      </form>
    </div>
  );
}
