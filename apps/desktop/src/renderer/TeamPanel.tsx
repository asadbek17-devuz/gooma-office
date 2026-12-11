import './team.css';
import { useEffect, useState } from 'react';
import { DEFAULT_SYNC, type InviteState, type Project, type RoleId, type SyncSettings, type TeamMember } from '@gooma/shared';
import './plan.css';
import { AddMember } from './AddMember';
import { MEMBER_ROLES } from './memberRoles';
import { GitBranch, Plus, RefreshCw, Trash2, Upload, X, Check } from 'lucide-react';
import { bridge } from './bridge';
import type { OfficeState } from './state';
import { ago } from './SyncPill';

/** Loyiha sozlamalari: "Jamoa (GitHub)". Tokenlar saqlanmaydi — mavjud git/gh kirish ma'lumotlari ishlatiladi. */
export function TeamPanel({ project, state, onClose }: { project: Project; state: OfficeState; onClose: () => void }) {
  const pid = project.id;
  const st = state.team; const sync = state.sync ?? st?.status ?? null;
  const s: SyncSettings = st?.settings ?? DEFAULT_SYNC;
  const [url, setUrl] = useState(s.remoteUrl ?? '');
  const [branch, setBranch] = useState(s.branch);
  const [meName, setMeName] = useState(s.me?.name ?? ''); const [meGh, setMeGh] = useState(s.me?.github ?? '');
  const [interval, setIv] = useState(String(s.intervalMin));
  const [members, setMembers] = useState<TeamMember[]>(st?.team.members ?? []);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [inv, setInv] = useState<Record<string, InviteState>>({}); const [invErr, setInvErr] = useState('');
  const loadInv = () => { if (!bridge.github?.inviteStatus) return; void bridge.github.inviteStatus(pid).then((r) => { setInv(r.status ?? {}); setInvErr(r.ok ? '' : r.error ?? ''); }).catch(() => {}); };
  useEffect(() => { void bridge.send({ type: 'team.load', projectId: pid }); }, [pid]);
  const loaded = !!st;
  useEffect(() => {
    if (!st) return;
    setUrl(st.settings.remoteUrl ?? ''); setBranch(st.settings.branch); setIv(String(st.settings.intervalMin));
    setMeName(st.settings.me?.name ?? ''); setMeGh(st.settings.me?.github ?? ''); setMembers(st.team.members);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  const cfg = (settings: Partial<SyncSettings>) => bridge.send({ type: 'sync.configure', projectId: pid, settings });
  const me = (): TeamMember | undefined => (meGh.trim() ? { name: meName.trim() || meGh.trim(), github: meGh.trim().replace(/^@/, '') } : undefined);
  const connect = async () => {
    setBusy(true); setMsg(null);
    try {
      const u = url.trim();
      if (u) {
        const r = await bridge.github?.verify(u);
        if (!r?.ok) { setMsg({ ok: false, text: r?.error ?? 'Tekshirib bo‘lmadi' }); setBusy(false); return; }
        setMsg({ ok: true, text: r.branches?.length ? `Ulandi. Branchlar: ${r.branches.slice(0, 5).join(', ')}` : 'Ulandi (repo hozircha bo‘sh)' });
      }
      await cfg({ remoteUrl: u, branch: branch.trim() || 'main', intervalMin: Math.max(0, Number(interval) || 0), me: me() });
      if (!u) setMsg({ ok: true, text: 'GitHub uzildi' });
    } catch (e) { setMsg({ ok: false, text: String((e as Error).message ?? e) }); }
    setBusy(false);
  };
  const detect = async () => {
    const id = await bridge.github?.identity().catch(() => null);
    if (id) { setMeName(id.name); setMeGh(id.github); } else setMsg({ ok: false, text: 'git config / gh orqali aniqlanmadi — qo‘lda yozing' });
  };
  const saveMembers = (m: TeamMember[]) => { setMembers(m); void bridge.send({ type: 'team.setMembers', projectId: pid, members: m.filter((x) => x.github.trim()) }); };
  const connected = !!s.remoteUrl;
  const isOwner = st?.plan?.isOwner ?? true;
  useEffect(() => { if (connected) loadInv(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [connected, st?.team.members.length]);

  return (
    <div className="modal" onClick={onClose}>
      <div className="card tpanel" role="dialog" aria-label="Jamoa (GitHub)" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}><GitBranch size={18} />Jamoa (GitHub)</h3>
          <button className="btn" aria-label="Yopish" onClick={onClose}><X size={16} /></button>
        </div>
        <ol className="help">
          <li>1) GitHub’da repo yarating</li>
          <li>2) Shu yerga havolani qo‘ying</li>
          <li>3) Jamoadoshingiz gooma’da “GitHub’dan ochish” qiladi</li>
        </ol>
        <label>Repo havolasi (https yoki ssh)<input className="mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/kim/repo.git yoki git@github.com:kim/repo.git" /></label>
        <div className="two">
          <label>Branch<input className="mono" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="main" /></label>
          <label>Avto-sinxronlash (daqiqa, 0 = o‘chiq)<input type="number" min={0} max={1440} value={interval} onChange={(e) => setIv(e.target.value)} /></label>
        </div>
        <div className="two">
          <label>Ismingiz<input value={meName} onChange={(e) => setMeName(e.target.value)} placeholder="Ali" /></label>
          <label>GitHub login<input className="mono" value={meGh} onChange={(e) => setMeGh(e.target.value)} placeholder="ali" /></label>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn primary" disabled={busy} onClick={connect}>{busy ? 'Tekshirilmoqda…' : url.trim() ? 'Ulash va tekshirish' : 'Saqlash'}</button>
          <button className="btn" onClick={detect}>Avto-aniqlash (git/gh)</button>
        </div>
        {msg && <div className={'msg ' + (msg.ok ? 'ok' : 'bad')}>{msg.text}</div>}

        {connected && <>
          <h4>Sinxronlash</h4>
          <label className="chk"><input type="checkbox" checked={s.autoPush} onChange={(e) => void cfg({ autoPush: e.target.checked })} />Avtomatik push (o‘chiq bo‘lsa, “Push qilish” tugmasi chiqadi)</label>
          <label className="chk"><input type="checkbox" checked={s.runUnassigned} onChange={(e) => void cfg({ runUnassigned: e.target.checked })} />Belgilanmaganlarni ham bajarish</label>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn" disabled={sync?.state === 'syncing'} onClick={() => void bridge.send({ type: 'sync.now', projectId: pid })}><RefreshCw size={16} />Sinxronlash</button>
            {!s.autoPush && <button className="btn" disabled={sync?.state === 'syncing' || !(sync?.ahead)} onClick={() => void bridge.send({ type: 'sync.push', projectId: pid })}><Upload size={16} />Push qilish{sync?.ahead ? ` (${sync.ahead})` : ''}</button>}
            <span className="tiny muted">Oxirgi: {ago(sync?.lastSyncAt)} · ↑{sync?.ahead ?? 0} ↓{sync?.behind ?? 0}</span>
          </div>
          {sync?.error && <div className="msg bad">{sync.error}</div>}
        </>}

        <h4>A’zolar</h4>
        {!isOwner && <span className="tiny muted">Faqat loyiha egasi ({st?.team.owner}) a’zolarni o‘zgartira oladi.</span>}
        {members.map((m, i) => {
          const state = inv[m.github.toLowerCase()];
          return (
            <div className="mem2" key={i}>
              <input value={m.name} placeholder="Ism" disabled={!isOwner} onChange={(e) => setMembers(members.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} onBlur={() => saveMembers(members)} />
              <input className="mono" value={m.github} placeholder="github" disabled={!isOwner} onChange={(e) => setMembers(members.map((x, j) => (j === i ? { ...x, github: e.target.value } : x)))} onBlur={() => saveMembers(members)} />
              <select className="ownsel" aria-label="Rol" disabled={!isOwner} value={m.roles?.[0] ?? ''} onChange={(e) => saveMembers(members.map((x, j) => (j === i ? { ...x, roles: e.target.value ? [e.target.value as RoleId] : undefined } : x)))}>
                <option value="">Rol yo‘q</option>{MEMBER_ROLES.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
              </select>
              {state && state !== 'unknown' ? <span className={'invst ' + state}>{state === 'pending' ? 'Kutilmoqda' : 'Qabul qilgan'}</span> : <span />}
              <button className="btn" aria-label="O‘chirish" disabled={!isOwner} onClick={() => saveMembers(members.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
            </div>
          );
        })}
        {isOwner && <div className="row" style={{ gap: 8 }}>
          {s.me && !members.some((m) => m.github.toLowerCase() === s.me!.github.toLowerCase()) && <button className="btn" onClick={() => saveMembers([...members, s.me!])}><Check size={16} />O‘zimni qo‘shish</button>}
          <button className="btn" onClick={() => setMembers([...members, { name: '', github: '' }])}><Plus size={16} />Qo‘lda qo‘shish</button>
        </div>}
        {invErr && <span className="tiny muted">Taklif holati: {invErr}</span>}
        {isOwner && <AddMember projectId={pid} enabled={connected} onDone={() => setTimeout(loadInv, 800)} />}
        <span className="tiny muted">Modul egalari jadvaldagi “Egasi” ustunida tanlanadi. Hammasi docs/gooma/team.json faylida saqlanadi.</span>
      </div>
    </div>
  );
}
