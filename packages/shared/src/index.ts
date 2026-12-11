import type { CloudBridge } from './cloud.js';
// @gooma/shared — barcha modullar o'rtasidagi umumiy shartnoma (contract).
// Engine (orchestrator), desktop (Electron) va office (PixiJS sahna) faqat shu tiplar orqali gaplashadi.

// ───────────── Rollar ─────────────
export type RoleId =
  | 'pm'
  | 'architect'
  | 'frontend'
  | 'backend'
  | 'integration'
  | 'mobile'
  | 'designer'
  | 'server'
  | 'security'
  | 'tester'
  | 'secretary' // kotiba
  | 'saver' // tejamkor
  | 'git' // GitHub roboti (sinxronlashni dvigatel boshqaradi, Claude chaqirmaydi)
  | 'deploy'; // Deploy agenti (tasdiqli chiqarish)

export type ModelTier = 'opus' | 'sonnet' | 'haiku';

export const MODEL_IDS: Record<ModelTier, string> = {
  opus: 'claude-opus-5-5',
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5',
};

export type RoomId = 'dev' | 'pm' | 'architecture' | 'reception' | 'server' | 'security' | 'testlab' | 'library' | 'git';

export interface RoleDef {
  id: RoleId;
  title: string; // o'zbekcha nomi
  short: string; // nom yorlig'i (odam tushunadigan): Frontend, Tester, ...
  model: ModelTier;
  room: RoomId;
  color: string; // robot rangi (hex)
  min: number;
  max: number;
  defaultCount: number;
  locked?: boolean; // PM — doim 1 ta
  description: string;
}

export const ROLES: Record<RoleId, RoleDef> = {
  pm: { id: 'pm', title: 'PM', short: 'PM', model: 'opus', room: 'pm', color: '#FF5A1F', min: 1, max: 1, defaultCount: 1, locked: true, description: 'Promptlarni yozadi, ishni taqsimlaydi, hisobot beradi' },
  architect: { id: 'architect', title: 'Arxitektor', short: 'Arxitektor', model: 'opus', room: 'architecture', color: '#E8D5B0', min: 0, max: 1, defaultCount: 1, description: 'Avval to‘liq arxitektura va modullarni rejalaydi, keyin dasturchilarga beradi' },
  frontend: { id: 'frontend', title: 'Frontend dasturchi', short: 'Frontend', model: 'sonnet', room: 'dev', color: '#FF8A5C', min: 0, max: 9, defaultCount: 2, description: 'Interfeys, sahifalar, komponentlar' },
  backend: { id: 'backend', title: 'Backend dasturchi', short: 'Backend', model: 'sonnet', room: 'dev', color: '#FFC861', min: 0, max: 9, defaultCount: 2, description: 'API, biznes mantiq, PostgreSQL' },
  integration: { id: 'integration', title: 'Integratsiya', short: 'Integrator', model: 'sonnet', room: 'dev', color: '#F2F2F2', min: 0, max: 3, defaultCount: 1, description: 'Kodni birlashtiradi, merge qiladi' },
  mobile: { id: 'mobile', title: 'Mobil dasturchi', short: 'Mobil', model: 'sonnet', room: 'dev', color: '#FF8A5C', min: 0, max: 5, defaultCount: 0, description: 'Android / iOS ilova' },
  designer: { id: 'designer', title: 'Dizayner', short: 'Dizayner', model: 'sonnet', room: 'dev', color: '#FF5A1F', min: 0, max: 3, defaultCount: 0, description: 'Ekranlar, ranglar, UI tizimi' },
  server: { id: 'server', title: 'Server dasturchi', short: 'Server', model: 'sonnet', room: 'server', color: '#7FB2FF', min: 0, max: 5, defaultCount: 2, description: 'Docker, CI/CD, deploy' },
  security: { id: 'security', title: 'Xavfsizlik', short: 'Xavfsizlik', model: 'opus', room: 'security', color: '#C9A2FF', min: 0, max: 4, defaultCount: 2, description: 'Audit, kalitlar, zaifliklar' },
  tester: { id: 'tester', title: 'Tester', short: 'Tester', model: 'sonnet', room: 'testlab', color: '#4FD18B', min: 0, max: 6, defaultCount: 2, description: 'Unit va e2e testlar, buglar' },
  secretary: { id: 'secretary', title: 'Kotiba', short: 'Kotiba', model: 'haiku', room: 'reception', color: '#F2F2F2', min: 0, max: 1, defaultCount: 1, description: 'Hammasini LOYIHA.md ga saqlaydi' },
  git: { id: 'git', title: 'GitHub', short: 'GitHub', model: 'haiku', room: 'git', color: '#9AA7B8', min: 0, max: 1, defaultCount: 0, description: 'Sinxronlaydi: jamoadoshlar o‘zgarishlari va yuborish (limit sarflamaydi)' },
  deploy: { id: 'deploy', title: 'Deploy', short: 'Deploy', model: 'sonnet', room: 'server', color: '#FF7AB6', min: 0, max: 1, defaultCount: 0, description: 'Chiqarishga tayyorlaydi; buyruqni faqat siz tasdiqlasangiz bajariladi' },
  saver: { id: 'saver', title: 'Tejamkor', short: 'Tejamkor', model: 'haiku', room: 'reception', color: '#5EE0D0', min: 0, max: 1, defaultCount: 1, description: 'Limitni tejaydi: prompt siqish, kesh, arzon model' },
};

export type TeamConfig = Partial<Record<RoleId, number>>;

export function defaultTeam(): TeamConfig {
  const t: TeamConfig = {};
  for (const r of Object.values(ROLES)) t[r.id] = r.defaultCount;
  return t;
}

// ───────────── Agentlar ─────────────
export type AgentStatus = 'idle' | 'thinking' | 'working' | 'testing' | 'reviewing' | 'reading' | 'walking' | 'waiting' | 'done' | 'error';

export interface AgentInfo {
  id: string; // masalan "frontend-1"
  role: RoleId;
  name: string; // "FE-1"
  status: AgentStatus;
  bubble?: string; // ofisdagi pufakcha matni
  taskId?: string;
  sessionId?: string; // claude --resume uchun
}

// ───────────── Vazifalar ─────────────
export type TaskStatus = 'queued' | 'in_progress' | 'testing' | 'review' | 'done' | 'failed' | 'blocked';

export interface Task {
  id: string;
  projectId: string;
  moduleId?: string; // qaysi modulga tegishli
  title: string;
  role: RoleId; // qaysi rol bajaradi
  assigneeId?: string;
  prompt: string; // PM yozgan kuchli prompt
  dependsOn: string[];
  status: TaskStatus;
  progress: number; // 0..100
  createdAt: string;
  updatedAt: string;
}

// ───────────── Loyiha va sozlamalar ─────────────
export type PermissionMode = 'observe' | 'worker' | 'full'; // Kuzatish | Ishchi | To'liq kirish
export type SaverMode = 'saver' | 'balanced' | 'power'; // Tejamkor | Muvozanat | Kuchli
export type ReportInterval = '15m' | '30m' | 'on_task_done' | 'end_of_day';

export interface Project {
  id: string;
  name: string;
  path: string; // loyiha papkasi
  team: TeamConfig;
  permissionMode: PermissionMode;
  saverMode: SaverMode;
  reportInterval: ReportInterval;
  /** Arxitektor rejasi foydalanuvchi tasdig'isiz boshlansin (default: yo'q). */
  autoApprovePlan?: boolean;
  status: 'running' | 'paused' | 'done';
  createdAt: string;
  lastActiveAt: string;
}

export interface UsageStats {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  savedTokens: number; // Tejamkor tejagani
  limitUsedPct: number; // 0..100 (taxminiy)
}

export interface PmReport {
  id: string;
  projectId: string;
  at: string;
  summary: string[]; // nuqtalar
  needsFromUser: string[];
  markdownPath: string; // docs/reports/...
}

// ───────────── Modullar va progress ─────────────
// Arxitektor loyihani modullarga bo'ladi; har modulning progressi va vaqt bahosi kuzatiladi.
export type ModuleStatus = 'planned' | 'in_progress' | 'testing' | 'done' | 'blocked';
export interface ModuleInfo {
  id: string;
  projectId: string;
  name: string; // "To'lov (Click)"
  description: string;
  layer: string; // "UI" | "API" | "Baza" | "Infra" | ...
  ownerRole: RoleId;
  status: ModuleStatus;
  progress: number; // 0..100 (bajarilgan vazifalar og'irligi bo'yicha)
  tasksDone: number;
  tasksTotal: number;
  current?: string; // hozir nima qilinyapti
  estimateMin: number; // arxitektor bahosi, daqiqa
  spentMin: number; // sarflangan vaqt
  remainingMin: number; // qolgan vaqt bahosi (real tezlik bo'yicha yangilanadi)
  dependsOn: string[]; // boshqa modul id lari
}
export interface ProjectProgress {
  projectId: string;
  phase: 'planning' | 'architecture' | 'awaiting_approval' | 'building' | 'testing' | 'done';
  progress: number; // 0..100 umumiy
  spentMin: number;
  remainingMin: number;
  modules: ModuleInfo[];
  architectureDoc?: string; // docs/ARXITEKTURA.md yo'li
}

// ───────────── Hodisalar (engine → UI) ─────────────
export type OfficeEvent =
  | { type: 'limits'; limits: ClaudeLimits } // Claude akkaunt limitlari (har javobdan keyin yangilanadi)
  | { type: 'agent.spawned'; agent: AgentInfo }
  | { type: 'agent.status'; agentId: string; status: AgentStatus; bubble?: string }
  | { type: 'agent.move'; agentId: string; to: RoomId | { agentId: string } } // xonaga yoki boshqa agent oldiga borish
  | { type: 'agent.log'; agentId: string; text: string }
  | { type: 'agent.removed'; agentId: string }
  | { type: 'task.created'; task: Task }
  | { type: 'task.updated'; task: Task }
  | { type: 'feed'; at: string; who: string; text: string; color?: string }
  | { type: 'usage'; usage: UsageStats }
  | { type: 'report'; report: PmReport }
  | { type: 'memory.read'; agentId: string; file: string; pct: number } // LOYIHA.md o'qish jarayoni
  | { type: 'progress'; progress: ProjectProgress } // modullar jadvali, umumiy progress
  | { type: 'pm.options'; projectId: string; choice: PmChoice } // PM variantlar va maslahat beradi
  | ({ type: 'plan.proposal'; projectId: string } & PlanProposal) // Arxitektor rejasi tasdiqni kutmoqda
  | { type: 'plan.resolved'; projectId: string; outcome: 'approved' | 'cancelled' | 'revising' }
  | { type: 'task.removed'; taskId: string } // reja qayta tuzilganda ishga tushmagan vazifa o'chirildi
  | { type: 'error'; message: string }
  | { type: 'project.missing'; projectId: string; missing: boolean } // loyiha papkasi yo'qoldi / topildi
  | { type: 'project.removed'; projectId: string }
  | { type: 'sync.status'; status: SyncStatus } // GitHub sinxronlash holati
  | { type: 'team.state'; state: TeamState }
  | { type: 'deploy.result'; ok: boolean; command: string }; // jamoa: a'zolar, egalik, boshqalar progressi

// PM foydalanuvchiga variantlar taklif qiladi (masalan: "To'lov uchun qaysi tizim?")
export interface PmOption {
  id: string;
  title: string; // qisqa nom: "Click"
  detail: string; // nimasi yaxshi/yomon
  recommended?: boolean; // PM tavsiyasi
}
export interface PmChoice {
  id: string;
  question: string;
  options: PmOption[];
  advice: string; // PM maslahati: nega shu variantni tavsiya qiladi
  allowCustom: boolean; // "boshqa" deb o'zi yozishi mumkin
}

// Bir nechta loyiha parallel ishlaganda: engine har hodisaga projectId qo'shadi,
// UI ochiq ofisga tegishlisini ko'rsatadi, Loyihalar ekrani esa hammasini jamlaydi.
export type ScopedEvent = OfficeEvent & { projectId?: string };

// Loyihalar ekranidagi jonli karta uchun qisqa holat
export interface ProjectLiveStatus {
  projectId: string;
  phase: ProjectProgress['phase'];
  progress: number;
  remainingMin: number;
  activeAgents: number;
  totalAgents: number;
  lastActivity?: string; // oxirgi feed satri
  needsUser: number; // PM javob kutayotgan savollar soni
  missing?: boolean; // loyiha papkasi topilmadi
}

// ───────────── Buyruqlar (UI → engine) ─────────────
export type EngineCommand =
  | { type: 'user.prompt'; projectId: string; text: string }
  | { type: 'agent.message'; projectId: string; agentId: string; text: string } // PM'siz, to'g'ridan-to'g'ri bitta agentga yozish
  | { type: 'project.open'; projectId: string }
  | { type: 'project.create'; name: string; path: string; team: TeamConfig }
  | { type: 'project.pause'; projectId: string }
  | { type: 'project.resume'; projectId: string }
  | { type: 'project.delete'; projectId: string; deleteFiles?: boolean } // loyihani gooma'dan o'chirish (fayllar tegilmaydi)
  | { type: 'project.relocate'; projectId: string; path: string } // papka ko'chirilgan/qayta tanlangan
  | { type: 'project.close'; projectId: string } // ofisni yopish (fon rejimida to'xtatmasdan)
  | { type: 'projects.runAll' } | { type: 'projects.pauseAll' }
  | { type: 'team.update'; projectId: string; team: TeamConfig }
  | { type: 'settings.update'; projectId: string; permissionMode?: PermissionMode; saverMode?: SaverMode; reportInterval?: ReportInterval; autoApprovePlan?: boolean }
  | { type: 'approval.answer'; requestId: string; approved: boolean }
  | { type: 'pm.choose'; projectId: string; choiceId: string; optionId?: string; custom?: string }
  | { type: 'plan.approve'; projectId: string; stack?: PlanStack } // reja tasdiqlandi (stack: tahrirlangan tanlovlar)
  | { type: 'plan.revise'; projectId: string; text: string } // o'zgartirish so'rovi: arxitektor qayta tuzadi
  | { type: 'plan.cancel'; projectId: string }
  | { type: 'sync.configure'; projectId: string; settings: Partial<SyncSettings> }
  | { type: 'sync.now'; projectId: string }
  | { type: 'sync.push'; projectId: string }
  | { type: 'team.load'; projectId: string }
  | { type: 'team.setOwner'; projectId: string; moduleName: string; github?: string }
  | { type: 'team.setMembers'; projectId: string; members: TeamMember[] }
  | { type: 'team.distribute'; projectId: string } // PM ishni bo'lib bersin (taklif jadvali)
  | { type: 'team.applyOwners'; projectId: string; owners: Record<string, string> }
  | { type: 'team.taklif'; projectId: string; id: string; accept: boolean };

// Xavfli amal uchun tasdiq so'rovi (engine → UI)
export interface ApprovalRequest {
  requestId: string;
  agentId: string;
  action: string; // masalan "rm -rf build/" yoki "git push"
  reason: string;
}

// Electron preload orqali renderer'ga beriladigan API
export interface GoomaBridge {
  github?: GithubBridge; // GitHub jamoa ishi
  cloud?: CloudBridge; // Bulut vazifalari (GitHub Actions)
  limits?: { refresh(): Promise<void> }; // Claude limitlarini hozir yangilash (Haiku, 1 so'rov)
  admin?: AdminBridge; // Boshqaruv paneli (faqat adminlar)
  users?: UserAuthBridge; // gooma foydalanuvchilari (login/parol, shifrlash)
  send(cmd: EngineCommand): Promise<void>;
  onEvent(cb: (e: ScopedEvent) => void): () => void; // e.projectId — qaysi loyihaga tegishli
  onApproval(cb: (r: ApprovalRequest) => void): () => void;
  listProjects(): Promise<Project[]>;
  auth: {
    status(): Promise<{ loggedIn: boolean; account?: string }>;
    login(): Promise<{ ok: boolean; error?: string }>;
    switchAccount?(): Promise<{ ok: boolean; error?: string }>; // boshqa Claude akkauntiga o'tish
  };
  arch?: { read(projectId: string): Promise<string>; save(req: ArchSaveRequest): Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }> }; // arxitektura eksporti (saqlash dialogi bilan)
  /** Chatga rasm biriktirish: <loyiha>/.gooma/attachments/ ga saqlaydi, nisbiy yo'lni qaytaradi. */
  attach?: { save(projectId: string, name: string, mime: string, dataBase64: string): Promise<{ ok: boolean; rel?: string; error?: string }> };
  os?: { homeDir(): Promise<string>; pickFolder(): Promise<string | null> };
  // Ichki Neovim (faqat Linux). Mock bridge'da yo'q.
  nvim?: {
    available(): Promise<boolean>;
    /** PTY id; tashqi terminal ochilsa 'external' */
    open(cwd: string): Promise<string>;
    write(id: string, data: string): void;
    resize(id: string, cols: number, rows: number): void;
    close(id: string): void;
    onData(cb: (id: string, data: string) => void): () => void;
    onExit(cb: (id: string, code: number) => void): () => void;
  };
  // Telefondan boshqarish (faqat Electron). Mock bridge'da yo'q.
  remote?: {
    status(): Promise<RemoteStatus>;
    start(): Promise<RemoteStatus>;
    stop(): Promise<void>;
    rotate(): Promise<RemoteStatus>;
    setTunnel?(on: boolean): Promise<RemoteStatus>;
    installTunnel?(): Promise<{ ok: boolean; error?: string }>;
    setKeepAwake?(on: boolean): Promise<RemoteStatus>;
    onCreated?(cb: (name: string) => void): () => void;
  };
}
export interface RemoteStatus { running: boolean; url?: string; pairingUrl?: string; qrDataUrl?: string; clients?: number;
  /** Internet orqali ulanish (Cloudflare quick tunnel) */
  tunnel?: 'off' | 'starting' | 'on' | 'missing' | 'error'; tunnelUrl?: string; tunnelWanted?: boolean; tunnelBinary?: boolean; tunnelAsset?: string | null; keepAwake?: boolean; tunnelProgress?: number; appUrl?: string; appPairingUrl?: string; appQrDataUrl?: string }

// ───────────── Brend ─────────────
// Logodagi "oo" — ikkita aniq yumaloq ilmoqli cheksizlik belgisi (viewBox 0 0 120 60, stroke 11).
export const LOGO_OO_PATH = 'M50.2 17.8A19.5 19.5 0 1 0 50.2 42.2L69.8 17.8A19.5 19.5 0 1 1 69.8 42.2Z';
export const BRAND_ORANGE = '#FF5A1F';

// ───────────── Foydalanuvchilar va xavfsizlik ─────────────
// Bitta kompyuterni bir necha kishi ishlatadi: har kim login/parol bilan faqat O'Z loyihalariga kiradi.
// Parol: scrypt bilan xeshlanadi (hech qachon ochiq saqlanmaydi).
// Shifrlash: har foydalanuvchining tasodifiy ma'lumot kaliti (DEK, AES-256-GCM) bor; DEK paroldan
// scrypt bilan olingan kalit bilan o'ralib saqlanadi va faqat login paytida xotirada ochiladi.
// Bazadagi maxfiy maydonlar (promptlar, feed, hisobotlar, loglar, qarorlar, telefon tokeni) shifrlangan.
// Claude akkaunti ham har foydalanuvchiga alohida: CLAUDE_CONFIG_DIR = <userData>/users/<id>/claude.
export interface UserPublic {
  id: string;
  username: string;
  displayName: string;
  createdAt: string;
  lastLoginAt?: string;
  isAdmin?: boolean;
}

export interface AuthResult {
  ok: boolean;
  user?: UserPublic;
  error?: string; // "Login yoki parol noto'g'ri", "Juda ko'p urinish — 5 daqiqadan keyin"
}

export interface UserAuthBridge {
  hasUsers(): Promise<boolean>; // birinchi ishga tushirishda — ro'yxatdan o'tish ekrani
  register(username: string, displayName: string, password: string): Promise<AuthResult>;
  login(username: string, password: string): Promise<AuthResult>;
  logout(): Promise<void>; // kalitlar xotiradan o'chiriladi, engine to'xtatiladi
  current(): Promise<UserPublic | null>;
  changePassword(oldPassword: string, newPassword: string): Promise<AuthResult>;
  lock(): Promise<void>; // ekranni qulflash (parol qayta so'raladi), agentlar ishlashda davom etadi
}

// Parol talablari (UI va server bir xil tekshiradi)
export const PASSWORD_MIN_LENGTH = 10;
export function passwordProblems(pw: string): string[] {
  const p: string[] = [];
  if (pw.length < PASSWORD_MIN_LENGTH) p.push(`Kamida ${PASSWORD_MIN_LENGTH} ta belgi`);
  if (!/[a-zа-я]/i.test(pw)) p.push('Kamida bitta harf');
  if (!/\d/.test(pw)) p.push('Kamida bitta raqam');
  return p;
}

// ───────────── Boshqaruv paneli (admin) ─────────────
export interface AdminUserRow {
  id: string;
  username: string;
  displayName: string;
  isAdmin: boolean;
  disabled: boolean;
  createdAt: string;
  lastLoginAt?: string;
  failedAttempts: number;
  lockedUntil?: string;
  projectCount: number;
  online: boolean;
  tasksTotal?: number;
  tasksDone?: number;
  tokensTotal?: number;
}
export interface LoginEvent {
  id: number;
  userId?: string;
  username: string;
  at: string;
  ok: boolean;
  source: 'desktop' | 'unlock';
  reason?: string; // 'ok' | 'wrong_password' | 'locked' | 'disabled' | 'unknown_user'
}
export interface DeviceInfo {
  id: string;
  ip: string;
  userAgent: string;
  connectedAt: string;
  lastSeenAt: string;
}
export interface AdminBridge {
  listUsers(): Promise<AdminUserRow[]>;
  loginHistory(limit?: number): Promise<LoginEvent[]>;
  setDisabled(userId: string, disabled: boolean): Promise<AuthResult>;
  setAdmin(userId: string, isAdmin: boolean): Promise<AuthResult>;
  unlock(userId: string): Promise<AuthResult>;
  /** Yangi DEK yaratiladi: foydalanuvchining eski shifrlangan ma'lumotlari o'qilmay qoladi */
  resetPassword(userId: string, newPassword: string): Promise<AuthResult>;
  deleteUser(userId: string): Promise<AuthResult>;
  devices(): Promise<DeviceInfo[]>;
  kickDevice(id: string): Promise<void>;
  overview(): Promise<AdminOverview>;
  userDetail(userId: string): Promise<AdminUserDetail | null>;
  projects(): Promise<AdminProjectRow[]>;
  audit(limit?: number): Promise<AuditEntry[]>;
}

// ───────────── Claude akkaunt limitlari ─────────────
// claude CLI stream-json'dagi `rate_limit_event`dan olinadi (qo'shimcha so'rov yo'q, limit sarflanmaydi).
export interface LimitWindow {
  utilization: number; // 0..1 — ishlatilgan ulush
  resetsAt: number;    // unix soniya
  status: 'allowed' | 'allowed_warning' | 'rejected' | string;
}
export interface ClaudeLimits {
  fiveHour?: LimitWindow;
  sevenDay?: LimitWindow;
  status: string;          // umumiy holat
  updatedAt: number;       // unix ms
}

// ───────────── Boshqaruv paneli: kengaytma (statistika, audit) ─────────────
export interface AdminDayStat { day: string; logins: number; tasksDone: number } // day: YYYY-MM-DD
export interface AdminOverview {
  users: number;
  activeToday: number;
  runningProjects: number;
  activeAgents: number;
  tasksDoneToday: number;
  tokensToday: number; // bugun faol bo'lgan loyihalarning jami tokenlari (usage jadvalida sana yo'q)
  failedLogins24h: number;
  days: AdminDayStat[]; // oxirgi 14 kun, eskidan yangiga
  online: { id: string; username: string; displayName: string; lastLoginAt?: string }[];
}
export interface AdminProjectRow {
  id: string;
  ownerId?: string;
  ownerUsername?: string;
  name: string;
  path: string;
  status: string;
  phase: 'planning' | 'building' | 'testing' | 'done';
  progress: number; // 0..1
  tasksDone: number;
  tasksTotal: number;
  agents: number;
  tokens: number;
  createdAt: string;
  lastActiveAt: string;
}
export interface AdminUserDetail {
  user: AdminUserRow;
  projects: AdminProjectRow[];
  tasksByDay: { day: string; done: number }[]; // 7 kun
  logins: LoginEvent[];
}
export interface AuditEntry {
  id: number;
  actorId?: string;
  actor: string;
  action: string; // 'user.create' | 'user.block' | 'user.unblock' | 'user.unlock' | 'user.admin_on' | 'user.admin_off' | 'user.reset_password' | 'user.delete'
  target?: string;
  at: string;
  details?: string;
}

// ───────────── Jamoa va GitHub sinxronlash ─────────────
// Repoda: docs/gooma/team.json (a'zolar + modul egalari), docs/gooma/progress/<github>.json (har a'zoning progressi).
export interface TeamMember { name: string; github: string; email?: string; roles?: RoleId[] }
export interface TeamFile { members: TeamMember[]; modules: Record<string, string>; owner?: string } // modul nomi (yoki id) -> egasi github
export interface MemberModuleProgress { name: string; status: ModuleStatus; progress: number }
export interface MemberProgress { github: string; updatedAt: string; progress: number; modules: MemberModuleProgress[] }
export interface SyncSettings {
  remoteUrl?: string; branch: string; autoPush: boolean;
  intervalMin: number; // 0 = avtomatik sinxronlash o'chiq
  runUnassigned: boolean; // "Belgilanmaganlarni ham bajarish"
  me?: TeamMember; // mahalliy foydalanuvchining GitHub identifikatori
}
export const DEFAULT_SYNC: SyncSettings = { branch: 'main', autoPush: false, intervalMin: 5, runUnassigned: true };
export interface SyncStatus {
  projectId: string;
  state: 'off' | 'idle' | 'syncing' | 'error' | 'conflict';
  lastSyncAt?: string; ahead: number; behind: number; error?: string;
}
export interface TeamState { projectId: string; settings: SyncSettings; status: SyncStatus; team: TeamFile; progresses: MemberProgress[]; plan?: PlanView }
export interface GithubBridge {
  /** git ls-remote bilan tekshiradi (mavjud git/gh kirish ma'lumotlari bilan). */
  verify(url: string): Promise<{ ok: boolean; error?: string; branches?: string[] }>;
  /** Repo'ni papkaga klonlaydi va gooma loyihasini yaratadi. */
  clone(url: string, dest: string, name?: string): Promise<{ ok: boolean; error?: string; projectId?: string }>;
  /** git config / gh orqali mahalliy identifikator. */
  identity(): Promise<TeamMember | null>;
  /** GitHub foydalanuvchilarini qidirish (gh api search/users). */
  searchUsers?(q: string): Promise<{ ok: boolean; error?: string; items: GhUserHit[] }>;
  /** Jamoadoshni collaborator sifatida taklif qilib, team.json ga qo'shadi. */
  invite?(projectId: string, login: string, roles: RoleId[]): Promise<{ ok: boolean; error?: string }>;
  /** a'zolar taklif holati: pending / accepted. */
  inviteStatus?(projectId: string): Promise<{ ok: boolean; error?: string; status: Record<string, InviteState> }>;
  /** Menga kelgan repo takliflari. */
  invitations?(): Promise<{ ok: boolean; error?: string; items: RepoInvitation[] }>;
  acceptInvitation?(id: number, dest?: string): Promise<{ ok: boolean; error?: string; projectId?: string }>;
  declineInvitation?(id: number): Promise<{ ok: boolean; error?: string }>;
}

export * from './cloud.js';
export * from './archdiagram.js';

// ───────────── Umumiy reja (docs/gooma/reja.json), takliflar, taklif/invite ─────────────
// Loyiha egasining gooma'si reja.json yozadi; jamoadoshlar sinxronda uni mahalliy bazaga import qiladi.
export const REJA_VERSION = 1;
export interface RejaTask { key: string; title: string; role: RoleId; status: TaskStatus; prompt?: string; estimateMin?: number; deps?: string[] /* "<modulKey>/<vazifaKey>" */ }
export interface RejaModule { key: string; name: string; description: string; layer?: string; ownerRole?: RoleId; owner?: string; deps: string[]; status: ModuleStatus; progress: number; estimateMin?: number; tasks: RejaTask[] }
export interface RejaFile { version: number; updatedAt: string; updatedBy: string; modules: RejaModule[]; resolved?: string[] /* hal qilingan takliflar id */ }
/** Jamoadosh egasi o'zgartirishni "taklif" sifatida yuboradi: docs/gooma/takliflar/<github>.json */
export interface Taklif { id: string; from: string; at: string; moduleKey: string; moduleName: string; owner?: string; note?: string }
export interface TaklifFile { github: string; updatedAt: string; items: Taklif[] }
/** Hamma ko'radigan bir xil jadval qatori (reja + barcha progress fayllari). */
export interface MergedRow { key: string; name: string; description: string; owner?: string; progress: number; status: ModuleStatus; tasksTotal: number; tasksDone: number; mine: boolean }
export interface DistributionRow { key: string; name: string; owner?: string; reason: string }
export interface PlanView { isOwner: boolean; owner?: string; rows: MergedRow[]; overall: number; takliflar: Taklif[]; proposal?: DistributionRow[]; updatedAt?: string; updatedBy?: string }
export interface GhUserHit { login: string; name?: string; avatar?: string }
export type InviteState = 'pending' | 'accepted' | 'unknown';
export interface RepoInvitation { id: number; repo: string; cloneUrl: string; inviter: string; at: string }
export interface ArchSaveRequest { kind: 'pdf' | 'png' | 'svg' | 'md' | 'json'; defaultName: string; text?: string; html?: string; base64?: string }

// ───────────── Reja tasdiqlash ─────────────
export interface StackChoice { label?: string; choice: string; why?: string; alternatives: string[] }
export interface PlanStack { frontend?: StackChoice; backend?: StackChoice; database?: StackChoice; other?: StackChoice[] }
export interface PlanProposalModule { name: string; layer: string; ownerRole: RoleId; estimateMin: number; deps: number[] } // deps: 1-asosli modul raqamlari
export interface PlanProposal { stack: PlanStack; modules: PlanProposalModule[]; totalMin: number; /** false: jamoada faqat egasi tasdiqlaydi */ canApprove: boolean }
