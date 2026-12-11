import './plan.css';
import { useEffect, useRef, useState } from 'react';
import type { GhUserHit, RoleId } from '@gooma/shared';
import { Search, UserPlus } from 'lucide-react';
import { bridge } from './bridge';
import { MEMBER_ROLES } from './memberRoles';

/** "Jamoadosh qo‘shish": GitHub'dan qidirish -> rol -> collaborator sifatida taklif. gh kirgan bo‘lishi shart. */
export function AddMember({ projectId, enabled, onDone }: { projectId: string; enabled: boolean; onDone: () => void }) {
  const [q, setQ] = useState(''); const [hits, setHits] = useState<GhUserHit[]>([]); const [pick, setPick] = useState<GhUserHit | null>(null);
  const [role, setRole] = useState<RoleId>('frontend'); const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const v = q.trim().replace(/^@/, '');
    if (v.length < 2 || !bridge.github?.searchUsers) { setHits([]); return; }
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const r = await bridge.github!.searchUsers!(v).catch(() => ({ ok: false, error: 'Qidirib bo‘lmadi', items: [] as GhUserHit[] }));
      if (n !== seq.current) return;
      setHits(r.items); setMsg(r.ok ? null : { ok: false, text: r.error ?? 'Qidirib bo‘lmadi' });
    }, 350);
    return () => clearTimeout(t);
  }, [q]);
  const invite = async () => {
    const login = pick?.login ?? q.trim().replace(/^@/, ''); if (!login) return;
    setBusy(true); setMsg(null);
    const r = await bridge.github?.invite?.(projectId, login, [role]).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
    setBusy(false);
    if (r?.ok) { setMsg({ ok: true, text: `${login} taklif qilindi — GitHub’da qabul qilgach jamoaga qo‘shiladi` }); setQ(''); setPick(null); setHits([]); onDone(); }
    else setMsg({ ok: false, text: r?.error ?? 'Taklif yuborilmadi' });
  };
  if (!bridge.github?.searchUsers) return <span className="tiny muted">Jamoadosh qo‘shish faqat desktop ilovada ishlaydi.</span>;
  return (
    <div className="addmem">
      <b style={{ display: 'flex', gap: 8, alignItems: 'center' }}><UserPlus size={16} />Jamoadosh qo‘shish</b>
      {!enabled && <span className="tiny muted">Avval yuqorida GitHub repo’ni ulang. Qidirish uchun terminalda <span className="mono">gh auth login</span> bajarilgan bo‘lishi kerak.</span>}
      <label style={{ position: 'relative' }}><span className="tiny muted">GitHub foydalanuvchisini qidiring</span>
        <div className="row" style={{ gap: 6 }}><Search size={16} /><input className="mono" style={{ flex: 1 }} value={q} onChange={(e) => { setQ(e.target.value); setPick(null); }} placeholder="login yozing…" /></div></label>
      {hits.length > 0 && <div className="hits">{hits.map((h) => (
        <button key={h.login} type="button" className={'hit' + (pick?.login === h.login ? ' on' : '')} onClick={() => { setPick(h); setQ(h.login); setHits([h]); }}>
          {h.avatar && <img src={h.avatar} alt="" />}<span className="mono">{h.login}</span>{h.name && <span className="tiny muted">{h.name}</span>}
        </button>))}</div>}
      <div className="row" style={{ gap: 8 }}>
        <select className="ownsel" aria-label="Rol" value={role} onChange={(e) => setRole(e.target.value as RoleId)}>{MEMBER_ROLES.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
        <button className="btn primary" disabled={!enabled || busy || !(pick || q.trim().length >= 2)} onClick={invite}>{busy ? 'Yuborilmoqda…' : 'Taklif yuborish'}</button>
      </div>
      {msg && <div className={'msg ' + (msg.ok ? 'ok' : 'bad')}>{msg.text}</div>}
    </div>
  );
}
