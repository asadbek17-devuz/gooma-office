import { useCallback, useEffect, useRef, useState } from 'react';
import { HELP_ROWS, HINT_CHARS, KB_EVENT, activate, collectCandidates, generateLabels, isTypingTarget, kbEnabled, matchLabels, scrollTarget } from './hints';
import type { Candidate } from './hints';

export const NAV_EVENT = 'gooma:nav';

function focusSearch() {
  const root = document.querySelector<HTMLElement>('.modal, [role=dialog]') ?? document;
  const sel = ['textarea[aria-label="PM ga xabar"]', 'input[type=search]', 'input[placeholder*="idir"]', 'input[type=text]', 'input:not([type=checkbox]):not([type=radio]):not([type=hidden])', 'textarea'];
  for (const s of sel) {
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(s))) {
      if (el.getClientRects().length > 0 && !(el as HTMLInputElement).disabled) { el.focus(); return; }
    }
  }
}

export function HintsOverlay() {
  const [on, setOn] = useState(kbEnabled);
  const [active, setActive] = useState(false);
  const [help, setHelp] = useState(false);
  const [typed, setTyped] = useState('');
  const [cands, setCands] = useState<Candidate[]>([]);
  const [labels, setLabels] = useState<string[]>([]);
  const st = useRef({ active: false, typed: '', cands: [] as Candidate[], labels: [] as string[], help: false, g: 0 });
  st.current.active = active; st.current.typed = typed; st.current.cands = cands; st.current.labels = labels; st.current.help = help;

  const close = useCallback(() => { setActive(false); setTyped(''); setCands([]); setLabels([]); }, []);

  useEffect(() => {
    const h = () => setOn(kbEnabled());
    window.addEventListener(KB_EVENT, h);
    return () => window.removeEventListener(KB_EVENT, h);
  }, []);
  useEffect(() => { if (!on) { close(); setHelp(false); } }, [on, close]);

  useEffect(() => {
    if (!on) return;
    const stop = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    const key = (e: KeyboardEvent) => {
      const s = st.current;
      if (e.isComposing) return;
      if (s.active) {
        if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
        stop(e);
        if (e.key === 'Escape') { close(); return; }
        if (e.key === 'Backspace') { setTyped((t) => t.slice(0, -1)); return; }
        const ch = e.key.toLowerCase();
        if (e.ctrlKey || e.altKey || e.metaKey || ch.length !== 1 || !HINT_CHARS.includes(ch)) return;
        const t = s.typed + ch;
        const m = matchLabels(s.labels, t);
        if (m.matches.length === 0) return;
        if (m.unique != null) { const el = s.cands[m.unique].el; close(); setTimeout(() => activate(el), 0); return; }
        setTyped(t);
        return;
      }
      if (s.help) { if (e.key === 'Escape' || e.key === '?') { stop(e); setHelp(false); } return; }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (isTypingTarget(e.target) || isTypingTarget(document.activeElement)) return;
      const k = e.key;
      if (k === 'f' || k === 'F') {
        stop(e); const c = collectCandidates(); setCands(c); setLabels(generateLabels(c.length)); setTyped(''); setActive(true); return;
      }
      if (k === '?') { stop(e); setHelp(true); return; }
      if (k === '/') { stop(e); focusSearch(); return; }
      if (k === 'H' || k === 'L') { stop(e); window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: k === 'H' ? -1 : 1 })); return; }
      if (k === 'j' || k === 'k') { stop(e); scrollTarget().scrollBy({ top: k === 'j' ? 90 : -90 }); return; }
      if (k === 'G') { stop(e); const el = scrollTarget(); el.scrollTo({ top: el.scrollHeight }); return; }
      if (k === 'g') {
        stop(e); const now = Date.now();
        if (now - s.g < 700) { s.g = 0; scrollTarget().scrollTo({ top: 0 }); } else s.g = now;
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [on, close]);

  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const re = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
      const c = collectCandidates();
      const same = c.length === st.current.cands.length && c.every((x, i) => x.el === st.current.cands[i].el);
      setCands(c); if (!same) { setLabels(generateLabels(c.length)); setTyped(''); }
    }); };
    const cancel = () => close();
    window.addEventListener('resize', re);
    window.addEventListener('scroll', re, true);
    window.addEventListener('pointerdown', cancel, true);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', re); window.removeEventListener('scroll', re, true); window.removeEventListener('pointerdown', cancel, true); };
  }, [active, close]);

  if (!on) return null;
  const m = active ? matchLabels(labels, typed) : null;
  const set = m ? new Set(m.matches) : null;
  return (
    <>
      {active && <div className="hints-overlay" aria-hidden="true">
        {cands.map((c, i) => {
          const hit = set!.has(i);
          const l = labels[i];
          return <span key={i} className={'hint' + (hit ? '' : ' dim')}
            style={{ left: Math.max(0, Math.min(c.rect.left, window.innerWidth - 24)), top: Math.max(0, Math.min(c.rect.top, window.innerHeight - 16)) }}>
            {hit && typed ? <><b>{l.slice(0, typed.length)}</b>{l.slice(typed.length)}</> : l}
          </span>;
        })}
      </div>}
      {help && <div className="hints-help" role="dialog" aria-label="Klaviatura yordami" onClick={() => setHelp(false)}>
        <div className="hints-card" onClick={(e) => e.stopPropagation()}>
          <div className="hints-title">Klaviatura rejimi</div>
          <table><tbody>{HELP_ROWS.map(([k, d]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{d}</td></tr>)}</tbody></table>
          <div className="hints-foot">Yozish maydonlarida va terminalda ishlamaydi. Sozlamalardan o‘chirish mumkin.</div>
        </div>
      </div>}
    </>
  );
}
