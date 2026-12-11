import type { AuthResult, UserAuthBridge, UserPublic } from '@gooma/shared';
import { passwordProblems } from '@gooma/shared';
import type { AgentInfo, AgentStatus, ApprovalRequest, GoomaBridge, Project, RoleId, RoomId, ScopedEvent } from '@gooma/shared';
import { ROLES, defaultTeam } from '@gooma/shared';
import { startDemoProgress } from './demoProgress';

export const isMock = typeof window !== 'undefined' && !window.gooma;

const DEMOS = [
  { id: 'demo', name: 'Onlayn do‘kon', every: 2500 },
  { id: 'crm', name: 'CRM tizimi', every: 4200 },
  { id: 'bot', name: 'Telegram bot', every: 7000 },
];
const TEAM: [RoleId, string][] = [['pm', 'PM'], ['frontend', 'FE-1'], ['backend', 'BE-1'], ['tester', 'QA-1']];
const ROOMS: RoomId[] = ['dev', 'pm', 'server', 'testlab', 'library'];
const STATUS: AgentStatus[] = ['working', 'thinking', 'testing', 'reading', 'reviewing'];
const SAY = ['Endpoint yozilmoqda', 'Test o‘tdi', 'Komponent tayyor', 'Migratsiya ishga tushdi', 'Kod ko‘rib chiqilmoqda'];

function createMock(): GoomaBridge {
  const evs = new Set<(e: ScopedEvent) => void>();
  const now = new Date().toISOString();
  const projects: Project[] = DEMOS.map((d) => ({
    id: d.id, name: d.name, path: '~/projects/' + d.id, team: defaultTeam(), permissionMode: 'worker',
    saverMode: 'balanced', reportInterval: '30m', status: 'running', createdAt: now, lastActiveAt: now,
  }));
  const emit = (e: ScopedEvent) => evs.forEach((f) => f(e));
  let started = false;
  const start = () => {
    if (started) return; started = true;
    DEMOS.forEach((d, di) => {
      const paused = () => projects.find((p) => p.id === d.id)?.status === 'paused';
      const ids = TEAM.map(([r], i) => r + '-' + (i + 1));
      setTimeout(() => {
        TEAM.forEach(([role, name], i) => {
          const agent: AgentInfo = { id: ids[i], role, name, status: 'idle' };
          emit({ type: 'agent.spawned', agent, projectId: d.id });
        });
        startDemoProgress((p) => { if (!paused()) emit({ type: 'progress', progress: p, projectId: d.id }); }, d.id, d.every);
        if (di === 1) setTimeout(() => emit({ type: 'pm.options', projectId: d.id, choice: {
          id: 'demo-pay', question: 'To‘lov tizimi qaysi bo‘lsin?', allowCustom: true,
          advice: 'Click eng keng tarqalgan va hujjatlari tayyor.',
          options: [
            { id: 'click', title: 'Click', detail: 'Eng ko‘p foydalanuvchi', recommended: true },
            { id: 'payme', title: 'Payme', detail: 'Oson integratsiya' },
          ] } }), 5000);
      }, 300 + di * 200);
      setInterval(() => {
        if (paused()) return;
        const i = 1 + Math.floor(Math.random() * (ids.length - 1));
        const st = STATUS[Math.floor(Math.random() * STATUS.length)];
        const say = SAY[Math.floor(Math.random() * SAY.length)];
        emit({ type: 'agent.status', agentId: ids[i], status: st, bubble: say, projectId: d.id });
        if (Math.random() < 0.5) emit({ type: 'agent.move', agentId: ids[i], to: ROOMS[Math.floor(Math.random() * ROOMS.length)], projectId: d.id });
        emit({ type: 'feed', at: new Date().toISOString(), who: TEAM[i][1], text: say, color: ROLES[TEAM[i][0]].color, projectId: d.id });
      }, 2200 + di * 900);
    });
  };
  return {
    async send(cmd) {
      const setSt = (id: string | null, status: Project['status']) => projects.forEach((p) => { if (!id || p.id === id) p.status = status; });
      if (cmd.type === 'project.create') {
        const t = new Date().toISOString();
        projects.unshift({ id: 'p' + Date.now(), name: cmd.name, path: cmd.path, team: cmd.team, permissionMode: 'worker', saverMode: 'balanced', reportInterval: '30m', status: 'running', createdAt: t, lastActiveAt: t });
      } else if (cmd.type === 'user.prompt') {
        emit({ type: 'feed', at: new Date().toISOString(), who: 'Siz', text: cmd.text, color: '#FF5A1F', projectId: cmd.projectId });
      } else if (cmd.type === 'project.pause') setSt(cmd.projectId, 'paused');
      else if (cmd.type === 'project.resume') setSt(cmd.projectId, 'running');
      else if (cmd.type === 'projects.pauseAll') setSt(null, 'paused');
      else if (cmd.type === 'projects.runAll') setSt(null, 'running');
    },
    onEvent(cb) { evs.add(cb); start(); return () => evs.delete(cb); },
    onApproval(_cb: (r: ApprovalRequest) => void) { return () => {}; },
    listProjects: async () => projects.map((p) => ({ ...p })),
    auth: {
      status: async () => ({ loggedIn: false }),
      login: () => new Promise((r) => setTimeout(() => r({ ok: true }), 1500)),
    },
  };
}

export const bridge: GoomaBridge & { liveStatus?: () => Promise<import('@gooma/shared').ProjectLiveStatus[]> } = window.gooma ?? createMock();

// ── Foydalanuvchilar: haqiqiy ko'prik yoki brauzer uchun xotiradagi soxta ko'prik ──
export interface UsersExt {
  unlock(password: string): Promise<AuthResult>;
  lockState(): Promise<{ user: UserPublic | null; locked: boolean }>;
}
export type UsersApi = UserAuthBridge & UsersExt;

function createMockUsers(): UsersApi {
  const db: (UserPublic & { pw: string })[] = [];
  let cur: UserPublic | null = null, locked = false;
  const GEN = 'Login yoki parol noto‘g‘ri';
  return {
    hasUsers: async () => db.length > 0,
    async register(username, displayName, password) {
      const u = username.trim().toLowerCase();
      if (!/^[a-z0-9_.-]{3,32}$/.test(u)) return { ok: false, error: 'Login 3–32 belgi: a-z, 0-9, _ . -' };
      const pr = passwordProblems(password);
      if (pr.length) return { ok: false, error: pr.join('; ') };
      if (db.some((x) => x.username === u)) return { ok: false, error: 'Bu login band' };
      const user = { id: 'u' + Date.now(), username: u, displayName: displayName.trim() || u, createdAt: new Date().toISOString(), pw: password };
      db.push(user);
      return { ok: true, user };
    },
    async login(username, password) {
      const f = db.find((x) => x.username === username.trim().toLowerCase());
      if (!f || f.pw !== password) return { ok: false, error: GEN };
      cur = f; locked = false;
      return { ok: true, user: f };
    },
    async logout() { cur = null; locked = false; },
    current: async () => (locked ? null : cur),
    async changePassword(o, n) {
      const f = db.find((x) => x.id === cur?.id);
      if (!f || f.pw !== o) return { ok: false, error: 'Joriy parol noto‘g‘ri' };
      const pr = passwordProblems(n);
      if (pr.length) return { ok: false, error: pr.join('; ') };
      f.pw = n;
      return { ok: true, user: f };
    },
    async lock() { if (cur) locked = true; },
    async unlock(p) {
      const f = db.find((x) => x.id === cur?.id);
      if (!f || f.pw !== p) return { ok: false, error: GEN };
      locked = false;
      return { ok: true, user: f };
    },
    lockState: async () => ({ user: cur, locked }),
  };
}

export const users: UsersApi = window.gooma?.users
  ? { ...window.gooma.users, ...(window.gooma as unknown as { usersExt: UsersExt }).usersExt }
  : createMockUsers();
