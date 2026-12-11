import type { AgentInfo, OfficeEvent, PmReport, Task, UsageStats } from '@gooma/shared';

export interface FeedItem { at: string; who: string; text: string; color?: string }
export interface OfficeState {
  usage: UsageStats | null;
  report: PmReport | null;
  tasks: Task[];
  feed: FeedItem[];
  logs: Record<string, string[]>;
  agents: Record<string, AgentInfo>;
}
export const initialState: OfficeState = { usage: null, report: null, tasks: [], feed: [], logs: {}, agents: {} };

export type Action = { type: 'reset' } | { type: 'event'; e: OfficeEvent };

export function reducer(s: OfficeState, a: Action): OfficeState {
  if (a.type === 'reset') return initialState;
  const e = a.e;
  switch (e.type) {
    case 'usage': return { ...s, usage: e.usage };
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
    default: return s;
  }
}
