import { createHash } from 'node:crypto';
import { ROLES, type RoleId } from '@gooma/shared';
import { isSimpleRequest } from './architect.js';
import type { RunEvent, RunSpec, Runner } from './claude-runner.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FILES: Partial<Record<RoleId, string[]>> = {
  frontend: ['src/CartPage.tsx', 'src/ProductList.tsx'], backend: ['src/api/orders.ts', 'src/db/schema.sql'],
  server: ['Dockerfile', '.github/workflows/ci.yml'], designer: ['src/theme.css'], deploy: ['vercel.json'], mobile: ['app/Home.tsx'], integration: [],
};

function planJson(spec: RunSpec): string {
  const team = spec.meta?.team ?? {};
  const simple = isSimpleRequest(spec.meta?.request ?? spec.prompt);
  const has = (r: RoleId) => (team[r] ?? 0) > 0 && !(simple && (r === 'backend' || r === 'server'));
  const tasks: { title: string; role: RoleId; prompt: string; dependsOn: number[] }[] = [];
  if (has('backend')) tasks.push({ title: 'API va ma\'lumotlar bazasi', role: 'backend', prompt: 'Mahsulotlar va buyurtmalar uchun REST API va PostgreSQL sxemasini yozing.', dependsOn: [] });
  if (has('frontend')) tasks.push({ title: 'Do\'kon interfeysi', role: 'frontend', prompt: 'Mahsulotlar ro\'yxati va savat sahifasini yozing.', dependsOn: has('backend') ? [0] : [] });
  if (has('server')) tasks.push({ title: 'Docker va CI', role: 'server', prompt: 'Dockerfile va CI konfiguratsiyasini yozing.', dependsOn: tasks.map((_, i) => i) });
  const fe = tasks.findIndex((t) => t.role === 'frontend');
  const choices = fe < 0 ? [] : [
    { question: 'To\u2018lov tizimi qaysi bo\u2018lsin?', affects: [fe], advice: 'O\u2018zbekistonda Click eng keng tarqalgan va ulanishi oson, shuning uchun boshlash uchun mos.',
      options: [{ title: 'Click', detail: 'Keng tarqalgan, hujjatlari yaxshi', recommended: true }, { title: 'Payme', detail: 'Ommabop, komissiyasi biroz yuqori', recommended: false }, { title: 'Uzum', detail: 'Yangi, nasiya imkoniyati bor', recommended: false }] },
    { question: 'Dizayn uslubi qanday bo\u2018lsin?', affects: [fe], advice: 'Minimal uslub tez yoziladi va hamma qurilmada yaxshi ko\u2018rinadi.',
      options: [{ title: 'Minimal', detail: 'Toza va tez', recommended: true }, { title: 'Rang-barang', detail: 'Yorqin, yoshlarga mos', recommended: false }] },
  ];
  return '```json\n' + JSON.stringify({ tasks, questions: [], choices }) + '\n```';
}

function architectJson(spec: RunSpec): string {
  const rev = spec.prompt.match(/FOYDALANUVCHI O'ZGARTIRISH SO'ROVI ===\n([\s\S]*?)\n===/)?.[1]?.trim();
  const db = /sqlite/i.test(rev ?? '') || /sqlite/i.test(spec.prompt.split('=== LOYIHA.md')[0] ?? '') ? 'SQLite' : 'PostgreSQL';
  const stack = { frontend: { choice: 'React + Vite', why: 'Tez va keng tarqalgan', alternatives: ['Vue + Vite', 'Svelte'] }, backend: { choice: 'Node.js + Fastify', why: 'Bir til, tez ishga tushadi', alternatives: ['Express', 'NestJS', 'Go'] }, database: { choice: db, why: 'Ishonchli relyatsion baza', alternatives: ['PostgreSQL', 'SQLite', 'MySQL'].filter((x) => x !== db) } };
  const withRev = (r: string) => { const o = JSON.parse(r.slice(8, -4)); if (rev) o.modules.push({ name: `Qayta ko'rilgan: ${rev.slice(0, 30)}`, description: 'O\u2018zgartirish so\u2018rovi bo\u2018yicha', layer: 'UI', ownerRole: 'frontend', estimateMin: 10, dependsOn: [], tasks: [{ title: `O\u2018zgartirish: ${rev.slice(0, 30)}`, role: 'frontend', estimateMin: 10, dependsOn: [], prompt: 'O\u2018zgartirishni bajaring.' }] }); return '```json\n' + JSON.stringify(o) + '\n```'; };
  return withRev(architectJson0(spec, stack));
}
function architectJson0(spec: RunSpec, stack: any): string {
  if (isSimpleRequest(spec.meta?.request)) {
    const t = (title: string, role: RoleId, estimateMin: number, dependsOn: number[] = []) => ({ title, role, estimateMin, dependsOn, prompt: `${title}. Maqsad, fayllar va qabul mezonlari arxitektura hujjatiga mos.` });
    const modules = [
      { name: 'Hisoblash mantiqi', description: 'Arifmetik amallar', layer: 'UI', ownerRole: 'frontend', estimateMin: 10, dependsOn: [], tasks: [t('Hisoblash funksiyalari' + (spec.prompt.includes('FAIL_TEST') ? ' FAIL_TEST' : ''), 'frontend', 10)] },
      { name: 'Sahifa', description: 'Kalkulyator sahifasi va uslublari', layer: 'UI', ownerRole: 'frontend', estimateMin: 20, dependsOn: [0], tasks: [t('Sahifa va tugmalar', 'frontend', 12), t('Uslublar', 'designer', 8, [0])] },
    ];
    return '```json\n' + JSON.stringify({ stack: isSimpleRequest(spec.meta?.request) ? { frontend: stack.frontend } : stack, modules }) + '\n```';
  }
  const decisions = (spec.prompt.match(/^- .+ -> .+$/gm) ?? []).join('\n');
  const note = decisions ? `\n\nFoydalanuvchi qarorlari:\n${decisions}` : '';
  const t = (title: string, role: RoleId, estimateMin: number, dependsOn: (number | string)[] = [], extra = '') => ({ title, role, estimateMin, dependsOn, prompt: `${title}. Maqsad, fayllar va qabul mezonlari arxitektura hujjatiga mos.${extra}${note}` });
  const modules = [
    { name: 'Mahsulotlar katalogi (UI)', description: 'Mahsulotlar ro\u2018yxati, filtr va qidiruv sahifalari', layer: 'UI', ownerRole: 'frontend', estimateMin: 45, dependsOn: [4], tasks: [t('Katalog sahifasi', 'frontend', 25), t('Filtr va qidiruv', 'frontend', 20, [0])] },
    { name: 'Savat', description: 'Savat holati va sahifasi', layer: 'UI', ownerRole: 'frontend', estimateMin: 30, dependsOn: [0], tasks: [t('Savat holati', 'frontend', 15), t('Savat sahifasi', 'frontend', 15, [0])] },
    { name: 'To\u2018lov (Click)', description: 'Click orqali to\u2018lov qabul qilish', layer: 'API', ownerRole: 'backend', estimateMin: 40, dependsOn: [1, 3], tasks: [t('Click integratsiyasi', 'backend', 25), t('To\u2018lov formasi', 'frontend', 15, ['m3.t0'])] },
    { name: 'Buyurtmalar API', description: 'Buyurtma yaratish va holatini kuzatish endpointlari', layer: 'API', ownerRole: 'backend', estimateMin: 50, dependsOn: [4], tasks: [t('Buyurtma endpointlari', 'backend', 30), t('Buyurtma validatsiyasi', 'backend', 20, [0])] },
    { name: 'Baza sxemasi', description: 'PostgreSQL jadvallari va migratsiyalar', layer: 'Baza', ownerRole: 'backend', estimateMin: 30, dependsOn: [], tasks: [t('Sxema loyihalash', 'backend', 10), t('Migratsiyalar va seed', 'backend', 20, [0])] },
    { name: 'Deploy', description: 'Docker va CI/CD', layer: 'Infra', ownerRole: 'server', estimateMin: 25, dependsOn: [2], tasks: [t('Docker va CI', 'server', 25)] },
  ];
  return '```json\n' + JSON.stringify({ stack: isSimpleRequest(spec.meta?.request) ? { frontend: stack.frontend } : stack, modules }) + '\n```';
}

function fakeText(spec: RunSpec): string {
  if (spec.purpose === 'architecture') return architectJson(spec);
  if (spec.purpose === 'plan') return planJson(spec);
  if (spec.purpose === 'chat') return `${ROLES[spec.role].title}: tushundim — "${spec.prompt.slice(0, 60)}". Hozir bajaraman (dry-run).`;
  if (spec.purpose === 'report') return JSON.stringify({ summary: ['Vazifalar bajarilmoqda (dry-run)', 'Jamoa rejadagidek ishlayapti'], needsFromUser: [] });
  if (spec.purpose === 'memory') {
    const m = spec.prompt.match(/=== LOYIHA\.md ===\n([\s\S]*?)\n=== END ===/);
    const doc = m?.[1] ?? '## Maqsad\n\n## Qarorlar\n\n## Holat\n\n## Keyingi qadam\n';
    return doc.replace('## Holat\n', `## Holat\n- ${spec.meta?.title ?? 'vazifa'} bajarildi (dry-run)\n`);
  }
  return `Bajarildi: ${spec.meta?.title ?? 'vazifa'}. Fayllar yangilandi, xatolar yo'q.${spec.role === 'deploy' && spec.purpose === 'task' ? '\nDEPLOY_COMMAND: vercel deploy --prod' : ''}`;
}

/** Sinov uchun: har bir run() chaqiruvida claudeEnv shu massivga yoziladi. */
let limitRuns = 0;
export const fakeRunEnvs: Record<string, string>[] = [];
export function createFakeRunner(delayMs = 5, claudeEnv?: Record<string, string>): Runner {
  return {
    async *run(spec, signal): AsyncGenerator<RunEvent> {
      if (claudeEnv) fakeRunEnvs.push({ ...claudeEnv });
      const sid = spec.sessionId ?? 'fake-' + createHash('sha1').update(spec.role + spec.prompt + Math.random()).digest('hex').slice(0, 10);
      yield { kind: 'session', sessionId: sid };
      if (limitRuns++ % 3 === 0) {
        const now = Date.now(); const u = Math.min(0.85, 0.2 + limitRuns * 0.004);
        yield { kind: 'limits', limits: { status: 'allowed', updatedAt: now,
          fiveHour: { utilization: u, resetsAt: Math.floor(now / 1000) + 3 * 3600, status: 'allowed' },
          sevenDay: { utilization: Math.min(0.8, u * 0.8), resetsAt: Math.floor(now / 1000) + 3 * 86400, status: 'allowed' } } };
      }
      let turns = 1;
      if (spec.purpose === 'architecture') {
        yield { kind: 'text', text: 'Arxitekturani loyihalayapman.' }; await sleep(delayMs);
        yield { kind: 'tool', name: 'Read', input: { file_path: 'docs/LOYIHA.md' } }; turns++; await sleep(delayMs);
        yield { kind: 'tool', name: 'Write', input: { file_path: 'docs/ARXITEKTURA.md' } }; turns++; await sleep(delayMs);
      } else if (spec.purpose === 'chat') {
        yield { kind: 'tool', name: 'Read', input: { file_path: 'docs/LOYIHA.md' } }; turns++; await sleep(delayMs);
      } else if (spec.purpose === 'task') {
        yield { kind: 'text', text: `${ROLES[spec.role].title}: vazifani boshladim.` }; await sleep(delayMs);
        yield { kind: 'tool', name: 'Read', input: { file_path: 'docs/LOYIHA.md' } }; turns++; await sleep(delayMs);
        if (spec.role === 'tester') {
          yield { kind: 'tool', name: 'Bash', input: { command: 'pnpm test' } }; turns++;
        } else if (spec.role === 'security') {
          yield { kind: 'tool', name: 'Grep', input: { pattern: 'password|secret' } }; turns++;
        } else {
          for (const f of FILES[spec.role] ?? ['README.md']) { yield { kind: 'tool', name: 'Write', input: { file_path: f } }; turns++; await sleep(delayMs * (1 + Math.random() * 3)); }
        }
        await sleep(delayMs * (1 + Math.random() * 4));
      } else await sleep(delayMs);
      if (signal?.aborted) return;
      const text = fakeText(spec);
      yield { kind: 'text', text };
      const failTest = spec.role === 'tester' && spec.purpose === 'task' && spec.prompt.includes('FAIL_TEST');
      yield { kind: 'result', text: failTest ? 'Testlar yiqildi (dry-run)' : text, isError: failTest, turns, denials: [], usage: { input: 1200 + spec.prompt.length / 4 | 0, output: 400, cacheRead: 800 } };
    },
  };
}
