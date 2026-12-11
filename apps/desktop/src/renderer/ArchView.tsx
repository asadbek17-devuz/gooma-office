import { useEffect, useMemo, useRef, useState } from 'react';
import { ROLES, archGroup, archJson, archReportHtml, archSvg, layoutArch, mdToHtml, upsertSxema, STATUS_LABEL, GROUP_COLOR, type ArchSaveRequest, type ProjectProgress, type Task } from '@gooma/shared';
import { Download, FileText, Maximize, Network, X, ZoomIn, ZoomOut } from 'lucide-react';
import { bridge } from './bridge';
import './arch.css';

const TST: Record<string, string> = { queued: 'Navbatda', in_progress: 'Ishda', testing: 'Testda', review: 'Tekshiruvda', done: 'Tayyor', failed: 'Xato', blocked: 'Bloklangan' };
const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'loyiha';

function pngBase64(svg: string, w: number, h: number): Promise<string> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2;
      const g = c.getContext('2d'); if (!g) { rej(new Error('canvas')); return; }
      g.scale(2, 2); g.drawImage(img, 0, 0, w, h);
      res(c.toDataURL('image/png').split(',')[1]);
    };
    img.onerror = () => rej(new Error('PNG yaratilmadi'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}

export function ArchView({ projectId, projectName, progress, tasks, onClose }: { projectId: string; projectName: string; progress: ProjectProgress | null; tasks: Task[]; onClose: () => void }) {
  const mods = progress?.modules ?? [];
  const layout = useMemo(() => layoutArch(mods), [mods]);
  const [tab, setTab] = useState<'diagram' | 'doc'>('diagram');
  const [hover, setHover] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [menu, setMenu] = useState(false);
  const [md, setMd] = useState('');
  const [msg, setMsg] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean; id: string | null } | null>(null);
  const touched = useRef(false);

  useEffect(() => { void (bridge.arch?.read(projectId) ?? Promise.resolve('')).then(setMd, () => setMd('')); }, [projectId, progress?.modules.length]);

  const fit = () => {
    const el = box.current; if (!el || !layout.width || !el.clientWidth) return;
    const k = Math.min(2.2, Math.max(0.2, Math.min((el.clientWidth * 0.94) / layout.width, (el.clientHeight * 0.94) / layout.height)));
    setView({ k, x: (el.clientWidth - layout.width * k) / 2, y: (el.clientHeight - layout.height * k) / 2 });
  };
  const fitRef = useRef(fit); fitRef.current = fit;
  useEffect(() => { if (!touched.current) fitRef.current(); }, [layout, tab, sel]);
  useEffect(() => {
    const el = box.current; if (!el || tab !== 'diagram') return;
    const ro = new ResizeObserver(() => { if (!touched.current) fitRef.current(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab, mods.length]);
  useEffect(() => {
    const el = box.current; if (!el || tab !== 'diagram') return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault(); touched.current = true;
      const r = el.getBoundingClientRect(); const px = e.clientX - r.left, py = e.clientY - r.top;
      setView((v) => { const k = Math.min(3, Math.max(0.15, v.k * Math.exp(-e.deltaY * 0.0015))); return { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k }; });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [tab, mods.length]);
  const zoom = (f: number) => { touched.current = true; const el = box.current; if (!el) return; const px = el.clientWidth / 2, py = el.clientHeight / 2; setView((v) => { const k = Math.min(3, Math.max(0.15, v.k * f)); return { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k }; }); };

  const idAt = (t: EventTarget | null) => (t as Element | null)?.closest?.('[data-id]')?.getAttribute('data-id') ?? null;
  const svg = useMemo(() => archSvg(layout, { highlight: hover, selected: sel }), [layout, hover, sel]);
  const cur = mods.find((m) => m.id === sel);
  const nameOf = (id: string) => mods.find((m) => m.id === id)?.name ?? id;

  const save = async (req: ArchSaveRequest) => {
    setMenu(false);
    if (!bridge.arch) { setMsg('Saqlash faqat ilovada ishlaydi'); setTimeout(() => setMsg(''), 3000); return; }
    const r = await bridge.arch.save(req);
    setMsg(r.ok ? `Saqlandi: ${r.path}` : r.canceled ? '' : `Xato: ${r.error ?? ''}`);
    if (r.ok || !r.canceled) setTimeout(() => setMsg(''), 5000);
  };
  const base = slug(projectName) + '-arxitektura';
  const fullMd = () => upsertSxema(md || `# ${projectName} — arxitektura\n`, mods);
  const exporters: [string, () => Promise<void>][] = [
    ['PDF hisobot', async () => save({ kind: 'pdf', defaultName: base, html: archReportHtml({ project: projectName, date: new Date().toLocaleDateString('uz-UZ'), mods, md }) })],
    ['PNG (2x)', async () => { try { await save({ kind: 'png', defaultName: base, base64: await pngBase64(archSvg(layout), layout.width, layout.height) }); } catch (e) { setMsg(String((e as Error).message)); } }],
    ['SVG', async () => save({ kind: 'svg', defaultName: base, text: archSvg(layout) })],
    ['Markdown (.md)', async () => save({ kind: 'md', defaultName: base, text: fullMd() })],
    ['JSON', async () => save({ kind: 'json', defaultName: base, text: archJson(projectName, mods) })],
  ];

  return (
    <div className="pgov archv">
      <div className="pghead">
        <h2><Network size={20} /> Arxitektura</h2>
        <div className="atabs">
          <button className={tab === 'diagram' ? 'on' : ''} onClick={() => setTab('diagram')}>Sxema</button>
          <button className={tab === 'doc' ? 'on' : ''} onClick={() => setTab('doc')}>ARXITEKTURA.md</button>
        </div>
        <div className="aspace" />
        {msg && <span className="tiny muted amsg">{msg}</span>}
        <div className="dlwrap">
          <button className="btn" disabled={!mods.length} onClick={() => setMenu((v) => !v)}><Download size={16} />Yuklab olish</button>
          {menu && <div className="dlmenu">{exporters.map(([l, f]) => <button key={l} onClick={() => void f()}>{l}</button>)}</div>}
        </div>
        <button className="sq" aria-label="Yopish" onClick={onClose}><X size={18} /></button>
      </div>
      {!mods.length ? <div className="pgempty">Arxitektor hali modullarni tuzmagan</div> : tab === 'diagram' ? (
        <div className="abody">
          <div className="acanvas" ref={box}
            onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false, id: idAt(e.target) }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d) { const dx = e.clientX - d.x, dy = e.clientY - d.y; if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true; if (d.moved) touched.current = true; if (d.moved) setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy })); }
              else { const id = idAt(e.target); if (id !== hover) setHover(id); }
            }}
            onPointerUp={(e) => { const d = drag.current; drag.current = null; if (d && !d.moved) setSel(d.id); }}
            onPointerLeave={() => setHover(null)}>
            <div className="asvg" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }} dangerouslySetInnerHTML={{ __html: svg }} />
            <div className="atools">
              <button className="sq" aria-label="Yaqinlashtirish" onClick={() => zoom(1.25)}><ZoomIn size={16} /></button>
              <button className="sq" aria-label="Uzoqlashtirish" onClick={() => zoom(0.8)}><ZoomOut size={16} /></button>
              <button className="sq" aria-label="Sig‘dirish" title="Sig‘dirish" onClick={() => { touched.current = false; fit(); }}><Maximize size={16} /></button>
            </div>
            <div className="alegend">{(['Frontend', 'Backend', 'Baza', 'Mobil', 'Boshqa'] as const).filter((g) => mods.some((m) => archGroup(m) === g)).map((g) => <span key={g}><i style={{ background: GROUP_COLOR[g] }} />{g}</span>)}</div>
          </div>
          {cur && (
            <aside className="adetail">
              <div className="between"><b>{cur.name}</b><button className="sq" aria-label="Yopish" onClick={() => setSel(null)}><X size={14} /></button></div>
              <p className="tiny muted">{cur.description}</p>
              <div className="arow"><span>Qatlam</span><b>{archGroup(cur)} · {cur.layer}</b></div>
              <div className="arow"><span>Mas’ul</span><b>{ROLES[cur.ownerRole]?.title ?? cur.ownerRole}</b></div>
              <div className="arow"><span>Holat</span><b>{STATUS_LABEL[cur.status]}</b></div>
              <div className="arow"><span>Bajarildi</span><b>{Math.round(cur.progress)}% · {cur.tasksDone}/{cur.tasksTotal}</b></div>
              <div className="arow"><span>Bog‘liq</span><b>{cur.dependsOn.map(nameOf).join(', ') || '—'}</b></div>
              <h4>Vazifalar</h4>
              {tasks.filter((t) => t.moduleId === cur.id).map((t) => <div className="atask" key={t.id}><span>{t.title}</span><em>{TST[t.status] ?? t.status}</em></div>)}
              {!tasks.some((t) => t.moduleId === cur.id) && <span className="tiny muted">Vazifalar hali yo‘q</span>}
            </aside>
          )}
        </div>
      ) : (
        <div className="adoc">{md ? <div className="md" dangerouslySetInnerHTML={{ __html: mdToHtml(md) }} /> : <div className="pgempty"><FileText size={18} /> ARXITEKTURA.md hali yozilmagan</div>}</div>
      )}
    </div>
  );
}
