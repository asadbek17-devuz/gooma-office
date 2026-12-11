import { useState } from 'react';
import { Building2, Cloud } from 'lucide-react';
import { App } from './App';
import { CloudScreen } from './cloud/CloudScreen';

type Tab = 'ofis' | 'bulut';
const startTab = (): Tab => (/[?&]mock=cloud/.test(location.search) || /[?&]tab=bulut/.test(location.search) ? 'bulut' : 'ofis');

/** Ikki bo'lim: "Ofis" (kompyuterga ulanadi) va "Bulut" (kompyutersiz, GitHub orqali). Ikkalasi ham holatini saqlab turadi. */
export function Root() {
  const [tab, setTab] = useState<Tab>(startTab);
  const [seen, setSeen] = useState<Record<Tab, boolean>>(() => ({ ofis: startTab() === 'ofis', bulut: startTab() === 'bulut' }));
  const go = (t: Tab) => { setTab(t); setSeen((s) => ({ ...s, [t]: true })); };
  return (
    <>
      <nav className="seg" role="tablist">
        <button role="tab" aria-selected={tab === 'ofis'} className={tab === 'ofis' ? 'on' : ''} onClick={() => go('ofis')}><Building2 size={16} />Ofis</button>
        <button role="tab" aria-selected={tab === 'bulut'} className={tab === 'bulut' ? 'on' : ''} onClick={() => go('bulut')}><Cloud size={16} />Bulut</button>
      </nav>
      {seen.ofis && <div hidden={tab !== 'ofis'}><App /></div>}
      {seen.bulut && <div hidden={tab !== 'bulut'} className="app" style={{ paddingTop: 10 }}><CloudScreen /></div>}
    </>
  );
}
