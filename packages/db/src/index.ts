import { randomUUID } from 'node:crypto';
import { createPool, type SqlPool } from './pool.js';
import type { AgentInfo, SyncSettings, ModuleInfo, PermissionMode, PmReport, Project, ReportInterval, RoleId, SaverMode, Task, TaskStatus, TeamConfig, UsageStats } from '@gooma/shared';
import { DEFAULT_URL, migrate } from './migrate.js';

export { migrate } from './migrate.js';
export * from './pool.js';

export interface AgentRow { id: string; projectId: string; role: RoleId; name: string; sessionId?: string; memoryOffset: number }
export interface FeedRow { id: number; at: string; who: string; text: string; color?: string }
export interface NewProject { name: string; path: string; team: TeamConfig; autoApprovePlan?: boolean; permissionMode?: PermissionMode; saverMode?: SaverMode; reportInterval?: ReportInterval }
export interface NewTask { projectId: string; title: string; role: RoleId; prompt: string; dependsOn?: string[]; id?: string; moduleId?: string; estimateMin?: number }
export type TaskPatch = Partial<Pick<Task, 'title' | 'assigneeId' | 'prompt' | 'status' | 'progress' | 'moduleId'>> & { output?: string; estimateMin?: number };
/** Vazifa + arxitektor bahosi (daqiqa). */
export type TaskRow = Task & { estimateMin: number };
export type NewModule = Pick<ModuleInfo, 'projectId' | 'name' | 'ownerRole'> & Partial<Omit<ModuleInfo, 'projectId' | 'name' | 'ownerRole'>> & { position?: number };
export type ModulePatch = Partial<Omit<ModuleInfo, 'id' | 'projectId'>>;

const iso = (d: Date | string) => new Date(d).toISOString();
const toProject = (r: any): Project => ({
  id: r.id, name: r.name, path: r.path, team: r.team, permissionMode: r.permission_mode, saverMode: r.saver_mode,
  reportInterval: r.report_interval, autoApprovePlan: !!r.auto_approve_plan, status: r.status, createdAt: iso(r.created_at), lastActiveAt: iso(r.last_active_at),
});
const toTask = (r: any): TaskRow => ({
  id: r.id, projectId: r.project_id, moduleId: r.module_id ?? undefined, estimateMin: r.estimate_min ?? 0, title: r.title, role: r.role, assigneeId: r.assignee_id ?? undefined, prompt: r.prompt,
  dependsOn: r.depends_on, status: r.status, progress: r.progress, createdAt: iso(r.created_at), updatedAt: iso(r.updated_at),
});
const toModule = (r: any): ModuleInfo => ({
  id: r.id, projectId: r.project_id, name: r.name, description: r.description, layer: r.layer, ownerRole: r.owner_role, status: r.status,
  progress: Number(r.progress), tasksDone: r.tasks_done, tasksTotal: r.tasks_total, current: r.current ?? undefined,
  estimateMin: Number(r.estimate_min), spentMin: Number(r.spent_min), remainingMin: Number(r.remaining_min), dependsOn: r.depends_on,
});
const MODULE_COLS: Record<string, string> = { name: 'name', description: 'description', layer: 'layer', ownerRole: 'owner_role', status: 'status', progress: 'progress', tasksDone: 'tasks_done', tasksTotal: 'tasks_total', current: 'current', estimateMin: 'estimate_min', spentMin: 'spent_min', remainingMin: 'remaining_min', dependsOn: 'depends_on', position: 'position' };
const toAgent = (r: any): AgentRow => ({ id: r.id, projectId: r.project_id, role: r.role, name: r.name, sessionId: r.session_id ?? undefined, memoryOffset: r.memory_offset });
const toUsage = (r: any): UsageStats => ({
  inputTokens: Number(r.input_tokens), outputTokens: Number(r.output_tokens), cacheReadTokens: Number(r.cache_read_tokens),
  savedTokens: Number(r.saved_tokens), limitUsedPct: Number(r.limit_used_pct),
});

/** Maydon shifrlovchi (tuzilmaviy: @gooma/auth Cipher bunga mos keladi). */
export interface FieldCipher { encrypt(s: string): string; decrypt(s: string): string }
export interface DbOptions { url?: string; /** Loyihalar egasi. Berilmasa faqat egasiz (legacy/dev) qatorlar ko'rinadi. */ ownerId?: string; cipher?: FieldCipher }
const PREFIX = 'v1:';

export type Db = ReturnType<typeof createDbFromPool>;

export async function createDb(opts?: string | DbOptions) {
  const o: DbOptions = typeof opts === 'string' ? { url: opts } : opts ?? {};
  const pool = createPool(o.url ?? process.env.GOOMA_DATABASE_URL ?? DEFAULT_URL);
  await migrate(pool);
  return createDbFromPool(pool, o.ownerId, o.cipher);
}

function createDbFromPool(pool: SqlPool, ownerId?: string, cipher?: FieldCipher) {
  const owner = ownerId ?? null;
  const q = (text: string, params?: unknown[]) => pool.query(text, params);
  // Egalik sharti: $n = ownerId. Bola jadvallar loyiha orqali tekshiriladi.
  const ownProj = (n: number) => `owner_id IS NOT DISTINCT FROM $${n}::uuid`;
  const ownChild = (col: string, n: number) => `${col} IN (SELECT id FROM projects WHERE ${ownProj(n)})`;
  async function assertOwn(projectId: string): Promise<void> {
    const r = await q(`SELECT 1 FROM projects WHERE id=$1 AND ${ownProj(2)}`, [projectId, owner]);
    if (!r.rows[0]) throw new Error(`Loyiha topilmadi: ${projectId}`);
  }
  const enc = (s: string) => (cipher ? cipher.encrypt(s) : s);
  const encNullable = (s: string | null | undefined) => (s == null ? null : enc(s));
  const dec = (s: string | null | undefined, flag: number) => (s != null && flag && cipher && s.startsWith(PREFIX) ? cipher.decrypt(s) : s ?? undefined);
  const encFlag = cipher ? 1 : 0;
  const toTaskD = (r: any): TaskRow => { const t = toTask(r); t.prompt = dec(r.prompt, r.enc) ?? ''; return t; };
  return {
    pool,
    async createProject(p: NewProject): Promise<Project> {
      const r = await q(
        `INSERT INTO projects(id,name,path,team,permission_mode,saver_mode,report_interval,owner_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [randomUUID(), p.name, p.path, JSON.stringify(p.team), p.permissionMode ?? 'worker', p.saverMode ?? 'balanced', p.reportInterval ?? '30m', owner],
      );
      return toProject(r.rows[0]);
    },
    async getProject(id: string): Promise<Project | undefined> {
      const r = await q(`SELECT * FROM projects WHERE id=$1 AND ${ownProj(2)}`, [id, owner]);
      return r.rows[0] ? toProject(r.rows[0]) : undefined;
    },
    async listProjects(): Promise<Project[]> {
      return (await q(`SELECT * FROM projects WHERE ${ownProj(1)} ORDER BY last_active_at DESC`, [owner])).rows.map(toProject);
    },
    async updateProject(id: string, patch: Partial<Pick<Project, 'name' | 'path' | 'team' | 'permissionMode' | 'saverMode' | 'reportInterval' | 'status' | 'autoApprovePlan'>>): Promise<Project | undefined> {
      const map: Record<string, string> = { name: 'name', path: 'path', team: 'team', permissionMode: 'permission_mode', saverMode: 'saver_mode', reportInterval: 'report_interval', status: 'status', autoApprovePlan: 'auto_approve_plan' };
      const sets: string[] = ['last_active_at=now()']; const vals: unknown[] = [id];
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || !map[k]) continue;
        vals.push(k === 'team' ? JSON.stringify(v) : v); sets.push(`${map[k]}=$${vals.length}`);
      }
      vals.push(owner);
      const r = await q(`UPDATE projects SET ${sets.join(',')} WHERE id=$1 AND ${ownProj(vals.length)} RETURNING *`, vals);
      return r.rows[0] ? toProject(r.rows[0]) : undefined;
    },
    async deleteProject(id: string): Promise<void> { await q(`DELETE FROM projects WHERE id=$1 AND ${ownProj(2)}`, [id, owner]); },

    async upsertAgent(a: { projectId: string; id: string; role: RoleId; name: string; sessionId?: string; memoryOffset?: number }): Promise<AgentRow> {
      await assertOwn(a.projectId);
      const r = await q(
        `INSERT INTO agents(project_id,id,role,name,session_id,memory_offset) VALUES($1,$2,$3,$4,$5,COALESCE($6,0))
         ON CONFLICT (project_id,id) DO UPDATE SET role=EXCLUDED.role, name=EXCLUDED.name,
           session_id=COALESCE($5,agents.session_id), memory_offset=COALESCE($6,agents.memory_offset) RETURNING *`,
        [a.projectId, a.id, a.role, a.name, a.sessionId ?? null, a.memoryOffset ?? null],
      );
      return toAgent(r.rows[0]);
    },
    async listAgents(projectId: string): Promise<AgentRow[]> {
      return (await q(`SELECT * FROM agents WHERE project_id=$1 AND ${ownChild('project_id', 2)} ORDER BY id`, [projectId, owner])).rows.map(toAgent);
    },
    async deleteAgent(projectId: string, id: string): Promise<void> { await q(`DELETE FROM agents WHERE project_id=$1 AND id=$2 AND ${ownChild('project_id', 3)}`, [projectId, id, owner]); },

    async createTask(t: NewTask): Promise<TaskRow> {
      await assertOwn(t.projectId);
      const r = await q(
        `INSERT INTO tasks(id,project_id,title,role,prompt,depends_on,module_id,estimate_min,enc) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [t.id ?? randomUUID(), t.projectId, t.title, t.role, enc(t.prompt), t.dependsOn ?? [], t.moduleId ?? null, Math.round(t.estimateMin ?? 0), encFlag],
      );
      return toTaskD(r.rows[0]);
    },
    async getTask(id: string): Promise<TaskRow | undefined> {
      const r = await q(`SELECT * FROM tasks WHERE id=$1 AND ${ownChild('project_id', 2)}`, [id, owner]);
      return r.rows[0] ? toTaskD(r.rows[0]) : undefined;
    },
    async updateTask(id: string, patch: TaskPatch): Promise<TaskRow | undefined> {
      const map: Record<string, string> = { title: 'title', assigneeId: 'assignee_id', prompt: 'prompt', status: 'status', progress: 'progress', output: 'output', moduleId: 'module_id', estimateMin: 'estimate_min' };
      const sets: string[] = ['updated_at=now()']; const vals: unknown[] = [id];
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) continue;
        vals.push(k === 'prompt' || k === 'output' ? enc(v as string) : v); sets.push(`${map[k]}=$${vals.length}`);
        if ((k === 'prompt' || k === 'output') && cipher) sets.push('enc=1');
      }
      vals.push(owner);
      const r = await q(`UPDATE tasks SET ${sets.join(',')} WHERE id=$1 AND ${ownChild('project_id', vals.length)} RETURNING *`, vals);
      return r.rows[0] ? toTaskD(r.rows[0]) : undefined;
    },
    async listTasks(projectId: string, status?: TaskStatus): Promise<TaskRow[]> {
      const r = status
        ? await q(`SELECT * FROM tasks WHERE project_id=$1 AND status=$2 AND ${ownChild('project_id', 3)} ORDER BY created_at, id`, [projectId, status, owner])
        : await q(`SELECT * FROM tasks WHERE project_id=$1 AND ${ownChild('project_id', 2)} ORDER BY created_at, id`, [projectId, owner]);
      return r.rows.map(toTaskD);
    },
    async getTaskOutput(id: string): Promise<string | undefined> {
      const r = (await q(`SELECT output, enc FROM tasks WHERE id=$1 AND ${ownChild('project_id', 2)}`, [id, owner])).rows[0];
      return r ? dec(r.output, r.enc) : undefined;
    },

    async createModule(m: NewModule & { id?: string }): Promise<ModuleInfo> {
      await assertOwn(m.projectId);
      const r = await q(
        `INSERT INTO modules(id,project_id,position,name,description,layer,owner_role,status,progress,tasks_done,tasks_total,current,estimate_min,spent_min,remaining_min,depends_on)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
        [m.id ?? randomUUID(), m.projectId, m.position ?? 0, m.name, m.description ?? '', m.layer ?? '', m.ownerRole, m.status ?? 'planned', m.progress ?? 0,
          m.tasksDone ?? 0, m.tasksTotal ?? 0, m.current ?? null, m.estimateMin ?? 0, m.spentMin ?? 0, m.remainingMin ?? m.estimateMin ?? 0, m.dependsOn ?? []],
      );
      return toModule(r.rows[0]);
    },
    async updateModule(id: string, patch: ModulePatch & { position?: number }): Promise<ModuleInfo | undefined> {
      const sets: string[] = []; const vals: unknown[] = [id];
      for (const [k, v] of Object.entries(patch)) {
        if (!MODULE_COLS[k] || (v === undefined && k !== 'current')) continue;
        vals.push(v === undefined ? null : v); sets.push(`${MODULE_COLS[k]}=$${vals.length}`);
      }
      if (!sets.length) return (await q(`SELECT * FROM modules WHERE id=$1 AND ${ownChild('project_id', 2)}`, [id, owner])).rows.map(toModule)[0];
      vals.push(owner);
      const r = await q(`UPDATE modules SET ${sets.join(',')} WHERE id=$1 AND ${ownChild('project_id', vals.length)} RETURNING *`, vals);
      return r.rows[0] ? toModule(r.rows[0]) : undefined;
    },
    async getPendingPlan(projectId: string): Promise<unknown | undefined> {
      const r = await q(`SELECT pending_plan FROM projects WHERE id=$1 AND ${ownProj(2)}`, [projectId, owner]);
      return r.rows[0]?.pending_plan ?? undefined;
    },
    async setPendingPlan(projectId: string, plan: unknown | null): Promise<void> {
      await q(`UPDATE projects SET pending_plan=$2 WHERE id=$1 AND ${ownProj(3)}`, [projectId, plan == null ? null : JSON.stringify(plan), owner]);
    },
    async deleteTask(id: string): Promise<void> { await q(`DELETE FROM tasks WHERE id=$1 AND ${ownChild('project_id', 2)}`, [id, owner]); },
    async deleteModule(id: string): Promise<void> { await q(`DELETE FROM modules WHERE id=$1 AND ${ownChild('project_id', 2)}`, [id, owner]); },
    async listModules(projectId: string): Promise<ModuleInfo[]> {
      return (await q(`SELECT * FROM modules WHERE project_id=$1 AND ${ownChild('project_id', 2)} ORDER BY position, id`, [projectId, owner])).rows.map(toModule);
    },

    async appendFeed(projectId: string, who: string, text: string, color?: string): Promise<void> {
      await assertOwn(projectId);
      await q('INSERT INTO events(project_id,who,text,color,enc) VALUES($1,$2,$3,$4,$5)', [projectId, who, enc(text), color ?? null, encFlag]);
    },
    async listFeed(projectId: string, limit = 100): Promise<FeedRow[]> {
      const r = await q(`SELECT * FROM events WHERE project_id=$1 AND ${ownChild('project_id', 3)} ORDER BY id DESC LIMIT $2`, [projectId, limit, owner]);
      return r.rows.reverse().map((x: any) => ({ id: Number(x.id), at: iso(x.at), who: x.who, text: dec(x.text, x.enc) ?? '', color: x.color ?? undefined }));
    },

    async saveReport(r: PmReport): Promise<void> {
      await assertOwn(r.projectId);
      // Massiv bitta shifrlangan JSON elementga o'raladi (text[] ustuni saqlanadi).
      const pack = (a: string[]) => (cipher ? [cipher.encrypt(JSON.stringify(a))] : a);
      await q('INSERT INTO reports(id,project_id,at,summary,needs_from_user,markdown_path,enc) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING',
        [r.id, r.projectId, r.at, pack(r.summary), pack(r.needsFromUser), r.markdownPath, encFlag]);
    },
    async listReports(projectId: string): Promise<PmReport[]> {
      const unpack = (a: string[], flag: number): string[] => (flag && cipher && a[0]?.startsWith(PREFIX) ? JSON.parse(cipher.decrypt(a[0])) : a);
      return (await q(`SELECT * FROM reports WHERE project_id=$1 AND ${ownChild('project_id', 2)} ORDER BY at`, [projectId, owner])).rows.map((x: any) => ({
        id: x.id, projectId: x.project_id, at: iso(x.at), summary: unpack(x.summary, x.enc), needsFromUser: unpack(x.needs_from_user, x.enc), markdownPath: x.markdown_path,
      }));
    },

    async addUsage(projectId: string, d: Partial<Omit<UsageStats, 'limitUsedPct'>> & { limitUsedPct?: number }): Promise<UsageStats> {
      await assertOwn(projectId);
      const r = await q(
        `INSERT INTO usage(project_id,input_tokens,output_tokens,cache_read_tokens,saved_tokens,limit_used_pct) VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT (project_id) DO UPDATE SET input_tokens=usage.input_tokens+$2, output_tokens=usage.output_tokens+$3,
           cache_read_tokens=usage.cache_read_tokens+$4, saved_tokens=usage.saved_tokens+$5, limit_used_pct=COALESCE($7,usage.limit_used_pct) RETURNING *`,
        [projectId, d.inputTokens ?? 0, d.outputTokens ?? 0, d.cacheReadTokens ?? 0, d.savedTokens ?? 0, d.limitUsedPct ?? 0, d.limitUsedPct ?? null],
      );
      return toUsage(r.rows[0]);
    },
    async getUsage(projectId: string): Promise<UsageStats> {
      const r = await q(`SELECT * FROM usage WHERE project_id=$1 AND ${ownChild('project_id', 2)}`, [projectId, owner]);
      return r.rows[0] ? toUsage(r.rows[0]) : { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, savedTokens: 0, limitUsedPct: 0 };
    },
    /** GitHub jamoa sozlamalari (loyiha bo'yicha, mahalliy foydalanuvchiga tegishli). */
    async getSyncSettings(projectId: string): Promise<Partial<SyncSettings>> {
      const r = await q(`SELECT settings FROM project_sync WHERE project_id=$1 AND ${ownChild('project_id', 2)}`, [projectId, owner]);
      return r.rows[0]?.settings ?? {};
    },
    async setSyncSettings(projectId: string, patch: Partial<SyncSettings>): Promise<Partial<SyncSettings>> {
      await assertOwn(projectId);
      const cur: Record<string, unknown> = (await q(`SELECT settings FROM project_sync WHERE project_id=$1`, [projectId])).rows[0]?.settings ?? {};
      const next = { ...cur };
      for (const [k, v] of Object.entries(patch)) { if (v === undefined || v === null || v === '') delete next[k]; else next[k] = v; }
      await q(`INSERT INTO project_sync(project_id,settings) VALUES($1,$2) ON CONFLICT (project_id) DO UPDATE SET settings=$2`, [projectId, JSON.stringify(next)]);
      return next as Partial<SyncSettings>;
    },
    async close(): Promise<void> { cipher = undefined; await pool.end(); },
  };
}

export type { AgentInfo };
