import type { GoomaBridge } from '@gooma/shared';
declare global {
  interface Window { gooma?: GoomaBridge }
}
export {};
