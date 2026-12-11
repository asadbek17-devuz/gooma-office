import { ROLES, type Task } from '@gooma/shared';
import { mapRunEvent } from './events.js';
import { readForAgent } from './memory.js';
import { rolePrompt } from './roles.js';
import { budgets } from './saver.js';
import { proposeDeploy } from './deploy.js';
import { commitWorktree, currentBranch, ensureWorktree, listAgentBranches, mergeAgentBranch, syncWorktree, WORKTREE_ROLES } from './worktrees.js';
import type { AgentState, ProjectCtx } from './types.js';

export async function runTask(ctx: ProjectCtx, agent: AgentState, task: Task): Promise<{ ok: boolean; output: string }> {
  const id = agent.info.id; const role = agent.info.role; const proj = ctx.project;
  const set = (status: any, bubble?: string) => ctx.emit({ type: 'agent.status', agentId: id, status, bubble });
  const b = budgets(proj.saverMode);
  agent.info.taskId = task.id;
  ctx.feed(agent.info.name, `Boshladi: ${task.title}`, ROLES[role].color);

  // 1. Xotirani o'qish (library'ga boradi)
  const memDelta = await readForAgent(ctx, agent);
  ctx.emit({ type: 'agent.move', agentId: id, to: ROLES[role].room });

  // 2. Prompt yig'ish va siqish
  const all = await ctx.db.listTasks(proj.id);
  const depOutputs: string[] = [];
  for (const d of task.dependsOn) {
    const dep = all.find((t) => t.id === d);
    const out = dep && (await ctx.db.getTaskOutput(dep.id));
    if (dep && out) depOutputs.push(`- ${dep.title}: ${out}`);
  }
  let extra = '';
  if (role === 'integration') extra = `\n\nBirlashtiriladigan branchlar: ${(await listAgentBranches(proj.path).catch(() => [])).join(', ') || '(yo\'q)'}`;
  const mem = ctx.saver.compress(memDelta, b.memory);
  const deps = ctx.saver.compress(depOutputs.join('\n'), b.deps);
  const prompt = `${task.prompt}${extra}${mem.text ? `\n\n=== LOYIHA.md (yangi qism) ===\n${mem.text}\n=== END ===` : ''}${deps.text ? `\n\nOldingi vazifalar natijasi:\n${deps.text}` : ''}`;
  const picked = ctx.saver.pickModel(role, task, proj.saverMode);
  const saved = mem.savedTokens + deps.savedTokens + (picked.downgraded ? Math.ceil(prompt.length / 4) : 0);
  if (picked.downgraded) ctx.feed('Tejamkor', `"${task.title}" arzon modelga (${picked.model}) o'tkazildi`, '#5EE0D0');

  if (ctx.rootOk && !ctx.rootOk()) return { ok: false, output: 'Loyiha papkasi topilmadi' };
  // 3. cwd: kod yozuvchilar o'z worktree'sida
  let cwd = proj.path;
  if (WORKTREE_ROLES.includes(role)) {
    try { cwd = await ensureWorktree(proj.path, id); await syncWorktree(cwd, await currentBranch(proj.path)); } catch (e: any) { ctx.feed('Tizim', `Worktree yaratilmadi: ${e?.message ?? e}`); }
  }

  // 4. Ishga tushirish
  const ac = new AbortController(); ctx.aborts?.add(ac);
  const guard = ctx.saver.guard(proj.saverMode);
  set('thinking', "O'ylamoqda…");
  let progressTick = 10;
  let output = ''; let ok = true; let stopReason: string | undefined;
  const usage = { input: 0, output: 0, cacheRead: 0 };
  try {
    for await (const ev of ctx.runner.run({ prompt, cwd, model: picked.model, systemPrompt: rolePrompt(role), permission: proj.permissionMode, sessionId: agent.sessionId, role, purpose: 'task', meta: { title: task.title } }, ac.signal)) {
      if (ev.kind === 'session') {
        agent.sessionId = ev.sessionId; agent.info.sessionId = ev.sessionId;
        await ctx.db.upsertAgent({ projectId: proj.id, id, role, name: agent.info.name, sessionId: ev.sessionId });
      } else if (ev.kind === 'tool') {
        stopReason = guard.tool(ev.name, ev.input);
        progressTick = Math.min(70, progressTick + 10);
        void ctx.db.updateTask(task.id, { progress: progressTick }).then((u) => { if (u && u.status === 'in_progress') ctx.emit({ type: 'task.updated', task: u }); }).catch(() => {});
        for (const e of mapRunEvent(id, ev, cwd)) ctx.emit(e);
        if (stopReason) { ac.abort(); break; }
      } else if (ev.kind === 'text') {
        for (const e of mapRunEvent(id, ev, cwd)) ctx.emit(e);
      } else if (ev.kind === 'result') {
        output = ev.text; ok = !ev.isError; usage.input = ev.usage.input; usage.output = ev.usage.output; usage.cacheRead = ev.usage.cacheRead;
        for (const d of ev.denials) {
          const action = d.tool === 'Bash' ? String(d.input.command ?? '') : `${d.tool} ${JSON.stringify(d.input).slice(0, 80)}`;
          if (proj.permissionMode === 'full') {
            const yes = await ctx.askApproval({ requestId: `${task.id}:${Math.random().toString(36).slice(2, 8)}`, agentId: id, action, reason: "Xavfli amal bloklandi (MVP: avtomatik bajarilmaydi)" });
            ctx.feed('Tizim', `${yes ? 'Tasdiqlandi' : 'Rad etildi'}: ${action} — qo'lda bajaring`, '#C9A2FF');
          } else ctx.feed('Tizim', `Bloklandi: ${action}`, '#C9A2FF');
        }
      }
    }
  } catch (e: any) { ok = false; output = String(e?.message ?? e); }
  finally { ctx.aborts?.delete(ac); }
  if (ctx.rootOk && !ctx.rootOk()) { agent.info.taskId = undefined; set('idle'); return { ok: false, output: 'Loyiha papkasi topilmadi' }; }
  if (stopReason) { ok = false; output = `Tejamkor to'xtatdi: ${stopReason}`; ctx.feed('Tejamkor', `${agent.info.name} to'xtatildi: ${stopReason}`, '#5EE0D0'); }
  await ctx.saver.record(ctx, usage, saved);

  // 5. Kod yozuvchi ishini commit qilib, asosiy papkaga qo'shadi (testerlar va foydalanuvchi ko'rsin)
  if (ok && cwd !== proj.path) {
    try {
      if (await commitWorktree(cwd, `${agent.info.name}: ${task.title}`)) {
        const m = await mergeAgentBranch(proj.path, `gooma/${id}`);
        if (m.ok) ctx.feed('Tizim', `${agent.info.name} ishi asosiy papkaga qo'shildi`, '#5ED39A');
        else if (m.dirty) ctx.feed('Tizim', m.error!, '#FF8A5B');
        else {
          ctx.feed('Tizim', `Ziddiyat: ${agent.info.name} ishi qo'shilmadi — integratsiya kerak`, '#FF8A5B');
          const open = (await ctx.db.listTasks(proj.id)).some((t) => t.role === 'integration' && ['queued', 'in_progress'].includes(t.status));
          if ([...ctx.agents.values()].some((a) => a.info.role === 'integration') && !open) {
            const it = await ctx.db.createTask({ projectId: proj.id, title: `Integratsiya: ${task.title}`, role: 'integration', prompt: `gooma/${id} branchini asosiy branchga qo'shishda ziddiyat chiqdi. Ziddiyatni ma'noni saqlagan holda hal qiling.`, dependsOn: [], estimateMin: 0 });
            ctx.emit({ type: 'task.created', task: it }); ctx.progress.noteTask(it); ctx.scheduler.kick();
          }
        }
      }
    } catch (e: any) { ctx.feed('Tizim', `Commit/merge xatosi: ${String(e?.message ?? e).slice(0, 160)}`, '#FF8A5B'); }
  }

  if (ok && role === 'deploy') await proposeDeploy(ctx, id, output).catch((e) => ctx.feed('Deploy', `Xato: ${String(e?.message ?? e).slice(0, 120)}`, '#FF8A5B'));

  agent.info.taskId = undefined;
  set(ok ? 'done' : 'error', ok ? 'Tayyor!' : 'Xatolik');
  ctx.feed(agent.info.name, ok ? `Tugatdi: ${task.title}` : `Xato: ${task.title} — ${output.slice(0, 120)}`, ROLES[role].color);
  setTimeout(() => set('idle'), ctx.delayMs * 2).unref?.();
  return { ok, output };
}
