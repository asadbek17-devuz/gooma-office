import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ROLES, type ApprovalRequest, type ClaudeLimits, type PmChoice, type PmReport, type Project, type Task } from '@gooma/shared';
import { Check, CheckSquare, ChevronDown, ChevronRight, Loader2, Paperclip, ShieldQuestion, Square, X, XSquare, ArrowDown } from 'lucide-react';
import { bridge } from './bridge';
import type { OfficeState, TItem } from './state';
import { WhoDoes } from './WhoDoes';
import { StepHeader, deriveStatus, STEPS } from './Status';
import { hhmm, left, tone } from './LimitPill';
import { syncFoot } from './SyncPill';
import { fmtMin } from './format';
import { PlanCard } from './PlanCard';

// ── Rasm biriktirish ──
const MAX_IMG = 10 * 1024 * 1024, MAX_IMGS = 5;
const IMG_OK = /^image\/(png|jpeg|gif|webp)$/;
const ATT_LINE = /^Rasm fayli: (\.gooma\/attachments\/\S+)$/gm;
/** Yuborilgan rasmlarning kichik ko'rinishi (faqat shu sessiya xotirasida). */
const thumbs = new Map<string, string>();
type Att = { id: number; name: string; mime: string; url: string };
const readDataUrl = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
/** Xabar matnidan "Rasm fayli:" qatorlarini ajratadi. */
const splitAtt = (text: string) => { const rel: string[] = []; const body = text.replace(ATT_LINE, (_m, r: string) => { rel.push(r); return ''; }).replace(/\n{2,}$/g, '').trim(); return { body, rel }; };

// ── Slash buyruqlar ──
const COMMANDS = [
  { name: 'holat', desc: 'Loyiha holati qisqacha' },
  { name: 'vazifalar', desc: 'Vazifalar ro‘yxati' },
  { name: 'hisobot', desc: 'Oxirgi PM hisoboti' },
  { name: 'limit', desc: 'Claude limiti' },
  { name: 'pauza', desc: 'Loyihani to‘xtatish' },
  { name: 'davom', desc: 'Pauzadan davom etish' },
  { name: 'jamoa', desc: 'Jamoani sozlash' },
  { name: 'tozalash', desc: 'Ekranni tozalash' },
  { name: 'yordam', desc: 'Buyruqlar ro‘yxati' },
];

type Local =
  | { kind: 'status'; lines: string[] }
  | { kind: 'tasks'; tasks: Task[] }
  | { kind: 'report'; report: PmReport | null }
  | { kind: 'limits'; limits: ClaudeLimits | null }
  | { kind: 'help' }
  | { kind: 'hint'; text: string };
type Row = { key: string; at: number; it: TItem } | { key: string; at: number; local: Local };

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
const TASK_ST: Record<string, string> = { queued: 'navbatda', in_progress: 'ishda', testing: 'testda', review: 'tekshiruvda', done: 'tayyor', failed: 'xato', blocked: 'bloklangan' };

function TaskIcon({ t }: { t: Task }) {
  if (t.status === 'done') return <CheckSquare size={15} className="ti done" />;
  if (t.status === 'failed') return <XSquare size={15} className="ti fail" />;
  if (t.status === 'in_progress' || t.status === 'testing' || t.status === 'review') return <Loader2 size={15} className="ti run spin" />;
  return <Square size={15} className="ti" />;
}
function Todo({ tasks, title = 'Vazifalar' }: { tasks: Task[]; title?: string }) {
  const done = tasks.filter((t) => t.status === 'done').length;
  return (
    <div className="blk todo" role="group" aria-label={title}>
      <div className="bhead"><b>{title}</b><span className="dim mono">({done}/{tasks.length})</span></div>
      <ul>
        {tasks.map((t) => (
          <li key={t.id} className={t.status}>
            <TaskIcon t={t} /><span className="tt">{t.title}</span>
            {(t.status === 'in_progress' || t.status === 'failed') && <span className="dim mono">{t.status === 'failed' ? 'xato' : t.progress + '%'}</span>}
          </li>
        ))}
        {tasks.length === 0 && <li className="dim">Vazifalar hali yo‘q</li>}
      </ul>
    </div>
  );
}

function Report({ r, open: o0 = false }: { r: PmReport; open?: boolean }) {
  const [open, setOpen] = useState(o0);
  const time = new Date(r.at);
  return (
    <div className="blk report">
      <button type="button" className="bhead btn0" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}<b>PM hisoboti</b>
        <span className="dim mono">{isNaN(+time) ? '' : hhmm(time.getTime() / 1000)} · {r.summary.length} band</span>
      </button>
      {!open && <div className="dim prev">{r.summary[0]}</div>}
      {open && <div className="rbody">
        <ul>{r.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
        {r.needsFromUser.length > 0 && <div className="needs"><b>Sizdan kerak:</b><ul>{r.needsFromUser.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
      </div>}
    </div>
  );
}

function Ask({ choice, answer, active, hi, onHi, onPick, onOther, customMode }: {
  choice: PmChoice; answer?: string; active: boolean; hi: number; onHi: (i: number) => void;
  onPick: (o: string) => void; onOther: () => void; customMode: boolean;
}) {
  const q = choice.question.replace(/\?$/, '');
  if (answer !== undefined) return <div className="ans"><Check size={14} strokeWidth={3} className="ok" /><span>{q}:</span> <b>{answer || '—'}</b></div>;
  if (!active) return <div className="ask queued"><div className="aq"><i className="bul dimb" />{choice.question}<span className="dim"> · navbatda</span></div></div>;
  const n = choice.options.length;
  return (
    <div className="ask" role="listbox" aria-label={choice.question}>
      <div className="aq"><i className="bul or" /><b>{choice.question}</b></div>
      {choice.advice && <div className="dim adv">{choice.advice}</div>}
      <ul>
        {choice.options.map((o, i) => (
          <li key={o.id}>
            <button type="button" role="option" aria-selected={hi === i} className={'ao' + (hi === i ? ' hi' : '')}
              onMouseEnter={() => onHi(i)} onClick={() => onPick(o.id)}>
              <span className="n mono">{i + 1}.</span><span>{o.title}{o.recommended ? ' (Tavsiya)' : ''}</span>
            </button>
            {hi === i && o.detail && <div className="od dim">{o.detail}</div>}
          </li>
        ))}
        {choice.allowCustom && (
          <li>
            <button type="button" role="option" aria-selected={hi === n} className={'ao' + (hi === n ? ' hi' : '')} onMouseEnter={() => onHi(n)} onClick={onOther}>
              <span className="n mono">{n + 1}.</span><span>Boshqa (o‘zim yozaman)</span>
            </button>
            {customMode && <div className="od dim">Javobingizni pastga yozib Enter bosing · Esc bekor</div>}
          </li>
        )}
      </ul>
      <div className="dim akeys mono">↑↓ tanlash · Enter tasdiqlash · 1–{Math.min(9, n + (choice.allowCustom ? 1 : 0))} raqam</div>
    </div>
  );
}

type Block =
  | { t: 'row'; row: Row }
  | { t: 'group'; key: string; agentId: string; items: { tool?: Extract<TItem, { k: 'tool' }>; res: Extract<TItem, { k: 'res' }>[] }[] };

export interface TerminalProps {
  project: Project; state: OfficeState; limits: ClaudeLimits | null; paused: boolean;
  approval: ApprovalRequest | null;
  onTogglePause: () => void; onTeam: () => void; toast: (m: string) => void;
  onAnswerApproval: (ok: boolean) => void; onChoiceDone: (id: string, answer?: string) => void;
  recipient: string | null; onRecipient: (id: string | null) => void; focusTick: number;
}

export function Terminal({ project, state, limits, paused, approval, onTogglePause, onTeam, toast, onAnswerApproval, onChoiceDone, recipient, onRecipient, focusTick }: TerminalProps) {
  const [pickOpen, setPickOpen] = useState(false);
  const [asel, setAsel] = useState(0);
  const [text, setText] = useState('');
  const [locals, setLocals] = useState<Row[]>([]);
  const [clearedAt, setClearedAt] = useState(0);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [hi, setHi] = useState(0);
  const [custom, setCustom] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [stuck, setStuck] = useState(true);
  const [atts, setAtts] = useState<Att[]>([]);
  const [sending, setSending] = useState(false);
  const fileIn = useRef<HTMLInputElement>(null);
  const attSeq = useRef(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const sc = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const hist = useRef<{ list: string[]; i: number; draft: string }>({ list: [], i: -1, draft: '' });
  const seq = useRef(0);
  const hkey = 'gooma.hist.' + project.id;

  useEffect(() => {
    try { hist.current.list = JSON.parse(localStorage.getItem(hkey) ?? '[]'); } catch { hist.current.list = []; }
  }, [hkey]);
  useEffect(() => { ta.current?.focus(); }, []);
  useEffect(() => { if (focusTick) ta.current?.focus(); }, [focusTick]);

  const active = state.choices[0];
  useEffect(() => { setHi(Math.max(0, active?.options.findIndex((o) => o.recommended) ?? 0)); setCustom(null); }, [active?.id]);

  const ds = deriveStatus(state.progress, state.agents, state.choices.length);
  const pg = state.progress;

  const addLocal = useCallback((local: Local) => {
    const n = ++seq.current;
    setLocals((l) => [...l, { key: 'l' + n, at: Date.now() + n / 1000, local }].slice(-30));
  }, []);

  // ── Qatorlarni birlashtirish va guruhlash ──
  const blocks = useMemo<Block[]>(() => {
    const rows: Row[] = [...state.transcript.map((it) => ({ key: 't' + it.id, at: it.at, it })), ...locals]
      .filter((r) => r.at > clearedAt).sort((a, b) => a.at - b.at);
    const out: Block[] = [];
    for (const row of rows) {
      const it = 'it' in row ? row.it : null;
      if (it && (it.k === 'tool' || it.k === 'res')) {
        const last = out[out.length - 1];
        if (last && last.t === 'group' && last.agentId === it.agentId) {
          if (it.k === 'tool') last.items.push({ tool: it, res: [] });
          else (last.items[last.items.length - 1] ??= { res: [] }).res.push(it);
        } else out.push({ t: 'group', key: row.key, agentId: it.agentId, items: it.k === 'tool' ? [{ tool: it, res: [] }] : [{ res: [it] }] });
      } else out.push({ t: 'row', row });
    }
    return out;
  }, [state.transcript, locals, clearedAt]);

  // ── Avto-scroll ──
  useLayoutEffect(() => {
    const el = sc.current; if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [blocks, approval, hi, open]);
  const onScroll = () => {
    const el = sc.current!; const near = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    stick.current = near; setStuck(near);
  };
  const toBottom = () => { const el = sc.current!; el.scrollTop = el.scrollHeight; stick.current = true; setStuck(true); };

  // ── Textarea auto-grow ──
  useLayoutEffect(() => {
    const el = ta.current; if (!el) return;
    el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 148) + 'px';
  }, [text]);

  const agentOf = (id: string) => {
    const a = state.agents[id];
    return { name: a?.name ?? id, color: a ? ROLES[a.role]?.color ?? '#9A9AA2' : '#9A9AA2' };
  };

  // ── Amallar ──
  const pickOption = (c: PmChoice, optionId: string) => {
    void bridge.send({ type: 'pm.choose', projectId: project.id, choiceId: c.id, optionId });
    onChoiceDone(c.id, c.options.find((o) => o.id === optionId)?.title ?? '');
  };
  const pickCustom = (c: PmChoice, t: string) => {
    void bridge.send({ type: 'pm.choose', projectId: project.id, choiceId: c.id, custom: t });
    onChoiceDone(c.id, t); setCustom(null);
  };
  const startOther = () => { if (active?.allowCustom) { setCustom(active.id); setHi(active.options.length); ta.current?.focus(); } };

  const run = (name: string) => {
    switch (name) {
      case 'holat': {
        const done = state.tasks.filter((t) => t.status === 'done').length;
        addLocal({ kind: 'status', lines: [
          `Faza: ${pg ? STEPS[ds.step] : '—'} · ${Math.round(pg?.progress ?? 0)}%${pg && pg.remainingMin > 0 ? ` · ~${fmtMin(pg.remainingMin)} qoldi` : ''}`,
          `Agentlar: ${ds.active} ta ishlayapti / ${Object.keys(state.agents).length} ta jami`,
          `Vazifalar: ${done}/${state.tasks.length} · Savollar: ${state.choices.length} kutmoqda`,
          paused ? 'Loyiha pauzada' : ds.line,
        ] }); break;
      }
      case 'vazifalar': addLocal({ kind: 'tasks', tasks: state.tasks }); break;
      case 'hisobot': addLocal({ kind: 'report', report: state.report }); break;
      case 'limit': addLocal({ kind: 'limits', limits }); break;
      case 'pauza': if (!paused) { onTogglePause(); toast('Pauza — davom etish uchun /davom'); } else addLocal({ kind: 'hint', text: 'Loyiha allaqachon pauzada' }); break;
      case 'davom': if (paused) { onTogglePause(); toast('Davom etmoqda'); } else addLocal({ kind: 'hint', text: 'Loyiha pauzada emas' }); break;
      case 'jamoa': onTeam(); break;
      case 'tozalash': setClearedAt(Date.now() + 1); setLocals([]); break;
      case 'yordam': addLocal({ kind: 'help' }); break;
      default: addLocal({ kind: 'hint', text: `Noma’lum buyruq: /${name} — /yordam bilan ko‘ring` });
    }
  };

  const pushHist = (t: string) => {
    const l = hist.current.list.filter((x) => x !== t); l.push(t);
    hist.current.list = l.slice(-50); hist.current.i = -1;
    try { localStorage.setItem(hkey, JSON.stringify(hist.current.list)); } catch { /* ignore */ }
  };
  const addFiles = async (files: File[]) => {
    const imgs = files.filter((f) => IMG_OK.test(f.type));
    if (!imgs.length) { if (files.length) toast('Faqat rasm (PNG, JPEG, GIF, WebP) biriktirish mumkin'); return; }
    const room = MAX_IMGS - atts.length;
    if (room <= 0) { toast(`Ko‘pi bilan ${MAX_IMGS} ta rasm`); return; }
    const add: Att[] = [];
    for (const f of imgs.slice(0, room)) {
      if (f.size > MAX_IMG) { toast(`“${f.name || 'rasm'}” juda katta (eng ko‘pi 10 MB)`); continue; }
      try { add.push({ id: ++attSeq.current, name: f.name || 'rasm.' + f.type.slice(6), mime: f.type, url: await readDataUrl(f) }); } catch { toast('Rasmni o‘qib bo‘lmadi'); }
    }
    if (imgs.length > room) toast(`Ko‘pi bilan ${MAX_IMGS} ta rasm`);
    if (add.length) setAtts((a) => [...a, ...add].slice(0, MAX_IMGS));
  };
  const onPaste = (e: React.ClipboardEvent) => {
    const files = [...e.clipboardData.items].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).filter((f): f is File => !!f);
    if (files.length) { e.preventDefault(); void addFiles(files); }
  };
  const onDrop = (e: React.DragEvent) => { if (e.dataTransfer.files.length) { e.preventDefault(); void addFiles([...e.dataTransfer.files]); } };
  const submit = async () => {
    if (sending) return;
    if (atts.length && !custom && !text.trim().startsWith('/')) {
      if (!bridge.attach) { toast('Rasm biriktirish bu rejimda ishlamaydi'); return; }
      setSending(true);
      const lines: string[] = [];
      try {
        for (const a of atts) {
          const r = await bridge.attach.save(project.id, a.name, a.mime, a.url.slice(a.url.indexOf(',') + 1));
          if (!r.ok || !r.rel) { toast(r.error ?? 'Rasmni saqlab bo‘lmadi'); setSending(false); return; }
          thumbs.set(r.rel, a.url); lines.push(`Rasm fayli: ${r.rel}`);
        }
      } catch { toast('Rasmni saqlab bo‘lmadi'); setSending(false); return; }
      const base = text.trim() || 'Ilova qilingan rasmga qarab vazifani bajaring.';
      setAtts([]); setSending(false);
      route(`${base}\n\n${lines.join('\n')}`);
      return;
    }
    route(text.trim());
  };
  const route = (t: string) => {
    if (!t) return;
    pushHist(t); setText(''); setDismissed(false); setSel(0);
    if (custom && active && active.id === custom) { pickCustom(active, t); return; }
    if (t.startsWith('/')) { run(t.slice(1).split(/\s+/)[0].toLowerCase()); return; }
    const at = /^@(\S+)\s+([\s\S]+)$/.exec(t);
    const byTag = at ? agentList.filter((a) => norm(a.name) === norm(at[1])) : [];
    if (at && byTag.length === 1) { onRecipient(byTag[0].id); void bridge.send({ type: 'agent.message', projectId: project.id, agentId: byTag[0].id, text: at[2].trim() }); return; }
    if (recipient && state.agents[recipient]) { void bridge.send({ type: 'agent.message', projectId: project.id, agentId: recipient, text: t }); return; }
    void bridge.send({ type: 'user.prompt', projectId: project.id, text: t });
  };
  const choose = (id: string | null) => { onRecipient(id); setPickOpen(false); setAsel(0); ta.current?.focus(); };

  const agentList = useMemo(() => Object.values(state.agents).filter((a) => a.role !== 'pm'), [state.agents]);
  const atQ = text.startsWith('@') && !/\s/.test(text) ? norm(text.slice(1)) : null;
  const aMatches = pickOpen ? agentList : atQ !== null ? agentList.filter((a) => norm(a.name).startsWith(atQ) || norm(ROLES[a.role].title).startsWith(atQ)) : [];
  const apopup = aMatches.length > 0;
  const aI = Math.min(asel, Math.max(0, aMatches.length - 1));
  const rAgent = recipient ? state.agents[recipient] : undefined;
  const slashQ = text.startsWith('/') && !/\s/.test(text) ? text.slice(1).toLowerCase() : null;
  const matches = slashQ !== null && !dismissed ? COMMANDS.filter((c) => c.name.startsWith(slashQ)) : [];
  const popup = matches.length > 0;
  const selI = Math.min(sel, Math.max(0, matches.length - 1));

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    const empty = text === '';
    if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); run('tozalash'); return; }
    if (apopup) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setAsel((aI + 1) % aMatches.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAsel((aI - 1 + aMatches.length) % aMatches.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); if (atQ !== null) setText(''); choose(aMatches[aI].id); return; }
      if (e.key === 'Escape') { e.preventDefault(); setPickOpen(false); if (atQ !== null) setText(''); return; }
    }
    if (empty && recipient && (e.key === 'Escape' || e.key === 'Backspace')) { e.preventDefault(); onRecipient(null); return; }
    if (popup) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSel((selI + 1) % matches.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSel((selI - 1 + matches.length) % matches.length); return; }
      if (e.key === 'Tab') { e.preventDefault(); setText('/' + matches[selI].name + ' '); return; }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); setText(''); setSel(0); run(matches[selI].name); return; }
      if (e.key === 'Escape') { e.preventDefault(); setDismissed(true); return; }
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (custom) { setCustom(null); return; }
      if (!paused) { onTogglePause(); toast('Pauza — davom etish uchun /davom'); }
      return;
    }
    if (empty && active) {
      const n = active.options.length + (active.allowCustom ? 1 : 0);
      if (e.key === 'ArrowDown') { e.preventDefault(); setHi((hi + 1) % n); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setHi((hi - 1 + n) % n); return; }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (hi < active.options.length) pickOption(active, active.options[hi].id); else startOther();
        return;
      }
      if (/^[1-9]$/.test(e.key) && +e.key <= n) {
        e.preventDefault();
        const i = +e.key - 1;
        if (i < active.options.length) pickOption(active, active.options[i].id); else startOther();
        return;
      }
    }
    if (empty && approval && /^[yn]$/i.test(e.key)) { e.preventDefault(); onAnswerApproval(e.key.toLowerCase() === 'y'); return; }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); return; }
    const el = e.currentTarget;
    const h = hist.current;
    if (e.key === 'ArrowUp' && !e.shiftKey && el.selectionStart === 0 && el.selectionEnd === 0 && h.list.length) {
      e.preventDefault();
      if (h.i === -1) { h.draft = text; h.i = h.list.length - 1; } else h.i = Math.max(0, h.i - 1);
      setText(h.list[h.i]);
    } else if (e.key === 'ArrowDown' && !e.shiftKey && h.i !== -1 && el.selectionStart === text.length) {
      e.preventDefault();
      if (h.i >= h.list.length - 1) { h.i = -1; setText(h.draft); } else { h.i++; setText(h.list[h.i]); }
    }
  };

  // ── Render ──
  const placeholder = rAgent ? `${rAgent.name} ga yozing…` : custom ? 'Javobingizni yozing…'
    : active ? 'Raqam yoki ↑/↓ + Enter bilan javob bering, yoki yozing'
    : paused ? 'Pauzada — davom etish uchun /davom'
    : ds.building ? 'Qo‘shimcha talab yoki savol yozing · / buyruqlar' : 'PM ga yozing — masalan: savatga promo-kod qo‘sh';

  const renderItem = (row: Row, prev?: Row) => {
    if ('local' in row) {
      const l = row.local;
      switch (l.kind) {
        case 'status': return <div className="blk loc">{l.lines.map((x, i) => <div key={i} className={i === 0 ? 'b1' : 'dim'}>{x}</div>)}</div>;
        case 'tasks': return <Todo tasks={l.tasks} />;
        case 'report': return l.report ? <Report r={l.report} open /> : <div className="hint dim">Hisobot hali yo‘q</div>;
        case 'limits': {
          const f = l.limits?.fiveHour, w = l.limits?.sevenDay;
          return <div className="blk loc">{f || w ? <>
            {f && <div>5 soatlik: <b style={{ color: tone(left(f)!) }}>{100 - left(f)!}% ishlatildi</b> <span className="dim">({left(f)}% qoldi)</span> <span className="dim">· {hhmm(f.resetsAt)} da yangilanadi</span></div>}
            {w && <div>Haftalik: <b style={{ color: tone(left(w)!) }}>{100 - left(w)!}% ishlatildi</b> <span className="dim">({left(w)}% qoldi)</span></div>}
          </> : <div className="dim">Birinchi agent ishlagandan keyin ko‘rinadi</div>}</div>;
        }
        case 'help': return <div className="blk loc help">{COMMANDS.map((c) => <div key={c.name}><b className="mono">/{c.name}</b><span className="dim">{c.desc}</span></div>)}
          <div className="dim keys">Enter yuborish · Shift+Enter yangi qator · ↑/↓ tarix · Esc pauza · Ctrl+L tozalash</div></div>;
        case 'hint': return <div className="hint dim">{l.text}</div>;
      }
    }
    const it = row.it;
    switch (it.k) {
      case 'user': {
        const { body, rel } = splitAtt(it.text);
        return <div className="umsg"><span className="chev mono">&gt;</span><span>{it.to && <b className="mono">@{it.to} </b>}{body}
          {rel.length > 0 && <span className="uatt">{rel.map((r) => thumbs.get(r) ? <img key={r} src={thumbs.get(r)} alt="Biriktirilgan rasm" /> : <span key={r} className="dim mono">{r.split('/').pop()}</span>)}</span>}</span></div>;
      }
      case 'say': {
        const same = prev && 'it' in prev && prev.it.k === 'say' && prev.it.who === it.who;
        return <div className="say">{!same && <span className="atag" style={{ color: it.color ?? 'var(--orange-2)', borderColor: it.color ?? 'var(--orange-2)' }}>{it.task ? `${it.who} · ${it.task}` : it.who}</span>}<p>{it.text}</p></div>;
      }
      case 'err': return <div className="tres err"><span className="elbow" />{it.text}</div>;
      case 'ask': {
        const isActive = active?.id === it.choice.id;
        return <Ask choice={it.choice} answer={it.answer} active={isActive} hi={hi} onHi={setHi} customMode={custom === it.choice.id}
          onPick={(o) => pickOption(it.choice, o)} onOther={startOther} />;
      }
      case 'todo': return <Todo tasks={state.tasks} />;
      case 'plan': {
        const cur = state.proposal && state.transcript.filter((t) => t.k === 'plan').at(-1)?.id === it.id;
        return cur ? <PlanCard proposal={state.proposal!} busy={state.planBusy}
          onApprove={(stack) => void bridge.send({ type: 'plan.approve', projectId: project.id, stack })}
          onRevise={(text) => void bridge.send({ type: 'plan.revise', projectId: project.id, text })}
          onCancel={() => void bridge.send({ type: 'plan.cancel', projectId: project.id })} /> : <div className="hint dim">Reja taklifi ({it.proposal.modules.length} modul) — hal qilindi</div>;
      }
      case 'report': return <Report r={it.report} />;
      default: return null;
    }
  };

  const toolLine = (t: Extract<TItem, { k: 'tool' }>, color: string) => (
    <div className="tool mono" key={t.id}><i className="bul" style={{ background: color }} /><span className="tl"><b>{t.tool}</b><span className="arg">({t.arg})</span></span></div>
  );
  const resLines = (res: Extract<TItem, { k: 'res' }>[]) => res.map((r) => <div key={r.id} className={'tres mono' + (r.err ? ' err' : '')}><span className="elbow" />{r.text}</div>);

  const p5 = left(limits?.fiveHour), p7 = left(limits?.sevenDay), lim = p5 ?? p7;
  const phaseColor = paused ? 'var(--muted)' : ds.waiting ? 'var(--orange)' : pg?.phase === 'done' ? '#7FB2FF' : 'var(--green)';
  const pct = Math.round(pg?.phase === 'done' ? 100 : pg?.progress ?? 0);
  const est = pg && pg.remainingMin > 0 && pg.phase !== 'planning' && pg.phase !== 'architecture' ? `~${fmtMin(pg.remainingMin)}` : null;

  return (
    <div className="term">
      <StepHeader progress={pg} step={ds.step} waiting={ds.waiting} />
      <WhoDoes agents={state.agents} tasks={state.tasks} recipient={recipient} onPick={(id) => { onRecipient(id); ta.current?.focus(); }} />
      <div className="tscroll" ref={sc} onScroll={onScroll} onClick={() => { if (!window.getSelection()?.toString()) ta.current?.focus(); }}>
        {blocks.length === 0 && !approval && <div className="tempty dim"><b>gooma PM terminal</b><span>PM ga oddiy yozing yoki <span className="mono">/yordam</span> deb buyruqlarni ko‘ring.</span></div>}
        {blocks.map((b, bi) => {
          if (b.t === 'row') {
            const prevB = blocks[bi - 1];
            return <div className="tr" key={b.row.key}>{renderItem(b.row, prevB && prevB.t === 'row' ? prevB.row : undefined)}</div>;
          }
          const { name, color } = agentOf(b.agentId);
          const taskTitle = b.items.map((x) => x.tool?.task ?? x.res[0]?.task).find(Boolean);
          const label = taskTitle ? `${name} · ${taskTitle}` : name;
          const tools = b.items.filter((x) => x.tool);
          const n = tools.length;
          const collapsible = n >= 3;
          const isOpen = !collapsible || open.has(b.key);
          const lastTool = tools[tools.length - 1];
          const toggle = () => setOpen((s) => { const x = new Set(s); if (x.has(b.key)) x.delete(b.key); else x.add(b.key); return x; });
          return (
            <div className="tr grp" key={b.key}>
              {collapsible ? (
                <button type="button" className="ghead" aria-expanded={isOpen} onClick={toggle}>
                  {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span className="atag" style={{ color, borderColor: color }}>{label}</span><span className="dim">· {n} ta amal</span>
                </button>
              ) : <span className="atag" style={{ color, borderColor: color }}>{label}</span>}
              {isOpen ? b.items.map((x, i) => <div key={x.tool?.id ?? 'r' + i}>{x.tool && toolLine(x.tool, color)}{resLines(x.res)}</div>)
                : lastTool?.tool && <div className="gprev">{toolLine(lastTool.tool, color)}{resLines(lastTool.res)}</div>}
            </div>
          );
        })}
        {approval && (
          <div className="tr"><div className="appr" role="alertdialog" aria-label="Ruxsat so‘raladi">
            <div className="aq"><ShieldQuestion size={15} className="or" /><b>Ruxsat so‘raladi:</b> <span className="mono act">{approval.action}</span></div>
            {approval.reason && <div className="dim adv">{agentOf(approval.agentId).name} · {approval.reason}</div>}
            <div className="abtns">
              <button type="button" className="abtn yes" onClick={() => onAnswerApproval(true)}><Check size={14} />Ha <kbd>y</kbd></button>
              <button type="button" className="abtn no" onClick={() => onAnswerApproval(false)}><X size={14} />Yo‘q <kbd>n</kbd></button>
            </div>
          </div></div>
        )}
      </div>
      {!stuck && <button type="button" className="tdown" aria-label="Pastga" onClick={toBottom}><ArrowDown size={14} /></button>}
      <div className="tinput">
        {popup && (
          <ul className="slash" role="listbox" aria-label="Buyruqlar">
            {matches.map((c, i) => (
              <li key={c.name} role="option" aria-selected={i === selI} className={i === selI ? 'on' : ''}
                onMouseEnter={() => setSel(i)} onMouseDown={(e) => { e.preventDefault(); setText(''); run(c.name); }}>
                <b className="mono">/{c.name}</b><span className="dim">{c.desc}</span>
              </li>
            ))}
          </ul>
        )}
        {apopup && (
          <ul className="slash" role="listbox" aria-label="Agentlar">
            {aMatches.map((a, i) => (
              <li key={a.id} role="option" aria-selected={i === aI} className={i === aI ? 'on' : ''}
                onMouseEnter={() => setAsel(i)} onMouseDown={(e) => { e.preventDefault(); if (atQ !== null) setText(''); choose(a.id); }}>
                <i className="adot" style={{ background: ROLES[a.role].color }} /><b className="mono">{a.name}</b><span className="dim">{ROLES[a.role].title}</span>
              </li>
            ))}
          </ul>
        )}
        {atts.length > 0 && <div className="athumbs" aria-label="Biriktirilgan rasmlar">{atts.map((a) => (
          <span key={a.id} className="athumb"><img src={a.url} alt={a.name} /><button type="button" aria-label="Rasmni olib tashlash" onClick={() => setAtts((l) => l.filter((x) => x.id !== a.id))}><X size={12} /></button></span>
        ))}</div>}
        <div className={'ibox' + (custom ? ' cust' : '')} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={onDrop}>
          <button type="button" className="rpill mono" aria-haspopup="listbox" aria-expanded={pickOpen} title="Kimga yozish"
            style={rAgent ? { color: ROLES[rAgent.role].color, borderColor: ROLES[rAgent.role].color } : undefined}
            onMouseDown={(e) => e.preventDefault()} onClick={() => { setPickOpen((v) => !v); setAsel(0); ta.current?.focus(); }}>
            {rAgent ? rAgent.name : 'PM'}<ChevronDown size={12} />
          </button>
          <button type="button" className="rpill mono" aria-label="Rasm biriktirish" title="Rasm biriktirish (yoki Ctrl+V / tortib tashlash)" disabled={sending} onMouseDown={(e) => e.preventDefault()} onClick={() => fileIn.current?.click()}><Paperclip size={13} /></button>
          <input ref={fileIn} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange={(e) => { void addFiles([...(e.target.files ?? [])]); e.target.value = ''; ta.current?.focus(); }} />
          <textarea ref={ta} rows={1} onPaste={onPaste} value={text} spellCheck={false} aria-label="PM ga xabar" placeholder={placeholder}
            onChange={(e) => { setText(e.target.value); setDismissed(false); setSel(0); hist.current.i = -1; }} onKeyDown={onKey} />
        </div>
      </div>
      <div className="tfoot mono" title={`${ds.line}${paused ? ' · pauzada' : ''}`}>
        <i className={'fdot' + (!paused && !ds.waiting ? ' live' : '')} style={{ background: phaseColor }} />
        <span className="fseg">{paused ? 'Pauza' : pg ? STEPS[pg.phase === 'done' ? 4 : ds.step] : 'Boshlanmoqda'}{pg ? ` ${pct}%` : ''}</span>
        {est && <span className="fseg">{est}</span>}
        {ds.active > 0 && <span className="fseg">{ds.active} agent</span>}
        <span className="fseg" style={{ color: lim == null ? undefined : tone(lim) }}>Limit {lim == null ? '—' : (100 - lim) + '% ishlatildi'}</span>
        {syncFoot(state.sync) && <span className="fseg" style={{ color: state.sync?.state === 'error' || state.sync?.state === 'conflict' ? '#FF8A5B' : undefined }}>{syncFoot(state.sync)}</span>}
        <span className="fseg fname">{project.name}</span>
      </div>
    </div>
  );
}
