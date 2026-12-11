import { randomUUID } from 'node:crypto';
import pg from 'pg';
import type { AgentInfo, PermissionMode, PmReport, Project, ReportInterval, RoleId, SaverMode, Task, TaskStatus, TeamConfig, UsageStats } from '@gooma/shared';
import { DEFAULT_URL, migrate } from './migrate.js';

export { migrate } from './migrate.js';

export interface AgentRow { id: string; projectId: string; role: RoleId; name: string; sessionId?: string; memoryOffset: number }
export interface FeedRow { id: number; at: string; who: string; text: string; color?: string }
export interface NewProject { name: string; path: string; team: TeamConfig; permissionMode?: PermissionMode; saverMode?: SaverMode; reportInterval?: ReportInterval }
export interface NewTask { projectId: string; title: string; role: RoleId; prompt: string; dependsOn?: string[]; id?: string }
export type TaskPatch = Partial<Pick<Task, 'title' | 'assigneeId' | 'prompt' | 'status' | 'progress'>> & { output?: string };

const iso = (d: Date | string) => new Date(d).toISOString();
const toProject = (r: any): Project => ({
  id: r.id, name: r.name, path: r.path, team: r.team, permissionMode: r.permission_mode, saverMode: r.saver_mode,
  reportInterval: r.report_interval, status: r.status, createdAt: iso(r.created_at), lastActiveAt: iso(r.last_active_at),
});
const toTask = (r: any): Task => ({
  id: r.id, projectId: r.project_id, title: r.title, role: r.role, assigneeId: r.assignee_id ?? undefined, prompt: r.prompt,
  dependsOn: r.depends_on, status: r.status, progress: r.progress, createdAt: iso(r.created_at), updatedAt: iso(r.updated_at),
});
const toAgent = (r: any): AgentRow => ({ id: r.id, projectId: r.project_id, role: r.role, name: r.name, sessionId: r.session_id ?? undefined, memoryOffset: r.memory_offset });
const toUsage = (r: any): UsageStats => ({
  inputTokens: Number(r.input_tokens), outputTokens: Number(r.output_tokens), cacheReadTokens: Number(r.cache_read_tokens),
  savedTokens: Number(r.saved_tokens), limitUsedPct: Number(r.limit_used_pct),
});

export type Db = ReturnType<typeof createDbFromPool>;

export async function createDb(url?: string) {
  const pool = new pg.Pool({ connectionString: url ?? process.env.GOOMA_DATABASE_URL ?? DEFAULT_URL });
  await migrate(pool);
  return createDbFromPool(pool);
}

function createDbFromPool(pool: pg.Pool) {
  const q = (text: string, params?: unknown[]) => pool.query(text, params);
  return {
    pool,
    async createProject(p: NewProject): Promise<Project> {
      const r = await q(
        `INSERT INTO projects(id,name,path,team,permission_mode,saver_mode,report_interval) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [randomUUID(), p.name, p.path, JSON.stringify(p.team), p.permissionMode ?? 'worker', p.saverMode ?? 'balanced', p.reportInterval ?? '30m'],
      );
      return toProject(r.rows[0]);
    },
    async getProject(id: string): Promise<Project | undefined> {
      const r = await q('SELECT * FROM projects WHERE id=$1', [id]);
      return r.rows[0] ? toProject(r.rows[0]) : undefined;
    },
    async listProjects(): Promise<Project[]> {
      return (await q('SELECT * FROM projects ORDER BY last_active_at DESC')).rows.map(toProject);
    },
    async updateProject(id: string, patch: Partial<Pick<Project, 'name' | 'team' | 'permissionMode' | 'saverMode' | 'reportInterval' | 'status'>>): Promise<Project | undefined> {
      const map: Record<string, string> = { name: 'name', team: 'team', permissionMode: 'permission_mode', saverMode: 'saver_mode', reportInterval: 'report_interval', status: 'status' };
      const sets: string[] = ['last_active_at=now()']; const vals: unknown[] = [id];
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || !map[k]) continue;
        vals.push(k === 'team' ? JSON.stringify(v) : v); sets.push(`${map[k]}=$${vals.length}`);
      }
      const r = await q(`UPDATE projects SET ${sets.join(',')} WHERE id=$1 RETURNING *`, vals);
      return r.rows[0] ? toProject(r.rows[0]) : undefined;
    },
    async deleteProject(id: string): Promise<void> { await q('DELETE FROM projects WHERE id=$1', [id]); },

    async upsertAgent(a: { projectId: string; id: string; role: RoleId; name: string; sessionId?: string; memoryOffset?: number }): Promise<AgentRow> {
      const r = await q(
        `INSERT INTO agents(project_id,id,role,name,session_id,memory_offset) VALUES($1,$2,$3,$4,$5,COALESCE($6,0))
         ON CONFLICT (project_id,id) DO UPDATE SET role=EXCLUDED.role, name=EXCLUDED.name,
           session_id=COALESCE($5,agents.session_id), memory_offset=COALESCE($6,agents.memory_offset) RETURNING *`,
        [a.projectId, a.id, a.role, a.name, a.sessionId ?? null, a.memoryOffset ?? null],
      );
      return toAgent(r.rows[0]);
    },
    async listAgents(projectId: string): Promise<AgentRow[]> {
      return (await q('SELECT * FROM agents WHERE project_id=$1 ORDER BY id', [projectId])).rows.map(toAgent);
    },
    async deleteAgent(projectId: string, id: string): Promise<void> { await q('DELETE FROM agents WHERE project_id=$1 AND id=$2', [projectId, id]); },

    async createTask(t: NewTask): Promise<Task> {
      const r = await q(
        `INSERT INTO tasks(id,project_id,title,role,prompt,depends_on) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
        [t.id ?? randomUUID(), t.projectId, t.title, t.role, t.prompt, t.dependsOn ?? []],
      );
      return toTask(r.rows[0]);
    },
    async getTask(id: string): Promise<Task | undefined> {
      const r = await q('SELECT * FROM tasks WHERE id=$1', [id]);
      return r.rows[0] ? toTask(r.rows[0]) : undefined;
    },
    async updateTask(id: string, patch: TaskPatch): Promise<Task | undefined> {
      const map: Record<string, string> = { title: 'title', assigneeId: 'assignee_id', prompt: 'prompt', status: 'status', progress: 'progress', output: 'output' };
      const sets: string[] = ['updated_at=now()']; const vals: unknown[] = [id];
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) continue;
        vals.push(v); sets.push(`${map[k]}=$${vals.length}`);
      }
      const r = await q(`UPDATE tasks SET ${sets.join(',')} WHERE id=$1 RETURNING *`, vals);
      return r.rows[0] ? toTask(r.rows[0]) : undefined;
    },
    async listTasks(projectId: string, status?: TaskStatus): Promise<Task[]> {
      const r = status
        ? await q('SELECT * FROM tasks WHERE project_id=$1 AND status=$2 ORDER BY created_at, id', [projectId, status])
        : await q('SELECT * FROM tasks WHERE project_id=$1 ORDER BY created_at, id', [projectId]);
      return r.rows.map(toTask);
    },
    async getTaskOutput(id: string): Promise<string | undefined> {
      return (await q('SELECT output FROM tasks WHERE id=$1', [id])).rows[0]?.output ?? undefined;
    },

    async appendFeed(projectId: string, who: string, text: string, color?: string): Promise<void> {
      await q('INSERT INTO events(project_id,who,text,color) VALUES($1,$2,$3,$4)', [projectId, who, text, color ?? null]);
    },
    async listFeed(projectId: string, limit = 100): Promise<FeedRow[]> {
      const r = await q('SELECT * FROM events WHERE project_id=$1 ORDER BY id DESC LIMIT $2', [projectId, limit]);
      return r.rows.reverse().map((x: any) => ({ id: Number(x.id), at: iso(x.at), who: x.who, text: x.text, color: x.color ?? undefined }));
    },

    async saveReport(r: PmReport): Promise<void> {
      await q('INSERT INTO reports(id,project_id,at,summary,needs_from_user,markdown_path) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING',
        [r.id, r.projectId, r.at, r.summary, r.needsFromUser, r.markdownPath]);
    },
    async listReports(projectId: string): Promise<PmReport[]> {
      return (await q('SELECT * FROM reports WHERE project_id=$1 ORDER BY at', [projectId])).rows.map((x: any) => ({
        id: x.id, projectId: x.project_id, at: iso(x.at), summary: x.summary, needsFromUser: x.needs_from_user, markdownPath: x.markdown_path,
      }));
    },

    async addUsage(projectId: string, d: Partial<Omit<UsageStats, 'limitUsedPct'>> & { limitUsedPct?: number }): Promise<UsageStats> {
      const r = await q(
        `INSERT INTO usage(project_id,input_tokens,output_tokens,cache_read_tokens,saved_tokens,limit_used_pct) VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT (project_id) DO UPDATE SET input_tokens=usage.input_tokens+$2, output_tokens=usage.output_tokens+$3,
           cache_read_tokens=usage.cache_read_tokens+$4, saved_tokens=usage.saved_tokens+$5, limit_used_pct=COALESCE($7,usage.limit_used_pct) RETURNING *`,
        [projectId, d.inputTokens ?? 0, d.outputTokens ?? 0, d.cacheReadTokens ?? 0, d.savedTokens ?? 0, d.limitUsedPct ?? 0, d.limitUsedPct ?? null],
      );
      return toUsage(r.rows[0]);
    },
    async getUsage(projectId: string): Promise<UsageStats> {
      const r = await q('SELECT * FROM usage WHERE project_id=$1', [projectId]);
      return r.rows[0] ? toUsage(r.rows[0]) : { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, savedTokens: 0, limitUsedPct: 0 };
    },
    async close(): Promise<void> { await pool.end(); },
  };
}

export type { AgentInfo };
