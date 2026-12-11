import type { AgentInfo, ProjectProgress } from '@gooma/shared';
import { Check } from 'lucide-react';

export const STEPS = ['Savollar', 'Reja', 'Qurish', 'Test', 'Tayyor'];
const ACTIVE = new Set(['working', 'thinking', 'testing', 'reviewing', 'reading', 'walking']);

export function deriveStatus(pg: ProjectProgress | null, agents: Record<string, AgentInfo>, pending: number) {
  const ags = Object.values(agents);
  const active = ags.filter((a) => ACTIVE.has(a.status)).length;
  const phase = pg?.phase;
  let step = 1;
  if (phase === 'building') step = 2; else if (phase === 'testing') step = 3; else if (phase === 'done') step = 4;
  else if (pending > 0) step = 0;
  const mods = pg?.modules ?? [];
  const total = mods.reduce((a, m) => a + m.tasksTotal, 0), done = mods.reduce((a, m) => a + m.tasksDone, 0);
  let line: string;
  if (pending > 0) line = 'Sizning javobingiz kutilmoqda';
  else if (!pg) line = ags.length ? 'PM vazifani o‘rganmoqda' : 'Ofis tayyorlanmoqda…';
  else if (phase === 'planning') line = 'PM reja tuzmoqda';
  else if (phase === 'architecture') line = 'Arxitektor reja tuzmoqda';
  else if (phase === 'awaiting_approval') line = 'Reja tasdiqlanishi kutilmoqda';
  else if (phase === 'done') line = 'Tayyor!';
  else if (phase === 'testing') line = `Testlar o‘tkazilmoqda${total ? ` · ${done}/${total} vazifa` : ''}`;
  else line = `${active} ta agent ishlayapti${total ? ` · ${done}/${total} vazifa` : ''}`;
  return { line, step, active, waiting: pending > 0 || phase === 'awaiting_approval', building: phase === 'building' || phase === 'testing' };
}

/** Yupqa sarlavha: 5 bosqich nuqtasi + faza nomi + foiz. */
export function StepHeader({ progress, step, waiting }: { progress: ProjectProgress | null; step: number; waiting: boolean }) {
  const done = progress?.phase === 'done';
  const pct = Math.round(done ? 100 : progress?.progress ?? 0);
  return (
    <div className={'thead' + (waiting ? ' wait' : '')} role="status" aria-live="polite">
      <ol className="tsteps" aria-label="Bosqichlar">
        {STEPS.map((name, i) => {
          const st = done || i < step ? 'done' : i === step ? 'cur' : '';
          return <li key={name} className={st} title={name} aria-current={st === 'cur' ? 'step' : undefined}>
            <span className="sd">{st === 'done' ? <Check size={9} strokeWidth={4} /> : null}</span><span className="vh">{name}</span>
          </li>;
        })}
      </ol>
      <b className="tphase">{STEPS[done ? 4 : step]}</b>
      <span className="tpct mono">{pct}%</span>
    </div>
  );
}
