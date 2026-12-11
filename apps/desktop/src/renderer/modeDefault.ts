import { parseModelMode, type SaverMode } from '@gooma/shared';

const KEY = 'gooma.defaultModelMode';
/** Global standart model rejimi (yangi loyihalar uchun). */
export function getDefaultMode(): SaverMode { try { return parseModelMode(localStorage.getItem(KEY)); } catch { return 'balanced'; } }
export function setDefaultMode(m: SaverMode) { try { localStorage.setItem(KEY, m); } catch { /* ignore */ } }
