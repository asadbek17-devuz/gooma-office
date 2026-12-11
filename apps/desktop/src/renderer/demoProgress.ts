import type { ModuleInfo, ProjectProgress, RoleId } from '@gooma/shared';

const mk = (id: string, name: string, description: string, layer: string, ownerRole: RoleId, total: number, est: number, dependsOn: string[]): ModuleInfo => ({
  id, projectId: 'demo', name, description, layer, ownerRole, status: 'planned', progress: 0, tasksDone: 0, tasksTotal: total,
  estimateMin: est, spentMin: 0, remainingMin: est, dependsOn,
});
const CUR: Record<string, string> = {
  db: 'PostgreSQL jadvallarini yozmoqda', cat: 'Mahsulot kartochkalarini chizmoqda', api: 'POST /orders endpointi',
  cart: 'Savat holatini saqlamoqda', pay: 'Click webhook imzosini tekshirmoqda', dep: 'Docker image yig‘moqda',
};

/** Demo: onlayn do‘kon uchun soxta progress; har chaqirishda oldinga siljiydi. */
export function startDemoProgress(emit: (p: ProjectProgress) => void, projectId = 'demo', intervalMs = 3500): () => void {
  const mods: ModuleInfo[] = projectId === 'crm' ? [
    mk('db', 'Baza sxemasi', 'PostgreSQL', 'Baza', 'backend', 4, 30, []),
    mk('auth', 'Avtorizatsiya', 'Login, rollar', 'API', 'backend', 5, 40, ['db']),
    mk('cl', 'Mijozlar API', 'CRUD', 'API', 'backend', 6, 50, ['db', 'auth']),
    mk('deal', 'Bitimlar API', 'Voronka', 'API', 'backend', 6, 50, ['db', 'auth']),
    mk('ui', 'Mijozlar UI', 'Jadval, forma', 'UI', 'frontend', 6, 50, ['cl']),
    mk('board', 'Bitimlar taxtasi', 'Kanban', 'UI', 'frontend', 5, 45, ['deal']),
    mk('app', 'Mobil ilova', 'Qo‘ng‘iroqlar ro‘yxati', 'Mobil', 'mobile', 5, 45, ['cl', 'deal']),
    mk('dep', 'Deploy', 'Docker, CI/CD', 'Infra', 'server', 4, 35, ['ui', 'board', 'app']),
  ] : [
    mk('cat', 'Mahsulotlar katalogi UI', 'Ro‘yxat, filtr, kartochka', 'UI', 'frontend', 6, 50, ['api']),
    mk('cart', 'Savat', 'Qo‘shish, o‘chirish, jami narx', 'UI', 'frontend', 5, 40, ['cat']),
    mk('pay', 'To‘lov (Click)', 'Click integratsiyasi va webhook', 'API', 'integration', 6, 60, ['cart', 'api']),
    mk('api', 'Buyurtmalar API', 'REST endpointlar', 'API', 'backend', 8, 70, ['db']),
    mk('db', 'Baza sxemasi', 'PostgreSQL jadvallari, migratsiya', 'Baza', 'backend', 4, 30, []),
    mk('dep', 'Deploy', 'Docker, CI/CD', 'Infra', 'server', 4, 35, ['pay']),
  ];
  const total = mods.reduce((a, m) => a + m.estimateMin, 0);
  let tick = 0;
  const step = () => {
    tick++;
    for (const m of mods) {
      if (m.status === 'done') continue;
      const ready = m.dependsOn.every((d) => (mods.find((x) => x.id === d)?.progress ?? 0) >= 50);
      if (!ready) continue;
      m.progress = Math.min(100, m.progress + 6 + Math.floor(Math.random() * 8));
      m.tasksDone = Math.floor((m.progress / 100) * m.tasksTotal);
      m.spentMin = Math.round((m.estimateMin * m.progress) / 100);
      m.remainingMin = m.estimateMin - m.spentMin;
      m.status = m.progress >= 100 ? 'done' : m.progress >= 80 ? 'testing' : 'in_progress';
      m.current = m.status === 'done' ? undefined : m.status === 'testing' ? 'Testlar yozilmoqda' : CUR[m.id];
    }
    const spent = mods.reduce((a, m) => a + m.spentMin, 0);
    const prog = Math.round(mods.reduce((a, m) => a + m.progress * m.estimateMin, 0) / total);
    const phase = tick < 2 ? 'architecture' : prog >= 100 ? 'done' : prog >= 85 ? 'testing' : 'building';
    emit({ projectId, phase, progress: prog, spentMin: spent, remainingMin: total - spent,
      modules: mods.map((m) => ({ ...m })), architectureDoc: 'docs/ARXITEKTURA.md' });
  };
  step();
  const t = setInterval(step, intervalMs);
  return () => clearInterval(t);
}
