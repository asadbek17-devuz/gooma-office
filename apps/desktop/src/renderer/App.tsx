import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { ApprovalRequest, OfficeEvent, Project } from '@gooma/shared';
import { bridge } from './bridge';
import { initialState, reducer } from './state';
import { Login } from './screens/Login';
import { TeamBuilder } from './screens/TeamBuilder';
import { Projects } from './screens/Projects';
import { Office } from './screens/Office';

type Screen = 'boot' | 'login' | 'projects' | 'team' | 'office';

export function App() {
  const [screen, setScreen] = useState<Screen>('boot');
  const [project, setProject] = useState<Project | null>(null);
  const [state, dispatch] = useReducer(reducer, initialState);
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  const buffer = useRef<OfficeEvent[]>([]);
  const sink = useRef<((e: OfficeEvent) => void) | null>(null);

  const push = useCallback((e: OfficeEvent) => {
    buffer.current.push(e);
    if (buffer.current.length > 2000) buffer.current.shift();
    dispatch({ type: 'event', e });
  }, []);
  const fromEngine = useCallback((e: OfficeEvent) => { push(e); sink.current?.(e); }, [push]);

  useEffect(() => {
    const a = bridge.onEvent(fromEngine);
    const b = bridge.onApproval(setApproval);
    bridge.auth.status().then((s) => setScreen(s.loggedIn ? 'projects' : 'login'), () => setScreen('login'));
    return () => { a(); b(); };
  }, [fromEngine]);

  const enter = (p: Project) => {
    buffer.current = []; dispatch({ type: 'reset' });
    setProject(p); setScreen('office');
  };
  const open = (p: Project) => { void bridge.send({ type: 'project.open', projectId: p.id }); enter(p); };
  const created = async (name: string) => {
    const list = await bridge.listProjects();
    const p = list.filter((x) => x.name === name).sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0] ?? list[0];
    if (p) enter(p); else setScreen('projects');
  };

  if (screen === 'boot') return <div className="center muted">…</div>;
  if (screen === 'login') return <Login onDone={() => setScreen('projects')} />;
  if (screen === 'team') return <TeamBuilder onCreated={created} onBack={() => setScreen('projects')} />;
  if (screen === 'office' && project)
    return <Office project={project} state={state} buffer={buffer.current} sink={sink} push={push}
      approval={approval} onApprovalDone={() => setApproval(null)} onTeam={() => setScreen('projects')} onChoiceDone={(id) => dispatch({ type: 'choice.done', id })} />;
  return <Projects onNew={() => setScreen('team')} onOpen={open} />;
}
