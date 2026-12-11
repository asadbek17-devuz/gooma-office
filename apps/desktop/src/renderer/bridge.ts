import type { ApprovalRequest, GoomaBridge, OfficeEvent, Project } from '@gooma/shared';
import { defaultTeam } from '@gooma/shared';

export const isMock = typeof window !== 'undefined' && !window.gooma;

function createMock(): GoomaBridge {
  const evs = new Set<(e: OfficeEvent) => void>();
  const projects: Project[] = [{
    id: 'demo', name: 'Demo loyiha', path: '~/projects/demo', team: defaultTeam(), permissionMode: 'worker',
    saverMode: 'balanced', reportInterval: '30m', status: 'running',
    createdAt: new Date().toISOString(), lastActiveAt: new Date().toISOString(),
  }];
  const emit = (e: OfficeEvent) => evs.forEach((f) => f(e));
  return {
    async send(cmd) {
      if (cmd.type === 'project.create') {
        const now = new Date().toISOString();
        projects.unshift({ id: 'p' + Date.now(), name: cmd.name, path: cmd.path, team: cmd.team, permissionMode: 'worker', saverMode: 'balanced', reportInterval: '30m', status: 'running', createdAt: now, lastActiveAt: now });
      } else if (cmd.type === 'user.prompt') {
        emit({ type: 'feed', at: new Date().toISOString(), who: 'Siz', text: cmd.text, color: '#FF5A1F' });
      }
    },
    onEvent(cb) { evs.add(cb); return () => evs.delete(cb); },
    onApproval(_cb: (r: ApprovalRequest) => void) { return () => {}; },
    listProjects: async () => projects,
    auth: {
      status: async () => ({ loggedIn: false }),
      login: () => new Promise((r) => setTimeout(() => r({ ok: true }), 1500)),
    },
  };
}

export const bridge: GoomaBridge = window.gooma ?? createMock();
