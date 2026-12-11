import './team.css';
import { useEffect, useState } from 'react';
import { GitBranch, FolderOpen, X } from 'lucide-react';
import { bridge } from './bridge';

const slugOf = (u: string) => u.trim().replace(/\/+$/, '').replace(/\.git$/, '').split(/[/:]/).pop() ?? '';

/** Projects ekrani: "GitHub'dan ochish" — repo'ni klonlab gooma loyihasini yaratadi (docs/gooma/team.json bo'lsa o'qiladi). */
export function GithubClone({ onClose, onDone }: { onClose: () => void; onDone: (projectId: string) => void }) {
  const [url, setUrl] = useState(''); const [dest, setDest] = useState(''); const [edited, setEdited] = useState(false);
  const [home, setHome] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { void window.gooma?.os?.homeDir().then((h) => setHome(h)).catch(() => {}); }, []);
  const onUrl = (v: string) => { setUrl(v); if (!edited) { const n = slugOf(v); setDest(n && home ? `${home}/gooma-loyihalar/${n}` : ''); } };
  const pick = async () => { const p = (await window.gooma?.os?.pickFolder()) ?? null; if (p) { setDest(`${p}/${slugOf(url)}`.replace(/\/$/, '')); setEdited(true); } };
  const go = async () => {
    setBusy(true); setErr('');
    try {
      const r = await bridge.github?.clone(url.trim(), dest.trim(), slugOf(url));
      if (r?.ok && r.projectId) { onDone(r.projectId); return; }
      setErr(r?.error ?? 'Klonlab bo‘lmadi');
    } catch (e) { setErr(String((e as Error).message ?? e)); }
    setBusy(false);
  };
  return (
    <div className="modal" onClick={onClose}>
      <div className="card tpanel" role="dialog" aria-label="GitHub’dan ochish" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}><GitBranch size={18} />GitHub’dan ochish</h3>
          <button className="btn" aria-label="Yopish" onClick={onClose}><X size={16} /></button>
        </div>
        <label>Repo havolasi<input className="mono" value={url} onChange={(e) => onUrl(e.target.value)} placeholder="https://github.com/kim/repo.git" /></label>
        <label>Papka<div className="pathrow"><input className="mono" value={dest} onChange={(e) => { setDest(e.target.value); setEdited(true); }} placeholder="Klon qilinadigan papka" /><button type="button" className="btn" onClick={pick}><FolderOpen size={16} />Tanlash</button></div></label>
        <span className="tiny muted">Mavjud git/gh kirish ma’lumotlaringiz ishlatiladi. Repoda docs/gooma/team.json bo‘lsa, jamoa avtomatik yuklanadi.</span>
        {err && <div className="msg bad">{err}</div>}
        <div className="row"><button className="btn primary" disabled={busy || !url.trim() || !dest.trim()} onClick={go}>{busy ? 'Klonlanmoqda…' : 'Klonlash va ochish'}</button></div>
      </div>
    </div>
  );
}
