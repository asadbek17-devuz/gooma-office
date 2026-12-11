// Ofis (kompyuterga ulanish) va Bulut bo'limlari orasidagi yengil umumiy holat: kompyuter onlayn bo'lsa, vazifani to'g'ridan-to'g'ri unga yuborish mumkin.
import { useSyncExternalStore } from 'react';

export interface DesktopTarget { cid: string; host: string; projects: { id: string; name: string; path?: string }[]; send(projectId: string, text: string): boolean }
let targets: DesktopTarget[] = []; const subs = new Set<() => void>();
export const setDesktopTargets = (t: DesktopTarget[]) => { targets = t; subs.forEach((f) => f()); };
export const useDesktopTargets = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => targets);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Repo nomiga mos loyiha (nom yoki papka nomi bo'yicha). */
export function matchProject(repo: string, t: DesktopTarget): string | undefined {
  const r = norm(repo.split('/').pop() ?? repo);
  return t.projects.find((p) => norm(p.name) === r || (p.path && norm(p.path.split(/[\\/]/).pop() ?? '') === r))?.id;
}
