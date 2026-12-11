import { useEffect, useState } from 'react';
import type { AdminUserDetail, AdminUserRow } from '@gooma/shared';
import { X, Lock, Unlock, Ban, CircleCheck, UserCog, KeyRound, Trash2, FolderKanban } from 'lucide-react';
import { adminApi } from '../bridge';
import { Avatar, Bar, Empty, userState } from './Views';
import { PHASE, REASON, clock, dateOnly, fmtNum, relTime, shortDay } from './util';

export function UserDrawer({ user, onClose, run, onReset, onDelete, tick }: {
  user: AdminUserRow; onClose: () => void; tick: number;
  run: (f: () => Promise<{ ok: boolean; error?: string } | void>) => void; onReset: () => void; onDelete: () => void;
}) {
  const [d, setD] = useState<AdminUserDetail | null>(null);
  useEffect(() => { let off = false; void adminApi?.userDetail(user.id).then((x) => { if (!off) setD(x); }).catch(() => {}); return () => { off = true; }; }, [user.id, tick]);
  const u = d?.user ?? user;
  const [cls, label] = userState(u);
  const locked = !!u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now();
  const max = Math.max(1, ...(d?.tasksByDay.map((x) => x.done) ?? [1]));
  return (
    <div className="drawerscrim" onClick={onClose}>
      <aside className="addrawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Foydalanuvchi">
        <div className="drhead">
          <Avatar name={u.displayName} />
          <div className="grow"><b>{u.displayName}</b><div className="tiny muted">@{u.username} · ro‘yxatdan o‘tgan {dateOnly(u.createdAt)}</div></div>
          <span className={'pill ' + (u.isAdmin ? 'paused' : '')}>{u.isAdmin ? 'Admin' : 'Foydalanuvchi'}</span><span className={'pill ' + cls}>{label}</span>
          <button className="btn" aria-label="Yopish" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="drbody">
          <div className="infonote tiny"><Lock size={16} />Promptlar va natijalar shifrlangan — faqat egasi ko‘ra oladi. Loyiha nomi va papkasi ochiq ko‘rinadi.</div>
          <div className="mini3"><div className="card"><span className="tiny muted">Vazifalar</span><b>{u.tasksDone ?? 0} / {u.tasksTotal ?? 0}</b></div>
            <div className="card"><span className="tiny muted">Tokenlar</span><b>{fmtNum(u.tokensTotal ?? 0)}</b></div>
            <div className="card"><span className="tiny muted">Oxirgi kirish</span><b className="sm">{relTime(u.lastLoginAt)}</b></div></div>

          <h4>Loyihalar ({d?.projects.length ?? u.projectCount})</h4>
          {d && d.projects.length === 0 ? <Empty icon={<FolderKanban size={24} />} text="Bu foydalanuvchida hali loyiha yo‘q" /> :
            <div className="plist">{d?.projects.map((p) => (
              <div className="card prow" key={p.id}>
                <div className="between"><b>{p.name}</b><span className="tiny muted">{PHASE[p.phase]}</span></div>
                <div className="mono tiny muted pathc" title={p.path}>{p.path}</div>
                <div className="pcell"><Bar v={p.progress} /><span className="tiny">{Math.round(p.progress * 100)}%</span><span className="tiny muted">{relTime(p.lastActiveAt)}</span></div>
              </div>))}</div>}

          <h4>Bajarilgan vazifalar (7 kun)</h4>
          <div className="card"><div className="mbars">{(d?.tasksByDay ?? []).map((x) => (
            <div key={x.day} title={`${shortDay(x.day)}: ${x.done}`}><span className="tiny">{x.done}</span><i style={{ height: 8 + (x.done / max) * 56 }} /><span className="tiny muted">{shortDay(x.day)}</span></div>))}</div>
            <div className="tiny muted" style={{ marginTop: 8 }}>Jami tokenlar: {fmtNum(u.tokensTotal ?? 0)} (kunlik token hisobi saqlanmaydi, shuning uchun vazifalar ko‘rsatilgan)</div></div>

          <h4>So‘nggi kirishlar</h4>
          {d && d.logins.length === 0 ? <Empty text="Kirishlar yo‘q" /> :
            <div className="card tblwrap"><table className="tbl"><tbody>{d?.logins.slice(0, 8).map((e) => (
              <tr key={e.id}><td className="tiny muted">{clock(e.at)}</td><td><span className={'pill ' + (e.ok ? 'running' : 'offp')}>{e.ok ? 'Muvaffaqiyatli' : 'Rad etildi'}</span></td><td className="tiny muted">{REASON[e.reason ?? ''] ?? ''}</td></tr>))}</tbody></table></div>}

          <h4>Amallar</h4>
          <div className="dractions">
            {locked && <button className="btn" onClick={() => run(() => adminApi!.unlock(u.id))}><Unlock size={16} />Blokdan chiqarish</button>}
            {!u.online && <button className="btn" onClick={() => run(() => adminApi!.setDisabled(u.id, !u.disabled))}>{u.disabled ? <><CircleCheck size={16} />Blokdan chiqarish (yoqish)</> : <><Ban size={16} />Bloklash</>}</button>}
            <button className="btn" onClick={() => run(() => adminApi!.setAdmin(u.id, !u.isAdmin))}><UserCog size={16} />{u.isAdmin ? 'Adminlikni olib tashlash' : 'Admin qilish'}</button>
            <button className="btn" onClick={onReset}><KeyRound size={16} />Parolni tiklash</button>
            {!u.online && <button className="btn danger" onClick={onDelete}><Trash2 size={16} />O‘chirish</button>}
          </div>
          <div className="tiny muted">Parolni tiklash yangi shifrlash kaliti yaratadi: eski promptlar va natijalar qayta o‘qilmaydi.</div>
        </div>
      </aside>
    </div>
  );
}
