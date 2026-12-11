import { useState } from 'react';
import { ArrowLeft, FolderPlus } from 'lucide-react';

export type Preset = 'small' | 'mid' | 'full';
export const PRESETS: { id: Preset; label: string }[] = [{ id: 'small', label: 'Kichik' }, { id: 'mid', label: 'O‘rta' }, { id: 'full', label: 'Katta' }];
export const GH_URL = /^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_][A-Za-z0-9._-]{0,99}(\.git)?\/?$/;

/** Telefondan yangi loyiha: faqat nom, maqsad, jamoa. Papkani kompyuter o'zi tanlaydi. */
export function NewProject({ host, busy, error, onCreate, onBack }: { host: string; busy: boolean; error: string | null; onCreate: (r: { name: string; goal: string; preset: Preset; cloneUrl?: string }) => void; onBack: () => void }) {
  const [name, setName] = useState(''); const [goal, setGoal] = useState(''); const [preset, setPreset] = useState<Preset>('small');
  const [gh, setGh] = useState(''); const [useGh, setUseGh] = useState(false);
  const ghBad = useGh && !GH_URL.test(gh.trim());
  const ok = name.trim().length > 0 && !ghBad && !busy;
  return (
    <div className="screen">
      <header className="top"><button className="mini ic" aria-label="Orqaga" onClick={onBack}><ArrowLeft size={22} /></button></header>
      <h1 className="h1">Yangi loyiha</h1>
      <p className="lead">{host} kompyuterida yaratiladi.</p>
      <div className="card">
        <label htmlFor="np-n" className="lbl">Nomi</label>
        <input id="np-n" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Masalan: Do‘kon sayti" />
        <label htmlFor="np-g" className="lbl">Nima qilish kerak</label>
        <textarea id="np-g" rows={4} value={goal} maxLength={4000} onChange={(e) => setGoal(e.target.value)} placeholder="Loyiha maqsadini qisqacha yozing" />
        <span className="lbl">Jamoa</span>
        <div className="row" role="radiogroup" aria-label="Jamoa">
          {PRESETS.map((p) => <button key={p.id} role="radio" aria-checked={preset === p.id} className={preset === p.id ? 'big pri' : 'big'} onClick={() => setPreset(p.id)}>{p.label}</button>)}
        </div>
        <label className="lbl"><input type="checkbox" checked={useGh} onChange={(e) => setUseGh(e.target.checked)} /> GitHub’dan klonlash</label>
        {useGh && <input value={gh} onChange={(e) => setGh(e.target.value)} placeholder="https://github.com/egasi/repo" autoCapitalize="off" spellCheck={false} inputMode="url" aria-invalid={ghBad} />}
        {ghBad && <div className="err">Faqat https://github.com/… manzili qabul qilinadi.</div>}
      </div>
      {error && <div className="err">{error}</div>}
      <button className="big pri" disabled={!ok} onClick={() => onCreate({ name: name.trim(), goal: goal.trim(), preset, cloneUrl: useGh ? gh.trim() : undefined })}><FolderPlus size={22} />{busy ? 'Yaratilmoqda…' : 'Yaratish'}</button>
    </div>
  );
}
