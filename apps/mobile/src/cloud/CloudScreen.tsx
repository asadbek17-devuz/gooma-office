import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Ban, ExternalLink, GitMerge, KeyRound, Lock, Monitor, ImagePlus, Plus, RefreshCw, X, ScanLine, Settings, Wrench } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { CLOUD_MODEL_CHOICES, CLOUD_STATUS_LABEL, type CloudModelChoice, parseRepo, type CloudStatus } from '@gooma/shared';
import { GithubClient, type TaskDetail, type TaskItem } from './api';
import { decryptSecret, encryptSecret, validPin } from './crypto';
import { createMockFetch } from './mock';
import { ImageError, MAX_IMAGES, prepareImage } from './image';
import { buildTimeline, pollInterval } from './timeline';
import { matchProject, useDesktopTargets } from '../desktopStore';
import { K_MODEL, K_LAST, K_REPO, K_REPOS, K_VAULT, defaultKV, memoryKV, type KV } from './storage';
import { loadRepoState, readyLabel, saveRepoState, type RepoEntry } from './repos';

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
  const [repos, setRepos] = useState<RepoEntry[]>([]);
  const tokenRef = useRef('');
  const [view, setView] = useState<View>({ k: 'list' });
  const vault = useRef('');

  useEffect(() => {
    void (async () => {
      if (MOCK) {
        const k = memoryKV(); setKv(k); setRepo('demo/loyiha'); setRepos([{ name: 'demo/loyiha', ready: true }, { name: 'demo/boshqa-loyiha', ready: true }, { name: 'demo/yangi', ready: false }]);
        setClient(new GithubClient('demo/loyiha', 'mock-token', createMockFetch()));
        if (MOCK_SCREEN === 'pin') { vault.current = 'x'; setPhase('locked'); return; }
        if (MOCK_SCREEN === 'setup') { setPhase('setup'); return; }
        setView(MOCK_SCREEN === 'new' ? { k: 'new' } : MOCK_SCREEN === 'detail' ? { k: 'detail', n: 13 } : MOCK_SCREEN === 'settings' ? { k: 'settings' } : { k: 'list' });
        setPhase('ready'); return;
      }
      const k = await defaultKV(); setKv(k);
      const st = await loadRepoState(k); const v = await k.get(K_VAULT);
      if (st && v) { setRepos(st.repos); setRepo(st.last); vault.current = v; setPhase('locked'); } else setPhase('setup');
    })();
  }, []);

  const resetAll = async () => { await kv?.remove(K_REPO); await kv?.remove(K_REPOS); await kv?.remove(K_LAST); await kv?.remove(K_VAULT); tokenRef.current = ''; };
  const pick = async (name: string) => {
    if (!kv || name === repo) return;
    try { setClient(new GithubClient(name, tokenRef.current)); setRepo(name); setView({ k: 'list' }); await saveRepoState(kv, { repos, last: name }); } catch (e) { alert(msg(e)); }
  };
  const lock = () => { tokenRef.current = ''; setClient(null); setPhase('locked'); setView({ k: 'list' }); };
  if (phase === 'boot' || !kv) return <div className="cloud dim">Yuklanmoqda…</div>;
  if (phase === 'setup') return <SetupForm kv={kv} initialRepo="" first onDone={(c, r, list, token) => { tokenRef.current = token; setClient(c); setRepo(r); setRepos(list); setPhase('ready'); setView({ k: 'list' }); }} />;
  if (phase === 'locked') return <PinGate repo={repo} blob={vault.current} onOpen={(token) => { try { tokenRef.current = token; setClient(new GithubClient(repo, token)); setPhase('ready'); } catch (e) { alert(msg(e)); } }}
    onReset={async () => { await resetAll(); vault.current = ''; setRepos([]); setPhase('setup'); }} />;
  if (!client) return null;
  if (view.k === 'settings') return <SettingsView kv={kv} repo={repo} repos={repos} client={client} onBack={() => setView({ k: 'list' })} onLock={lock}
    onRefreshed={(list) => { setRepos(list); void saveRepoState(kv, { repos: list, last: repo }); }}
    onSaved={(c, r, list, token) => { tokenRef.current = token; setClient(c); setRepo(r); setRepos(list); setView({ k: 'list' }); }} onForget={async () => { await resetAll(); setClient(null); setRepos([]); setPhase('setup'); }} />;
  if (view.k === 'new') return <NewTask client={client} repo={repo} onBack={() => setView({ k: 'list' })} onCreated={(n) => setView({ k: 'detail', n })} />;
  if (view.k === 'detail') return <Detail client={client} n={view.n} onBack={() => setView({ k: 'list' })} />;
  return <List client={client} repo={repo} repos={repos} onPick={(n) => void pick(n)} onOpen={(n) => setView({ k: 'detail', n })} onNew={() => setView({ k: 'new' })} onSettings={() => setView({ k: 'settings' })} />;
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

function SetupForm({ kv, initialRepo, first, onDone }: { kv: KV; initialRepo: string; first?: boolean; onDone: (c: GithubClient, repo: string, repos: RepoEntry[], token: string) => void }) {
  const [repo, setRepo] = useState(initialRepo); const [token, setToken] = useState(''); const [pin, setPin] = useState(''); const [pin2, setPin2] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const scan = async () => { try { const v = await scanRepo(); const p = v ? parseRepo(v) : null; if (p) setRepo(`${p.owner}/${p.repo}`); else setErr('QR kod repo nomi emas'); } catch (e) { setErr(msg(e)); } };
  const save = async () => {
    setErr('');
    const manual = repo.trim() ? parseRepo(repo) : null; if (repo.trim() && !manual) { setErr('Repo nomi noto‘g‘ri. Format: egasi/nomi'); return; }
    if (token.trim().length < 20) { setErr('Token juda qisqa. GitHub fine-grained tokenini to‘liq kiriting.'); return; }
    if (!validPin(pin)) { setErr('PIN kamida 4 belgi bo‘lsin'); return; }
    if (pin !== pin2) { setErr('PIN lar bir xil emas'); return; }
    setBusy(true);
    try {
      const tk = token.trim();
      let list = await new GithubClient(manual ? `${manual.owner}/${manual.repo}` : 'x/x', tk).discoverRepos();
      if (manual) { const n = `${manual.owner}/${manual.repo}`; if (!list.some((r) => r.name === n)) list = [{ name: n, ready: false }, ...list]; }
      if (!list.length) { setErr('Token hech bir repoga ruxsat bermaydi. Tokenda kerakli repolarni tanlang yoki repo nomini qo‘lda kiriting.'); setBusy(false); return; }
      const prev = await loadRepoState(kv);
      const last = manual ? `${manual.owner}/${manual.repo}` : (list.find((r) => r.name === prev?.last) ?? list.find((r) => r.ready) ?? list[0]).name;
      await saveRepoState(kv, { repos: list, last }); await kv.set(K_VAULT, await encryptSecret(pin, JSON.stringify({ token: tk })));
      onDone(new GithubClient(last, tk), last, list, tk);
    } catch (e) { setErr(msg(e)); }
    setBusy(false);
  };
  return (
    <form className="cloud stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h2><KeyRound size={18} style={{ verticalAlign: -3 }} /> {first ? 'Bulutni sozlash' : 'Sozlamalar'}</h2>
      <div className="card explain"><b>Bulut nima?</b><span>Kompyuter o‘chiq bo‘lsa ham ishlaydi: vazifani yozasiz, Claude uni GitHub orqali bajaradi. Token telefonda PIN bilan shifrlanib saqlanadi.</span></div>
      <div className="card explain"><b>Bir marta sozlanadi</b><span>Tokenni yaratishda “All repositories” ni tanlasangiz, yangi loyihalar avtomatik qo‘shiladi.</span></div>
      <label>Repo (ixtiyoriy, egasi/nomi)
        <div className="row"><input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="Bo‘sh qoldirsangiz token repolari topiladi" autoCapitalize="none" autoCorrect="off" />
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

function SettingsView({ kv, repo, repos, client, onBack, onLock, onSaved, onForget, onRefreshed }: { kv: KV; repo: string; repos: RepoEntry[]; client: GithubClient; onBack: () => void; onLock: () => void; onSaved: (c: GithubClient, r: string, l: RepoEntry[], t: string) => void; onForget: () => void; onRefreshed: (l: RepoEntry[]) => void }) {
  const [edit, setEdit] = useState(false); const [rb, setRb] = useState(false); const [rn, setRn] = useState('');
  if (edit) return <><button className="btn" onClick={() => setEdit(false)}><ArrowLeft size={20} />Orqaga</button><SetupForm kv={kv} initialRepo={repo} onDone={onSaved} /></>;
  return (
    <div className="cloud stack">
      <button className="btn" onClick={onBack}><ArrowLeft size={20} />Orqaga</button>
      <h2>Sozlamalar</h2>
      <div className="task"><small>Joriy loyiha</small><b>{repo}</b><small className="dim">{repos.length} ta repo · {repos.filter((r) => r.ready).length} tasi Bulut tayyor</small></div>
      <button className="btn" disabled={rb} onClick={async () => { setRb(true); setRn(''); try { const l = await client.discoverRepos(); onRefreshed(l.length ? l : repos); setRn(`${l.length} ta repo topildi`); } catch (e) { setRn(msg(e)); } setRb(false); }}><RefreshCw size={20} className={rb ? 'spin' : ''} />Repolarni yangilash</button>
      {rn && <small className="dim">{rn}</small>}
      <button className="btn" onClick={() => setEdit(true)}><KeyRound size={20} />Token / PIN ni o‘zgartirish</button>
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

function List({ client, repo, repos, onPick, onOpen, onNew, onSettings }: { client: GithubClient; repo: string; repos: RepoEntry[]; onPick: (n: string) => void; onOpen: (n: number) => void; onNew: () => void; onSettings: () => void }) {
  const { data, error, loading, reload } = usePoll<TaskItem[]>(() => client.listTasks(), (d) => pollInterval(d?.some((t) => t.status === 'queued' || t.status === 'running') ? 'running' : undefined, document.hidden));
  return (
    <div className="cloud stack">
      <div className="between"><div><h2>Vazifalar</h2>
        <label className="dim" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>Loyiha:
          <select aria-label="Loyiha" value={repo} onChange={(e) => onPick(e.target.value)}>
            {repos.map((r) => <option key={r.name} value={r.name}>{r.name} — {readyLabel(r)}</option>)}
          </select></label>
        {repos.find((r) => r.name === repo)?.ready === false && <small className="dim">Bu loyihada bulut yoqilmagan: kompyuterda “Bulutni yoqish” ni bosing.</small>}</div>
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
  const [files, setFiles] = useState<{ id: number; file: File; url: string }[]>([]);
  const [prog, setProg] = useState(''); const idSeq = useRef(0);
  const [model, setModelState] = useState<CloudModelChoice>('opus');
  useEffect(() => { void defaultKV().then((k) => k.get(K_MODEL)).then((v) => { if (CLOUD_MODEL_CHOICES.some((c) => c.id === v)) setModelState(v as CloudModelChoice); }).catch(() => {}); }, []);
  const setModel = (m: CloudModelChoice) => { setModelState(m); void defaultKV().then((k) => k.set(K_MODEL, m)).catch(() => {}); };
  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const addFiles = (list: FileList | null) => {
    const picked = [...(list ?? [])].filter((f) => f.type.startsWith('image/') || f.type === '');
    if (!picked.length) return;
    const room = MAX_IMAGES - files.length;
    setErr(picked.length > room ? `Ko‘pi bilan ${MAX_IMAGES} ta rasm biriktirish mumkin.` : '');
    setFiles((l) => [...l, ...picked.slice(0, Math.max(0, room)).map((file) => ({ id: ++idSeq.current, file, url: URL.createObjectURL(file) }))]);
  };
  const rm = (id: number) => setFiles((l) => { const x = l.find((f) => f.id === id); if (x) URL.revokeObjectURL(x.url); return l.filter((f) => f.id !== id); });
  const go = async () => {
    setBusy(true); setErr(''); setProg('');
    try {
      const imgs = [];
      for (let i = 0; i < files.length; i++) { setProg(`Rasm tayyorlanmoqda ${i + 1}/${files.length}`); imgs.push(await prepareImage(files[i].file)); }
      const n = await client.createTask(title, body, imgs, (d, t) => setProg(`Rasm yuklanmoqda ${d}/${t}`), model);
      onCreated(n);
    } catch (e) { setErr(e instanceof ImageError ? e.message : msg(e)); }
    setProg(''); setBusy(false);
  };
  const local = () => { if (!sel?.pid) return; if (sel.t.send(sel.pid, body.trim() ? `${title.trim()}\n\n${body.trim()}` : title.trim())) setSent(`${sel.t.host} kompyuteriga yuborildi. Ofis bo‘limida kuzating.`); else setErr('Kompyuterga yuborib bo‘lmadi.'); };
  return (
    <form className="cloud stack" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <button type="button" className="btn" onClick={onBack}><ArrowLeft size={20} />Orqaga</button>
      <h2>Yangi vazifa</h2>
      <label>Sarlavha<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Masalan: savat sahifasiga jami summa" /></label>
      <label>Tavsif<textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Nima qilinishi kerak? Qanday ko‘rinishda?" /></label>
      <div role="radiogroup" aria-label="Model" className="stack" style={{ gap: 6 }}>
        <small className="dim">Model</small>
        <div style={{ display: 'flex', gap: 6, background: 'var(--card)', padding: 4, borderRadius: 14 }}>
          {CLOUD_MODEL_CHOICES.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={model === c.id} disabled={busy} onClick={() => setModel(c.id)}
              style={{ flex: 1, border: 0, minHeight: 44, borderRadius: 11, font: 'inherit', fontSize: 14, fontWeight: 700, background: model === c.id ? 'var(--o)' : 'none', color: model === c.id ? '#fff' : 'var(--dim)' }}>{c.title}</button>))}
        </div>
      </div>
      <label className="btn" style={{ cursor: 'pointer' }}><ImagePlus size={20} />Rasm qo‘shish{files.length ? ` (${files.length}/${MAX_IMAGES})` : ''}
        <input type="file" accept="image/*" multiple hidden disabled={busy || files.length >= MAX_IMAGES} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} /></label>
      {files.length > 0 && <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>{files.map((f) => (
        <span key={f.id} style={{ position: 'relative', display: 'inline-flex' }}>
          <img src={f.url} alt="Biriktirilgan rasm" style={{ height: 64, width: 64, objectFit: 'cover', borderRadius: 8 }} />
          <button type="button" className="icon" aria-label="Rasmni olib tashlash" disabled={busy} onClick={() => rm(f.id)} style={{ position: 'absolute', top: -8, right: -8, width: 24, height: 24, minHeight: 0, padding: 0 }}><X size={14} /></button>
        </span>))}</div>}
      {prog && <small className="dim">{prog}</small>}
      {err && <div className="err">{err}</div>}
      {sent && <div className="err" style={{ background: '#1b2a1f', color: '#9fe0b4' }}>{sent}</div>}
      {sel?.pid && <button type="button" className="btn pri" disabled={!title.trim() || busy} onClick={local}><Monitor size={20} />Kompyuterda bajarish (tezroq)</button>}
      <button className={sel?.pid ? 'btn' : 'btn pri'} disabled={!title.trim() || busy}>{busy ? (prog || 'Yuborilmoqda…') : 'Bulutda bajarish (GitHub Actions)'}</button>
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
        {d.status === 'error' && d.reason && <div className="err">{d.reason}</div>}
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
