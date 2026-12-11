import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Image as ImageIcon, X } from 'lucide-react';
import { archSvg, layoutArch, type ProjectProgress } from '@gooma/shared';

type V = { x: number; y: number; k: number };
const clamp = (k: number) => Math.min(4, Math.max(0.1, k));

/** Faqat o'qish uchun arxitektura sxemasi: pinch-zoom, surish, SVG/PNG yuklab olish. */
export function ArchSheet({ progress, name, onClose }: { progress: ProjectProgress; name: string; onClose: () => void }) {
  const layout = useMemo(() => layoutArch(progress.modules), [progress.modules]);
  const svg = useMemo(() => archSvg(layout), [layout]);
  const box = useRef<HTMLDivElement>(null);
  const [v, setV] = useState<V>({ x: 0, y: 0, k: 1 });
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const last = useRef<{ d: number; cx: number; cy: number } | null>(null);

  useEffect(() => {
    const el = box.current; if (!el) return;
    const k = clamp(Math.min(el.clientWidth / layout.width, el.clientHeight / layout.height));
    setV({ k, x: (el.clientWidth - layout.width * k) / 2, y: (el.clientHeight - layout.height * k) / 2 });
  }, [layout]);

  const stat = () => {
    const p = [...ptrs.current.values()];
    const r = box.current!.getBoundingClientRect();
    if (p.length >= 2) return { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), cx: (p[0].x + p[1].x) / 2 - r.left, cy: (p[0].y + p[1].y) / 2 - r.top };
    return { d: 0, cx: p[0].x - r.left, cy: p[0].y - r.top };
  };
  const down = (e: React.PointerEvent) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); last.current = stat(); };
  const move = (e: React.PointerEvent) => {
    if (!ptrs.current.has(e.pointerId)) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s = stat(), l = last.current; last.current = s;
    if (!l) return;
    setV((o) => {
      const k = s.d && l.d ? clamp(o.k * (s.d / l.d)) : o.k;
      return { k, x: s.cx - ((l.cx - o.x) / o.k) * k, y: s.cy - ((l.cy - o.y) / o.k) * k };
    });
  };
  const up = (e: React.PointerEvent) => { ptrs.current.delete(e.pointerId); last.current = ptrs.current.size ? stat() : null; };

  const file = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'loyiha'}-arxitektura`;
  const save = (href: string, ext: string) => { const a = document.createElement('a'); a.href = href; a.download = `${file}.${ext}`; a.click(); };
  const dlSvg = () => { const u = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); save(u, 'svg'); setTimeout(() => URL.revokeObjectURL(u), 1000); };
  const dlPng = () => {
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = layout.width * 2; c.height = layout.height * 2; const g = c.getContext('2d')!; g.scale(2, 2); g.drawImage(img, 0, 0, layout.width, layout.height); save(c.toDataURL('image/png'), 'png'); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  };

  return (
    <div className="archsheet">
      <div className="between"><h3>Arxitektura</h3>
        <span className="archbtns"><button className="icon" aria-label="SVG yuklab olish" onClick={dlSvg}><Download size={16} /></button><button className="icon" aria-label="PNG yuklab olish" onClick={dlPng}><ImageIcon size={16} /></button><button className="icon" aria-label="Yopish" onClick={onClose}><X size={16} /></button></span></div>
      <div className="archbox" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div style={{ position: 'absolute', transformOrigin: '0 0', transform: `translate(${v.x}px, ${v.y}px) scale(${v.k})` }} dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
    </div>
  );
}
