import type { AgentInfo, ApprovalRequest, OfficeEvent, Project } from '@gooma/shared';
import type { Db } from '@gooma/db';
import type { Runner } from './claude-runner.js';
import type { Saver } from './saver.js';
import type { Scheduler } from './scheduler.js';
import type { Decisions } from './decisions.js';
import type { Progress } from './progress.js';
import type { Reports } from './reports.js';
import type { TeamSync } from './sync.js';

export interface AgentState { info: AgentInfo; busy: boolean; sessionId?: string; memoryOffset: number }

export interface ProjectCtx {
  project: Project;
  db: Db;
  runner: Runner;
  saver: Saver;
  agents: Map<string, AgentState>;
  delayMs: number;
  maxParallel?: number;
  emit(e: OfficeEvent): void;
  feed(who: string, text: string, color?: string): void;
  askApproval(r: ApprovalRequest): Promise<boolean>;
  scheduler: Scheduler;
  reports: Reports;
  decisions: Decisions;
  progress: Progress;
  /** Fon vazifalari (arxitektor fazasi): idle() ularni kutadi. */
  bg: Set<Promise<unknown>>;
  lastActivity?: string;
  afterDecisions: (() => void)[];
  /** GitHub jamoa ishi (sinxronlash, egalik). */
  sync?: TeamSync;
  /** Jamoa tarkibi o'zgarganda agentlarni qayta moslash (git roboti uchun). */
  reconcile?: () => Promise<void>;
  /** Loyiha papkasi o'chirilgan: loyiha to'xtatilgan, hech narsa yozilmaydi. */
  missing?: boolean;
  /** Papka bor-yo'qligini tekshiradi; yo'q bo'lsa loyihani darhol to'xtatadi. true = hammasi joyida. */
  rootOk?: () => boolean;
  /** Ishlayotgan claude jarayonlari (vazifa bo'yicha) — papka yo'qolganda to'xtatiladi. */
  aborts?: Set<AbortController>;
}
