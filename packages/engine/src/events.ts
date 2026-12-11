import { relative, isAbsolute } from 'node:path';
import type { AgentStatus, OfficeEvent } from '@gooma/shared';
import type { RunEvent } from './claude-runner.js';

const short = (s: string, n = 48) => (s.length > n ? '…' + s.slice(-(n - 1)) : s);
function fileOf(input: Record<string, unknown>, cwd?: string): string {
  const f = String(input.file_path ?? input.path ?? input.notebook_path ?? '');
  return short(cwd && isAbsolute(f) ? relative(cwd, f) || f : f);
}

export function toolBubble(name: string, input: Record<string, unknown>, cwd?: string): { status: AgentStatus; bubble: string } {
  switch (name) {
    case 'Write': case 'Edit': case 'MultiEdit': case 'NotebookEdit':
      return { status: 'working', bubble: `Yozmoqda: ${fileOf(input, cwd)}` };
    case 'Read': return { status: 'reading', bubble: `O'qimoqda: ${fileOf(input, cwd)}` };
    case 'Grep': case 'Glob': return { status: 'reading', bubble: 'Qidirmoqda' };
    case 'Bash': {
      const c = String(input.command ?? '');
      if (/\b(test|vitest|jest|pytest|playwright|cypress)\b/.test(c)) return { status: 'testing', bubble: 'Test ishga tushirmoqda' };
      if (/\b(build|tsc|lint)\b/.test(c)) return { status: 'working', bubble: 'Build tekshirmoqda' };
      if (/\b(install|add)\b/.test(c)) return { status: 'working', bubble: "Paket o'rnatmoqda" };
      if (/^\s*git\b/.test(c)) return { status: 'working', bubble: 'Git bilan ishlamoqda' };
      return { status: 'working', bubble: `Buyruq: ${short(c, 36)}` };
    }
    case 'WebSearch': case 'WebFetch': return { status: 'reading', bubble: 'Internetdan izlamoqda' };
    case 'Task': return { status: 'thinking', bubble: 'Yordamchi chaqirmoqda' };
    default: return { status: 'working', bubble: `Ishlamoqda: ${name}` };
  }
}

// Runner chiqishini ofis hodisalariga aylantiradi.
export function mapRunEvent(agentId: string, ev: RunEvent, cwd?: string): OfficeEvent[] {
  if (ev.kind === 'text') {
    return [
      { type: 'agent.status', agentId, status: 'thinking', bubble: "O'ylamoqda…" },
      { type: 'agent.log', agentId, text: ev.text },
    ];
  }
  if (ev.kind === 'tool') {
    const { status, bubble } = toolBubble(ev.name, ev.input, cwd);
    return [{ type: 'agent.status', agentId, status, bubble }, { type: 'agent.log', agentId, text: `[${ev.name}] ${bubble}` }];
  }
  return [];
}
