import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PmChoice } from '@gooma/shared';
import { Lightbulb, Sparkles, MessageSquareText, ChevronLeft, ChevronRight, SendHorizontal, Timer } from 'lucide-react';

type Pick = (choice: PmChoice, optionId?: string, custom?: string) => void;

function useCountdown(choice: PmChoice) {
  const raw = (choice as PmChoice & { deadlineAt?: string | number }).deadlineAt;
  const at = raw ? new Date(raw).getTime() : 0;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!at) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [at]);
  return at ? Math.max(0, Math.round((at - now) / 1000)) : null;
}

function Options({ choice, onPick }: { choice: PmChoice; onPick: Pick }) {
  const [open, setOpen] = useState<string | null>(null);
  const [custom, setCustom] = useState('');
  const ta = useRef<HTMLTextAreaElement>(null);
  const left = useCountdown(choice);
  useLayoutEffect(() => {
    const el = ta.current; if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight + 2, 4 * 20 + 22) + 'px';
  }, [custom]);

  const keyNav = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=radio]')];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    let n = -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') n = (i + 1) % items.length;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') n = (i - 1 + items.length) % items.length;
    if (n >= 0) { e.preventDefault(); items[n].focus(); }
  };
  const submit = () => { const t = custom.trim(); if (t) { onPick(choice, undefined, t); setCustom(''); } };

  return (
    <>
      <h3 className="cq">{choice.question}</h3>
      <div className="opts" role="radiogroup" aria-label={choice.question} onKeyDown={keyNav}>
        {choice.options.map((o) => {
          const long = o.detail.length > 70;
          const exp = open === o.id;
          return (
            <div key={o.id} className={'opt' + (o.recommended ? ' rec' : '')} role="radio" aria-checked={false} tabIndex={0}
              onClick={() => onPick(choice, o.id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(choice, o.id); } }}>
              <span className="radio" aria-hidden />
              <span className="obody">
                {o.recommended && <span className="tag"><Sparkles size={11} />Tavsiya</span>}
                <b className="otitle" title={o.title}>{o.title}</b>
                <span className={'od' + (exp ? ' full' : '')}>{o.detail}</span>
                {long && (
                  <button type="button" className="more" onClick={(e) => { e.stopPropagation(); setOpen(exp ? null : o.id); }}>
                    {exp ? 'Yig‘ish' : 'Batafsil'}
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </div>
      {choice.advice && <div className="advice"><Lightbulb size={15} /><span>{choice.advice}</span></div>}
      {left !== null && <div className="auto"><Timer size={13} />Tavsiya {left} soniyadan keyin avtomatik qo‘llanadi</div>}
      {choice.allowCustom && (
        <div className="cwrap">
          <textarea ref={ta} rows={1} value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Boshqa variant"
            placeholder="Yoki o‘zingiz yozing…"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
          <button type="button" className="csend" aria-label="Yuborish" disabled={!custom.trim()} onClick={submit}><SendHorizontal size={16} /></button>
        </div>
      )}
    </>
  );
}

// PM savollari: bittadan, stepper ko‘rinishida.
export function ChoiceStepper({ choices, onPick }: { choices: PmChoice[]; onPick: Pick }) {
  const [idx, setIdx] = useState(0);
  const [dir, setDir] = useState(1);
  const n = choices.length;
  const cur = Math.min(idx, n - 1);
  useEffect(() => { if (idx > n - 1) setIdx(Math.max(0, n - 1)); }, [n, idx]);
  if (!n) return null;
  const go = (to: number) => { if (to < 0 || to >= n || to === cur) return; setDir(to > cur ? 1 : -1); setIdx(to); };
  const c = choices[cur];
  return (
    <div className="choice">
      <div className="chead">
        <MessageSquareText size={15} />
        <span className="eyebrow">PM so‘raydi</span>
        <span className="cnt">Savol {cur + 1} / {n}</span>
        {n > 1 && (
          <span className="cnav">
            <button type="button" className="sq" aria-label="Oldingi savol" disabled={cur === 0} onClick={() => go(cur - 1)}><ChevronLeft size={16} /></button>
            <button type="button" className="sq" aria-label="Keyingi savol" disabled={cur === n - 1} onClick={() => go(cur + 1)}><ChevronRight size={16} /></button>
          </span>
        )}
      </div>
      {n > 1 && <div className="dots">{choices.map((x, i) => <button key={x.id} type="button" aria-label={`Savol ${i + 1}`} className={i === cur ? 'on' : ''} onClick={() => go(i)} />)}</div>}
      <div className={'cslide ' + (dir > 0 ? 'fwd' : 'back')} key={c.id}>
        <Options choice={c} onPick={onPick} />
      </div>
    </div>
  );
}
