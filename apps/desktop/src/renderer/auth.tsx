import { createContext, useContext, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { MODEL_MODE_TITLES, passwordProblems, PASSWORD_MIN_LENGTH } from '@gooma/shared';
import type { UserPublic } from '@gooma/shared';
import { ShieldCheck, Check, X, Eye, EyeOff, LogOut, Lock, KeyRound, UserRound } from 'lucide-react';
import { users } from './bridge';
import { Logo } from './Logo';
import { getDefaultMode, setDefaultMode } from './modeDefault';

export const UserCtx = createContext<{ user: UserPublic; lock: () => void; logout: () => void; openAdmin?: () => void } | null>(null);

function strength(pw: string): number {
  let s = 0;
  if (pw.length >= PASSWORD_MIN_LENGTH) s++;
  if (pw.length >= 14) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  return pw ? Math.max(1, s) : 0;
}

export function PasswordInput({ value, onChange, label, autoComplete, autoFocus }: { value: string; onChange: (v: string) => void; label: string; autoComplete: string; autoFocus?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <label className="fld"><span>{label}</span>
      <div className="pwrow">
        <input type={show ? 'text' : 'password'} value={value} autoComplete={autoComplete} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="eye" aria-label={show ? 'Parolni yashirish' : 'Parolni ko‘rsatish'} onClick={() => setShow((v) => !v)}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
      </div>
    </label>
  );
}

export function Checklist({ pw }: { pw: string }) {
  const bad = new Set(passwordProblems(pw));
  const all = passwordProblems('');
  const lv = strength(pw);
  return (
    <div className="pwcheck">
      <div className="strength" aria-label="Parol kuchi">{[1, 2, 3, 4].map((i) => <i key={i} className={i <= lv ? 'on l' + lv : ''} />)}</div>
      <ul>{all.map((t) => { const ok = pw.length > 0 && !bad.has(t); return <li key={t} className={ok ? 'ok' : ''}>{ok ? <Check size={14} /> : <X size={14} />}{t}</li>; })}</ul>
    </div>
  );
}

export function AuthGate({ onDone }: { onDone: (u: UserPublic) => void }) {
  const [mode, setMode] = useState<'login' | 'register' | null>(null);
  const [first, setFirst] = useState(false);
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (mode === null) { void users.hasUsers().then((h) => { setFirst(!h); setMode(h ? 'login' : 'register'); }, () => setMode('login')); return <div className="center muted">…</div>; }
  const reg = mode === 'register';
  const switchTo = (m: 'login' | 'register') => { setMode(m); setErr(''); setPw(''); setPw2(''); };
  const valid = reg ? /^[a-z0-9_.-]{3,32}$/.test(username.trim().toLowerCase()) && name.trim().length > 0 && passwordProblems(pw).length === 0 && pw === pw2 : username.trim() !== '' && pw !== '';
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true); setErr('');
    try {
      let r = reg ? await users.register(username, name, pw) : await users.login(username, pw);
      if (reg && r.ok) r = await users.login(username, pw);
      if (r.ok && r.user) { setPw(''); setPw2(''); onDone(r.user); return; }
      setErr(r.error ?? 'Xatolik');
    } catch (x) { setErr(String((x as Error).message ?? x)); }
    setBusy(false);
  };
  return (
    <div className="center">
      <form className="login authbox" onSubmit={submit}>
        <div className="box">
          <Logo size={48} />
          <h2>{reg ? 'Ro‘yxatdan o‘tish' : 'Kirish'}</h2>
          <p className="tiny muted" style={{ margin: 0 }}>{reg ? 'Ma’lumotlaringiz faqat sizning parolingiz bilan shifrlanadi.' : 'Faqat o‘z loyihalaringizga kirasiz.'}</p>
          <label className="fld"><span>Login</span><input value={username} autoComplete="username" autoFocus onChange={(e) => setUsername(e.target.value)} placeholder="masalan: ali.v" /></label>
          {reg && <label className="fld"><span>Ism</span><input value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} placeholder="Ali Valiyev" /></label>}
          <PasswordInput label="Parol" value={pw} onChange={setPw} autoComplete={reg ? 'new-password' : 'current-password'} />
          {reg && <>
            <Checklist pw={pw} />
            <PasswordInput label="Parolni takrorlang" value={pw2} onChange={setPw2} autoComplete="new-password" />
            {pw2 !== '' && pw !== pw2 && <div className="err tiny">Parollar mos kelmadi</div>}
          </>}
          {err && <div className="err" role="alert">{err}</div>}
          <button className="btn primary big wide" type="submit" disabled={!valid || busy}>{busy ? <span className="spinner" /> : reg ? <UserRound size={18} /> : <KeyRound size={18} />}{reg ? 'Ro‘yxatdan o‘tish' : 'Kirish'}</button>
          {reg ? (!first && <button type="button" className="link" onClick={() => switchTo('login')}>Akkauntim bor — Kirish</button>)
            : <button type="button" className="link accent" onClick={() => switchTo('register')}>Yangi akkaunt yaratish</button>}
        </div>
      </form>
    </div>
  );
}

export function LockScreen({ user, onUnlocked, onLogout }: { user: UserPublic; onUnlocked: () => void; onLogout: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pw || busy) return;
    setBusy(true); setErr('');
    const r = await users.unlock(pw).catch(() => ({ ok: false, error: 'Xatolik' }));
    if (r.ok) { setPw(''); onUnlocked(); return; }
    setErr(r.error ?? 'Xatolik'); setBusy(false);
  };
  return (
    <div className="lockov">
      <form className="box lockbox" onSubmit={submit}>
        <div className="avatar big">{user.displayName.charAt(0).toUpperCase()}</div>
        <h2>{user.displayName}</h2>
        <p className="tiny muted" style={{ margin: 0 }}><Lock size={12} style={{ verticalAlign: -1 }} /> Ekran qulflangan. Agentlar ishlashda davom etmoqda.</p>
        <PasswordInput label="Parol" value={pw} onChange={setPw} autoComplete="current-password" autoFocus />
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn primary big wide" type="submit" disabled={!pw || busy}><KeyRound size={18} />Qulfni ochish</button>
        <button type="button" className="link" onClick={onLogout}>Boshqa akkauntga o‘tish (Chiqish)</button>
      </form>
    </div>
  );
}

function PasswordModal({ onClose }: { onClose: () => void }) {
  const [o, setO] = useState(''); const [n, setN] = useState(''); const [n2, setN2] = useState('');
  const [err, setErr] = useState(''); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false);
  const valid = o !== '' && passwordProblems(n).length === 0 && n === n2;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true); setErr('');
    const r = await users.changePassword(o, n).catch(() => ({ ok: false, error: 'Xatolik' }));
    setBusy(false);
    if (r.ok) setDone(true); else setErr(r.error ?? 'Xatolik');
  };
  return (
    <div className="modal" onClick={onClose}>
      <form className="card" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0 }}>Parolni o‘zgartirish</h3>
          <button type="button" className="btn" aria-label="Yopish" onClick={onClose}><X size={16} /></button>
        </div>
        {done ? <div className="status ok"><Check size={22} />Parol yangilandi</div> : <>
          <PasswordInput label="Joriy parol" value={o} onChange={setO} autoComplete="current-password" autoFocus />
          <PasswordInput label="Yangi parol" value={n} onChange={setN} autoComplete="new-password" />
          <Checklist pw={n} />
          <PasswordInput label="Yangi parolni takrorlang" value={n2} onChange={setN2} autoComplete="new-password" />
          {n2 !== '' && n !== n2 && <div className="err tiny">Parollar mos kelmadi</div>}
          {err && <div className="err" role="alert">{err}</div>}
          <button className="btn primary wide" type="submit" disabled={!valid || busy}>Saqlash</button>
        </>}
      </form>
    </div>
  );
}

export function UserMenu({ children }: { children?: (close: () => void) => ReactNode } = {}) {
  const ctx = useContext(UserCtx);
  const [open, setOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [defMode, setDefModeState] = useState(getDefaultMode);
  if (!ctx) return null;
  const { user, lock, logout, openAdmin } = ctx;
  return (
    <div className="cfgwrap">
      <button className="avatar" aria-label="Foydalanuvchi menyusi" onClick={() => setOpen((v) => !v)}>{user.displayName.charAt(0).toUpperCase()}</button>
      {open && <div className="cfgpop umenu">
        <div className="uname"><b>{user.displayName}</b><span className="tiny muted">@{user.username}</span></div>
        {children?.(() => setOpen(false))}
        <label className="tiny muted" style={{ display: 'grid', gap: 4, margin: '6px 0' }}>Standart model rejimi
          <select value={defMode} onChange={(e) => { const m = e.target.value as 'power' | 'balanced' | 'saver'; setDefaultMode(m); setDefModeState(m); }} style={{ minHeight: 36 }}>
            {(['power', 'balanced', 'saver'] as const).map((m) => <option key={m} value={m}>{MODEL_MODE_TITLES[m].long}</option>)}
          </select>
        </label>
        {user.isAdmin && openAdmin && <button className="btn wide" onClick={() => { setOpen(false); openAdmin(); }}><ShieldCheck size={16} />Boshqaruv paneli</button>}
        <button className="btn wide" onClick={() => { setPwOpen(true); setOpen(false); }}><KeyRound size={16} />Parolni o‘zgartirish</button>
        <button className="btn wide" onClick={() => { setOpen(false); lock(); }}><Lock size={16} />Qulflash</button>
        <button className="btn wide" onClick={() => { setOpen(false); logout(); }}><LogOut size={16} />Chiqish</button>
      </div>}
      {pwOpen && <PasswordModal onClose={() => setPwOpen(false)} />}
    </div>
  );
}
