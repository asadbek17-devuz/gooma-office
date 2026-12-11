import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bot, Check, ChevronDown, ClipboardCheck, Gauge, MessageCircle, Network, Pause, Play, Send, Sparkles, Trash2, TrendingUp } from 'lucide-react';
import { ROLES } from '@gooma/shared';
import type { AgentInfo, ClaudeLimits, EngineCommand, PlanProposal, PmChoice, PmReport, Project, ProjectProgress } from '@gooma/shared';
import { ArchSheet } from './ArchSheet';
import { PlanCard } from './PlanCard';
import { Bar, ConnBar, Details, fmtMin } from './ui';
import { PHASE } from './App';
import type { ConnState } from './connection';

export type Feed = { at: string; who: string; text: string; color?: string };
export type Tab = 'chat' | 'progress' | 'plan' | 'control';
type Conn = { state: ConnState; host: string; error: string | null; retry: () => void; secure: boolean; online: boolean };

const AGENT_WORD: Record<string, string> = { idle: 'Bo‘sh', thinking: 'O‘ylayapti', working: 'Ishlayapti', testing: 'Sinayapti', reviewing: 'Tekshirayapti', reading: 'O‘qiyapti', walking: 'Ishga o‘tyapti', waiting: 'Kutyapti', done: 'Tugatdi', error: 'Xato' };
const BUSY = ['working', 'thinking', 'testing', 'reviewing', 'reading'];

type P = {
  project: Project; tab: Tab; setTab: (t: Tab) => void; onBack: () => void; conn: Conn;
  feed: Feed[]; setFeed: React.Dispatch<React.SetStateAction<Feed[]>>; report?: PmReport; choice?: PmChoice; clearChoice: () => void;
  progress?: ProjectProgress; proposal?: PlanProposal; planBusy: boolean; agents: Record<string, AgentInfo>; doing: Record<string, string>; missing: boolean; logs: Record<string, string[]>; limits: ClaudeLimits | null;
  send: (c: EngineCommand) => void; forget: () => void; mountStage: (el: HTMLDivElement, onAgent: (id: string) => void) => () => void; pending: number;
};

export function ProjectScreen(p: P) {
  const { project, tab, setTab, conn } = p;
  const [arch, setArch] = useState(false);
  const tabs: { id: Tab; label: string; icon: React.ReactNode; dot?: boolean }[] = [
    { id: 'chat', label: 'Chat', icon: <MessageCircle size={26} />, dot: !!p.choice },
    { id: 'progress', label: 'Progress', icon: <TrendingUp size={26} /> },
    { id: 'plan', label: 'Reja', icon: <ClipboardCheck size={26} />, dot: !!p.proposal },
    { id: 'control', label: 'Boshqaruv', icon: <Gauge size={26} /> },
  ];
  return (
    <div className="proj">
      <header className="ptop">
        <button className="back" aria-label="Orqaga" onClick={p.onBack}><ArrowLeft size={26} /></button>
        <div className="ptitle"><b>{project.name}</b><small>{project.status === 'paused' ? 'Pauzada' : p.progress ? PHASE[p.progress.phase] : 'Ishlayapti'}</small></div>
      </header>
      <ConnBar state={conn.state} host={conn.host} error={conn.error} onRetry={conn.retry} />
      <main className={`pmain ${tab}`} key={tab}>
        {p.missing && <div className="card" role="alert" style={{ borderColor: '#ff5a5a', color: '#ff9b9b' }}><b>Papka topilmadi</b><small>Loyiha to‘xtatildi. Kompyuterda papkani qayta tanlang yoki loyihani o‘chiring (Boshqaruv).</small></div>}
        {(tab === 'chat' || tab === 'progress') && <WhoList agents={p.agents} doing={p.doing} />}
        {tab === 'chat' && <ChatTab {...p} />}
        {tab === 'progress' && <ProgressTab {...p} onArch={() => setArch(true)} />}
        {tab === 'plan' && <PlanTab {...p} />}
        {tab === 'control' && <ControlTab {...p} />}
      </main>
      <nav className="tabbar" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            <span className="ti">{t.icon}{t.dot && <i className="dot" />}</span>{t.label}
          </button>
        ))}
      </nav>
      {arch && p.progress && <ArchSheet progress={p.progress} name={project.name} onClose={() => setArch(false)} />}
    </div>
  );
}

const ROLE_TITLE = (a: AgentInfo) => `${ROLES[a.role].title} — ${ROLES[a.role].description.split(/[,.]/)[0].toLowerCase()}`;
/** Kim nima qilyapti: ishlayotgan agentlar bir qatordan, bo'shlari yig'ilgan. */
function WhoList({ agents, doing }: { agents: Record<string, AgentInfo>; doing: Record<string, string> }) {
  const all = Object.values(agents);
  if (!all.length) return null;
  const busy = all.filter((a) => doing[a.id] || (a.status !== 'idle' && a.status !== 'done'));
  const idle = all.filter((a) => !busy.includes(a));
  return (
    <div className="card who" aria-label="Kim nima qilyapti">
      <h3>Kim nima qilyapti</h3>
      {busy.length === 0 && <small className="dim">Hozir hech kim ishlamayapti</small>}
      {busy.map((a) => (
        <div key={a.id} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '4px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><i style={{ width: 9, height: 9, borderRadius: '50%', background: ROLES[a.role].color, flex: 'none' }} /><b>{a.name}</b><span className="dim">{doing[a.id] ?? a.bubble ?? AGENT_WORD[a.status]}</span></div>
          <small className="dim">{ROLE_TITLE(a)}</small>
        </div>
      ))}
      {idle.length > 0 && <small className="dim">Bo‘sh: {idle.map((a) => a.name).join(', ')}</small>}
    </div>
  );
}

function ChatTab({ project, feed, setFeed, report, choice, clearChoice, send, agents, conn }: P) {
  const [text, setText] = useState('');
  const [custom, setCustom] = useState('');
  const [to, setTo] = useState('PM');
  const [pick, setPick] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [feed.length, choice]);
  const names = ['PM', ...Object.values(agents).filter((a) => a.role !== 'pm').map((a) => a.name)];
  const submit = () => {
    const t = text.trim(); if (!t) return;
    send({ type: 'user.prompt', projectId: project.id, text: to === 'PM' ? t : `[${to} ga] ${t}` });
    setFeed((f) => [...f, { at: new Date().toISOString(), who: 'Siz', text: to === 'PM' ? t : `${to}: ${t}` }]); setText('');
  };
  const choose = (optionId?: string, c?: string) => { if (!choice) return; send({ type: 'pm.choose', projectId: project.id, choiceId: choice.id, optionId, custom: c }); clearChoice(); setCustom(''); };
  return (
    <>
      <div className="msgs">
        {report && (
          <div className="bub pm report"><b className="who"><Sparkles size={16} />PM hisoboti</b>
            <ul>{report.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
            {report.needsFromUser.length > 0 && <><b>Sizdan kerak:</b><ul>{report.needsFromUser.map((s, i) => <li key={i}>{s}</li>)}</ul></>}</div>
        )}
        {feed.slice(-40).map((f, i) => f.who === 'Siz'
          ? <div key={i} className="bub me">{f.text}</div>
          : <div key={i} className="bub them"><b className="who" style={{ color: f.color ?? 'var(--o)' }}>{f.who}</b>{f.text}</div>)}
        {feed.length === 0 && !report && <div className="hint">Bu yerda PM va agentlar bilan yozishasiz. Pastdan xabar yozing.</div>}
        {choice && (
          <div className="bub pm quick">
            <b className="who">PM savoli</b><span className="q">{choice.question}</span>
            {choice.options.map((o, i) => (
              <button key={o.id} className="qr" onClick={() => choose(o.id)}>
                <span className="qn">{i + 1}</span><span className="qt"><b>{o.title}{o.recommended && <em>Tavsiya</em>}</b><small>{o.detail}</small></span>
              </button>
            ))}
            {choice.advice && <small className="advice">{choice.advice}</small>}
            {choice.allowCustom && <div className="row"><input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Boshqa javob…" />
              <button className="send" aria-label="Yuborish" disabled={!custom.trim()} onClick={() => choose(undefined, custom.trim())}><Check size={22} /></button></div>}
          </div>
        )}
        <div ref={end} />
      </div>
      {pick && <div className="pickr">{names.map((n) => <button key={n} className={n === to ? 'on' : ''} onClick={() => { setTo(n); setPick(false); }}>{n}</button>)}</div>}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <button type="button" className="rcpt" onClick={() => setPick((v) => !v)} aria-label="Kimga yozish">{to}<ChevronDown size={16} /></button>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`${to} ga yozing…`} enterKeyHint="send" />
        <button className="send" aria-label="Yuborish" disabled={!text.trim() || !conn.online}><Send size={22} /></button>
      </form>
    </>
  );
}

function Stage({ mountStage, onAgent }: { mountStage: P['mountStage']; onAgent: (id: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => mountStage(el.current!, onAgent), [mountStage, onAgent]);
  return <div ref={el} className="stage" />;
}

function ProgressTab({ progress, agents, logs, mountStage, onArch }: P & { onArch: () => void }) {
  const [sel, setSel] = useState<string | null>(null);
  const list = Object.values(agents);
  if (!progress) return <div className="card empty"><TrendingUp size={36} /><b>Hali ma’lumot yo‘q</b><span>Ish boshlangach progress shu yerda ko‘rinadi.</span></div>;
  return (
    <div className="stack">
      <div className="card hero">
        <div className="phase">{PHASE[progress.phase] ?? progress.phase}</div>
        <div className="big-pct">{Math.round(progress.progress)}<small>%</small></div>
        <Bar pct={progress.progress} />
        <div className="meta"><span>Sarflandi {fmtMin(progress.spentMin)}</span><span>{progress.phase === 'done' ? 'Tayyor' : `~${fmtMin(progress.remainingMin)} qoldi`}</span></div>
      </div>
      {progress.modules.length > 0 && <button className="big" onClick={onArch}><Network size={22} />Arxitektura</button>}
      <h2 className="h2">Modullar</h2>
      {progress.modules.map((m) => (
        <div key={m.id} className="card mod">
          <div className="between"><b>{m.name}</b><b className={m.progress >= 100 ? 'ok' : 'pc'}>{m.progress >= 100 ? <Check size={20} /> : `${m.progress}%`}</b></div>
          <Bar pct={m.progress} thin />
          {m.current && m.progress < 100 && <small>{m.current}</small>}
        </div>
      ))}
      <Details title="Batafsil: agentlar va ofis">
        {list.length === 0 && <div className="dim">Hozircha agent yo‘q</div>}
        {list.map((a) => (
          <button key={a.id} className={`agent ${sel === a.id ? 'on' : ''}`} onClick={() => setSel(sel === a.id ? null : a.id)}>
            <Bot size={20} /><b>{a.name}</b><span className={BUSY.includes(a.status) ? 'ok' : 'dim'}>{AGENT_WORD[a.status] ?? a.status}</span>
            {a.bubble && <small>{a.bubble}</small>}
          </button>
        ))}
        {sel && <pre className="logs">{(logs[sel] ?? []).join('\n') || 'Hozircha yozuv yo‘q'}</pre>}
        <Stage mountStage={mountStage} onAgent={setSel} />
      </Details>
    </div>
  );
}

function PlanTab({ project, proposal, planBusy, send }: P) {
  if (!proposal) return <div className="card empty"><ClipboardCheck size={36} /><b>Tasdiqlanadigan reja yo‘q</b><span>Arxitektor yangi reja tayyorlasa, shu yerda ko‘rinadi va sizdan tasdiq so‘raydi.</span></div>;
  return <PlanCard proposal={proposal} busy={planBusy}
    onApprove={(stack) => send({ type: 'plan.approve', projectId: project.id, stack })}
    onRevise={(t) => send({ type: 'plan.revise', projectId: project.id, text: t })}
    onCancel={() => send({ type: 'plan.cancel', projectId: project.id })} />;
}

const resetIn = (sec: number) => { const m = Math.max(0, Math.round((sec * 1000 - Date.now()) / 60000)); return m < 1 ? 'hozir' : `${fmtMin(m)} dan keyin`; };
function Gauge2({ label, w }: { label: string; w?: { utilization: number; resetsAt: number } }) {
  if (!w) return null;
  const left = Math.max(0, Math.round((1 - w.utilization) * 100));
  return <div className="gauge"><div className="between"><span>{label}</span><b className={left < 15 ? "badc" : left < 35 ? "warnc" : "ok"}>{100 - left}% ishlatildi</b></div><Bar pct={100 - left} /><small>{left}% qoldi</small><small>Yangilanadi: {resetIn(w.resetsAt)}</small></div>;
}

function ControlTab({ project, send, limits, conn, forget, onBack }: P) {
  const paused = project.status === 'paused';
  return (
    <div className="stack">
      <button className={`big ${paused ? 'pri' : ''} xl`} disabled={!conn.online} onClick={() => send({ type: paused ? 'project.resume' : 'project.pause', projectId: project.id })}>
        {paused ? <><Play size={28} />Davom ettirish</> : <><Pause size={28} />Pauza</>}
      </button>
      <small className="center dim">{paused ? 'Loyiha to‘xtatilgan. Davom ettirsangiz agentlar ishga qaytadi.' : 'Pauza agentlarni vaqtincha to‘xtatadi.'}</small>
      <div className="card"><h3>Claude limiti</h3>
        {limits?.fiveHour || limits?.sevenDay ? <><Gauge2 label="Shu 5 soat" w={limits.fiveHour} /><Gauge2 label="Shu hafta" w={limits.sevenDay} /></> : <span className="dim">Limit ma’lumoti hali kelmadi.</span>}
      </div>
      <div className="card"><h3>Sozlamalar</h3>
        <p className="dim">{conn.secure ? 'Ulanish kompyuter bilan shifrlangan.' : 'Hozir kompyuterga ulanmagan.'}</p>
        <button className="big bad" onClick={() => { if (confirm('Bu telefon kompyuterdan uziladi. Davom etasizmi?')) forget(); }}><Trash2 size={20} />Ulanishni o‘chirish</button></div>
      <div className="card"><h3>Loyiha</h3>
        <p className="dim">Loyiha gooma'dan o‘chiriladi. Kompyuterdagi fayllar o‘chirilmaydi.</p>
        <button className="big bad" disabled={!conn.online} onClick={() => { if (confirm('Loyiha gooma\'dan o‘chiriladi. Kompyuterdagi fayllar o‘chirilmaydi.')) { send({ type: 'project.delete', projectId: project.id }); onBack(); } }}><Trash2 size={20} />Loyihani o‘chirish</button></div>
      <Details><p className="dim">Kompyuter: {conn.host || '—'}</p><p className="dim">Loyiha papkasi: {project.path}</p></Details>
    </div>
  );
}
