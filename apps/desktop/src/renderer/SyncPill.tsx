import { RefreshCw, CloudOff, AlertTriangle, ArrowUp, ArrowDown } from 'lucide-react';
import type { SyncStatus } from '@gooma/shared';

export function ago(iso?: string): string {
  if (!iso) return 'hali yo‘q';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 45) return 'hozir';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} daq oldin`;
  if (s < 86400) return `${Math.round(s / 3600)} soat oldin`;
  return `${Math.round(s / 86400)} kun oldin`;
}

/** Sarlavhadagi kichik sinxronlash holati; faqat GitHub ulangan bo'lsa ko'rinadi. */
export function SyncPill({ sync, onClick }: { sync: SyncStatus | null; onClick: () => void }) {
  if (!sync || sync.state === 'off') return null;
  const cls = sync.state === 'error' ? ' err' : sync.state === 'conflict' ? ' conf' : '';
  const Icon = sync.state === 'syncing' ? RefreshCw : sync.state === 'error' ? CloudOff : sync.state === 'conflict' ? AlertTriangle : RefreshCw;
  const label = sync.state === 'syncing' ? 'Sinxronlanmoqda…' : sync.state === 'error' ? 'Sinxron xato' : sync.state === 'conflict' ? 'Ziddiyat' : `Sinxron: ${ago(sync.lastSyncAt)}`;
  return (
    <button className={'ppill syncpill' + cls} onClick={onClick} title={sync.error ?? 'GitHub bilan sinxronlash'}>
      <Icon size={16} className={sync.state === 'syncing' ? 'spin' : ''} /><span>{label}</span>
      {sync.ahead > 0 && <span className="tiny ih"><ArrowUp size={12} />{sync.ahead}</span>}
      {sync.behind > 0 && <span className="tiny ih"><ArrowDown size={12} />{sync.behind}</span>}
    </button>
  );
}

/** Terminal pastki qatori uchun qisqa matn. */
export function syncFoot(sync: SyncStatus | null): string | null {
  if (!sync || sync.state === 'off') return null;
  if (sync.state === 'syncing') return 'Sinxron…';
  if (sync.state === 'error') return 'Sinxron xato';
  if (sync.state === 'conflict') return 'Sinxron ziddiyat';
  return `Sinxron ${ago(sync.lastSyncAt)}${sync.ahead ? ` ↑${sync.ahead}` : ''}${sync.behind ? ` ↓${sync.behind}` : ''}`;
}
