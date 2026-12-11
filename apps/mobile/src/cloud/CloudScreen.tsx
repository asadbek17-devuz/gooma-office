import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Ban, ExternalLink, GitMerge, KeyRound, Lock, Monitor, Plus, RefreshCw, ScanLine, Settings, Wrench } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { CLOUD_STATUS_LABEL, parseRepo, type CloudStatus } from '@gooma/shared';
import { GithubClient, type TaskDetail, type TaskItem } from './api';
import { decryptSecret, encryptSecret, validPin } from './crypto';
import { createMockFetch } from './mock';
import { buildTimeline, pollInterval } from './timeline';
import { matchProject, useDesktopTargets } from '../desktopStore';
import { K_REPO, K_VAULT, defaultKV, memoryKV, type KV } from './storage';

const MOCK = typeof location !== 'undefined' && /[?&]mock=cloud/.test(location.search);
const MOCK_SCREEN = (typeof location !== 'undefined' && /[?&]screen=(\w+)/.exec(location.search)?.[1]) || '';
type View = { k: 'list' } | { k: 'new' } | { k: 'detail'; n: number } | { k: 'settings' };
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? 'hozir' : m < 60 ? `${m} daq oldin` : m < 1440 ? `${Math.floor(m / 60)} soat oldin` : `${Math.floor(m / 1440)} kun oldin`;
};
const Chip = ({ s }: { s: CloudStatus }) => <span className={`st ${s}`}>{CLOUD_STATUS_LABEL[s]}</span>;

async function scanRepo(): Promise<string | null> {
  const { BarcodeScanner, BarcodeFormat } = await import('@capacitor-mlkit/barcode-scanning');
  const p = await BarcodeScanner.requestPermissions();
  if (p.camera !== 'granted' && p.camera !== 'limited') throw new Error('Kameraga ruxsat berilmadi');
  const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] });
  return barcodes[0]?.rawValue ?? null;
}

/** "Bulut": kompyuter o'chiq bo'lsa ham GitHub orqali vazifa berish. Kompyuterga ulanish SHART EMAS. */
export function CloudScreen() {
  const [kv, setKv] = useState<KV | null>(null);
  const [phase, setPhase] = useState<'boot' | 'setup' | 'locked' | 'ready'>('boot');
  const [client, setClient] = useState<GithubClient | null>(null);
  const [repo, setRepo] = useState('');
  const [view, setView] = useState<View>({ k: 'list' });
  const vault = useRef('');

  useEffect(() => {
    void (async () => {
      if (MOCK) {
        const k = memoryKV(); setKv(k); setRepo('demo/loyiha');
        setClient(new GithubClient('demo/loyiha', 'mock-token', createMockFetch()));
        if (MOCK_SCREEN === 'pin') { vault.current = 'x'; setPhase('locked'); return; }
        if (MOCK_SCREEN === 'setup') { setPhase('setup'); return; }
        setView(MOCK_SCREEN === 'new' ? { k: 'new' } : MOCK_SCREEN === 'detail' ? { k: 'detail', n: 13 } : MOCK_SCREEN === 'settings' ? { k: 'settings' } : { k: 'list' });
        setPhase('ready'); return;
      }
      const k = await defaultKV(); setKv(k);
      const r = await k.get(K_REPO); const v = await k.get(K_VAULT);
      if (r && v) { setRepo(r); vault.current = v; setPhase('locked'); } else setPhase('setup');
    })();
  }, []);

  const lock = () => { setClient(null); setPhase('locked'); setView({ k: 'list' }); };
  if (phase === 'boot' || !kv) return <div className="cloud dim">Yuklanmoqda…</div>;
  if (phase === 'setup') return <SetupForm kv={kv} initialRepo={repo} first onDone={(c, r) => { setClient(c); setRepo(r); setPhase('ready'); setView({ k: 'list' }); }} />;
  if (phase === 'locked') return <PinGate repo={repo} blob={vault.current} onOpen={(token) => { try { setClient(new GithubClient(repo, token)); setPhase('ready'); } catch (e) { alert(msg(e)); } }}
    onReset={async () => { await kv.remove(K_REPO); await kv.remove(K_VAULT); vault.current = ''; setPhase('setup'); }} />;
  if (!client) return null;
  if (view.k === 'settings') return <SettingsView kv={kv} repo={repo} onBack={() => setView({ k: 'list' })} onLock={lock}
    onSaved={(c, r) => { setClient(c); setRepo(r); setView({ k: 'list' }); }} onForget={async () => { await kv.remove(K_REPO); await kv.remove(K_VAULT); setClient(null); setPhase('setup'); }} />;
  if (view.k === 'new') return <NewTask client={client} repo={repo} onBack={() => setView({ k: 'list' })} onCreated={(n) => setView({ k: 'detail', n })} />;
  if (view.k === 'detail') return <Detail client={client} n={view.n} onBack={() => setView({ k: 'list' })} />;
  return <List client={client} repo={repo} onOpen={(n) => setView({ k: 'detail', n })} onNew={() => setView({ k: 'new' })} onSettings={() => setView({ k: 'settings' })} />;
}

function PinGate({ repo, blob, onOpen, onReset }: { repo: string; blob: string; onOpen: (token: string) => void; onReset: () => void }) {
  const [pin, setPin] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr('');
    try { onOpen((JSON.parse(await decryptSecret(pin, blob)) as { token: string }).token); } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };
  return (
    <form className="cloud stack" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <h2><Lock size={18} style={{ verticalAlign: -3 }} /> Bulut</h2>
      <p className="dim" style={{ margin: 0 }}>{repo} — PIN kodingizni kiriting.</p>
      <input type="password" inputMode="numeric" autoComplete="off" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} placeholder="PIN" aria-label="PIN" />
      {err && <div className="err">{err}</div>}
      <button className="btn pri" disabled={!pin || busy}>{busy ? 'Tekshirilmoqda…' : 'Ochish'}</button>
      <button type="button" className="btn bad" onClick={() => { if (confirm('Saqlangan token va repo o‘chiriladi. Davom etasizmi?')) onReset(); }}>PIN esdan chiqdi (sozlamalarni o‘chirish)</button>
    </form>
  );
}

function SetupForm({ kv, initialRepo, first, onDone }: { kv: KV; initialRepo: string; first?: boolean; onDone: (c: GithubClient, repo: string) => void }) {
  const [repo, setRepo] = useState(initialRepo); const [token, setToken] = useState(''); const [pin, setPin] = useState(''); const [pin2, setPin2] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const scan = async () => { try { const v = await scanRepo(); const p = v ? parseRepo(v) : null; if (p) setRepo(`${p.owner}/${p.repo}`); else setErr('QR kod repo nomi emas'); } catch (e) { setErr(msg(e)); } };
  const save = async () => {
    setErr('');
    const p = parseRepo(repo); if (!p) { setErr('Repo nomi noto‘g‘ri. Format: egasi/nomi'); return; }
    if (token.trim().length < 20) { setErr('Token juda qisqa. GitHub fine-grained tokenini to‘liq kiriting.'); return; }
    if (!validPin(pin)) { setErr('PIN kamida 4 belgi bo‘lsin'); return; }
    if (pin !== pin2) { setErr('PIN lar bir xil emas'); return; }
    setBusy(true);
    try {
      const c = new GithubClient(`${p.owner}/${p.repo}`, token.trim());
      await c.ping();
      await kv.set(K_REPO, `${p.owner}/${p.repo}`); await kv.set(K_VAULT, await encryptSecret(pin, JSON.stringify({ token: token.trim() })));
      onDone(c, `${p.owner}/${p.repo}`);
    } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };
  return (
    <form className="cloud stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h2><KeyRound size={18} style={{ verticalAlign: -3 }} /> {first ? 'Bulutni sozlash' : 'Sozlamalar'}</h2>
      <div className="card explain"><b>Bulut nima?</b><span>Kompyuter o‘chiq bo‘lsa ham ishlaydi: vazifani yozasiz, Claude uni GitHub orqali bajaradi. Token telefonda PIN bilan shifrlanib saqlanadi.</span></div>
      <label>Repo (egasi/nomi)
        <div className="row"><input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="ali/mening-loyiham" autoCapitalize="none" autoCorrect="off" />
          {Capacitor.isNativePlatform() && <button type="button" className="icon" aria-label="QR skanerlash" onClick={scan}><ScanLine size={18} /></button>}</div></label>
      <label>GitHub fine-grained token
        <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" /></label>
      <label>Yangi PIN<input type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} /></label>
      <label>PIN ni takrorlang<input type="password" inputMode="numeric" autoComplete="off" value={pin2} onChange={(e) => setPin2(e.target.value)} /></label>
      {err && <div className="err">{err}</div>}
      <button className="btn pri" disabled={busy}>{busy ? 'Tekshirilmoqda…' : 'Saqlash'}</button>
    </form>
  );
}

function SettingsView({ kv, repo, onBack, onLock, onSaved, onForget }: { kv: KV; repo: string; onBack: () => void; onLock: () => void; onSaved: (c: GithubClient, r: string) => void; onForget: () => void }) {
  const [edit, setEdit] = useState(false);
  if (edit) return <><button className="btn" onClick={() => setEdit(false)}><ArrowLeft size={20} />Orqaga</button><SetupForm kv={kv} initialRepo={repo} onDone={onSaved} /></>;
  return (
    <div className="cloud stack">
      <button className="btn" onClick={onBack}><ArrowLeft size={20} />Orqaga</button>
      <h2>Sozlamalar</h2>
      <div className="task"><small>Repo</small><b>{repo}</b></div>
      <button className="btn" onClick={() => setEdit(true)}><KeyRound size={20} />Repo / token / PIN ni o‘zgartirish</button>
      <button className="btn" onClick={onLock}><Lock size={20} />Qulflash</button>
      <button className="btn bad" onClick={() => { if (confirm('Token va repo bu qurilmadan o‘chiriladi. Davom etasizmi?')) onForget(); }}>Saqlangan ma‘lumotni o‘chirish</button>
    </div>
  );
}

function usePoll<T>(fn: () => Promise<T>, ms: number | ((d: T | null) => number | null)): { data: T | null; error: string; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn); fnRef.current = fn;
  const msRef = useRef(ms); msRef.current = ms;
  const dataRef = useRef<T | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reload = useCallback(() => {
    clearTimeout(timer.current); setLoading(true);
    fnRef.current().then((d) => { dataRef.current = d; setData(d); setError(''); }, (e) => setError(msg(e))).finally(() => { setLoading(false); schedule(); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function schedule() {
    clearTimeout(timer.current);
    const m = msRef.current; const n = typeof m === 'function' ? m(dataRef.current) : m;
    if (n !== null && !document.hidden) timer.current = setTimeout(reload, n); // yashirin bo'lsa to'xtaydi; ko'ringanda qayta yonadi
  }
  useEffect(() => {
    reload();
    const vis = () => { if (!document.hidden) reload(); else clearTimeout(timer.current); }; document.addEventListener('visibilitychange', vis);
    return () => { clearTimeout(timer.current); document.removeEventListener('visibilitychange', vis); };
  }, [reload]);
  return { data, error, loading, reload };
}

function List({ client, repo, onOpen, onNew, onSettings }: { client: GithubClient; repo: string; onOpen: (n: number) => void; onNew: () => void; onSettings: () => void }) {
  const { data, error, loading, reload } = usePoll<TaskItem[]>(() => client.listTasks(), (d) => pollInterval(d?.some((t) => t.status === 'queued' || t.status === 'running') ? 'running' : undefined, document.hidden));
  return (
    <div className="cloud stack">
      <div className="between"><div><h2>Vazifalar</h2><small className="dim">{repo}</small></div>
        <div className="row"><button className="icon sq" aria-label="Yangilash" onClick={reload}><RefreshCw size={20} className={loading ? 'spin' : ''} /></button>
          <button className="icon sq" aria-label="Sozlamalar" onClick={onSettings}><Settings size={20} /></button></div></div>
      {error && <div className="err">{error}</div>}
      {data && data.length === 0 && <div className="task dim"><b>Bulut nima?</b> Kompyuter o‘chiq bo‘lsa ham ishlaydi: vazifani yozasiz, Claude GitHub orqali bajaradi. Hozircha vazifa yo‘q. “+” tugmasi bilan yangisini bering.</div>}
      {data?.map((t) => (
        <button key={t.number} className="task" onClick={() => onOpen(t.number)}>
          <div className="between"><Chip s={t.status} /><small>#{t.number} · {ago(t.createdAt)}</small></div>
          <b>{t.title}</b>
        </button>
      ))}
      <button className="fab" aria-label="Yangi vazifa" onClick={onNew}><Plus size={30} /></button>
    </div>
  );
}

function NewTask({ client, repo, onBack, onCreated }: { client: GithubClient; repo: string; onBack: () => void; onCreated: (n: number) => void }) {
  const [title, setTitle] = useState(''); const [body, setBody] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const targets = useDesktopTargets();
  const online = targets.filter((t) => t.projects.length > 0);
  const [pick, setPick] = useState<string>('');
  const sel = online.map((t) => ({ t, pid: matchProject(repo, t) })).find((x) => `${x.t.cid}|${x.pid}` === pick) ?? online.map((t) => ({ t, pid: matchProject(repo, t) })).find((x) => x.pid);
  const [sent, setSent] = useState('');
  const go = async () => { setBusy(true); setErr(''); try { onCreated(await client.createTask(title, body)); } catch (e) { setErr(msg(e)); } setBusy(false); };
  const local = () => { if (!sel?.pid) return; if (sel.t.send(sel.pid, body.trim() ? `${title.trim()}\n\n${body.trim()}` : title.trim())) setSent(`${sel.t.host} kompyuteriga yuborildi. Ofis bo‘limida kuzating.`); else setErr('Kompyuterga yuborib bo‘lmadi.'); };
  return (
    <form className="cloud stack" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <button type="button" className="btn" onClick={onBack}><ArrowLeft size={20} />Orqaga</button>
      <h2>Yangi vazifa</h2>
      <label>Sarlavha<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Masalan: savat sahifasiga jami summa" /></label>
      <label>Tavsif<textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Nima qilinishi kerak? Qanday ko‘rinishda?" /></label>
      {err && <div className="err">{err}</div>}
      {sent && <div className="err" style={{ background: '#1b2a1f', color: '#9fe0b4' }}>{sent}</div>}
      {sel?.pid && <button type="button" className="btn pri" disabled={!title.trim() || busy} onClick={local}><Monitor size={20} />Kompyuterda bajarish (tezroq)</button>}
      <button className={sel?.pid ? 'btn' : 'btn pri'} disabled={!title.trim() || busy}>{busy ? 'Yuborilmoqda…' : 'Bulutda bajarish (GitHub Actions)'}</button>
    </form>
  );
}

function Timeline({ d }: { d: TaskDetail }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30000); return () => clearInterval(t); }, []);
  const tl = buildTimeline({ status: d.status, createdAt: d.createdAt, run: d.run, pull: d.pull });
  return (
    <section className="card" aria-label="Holat">
      <ol className="tl" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
        {tl.steps.map((s) => (
          <li key={s.key} data-state={s.state} style={{ opacity: s.state === 'pending' ? 0.5 : 1, fontWeight: s.state === 'active' ? 700 : 400 }}>
            {s.state === 'done' ? '✓ ' : s.state === 'active' ? '● ' : s.state === 'error' ? '✕ ' : '○ '}{s.label}
            {s.url && <> — <a href={s.url} target="_blank" rel="noreferrer">PR #{d.pull?.number}</a></>}
          </li>
        ))}
      </ol>
      <small className="dim">O‘tgan vaqt: {tl.elapsedMin} daq{tl.estimate ? ` · ${tl.estimate}` : ''}</small>
    </section>
  );
}

const RUN_TEXT = (d: TaskDetail) => !d.run ? 'Hali boshlanmagan' : d.run.status !== 'completed' ? (d.run.status === 'in_progress' ? 'Ishlayapti' : 'Navbatda') : d.run.conclusion === 'success' ? 'Muvaffaqiyatli tugadi' : d.run.conclusion === 'cancelled' ? 'Bekor qilingan' : 'Xato bilan tugadi';

function Detail({ client, n, onBack }: { client: GithubClient; n: number; onBack: () => void }) {
  const { data: d, error, reload } = usePoll<TaskDetail>(() => client.getTask(n), (d) => pollInterval(d?.status, document.hidden));
  const [fix, setFix] = useState(''); const [fixing, setFixing] = useState(false); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<void>, ok: string) => { setBusy(true); setNote(''); try { await fn(); setNote(ok); reload(); } catch (e) { setNote(msg(e)); } setBusy(false); };
  const open = d && d.status !== 'merged' && d.status !== 'closed';
  return (
    <div className="cloud stack">
      <div className="between"><button className="btn" onClick={onBack}><ArrowLeft size={20} />Orqaga</button>{d && <a className="btn" href={d.url} target="_blank" rel="noreferrer" aria-label="GitHub'da ochish"><ExternalLink size={20} /></a>}</div>
      {error && <div className="err">{error}</div>}
      {!d && !error && <div className="dim">Yuklanmoqda…</div>}
      {d && <>
        <div className="stack" style={{ gap: 6 }}><div className="row" style={{ alignItems: 'center' }}><Chip s={d.status} /><small className="dim">#{d.number} · {RUN_TEXT(d)}</small></div><h2>{d.title}</h2></div>
        <Timeline d={d} />
        {d.body && <p className="dim" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{d.body}</p>}
        <section className="card"><h3>Claude izohi</h3>{d.comment ? <pre className="pre">{d.comment}</pre> : <div className="dim" >Claude hali izoh yozmadi.</div>}</section>
        {d.pull && <section className="card"><div className="between"><h3>O‘zgarishlar</h3><span className="file"><i className="add">+{d.additions}</i>&nbsp;<i className="del">-{d.deletions}</i></span></div>
          <small className="dim">PR #{d.pull.number} · {d.files.length} ta fayl</small>
          {d.files.slice(0, 12).map((f) => <div key={f.filename} className="file"><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.filename}</span><i><span className="add">+{f.additions}</span> <span className="del">-{f.deletions}</span></i></div>)}
          {d.files.length > 12 && <small className="dim">…yana {d.files.length - 12} ta fayl</small>}
        </section>}
        {note && <div className="err" style={{ background: '#1b2a1f', color: '#9fe0b4' }}>{note}</div>}
        {open && <>
          {d.pull && <button className="btn pri" disabled={busy || d.status === 'running'} onClick={() => { if (confirm(`PR #${d.pull!.number} qabul qilinsinmi (squash merge)?`)) void act(() => client.merge(d.pull!.number), 'Qabul qilindi. Kompyuter yoqilganda kod avtomatik olinadi.'); }}><GitMerge size={20} />Qabul qilish</button>}
          {fixing ? (
            <div className="stack"><textarea autoFocus value={fix} onChange={(e) => setFix(e.target.value)} placeholder="Nimani tuzatish kerak?" />
              <button className="btn pri" disabled={!fix.trim() || busy} onClick={() => void act(async () => { await client.fix(d.pull?.number ?? d.number, fix); setFix(''); setFixing(false); }, 'Yuborildi. Claude davom etadi.')}>Claudega yuborish</button></div>
          ) : <button className="btn" onClick={() => setFixing(true)}><Wrench size={20} />Tuzat</button>}
          <button className="btn bad" disabled={busy} onClick={() => { if (confirm('Vazifa bekor qilinsinmi (issue yopiladi)?')) void act(() => client.close(d.number), 'Vazifa bekor qilindi.'); }}><Ban size={20} />Bekor qilish</button>
        </>}
      </>}
    </div>
  );
}
