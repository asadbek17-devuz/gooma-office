import type { AdminBridge, AdminOverview, AdminProjectRow, AdminUserRow, AuditEntry, AuthResult, DeviceInfo, LoginEvent, UserAuthBridge, UserPublic } from '@gooma/shared';
import { passwordProblems } from '@gooma/shared';
import type { AgentInfo, AgentStatus, ApprovalRequest, GoomaBridge, Project, RoleId, RoomId, ScopedEvent, Task } from '@gooma/shared';
import { ROLES, defaultTeam } from '@gooma/shared';
import { startDemoProgress } from './demoProgress';

export const isMock = typeof window !== 'undefined' && !window.gooma;

const DEMOS = [
  { id: 'demo', name: 'Onlayn do‘kon', every: 2500 },
  { id: 'crm', name: 'CRM tizimi', every: 4200 },
  { id: 'bot', name: 'Telegram bot', every: 7000 },
];
const TEAM: [RoleId, string][] = [['pm', 'PM'], ['frontend', 'Frontend-1'], ['backend', 'Backend-1'], ['tester', 'Tester-1']];
const ROOMS: RoomId[] = ['dev', 'pm', 'server', 'testlab', 'library'];
const STATUS: AgentStatus[] = ['working', 'thinking', 'testing', 'reading', 'reviewing'];
const TOOLS = ['Read(docs/LOYIHA.md)', 'Write(src/ui/display.ts)', 'Bash(npm test)', 'Edit(src/api/cart.ts)', 'Read(src/ui/Button.tsx)', 'Bash(git status)'];
const SAY = ['Endpoint yozilmoqda', 'Test o‘tdi', 'Komponent tayyor', 'Migratsiya ishga tushdi', 'Kod ko‘rib chiqilmoqda'];

function createMock(): GoomaBridge & { liveStatus: () => Promise<import('@gooma/shared').ProjectLiveStatus[]> } {
  const evs = new Set<(e: ScopedEvent) => void>();
  const now = new Date().toISOString();
  const projects: Project[] = DEMOS.map((d) => ({
    id: d.id, name: d.name, path: '~/projects/' + d.id, team: defaultTeam(), permissionMode: 'worker',
    saverMode: 'balanced', reportInterval: '30m', status: 'running', createdAt: now, lastActiveAt: now,
  }));
  projects.push({ id: 'calc', name: 'Kalkulyor', path: '~/projects/kalkulyor', team: defaultTeam(), permissionMode: 'worker', saverMode: 'balanced', reportInterval: '30m', status: 'paused', createdAt: now, lastActiveAt: new Date(Date.now() - 3 * 3600_000).toISOString() });
  const emit = (e: ScopedEvent) => evs.forEach((f) => f(e));
  let started = false;
  const emitLimits = () => emit({ type: 'limits', limits: { fiveHour: { utilization: 0.55, resetsAt: Math.floor(Date.now() / 1000) + 3600 * 2, status: 'allowed' }, sevenDay: { utilization: 0.44, resetsAt: Math.floor(Date.now() / 1000) + 86400 * 3, status: 'allowed' }, status: 'allowed', updatedAt: Date.now() } });
  const script = (pid: string, ids: string[], di: number) => {
    const at = (ms: number, e: ScopedEvent) => setTimeout(() => emit({ ...e, projectId: pid }), ms + di * 150);
    const log = (ms: number, who: number, text: string) => at(ms, { type: 'agent.log', agentId: ids[who], text });
    const iso = () => new Date().toISOString();
    const pm = (ms: number, text: string) => at(ms, { type: 'feed', at: iso(), who: 'PM', text, color: ROLES.pm.color });
    at(900, { type: 'feed', at: iso(), who: 'Siz', text: 'Onlayn do‘kon kerak: katalog, savat va to‘lov. Ranglar to‘q va toza bo‘lsin.', color: '#FF5A1F' });
    pm(1800, 'Tushundim. Reja tuzishdan oldin bir nechta savol beraman, so‘ng jamoaga vazifalarni taqsimlayman.');
    log(2400, 0, 'Read(docs/LOYIHA.md)'); log(2600, 0, '412 qator o‘qildi');
    const mk = (ms: number, id: string, question: string, advice: string, options: { id: string; title: string; detail: string; recommended?: boolean }[]) =>
      at(ms, { type: 'pm.options', projectId: pid, choice: { id: pid + '-' + id, question, advice, allowCustom: true, options } });
    mk(3200, 'pay', 'To‘lov tizimi qaysi bo‘lsin?', 'Click eng keng tarqalgan va hujjatlari tayyor.', [
      { id: 'click', title: 'Click', detail: 'Eng ko‘p foydalanuvchi, hujjatlari to‘liq va qo‘llab-quvvatlash tez javob beradi.', recommended: true },
      { id: 'payme', title: 'Payme', detail: 'Oson integratsiya, komissiyasi biroz yuqori.' },
      { id: 'uzum', title: 'Uzum Pay', detail: 'Bo‘lib to‘lash imkoniyati bor.' },
    ]);
    mk(3300, 'db', 'Ma‘lumotlar bazasi?', 'PostgreSQL ishonchli va keyinchalik kengaytirish oson.', [
      { id: 'pg', title: 'PostgreSQL', detail: 'Kuchli, relyatsion.', recommended: true },
      { id: 'sqlite', title: 'SQLite', detail: 'Fayl asosida, sozlash shart emas.' },
    ]);
    const titles: [string, number][] = [
      ['Loyiha strukturasini yaratish', 2], ['Ma‘lumotlar bazasi sxemasi', 2], ['Katalog API', 2], ['Katalog sahifasi', 1],
      ['Savat komponenti', 1], ['To‘lov integratsiyasi', 2], ['Savat testlari', 3], ['Yakuniy tekshiruv', 3],
    ];
    const mkTask = (i: number, status: Task['status'], progress: number): Task => ({
      id: pid + '-t' + i, projectId: pid, title: titles[i][0], role: TEAM[titles[i][1]][0], prompt: '', dependsOn: [], status, progress, createdAt: iso(), updatedAt: iso(),
    });
    titles.forEach((_, i) => at(4200 + i * 60, { type: 'task.created', task: mkTask(i, 'queued', 0) }));
    const work: [number, string[]][] = [
      [0, ['Bash(mkdir -p src/ui src/api)', 'Write(package.json)', 'Write(tsconfig.json)']],
      [1, ['Read(docs/LOYIHA.md)', 'Write(db/schema.sql)', 'Bash(npm run migrate)']],
      [2, ['Read(db/schema.sql)', 'Write(src/api/catalog.ts)', 'Edit(src/api/index.ts)', 'Bash(npm test)']],
      [3, ['Write(src/ui/Catalog.tsx)', 'Write(src/ui/display.ts)', 'Edit(src/ui/App.tsx)']],
      [4, ['Read(src/ui/Catalog.tsx)', 'Write(src/ui/Cart.tsx)']],
      [5, ['Read(docs/click.md)', 'Write(src/api/pay.ts)', 'Bash(npm test -- pay)']],
    ];
    work.forEach(([i, lines], k) => {
      const t0 = 6000 + k * 3800, who = titles[i][1];
      at(t0, { type: 'task.updated', task: mkTask(i, 'in_progress', 20) });
      lines.forEach((l, j) => log(t0 + 300 + j * 650, who, l));
      if (i === 2) log(t0 + 300 + 4 * 650, who, '3 ta test o‘tdi');
      if (i === 5) { log(t0 + 3000, who, 'Xato: webhook imzosi tekshiruvidan o‘tmadi'); at(t0 + 3300, { type: 'task.updated', task: mkTask(i, 'failed', 80) }); }
      else at(t0 + 3100, { type: 'task.updated', task: mkTask(i, 'done', 100) });
    });
    at(6000 + 6 * 3800, { type: 'task.updated', task: mkTask(6, 'in_progress', 35) });
    pm(8500, 'Katalog API va sxema tayyor, frontend davom etmoqda.');
    at(24000, { type: 'report', report: { id: pid + '-r1', projectId: pid, at: iso(), markdownPath: 'docs/reports/1.md',
      summary: ['Loyiha strukturasi va ma‘lumotlar bazasi sxemasi tayyor.', 'Katalog API yozildi, 3 ta test o‘tdi.', 'Katalog sahifasi va savat komponenti qurilmoqda.', 'To‘lov integratsiyasida webhook xatosi bor — tuzatilmoqda.'],
      needsFromUser: ['Click merchant ID va maxfiy kalitni taqdim eting'] } });
  };
  const start = () => {
    if (started) return; started = true;
    setTimeout(emitLimits, 500); setInterval(emitLimits, 30000);
    DEMOS.forEach((d, di) => {
      const paused = () => projects.find((p) => p.id === d.id)?.status === 'paused';
      const ids = TEAM.map(([r], i) => r + '-' + (i + 1));
      setTimeout(() => {
        TEAM.forEach(([role, name], i) => {
          const agent: AgentInfo = { id: ids[i], role, name, status: 'idle' };
          emit({ type: 'agent.spawned', agent, projectId: d.id });
        });
        startDemoProgress((p) => { if (!paused()) emit({ type: 'progress', progress: p, projectId: d.id }); }, d.id, d.every);
        script(d.id, ids, di);
      }, 300 + di * 200);
      setInterval(() => {
        if (paused()) return;
        const i = 1 + Math.floor(Math.random() * (ids.length - 1));
        const st = STATUS[Math.floor(Math.random() * STATUS.length)];
        const say = SAY[Math.floor(Math.random() * SAY.length)];
        emit({ type: 'agent.status', agentId: ids[i], status: st, bubble: say, projectId: d.id });
        if (Math.random() < 0.5) emit({ type: 'agent.move', agentId: ids[i], to: ROOMS[Math.floor(Math.random() * ROOMS.length)], projectId: d.id });
        if (Math.random() < 0.15) emit({ type: 'agent.log', agentId: ids[i], text: TOOLS[Math.floor(Math.random() * TOOLS.length)], projectId: d.id });
      }, 2200 + di * 900);
    });
  };
  return {
    limits: { refresh: async () => { await new Promise((r) => setTimeout(r, 800)); emitLimits(); } },
    async send(cmd) {
      const setSt = (id: string | null, status: Project['status']) => projects.forEach((p) => { if (!id || p.id === id) p.status = status; });
      if (cmd.type === 'project.create') {
        const t = new Date().toISOString();
        projects.unshift({ id: 'p' + Date.now(), name: cmd.name, path: cmd.path, team: cmd.team, permissionMode: 'worker', saverMode: 'balanced', reportInterval: '30m', status: 'running', createdAt: t, lastActiveAt: t });
      } else if (cmd.type === 'user.prompt') {
        emit({ type: 'feed', at: new Date().toISOString(), who: 'Siz', text: cmd.text, color: '#FF5A1F', projectId: cmd.projectId });
      } else if (cmd.type === 'agent.message') {
        const nm = TEAM.find(([r], i) => r + '-' + (i + 1) === cmd.agentId)?.[1] ?? cmd.agentId;
        emit({ type: 'feed', at: new Date().toISOString(), who: 'Siz', text: `Siz → ${nm}: ${cmd.text}`, color: '#F2F2F2', projectId: cmd.projectId });
        setTimeout(() => emit({ type: 'feed', at: new Date().toISOString(), who: nm, text: `Tushundim: "${cmd.text.slice(0, 60)}". Hozir bajaraman (demo).`, color: '#5EE0D0', projectId: cmd.projectId }), 1500);
      } else if (cmd.type === 'project.pause') setSt(cmd.projectId, 'paused');
      else if (cmd.type === 'project.resume') setSt(cmd.projectId, 'running');
      else if (cmd.type === 'project.delete') { const i = projects.findIndex((p) => p.id === cmd.projectId); if (i >= 0) projects.splice(i, 1); }
      else if (cmd.type === 'projects.pauseAll') setSt(null, 'paused');
      else if (cmd.type === 'projects.runAll') setSt(null, 'running');
    },
    onEvent(cb) { evs.add(cb); start(); return () => evs.delete(cb); },
    onApproval(_cb: (r: ApprovalRequest) => void) { return () => {}; },
    listProjects: async () => projects.map((p) => ({ ...p })),
    cloud: createMockCloud(),
    liveStatus: async () => [{ projectId: 'calc', phase: 'planning', progress: 0, remainingMin: 0, activeAgents: 0, totalAgents: 0, needsUser: 0, missing: true }],
    auth: {
      status: async () => ({ loggedIn: false }),
      login: () => new Promise((r) => setTimeout(() => r({ ok: true }), 1500)),
      switchAccount: () => new Promise((r) => setTimeout(() => r({ ok: true }), 1500)),
    },
  };
}

export const bridge: GoomaBridge & { liveStatus?: () => Promise<import('@gooma/shared').ProjectLiveStatus[]>; dbInfo?: () => Promise<{ embedded: boolean; label: string }> } = window.gooma ?? createMock();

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
    { tasksTotal: 64, tasksDone: 41, tokensTotal: 1840000, id: 'a1', username: 'asadbek', displayName: 'Asadbek', isAdmin: true, disabled: false, createdAt: ago(60 * 24 * 30), lastLoginAt: ago(1), failedAttempts: 0, projectCount: 3, online: true },
    { tasksTotal: 22, tasksDone: 15, tokensTotal: 612000, id: 'a2', username: 'malika', displayName: 'Malika Karimova', isAdmin: false, disabled: false, createdAt: ago(60 * 24 * 12), lastLoginAt: ago(95), failedAttempts: 0, projectCount: 2, online: false },
    { tasksTotal: 0, tasksDone: 0, tokensTotal: 0, id: 'a3', username: 'jasur', displayName: 'Jasur', isAdmin: false, disabled: false, createdAt: ago(60 * 24 * 5), lastLoginAt: ago(300), failedAttempts: 0, lockedUntil: new Date(Date.now() + 4 * 60_000).toISOString(), projectCount: 0, online: false },
    { tasksTotal: 7, tasksDone: 7, tokensTotal: 95000, id: 'a4', username: 'dilnoza', displayName: 'Dilnoza', isAdmin: false, disabled: true, createdAt: ago(60 * 24 * 2), failedAttempts: 0, projectCount: 1, online: false },
  ];
  let events: LoginEvent[] = [
    { id: 5, userId: 'a1', username: 'asadbek', at: ago(1), ok: true, source: 'desktop', reason: 'ok' },
    { id: 4, userId: 'a3', username: 'jasur', at: ago(3), ok: false, source: 'desktop', reason: 'locked' },
    { id: 3, userId: 'a4', username: 'dilnoza', at: ago(40), ok: false, source: 'desktop', reason: 'disabled' },
    { id: 2, username: 'admin', at: ago(120), ok: false, source: 'desktop', reason: 'unknown_user' },
    { id: 1, userId: 'a2', username: 'malika', at: ago(95), ok: true, source: 'unlock', reason: 'ok' },
  ];
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  const P = (id: string, ownerId: string, ownerUsername: string, name: string, path: string, phase: AdminProjectRow['phase'], progress: number, td: number, tt: number, agents: number, tokens: number, created: number, last: number, status = 'running'): AdminProjectRow =>
    ({ id, ownerId, ownerUsername, name, path, status, phase, progress, tasksDone: td, tasksTotal: tt, agents, tokens, createdAt: ago(created), lastActiveAt: ago(last) });
  const projectsAll: AdminProjectRow[] = [
    P('p1', 'a1', 'asadbek', 'Onlayn do‘kon', '/home/asadbek/projects/shop', 'building', 0.62, 28, 45, 4, 1120000, 60 * 24 * 20, 2),
    P('p2', 'a1', 'asadbek', 'CRM tizimi', '/home/asadbek/projects/crm', 'testing', 0.84, 13, 15, 4, 540000, 60 * 24 * 9, 35),
    P('p3', 'a1', 'asadbek', 'Telegram bot', '/home/asadbek/projects/bot', 'done', 1, 4, 4, 3, 180000, 60 * 24 * 4, 60 * 30, 'done'),
    P('p4', 'a2', 'malika', 'Klinika sayti', '/home/malika/dev/clinic', 'building', 0.4, 9, 22, 4, 420000, 60 * 24 * 6, 110, 'paused'),
    P('p5', 'a2', 'malika', 'Mobil ilova API', '/home/malika/dev/api', 'planning', 0.08, 1, 12, 2, 192000, 60 * 24 * 2, 60 * 22),
    P('p6', 'a4', 'dilnoza', 'Blog', '/home/dilnoza/blog', 'done', 1, 7, 7, 3, 95000, 60 * 24 * 2, 60 * 40, 'done'),
  ];
  const audits: AuditEntry[] = [
    { id: 6, actor: 'asadbek', action: 'user.block', target: 'dilnoza', at: ago(50) },
    { id: 5, actor: 'asadbek', action: 'user.reset_password', target: 'jasur', at: ago(60 * 5), details: 'Yangi shifrlash kaliti yaratildi' },
    { id: 4, actor: 'asadbek', action: 'user.admin_on', target: 'malika', at: ago(60 * 24 * 3) },
    { id: 3, actor: 'dilnoza', action: 'user.create', target: 'dilnoza', at: ago(60 * 24 * 2) },
    { id: 2, actor: 'jasur', action: 'user.create', target: 'jasur', at: ago(60 * 24 * 5) },
    { id: 1, actor: 'asadbek', action: 'user.create', target: 'asadbek', at: ago(60 * 24 * 30) },
  ];
  const note = (action: string, target?: string, details?: string) => { audits.unshift({ id: Date.now(), actor: 'asadbek', action, target, at: new Date().toISOString(), details }); };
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
      patch(id, (x) => ({ ...x, disabled: d })); note(d ? 'user.block' : 'user.unblock', u?.username); return ok();
    },
    async setAdmin(id, v) {
      const u = users.find((x) => x.id === id);
      if (!v && u?.isAdmin && admins() <= 1) return { ok: false, error: 'Oxirgi administratorni olib bo‘lmaydi' };
      patch(id, (x) => ({ ...x, isAdmin: v })); note(v ? 'user.admin_on' : 'user.admin_off', u?.username); return ok();
    },
    async unlock(id) { note('user.unlock', users.find((x) => x.id === id)?.username); patch(id, (x) => ({ ...x, lockedUntil: undefined, failedAttempts: 0 })); return ok(); },
    async resetPassword(_id, pw) { const p = passwordProblems(pw); if (!p.length) note('user.reset_password', users.find((x) => x.id === _id)?.username, 'Yangi shifrlash kaliti yaratildi'); return p.length ? { ok: false, error: p.join('; ') } : ok(); },
    async deleteUser(id) {
      if (users.find((x) => x.id === id)?.online) return { ok: false, error: 'O‘zingizni o‘chira olmaysiz' };
      note('user.delete', users.find((x) => x.id === id)?.username); users = users.filter((x) => x.id !== id); return ok();
    },
    devices: async () => devices.map((d) => ({ ...d })),
    async kickDevice(id) { devices = devices.filter((d) => d.id !== id); },
    async overview(): Promise<AdminOverview> {
      const L = [3, 2, 4, 5, 1, 0, 2, 3, 4, 6, 3, 2, 5, 4], T = [6, 9, 14, 11, 4, 2, 7, 12, 18, 15, 9, 6, 16, 11];
      return {
        users: users.length, activeToday: 3, runningProjects: projectsAll.filter((p) => p.status === 'running').length, activeAgents: 8, tasksDoneToday: 11,
        tokensToday: 1_660_000, failedLogins24h: events.filter((e) => !e.ok).length,
        days: L.map((l, i) => ({ day: day(13 - i), logins: l, tasksDone: T[i] })),
        online: users.filter((u) => u.online || u.id === 'a2').map((u) => ({ id: u.id, username: u.username, displayName: u.displayName, lastLoginAt: u.lastLoginAt })),
      };
    },
    async projects() { return projectsAll.map((p) => ({ ...p })); },
    async userDetail(id) {
      const user = users.find((u) => u.id === id);
      if (!user) return null;
      const D = [2, 5, 3, 0, 4, 6, 3];
      return { user: { ...user }, projects: projectsAll.filter((p) => p.ownerId === id), tasksByDay: D.map((d, i) => ({ day: day(6 - i), done: d })), logins: events.filter((e) => e.userId === id) };
    },
    async audit(n = 100) { return audits.slice(0, n); },
  };
}
export const adminApi: AdminBridge | undefined = window.gooma ? window.gooma.admin : createMockAdmin();

/** Brauzer (mock) rejimi uchun bulut demo ma'lumotlari. */
function createMockCloud(): NonNullable<GoomaBridge['cloud']> {
  let secret = false, workflow = false, keySaved = false; const iso = () => new Date().toISOString();
  const tasks: import('@gooma/shared').CloudTask[] = [
    { number: 12, title: 'Kirish sahifasiga "parolni unutdim" qo‘shish', url: '#', status: 'ready', createdAt: iso(), pr: { number: 13, url: '#', merged: false } },
    { number: 11, title: 'README ni yangilash', url: '#', status: 'running', createdAt: iso() },
    { number: 10, title: 'Testlar xatosini tuzatish', url: '#', status: 'error', createdAt: iso() },
  ];
  const ok = async () => ({ ok: true });
  return {
    info: async () => ({ repo: 'demo/loyiha', ghInstalled: true, ghLoggedIn: true, ghUser: 'demo', workflow, secret, model: 'claude-sonnet-5-5' }),
    createRepo: async () => ({ ok: true, repo: 'demo/loyiha' }),
    installWorkflow: async () => { workflow = true; return { ok: true, changed: true, pushed: true }; },
    setSecret: async () => { secret = true; return { ok: true }; },
    keyStatus: async () => ({ saved: keySaved, savedAt: keySaved ? iso() : undefined }),
    keySave: async () => { keySaved = true; return { ok: true, saved: true, savedAt: iso() }; },
    keyRemove: async () => { keySaved = false; return { ok: true }; },
    enableAll: async () => { secret = true; workflow = true; return { ok: true, repo: 'demo/loyiha', steps: [
      { id: 'repo', label: 'Repo ulangan', ok: true, detail: 'demo/loyiha' }, { id: 'workflow', label: 'Workflow yozildi va push qilindi', ok: true },
      { id: 'secret', label: 'Claude kaliti GitHub secret ga yozildi', ok: true }, { id: 'permissions', label: 'Actions PR ochish ruxsati', ok: true }, { id: 'label', label: 'gooma yorlig‘i', ok: true }] }; },
    keyHealth: async () => ({ state: 'ok' as const, detail: 'Oxirgi run muvaffaqiyatli tugagan' }),
    tasks: async () => ({ ok: true, tasks: tasks.map((t) => ({ ...t })) }),
    merge: async (_p, n) => { const t = tasks.find((x) => x.pr?.number === n); if (t) { t.status = 'merged'; t.pr!.merged = true; } return { ok: true }; },
    comment: ok,
    createTask: async (_p, title) => { tasks.unshift({ number: 13 + tasks.length, title, url: '#', status: 'queued', createdAt: iso() }); return { ok: true }; },
    qr: async () => '',
    connectClaude: async () => { secret = true; return { ok: true }; },
    connectCancel: async () => {}, connectCode: async () => {}, onConnectState: () => () => {},
  };
}

// Brauzer (mock) rejimida arxitektura: namunaviy hujjat va fayl yuklab olish.
if (isMock && !bridge.arch) {
  const MOCK_MD = '# Onlayn do‘kon — arxitektura\n\n## Umumiy ko‘rinish\nKatalog, savat va Click orqali to‘lov.\n\n## Modullar jadvali\n| Modul | Qatlam | Rol |\n|---|---|---|\n| Baza sxemasi | Baza | Backend |\n| Buyurtmalar API | API | Backend |\n| Mahsulotlar katalogi UI | UI | Frontend |\n\n## Xavflar\n- Interfeys o‘zgarsa, bog‘liq modullar qayta ishlanadi.\n';
  const dl = (name: string, blob: Blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  bridge.arch = {
    read: async () => MOCK_MD,
    save: async (r) => {
      const ext = r.kind === 'pdf' ? 'html' : r.kind;
      const blob = r.kind === 'png' ? new Blob([Uint8Array.from(atob(r.base64 ?? ''), (c) => c.charCodeAt(0))], { type: 'image/png' }) : new Blob([r.kind === 'pdf' ? r.html ?? '' : r.text ?? ''], { type: 'text/plain' });
      dl(`${r.defaultName}.${ext}`, blob);
      return { ok: true, path: `${r.defaultName}.${ext}` };
    },
  };
}
