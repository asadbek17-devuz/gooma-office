import { execFile } from 'node:child_process';
import type { ProjectCtx } from './types.js';

/** Deploy agenti ishi oxirida buyruq TAKLIF qiladi; dvigatel uni faqat foydalanuvchi tasdiqlaganda, aynan o'sha matn bilan bajaradi. */
const FLAGS = String.raw`(?: --(?:prod|prebuilt|yes|build|force))*`;
export const DEPLOY_ALLOW: RegExp[] = [
  new RegExp(String.raw`^vercel(?: deploy)?${FLAGS}$`),
  new RegExp(String.raw`^netlify deploy${FLAGS}(?: --dir [\w./-]+)?${FLAGS}$`),
  /^(?:npx )?gh-pages -d [\w./-]+$/,
  /^(?:npm|pnpm|yarn) run deploy$/,
  /^firebase deploy(?: --only [a-z,:]+)?$/,
  /^(?:flyctl|fly) deploy(?: --(?:remote-only|local-only|ha=false))*$/,
];
const META = /[;&|`$<>(){}\\'"*?!#~\n\r\t]/;

export function checkDeployCommand(cmd: string): { ok: boolean; argv?: string[]; reason?: string } {
  const c = cmd.trim();
  if (!c || c.length > 200) return { ok: false, reason: "Buyruq bo'sh yoki juda uzun" };
  if (META.test(c)) return { ok: false, reason: 'Buyruqda taqiqlangan belgilar bor' };
  if (!DEPLOY_ALLOW.some((r) => r.test(c))) return { ok: false, reason: 'Ruxsat etilgan deploy buyruqlari ro‘yxatida yo‘q' };
  return { ok: true, argv: c.split(/\s+/) };
}
export function extractDeployCommand(output: string): string | undefined {
  const m = /^\s*(?:DEPLOY_COMMAND|DEPLOY BUYRUG'?I)\s*:\s*(.+?)\s*$/im.exec(output);
  return m?.[1];
}

export type DeployExec = (argv: string[], cwd: string) => Promise<{ code: number; output: string }>;
const realExec: DeployExec = (argv, cwd) => new Promise((resolve) => {
  execFile(argv[0], argv.slice(1), { cwd, timeout: 10 * 60_000, maxBuffer: 8 << 20, env: { ...process.env, CI: '1' } },
    (err, stdout, stderr) => resolve({ code: err ? ((err as any).code && typeof (err as any).code === 'number' ? (err as any).code : 1) : 0, output: `${stdout}\n${stderr}`.trim() }));
});
let exec: DeployExec = realExec;
/** Faqat sinov uchun. */
export function setDeployExec(e?: DeployExec): void { exec = e ?? realExec; }

const COLOR = '#FF7AB6';
type Ctx = Pick<ProjectCtx, 'askApproval' | 'feed' | 'emit'> & { project: Pick<ProjectCtx['project'], 'path'> };

/** Taklif qilingan buyruqni tekshiradi, tasdiq so'raydi, tasdiqlansa AYNAN o'shani bajaradi. true = bajarildi. */
export async function proposeDeploy(ctx: Ctx, agentId: string, output: string): Promise<{ ran: boolean; reason?: string }> {
  const cmd = extractDeployCommand(output);
  if (!cmd) return { ran: false, reason: 'no-command' };
  const chk = checkDeployCommand(cmd);
  if (!chk.ok) { ctx.feed('Deploy', `Taklif etilgan buyruq rad etildi (${chk.reason}): ${cmd.slice(0, 80)}`, COLOR); return { ran: false, reason: chk.reason }; }
  ctx.feed('Deploy', `Tasdiq kutilmoqda: ${cmd}`, COLOR);
  const yes = await ctx.askApproval({ requestId: `deploy:${Math.random().toString(36).slice(2, 8)}`, agentId, action: cmd, reason: 'Saytni chiqaraymi?' });
  if (!yes) { ctx.feed('Deploy', 'Chiqarish bekor qilindi — hech narsa bajarilmadi', COLOR); return { ran: false, reason: 'denied' }; }
  ctx.feed('Deploy', `Bajarilmoqda: ${cmd}`, COLOR);
  const r = await exec(chk.argv!, ctx.project.path);
  const lines = r.output.split('\n').map((l) => l.trimEnd()).filter(Boolean);
  for (const l of lines.slice(-12)) ctx.feed('Deploy', l.slice(0, 200), COLOR);
  ctx.feed('Deploy', r.code === 0 ? 'Chiqarish muvaffaqiyatli tugadi' : `Chiqarish xato bilan tugadi (kod ${r.code})`, r.code === 0 ? '#5ED39A' : '#FF8A5B');
  ctx.emit({ type: 'deploy.result', ok: r.code === 0, command: cmd });
  return { ran: true };
}
