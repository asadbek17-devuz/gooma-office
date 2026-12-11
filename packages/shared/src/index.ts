// @gooma/shared — barcha modullar o'rtasidagi umumiy shartnoma (contract).
// Engine (orchestrator), desktop (Electron) va office (PixiJS sahna) faqat shu tiplar orqali gaplashadi.

// ───────────── Rollar ─────────────
export type RoleId =
  | 'pm'
  | 'frontend'
  | 'backend'
  | 'integration'
  | 'mobile'
  | 'designer'
  | 'server'
  | 'security'
  | 'tester'
  | 'secretary' // kotiba
  | 'saver'; // tejamkor

export type ModelTier = 'opus' | 'sonnet' | 'haiku';

export const MODEL_IDS: Record<ModelTier, string> = {
  opus: 'claude-opus-5-5',
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5',
};

export type RoomId = 'dev' | 'pm' | 'reception' | 'server' | 'security' | 'testlab' | 'library';

export interface RoleDef {
  id: RoleId;
  title: string; // o'zbekcha nomi
  short: string; // nom yorlig'i: FE, BE, ...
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
  frontend: { id: 'frontend', title: 'Frontend dasturchi', short: 'FE', model: 'sonnet', room: 'dev', color: '#FF8A5C', min: 0, max: 9, defaultCount: 2, description: 'Interfeys, sahifalar, komponentlar' },
  backend: { id: 'backend', title: 'Backend dasturchi', short: 'BE', model: 'sonnet', room: 'dev', color: '#FFC861', min: 0, max: 9, defaultCount: 2, description: 'API, biznes mantiq, PostgreSQL' },
  integration: { id: 'integration', title: 'Integratsiya', short: 'INT', model: 'sonnet', room: 'dev', color: '#F2F2F2', min: 0, max: 3, defaultCount: 1, description: 'Kodni birlashtiradi, merge qiladi' },
  mobile: { id: 'mobile', title: 'Mobil dasturchi', short: 'MOB', model: 'sonnet', room: 'dev', color: '#FF8A5C', min: 0, max: 5, defaultCount: 0, description: 'Android / iOS ilova' },
  designer: { id: 'designer', title: 'Dizayner', short: 'DZ', model: 'sonnet', room: 'dev', color: '#FF5A1F', min: 0, max: 3, defaultCount: 0, description: 'Ekranlar, ranglar, UI tizimi' },
  server: { id: 'server', title: 'Server dasturchi', short: 'SRV', model: 'sonnet', room: 'server', color: '#7FB2FF', min: 0, max: 5, defaultCount: 2, description: 'Docker, CI/CD, deploy' },
  security: { id: 'security', title: 'Xavfsizlik', short: 'SEC', model: 'opus', room: 'security', color: '#C9A2FF', min: 0, max: 4, defaultCount: 2, description: 'Audit, kalitlar, zaifliklar' },
  tester: { id: 'tester', title: 'Tester', short: 'QA', model: 'sonnet', room: 'testlab', color: '#4FD18B', min: 0, max: 6, defaultCount: 2, description: 'Unit va e2e testlar, buglar' },
  secretary: { id: 'secretary', title: 'Kotiba', short: 'KT', model: 'haiku', room: 'reception', color: '#F2F2F2', min: 0, max: 1, defaultCount: 1, description: 'Hammasini LOYIHA.md ga saqlaydi' },
  saver: { id: 'saver', title: 'Tejamkor', short: 'TJ', model: 'haiku', room: 'reception', color: '#5EE0D0', min: 0, max: 1, defaultCount: 1, description: 'Limitni tejaydi: prompt siqish, kesh, arzon model' },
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

// ───────────── Hodisalar (engine → UI) ─────────────
export type OfficeEvent =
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
  | { type: 'pm.options'; projectId: string; choice: PmChoice } // PM variantlar va maslahat beradi
  | { type: 'error'; message: string };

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

// ───────────── Buyruqlar (UI → engine) ─────────────
export type EngineCommand =
  | { type: 'user.prompt'; projectId: string; text: string }
  | { type: 'project.open'; projectId: string }
  | { type: 'project.create'; name: string; path: string; team: TeamConfig }
  | { type: 'project.pause'; projectId: string }
  | { type: 'project.resume'; projectId: string }
  | { type: 'team.update'; projectId: string; team: TeamConfig }
  | { type: 'settings.update'; projectId: string; permissionMode?: PermissionMode; saverMode?: SaverMode; reportInterval?: ReportInterval }
  | { type: 'approval.answer'; requestId: string; approved: boolean }
  | { type: 'pm.choose'; projectId: string; choiceId: string; optionId?: string; custom?: string };

// Xavfli amal uchun tasdiq so'rovi (engine → UI)
export interface ApprovalRequest {
  requestId: string;
  agentId: string;
  action: string; // masalan "rm -rf build/" yoki "git push"
  reason: string;
}

// Electron preload orqali renderer'ga beriladigan API
export interface GoomaBridge {
  send(cmd: EngineCommand): Promise<void>;
  onEvent(cb: (e: OfficeEvent) => void): () => void;
  onApproval(cb: (r: ApprovalRequest) => void): () => void;
  listProjects(): Promise<Project[]>;
  auth: {
    status(): Promise<{ loggedIn: boolean; account?: string }>;
    login(): Promise<{ ok: boolean; error?: string }>;
  };
}

// ───────────── Brend ─────────────
// Logodagi "oo" — ikkita aniq yumaloq ilmoqli cheksizlik belgisi (viewBox 0 0 120 60, stroke 11).
export const LOGO_OO_PATH = 'M50.2 17.8A19.5 19.5 0 1 0 50.2 42.2L69.8 17.8A19.5 19.5 0 1 1 69.8 42.2Z';
export const BRAND_ORANGE = '#FF5A1F';
