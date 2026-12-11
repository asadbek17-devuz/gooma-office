import { useMemo, useState } from 'react';
import type { AdminOverview, AdminProjectRow, AdminUserRow, AuditEntry, DeviceInfo, LoginEvent } from '@gooma/shared';
import { Users, Activity, FolderKanban, Bot, CheckCircle2, Coins, ShieldAlert, Search, ChevronUp, ChevronDown, Plug, Smartphone, Inbox } from 'lucide-react';
import { ACTION, PHASE, PSTATUS, REASON, clock, dateOnly, deviceName, fmtNum, relTime, shortDay } from './util';

export const Empty = ({ icon, text }: { icon?: React.ReactNode; text: string }) => <div className="adempty">{icon ?? <Inbox size={26} />}<span>{text}</span></div>;
export const Bar = ({ v, tone }: { v: number; tone?: string }) => <span className={'pbar ' + (tone ?? '')}><i style={{ width: Math.round(Math.max(0, Math.min(1, v)) * 100) + '%' }} /></span>;
export const Avatar = ({ name }: { name: string }) => <span className="avatar sm">{(name || '?').charAt(0).toUpperCase()}</span>;
export const userState = (u: AdminUserRow): [string, string] =>
  u.disabled ? ['offp', 'O‘chirilgan'] : u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now() ? ['paused', 'Bloklangan'] : u.online ? ['running', 'Onlayn'] : ['', 'Faol'];

// ── Umumiy ko'rinish ──
function Chart({ days }: { days: AdminOverview['days'] }) {
  const W = 760, H = 220, pl = 30, pb = 26, pt = 10;
  const max = Math.max(4, ...days.flatMap((d) => [d.logins, d.tasksDone]));
  const step = (W - pl) / days.length, bw = Math.min(14, step / 2 - 3), ch = H - pb - pt;
  const y = (v: number) => pt + ch - (v / max) * ch;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Oxirgi 14 kun faolligi">
      {[0, 0.5, 1].map((f) => <g key={f}><line x1={pl} x2={W} y1={y(max * f)} y2={y(max * f)} className="grid" /><text x={pl - 6} y={y(max * f) + 4} textAnchor="end" className="axis">{Math.round(max * f)}</text></g>)}
      {days.map((d, i) => { const cx = pl + step * i + step / 2; return (
        <g key={d.day}>
          <rect x={cx - bw - 1} y={y(d.logins)} width={bw} height={Math.max(0, pt + ch - y(d.logins))} rx={3} className="b1"><title>{`${shortDay(d.day)}: ${d.logins} kirish`}</title></rect>
          <rect x={cx + 1} y={y(d.tasksDone)} width={bw} height={Math.max(0, pt + ch - y(d.tasksDone))} rx={3} className="b2"><title>{`${shortDay(d.day)}: ${d.tasksDone} vazifa`}</title></rect>
          <text x={cx} y={H - 8} textAnchor="middle" className="axis">{shortDay(d.day)}</text>
        </g>); })}
    </svg>
  );
}

export function Overview({ o, onUser }: { o: AdminOverview | null; onUser: (id: string) => void }) {
  if (!o) return <Empty text="Yuklanmoqda..." />;
  const K: [React.ReactNode, string, string | number, string?][] = [
    [<Users size={16} />, 'Foydalanuvchilar', o.users], [<Activity size={16} />, 'Bugun faol', o.activeToday],
    [<FolderKanban size={16} />, 'Ishlayotgan loyihalar', o.runningProjects], [<Bot size={16} />, 'Faol agentlar hozir', o.activeAgents],
    [<CheckCircle2 size={16} />, 'Bugun bajarilgan vazifalar', o.tasksDoneToday], [<Coins size={16} />, 'Bugungi token sarfi', fmtNum(o.tokensToday), 'Bugun faol loyihalar bo‘yicha'],
    [<ShieldAlert size={16} />, 'Muvaffaqiyatsiz kirishlar (24 soat)', o.failedLogins24h, o.failedLogins24h > 0 ? 'warn' : ''],
  ];
  return (
    <div className="adstack">
      <div className="kpis">{K.map(([ic, l, v, extra], i) => (
        <div className={'card kpi ' + (extra === 'warn' ? 'warn' : '')} key={i}><span className="tiny muted ih">{ic}{l}</span><b>{v}</b>{extra && extra !== 'warn' && <span className="tiny muted">{extra}</span>}</div>))}</div>
      <div className="adgrid">
        <div className="card"><div className="cardhead"><h3>Oxirgi 14 kun faolligi</h3><div className="legend tiny muted"><span><i className="d1" />Kirishlar</span><span><i className="d2" />Bajarilgan vazifalar</span></div></div><Chart days={o.days} /></div>
        <div className="card"><div className="cardhead"><h3>Hozir onlayn</h3></div>
          {o.online.length === 0 ? <Empty text="Hozir hech kim onlayn emas" /> : <ul className="onl">{o.online.map((u) => (
            <li key={u.id} data-hint onClick={() => onUser(u.id)}><Avatar name={u.displayName} /><div><b>{u.displayName}</b><div className="tiny muted">@{u.username}</div></div><span className="dot" /></li>))}</ul>}
        </div>
      </div>
    </div>
  );
}

// ── Foydalanuvchilar ──
type SortKey = 'username' | 'last' | 'projects' | 'tasks' | 'tokens' | 'created';
export function UsersView({ users, onOpen }: { users: AdminUserRow[]; onOpen: (u: AdminUserRow) => void }) {
  const [q, setQ] = useState(''); const [key, setKey] = useState<SortKey>('created'); const [asc, setAsc] = useState(true);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const f = users.filter((u) => !t || u.username.includes(t) || u.displayName.toLowerCase().includes(t));
    const val = (u: AdminUserRow): number | string => key === 'username' ? u.username : key === 'last' ? new Date(u.lastLoginAt ?? 0).getTime() : key === 'projects' ? u.projectCount : key === 'tasks' ? u.tasksTotal ?? 0 : key === 'tokens' ? u.tokensTotal ?? 0 : new Date(u.createdAt).getTime();
    return [...f].sort((a, b) => { const x = val(a), y = val(b); const c = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number); return asc ? c : -c; });
  }, [users, q, key, asc]);
  const Th = ({ k, children, num }: { k: SortKey; children: string; num?: boolean }) => (
    <th className={'sortable ' + (num ? 'num' : '')} onClick={() => { if (key === k) setAsc(!asc); else { setKey(k); setAsc(false); } }}>{children}{key === k && (asc ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}</th>);
  return (
    <div className="adstack">
      <div className="toolbar"><label className="search"><Search size={16} /><input placeholder="Login yoki ism bo‘yicha qidirish" value={q} onChange={(e) => setQ(e.target.value)} /></label><span className="tiny muted">{rows.length} / {users.length}</span></div>
      <div className="card tblwrap scrollx"><table className="tbl rowlink">
        <thead><tr><Th k="username">Foydalanuvchi</Th><th>Rol</th><th>Holat</th><Th k="last">Oxirgi kirish</Th><Th k="projects" num>Loyihalar</Th><Th k="tasks" num>Vazifalar</Th><Th k="tokens" num>Tokenlar</Th><Th k="created">Ro‘yxatdan o‘tgan</Th></tr></thead>
        <tbody>{rows.length === 0 && <tr><td colSpan={8}><Empty text={q ? 'Hech narsa topilmadi' : 'Hali foydalanuvchilar yo‘q'} /></td></tr>}
          {rows.map((u) => { const [cls, label] = userState(u); return (
            <tr key={u.id} data-hint onClick={() => onOpen(u)}>
              <td><div className="ucell"><Avatar name={u.displayName} /><div><b>{u.displayName}</b><div className="tiny muted">@{u.username}</div></div></div></td>
              <td><span className={'pill ' + (u.isAdmin ? 'paused' : '')}>{u.isAdmin ? 'Admin' : 'Foydalanuvchi'}</span></td>
              <td><span className={'pill ' + cls}>{label}</span></td>
              <td className="tiny muted">{relTime(u.lastLoginAt)}</td>
              <td className="num">{u.projectCount}</td>
              <td className="num">{u.tasksDone ?? 0}<span className="muted"> / {u.tasksTotal ?? 0}</span></td>
              <td className="num">{fmtNum(u.tokensTotal ?? 0)}</td>
              <td className="tiny muted">{dateOnly(u.createdAt)}</td>
            </tr>); })}</tbody>
      </table></div>
    </div>
  );
}

// ── Loyihalar ──
export function ProjectsView({ projects, users }: { projects: AdminProjectRow[]; users: AdminUserRow[] }) {
  const [owner, setOwner] = useState(''); const [st, setSt] = useState('');
  const rows = projects.filter((p) => (!owner || p.ownerId === owner) && (!st || p.status === st));
  return (
    <div className="adstack">
      <div className="toolbar">
        <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Egasi"><option value="">Barcha egalar</option>{users.map((u) => <option key={u.id} value={u.id}>@{u.username}</option>)}</select>
        <select value={st} onChange={(e) => setSt(e.target.value)} aria-label="Holat"><option value="">Barcha holatlar</option>{Object.entries(PSTATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <span className="tiny muted">{rows.length} / {projects.length} loyiha</span>
      </div>
      <div className="card tblwrap scrollx"><table className="tbl">
        <thead><tr><th>Egasi</th><th>Loyiha</th><th>Papka</th><th>Bosqich</th><th>Jarayon</th><th className="num">Vazifalar</th><th className="num">Agentlar</th><th>Yaratilgan</th><th>Oxirgi faollik</th></tr></thead>
        <tbody>{rows.length === 0 && <tr><td colSpan={9}><Empty icon={<FolderKanban size={26} />} text="Bu filtr bo‘yicha loyiha topilmadi" /></td></tr>}
          {rows.map((p) => <tr key={p.id}>
            <td className="mono tiny">{p.ownerUsername ? '@' + p.ownerUsername : '—'}</td>
            <td><b>{p.name}</b><div><span className={'pill ' + (p.status === 'running' ? 'running' : p.status === 'paused' ? 'paused' : 'done')}>{PSTATUS[p.status] ?? p.status}</span></div></td>
            <td className="mono tiny pathc" title={p.path}>{p.path}</td>
            <td className="tiny">{PHASE[p.phase]}</td>
            <td><div className="pcell"><Bar v={p.progress} /><span className="tiny">{Math.round(p.progress * 100)}%</span></div></td>
            <td className="num">{p.tasksDone}<span className="muted"> / {p.tasksTotal}</span></td>
            <td className="num">{p.agents}</td>
            <td className="tiny muted">{dateOnly(p.createdAt)}</td><td className="tiny muted">{relTime(p.lastActiveAt)}</td>
          </tr>)}</tbody>
      </table></div>
    </div>
  );
}

// ── Faollik ──
export function ActivityView({ events, audit }: { events: LoginEvent[]; audit: AuditEntry[] }) {
  return (
    <div className="adgrid2">
      <section className="adstack"><h3>Kirishlar tarixi</h3>
        <div className="card tblwrap scrollx"><table className="tbl">
          <thead><tr><th>Vaqt</th><th>Login</th><th>Natija</th><th>Sabab</th></tr></thead>
          <tbody>{events.length === 0 && <tr><td colSpan={4}><Empty text="Hozircha kirishlar yo‘q" /></td></tr>}
            {events.map((e) => <tr key={e.id}><td className="tiny muted">{clock(e.at)}</td><td className="mono tiny">{e.username}{e.source === 'unlock' ? ' (qulf)' : ''}</td>
              <td><span className={'pill ' + (e.ok ? 'running' : 'offp')}>{e.ok ? 'Muvaffaqiyatli' : 'Rad etildi'}</span></td><td className="tiny muted">{REASON[e.reason ?? ''] ?? e.reason ?? ''}</td></tr>)}</tbody>
        </table></div></section>
      <section className="adstack"><h3>Tizim hodisalari</h3>
        <div className="card tblwrap scrollx"><table className="tbl">
          <thead><tr><th>Vaqt</th><th>Kim</th><th>Amal</th><th>Kimga</th></tr></thead>
          <tbody>{audit.length === 0 && <tr><td colSpan={4}><Empty text="Hozircha hodisalar yo‘q" /></td></tr>}
            {audit.map((a) => <tr key={a.id}><td className="tiny muted">{clock(a.at)}</td><td className="mono tiny">@{a.actor}</td>
              <td className="tiny">{ACTION[a.action] ?? a.action}{a.details && <div className="muted">{a.details}</div>}</td><td className="mono tiny">{a.target ? '@' + a.target : ''}</td></tr>)}</tbody>
        </table></div></section>
    </div>
  );
}

// ── Qurilmalar ──
export function DevicesView({ devices, kick }: { devices: DeviceInfo[]; kick: (id: string) => void }) {
  return (
    <div className="card tblwrap scrollx"><table className="tbl">
      <thead><tr><th>IP</th><th>Qurilma</th><th>Ulangan vaqti</th><th /></tr></thead>
      <tbody>{devices.length === 0 && <tr><td colSpan={4}><Empty icon={<Smartphone size={26} />} text="Hozir ulangan telefon yo‘q" /></td></tr>}
        {devices.map((d) => <tr key={d.id}><td className="mono tiny">{d.ip.replace(/^::ffff:/, '')}</td><td>{deviceName(d.userAgent)}</td><td className="tiny muted">{relTime(d.connectedAt)}</td>
          <td className="actcell"><button className="btn" onClick={() => kick(d.id)}><Plug size={16} />Uzish</button></td></tr>)}</tbody>
    </table></div>
  );
}
