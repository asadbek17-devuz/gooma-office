import type { AdminBridge, AdminUserRow, AuthResult, DeviceInfo, LoginEvent, UserAuthBridge, UserPublic } from '@gooma/shared';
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
        if (di === 1) setTimeout(() => {
          const mk = (id: string, question: string, advice: string, options: { id: string; title: string; detail: string; recommended?: boolean }[]) =>
            emit({ type: 'pm.options', projectId: d.id, choice: { id, question, advice, allowCustom: true, options } });
          mk('demo-pay', 'To‘lov tizimi qaysi bo‘lsin?', 'Click eng keng tarqalgan va hujjatlari tayyor.', [
            { id: 'click', title: 'Click', detail: 'Eng ko‘p foydalanuvchi, hujjatlari to‘liq va qo‘llab-quvvatlash tez javob beradi.', recommended: true },
            { id: 'payme', title: 'Payme', detail: 'Oson integratsiya' },
          ]);
          mk('demo-style', 'Dizayn uslubi qanday bo‘lsin?', 'Glassmorphism zamonaviy ko‘rinadi, lekin kam quvvatli qurilmalarda sekin ishlashi mumkin.', [
            { id: 'glass', title: 'Glassmorphism + neon (dark/light)', detail: 'Shaffof kartalar, yorqin neon urg‘ular, qorong‘i va yorug‘ rejim. Chiroyli, biroz og‘irroq.', recommended: true },
            { id: 'flat', title: 'Minimal tekis uslub', detail: 'Toza, tez va oddiy.' },
            { id: 'brutal', title: 'Neo-brutalizm', detail: 'Qalin chiziqlar va keskin ranglar.' },
          ]);
          mk('demo-db', 'Ma‘lumotlar bazasi?', 'PostgreSQL ishonchli va keyinchalik kengaytirish oson.', [
            { id: 'pg', title: 'PostgreSQL', detail: 'Kuchli, relyatsion.', recommended: true },
            { id: 'sqlite', title: 'SQLite', detail: 'Fayl asosida, sozlash shart emas.' },
          ]);
        }, 5000);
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
      const user = { id: 'u' + Date.now(), isAdmin: db.length === 0, username: u, displayName: displayName.trim() || u, createdAt: new Date().toISOString(), pw: password };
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

// ── Boshqaruv paneli: haqiqiy ko'prik yoki brauzer uchun soxta ma'lumotlar ──
function createMockAdmin(): AdminBridge {
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  let users: AdminUserRow[] = [
    { id: 'a1', username: 'asadbek', displayName: 'Asadbek', isAdmin: true, disabled: false, createdAt: ago(60 * 24 * 30), lastLoginAt: ago(1), failedAttempts: 0, projectCount: 3, online: true },
    { id: 'a2', username: 'malika', displayName: 'Malika Karimova', isAdmin: false, disabled: false, createdAt: ago(60 * 24 * 12), lastLoginAt: ago(95), failedAttempts: 0, projectCount: 2, online: false },
    { id: 'a3', username: 'jasur', displayName: 'Jasur', isAdmin: false, disabled: false, createdAt: ago(60 * 24 * 5), lastLoginAt: ago(300), failedAttempts: 0, lockedUntil: new Date(Date.now() + 4 * 60_000).toISOString(), projectCount: 0, online: false },
    { id: 'a4', username: 'dilnoza', displayName: 'Dilnoza', isAdmin: false, disabled: true, createdAt: ago(60 * 24 * 2), failedAttempts: 0, projectCount: 1, online: false },
  ];
  let events: LoginEvent[] = [
    { id: 5, userId: 'a1', username: 'asadbek', at: ago(1), ok: true, source: 'desktop', reason: 'ok' },
    { id: 4, userId: 'a3', username: 'jasur', at: ago(3), ok: false, source: 'desktop', reason: 'locked' },
    { id: 3, userId: 'a4', username: 'dilnoza', at: ago(40), ok: false, source: 'desktop', reason: 'disabled' },
    { id: 2, username: 'admin', at: ago(120), ok: false, source: 'desktop', reason: 'unknown_user' },
    { id: 1, userId: 'a2', username: 'malika', at: ago(95), ok: true, source: 'unlock', reason: 'ok' },
  ];
  let devices: DeviceInfo[] = [
    { id: 'd1', ip: '192.168.0.23', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1', connectedAt: ago(12), lastSeenAt: ago(0) },
    { id: 'd2', ip: '192.168.0.41', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36', connectedAt: ago(75), lastSeenAt: ago(2) },
  ];
  const ok = async (): Promise<AuthResult> => ({ ok: true });
  const patch = (id: string, f: (u: AdminUserRow) => AdminUserRow) => { users = users.map((u) => (u.id === id ? f(u) : u)); };
  const admins = () => users.filter((u) => u.isAdmin && !u.disabled).length;
  return {
    listUsers: async () => users.map((u) => ({ ...u })),
    loginHistory: async (n = 100) => events.slice(0, n),
    async setDisabled(id, d) {
      const u = users.find((x) => x.id === id);
      if (d && u?.online) return { ok: false, error: 'O‘zingizni o‘chira olmaysiz' };
      if (d && u?.isAdmin && admins() <= 1) return { ok: false, error: 'Oxirgi administratorni o‘chirib bo‘lmaydi' };
      patch(id, (x) => ({ ...x, disabled: d })); return ok();
    },
    async setAdmin(id, v) {
      const u = users.find((x) => x.id === id);
      if (!v && u?.isAdmin && admins() <= 1) return { ok: false, error: 'Oxirgi administratorni olib bo‘lmaydi' };
      patch(id, (x) => ({ ...x, isAdmin: v })); return ok();
    },
    async unlock(id) { patch(id, (x) => ({ ...x, lockedUntil: undefined, failedAttempts: 0 })); return ok(); },
    async resetPassword(_id, pw) { const p = passwordProblems(pw); return p.length ? { ok: false, error: p.join('; ') } : ok(); },
    async deleteUser(id) {
      if (users.find((x) => x.id === id)?.online) return { ok: false, error: 'O‘zingizni o‘chira olmaysiz' };
      users = users.filter((x) => x.id !== id); return ok();
    },
    devices: async () => devices.map((d) => ({ ...d })),
    async kickDevice(id) { devices = devices.filter((d) => d.id !== id); },
  };
}
export const adminApi: AdminBridge | undefined = window.gooma ? window.gooma.admin : createMockAdmin();
