import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ClaudeLimits, ApprovalRequest, OfficeEvent, Project, ProjectLiveStatus, ScopedEvent } from '@gooma/shared';
import { bridge, users } from './bridge';
import { AuthGate, LockScreen, UserCtx } from './auth';
import type { UserPublic } from '@gooma/shared';
import { initialState, multiReducer, pidOf, pushBuffer } from './state';
import type { OfficeState } from './state';
import { Login } from './screens/Login';
import { TeamBuilder } from './screens/TeamBuilder';
import { Projects } from './screens/Projects';
import { Office } from './screens/Office';
import { Admin } from './screens/Admin';
import { TabBar } from './TabBar';
import { HintsOverlay, NAV_EVENT } from './HintsOverlay';
import type { Tone } from './TabBar';

type Screen = 'boot' | 'login' | 'projects' | 'team' | 'office' | 'admin';
const ACTIVE = new Set(['working', 'thinking', 'testing', 'reviewing', 'reading', 'walking']);

function derive(id: string, s: OfficeState | undefined): ProjectLiveStatus {
  const ags = Object.values(s?.agents ?? {});
  return {
    projectId: id, phase: s?.progress?.phase ?? 'planning', progress: s?.progress?.progress ?? 0,
    remainingMin: s?.progress?.remainingMin ?? 0, activeAgents: ags.filter((a) => ACTIVE.has(a.status)).length,
    totalAgents: ags.length, lastActivity: s?.feed[0] ? `${s.feed[0].who}: ${s.feed[0].text}` : undefined, needsUser: s?.choices.length ?? 0,
  };
}

const IDLE_MS = 15 * 60_000;

export function App() {
  const [k, setK] = useState(0);
  const [note, setNote] = useState('');
  useEffect(() => bridge.remote?.onCreated?.((name) => { setNote(`Telefondan yangi loyiha yaratildi: ${name}`); setTimeout(() => setNote(''), 5000); }), []);
  return <><AppInner key={k} reset={() => setK((x) => x + 1)} /><HintsOverlay />{note && <div className="toast" style={{ position: 'fixed', zIndex: 99 }}>{note}</div>}</>;
}

function AppInner({ reset }: { reset: () => void }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [locked, setLocked] = useState(false);
  const [gate, setGate] = useState(false);
  const lastActive = useRef(Date.now());
  const [screen, setScreen] = useState<Screen>('boot');
  const [projects, setProjects] = useState<Project[]>([]);
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [states, dispatch] = useReducer(multiReducer, {});
  const [limits, setLimits] = useState<ClaudeLimits | null>(null);
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  const [statusOv, setStatusOv] = useState<Record<string, Project['status']>>({});
  const [engineLive, setEngineLive] = useState<Record<string, ProjectLiveStatus>>({});
  const [unread, setUnread] = useState<Set<string>>(new Set());
  const buffers = useRef(new Map<string, OfficeEvent[]>());
  const sink = useRef<((e: OfficeEvent) => void) | null>(null);
  const activeRef = useRef<string | null>(null);
  const screenRef = useRef<Screen>('boot');
  const hist = useRef<{ list: Screen[]; i: number }>({ list: [], i: -1 });
  const navigating = useRef(false);
  activeRef.current = activeId; screenRef.current = screen;

  useEffect(() => {
    if (screen === 'boot' || screen === 'login') return;
    const h = hist.current;
    if (navigating.current) { navigating.current = false; return; }
    if (h.list[h.i] === screen) return;
    h.list = [...h.list.slice(0, h.i + 1), screen].slice(-30); h.i = h.list.length - 1;
  }, [screen]);
  useEffect(() => {
    const on = (e: Event) => {
      const h = hist.current; const d = (e as CustomEvent<number>).detail;
      const ni = h.i + d; const sc = h.list[ni];
      if (!sc || (sc === 'office' && !activeRef.current)) return;
      h.i = ni; navigating.current = true; setScreen(sc);
    };
    window.addEventListener(NAV_EVENT, on);
    return () => window.removeEventListener(NAV_EVENT, on);
  }, []);

  const buf = (id: string) => { let b = buffers.current.get(id); if (!b) { b = []; buffers.current.set(id, b); } return b; };
  const refresh = useCallback(() => bridge.listProjects().then(setProjects).catch(() => {}), []);

  const fromEngine = useCallback((e: ScopedEvent) => {
    if (e.type === 'limits') { setLimits(e.limits); return; }
    const pid = pidOf(e, activeRef.current);
    if (!pid) return;
    pushBuffer(buf(pid), e);
    dispatch({ type: 'event', pid, e });
    if (pid === activeRef.current && screenRef.current === 'office') sink.current?.(e);
    else if (e.type === 'feed') setUnread((u) => (u.has(pid) ? u : new Set(u).add(pid)));
  }, []);

  useEffect(() => {
    const a = bridge.onEvent(fromEngine);
    const b = bridge.onApproval(setApproval);
    users.lockState().then((s) => { if (s.user) { setUser(s.user); setLocked(s.locked); } else setGate(true); }, () => setGate(true));
    return () => { a(); b(); };
  }, [fromEngine]);

  useEffect(() => {
    if (!user) return;
    void refresh();
    bridge.auth.status().then((s) => setScreen(s.loggedIn ? 'projects' : 'login'), () => setScreen('login'));
  }, [user, refresh]);

  const lock = useCallback(() => { void users.lock().then(() => setLocked(true)); }, []);
  const logout = useCallback(() => { void users.logout().finally(reset); }, [reset]);

  // Bo'sh turganda 15 daqiqadan keyin avtomatik qulflash
  useEffect(() => {
    if (!user || locked) return;
    const mark = () => { lastActive.current = Date.now(); };
    const evs = ['pointerdown', 'mousemove', 'keydown', 'wheel'] as const;
    evs.forEach((n) => window.addEventListener(n, mark, { passive: true }));
    lastActive.current = Date.now();
    const t = setInterval(() => { if (Date.now() - lastActive.current > IDLE_MS) lock(); }, 20_000);
    return () => { evs.forEach((n) => window.removeEventListener(n, mark)); clearInterval(t); };
  }, [user, locked, lock]);

  useEffect(() => {
    if (screen !== 'projects') return;
    const tick = () => {
      void refresh();
      void bridge.liveStatus?.().then((l) => setEngineLive(Object.fromEntries(l.map((x) => [x.projectId, x]))), () => {});
    };
    tick();
    const t = setInterval(tick, 3000);
    return () => clearInterval(t);
  }, [screen, refresh]);

  const live = useMemo(() => {
    const r: Record<string, ProjectLiveStatus> = {};
    for (const p of projects) r[p.id] = { ...derive(p.id, states[p.id]), ...engineLive[p.id] };
    return r;
  }, [projects, states, engineLive]);

  const statusOf = useCallback((p: Project): Project['status'] =>
    live[p.id]?.phase === 'done' && live[p.id].progress >= 100 ? 'done' : statusOv[p.id] ?? p.status, [live, statusOv]);

  const activate = useCallback((id: string) => {
    setActiveId(id); setScreen('office');
    setUnread((u) => { if (!u.has(id)) return u; const n = new Set(u); n.delete(id); return n; });
  }, []);
  const openMany = useCallback((ps: Project[]) => {
    if (!ps.length) return;
    setProjects((cur) => cur.some((c) => ps.some((p) => p.id === c.id)) ? cur : [...cur, ...ps]);
    setOpenIds((ids) => [...ids, ...ps.map((p) => p.id).filter((id) => !ids.includes(id))]);
    for (const p of ps) if (!buffers.current.has(p.id)) void bridge.send({ type: 'project.open', projectId: p.id });
    activate(ps[0].id);
  }, [activate]);
  const closeTab = useCallback((id: string) => {
    void bridge.send({ type: 'project.close', projectId: id });
    const idx = openIds.indexOf(id);
    const rest = openIds.filter((x) => x !== id);
    setOpenIds(rest);
    if (activeId === id) { const nx = rest[Math.min(idx, rest.length - 1)]; if (nx) activate(nx); else { setActiveId(null); setScreen('projects'); } }
  }, [openIds, activeId, activate]);
  const togglePause = useCallback((p: Project) => {
    const paused = statusOf(p) === 'paused';
    void bridge.send({ type: paused ? 'project.resume' : 'project.pause', projectId: p.id });
    setStatusOv((o) => ({ ...o, [p.id]: paused ? 'running' : 'paused' }));
  }, [statusOf]);
  const removeProject = useCallback((p: Project) => {
    void bridge.send({ type: 'project.delete', projectId: p.id });
    setProjects((cur) => cur.filter((x) => x.id !== p.id));
    setOpenIds((ids) => ids.filter((x) => x !== p.id));
    setActiveId((a) => (a === p.id ? null : a));
    setScreen('projects');
  }, []);
  const relocateProject = useCallback(async (p: Project) => {
    const dir = (await window.gooma?.os?.pickFolder()) ?? null;
    if (!dir) return;
    await bridge.send({ type: 'project.relocate', projectId: p.id, path: dir });
    void refresh();
  }, [refresh]);
  const bulk = (run: boolean) => {
    void bridge.send({ type: run ? 'projects.runAll' : 'projects.pauseAll' });
    setStatusOv(Object.fromEntries(projects.filter((p) => statusOf(p) !== 'done').map((p) => [p.id, run ? 'running' : 'paused'])));
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.metaKey || openIds.length === 0) return;
      let next: string | undefined;
      if (e.key === 'Tab') {
        const i = openIds.indexOf(activeId ?? '');
        next = openIds[(i + (e.shiftKey ? -1 : 1) + openIds.length) % openIds.length];
      } else if (!e.shiftKey && /^[1-9]$/.test(e.key)) next = openIds[Number(e.key) - 1];
      else return;
      e.preventDefault();
      if (next) activate(next);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [openIds, activeId, activate]);

  const created = async (name: string) => {
    const list = await bridge.listProjects();
    setProjects(list);
    const p = list.filter((x) => x.name === name).sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0] ?? list[0];
    if (p) openMany([p]); else setScreen('projects');
  };

  const cloned = async (id: string) => {
    const list = await bridge.listProjects();
    setProjects(list);
    const p = list.find((x) => x.id === id);
    if (p) openMany([p]);
  };

  if (!user) return gate ? <AuthGate onDone={setUser} /> : <div className="center muted">…</div>;
  const view = body();
  return (
    <UserCtx.Provider value={{ user, lock, logout, openAdmin: () => setScreen('admin') }}>
      {view}
      {locked && <LockScreen user={user} onUnlocked={() => setLocked(false)} onLogout={logout} />}
    </UserCtx.Provider>
  );

  function body() {
  if (screen === 'boot') return <div className="center muted">…</div>;
  if (screen === 'login') return <Login onDone={() => setScreen('projects')} />;
  if (screen === 'admin') return <Admin onBack={() => setScreen(openIds.length && activeId ? 'office' : 'projects')} />;
  if (screen === 'team') return <TeamBuilder onCreated={created} onBack={() => setScreen('projects')} />;
  const project = projects.find((p) => p.id === activeId);
  if (screen === 'office' && project) {
    const tabs = openIds.map((id) => projects.find((p) => p.id === id)).filter((p): p is Project => !!p);
    const tone = (p: Project): Tone => statusOf(p);
    return (
      <div className="shell">
        <TabBar tabs={tabs} activeId={activeId} live={live} tone={tone} unread={unread}
          onSelect={activate} onClose={closeTab} onAdd={() => setScreen('projects')} />
        <Office key={project.id} limits={limits} project={project} state={states[project.id] ?? initialState} buffer={buf(project.id)} sink={sink}
          paused={statusOf(project) === 'paused'} onTogglePause={() => togglePause(project)}
          approval={approval} onApprovalDone={() => setApproval(null)} onTeam={() => setScreen('projects')}
          missing={!!live[project.id]?.missing} onDelete={() => removeProject(project)} onRelocate={() => void relocateProject(project)}
          onChoiceDone={(id, answer) => dispatch({ type: 'choice.done', pid: project.id, id, answer })} />
      </div>
    );
  }
  return <Projects limits={limits} list={projects} live={live} openIds={openIds} statusOf={statusOf} onNew={() => setScreen('team')}
    onOpen={(p) => openMany([p])} onOpenMany={openMany} onToggle={togglePause} onRunAll={() => bulk(true)} onPauseAll={() => bulk(false)}
    onCloned={(id) => void cloned(id)} onDelete={removeProject} onRelocate={(p) => void relocateProject(p)} onBack={openIds.length && activeId ? () => activate(activeId) : undefined} onAdmin={user?.isAdmin ? () => setScreen('admin') : undefined}
    usage={Object.values(states).map((s) => s.usage?.limitUsedPct).filter((x): x is number => x != null).reduce<number | null>((a, b) => (a == null ? b : Math.max(a, b)), null)} />;
  }
}
