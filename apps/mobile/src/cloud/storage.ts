import { Capacitor } from '@capacitor/core';

/** Capacitor Preferences (APK) bo'lsa o'sha, aks holda localStorage. Qiymatlar allaqachon shifrlangan (token) yoki ochiq (repo nomi). */
export interface KV { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void>; remove(k: string): Promise<void> }

export const localKV: KV = {
  async get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  async set(k, v) { localStorage.setItem(k, v); },
  async remove(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
export function memoryKV(init: Record<string, string> = {}): KV {
  const m = new Map(Object.entries(init));
  return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, remove: async (k) => { m.delete(k); } };
}

export async function defaultKV(): Promise<KV> {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Preferences')) return localKV;
  const { Preferences } = await import('@capacitor/preferences');
  return {
    async get(key) { return (await Preferences.get({ key })).value; },
    async set(key, value) { await Preferences.set({ key, value }); },
    async remove(key) { await Preferences.remove({ key }); },
  };
}

export const K_REPO = 'gooma.cloud.repo';
export const K_VAULT = 'gooma.cloud.vault';
export const K_REPOS = 'gooma.cloud.repos';
export const K_LAST = 'gooma.cloud.last';
export const K_MODEL = 'gooma.cloud.model';
