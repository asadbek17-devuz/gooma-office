import { useEffect, useState } from 'react';
import './../teambuilder.css';
import '../plan.css';
import { ROLES, defaultTeam } from '@gooma/shared';
import { getDefaultMode } from '../modeDefault';
import type { ReportInterval, RoleId, SaverMode, TeamConfig } from '@gooma/shared';
import { bridge } from '../bridge';
import { Logo } from '../Logo';
import { Bot } from '../Bot';
import { ArrowRight, FolderOpen, GitBranch, Lock, Minus, Plus, Rocket } from 'lucide-react';

const REPORTS: [ReportInterval, string][] = [['15m', 'Har 15 daqiqada'], ['30m', 'Har 30 daqiqada'], ['on_task_done', 'Vazifa tugaganda'], ['end_of_day', 'Kun oxirida']];
const SAVERS: [SaverMode, string][] = [['power', 'Kuchli'], ['balanced', 'Muvozanat'], ['saver', 'Tejamkor']];
const SAVER_NOTE: Record<SaverMode, string> = { saver: 'Oddiy ishlar Haiku’da, promptlar siqiladi, 80% da ogohlantiradi.', balanced: 'Muhim ishlar Sonnet/Opus’da, qolgani arzon modelda.', power: 'Hamma agent eng kuchli modelda — limit tez tugaydi.' };
const PRESETS: { id: string; label: string; team: Partial<Record<RoleId, number>> | null }[] = [
  { id: 'small', label: 'Kichik (6)', team: { pm: 1, architect: 1, frontend: 1, tester: 1, secretary: 1, saver: 1 } },
  { id: 'mid', label: 'O‘rta (11)', team: { pm: 1, architect: 1, frontend: 2, backend: 1, tester: 1, security: 1, secretary: 1, saver: 1, integration: 1, deploy: 1 } },
  { id: 'full', label: 'To‘liq (18)', team: null },
];
const presetTeam = (p: (typeof PRESETS)[number]): TeamConfig => {
  if (!p.team) return { ...defaultTeam(), deploy: 1 };
  const t: TeamConfig = {};
  for (const r of Object.values(ROLES)) t[r.id] = p.team[r.id] ?? 0;
  return t;
};
const slug = (s: string) => s.toLowerCase().replace(/[‘’ʻʼ'`]/g, '').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
const MODEL: Record<string, string> = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };

export function TeamBuilder({ onCreated, onBack }: { onCreated: (name: string) => void; onBack: () => void }) {
  const [team, setTeam] = useState<TeamConfig>(presetTeam(PRESETS[0]));
  const [preset, setPreset] = useState<string>('small');
  const [home, setHome] = useState('/home/siz');
  const [pathEdited, setPathEdited] = useState(false);
  useEffect(() => { window.gooma?.os?.homeDir().then((h) => h && setHome(h)).catch(() => {}); }, []);
  const onName = (v: string) => {
    setName(v);
    if (!pathEdited) { const s = slug(v); setPath(s ? `${home}/gooma-loyihalar/${s}` : ''); }
  };
  const pick = async () => {
    const p = (await window.gooma?.os?.pickFolder()) ?? null;
    if (p) { setPath(p); setPathEdited(true); }
  };
  const choose = (p: (typeof PRESETS)[number]) => { setTeam(presetTeam(p)); setPreset(p.id); };
  const [report, setReport] = useState<ReportInterval>('30m');
  const [saver, setSaver] = useState<SaverMode>(getDefaultMode);
  const [name, setName] = useState('');
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [cloudOn, setCloudOn] = useState(false);
  const [keySaved, setKeySaved] = useState(false);
  useEffect(() => { void bridge.cloud?.keyStatus?.().then((k) => setKeySaved(!!k.saved)).catch(() => {}); }, []);
  const total = Object.values(team).reduce((a, b) => a + (b ?? 0), 0);
  const bump = (id: RoleId, d: number) => {
    const r = ROLES[id];
    setPreset('custom');
    setTeam((t) => ({ ...t, [id]: Math.max(r.min, Math.min(r.max, (t[id] ?? 0) + d)) }));
  };
  const ok = name.trim() && path.trim() && !busy;
  const why = !name.trim() ? 'Loyiha nomini yozing' : !path.trim() ? 'Papkani tanlang' : '';
  const create = async () => {
    setBusy(true);
    const t = { ...team, pm: 1 };
    await bridge.send({ type: 'project.create', name: name.trim(), path: path.trim(), team: t });
    if (cloudOn && keySaved && bridge.cloud?.enableAll) { // yaratilgandan keyin bir tugmali oqim (xato bo'lsa loyiha baribir yaratilgan)
      try { const p = (await bridge.listProjects()).find((x) => x.path === path.trim()); if (p) await bridge.cloud.enableAll(p.id); } catch { /* Bulut panelidan qayta urinish mumkin */ }
    }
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
        <div className="presets">
          {PRESETS.map((p) => <button key={p.id} className={'pchip' + (preset === p.id ? ' on' : '')} onClick={() => choose(p)}>{p.label}</button>)}
          <button className={'pchip' + (preset === 'custom' ? ' on' : '')} disabled={preset !== 'custom'}>Maxsus ({total})</button>
        </div>
        <div className="roles">
          {Object.values(ROLES).map((r) => {
            const n = r.locked ? 1 : team[r.id] ?? 0;
            return (
              <div className={'card role' + (n === 0 ? ' off' : '') + (r.locked ? ' locked' : '')} key={r.id} style={{ ['--c' as string]: r.color }}>
                <div className="rhead">
                  <div className="who">{r.id === 'git' ? <span className="roleic"><GitBranch size={18} /></span> : r.id === 'deploy' ? <span className="roleic"><Rocket size={18} /></span> : <Bot color={r.color} size={30} />}<b>{r.title}</b></div>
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
            <label>Nomi<input value={name} onChange={(e) => onName(e.target.value)} placeholder="online-dokon" /></label>
            <label>Papkasi<div className="pathrow"><input className="mono" value={path} onChange={(e) => { setPath(e.target.value); setPathEdited(true); }} placeholder="Loyiha nomidan avtomatik to‘ldiriladi" /><button type="button" className="btn" onClick={pick}><FolderOpen size={16} />Tanlash</button></div></label>
            <label className="row" style={{ alignItems: 'center', gap: 8 }}><input type="checkbox" style={{ width: 'auto' }} checked={cloudOn} disabled={!keySaved} onChange={(e) => setCloudOn(e.target.checked)} />Bulutni ham yoqish</label>
            {!keySaved && <span className="tiny muted">Avval Bulut panelida Claude kalitini bir marta saqlang.</span>}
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
          {!ok && why && <span className="why tiny muted">{why}</span>}
          <button className="btn primary big" disabled={!ok} onClick={create}>Ofisni ochish<ArrowRight size={18} /></button>
        </div>
      </div>
    </div>
  );
}
