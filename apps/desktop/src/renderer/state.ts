import type { AgentInfo, OfficeEvent, ScopedEvent, PmChoice, PmReport, ProjectProgress, Task, UsageStats } from '@gooma/shared';

export interface FeedItem { at: string; who: string; text: string; color?: string }
export interface OfficeState {
  usage: UsageStats | null;
  report: PmReport | null;
  tasks: Task[];
  feed: FeedItem[];
  logs: Record<string, string[]>;
  agents: Record<string, AgentInfo>;
  choices: PmChoice[];
  progress: ProjectProgress | null;
}
export const initialState: OfficeState = { usage: null, report: null, tasks: [], feed: [], logs: {}, agents: {}, choices: [], progress: null };

export type Action = { type: 'reset' } | { type: 'event'; e: OfficeEvent } | { type: 'choice.done'; id: string };

export function reducer(s: OfficeState, a: Action): OfficeState {
  if (a.type === 'reset') return initialState;
  if (a.type === 'choice.done') return { ...s, choices: s.choices.filter((c) => c.id !== a.id) };
  const e = a.e;
  switch (e.type) {
    case 'usage': return { ...s, usage: e.usage };
    case 'progress': return { ...s, progress: e.progress };
    case 'report': return { ...s, report: e.report };
    case 'task.created':
    case 'task.updated': {
      const i = s.tasks.findIndex((t) => t.id === e.task.id);
      const tasks = s.tasks.slice();
      if (i >= 0) tasks[i] = e.task; else tasks.push(e.task);
      return { ...s, tasks };
    }
    case 'feed': return { ...s, feed: [{ at: e.at, who: e.who, text: e.text, color: e.color }, ...s.feed].slice(0, 50) };
    case 'error': return { ...s, feed: [{ at: new Date().toISOString(), who: 'Xato', text: e.message, color: '#ff5a5a' }, ...s.feed].slice(0, 50) };
    case 'agent.log': return { ...s, logs: { ...s.logs, [e.agentId]: [...(s.logs[e.agentId] ?? []), e.text].slice(-200) } };
    case 'agent.spawned': return { ...s, agents: { ...s.agents, [e.agent.id]: e.agent } };
    case 'agent.removed': { const agents = { ...s.agents }; delete agents[e.agentId]; return { ...s, agents }; }
    case 'agent.status': {
      const a0 = s.agents[e.agentId];
      return a0 ? { ...s, agents: { ...s.agents, [e.agentId]: { ...a0, status: e.status, bubble: e.bubble } } } : s;
    }
    case 'pm.options': return s.choices.some((c) => c.id === e.choice.id) ? s : { ...s, choices: [...s.choices, e.choice] };
    default: return s;
  }
}

// ── Ko'p loyihali holat: har projectId uchun alohida OfficeState ──
export type States = Record<string, OfficeState>;
export type MultiAction =
  | { type: 'event'; pid: string; e: OfficeEvent }
  | { type: 'choice.done'; pid: string; id: string };

export function multiReducer(m: States, a: MultiAction): States {
  const cur = m[a.pid] ?? initialState;
  const next = reducer(cur, a.type === 'event' ? { type: 'event', e: a.e } : { type: 'choice.done', id: a.id });
  return next === cur && m[a.pid] ? m : { ...m, [a.pid]: next };
}

/** Hodisa qaysi loyihaga tegishli (projectId bo'lmasa — fallback). */
export function pidOf(e: ScopedEvent, fallback: string | null): string | null {
  if (e.projectId) return e.projectId;
  if (e.type === 'progress') return e.progress.projectId;
  if (e.type === 'pm.options') return e.projectId;
  return fallback;
}

/** Bufer: oxirgi 2000 ta hodisa, agent.spawned lar doim saqlanadi. */
export function pushBuffer(buf: OfficeEvent[], e: OfficeEvent, cap = 2000) {
  buf.push(e);
  if (buf.length > cap) {
    const i = buf.findIndex((x) => x.type !== 'agent.spawned');
    if (i >= 0) buf.splice(i, 1); else buf.shift();
  }
}
