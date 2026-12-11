// Arxitektura sxemasi: Mermaid matni, DAG joylashuvi, SVG, hisobot HTML. Sof funksiyalar (Claude chaqiruvisiz).
import { ROLES } from './index.js';
import type { ModuleInfo, ModuleStatus } from './index.js';

export type ArchModule = Pick<ModuleInfo, 'id' | 'name' | 'layer' | 'ownerRole' | 'status' | 'progress' | 'dependsOn'> & Partial<Pick<ModuleInfo, 'description' | 'tasksDone' | 'tasksTotal'>>;
export type ArchGroup = 'Frontend' | 'Backend' | 'Baza' | 'Mobil' | 'Boshqa';
export const ARCH_GROUPS: ArchGroup[] = ['Frontend', 'Backend', 'Baza', 'Mobil', 'Boshqa'];
export const GROUP_COLOR: Record<ArchGroup, string> = { Frontend: '#60a5fa', Backend: '#f59e0b', Baza: '#34d399', Mobil: '#c084fc', Boshqa: '#94a3b8' };
export const STATUS_COLOR: Record<ModuleStatus, string> = { planned: '#6b7280', in_progress: '#FF5A1F', testing: '#a78bfa', done: '#22c55e', blocked: '#ef4444' };
export const STATUS_LABEL: Record<ModuleStatus, string> = { planned: 'Rejada', in_progress: 'Ishda', testing: 'Testda', done: 'Tayyor', blocked: 'Bloklangan' };

export const SXEMA_START = '<!-- gooma:sxema -->';
export const SXEMA_END = '<!-- /gooma:sxema -->';

export function archGroup(m: Pick<ArchModule, 'layer' | 'ownerRole'>): ArchGroup {
  const l = m.layer.toLowerCase();
  if (m.ownerRole === 'mobile' || /mobil|mobile|android|ios/.test(l)) return 'Mobil';
  if (/baza|database|\bdb\b|sql/.test(l)) return 'Baza';
  if (/^ui$|frontend|front|web|dizayn|design/.test(l) || m.ownerRole === 'frontend' || m.ownerRole === 'designer') return 'Frontend';
  if (/api|backend|server|infra|deploy|integr|xavfsiz|security|test/.test(l) || m.ownerRole === 'backend') return 'Backend';
  return 'Boshqa';
}

const pct = (m: ArchModule) => Math.max(0, Math.min(100, Math.round(m.progress || 0)));
const ownerTitle = (m: ArchModule) => ROLES[m.ownerRole]?.title ?? String(m.ownerRole);
const clean = (s: string) => s.replace(/["\r\n]+/g, ' ').replace(/[<>]/g, '').trim();

/** `flowchart LR`: qatlam subgraph'lari, "Nom · 40%" yorliqlari, holat bo'yicha rang. */
export function archMermaid(mods: ArchModule[]): string {
  const idx = new Map(mods.map((m, i) => [m.id, i]));
  const L: string[] = ['flowchart LR'];
  for (const g of ARCH_GROUPS) {
    const mine = mods.filter((m) => archGroup(m) === g);
    if (!mine.length) continue;
    L.push(`  subgraph g_${g}["${g}"]`);
    for (const m of mine) L.push(`    m${idx.get(m.id)}["${clean(m.name)} · ${pct(m)}%"]`);
    L.push('  end');
  }
  for (const m of mods) for (const d of m.dependsOn) if (idx.has(d) && d !== m.id) L.push(`  m${idx.get(d)} --> m${idx.get(m.id)}`);
  for (const s of Object.keys(STATUS_COLOR) as ModuleStatus[]) L.push(`  classDef ${s} fill:#17171a,stroke:${STATUS_COLOR[s]},stroke-width:2px,color:#f4f4f5`);
  for (const s of Object.keys(STATUS_COLOR) as ModuleStatus[]) {
    const ids = mods.filter((m) => m.status === s).map((m) => `m${idx.get(m.id)}`);
    if (ids.length) L.push(`  class ${ids.join(',')} ${s}`);
  }
  return L.join('\n');
}

// ───────────── joylashuv ─────────────
export const NODE_W = 248, NODE_H = 104, GAP_X = 88, GAP_Y = 28, GAP_BAND = 64, PAD = 32;
const MAX_ASPECT = 2.6, TARGET_ASPECT = 1.6;
export interface ArchNode { id: string; mod: ArchModule; col: number; row: number; x: number; y: number; w: number; h: number }
export interface ArchEdge { from: string; to: string; path: string }
export interface ArchLayout { nodes: ArchNode[]; edges: ArchEdge[]; width: number; height: number }

export function layoutArch(mods: ArchModule[]): ArchLayout {
  const n = mods.length;
  const idx = new Map(mods.map((m, i) => [m.id, i]));
  const deps: number[][] = mods.map((m, i) => [...new Set(m.dependsOn.map((d) => idx.get(d)).filter((d): d is number => d !== undefined && d !== i))]);
  // sikllarni tashlab, eng uzun yo'l bo'yicha qatlamlash
  const col = new Array<number>(n).fill(-1); const state = new Array<number>(n).fill(0);
  const visit = (i: number): number => {
    if (col[i] >= 0) return col[i];
    if (state[i] === 1) return 0; // sikl
    state[i] = 1; let c = 0;
    for (const d of deps[i]) { if (state[d] === 1) continue; c = Math.max(c, visit(d) + 1); }
    state[i] = 2; col[i] = c; return c;
  };
  for (let i = 0; i < n; i++) visit(i);
  // sikl tufayli dep o'ngda qolsa, to'g'rilash
  deps.forEach((ds, i) => { deps[i] = ds.filter((d) => col[d] < col[i]); });
  const maxCol = n ? Math.max(...col) : 0;
  const cols: number[][] = Array.from({ length: maxCol + 1 }, () => []);
  for (let i = 0; i < n; i++) cols[col[i]].push(i);
  const outs: number[][] = mods.map(() => []);
  deps.forEach((ds, i) => ds.forEach((d) => outs[d].push(i)));
  const pos = new Array<number>(n).fill(0);
  const setPos = () => cols.forEach((c) => c.forEach((i, r) => { pos[i] = r; }));
  setPos();
  const bary = (i: number, nb: number[]) => (nb.length ? nb.reduce((a, d) => a + pos[d], 0) / nb.length : pos[i]);
  for (let sweep = 0; sweep < 4; sweep++) {
    const order = sweep % 2 === 0 ? cols.map((_, c) => c).slice(1) : cols.map((_, c) => c).slice(0, -1).reverse();
    for (const c of order) {
      const nb = sweep % 2 === 0 ? deps : outs;
      const keyed = cols[c].map((i, r) => ({ i, k: bary(i, nb[i]), r }));
      keyed.sort((a, b) => a.k - b.k || a.r - b.r);
      cols[c] = keyed.map((x) => x.i); setPos();
    }
  }
  const colH = cols.map((c) => (c.length ? c.length * NODE_H + (c.length - 1) * GAP_Y : 0));
  const C = cols.length;
  // juda uzun zanjir bo'lsa, qatlamlarni bir necha qatorga (band) o'raymiz
  const dims = (per: number) => {
    const bands = Math.ceil(C / per); const bh: number[] = [];
    for (let b = 0; b < bands; b++) bh.push(Math.max(0, ...colH.slice(b * per, (b + 1) * per)));
    return { bands, bh, w: PAD * 2 + Math.min(per, C) * NODE_W + (Math.min(per, C) - 1) * GAP_X, h: PAD * 2 + bh.reduce((a, b) => a + b, 0) + (bands - 1) * GAP_BAND };
  };
  let per = C;
  if (C > 1 && dims(C).w / dims(C).h > MAX_ASPECT) {
    let best = Infinity;
    for (let p = C - 1; p >= 1; p--) { const d = dims(p); const sc = Math.abs(Math.log(d.w / d.h / TARGET_ASPECT)); if (sc < best) { best = sc; per = p; } }
  }
  const D = dims(Math.max(1, per));
  const nodes: ArchNode[] = []; const at = new Map<string, ArchNode>();
  cols.forEach((c, ci) => c.forEach((i, r) => {
    const band = Math.floor(ci / per);
    const top = PAD + D.bh.slice(0, band).reduce((a, b) => a + b, 0) + band * GAP_BAND;
    const nd: ArchNode = { id: mods[i].id, mod: mods[i], col: ci, row: r, x: PAD + (ci % per) * (NODE_W + GAP_X), y: top + (D.bh[band] - colH[ci]) / 2 + r * (NODE_H + GAP_Y), w: NODE_W, h: NODE_H };
    nodes.push(nd); at.set(nd.id, nd);
  }));
  const edges: ArchEdge[] = [];
  deps.forEach((ds, i) => ds.forEach((d) => {
    const a = at.get(mods[d].id)!, b = at.get(mods[i].id)!;
    if (Math.floor(a.col / per) !== Math.floor(b.col / per)) {
      const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y, dy = Math.max(40, (y2 - y1) / 2);
      edges.push({ from: a.id, to: b.id, path: `M${x1} ${y1} C${x1} ${y1 + dy} ${x2} ${y2 - dy} ${x2} ${y2}` });
      return;
    }
    const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2, dx = Math.max(30, (x2 - x1) / 2);
    edges.push({ from: a.id, to: b.id, path: `M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}` });
  }));
  return { nodes, edges, width: n ? D.w : PAD * 2, height: n ? D.h : PAD * 2 };
}

// ───────────── SVG ─────────────
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const FONT = "system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
export interface SvgOpts { theme?: 'dark' | 'light'; highlight?: string | null; selected?: string | null; background?: boolean }

/** Mustaqil SVG (inline uslublar, tashqi resurssiz): eksport va ekranda chizish uchun bir xil. */
export function archSvg(layout: ArchLayout, o: SvgOpts = {}): string {
  const dark = (o.theme ?? 'dark') === 'dark';
  const C = dark
    ? { bg: '#0b0b0c', card: '#17171a', text: '#f4f4f5', dim: '#a1a1aa', track: '#2a2a2e', edge: '#52525b' }
    : { bg: '#ffffff', card: '#f8fafc', text: '#111827', dim: '#6b7280', track: '#e5e7eb', edge: '#9ca3af' };
  const hl = o.highlight ?? null;
  const rel = new Set<string>();
  if (hl) { rel.add(hl); for (const e of layout.edges) { if (e.from === hl) rel.add(e.to); if (e.to === hl) rel.add(e.from); } }
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" font-family="${esc(FONT)}">`);
  out.push(`<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${C.edge}"/></marker><marker id="arrh" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#FF5A1F"/></marker></defs>`);
  if (o.background !== false) out.push(`<rect width="${layout.width}" height="${layout.height}" fill="${C.bg}"/>`);
  for (const e of layout.edges) {
    const on = hl && (e.from === hl || e.to === hl);
    out.push(`<path d="${e.path}" fill="none" stroke="${on ? '#FF5A1F' : C.edge}" stroke-width="${on ? 2.4 : 1.6}" opacity="${hl && !on ? 0.18 : 1}" marker-end="url(#${on ? 'arrh' : 'arr'})"/>`);
  }
  for (const nd of layout.nodes) {
    const m = nd.mod, g = archGroup(m), gc = GROUP_COLOR[g], sc = STATUS_COLOR[m.status], p = pct(m);
    const dim = hl && !rel.has(nd.id);
    const sel = o.selected === nd.id || hl === nd.id;
    const bw = nd.w - 40;
    out.push(`<g data-id="${esc(nd.id)}" opacity="${dim ? 0.3 : 1}" style="cursor:pointer" transform="translate(${nd.x} ${nd.y})">`
      + `<title>${esc(m.name)} — ${p}% · ${STATUS_LABEL[m.status]}</title>`
      + `<rect width="${nd.w}" height="${nd.h}" rx="12" fill="${C.card}" stroke="${sel ? '#FF5A1F' : sc}" stroke-width="${sel ? 2.6 : 1.4}"/>`
      + `<rect x="0" y="14" width="6" height="${nd.h - 28}" rx="2" fill="${gc}"/>`
      + `<text x="20" y="31" font-size="18" font-weight="700" fill="${C.text}">${esc(trunc(m.name, 20))}</text>`
      + `<text x="20" y="53" font-size="13" fill="${C.dim}">${esc(g)} · ${esc(trunc(ownerTitle(m), 18))}</text>`
      + `<rect x="20" y="64" width="${bw}" height="10" rx="5" fill="${C.track}"/>`
      + `<rect x="20" y="64" width="${Math.max(0, (bw * p) / 100)}" height="10" rx="5" fill="${sc}"/>`
      + `<text x="20" y="94" font-size="13" font-weight="600" fill="${sc}">${esc(STATUS_LABEL[m.status])}</text>`
      + `<text x="${nd.w - 16}" y="94" font-size="14" font-weight="700" text-anchor="end" fill="${C.text}">${p}%</text>`
      + `</g>`);
  }
  out.push('</svg>');
  return out.join('');
}

// ───────────── Markdown ─────────────
const stripMarkers = (md: string) => {
  const a = md.indexOf(SXEMA_START); const b = md.indexOf(SXEMA_END);
  return a >= 0 && b > a ? [md.slice(0, a), md.slice(b + SXEMA_END.length)] as const : null;
};
export function sxemaSection(mods: ArchModule[]): string {
  return `${SXEMA_START}\n## Sxema\n\n\`\`\`mermaid\n${archMermaid(mods)}\n\`\`\`\n${SXEMA_END}`;
}
/** "## Sxema" bo'limini qo'yadi yoki almashtiradi (markerlar orasida; takroriy chaqirish natijani o'zgartirmaydi). */
export function upsertSxema(md: string, mods: ArchModule[]): string {
  const sec = sxemaSection(mods);
  const parts = stripMarkers(md);
  if (parts) return parts[0] + sec + parts[1];
  return md.replace(/\s*$/, '') + '\n\n' + sec + '\n';
}

export function archJson(project: string, mods: ArchModule[]): string {
  const name = new Map(mods.map((m) => [m.id, m.name]));
  return JSON.stringify({
    project, generatedAt: new Date().toISOString(),
    modules: mods.map((m) => ({ id: m.id, name: m.name, layer: m.layer, group: archGroup(m), owner: ownerTitle(m), ownerRole: m.ownerRole, status: m.status, progress: pct(m), dependsOn: m.dependsOn.map((d) => name.get(d) ?? d), tasksDone: m.tasksDone ?? 0, tasksTotal: m.tasksTotal ?? 0 })),
  }, null, 2);
}

/** Xavfsiz minimal Markdown → HTML: hamma matn escape qilinadi, xom HTML o'tmaydi, havolalar matn bo'lib qoladi. */
export function mdToHtml(md: string): string {
  const inline = (s: string) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  const lines = md.replace(/<!--.*?-->/g, '').split(/\r?\n/); const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const ln = lines[i];
    if (/^```/.test(ln)) { const buf: string[] = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`); continue; }
    const h = ln.match(/^(#{1,4})\s+(.*)$/); if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(ln) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) {
      const cells = (r: string) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(ln); i += 2; const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`); continue;
    }
    if (/^\s*[-*]\s+/.test(ln)) { const it: string[] = []; while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) it.push(`<li>${inline(lines[i++].replace(/^\s*[-*]\s+/, ''))}</li>`); out.push(`<ul>${it.join('')}</ul>`); continue; }
    if (/^\s*\d+\.\s+/.test(ln)) { const it: string[] = []; while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) it.push(`<li>${inline(lines[i++].replace(/^\s*\d+\.\s+/, ''))}</li>`); out.push(`<ol>${it.join('')}</ol>`); continue; }
    if (!ln.trim()) { i++; continue; }
    const p: string[] = []; while (i < lines.length && lines[i].trim() && !/^(```|#{1,4}\s|\s*[-*]\s|\s*\d+\.\s|\s*\|)/.test(lines[i])) p.push(lines[i++]);
    if (!p.length) { out.push(`<p>${inline(ln)}</p>`); i++; } else out.push(`<p>${inline(p.join(' '))}</p>`);
  }
  return out.join('\n');
}

/** PDF uchun to'liq hisobot HTML (oflayn: tashqi resurs yo'q, tizim shriftlari). */
export function archReportHtml(o: { project: string; date: string; mods: ArchModule[]; md: string }): string {
  const layout = layoutArch(o.mods);
  const svg = archSvg(layout, { theme: 'light' });
  const nm = new Map(o.mods.map((m) => [m.id, m.name]));
  const rows = o.mods.map((m) => `<tr><td>${esc(m.name)}</td><td>${archGroup(m)}</td><td>${esc(ownerTitle(m))}</td><td>${STATUS_LABEL[m.status]}</td><td>${pct(m)}%</td><td>${esc(m.dependsOn.map((d) => nm.get(d) ?? d).join(', ') || '—')}</td></tr>`).join('');
  const body = mdToHtml(o.md.replace(/<!-- gooma:sxema -->[\s\S]*?<!-- \/gooma:sxema -->/, ''));
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${esc(o.project)} — arxitektura</title><style>
@page{size:A4;margin:16mm}body{font-family:${FONT};color:#111827;font-size:12px;line-height:1.5}
h1{font-size:26px;margin:0 0 4px}h2{font-size:17px;margin:22px 0 8px;border-bottom:2px solid #FF5A1F;padding-bottom:3px}h3{font-size:14px}
.meta{color:#6b7280;margin-bottom:18px}.dia{page-break-inside:avoid;text-align:center}.dia svg{max-width:100%;height:auto}
table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border:1px solid #d1d5db;padding:4px 7px;text-align:left;vertical-align:top}th{background:#f3f4f6}
code,pre{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px}pre{background:#f3f4f6;padding:8px;white-space:pre-wrap}
</style></head><body><h1>${esc(o.project)} — arxitektura</h1><div class="meta">Sana: ${esc(o.date)} · Modullar: ${o.mods.length}</div>
<h2>Sxema</h2><div class="dia">${svg}</div>
<h2>Modullar jadvali</h2><table><thead><tr><th>Modul</th><th>Qatlam</th><th>Mas’ul</th><th>Holat</th><th>Bajarildi</th><th>Bog‘liq</th></tr></thead><tbody>${rows}</tbody></table>
<h2>Arxitektura hujjati</h2>${body}</body></html>`;
}
