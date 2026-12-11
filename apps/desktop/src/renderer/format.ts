export function fmtMin(m: number): string {
  const n = Math.max(0, Math.round(m));
  if (n < 60) return `${n} daq`;
  const h = Math.floor(n / 60), r = n % 60;
  return r ? `${h} soat ${r} daq` : `${h} soat`;
}
export const PHASES = [
  ['planning', 'Rejalash'], ['architecture', 'Arxitektura'], ['awaiting_approval', 'Tasdiqlash'], ['building', 'Qurish'], ['testing', 'Test'], ['done', 'Tayyor'],
] as const;
