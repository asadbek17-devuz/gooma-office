import { useEffect, useRef, useState } from 'react';
import { createOffice, startDemoSimulator } from '@gooma/office';
import type { ApprovalRequest, OfficeEvent, Project } from '@gooma/shared';
import { bridge, isMock } from '../bridge';
import { Logo } from '../Logo';
import type { OfficeState } from '../state';

type Handle = Awaited<ReturnType<typeof createOffice>>;
interface Props {
  project: Project;
  state: OfficeState;
  buffer: OfficeEvent[];
  sink: { current: ((e: OfficeEvent) => void) | null };
  push: (e: OfficeEvent) => void;
  approval: ApprovalRequest | null;
  onApprovalDone: () => void;
  onTeam: () => void;
}

export function Office({ project, state, buffer, sink, push, approval, onApprovalDone, onTeam }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(project.status === 'paused');
  const [text, setText] = useState('');
  const [drawer, setDrawer] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    let handle: Handle | null = null;
    let stopSim: (() => void) | null = null;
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
      if (isMock) stopSim = startDemoSimulator({ ...h, dispatch: (e) => { h.dispatch(e); push(e); } });
    });
    return () => {
      dead = true; sink.current = null; stopSim?.(); offClick?.(); ro?.disconnect(); handle?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = () => {
    const t = text.trim(); if (!t) return;
    void bridge.send({ type: 'user.prompt', projectId: project.id, text: t }); setText('');
  };
  const togglePause = () => {
    void bridge.send({ type: paused ? 'project.resume' : 'project.pause', projectId: project.id }); setPaused(!paused);
  };
  const answer = (approved: boolean) => {
    if (approval) void bridge.send({ type: 'approval.answer', requestId: approval.requestId, approved });
    onApprovalDone();
  };
  const u = state.usage;
  const used = Math.min(100, u?.limitUsedPct ?? 0);
  const saved = u ? Math.min(100 - used, (u.savedTokens / Math.max(1, u.inputTokens + u.outputTokens + u.savedTokens)) * 100) : 0;
  const ag = drawer ? state.agents[drawer] : undefined;

  return (
    <div className="office">
      <header className="top">
        <Logo size={24} /><b className="pname">{project.name}</b>
        <div className="limit" title="Limit">
          <div className="bar"><i className="used" style={{ width: used + '%' }} /><i className="saved" style={{ width: saved + '%' }} /></div>
          <span className="tiny">{Math.round(used)}% ishlatildi{u ? ` · ${u.savedTokens.toLocaleString()} tejaldi` : ''}</span>
        </div>
        <button className="btn" onClick={togglePause}>{paused ? 'Davom' : 'Pauza'}</button>
        <button className="btn" onClick={onTeam}>Jamoa</button>
      </header>
      <div className="body">
        <div className="canvas" ref={box} />
        <aside>
          <section className="report">
            <h3>PM hisoboti</h3>
            {state.report ? (<>
              <ul>{state.report.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
              {state.report.needsFromUser.length > 0 && <div className="needs"><b>Sizdan kerak:</b><ul>{state.report.needsFromUser.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
            </>) : <p className="tiny">Hisobot hali yo'q</p>}
          </section>
          <section>
            <h3>Kvestlar</h3>
            {state.tasks.length === 0 && <p className="tiny muted">Vazifalar yo'q</p>}
            {state.tasks.map((t) => (
              <div className="task" key={t.id}>
                <div className="rhead"><span>{t.title}</span><span className="tiny muted">{t.progress}%</span></div>
                <div className="bar thin"><i className={'used ' + t.status} style={{ width: t.progress + '%' }} /></div>
              </div>
            ))}
          </section>
          <section className="feed">
            <h3>Faollik</h3>
            {state.feed.map((f, i) => (
              <div className="fi" key={i}><b style={{ color: f.color }}>{f.who}</b> {f.text}</div>
            ))}
          </section>
        </aside>
        {drawer && (
          <div className="drawer">
            <div className="rhead"><b>{ag?.name ?? drawer}</b><button className="sq" onClick={() => setDrawer(null)}>×</button></div>
            {ag && <div className="tiny muted">{ag.status}{ag.bubble ? ' · ' + ag.bubble : ''}</div>}
            <div className="log mono">{(state.logs[drawer] ?? []).slice().reverse().map((l, i) => <div key={i}>{l}</div>)}
              {!state.logs[drawer]?.length && <span className="muted">Log hali yo'q</span>}</div>
          </div>
        )}
      </div>
      <form className="prompt" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="PM ga yozing" />
        <button className="btn primary" type="submit">PM ga yuborish</button>
      </form>
      {approval && (
        <div className="modal"><div className="card">
          <h2>Ruxsat so'ralmoqda</h2>
          <p className="tiny muted">{approval.agentId}</p>
          <pre className="mono">{approval.action}</pre>
          <p>{approval.reason}</p>
          <div className="row"><button className="btn" onClick={() => answer(false)}>Rad etish</button><button className="btn primary" onClick={() => answer(true)}>Ruxsat berish</button></div>
        </div></div>
      )}
    </div>
  );
}
