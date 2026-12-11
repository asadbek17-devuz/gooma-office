import type { RoleId } from '@gooma/shared';

/** Jamoadosh uchun tanlanadigan rollar (Uzbekcha nomlar). */
export const MEMBER_ROLES: [RoleId, string][] = [
  ['frontend', 'Frontend'], ['backend', 'Backend'], ['mobile', 'Mobil'], ['designer', 'Dizayn'], ['tester', 'Test'], ['server', 'DevOps'], ['deploy', 'Deploy'],
];
export const roleLabel = (r: RoleId) => MEMBER_ROLES.find(([id]) => id === r)?.[1] ?? r;
