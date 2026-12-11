import { ROLES } from '@gooma/shared';
import { mapRunEvent } from './events.js';
import { rolePrompt } from './roles.js';
import { commitWorktree, currentBranch, ensureWorktree, mergeAgentBranch, syncWorktree, WORKTREE_ROLES } from './worktrees.js';
import type { ProjectCtx } from './types.js';

/** Foydalanuvchi bilan bitta agent o'rtasidagi to'g'ridan-to'g'ri suhbat (PM'siz, Task qatorisiz). */
export async function runAgentChat(ctx: ProjectCtx, agentId: string, text: string): Promise<void> {
  const agent = ctx.agents.get(agentId);
  if (!agent) { ctx.emit({ type: 'error', message: `Agent topilmadi: ${agentId}` }); return; }
  const id = agent.info.id; const role = agent.info.role; const proj = ctx.project; const name = agent.info.name; const color = ROLES[role].color;
  ctx.feed('Siz', `Siz → ${name}: ${text}`, '#F2F2F2');
  if (ctx.scheduler.paused) { ctx.feed(name, 'Loyiha pauzada', color); return; }
  for (let i = 0; agent.busy && i < 1200; i++) await new Promise((r) => setTimeout(r, 500));
  agent.busy = true;
  const set = (status: any, bubble?: string) => ctx.emit({ type: 'agent.status', agentId: id, status, bubble });
  try {
    ctx.emit({ type: 'agent.move', agentId: id, to: ROLES[role].room });
    const title = `Suhbat: ${text.slice(0, 40)}`;
    const model = ctx.saver.pickModel(role, { title, prompt: text }, proj.saverMode).model;
    let cwd = proj.path;
    if (WORKTREE_ROLES.includes(role)) {
      try { cwd = await ensureWorktree(proj.path, id); await syncWorktree(cwd, await currentBranch(proj.path)); } catch (e: any) { ctx.feed('Tizim', `Worktree yaratilmadi: ${e?.message ?? e}`); }
    }
    const guard = ctx.saver.guard(proj.saverMode);
    const ac = new AbortController();
    set('thinking', "O'ylamoqda…");
    let output = ''; let ok = true; let stopReason: string | undefined;
    const usage = { input: 0, output: 0, cacheRead: 0 };
    try {
      for await (const ev of ctx.runner.run({ prompt: text, cwd, model, systemPrompt: rolePrompt(role), permission: proj.permissionMode, sessionId: agent.sessionId, role, purpose: 'chat', meta: { title } }, ac.signal)) {
        if (ev.kind === 'session') {
          agent.sessionId = ev.sessionId; agent.info.sessionId = ev.sessionId;
          await ctx.db.upsertAgent({ projectId: proj.id, id, role, name, sessionId: ev.sessionId });
        } else if (ev.kind === 'tool') {
          stopReason = guard.tool(ev.name, ev.input);
          for (const e of mapRunEvent(id, ev, cwd)) ctx.emit(e);
          if (stopReason) { ac.abort(); break; }
        } else if (ev.kind === 'result') {
          output = ev.text; ok = !ev.isError; usage.input = ev.usage.input; usage.output = ev.usage.output; usage.cacheRead = ev.usage.cacheRead;
        }
      }
    } catch (e: any) { ok = false; output = String(e?.message ?? e); }
    if (stopReason) { ok = false; output = `Tejamkor to'xtatdi: ${stopReason}`; }
    await ctx.saver.record(ctx, usage, 0);
    if (ok && cwd !== proj.path) {
      try {
        if (await commitWorktree(cwd, `${name}: ${title}`)) {
          const m = await mergeAgentBranch(proj.path, `gooma/${id}`);
          ctx.feed('Tizim', m.ok ? `${name} ishi asosiy papkaga qo'shildi` : m.dirty ? m.error! : `Ziddiyat: ${name} ishi qo'shilmadi — integratsiya kerak`, m.ok ? '#5ED39A' : '#FF8A5B');
        }
      } catch (e: any) { ctx.feed('Tizim', `Commit/merge xatosi: ${String(e?.message ?? e).slice(0, 160)}`, '#FF8A5B'); }
    }
    ctx.feed(name, output.trim() || (ok ? 'Tayyor.' : 'Xatolik'), color);
    set(ok ? 'done' : 'error', ok ? 'Tayyor!' : 'Xatolik');
    setTimeout(() => set('idle'), ctx.delayMs * 2).unref?.();
  } finally { agent.busy = false; ctx.scheduler.kick(); }
}
