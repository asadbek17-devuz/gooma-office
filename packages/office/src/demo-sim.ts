import { ROLES, defaultTeam, type AgentInfo, type AgentStatus, type RoleId } from '@gooma/shared';
import type { OfficeHandle } from './index';

const TEXTS: Record<string, string[]> = {
  frontend: ['Savat sahifasi — CartPage.tsx', 'Header komponentini tuzatyapman', 'Bug #7 ni FE-1 ga olib boryapman', 'Tailwind sinflarini tozalayapman'],
  backend: ['POST /orders endpointi yozilyapti', 'Migratsiya: orders jadvali', 'PostgreSQL indeks qo‘shyapman', 'Auth middleware tayyor'],
  integration: ['feature/cart ni main ga merge qilyapman', 'Konflikt: package.json', 'Branchlarni birlashtirmoqdaman'],
  mobile: ['Android build 14 ishga tushdi', 'Ekran navigatsiyasi'],
  designer: ['Tugma ranglari yangilandi', 'Figma → komponentlar'],
  pm: ['Vazifalar taqsimlanyapti', 'Hisobot tayyorlayapman', 'Yangi prompt yozdim: Savat'],
  server: ['Docker image yig‘ilyapti', 'CI pipeline yashil', 'Deploy: staging'],
  security: ['Kalitlar auditi', 'Zaiflik topildi: XSS', '.env tekshirilyapti'],
  tester: ['e2e: checkout oqimi', 'Bug #7 topildi', 'Unit testlar: 42/42'],
  architect: ['Arxitektura: 6 modul rejalandi', 'ARXITEKTURA.md yozilmoqda', 'UI moduli → Frontend ga berildi', 'Modullar bog‘liqligi chizilyapti'],
  secretary: ['LOYIHA.md yangilanyapti', 'Qaror yozib qo‘yildi'],
  saver: ['Prompt siqildi: −38% token', 'Kesh urildi', 'Arzon modelga o‘tkazdim'],
};
const STATUSES: AgentStatus[] = ['working', 'working', 'working', 'thinking', 'testing', 'reviewing', 'waiting', 'idle', 'done'];
const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

/** Soxta hodisalar oqimi — haqiqiy engine ulanguncha sahna jonli ko‘rinishi uchun. */
export function startDemoSimulator(handle: OfficeHandle): () => void {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, fn: () => void) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
  const agents: AgentInfo[] = [];
  const team = defaultTeam();
  for (const role of Object.keys(team) as RoleId[]) {
    for (let n = 1; n <= (team[role] ?? 0); n++) agents.push({ id: `${role}-${n}`, role, name: `${ROLES[role].short}-${n}`, status: 'idle' });
  }
  agents.forEach((a, i) => later(300 + i * 450, () => handle.dispatch({ type: 'agent.spawned', agent: a })));

  const step = () => {
    const a = pick(agents);
    const r = Math.random();
    if (r < 0.55) {
      const status = pick(STATUSES);
      handle.dispatch({ type: 'agent.status', agentId: a.id, status, bubble: status === 'idle' || status === 'done' ? undefined : pick(TEXTS[a.role] ?? ['Ishlayapman']) });
    } else if (r < 0.7) {
      handle.dispatch({ type: 'agent.status', agentId: a.id, status: 'reading' });
      let pct = 0;
      const tick = () => {
        pct = Math.min(100, pct + 20 + Math.random() * 25);
        handle.dispatch({ type: 'memory.read', agentId: a.id, file: 'LOYIHA.md', pct });
        if (pct < 100) later(900, tick);
        else later(1500, () => handle.dispatch({ type: 'agent.status', agentId: a.id, status: 'working', bubble: pick(TEXTS[a.role] ?? ['Ishlayapman']) }));
      };
      later(2500, tick);
    } else if (r < 0.85) {
      const other = pick(agents.filter((x) => x.id !== a.id));
      handle.dispatch({ type: 'agent.move', agentId: a.id, to: Math.random() < 0.5 ? { agentId: other.id } : 'pm' });
      handle.dispatch({ type: 'agent.status', agentId: a.id, status: 'walking', bubble: `Bug #7 ni ${other.name} ga olib boryapman` });
    } else if (r < 0.9) {
      handle.dispatch({ type: 'agent.status', agentId: a.id, status: 'error', bubble: 'Test yiqildi: CartPage.test.tsx' });
    } else {
      handle.dispatch({ type: 'agent.status', agentId: a.id, status: 'working', bubble: pick(TEXTS[a.role] ?? ['Ishlayapman']) });
    }
    later(1200 + Math.random() * 2200, step);
  };
  later(300 + agents.length * 450 + 1500, step);
  return () => { timers.forEach(clearTimeout); timers.clear(); };
}
