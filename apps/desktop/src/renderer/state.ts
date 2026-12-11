import type { SyncStatus, TeamState, ClaudeLimits, AgentInfo, PlanProposal, OfficeEvent, ScopedEvent, PmChoice, PmReport, ProjectProgress, Task, UsageStats } from '@gooma/shared';

export interface FeedItem { at: string; who: string; text: string; color?: string }
export type TItem = { id: number; at: number } & (
  | { k: 'user'; text: string; to?: string }
  | { k: 'say'; who: string; color?: string; text: string; task?: string }
  | { k: 'tool'; agentId: string; tool: string; arg: string; task?: string }
  | { k: 'res'; agentId: string; text: string; err?: boolean; task?: string }
  | { k: 'ask'; choice: PmChoice; answer?: string }
  | { k: 'todo' }
  | { k: 'plan'; proposal: PlanProposal }
  | { k: 'report'; report: PmReport }
  | { k: 'err'; text: string }
);
type NewItem = TItem extends infer T ? (T extends TItem ? Omit<T, 'id' | 'at'> : never) : never;
/** Agent hozir bajarayotgan vazifa. */
export const taskOfAgent = (tasks: Task[], agentId: string): Task | undefined => tasks.find((t) => t.assigneeId === agentId && t.status === 'in_progress');
const TOOL_RE = /^([A-Z][A-Za-z]+)\((.*)\)$/s;
const add = (s: OfficeState, it: NewItem, at = Date.now()): OfficeState =>
  ({ ...s, tseq: s.tseq + 1, transcript: [...s.transcript, { ...it, id: s.tseq, at } as TItem].slice(-400) });

export interface OfficeState {
  transcript: TItem[];
  tseq: number;
  usage: UsageStats | null;
  report: PmReport | null;
  tasks: Task[];
  feed: FeedItem[];
  logs: Record<string, string[]>;
  agents: Record<string, AgentInfo>;
  choices: PmChoice[];
  progress: ProjectProgress | null;
  sync: SyncStatus | null;
  team: TeamState | null;
  /** Tasdiqni kutayotgan arxitektor rejasi */
  proposal: PlanProposal | null;
  /** Reja qayta tuzilmoqda */
  planBusy: boolean;
}
export const initialState: OfficeState = { usage: null, report: null, tasks: [], feed: [], logs: {}, agents: {}, choices: [], progress: null, transcript: [], tseq: 1, sync: null, team: null, proposal: null, planBusy: false };

export type Action = { type: 'reset' } | { type: 'event'; e: OfficeEvent } | { type: 'choice.done'; id: string; answer?: string };

export function reducer(s: OfficeState, a: Action): OfficeState {
  if (a.type === 'reset') return initialState;
  if (a.type === 'choice.done') {
    return { ...s, choices: s.choices.filter((c) => c.id !== a.id),
      transcript: s.transcript.map((t) => (t.k === 'ask' && t.choice.id === a.id ? { ...t, answer: a.answer ?? '' } : t)) };
  }
  const e = a.e;
  switch (e.type) {
    case 'usage': return { ...s, usage: e.usage };
    case 'sync.status': return { ...s, sync: e.status };
    case 'team.state': return { ...s, team: e.state, sync: s.sync ?? e.state.status };
    case 'progress': return { ...s, progress: e.progress };
    case 'report': return add({ ...s, report: e.report }, { k: 'report', report: e.report });
    case 'task.created':
    case 'task.updated': {
      const i = s.tasks.findIndex((t) => t.id === e.task.id);
      const tasks = s.tasks.slice();
      if (i >= 0) tasks[i] = e.task; else tasks.push(e.task);
      const n = { ...s, tasks };
      return s.transcript.some((t) => t.k === 'todo') ? n : add(n, { k: 'todo' });
    }
    case 'feed': {
      const n = { ...s, feed: [{ at: e.at, who: e.who, text: e.text, color: e.color }, ...s.feed].slice(0, 50) };
      const dm = e.who === 'Siz' ? /^Siz → (.+?): ([\s\S]*)$/.exec(e.text) : null;
      if (dm) return add(n, { k: 'user', text: dm[2], to: dm[1] });
      return e.who === 'Siz' ? add(n, { k: 'user', text: e.text }) : add(n, { k: 'say', who: e.who, color: e.color, text: e.text, task: (() => { const a = Object.values(s.agents).find((x) => x.name === e.who); return a ? taskOfAgent(s.tasks, a.id)?.title : undefined; })() });
    }
    case 'error': return add({ ...s, feed: [{ at: new Date().toISOString(), who: 'Xato', text: e.message, color: '#ff5a5a' }, ...s.feed].slice(0, 50) }, { k: 'err', text: e.message });
    case 'agent.log': {
      const n = { ...s, logs: { ...s.logs, [e.agentId]: [...(s.logs[e.agentId] ?? []), e.text].slice(-200) } };
      const m = TOOL_RE.exec(e.text.trim());
      const task = taskOfAgent(s.tasks, e.agentId)?.title;
      if (m) return add(n, { k: 'tool', agentId: e.agentId, tool: m[1], arg: m[2], task });
      const t = e.text.trim().replace(/^(⎿|→|>)\s*/, '');
      return t ? add(n, { k: 'res', agentId: e.agentId, text: t, err: /^(xato|error|fail|✗)/i.test(t), task }) : n;
    }
    case 'agent.spawned': return { ...s, agents: { ...s.agents, [e.agent.id]: e.agent } };
    case 'agent.removed': { const agents = { ...s.agents }; delete agents[e.agentId]; return { ...s, agents }; }
    case 'agent.status': {
      const a0 = s.agents[e.agentId];
      return a0 ? { ...s, agents: { ...s.agents, [e.agentId]: { ...a0, status: e.status, bubble: e.bubble } } } : s;
    }
    case 'plan.proposal': { const { type: _t, projectId: _p, ...proposal } = e; return add({ ...s, proposal, planBusy: false }, { k: 'plan', proposal }); }
    case 'plan.resolved': return { ...s, proposal: e.outcome === 'revising' ? s.proposal : null, planBusy: e.outcome === 'revising' };
    case 'task.removed': return { ...s, tasks: s.tasks.filter((t) => t.id !== e.taskId) };
    case 'pm.options': return s.choices.some((c) => c.id === e.choice.id) ? s : add({ ...s, choices: [...s.choices, e.choice] }, { k: 'ask', choice: e.choice });
    default: return s;
  }
}

// ── Ko'p loyihali holat: har projectId uchun alohida OfficeState ──
export type States = Record<string, OfficeState>;
export type MultiAction =
  | { type: 'event'; pid: string; e: OfficeEvent }
  | { type: 'choice.done'; pid: string; id: string; answer?: string };

export function multiReducer(m: States, a: MultiAction): States {
  const cur = m[a.pid] ?? initialState;
  const next = reducer(cur, a.type === 'event' ? { type: 'event', e: a.e } : { type: 'choice.done', id: a.id, answer: a.answer });
  return next === cur && m[a.pid] ? m : { ...m, [a.pid]: next };
}

/** Hodisa qaysi loyihaga tegishli (projectId bo'lmasa — fallback). */
export function pidOf(e: ScopedEvent, fallback: string | null): string | null {
  if (e.projectId) return e.projectId;
  if (e.type === 'progress') return e.progress.projectId;
  if (e.type === 'pm.options' || e.type === 'plan.proposal' || e.type === 'plan.resolved') return e.projectId;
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
