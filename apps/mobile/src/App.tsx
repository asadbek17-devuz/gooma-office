import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, MessageCircleQuestion, Bot, Pause, Plus } from 'lucide-react';
import { createOffice, type OfficeHandle } from '@gooma/office';
import type { AgentInfo, ClaudeLimits, OfficeEvent, PlanProposal, PmChoice, PmReport, ProjectProgress } from '@gooma/shared';
import { MOCK_OFFICE, useRemotes } from './connection';
import { MOCK_COMPUTERS, MOCK_EVENTS, MOCK_INFO } from './mockOffice';
import { Logo } from './Logo';
import { PairScreen } from './PairScreen';
import { Bar, fmtMin } from './ui';
import { AddComputer, ComputerHeader, DirectOpenCard } from './Computers';
import { setDesktopTargets } from './desktopStore';
import { NewProject } from './NewProject';
import { ProjectScreen, type Feed, type Tab } from './Project';

export const PHASE: Record<string, string> = { planning: 'Rejalashtirilmoqda', architecture: 'Arxitektura', awaiting_approval: 'Tasdiq kutilmoqda', building: 'Qurilmoqda', testing: 'Sinovdan o‘tkazilmoqda', done: 'Tayyor' };
const MOCK_SCREEN = (MOCK_OFFICE && /[?&]screen=(\w+)/.exec(location.search)?.[1]) || 'home';
type By<T> = Record<string, T | undefined>;
type CFeed = Feed & { cid: string };
const K = (cid: string, id: string) => `${cid}|${id}`;
const ACTIVE = ['working', 'thinking', 'testing', 'reviewing', 'reading'];

export function App() {
  const [sel, setSel] = useState<{ cid: string; id: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [showHere, setShowHere] = useState(false);
  const [newFor, setNewFor] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<Tab>('chat');
  const [feed, setFeed] = useState<CFeed[]>([]);
  const [reports, setReports] = useState<By<PmReport>>({});
  const [choices, setChoices] = useState<By<PmChoice>>({});
  const [progresses, setProgresses] = useState<By<ProjectProgress>>({});
  const [proposals, setProposals] = useState<By<PlanProposal>>({});
  const [busyBy, setBusyBy] = useState<By<boolean>>({});
  const [logs, setLogs] = useState<Record<string, string[]>>({});
  const [agents, setAgents] = useState<Record<string, AgentInfo & { cid: string }>>({});
  const [limits, setLimits] = useState<By<ClaudeLimits>>({});
  const [missing, setMissing] = useState<Record<string, boolean>>({});
  const [removed, setRemoved] = useState<Record<string, boolean>>({});
  const [tasks, setTasks] = useState<Record<string, { title: string; assigneeId?: string; status: string }>>({});
  const office = useRef<OfficeHandle | null>(null);
  const stageCid = useRef<string | null>(null);
  const evlog = useRef<{ cid: string; e: OfficeEvent }[]>([]);
  function put<T>(set: React.Dispatch<React.SetStateAction<By<T>>>, key: string, v: T | undefined) { set((m) => ({ ...m, [key]: v })); }

  const apply = useCallback((cid: string, e: OfficeEvent) => {
    evlog.current.push({ cid, e }); if (evlog.current.length > 2500) evlog.current.splice(0, 500);
    if (stageCid.current === cid) office.current?.dispatch(e);
    switch (e.type) {
      case 'limits': put(setLimits, cid, e.limits); break;
      case 'feed': setFeed((f) => [...f.slice(-120), { ...e, cid }]); break;
      case 'report': put(setReports, K(cid, e.report.projectId), e.report); break;
      case 'pm.options': put(setChoices, K(cid, e.projectId), e.choice); break;
      case 'plan.proposal': { const { type: _t, projectId, ...pr } = e; put(setProposals, K(cid, projectId), pr); put<boolean>(setBusyBy, K(cid, projectId), false); break; }
      case 'plan.resolved': if (e.outcome === 'revising') put<boolean>(setBusyBy, K(cid, e.projectId), true); else { put(setProposals, K(cid, e.projectId), undefined); put<boolean>(setBusyBy, K(cid, e.projectId), false); } break;
      case 'progress': put(setProgresses, K(cid, e.progress.projectId), e.progress); break;
      case 'task.created': case 'task.updated': setTasks((t) => ({ ...t, [K(cid, e.task.id)]: { title: e.task.title, assigneeId: e.task.assigneeId, status: e.task.status } })); break;
      case 'project.missing': setMissing((m) => ({ ...m, [K(cid, e.projectId)]: e.missing })); break;
      case 'project.removed': setRemoved((m) => ({ ...m, [K(cid, e.projectId)]: true })); break;
      case 'agent.spawned': setAgents((a) => ({ ...a, [K(cid, e.agent.id)]: { ...e.agent, cid } })); break;
      case 'agent.status': setAgents((a) => (a[K(cid, e.agentId)] ? { ...a, [K(cid, e.agentId)]: { ...a[K(cid, e.agentId)], status: e.status, bubble: e.bubble ?? a[K(cid, e.agentId)].bubble } } : a)); break;
      case 'agent.removed': setAgents((a) => { const n = { ...a }; delete n[K(cid, e.agentId)]; return n; }); break;
      case 'agent.log': setLogs((l) => ({ ...l, [K(cid, e.agentId)]: [...(l[K(cid, e.agentId)] ?? []).slice(-7), e.text] })); break;
    }
  }, []);
  const onReady = useCallback((cid: string, h: OfficeEvent[]) => { for (const e of h) apply(cid, e); }, [apply]);
  const r = useRemotes(apply, onReady);
  const { computers, info } = r;
  useEffect(() => {
    setDesktopTargets(computers.filter((c) => info[c.id]?.state === 'online').map((c) => ({ cid: c.id, host: c.label, projects: info[c.id]!.projects.map((p) => ({ id: p.id, name: p.name, path: p.path })), send: (pid, text) => { r.send(c.id, { type: 'user.prompt', projectId: pid, text }); return true; } })));
  }, [computers, info]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    for (const c of computers) { const cr = info[c.id]?.created; if (cr) { setCreating(false); setNewFor(null); setSel({ cid: c.id, id: cr.id }); setTab('chat'); r.clearCreated(c.id); } }
    if (newFor && info[newFor]?.error) setCreating(false);
  }, [info]); // eslint-disable-line react-hooks/exhaustive-deps

  // Demo rejim: ikkita soxta kompyuter va hodisalar
  useEffect(() => {
    if (!MOCK_OFFICE) return;
    if (MOCK_SCREEN === 'pair') return;
    r.mock(MOCK_COMPUTERS, MOCK_INFO);
    MOCK_EVENTS.forEach(([cid, e]) => apply(cid, e));
    if (['chat', 'progress', 'plan', 'control'].includes(MOCK_SCREEN)) { setSel({ cid: 'c1', id: 'p1' }); setTab(MOCK_SCREEN as Tab); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Ofis sahnasi faqat "Batafsil" ochilganda yaratiladi; shu kompyuterning oldingi hodisalari qayta o'ynatiladi. */
  const mountStage = useCallback((cid: string, el: HTMLDivElement, onAgent: (id: string) => void) => {
    let h: OfficeHandle | undefined, dead = false;
    createOffice(el).then((o) => { if (dead) { o.destroy(); return; } h = o; office.current = o; stageCid.current = cid; o.onAgentClick(onAgent); evlog.current.forEach((x) => { if (x.cid === cid) o.dispatch(x.e); }); }).catch(() => {});
    return () => { dead = true; office.current = null; stageCid.current = null; h?.destroy(); };
  }, []);

  const doPair = (input: string) => { const ok = r.pair(input); if (ok) setAdding(false); return ok; };
  const workingOf = (cid: string) => Object.values(agents).filter((a) => a.cid === cid && a.role !== 'pm' && ACTIVE.includes(a.status)).length;
  const pendingOf = (k: string) => (choices[k] ? 1 : 0) + (proposals[k] ? 1 : 0) + (reports[k]?.needsFromUser.length ?? 0);

  if (newFor) {
    const nc = computers.find((c) => c.id === newFor);
    if (nc) return <NewProject host={nc.label} busy={creating} error={info[nc.id]?.error ?? null} onBack={() => { setNewFor(null); setCreating(false); }}
      onCreate={(req) => { setCreating(true); if (!r.create(nc.id, req)) setCreating(false); }} />;
  }
  if (computers.length === 0 || adding) return <PairScreen onPair={doPair} error={r.pairError} onBack={computers.length ? () => setAdding(false) : undefined} />;

  const comp = sel && computers.find((c) => c.id === sel.cid);
  const project = comp && info[comp.id]?.projects.find((p) => p.id === sel!.id);
  if (comp && project && sel) {
    const k = K(sel.cid, sel.id); const ci = info[comp.id];
    const myAgents: Record<string, AgentInfo> = {}, myLogs: Record<string, string[]> = {};
    const doing: Record<string, string> = {};
    for (const [key, t] of Object.entries(tasks)) if (key.startsWith(comp.id + '|') && t.status === 'in_progress' && t.assigneeId) doing[t.assigneeId] = t.title;
    for (const a of Object.values(agents)) if (a.cid === comp.id) { myAgents[a.id] = a; myLogs[a.id] = logs[K(comp.id, a.id)] ?? []; }
    return (
      <ProjectScreen project={project} tab={tab} setTab={setTab} onBack={() => setSel(null)}
        conn={{ state: ci.state, host: comp.label, error: ci.error, retry: () => r.retry(comp.id), secure: ci.state === 'online', online: ci.state === 'online' }}
        feed={feed.filter((f) => f.cid === comp.id)} setFeed={((fn: React.SetStateAction<Feed[]>) => setFeed((all) => {
          const mine = all.filter((f) => f.cid === comp.id); const rest = all.filter((f) => f.cid !== comp.id);
          const next = typeof fn === 'function' ? fn(mine) : fn; return [...rest, ...next.map((f) => ({ ...f, cid: comp.id }))];
        })) as React.Dispatch<React.SetStateAction<Feed[]>>}
        report={reports[k]} choice={choices[k]} clearChoice={() => put(setChoices, k, undefined)}
        progress={progresses[k]} proposal={proposals[k]} planBusy={!!busyBy[k]} missing={!!missing[k]} agents={myAgents} doing={doing} logs={myLogs} limits={limits[comp.id] ?? null}
        send={(c) => r.send(comp.id, c)} forget={() => { r.remove(comp.id); setSel(null); }} mountStage={(el, onAgent) => mountStage(comp.id, el, onAgent)} pending={pendingOf(k)} />
    );
  }
  return (
    <div className="screen">
      <header className="top"><Logo /></header>
      <h1 className="h1">Barcha loyihalar</h1>
      {r.direct && computers.length === 1 && !showHere && <DirectOpenCard host={r.direct.host} secret={r.direct.secret} onUseHere={() => setShowHere(true)} />}
      {computers.map((c) => {
        const ci = info[c.id] ?? { state: 'connecting' as const, failed: 0, error: null, projects: [] };
        return (
          <section key={c.id} className="csec">
            <ComputerHeader c={c} info={ci} onRetry={() => r.retry(c.id)} onRename={(l) => r.rename(c.id, l)} onRemove={() => r.remove(c.id)} onManual={(u) => r.setManual(c.id, u)} />
            {ci.state === 'online' && ci.projects.length === 0 && <div className="card empty"><Bot size={36} /><b>Hozircha loyiha yo‘q</b><span>Kompyuterdagi gooma’da loyiha yarating — u shu yerda ko‘rinadi.</span></div>}
            {ci.state === 'online' && <button className="big" onClick={() => setNewFor(c.id)}><Plus size={22} />Yangi loyiha</button>}
            {ci.projects.filter((p) => !removed[K(c.id, p.id)]).map((p) => {
              const k = K(c.id, p.id); const pr = progresses[k]; const pend = pendingOf(k); const paused = p.status === 'paused'; const w = workingOf(c.id);
              return (
                <button key={k} className="pcard" onClick={() => { setSel({ cid: c.id, id: p.id }); setTab(proposals[k] ? 'plan' : 'chat'); }}>
                  <div className="between"><b className="pname">{p.name}</b><ChevronRight size={24} className="dim" /></div>
                  <div className="phase">{paused ? <><Pause size={16} />Pauzada</> : pr ? PHASE[pr.phase] ?? pr.phase : 'Ma’lumot kutilmoqda…'}</div>
                  {pr && <><div className="big-pct">{Math.round(pr.progress)}<small>%</small></div><Bar pct={pr.progress} />
                    <div className="meta"><span>{pr.phase === 'done' ? 'Tayyor' : `~${fmtMin(pr.remainingMin)} qoldi`}</span>{!paused && w > 0 && <span><Bot size={16} />{w} ta agent ishlayapti</span>}</div></>}
                  {pend > 0 && <div className="badge"><MessageCircleQuestion size={18} />PM javob kutyapti ({pend})</div>}
                </button>
              );
            })}
          </section>
        );
      })}
      <AddComputer onClick={() => setAdding(true)} />
    </div>
  );
}
