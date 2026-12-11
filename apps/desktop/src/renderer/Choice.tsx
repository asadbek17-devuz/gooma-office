import { useState } from 'react';
import type { PmChoice } from '@gooma/shared';
import { Lightbulb, Sparkles, MessageSquareText, Check } from 'lucide-react';

// PM taklif qilgan variantlar va maslahat kartasi.
export function Choice({ choice, onPick }: { choice: PmChoice; onPick: (optionId?: string, custom?: string) => void }) {
  const [custom, setCustom] = useState('');
  return (
    <section className="choice">
      <div className="eyebrow ih"><MessageSquareText size={14} />PM so‘raydi</div>
      <h3>{choice.question}</h3>
      <div className="opts">
        {choice.options.map((o) => (
          <button key={o.id} className={'opt' + (o.recommended ? ' rec' : '')} onClick={() => onPick(o.id)}>
            <span className="ot"><b>{o.title}</b>{o.recommended && <span className="tag"><Sparkles size={12} />Tavsiya</span>}</span>
            <span className="od">{o.detail}</span>
            <Check className="oc" size={18} />
          </button>
        ))}
      </div>
      <div className="advice"><Lightbulb size={16} /><span>{choice.advice}</span></div>
      {choice.allowCustom && (
        <form className="customrow" onSubmit={(e) => { e.preventDefault(); if (custom.trim()) onPick(undefined, custom.trim()); }}>
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Yoki o‘zingiz yozing…" aria-label="Boshqa variant" />
          <button className="btn" type="submit">Yuborish</button>
        </form>
      )}
    </section>
  );
}
