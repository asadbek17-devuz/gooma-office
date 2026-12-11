import { DEFAULT_SYNC, type MemberProgress, type SyncSettings, type SyncStatus, type TeamFile, type TeamMember, type TeamState } from '@gooma/shared';
import { localIdentity, readProgresses, readTeam, safeLogin, sameUser, validRemote, writeProgress, writeTeam } from './team.js';
import { git, setCommitIdentity, withProjectLock } from './worktrees.js';
import type { ProjectCtx } from './types.js';

const COLOR = '#7FB2FF';
const MEMORY_FILES = ['docs/LOYIHA.md', 'docs/ARXITEKTURA.md'];
const errText = (e: any) => String(e?.stderr || e?.message || e).replace(/\s+/g, ' ').trim().slice(0, 300);
const clean = (e: any) => errText(e).replace(/(https?:\/\/)[^@/\s]+@/g, '$1');

/** Loyihaning GitHub orqali jamoaviy ishi: sinxronlash (faqat dvigatel, agentlar emas), egalik, progress fayllari. */
export class TeamSync {
  settings: SyncSettings = { ...DEFAULT_SYNC };
  team: TeamFile = { members: [], modules: {} };
  progresses: MemberProgress[] = [];
  status: SyncStatus;
  private seen = new Set<string>();
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private conflictAt = '';
  private stopped = false;
  constructor(private ctx: ProjectCtx) { this.status = { projectId: ctx.project.id, state: 'off', ahead: 0, behind: 0 }; }

  private get path() { return this.ctx.project.path; }
  /** Jamoa rejimi: remote ulangan. */
  get active(): boolean { return !!this.settings.remoteUrl; }

  async load(): Promise<void> {
    const saved = await this.ctx.db.getSyncSettings(this.ctx.project.id);
    this.settings = { ...DEFAULT_SYNC, ...saved };
    if (!this.settings.me) { const me = await localIdentity(this.path).catch(() => null); if (me) this.settings.me = me; }
    await this.reloadFiles();
    this.applyIdentity();
    this.status = { ...this.status, state: this.active ? 'idle' : 'off' };
    if (this.active) await this.ensureRemote().catch(() => {});
    await this.refreshCounts();
    this.schedule();
  }

  private applyIdentity(): void {
    const me = this.settings.me;
    if (this.active && me) setCommitIdentity(this.path, { name: me.name || me.github, email: me.email || `${me.github}@users.noreply.github.com` });
    else setCommitIdentity(this.path, undefined);
  }

  private async reloadFiles(): Promise<void> { this.team = await readTeam(this.path); this.progresses = await readProgresses(this.path); }

  state(): TeamState { return { projectId: this.ctx.project.id, settings: this.settings, status: this.status, team: this.team, progresses: this.progresses }; }
  emitState(): void { this.ctx.emit({ type: 'team.state', state: this.state() }); }
  emitStatusNow(): void { this.ctx.emit({ type: 'sync.status', status: this.status }); }
  private setStatus(p: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...p };
    this.ctx.emit({ type: 'sync.status', status: this.status });
  }

  stop(): void { this.stopped = true; if (this.timer) clearInterval(this.timer); this.timer = undefined; }
  private schedule(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    const min = this.settings.intervalMin;
    if (this.stopped || !this.active || !(min > 0)) return;
    this.timer = setInterval(() => { if (!this.ctx.scheduler.stopped) void this.syncNow().catch(() => {}); }, min * 60_000);
    this.timer.unref?.();
  }

  async configure(patch: Partial<SyncSettings>): Promise<void> {
    const p: Partial<SyncSettings> = {};
    if ('remoteUrl' in patch) {
      const u = (patch.remoteUrl ?? '').trim();
      if (u && !validRemote(u)) throw new Error("Havola noto'g'ri");
      p.remoteUrl = u;
    }
    if (patch.branch !== undefined) { const b = patch.branch.trim(); if (!/^[A-Za-z0-9._/-]+$/.test(b) || b.startsWith('-')) throw new Error("Branch nomi noto'g'ri"); p.branch = b; }
    if (patch.autoPush !== undefined) p.autoPush = !!patch.autoPush;
    if (patch.runUnassigned !== undefined) p.runUnassigned = !!patch.runUnassigned;
    if (patch.intervalMin !== undefined) p.intervalMin = Math.max(0, Math.min(1440, Math.round(Number(patch.intervalMin) || 0)));
    if (patch.me !== undefined) { const g = safeLogin(patch.me.github ?? ''); p.me = g ? { name: (patch.me.name || g).slice(0, 80), github: g, ...(patch.me.email ? { email: patch.me.email } : {}) } : undefined; }
    const saved = await this.ctx.db.setSyncSettings(this.ctx.project.id, p);
    this.settings = { ...DEFAULT_SYNC, ...saved };
    if (!this.settings.me) { const me = await localIdentity(this.path).catch(() => null); if (me) this.settings.me = me; }
    this.applyIdentity();
    if (this.active) await this.ensureRemote().catch((e) => this.setStatus({ state: 'error', error: clean(e) }));
    this.setStatus({ state: this.active ? (this.status.state === 'off' ? 'idle' : this.status.state) : 'off', ...(this.active ? {} : { ahead: 0, behind: 0, error: undefined }) });
    this.schedule(); await this.refreshCounts(); this.emitState(); this.ctx.scheduler.kick();
  }

  /** Vazifani shu foydalanuvchi bajaradimi? Jamoa rejimida tashqarida har doim ha. */
  shouldRun(moduleName?: string, moduleId?: string): boolean {
    if (!this.active) return true;
    const owner = (moduleName && this.team.modules[moduleName]) || (moduleId && this.team.modules[moduleId]) || undefined;
    if (!owner) return this.settings.runUnassigned;
    return sameUser(owner, this.settings.me?.github);
  }

  async setOwner(moduleName: string, github?: string): Promise<void> {
    const t = { members: this.team.members, modules: { ...this.team.modules } };
    const g = github ? safeLogin(github) : '';
    if (g) t.modules[moduleName] = g; else delete t.modules[moduleName];
    await this.saveTeam(t);
  }
  async setMembers(members: TeamMember[]): Promise<void> { await this.saveTeam({ members, modules: this.team.modules }); }
  private async saveTeam(t: TeamFile): Promise<void> {
    await withProjectLock(this.path, async () => { await writeTeam(this.path, t); this.team = await readTeam(this.path); });
    this.emitState(); this.ctx.scheduler.kick();
  }

  private async ensureRemote(): Promise<void> {
    const url = this.settings.remoteUrl; if (!url) return;
    const cur = await git(this.path, 'remote', 'get-url', 'origin').then((r) => r.stdout.trim(), () => '');
    if (!cur) await git(this.path, 'remote', 'add', 'origin', url);
    else if (cur !== url) await git(this.path, 'remote', 'set-url', 'origin', url);
  }

  private async counts(): Promise<{ ahead: number; behind: number; hasRemote: boolean }> {
    const ref = `origin/${this.settings.branch}`;
    try {
      await git(this.path, 'rev-parse', '--verify', '-q', ref);
      const { stdout } = await git(this.path, 'rev-list', '--left-right', '--count', `HEAD...${ref}`);
      const [a, b] = stdout.trim().split(/\s+/).map(Number);
      return { ahead: a || 0, behind: b || 0, hasRemote: true };
    } catch {
      // Remote branch yo'q (bo'sh repo): hamma commitlar "ahead"
      const n = await git(this.path, 'rev-list', '--count', 'HEAD').then((r) => Number(r.stdout.trim()) || 0, () => 0);
      return { ahead: n, behind: 0, hasRemote: false };
    }
  }
  async refreshCounts(): Promise<void> {
    if (!this.active) return;
    const c = await this.counts();
    if (c.ahead !== this.status.ahead || c.behind !== this.status.behind) this.setStatus({ ahead: c.ahead, behind: c.behind });
  }

  private async writeMyProgress(): Promise<void> {
    const me = this.settings.me; if (!me) return;
    const snap = (await this.ctx.progress.flush().catch(() => undefined)) ?? this.ctx.progress.snapshot;
    if (!snap) return;
    const mine = snap.modules.filter((m) => this.shouldRun(m.name, m.id));
    await writeProgress(this.path, { github: safeLogin(me.github), updatedAt: new Date().toISOString(), progress: Math.round(snap.progress),
      modules: mine.map((m) => ({ name: m.name, status: m.status, progress: Math.round(m.progress) })) });
  }

  /** Sinxronlash: fetch → rebase → (autoPush bo'lsa) push. Bir vaqtda bitta. */
  syncNow(o: { push?: boolean } = {}): Promise<void> {
    if (this.running) return this.running;
    const p: Promise<void> = this.run(o.push ?? this.settings.autoPush).finally(() => { this.running = undefined; });
    this.running = p; return p;
  }
  /** "Push qilish" tugmasi: avval sinxronlaydi, keyin majburan push. */
  push(): Promise<void> { return this.running ? this.running.then(() => this.syncNow({ push: true })) : this.syncNow({ push: true }); }

  private async run(push: boolean): Promise<void> {
    const { ctx } = this; const s = this.settings; const branch = s.branch;
    if (!this.active) { this.setStatus({ state: 'off' }); return; }
    this.setStatus({ state: 'syncing', error: undefined });
    try {
      await withProjectLock(this.path, async () => {
        await this.ensureRemote();
        await this.writeMyProgress();
        await git(this.path, 'add', '-A');
        if ((await git(this.path, 'status', '--porcelain')).stdout.trim()) await git(this.path, 'commit', '-q', '-m', 'gooma: hujjatlar yangilandi');
        try { await git(this.path, 'fetch', '-q', 'origin'); }
        catch (e) { throw new Error(`fetch: ${clean(e)}`); }
        let c = await this.counts();
        if (c.hasRemote && c.behind > 0) {
          const ref = `origin/${branch}`;
          const old = (await git(this.path, 'rev-parse', 'HEAD')).stdout.trim();
          const log = (await git(this.path, 'log', '--reverse', '--format=%H%x1f%an%x1f%s', `HEAD..${ref}`)).stdout.trim().split('\n').filter(Boolean);
          try { await git(this.path, 'rebase', '--rebase-merges', ref); }
          catch (e) {
            await git(this.path, 'rebase', '--abort').catch(() => {});
            await this.onConflict(ref, clean(e));
            return;
          }
          this.conflictAt = '';
          for (const l of log) {
            const [hash, author, subject] = l.split('\x1f');
            if (this.seen.has(hash)) continue;
            this.seen.add(hash);
            ctx.feed(`↓ ${author}`, subject ?? '', COLOR);
          }
          const changed = (await git(this.path, 'diff', '--name-only', old, 'HEAD')).stdout.split('\n').filter(Boolean);
          await this.afterPull(changed);
          c = await this.counts();
        }
        if (push && c.ahead > 0) {
          try { await git(this.path, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`); ctx.feed('Sinxronlash', `${c.ahead} ta commit GitHub'ga yuborildi`, COLOR); }
          catch (e) { throw new Error(`push: ${clean(e)}`); }
          await git(this.path, 'fetch', '-q', 'origin').catch(() => {});
          c = await this.counts();
        }
        this.setStatus({ state: 'idle', lastSyncAt: new Date().toISOString(), ahead: c.ahead, behind: c.behind, error: undefined });
      });
    } catch (e: any) {
      const msg = clean(e);
      if (this.status.error !== msg) ctx.feed('Sinxronlash', `Xato: ${msg}`, '#FF8A5B');
      this.setStatus({ state: 'error', error: msg });
    }
    await this.reloadFiles(); this.emitState(); ctx.scheduler.kick();
  }

  private async afterPull(changed: string[]): Promise<void> {
    const { ctx } = this;
    await this.reloadFiles();
    if (changed.some((f) => MEMORY_FILES.includes(f))) {
      // Agentlar sessiyasi LOYIHA.md ning faqat yangi qismini o'qiydi — jamoadoshlar qarorlari ko'rinishi uchun to'liq qayta o'qitiladi.
      for (const a of ctx.agents.values()) { a.memoryOffset = 0; await ctx.db.upsertAgent({ projectId: ctx.project.id, id: a.info.id, role: a.info.role, name: a.info.name, memoryOffset: 0 }).catch(() => {}); }
      ctx.feed('Sinxronlash', "Jamoadoshlar hujjatlari yangilandi — agentlar xotirasi qayta yuklandi", COLOR);
    }
  }

  private async onConflict(ref: string, detail: string): Promise<void> {
    const { ctx } = this;
    const head = (await git(this.path, 'rev-parse', ref).catch(() => ({ stdout: ref }))).stdout.trim();
    this.setStatus({ state: 'conflict', error: `${ref} bilan ziddiyat — rebase bekor qilindi`, lastSyncAt: new Date().toISOString() });
    if (this.conflictAt === head) return;
    this.conflictAt = head;
    ctx.feed('Sinxronlash', `Ziddiyat: jamoadoshlar o'zgarishlari bilan birlashmadi (rebase bekor qilindi, kodingiz joyida). ${detail.slice(0, 120)}`, '#FF8A5B');
    const tasks = await ctx.db.listTasks(ctx.project.id);
    const open = tasks.some((t) => t.role === 'integration' && t.title.startsWith('Integratsiya: GitHub') && ['queued', 'in_progress'].includes(t.status));
    if (open) return;
    if (![...ctx.agents.values()].some((a) => a.info.role === 'integration')) { ctx.feed('Sinxronlash', "Integratsiya agenti yo'q — ziddiyatni qo'lda hal qiling", '#FF8A5B'); return; }
    const t = await ctx.db.createTask({ projectId: ctx.project.id, title: 'Integratsiya: GitHub ziddiyati', role: 'integration', estimateMin: 0, dependsOn: [],
      prompt: `GitHub'dagi ${ref} bilan mahalliy branch o'rtasida ziddiyat chiqdi (jamoadoshlar o'zgartirgan fayllar). Ziddiyatni ma'noni saqlagan holda hal qiling: \`git merge ${ref}\`, ziddiyatli fayllarni tuzating, commit qiling. Hech qachon \`git push\` qilmang — sinxronlashni gooma o'zi bajaradi.` });
    ctx.emit({ type: 'task.created', task: t }); ctx.progress.noteTask(t); ctx.scheduler.kick();
  }
}
