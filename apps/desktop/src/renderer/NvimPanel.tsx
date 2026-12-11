import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { X } from 'lucide-react';
import { bridge } from './bridge';

interface Props { cwd: string; onClose: () => void; onExternal: () => void }

export function NvimPanel({ cwd, onClose, onExternal }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(() => Math.round(window.innerHeight * 0.45));
  const fitRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const nv = bridge.nvim; if (!nv) return;
    let dead = false; let id: string | null = null; const offs: (() => void)[] = [];
    const term = new Terminal({
      fontFamily: '"JetBrains Mono", monospace', fontSize: 13, cursorBlink: true,
      theme: { background: '#0B0B0C', foreground: '#EDEDED', cursor: '#FF5A1F' },
    });
    const fit = new FitAddon(); term.loadAddon(fit); term.open(host.current!);
    const doFit = () => { try { fit.fit(); if (id) nv.resize(id, term.cols, term.rows); } catch { /* o'lchamsiz */ } };
    fitRef.current = doFit;
    const ro = new ResizeObserver(doFit); ro.observe(host.current!);
    offs.push(() => ro.disconnect());
    offs.push(nv.onData((i, d) => { if (i === id) term.write(d); }));
    offs.push(nv.onExit((i) => { if (i === id) { id = null; onClose(); } }));
    term.onData((d) => { if (id) nv.write(id, d); });
    doFit();
    nv.open(cwd).then((i) => {
      if (i === 'external') { onExternal(); return; }
      if (dead) { nv.close(i); return; }
      id = i; doFit(); term.focus();
    }).catch(() => onClose());
    return () => { dead = true; offs.forEach((f) => f()); if (id) nv.close(id); term.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    const y0 = e.clientY, h0 = h;
    const mv = (m: PointerEvent) => setH(Math.max(120, Math.min(window.innerHeight - 160, h0 + (y0 - m.clientY))));
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); fitRef.current?.(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };

  return (
    <div className="nvim-panel" style={{ height: h }}>
      <div className="nvim-grip" onPointerDown={drag} />
      <div className="nvim-title"><span className="mono">Neovim · {cwd}</span>
        <button className="sq" aria-label="Yopish" onClick={onClose}><X size={16} /></button></div>
      <div className="nvim-term" ref={host} />
    </div>
  );
}
