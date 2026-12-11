import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { AdminUserRow, DeviceInfo, LoginEvent } from '@gooma/shared';
import { passwordProblems } from '@gooma/shared';
import { ArrowLeft, ShieldCheck, Users, Wifi, Smartphone, AlertTriangle, MoreHorizontal, Unlock, Ban, CircleCheck, UserCog, KeyRound, Trash2, Info, X, Plug } from 'lucide-react';
import { adminApi } from '../bridge';
import { Checklist, PasswordInput, UserMenu } from '../auth';
import { Logo } from '../Logo';

export function relTime(iso?: string): string {
  if (!iso) return 'hali kirmagan';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 45) return 'hozir';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} daqiqa oldin`;
  if (s < 86400) return `${Math.round(s / 3600)} soat oldin`;
  return `${Math.round(s / 86400)} kun oldin`;
}
const clock = (iso: string) => new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

export function deviceName(ua: string): string {
  if (!ua) return 'Noma‘lum qurilma';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ') || 'Noma‘lum qurilma';
}

const REASON: Record<string, string> = {
  ok: 'Muvaffaqiyatli', wrong_password: 'Parol noto‘g‘ri', locked: 'Juda ko‘p urinish — bloklangan',
  disabled: 'Hisob o‘chirilgan', unknown_user: 'Bunday login yo‘q',
};

type Act = { kind: 'reset' | 'delete'; user: AdminUserRow } | null;

export function Admin({ onBack }: { onBack: () => void }) {
  const api = adminApi;
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [events, setEvents] = useState<LoginEvent[]>([]);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [err, setErr] = useState('');
  const [menu, setMenu] = useState<string | null>(null);
  const [act, setAct] = useState<Act>(null);

  const load = useCallback(async () => {
    if (!api) return;
    try {
      const [u, e, d] = await Promise.all([api.listUsers(), api.loginHistory(100), api.devices()]);
      setUsers(u); setEvents(e); setDevices(d); setErr('');
    } catch (x) { setErr(String((x as Error).message ?? x)); }
  }, [api]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 5000); return () => clearInterval(t); }, [load]);

  const run = async (f: () => Promise<{ ok: boolean; error?: string } | void>) => {
    setMenu(null);
    try { const r = await f(); if (r && !r.ok) setErr(r.error ?? 'Xatolik'); else setErr(''); } catch (x) { setErr(String((x as Error).message ?? x)); }
    void load();
  };

  const today = new Date().toDateString();
  const failsToday = events.filter((e) => !e.ok && new Date(e.at).toDateString() === today).length;
  const lockedNow = (u: AdminUserRow) => !!u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now();
  const state = (u: AdminUserRow) => u.disabled ? ['off', 'O‘chirilgan'] : lockedNow(u) ? ['paused', 'Bloklangan'] : u.online ? ['running', 'Onlayn'] : ['idle', 'Faol'];

  if (!api) return <div className="page"><div className="wrap"><button className="btn" onClick={onBack}><ArrowLeft size={16} />Orqaga</button><div className="empty"><h2>Boshqaruv paneli mavjud emas</h2></div></div></div>;

  return (
    <div className="page" onClick={() => setMenu(null)}>
      <div className="wrap">
        <header className="top">
          <Logo size={30} />
          <div className="row"><button className="btn" onClick={onBack}><ArrowLeft size={16} />Orqaga</button><UserMenu /></div>
        </header>
        <div className="hero"><div><div className="eyebrow">Administrator</div><h1><ShieldCheck size={26} style={{ verticalAlign: -3, marginRight: 8, color: 'var(--orange-2)' }} />Boshqaruv paneli</h1>
          <p>Foydalanuvchilar, ulangan telefonlar va kirishlar tarixi.</p></div></div>
        <div className="cards sumstrip">
          <div className="card sum"><span className="tiny muted ih"><Users size={14} />Foydalanuvchilar</span><b>{users.length}</b></div>
          <div className="card sum"><span className="tiny muted ih"><Wifi size={14} />Hozir onlayn</span><b>{users.filter((u) => u.online).length}</b></div>
          <div className="card sum"><span className="tiny muted ih"><Smartphone size={14} />Ulangan telefonlar</span><b>{devices.length}</b></div>
          <div className="card sum"><span className="tiny muted ih"><AlertTriangle size={14} />Bugungi muvaffaqiyatsiz urinishlar</span><b>{failsToday}</b></div>
        </div>
        <div className="infonote tiny"><Info size={16} />Parollar hech qachon ko‘rinmaydi: ular faqat bir tomonlama xesh ko‘rinishida saqlanadi.</div>
        {err && <div className="err" role="alert">{err}</div>}

        <section className="adsec"><h3>Foydalanuvchilar</h3>
          <div className="card tblwrap"><table className="tbl">
            <thead><tr><th>Foydalanuvchi</th><th>Rol</th><th>Holat</th><th>Oxirgi kirish</th><th className="num">Loyihalar</th><th /></tr></thead>
            <tbody>{users.map((u) => { const [cls, label] = state(u); return (
              <tr key={u.id}>
                <td><div className="ucell"><span className="avatar sm">{u.displayName.charAt(0).toUpperCase()}</span><div><b>{u.displayName}</b><div className="tiny muted">@{u.username}</div></div></div></td>
                <td><span className={'pill ' + (u.isAdmin ? 'paused' : '')}>{u.isAdmin ? 'Admin' : 'Foydalanuvchi'}</span></td>
                <td><span className={'pill ' + (cls === 'running' ? 'running' : cls === 'paused' ? 'paused' : cls === 'off' ? 'offp' : '')}>{label}</span></td>
                <td className="tiny muted">{relTime(u.lastLoginAt)}</td>
                <td className="num">{u.projectCount}</td>
                <td className="actcell" onClick={(e) => e.stopPropagation()}>
                  <button className="btn" aria-label="Amallar" onClick={() => setMenu(menu === u.id ? null : u.id)}><MoreHorizontal size={16} /></button>
                  {menu === u.id && <div className="cfgpop amenu">
                    {lockedNow(u) && <button className="btn wide" onClick={() => run(() => api.unlock(u.id))}><Unlock size={16} />Blokdan chiqarish</button>}
                    {!u.online && <button className="btn wide" onClick={() => run(() => api.setDisabled(u.id, !u.disabled))}>{u.disabled ? <><CircleCheck size={16} />Yoqish</> : <><Ban size={16} />O‘chirish</>}</button>}
                    <button className="btn wide" onClick={() => run(() => api.setAdmin(u.id, !u.isAdmin))}><UserCog size={16} />{u.isAdmin ? 'Adminlikni olib tashlash' : 'Admin qilish'}</button>
                    <button className="btn wide" onClick={() => { setMenu(null); setAct({ kind: 'reset', user: u }); }}><KeyRound size={16} />Parolni tiklash</button>
                    {!u.online && <button className="btn wide danger" onClick={() => { setMenu(null); setAct({ kind: 'delete', user: u }); }}><Trash2 size={16} />Foydalanuvchini o‘chirish</button>}
                  </div>}
                </td>
              </tr>); })}</tbody>
          </table></div>
        </section>

        <section className="adsec"><h3>Ulangan qurilmalar</h3>
          <div className="card tblwrap"><table className="tbl">
            <thead><tr><th>IP</th><th>Qurilma</th><th>Ulangan vaqti</th><th /></tr></thead>
            <tbody>{devices.length === 0 && <tr><td colSpan={4} className="muted tiny">Hozir ulangan telefon yo‘q</td></tr>}
              {devices.map((d) => <tr key={d.id}>
                <td className="mono tiny">{d.ip.replace(/^::ffff:/, '')}</td><td>{deviceName(d.userAgent)}</td><td className="tiny muted">{relTime(d.connectedAt)}</td>
                <td className="actcell"><button className="btn" onClick={() => run(() => api.kickDevice(d.id))}><Plug size={16} />Uzish</button></td>
              </tr>)}</tbody>
          </table></div>
        </section>

        <section className="adsec"><h3>Kirishlar tarixi</h3>
          <div className="card tblwrap"><table className="tbl">
            <thead><tr><th>Vaqt</th><th>Login</th><th>Natija</th><th>Sabab</th></tr></thead>
            <tbody>{events.length === 0 && <tr><td colSpan={4} className="muted tiny">Hozircha yozuv yo‘q</td></tr>}
              {events.map((e) => <tr key={e.id}>
                <td className="tiny muted">{clock(e.at)}</td><td className="mono tiny">{e.username}{e.source === 'unlock' ? ' (qulf)' : ''}</td>
                <td><span className={'pill ' + (e.ok ? 'running' : 'offp')}>{e.ok ? 'Muvaffaqiyatli' : 'Rad etildi'}</span></td>
                <td className="tiny muted">{REASON[e.reason ?? ''] ?? e.reason ?? ''}</td>
              </tr>)}</tbody>
          </table></div>
        </section>
      </div>
      {act?.kind === 'reset' && <ResetModal user={act.user} onClose={() => setAct(null)} onDone={() => { setAct(null); void load(); }} />}
      {act?.kind === 'delete' && <DeleteModal user={act.user} onClose={() => setAct(null)} onDone={() => { setAct(null); void load(); }} />}
    </div>
  );
}

function ResetModal({ user, onClose, onDone }: { user: AdminUserRow; onClose: () => void; onDone: () => void }) {
  const [pw, setPw] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [ok, setOk] = useState(false);
  const valid = passwordProblems(pw).length === 0;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!valid || busy || !adminApi) return;
    setBusy(true); setErr('');
    const r = await adminApi.resetPassword(user.id, pw).catch((x: Error) => ({ ok: false, error: x.message }));
    setBusy(false);
    if (r.ok) setOk(true); else setErr(r.error ?? 'Xatolik');
  };
  return (
    <div className="modal" onClick={onClose}>
      <form className="card" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Parolni tiklash: @{user.username}</h3>
          <button type="button" className="btn" aria-label="Yopish" onClick={onClose}><X size={16} /></button></div>
        {ok ? <><div className="status ok"><CircleCheck size={22} />Yangi parol o‘rnatildi</div><button type="button" className="btn primary wide" onClick={onDone}>Yopish</button></> : <>
          <div className="warnbox tiny"><AlertTriangle size={18} /><span><b>Diqqat:</b> parolni tiklash yangi shifrlash kaliti yaratadi. Bu foydalanuvchining oldingi shifrlangan ma’lumotlari (promptlar, hisobotlar, loglar va h.k.) <b>qayta o‘qib bo‘lmaydigan</b> bo‘ladi. Foydalanuvchi o‘z parolini eslasa, uni “Parolni o‘zgartirish” orqali yangilash ma’qul.</span></div>
          <PasswordInput label="Yangi parol" value={pw} onChange={setPw} autoComplete="new-password" autoFocus />
          <Checklist pw={pw} />
          {err && <div className="err" role="alert">{err}</div>}
          <button className="btn primary wide" type="submit" disabled={!valid || busy}>Tiklash va eski ma’lumotlarni o‘chirish</button>
        </>}
      </form>
    </div>
  );
}

function DeleteModal({ user, onClose, onDone }: { user: AdminUserRow; onClose: () => void; onDone: () => void }) {
  const [t, setT] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (t !== user.username || busy || !adminApi) return;
    setBusy(true); setErr('');
    const r = await adminApi.deleteUser(user.id).catch((x: Error) => ({ ok: false, error: x.message }));
    setBusy(false);
    if (r.ok) onDone(); else setErr(r.error ?? 'Xatolik');
  };
  return (
    <div className="modal" onClick={onClose}>
      <form className="card" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Foydalanuvchini o‘chirish</h3>
          <button type="button" className="btn" aria-label="Yopish" onClick={onClose}><X size={16} /></button></div>
        <div className="warnbox tiny"><AlertTriangle size={18} /><span>@{user.username} hisobi butunlay o‘chiriladi. Bu amalni qaytarib bo‘lmaydi. Tasdiqlash uchun loginni yozing.</span></div>
        <label>Login<input value={t} autoFocus onChange={(e) => setT(e.target.value)} placeholder={user.username} /></label>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn primary wide" type="submit" disabled={t !== user.username || busy}><Trash2 size={16} />O‘chirish</button>
      </form>
    </div>
  );
}
