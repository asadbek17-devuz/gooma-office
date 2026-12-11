import type { CloudStatus } from '@gooma/shared';

export const POLL_ACTIVE_MS = 5000, POLL_IDLE_MS = 30000;
/** Navbatda/ishlayotgan vazifa: 5s; boshqa holatda 30s; sahifa yashirin bo'lsa to'xtaydi (null). */
export function pollInterval(status: CloudStatus | undefined, hidden: boolean): number | null {
  if (hidden) return null;
  return status === 'queued' || status === 'running' ? POLL_ACTIVE_MS : POLL_IDLE_MS;
}

export type StepState = 'done' | 'active' | 'pending' | 'error';
export interface Step { key: 'sent' | 'queued' | 'running' | 'pr'; label: string; state: StepState; url?: string }
export interface TimelineInput { status: CloudStatus; createdAt: string; run?: { status: string | null; conclusion: string | null; created_at: string; updated_at?: string }; pull?: { html_url: string; number: number } }

/** Odatiy vazifa davomiyligi (daqiqa) — taxmin uchun. */
export const TYPICAL_MIN = 6;
const minutes = (ms: number) => Math.max(0, Math.floor(ms / 60000));

export function buildTimeline(d: TimelineInput, now = Date.now()): { steps: Step[]; elapsedMin: number; estimate?: string } {
  const start = Date.parse(d.createdAt);
  const finished = (d.status === 'sent' && d.run?.status === 'completed') || d.status === 'ready' || d.status === 'error' || d.status === 'merged' || d.status === 'closed';
  const end = finished && d.run?.updated_at ? Date.parse(d.run.updated_at) : now;
  const elapsedMin = minutes(end - start);
  const runMin = d.run ? minutes((finished && d.run.updated_at ? Date.parse(d.run.updated_at) : now) - Date.parse(d.run.created_at)) : 0;
  const err = d.status === 'error';
  const started = !!d.run && d.run.status !== 'queued';
  const steps: Step[] = [
    { key: 'sent', label: 'Yuborildi', state: 'done' },
    { key: 'queued', label: 'Navbatda', state: started || finished ? 'done' : 'active' },
    { key: 'running', label: started && !finished ? `Ishlayapti (${runMin} daq)` : 'Ishlayapti', state: err ? 'error' : finished && d.status !== 'closed' ? 'done' : started ? 'active' : 'pending' },
    { key: 'pr', label: 'PR tayyor', state: d.pull ? 'done' : 'pending', url: d.pull?.html_url },
  ];
  let estimate: string | undefined;
  if (d.status === 'queued' || d.status === 'running') {
    const left = TYPICAL_MIN - runMin;
    estimate = d.status === 'queued' ? `Taxminan ~${TYPICAL_MIN} daq ishlaydi (navbat kutilmoqda)` : left > 0 ? `Taxminan ~${left} daq qoldi` : 'Odatdagidan uzoqroq davom etmoqda';
  }
  return { steps, elapsedMin, estimate };
}
