import './team.css';
import './plan.css';
import { useCallback, useEffect, useState } from 'react';
import type { RepoInvitation } from '@gooma/shared';
import { Check, Mail, X } from 'lucide-react';
import { bridge } from './bridge';

/** Menga kelgan GitHub repo takliflari: qabul qilish (-> klonlash va ochish) yoki rad etish. */
export function Invitations({ onClose, onCloned, onCount }: { onClose: () => void; onCloned: (projectId: string) => void; onCount: (n: number) => void }) {
  const [items, setItems] = useState<RepoInvitation[]>([]); const [err, setErr] = useState(''); const [busy, setBusy] = useState<number | null>(null); const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    const r = await bridge.github?.invitations?.().catch(() => undefined);
    setLoaded(true);
    if (!r) { setErr('Takliflar faqat desktop ilovada ko‘rinadi'); return; }
    setErr(r.ok ? '' : r.error ?? 'Takliflarni olib bo‘lmadi'); setItems(r.items); onCount(r.items.length);
  }, [onCount]);
  useEffect(() => { void load(); }, [load]);
  const accept = async (i: RepoInvitation) => {
    setBusy(i.id); setErr('');
    const r = await bridge.github?.acceptInvitation?.(i.id).catch((e) => ({ ok: false, error: String(e?.message ?? e), projectId: undefined }));
    setBusy(null);
    if (r?.ok && r.projectId) { onCloned(r.projectId); return; }
    setErr(r?.error ?? 'Qabul qilib bo‘lmadi'); void load();
  };
  const decline = async (i: RepoInvitation) => { setBusy(i.id); const r = await bridge.github?.declineInvitation?.(i.id); setBusy(null); if (!r?.ok) setErr(r?.error ?? 'Rad etilmadi'); void load(); };
  return (
    <div className="modal" onClick={onClose}>
      <div className="card tpanel" role="dialog" aria-label="Takliflar" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}><Mail size={18} />Takliflar</h3>
          <button className="btn" aria-label="Yopish" onClick={onClose}><X size={16} /></button>
        </div>
        {err && <div className="msg bad">{err}{/gh/i.test(err) ? '' : ''}</div>}
        {loaded && !err && items.length === 0 && <span className="muted">Hozircha taklif yo‘q.</span>}
        {items.map((i) => (
          <div className="invrow" key={i.id}>
            <div><b className="mono">{i.repo}</b><div className="tiny muted">{i.inviter} taklif qildi</div></div>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn primary" disabled={busy === i.id} onClick={() => accept(i)}><Check size={16} />{busy === i.id ? 'Ochilmoqda…' : 'Qabul qilish'}</button>
              <button className="btn" disabled={busy === i.id} onClick={() => decline(i)}><X size={16} />Rad etish</button>
            </div>
          </div>
        ))}
        <span className="tiny muted">Qabul qilsangiz, repo ~/gooma-loyihalar/ papkasiga klonlanadi va gooma loyihasi sifatida ochiladi; umumiy reja avtomatik yuklanadi.</span>
      </div>
    </div>
  );
}
