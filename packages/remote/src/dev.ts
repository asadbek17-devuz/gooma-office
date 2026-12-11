// Sinov uchun: soxta engine bilan serverni ishga tushiradi.  pnpm --filter @gooma/remote dev
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EngineCommand, OfficeEvent, Project } from '@gooma/shared';
import { startRemoteServer } from './index';

const here = path.dirname(fileURLToPath(import.meta.url));
const project: Project = { id: 'demo', name: 'Demo loyiha', path: '/tmp/demo', team: {}, permissionMode: 'worker', saverMode: 'balanced', reportInterval: '30m', status: 'running', createdAt: new Date().toISOString(), lastActiveAt: new Date().toISOString() };

export async function startDev(port = Number(process.env.PORT ?? 8787)) {
  const srv = await startRemoteServer({
    port, staticDir: path.resolve(here, '../../../apps/mobile/dist'),
    listProjects: async () => [project],
    send: async (c: EngineCommand) => {
      console.log('cmd', c);
      if (c.type === 'user.prompt') srv.broadcast({ type: 'feed', at: new Date().toISOString(), who: 'PM', text: `Qabul qildim: ${c.text}`, color: '#FF5A1F' });
    },
  });
  const emit = (e: OfficeEvent) => srv.broadcast(e);
  let stopSim = () => {};
  try {
    const { startDemoSimulator } = await import('../../office/src/demo-sim');
    stopSim = startDemoSimulator({ dispatch: emit } as never);
  } catch (e) { console.warn('demo-sim yuklanmadi', e); }
  emit({ type: 'progress', progress: { projectId: 'demo', phase: 'building', progress: 42, spentMin: 55, remainingMin: 80, modules: [
    { id: 'm1', projectId: 'demo', name: 'Avtorizatsiya', description: '', layer: 'API', ownerRole: 'backend', status: 'done', progress: 100, tasksDone: 4, tasksTotal: 4, estimateMin: 30, spentMin: 28, remainingMin: 0, dependsOn: [] },
    { id: 'm2', projectId: 'demo', name: 'To‘lov (Click)', description: '', layer: 'API', ownerRole: 'backend', status: 'in_progress', progress: 45, tasksDone: 2, tasksTotal: 5, current: 'Webhook yozilyapti', estimateMin: 60, spentMin: 27, remainingMin: 33, dependsOn: ['m1'] },
  ] } });
  emit({ type: 'pm.options', projectId: 'demo', choice: { id: 'c1', question: 'To‘lov uchun qaysi tizim?', advice: 'Click O‘zbekistonda keng tarqalgan, integratsiyasi oson.', allowCustom: true, options: [
    { id: 'click', title: 'Click', detail: 'Keng tarqalgan, yaxshi hujjat', recommended: true }, { id: 'payme', title: 'Payme', detail: 'Ko‘p mijoz, komissiya yuqoriroq' } ] } });
  console.log('URL', srv.url, '\nPAIR (sir faqat # dan keyin, serverga yuborilmaydi; kanal shifrlangan)', srv.pairingUrl);
  return { srv, stop: async () => { stopSim(); await srv.stop(); } };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const d = await startDev();
  process.on('SIGINT', () => void d.stop().then(() => process.exit(0)));
}
