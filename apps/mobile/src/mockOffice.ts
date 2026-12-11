import type { OfficeEvent, Project, ModuleInfo } from '@gooma/shared';
import type { Computer } from './computers';
import type { CInfo } from './connection';

// Demo rejimi (?mock=office): serversiz barcha ekranlarni ko'rsatish uchun soxta ma'lumot.
const now = new Date().toISOString();
const base = { path: '/demo', team: {}, permissionMode: 'acceptEdits', saverMode: 'off', reportInterval: 15, status: 'running', createdAt: now, lastActiveAt: now } as unknown as Project;
export const MOCK_PROJECTS: Project[] = [
  { ...base, id: 'p1', name: 'Onlayn do‘kon' },
  { ...base, id: 'p2', name: 'Yetkazib berish ilovasi', status: 'paused' },
];
const mod = (id: string, name: string, layer: string, progress: number, status: ModuleInfo['status'], current?: string): ModuleInfo => ({
  id, projectId: 'p1', name, description: '', layer, ownerRole: 'frontend', status, progress, tasksDone: Math.round(progress / 25), tasksTotal: 4, current, estimateMin: 40, spentMin: 20, remainingMin: Math.round((100 - progress) * 0.4), dependsOn: [],
});
const EVENTS: OfficeEvent[] = [
  { type: 'limits', limits: { fiveHour: { utilization: 0.38, resetsAt: Math.floor(Date.now() / 1000) + 5400, status: 'allowed' }, sevenDay: { utilization: 0.62, resetsAt: Math.floor(Date.now() / 1000) + 3 * 86400, status: 'allowed' }, status: 'allowed', updatedAt: Date.now() } },
  { type: 'agent.spawned', agent: { id: 'pm-1', role: 'pm', name: 'PM', status: 'thinking' } as never },
  { type: 'agent.spawned', agent: { id: 'frontend-1', role: 'frontend', name: 'Frontend-1', status: 'working', bubble: 'Savat sahifasi' } as never },
  { type: 'agent.spawned', agent: { id: 'backend-1', role: 'backend', name: 'Backend-1', status: 'working', bubble: 'To‘lov API' } as never },
  { type: 'agent.log', agentId: 'frontend-1', text: 'Cart.tsx yozilmoqda' },
  { type: 'progress', progress: { projectId: 'p1', phase: 'building', progress: 46, spentMin: 74, remainingMin: 85, modules: [
    mod('m1', 'Kirish va ro‘yxatdan o‘tish', 'UI', 100, 'done'), mod('m2', 'Mahsulotlar katalogi', 'UI', 80, 'in_progress', 'Filtr qo‘shilmoqda'),
    mod('m3', 'Savat', 'UI', 35, 'in_progress', 'Jami summa hisoblanmoqda'), mod('m4', 'To‘lov (Click)', 'API', 10, 'planned'), mod('m5', 'Buyurtmalar bazasi', 'Baza', 55, 'testing'),
  ] } },
  { type: 'report', report: { id: 'r1', projectId: 'p1', at: now, markdownPath: '', summary: ['Katalog sahifasi tayyor.', 'Savat ustida ishlanmoqda.'], needsFromUser: ['To‘lov tizimi tanlovi'] } },
  { type: 'pm.options', projectId: 'p1', choice: { id: 'c1', question: 'To‘lov uchun qaysi tizimni ulaymiz?', advice: 'Click O‘zbekistonda eng ko‘p ishlatiladi, shuning uchun uni tavsiya qilaman.', allowCustom: true, options: [
    { id: 'click', title: 'Click', detail: 'Eng ommabop, tez ulanadi', recommended: true }, { id: 'payme', title: 'Payme', detail: 'Ikkinchi eng ommabop' }, { id: 'both', title: 'Ikkalasi ham', detail: 'Ko‘proq ish, ko‘proq vaqt' },
  ] } },
  { type: 'plan.proposal', projectId: 'p1', canApprove: true, totalMin: 195, stack: {
    frontend: { choice: 'React', why: 'Tez va keng tarqalgan', alternatives: ['Vue', 'Svelte'] }, backend: { choice: 'Node.js', why: 'Bitta til hamma joyda', alternatives: ['Python'] }, database: { choice: 'PostgreSQL', why: 'Ishonchli', alternatives: ['SQLite'] } },
    modules: [{ name: 'Katalog', layer: 'UI', ownerRole: 'frontend', estimateMin: 60, deps: [] }, { name: 'Savat', layer: 'UI', ownerRole: 'frontend', estimateMin: 45, deps: [1] }, { name: 'To‘lov', layer: 'API', ownerRole: 'backend', estimateMin: 90, deps: [2] }] } as never,
  { type: 'feed', at: now, who: 'PM', text: 'Salom! Loyiha ustida ishlayapmiz. Katalog tayyor bo‘ldi.', color: '#FF5A1F' },
  { type: 'feed', at: now, who: 'Frontend-1', text: 'Savat sahifasini boshladim.', color: '#5EC2FF' },
  { type: 'feed', at: now, who: 'Siz', text: 'Savatda jami summa ko‘rinsin.' },
  { type: 'feed', at: now, who: 'PM', text: 'Tushundim, Frontend-1 ga topshirdim.', color: '#FF5A1F' },
];

export const MOCK_COMPUTERS: Computer[] = [
  { id: 'c1', label: 'Asadbek-PC', host: '192.168.1.5:47321', secret: 'a'.repeat(64), lastSeen: Date.now() },
  { id: 'c2', label: 'Ofis noutbuki', host: '192.168.1.8:47321', secret: 'b'.repeat(64), lastSeen: Date.now() - 3 * 3600000 },
];
export const MOCK_INFO: Record<string, CInfo> = {
  c1: { state: 'online', failed: 0, error: null, projects: [MOCK_PROJECTS[0]] },
  c2: { state: 'online', failed: 0, error: null, projects: [MOCK_PROJECTS[1]] },
};
export const MOCK_EVENTS: [string, OfficeEvent][] = [...EVENTS.map((e) => ['c1', e] as [string, OfficeEvent]),
  ['c2', { type: 'progress', progress: { projectId: 'p2', phase: 'testing', progress: 88, spentMin: 240, remainingMin: 25, modules: [] } }]];
