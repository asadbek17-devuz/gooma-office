import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { AdminOverview, AdminProjectRow, AdminUserRow, AuditEntry, DeviceInfo, LoginEvent } from '@gooma/shared';
import { passwordProblems } from '@gooma/shared';
import { ArrowLeft, ShieldCheck, Users, Smartphone, AlertTriangle, CircleCheck, X, Trash2, LayoutDashboard, FolderKanban, History } from 'lucide-react';
import { adminApi, bridge } from '../bridge';
import { Checklist, PasswordInput, UserMenu } from '../auth';
import { Logo } from '../Logo';
import { ActivityView, DevicesView, Overview, ProjectsView, UsersView } from '../admin/Views';
import { UserDrawer } from '../admin/Drawer';
import '../admin/admin.css';

export { relTime, deviceName } from '../admin/util';

type Tab = 'overview' | 'users' | 'projects' | 'activity' | 'devices';
const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: 'overview', label: 'Umumiy ko‘rinish', icon: LayoutDashboard }, { id: 'users', label: 'Foydalanuvchilar', icon: Users },
  { id: 'projects', label: 'Loyihalar', icon: FolderKanban }, { id: 'activity', label: 'Faollik', icon: History }, { id: 'devices', label: 'Qurilmalar', icon: Smartphone },
];
type Act = { kind: 'reset' | 'delete'; user: AdminUserRow } | null;

export function Admin({ onBack }: { onBack: () => void }) {
  const api = adminApi;
  const [tab, setTab] = useState<Tab>('overview');
  const [dbLabel, setDbLabel] = useState('');
  useEffect(() => { void bridge.dbInfo?.().then((d) => setDbLabel(d.label), () => {}); }, []);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [events, setEvents] = useState<LoginEvent[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [projects, setProjects] = useState<AdminProjectRow[]>([]);
  const [ov, setOv] = useState<AdminOverview | null>(null);
  const [err, setErr] = useState('');
  const [act, setAct] = useState<Act>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    if (!api) return;
    try {
      const [u, e, d, o, p, a] = await Promise.all([api.listUsers(), api.loginHistory(100), api.devices(), api.overview(), api.projects(), api.audit(100)]);
      setUsers(u); setEvents(e); setDevices(d); setOv(o); setProjects(p); setAudit(a); setErr(''); setTick((t) => t + 1);
    } catch (x) { setErr(String((x as Error).message ?? x)); }
  }, [api]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 10000); return () => clearInterval(t); }, [load]);

  const run = async (f: () => Promise<{ ok: boolean; error?: string } | void>) => {
    try { const r = await f(); if (r && !r.ok) setErr(r.error ?? 'Xatolik'); else setErr(''); } catch (x) { setErr(String((x as Error).message ?? x)); }
    void load();
  };

  if (!api) return <div className="page"><div className="wrap"><button className="btn" onClick={onBack}><ArrowLeft size={16} />Orqaga</button><div className="empty"><h2>Boshqaruv paneli mavjud emas</h2></div></div></div>;
  const selUser = users.find((u) => u.id === sel) ?? null;

  return (
    <div className="page adminpage">
      <div className="adwrap">
        <header className="top">
          <Logo size={30} />
          <div className="row"><button className="btn" onClick={onBack}><ArrowLeft size={16} />Orqaga</button><UserMenu /></div>
        </header>
        <div className="hero"><div><div className="eyebrow">Administrator</div><h1><ShieldCheck size={26} style={{ verticalAlign: -3, marginRight: 8, color: 'var(--orange-2)' }} />Boshqaruv paneli</h1>
          <p>Bu panel faqat shu kompyuterdagi gooma foydalanuvchilarini ko‘rsatadi{dbLabel && <> · Baza: {dbLabel}</>}</p></div></div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="adlayout">
          <nav className="adnav" aria-label="Bo‘limlar">{TABS.map((t) => (
            <button key={t.id} className={'navbtn ' + (tab === t.id ? 'on' : '')} onClick={() => setTab(t.id)}><t.icon size={18} />{t.label}</button>))}
            <div className="tiny muted navnote">Parollar hech qachon ko‘rinmaydi. Ma’lumotlar har 10 soniyada yangilanadi.</div>
          </nav>
          <main className="admain">
            {tab === 'overview' && <Overview o={ov} onUser={(id) => { setTab('users'); setSel(id); }} />}
            {tab === 'users' && <UsersView users={users} onOpen={(u) => setSel(u.id)} />}
            {tab === 'projects' && <ProjectsView projects={projects} users={users} />}
            {tab === 'activity' && <ActivityView events={events} audit={audit} />}
            {tab === 'devices' && <DevicesView devices={devices} kick={(id) => run(() => api.kickDevice(id))} />}
          </main>
        </div>
      </div>
      {selUser && <UserDrawer user={selUser} tick={tick} run={run} onClose={() => setSel(null)} onReset={() => setAct({ kind: 'reset', user: selUser })} onDelete={() => setAct({ kind: 'delete', user: selUser })} />}
      {act?.kind === 'reset' && <ResetModal user={act.user} onClose={() => setAct(null)} onDone={() => { setAct(null); void load(); }} />}
      {act?.kind === 'delete' && <DeleteModal user={act.user} onClose={() => setAct(null)} onDone={() => { setAct(null); setSel(null); void load(); }} />}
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
