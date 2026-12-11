import { useState } from 'react';
import { ROLES, defaultTeam } from '@gooma/shared';
import type { ReportInterval, RoleId, SaverMode, TeamConfig } from '@gooma/shared';
import { bridge } from '../bridge';
import { Logo } from '../Logo';
import { Bot } from '../Bot';
import { ArrowRight, Lock, Minus, Plus } from 'lucide-react';

const REPORTS: [ReportInterval, string][] = [['15m', 'Har 15 daqiqada'], ['30m', 'Har 30 daqiqada'], ['on_task_done', 'Vazifa tugaganda'], ['end_of_day', 'Kun oxirida']];
const SAVERS: [SaverMode, string][] = [['saver', 'Tejamkor'], ['balanced', 'Muvozanat'], ['power', 'Kuchli']];
const SAVER_NOTE: Record<SaverMode, string> = { saver: 'Oddiy ishlar Haiku’da, promptlar siqiladi, 80% da ogohlantiradi.', balanced: 'Muhim ishlar Sonnet/Opus’da, qolgani arzon modelda.', power: 'Hamma agent eng kuchli modelda — limit tez tugaydi.' };
const MODEL: Record<string, string> = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };

export function TeamBuilder({ onCreated, onBack }: { onCreated: (name: string) => void; onBack: () => void }) {
  const [team, setTeam] = useState<TeamConfig>(defaultTeam());
  const [report, setReport] = useState<ReportInterval>('30m');
  const [saver, setSaver] = useState<SaverMode>('balanced');
  const [name, setName] = useState('');
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const total = Object.values(team).reduce((a, b) => a + (b ?? 0), 0);
  const bump = (id: RoleId, d: number) => {
    const r = ROLES[id];
    setTeam((t) => ({ ...t, [id]: Math.max(r.min, Math.min(r.max, (t[id] ?? 0) + d)) }));
  };
  const ok = name.trim() && path.trim() && !busy;
  const create = async () => {
    setBusy(true);
    const t = { ...team, pm: 1 };
    await bridge.send({ type: 'project.create', name: name.trim(), path: path.trim(), team: t });
    onCreated(name.trim());
  };
  return (
    <div className="page">
      <div className="wrap">
        <header className="top">
          <Logo size={30} />
          <div className="steps"><span>1 · Kirish</span><span className="on">2 · Jamoa</span><span>3 · Ofis</span></div>
          <button className="btn" onClick={onBack}>Loyihalar</button>
        </header>
        <div className="hero">
          <div><div className="eyebrow">Yangi loyiha</div><h1>Jamoangizni tuzing</h1><p>PM doim bitta. Qolgan rollar sonini o‘zingiz tanlaysiz.</p></div>
        </div>
        <div className="roles">
          {Object.values(ROLES).map((r) => {
            const n = r.locked ? 1 : team[r.id] ?? 0;
            return (
              <div className={'card role' + (n === 0 ? ' off' : '') + (r.locked ? ' locked' : '')} key={r.id} style={{ ['--c' as string]: r.color }}>
                <div className="rhead">
                  <div className="who"><Bot color={r.color} size={30} /><b>{r.title}</b></div>
                  <span className="chip">{MODEL[r.model]}</span>
                </div>
                <div className="desc">{r.description}</div>
                <div className="counter">
                  {r.locked ? <span className="lockline ih"><Lock size={14} />Qulflangan · doim 1 ta</span> : (<>
                    <button className="sq" aria-label="Kamaytirish" disabled={n <= r.min} onClick={() => bump(r.id, -1)}><Minus size={18} /></button>
                    <span className="num">{n}</span>
                    <button className="sq plus" aria-label="Ko‘paytirish" disabled={n >= r.max} onClick={() => bump(r.id, 1)}><Plus size={18} /></button>
                  </>)}
                </div>
              </div>
            );
          })}
        </div>
        <div className="settings">
          <div className="card">
            <h3>Loyiha</h3>
            <label>Nomi<input value={name} onChange={(e) => setName(e.target.value)} placeholder="online-dokon" /></label>
            <label>Papkasi<input className="mono" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/home/siz/loyihalar/online-dokon" /></label>
          </div>
          <div className="card">
            <h3>PM hisobot beradi</h3>
            <div className="seg">{REPORTS.map(([v, l]) => <button key={v} className={report === v ? 'on' : ''} onClick={() => setReport(v)}>{l}</button>)}</div>
            <span className="tiny muted">Hisobot ofisda chiqadi, kotiba docs/reports/ ga saqlaydi.</span>
          </div>
          <div className="card">
            <h3>Limit rejimi</h3>
            <div className="seg">{SAVERS.map(([v, l]) => <button key={v} className={saver === v ? 'on' : ''} onClick={() => setSaver(v)}>{l}</button>)}</div>
            <span className="tiny muted">{SAVER_NOTE[saver]}</span>
          </div>
        </div>
        <div className="bottombar">
          <div className="stats"><span><b>{total}</b>agent</span><span>Hisobot: {REPORTS.find(([v]) => v === report)?.[1]}</span><span>Rejim: {SAVERS.find(([v]) => v === saver)?.[1]}</span></div>
          <button className="btn primary big" disabled={!ok} onClick={create}>Ofisni ochish<ArrowRight size={18} /></button>
        </div>
      </div>
    </div>
  );
}
