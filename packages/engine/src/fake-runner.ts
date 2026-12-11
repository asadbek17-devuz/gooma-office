import { createHash } from 'node:crypto';
import { ROLES, type RoleId } from '@gooma/shared';
import type { RunEvent, RunSpec, Runner } from './claude-runner.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FILES: Partial<Record<RoleId, string[]>> = {
  frontend: ['src/CartPage.tsx', 'src/ProductList.tsx'], backend: ['src/api/orders.ts', 'src/db/schema.sql'],
  server: ['Dockerfile', '.github/workflows/ci.yml'], designer: ['src/theme.css'], mobile: ['app/Home.tsx'], integration: [],
};

function planJson(spec: RunSpec): string {
  const team = spec.meta?.team ?? {};
  const has = (r: RoleId) => (team[r] ?? 0) > 0;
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

function fakeText(spec: RunSpec): string {
  if (spec.purpose === 'plan') return planJson(spec);
  if (spec.purpose === 'report') return JSON.stringify({ summary: ['Vazifalar bajarilmoqda (dry-run)', 'Jamoa rejadagidek ishlayapti'], needsFromUser: [] });
  if (spec.purpose === 'memory') {
    const m = spec.prompt.match(/=== LOYIHA\.md ===\n([\s\S]*?)\n=== END ===/);
    const doc = m?.[1] ?? '## Maqsad\n\n## Qarorlar\n\n## Holat\n\n## Keyingi qadam\n';
    return doc.replace('## Holat\n', `## Holat\n- ${spec.meta?.title ?? 'vazifa'} bajarildi (dry-run)\n`);
  }
  return `Bajarildi: ${spec.meta?.title ?? 'vazifa'}. Fayllar yangilandi, xatolar yo'q.`;
}

export function createFakeRunner(delayMs = 5): Runner {
  return {
    async *run(spec, signal): AsyncGenerator<RunEvent> {
      const sid = spec.sessionId ?? 'fake-' + createHash('sha1').update(spec.role + spec.prompt + Math.random()).digest('hex').slice(0, 10);
      yield { kind: 'session', sessionId: sid };
      let turns = 1;
      if (spec.purpose === 'task') {
        yield { kind: 'text', text: `${ROLES[spec.role].title}: vazifani boshladim.` }; await sleep(delayMs);
        yield { kind: 'tool', name: 'Read', input: { file_path: 'docs/LOYIHA.md' } }; turns++; await sleep(delayMs);
        if (spec.role === 'tester') {
          yield { kind: 'tool', name: 'Bash', input: { command: 'pnpm test' } }; turns++;
        } else if (spec.role === 'security') {
          yield { kind: 'tool', name: 'Grep', input: { pattern: 'password|secret' } }; turns++;
        } else {
          for (const f of FILES[spec.role] ?? ['README.md']) { yield { kind: 'tool', name: 'Write', input: { file_path: f } }; turns++; await sleep(delayMs); }
        }
        await sleep(delayMs);
      } else await sleep(delayMs);
      if (signal?.aborted) return;
      const text = fakeText(spec);
      yield { kind: 'text', text };
      yield { kind: 'result', text, isError: false, turns, denials: [], usage: { input: 1200 + spec.prompt.length / 4 | 0, output: 400, cacheRead: 800 } };
    },
  };
}
