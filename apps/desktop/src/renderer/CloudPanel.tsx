import './team.css';
import { useCallback, useEffect, useState } from 'react';
import { CLOUD_DEFAULT_MODEL, CLOUD_SECRET, CLOUD_STATUS_LABEL, type CloudEnableResult, type CloudKeyHealth, type CloudKeyStatus, type CloudInfo, type CloudTask, type ClaudeConnectState, type Project } from '@gooma/shared';
import { Check, Cloud, KeyRound, Loader2, Copy, ExternalLink, GitMerge, Plus, RefreshCw, X } from 'lucide-react';
import { bridge } from './bridge';

const TOKEN_PERMS = 'Issues: Read and write · Pull requests: Read and write · Contents: Read and write · Metadata: Read-only · Actions: Read-only';
type Msg = { ok: boolean; text: string } | null;

function Step({ n, ok, title, children }: { n: number; ok: boolean | null; title: string; children: React.ReactNode }) {
  return (
    <div className="stepbox">
      <div className="stephead"><span className={'dot ' + (ok ? 'ok' : ok === false ? '' : '')}>{ok ? <Check size={13} /> : n}</span>{title}</div>
      {children}
    </div>
  );
}
const Code = ({ text }: { text: string }) => (
  <div className="code"><span>{text}</span><button className="link" aria-label="Nusxalash" onClick={() => void navigator.clipboard?.writeText(text)}><Copy size={14} /></button></div>
);

/** Loyiha > "Bulut": kompyuter o'chiq bo'lganda ham telefondan vazifa berish (GitHub Actions + Claude). Token saqlanmaydi. */
export function CloudPanel({ project, onClose }: { project: Project; onClose: () => void }) {
  const pid = project.id; const api = bridge.cloud;
  const [info, setInfo] = useState<CloudInfo | null>(null);
  const [tasks, setTasks] = useState<CloudTask[]>([]);
  const [tmsg, setTmsg] = useState<Msg>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState('');
  const [tok, setTok] = useState('');
  const [model, setModel] = useState(() => localStorage.getItem('gooma.cloud.model') || CLOUD_DEFAULT_MODEL);
  const [conn, setConn] = useState<ClaudeConnectState | null>(null);
  const [code, setCode] = useState('');
  const [manual, setManual] = useState(false);
  const [qr, setQr] = useState('');
  const [fix, setFix] = useState<{ n: number; text: string } | null>(null);
  const [nt, setNt] = useState({ title: '', body: '' });
  const [key, setKey] = useState<CloudKeyStatus | null>(null);
  const [keyTok, setKeyTok] = useState('');
  const [enable, setEnable] = useState<(CloudEnableResult & { error?: string }) | null>(null);
  const [health, setHealth] = useState<CloudKeyHealth | null>(null);
  const loadKey = useCallback(async () => { if (api?.keyStatus) setKey(await api.keyStatus().catch(() => null)); }, [api]);
  useEffect(() => { void loadKey(); }, [loadKey]);
  const saveKey = async () => {
    const t = keyTok; setKeyTok(''); setBusy('key'); setMsg(null);
    try { const r = await api!.keySave!(t); setMsg(r.ok ? { ok: true, text: 'Claude kaliti shifrlab saqlandi (bir marta)' } : { ok: false, text: r.error ?? 'Xato' }); await loadKey(); }
    catch (e) { setMsg({ ok: false, text: String((e as Error).message ?? e) }); }
    setBusy('');
  };
  const removeKey = async () => { await api!.keyRemove?.(); setHealth(null); await loadKey(); setMsg({ ok: true, text: 'Saqlangan kalit o‘chirildi' }); };
  const enableAll = async () => {
    setBusy('enable'); setMsg(null); setEnable(null); setHealth(null);
    try { setEnable(await api!.enableAll!(pid)); } catch (e) { setMsg({ ok: false, text: String((e as Error).message ?? e) }); }
    setBusy(''); await check();
  };
  const testKey = async () => {
    setBusy('health');
    try { setHealth(await api!.keyHealth!(pid)); } catch (e) { setHealth({ state: 'unknown', detail: String((e as Error).message ?? e) }); }
    setBusy('');
  };

  const check = useCallback(async () => { if (api) setInfo(await api.info(pid).catch(() => null)); }, [api, pid]);
  const loadTasks = useCallback(async () => {
    if (!api) return;
    const r = await api.tasks(pid).catch((e) => ({ ok: false, error: String(e), tasks: [] as CloudTask[] }));
    if (r.ok) { setTasks(r.tasks); setTmsg(null); } else setTmsg({ ok: false, text: r.error ?? 'Vazifalarni olib bo‘lmadi' });
  }, [api, pid]);
  useEffect(() => { void check(); }, [check]);
  useEffect(() => { if (!info?.workflow || !info.repo) return; void loadTasks(); const t = setInterval(() => void loadTasks(), 20000); return () => clearInterval(t); }, [info?.workflow, info?.repo, loadTasks]);
  useEffect(() => { if (info?.repo) void api?.qr?.(info.repo).then(setQr).catch(() => {}); }, [api, info?.repo]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error?: string } & Record<string, unknown>>, okText: string) => {
    setBusy(key); setMsg(null);
    try { const r = await fn(); setMsg(r.ok ? { ok: true, text: (r.note as string) || okText } : { ok: false, text: r.error ?? 'Xato' }); }
    catch (e) { setMsg({ ok: false, text: String((e as Error).message ?? e) }); }
    setBusy(''); await check();
  };
  const saveSecret = () => { const t = tok; setTok(''); void run('secret', () => api!.setSecret(pid, t), 'Token GitHub secret sifatida saqlandi'); };

  useEffect(() => api?.onConnectState?.((s) => setConn(s)), [api]);
  const connecting = !!conn && !['done', 'error', 'cancelled'].includes(conn.phase);
  const connect = async () => {
    setConn({ phase: 'start', text: 'Claude ishga tushmoqda…' }); setMsg(null); setCode('');
    try {
      const r = await api!.connectClaude!(pid);
      if (r.unsupported) { setManual(true); setConn(null); setMsg({ ok: false, text: r.error ?? 'Bu tizimda avtomatik ulash yo‘q — qo‘lda qiling' }); }
      else if (!r.ok && !r.cancelled) setMsg({ ok: false, text: r.error ?? 'Xato' });
      else if (r.ok) setMsg({ ok: true, text: 'Claude kaliti ulandi' });
    } catch (e) { setMsg({ ok: false, text: String((e as Error).message ?? e) }); }
    await check();
  };

  if (!api) return (
    <div className="modal" onClick={onClose}><div className="card tpanel cpanel" onClick={(e) => e.stopPropagation()}>
      <h3>Bulut</h3><div className="msg bad">Bulut faqat gooma ilovasida ishlaydi.</div></div></div>
  );
  const repoOk = !!info?.repo; const ghOk = !!info?.ghInstalled && !!info.ghLoggedIn;
  return (
    <div className="modal" onClick={onClose}>
      <div className="card tpanel cpanel" role="dialog" aria-label="Bulut vazifalari" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}><Cloud size={18} />Bulut vazifalari</h3>
          <button className="btn" aria-label="Yopish" onClick={onClose}><X size={16} /></button>
        </div>
        <span className="tiny muted">Kompyuter o‘chiq bo‘lsa ham telefondan vazifa bering: Claude GitHub Actions’da, loyihangizning yopiq repo’sida ishlaydi.</span>

        {api.enableAll && <div className="stepbox">
          <div className="stephead"><KeyRound size={14} />Bir martalik sozlash</div>
          {key?.saved ? (
            <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="tiny"><Check size={12} /> Claude kaliti saqlangan ({key.savedAt ? new Date(key.savedAt).toLocaleDateString('uz-UZ') : ''})</span>
              <button className="btn" onClick={() => void removeKey()}>Kalitni o‘chirish</button>
            </div>
          ) : (
            <>
              <span className="tiny muted">Claude kalitini (terminalda <code>claude setup-token</code>) bir marta kiriting. U shu kompyuterda shifrlanib saqlanadi va barcha loyihalar uchun ishlatiladi.</span>
              <div className="row"><input type="password" autoComplete="off" spellCheck={false} value={keyTok} onChange={(e) => setKeyTok(e.target.value)} placeholder="sk-ant-oat01-…" />
                <button className="btn primary" disabled={!keyTok.trim() || !!busy} onClick={() => void saveKey()}>Claude kalitini saqlash (bir marta)</button></div>
            </>
          )}
          <div className="row"><button className="btn primary" disabled={!key?.saved || !!busy} onClick={() => void enableAll()}>
            {busy === 'enable' ? <Loader2 size={14} style={{ animation: 'sp .8s linear infinite' }} /> : <Cloud size={14} />}Bulutni yoqish</button></div>
          {enable && <ul className="help" style={{ listStyle: 'none', paddingLeft: 0, margin: 0 }}>
            {enable.steps.map((st) => <li key={st.id} className={st.ok ? '' : 'muted'}>{st.ok ? <Check size={12} /> : <X size={12} />} {st.label}{st.detail ? ` — ${st.detail}` : ''}</li>)}
            {enable.error && <li className="muted">{enable.error}</li>}
          </ul>}
          {info?.secret && key?.saved && <div className="row" style={{ alignItems: 'center', gap: 8 }}>
            {health?.state === 'invalid' ? <span className="msg bad">Kalit yaroqsiz — yangilang</span>
              : <span className="tiny"><Check size={12} /> Kalit qo‘yilgan{key.savedAt ? ` (${new Date(key.savedAt).toLocaleDateString('uz-UZ')})` : ''}{health?.state === 'ok' ? ' · oxirgi run muvaffaqiyatli' : ''}</span>}
            {health && health.state === 'unknown' && <span className="tiny muted">{health.detail}</span>}
            <button className="btn" disabled={!!busy} onClick={() => void testKey()}>{busy === 'health' ? 'Tekshirilmoqda…' : 'Sinash'}</button>
          </div>}
        </div>}

        <Step n={1} ok={repoOk} title="GitHub repo ulangan">
          {repoOk ? <span className="tiny">Repo: <b className="mono">{info!.repo}</b>{info!.ghUser ? ` · gh: ${info!.ghUser}` : ''}</span> : (
            <>
              <span className="tiny muted">Repo ulanmagan. “GitHub” tugmasi orqali havolani kiriting{ghOk ? ' yoki yangi yopiq repo yarating' : ''}.</span>
              {ghOk
                ? <div className="row"><button className="btn primary" disabled={!!busy} onClick={() => void run('repo', () => api.createRepo(pid), 'Yopiq repo yaratildi va ulandi')}>{busy === 'repo' ? 'Yaratilmoqda…' : 'Yopiq repo yaratish'}</button></div>
                : <span className="tiny muted">{info?.ghInstalled ? 'gh tizimga kirmagan: terminalda `gh auth login` ni bajaring.' : 'gh CLI topilmadi (https://cli.github.com). Qo‘lda: github.com/new orqali yopiq repo yarating va havolasini “GitHub” tugmasidan ulang.'}</span>}
            </>
          )}
        </Step>

        <Step n={2} ok={!!info?.workflow} title="Workflow faylini qo‘shish">
          <label>Model<input className="mono" value={model} onChange={(e) => { setModel(e.target.value); localStorage.setItem('gooma.cloud.model', e.target.value); }} /></label>
          <span className="tiny muted">.github/workflows/gooma-cloud.yml yoziladi, commit va push qilinadi. Faqat repo egasi ishga tushira oladi.</span>
          <div className="row"><button className="btn primary" disabled={!repoOk || !!busy} onClick={() => void run('wf', () => api.installWorkflow(pid, model.trim() || undefined), 'Workflow qo‘shildi va push qilindi')}>{busy === 'wf' ? 'Yozilmoqda…' : info?.workflow ? 'Yangilash va push qilish' : 'Workflow faylini qo‘shish'}</button></div>
        </Step>

        <details><summary className="tiny muted">Boshqa usullar</summary>
        <Step n={3} ok={info?.secret ?? null} title="Boshqa usullar (Claude kaliti)">
          {info?.secret && !connecting && <div className="msg ok" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Check size={14} />Kalit qo‘yilgan{key?.savedAt ? ` (${new Date(key.savedAt).toLocaleDateString('uz-UZ')})` : ''}</div>}
          {api.connectClaude && <>
            <span className="tiny muted">Brauzer ochiladi: Claude’da “Authorize” ni bosing. Kalit avtomatik GitHub’ga yoziladi (ko‘rsatilmaydi va saqlanmaydi).</span>
            <div className="row">
              <button className="btn primary" disabled={!repoOk || !ghOk || connecting || !!busy} onClick={() => void connect()}>
                {connecting ? <Loader2 size={14} style={{ animation: "sp .8s linear infinite" }} /> : <KeyRound size={14} />}Claude kalitini bir bosishda ulash
              </button>
              {connecting && <button className="btn" onClick={() => void api.connectCancel?.()}><X size={14} />Bekor qilish</button>}
            </div>
            {conn && conn.phase !== 'error' && <span className="tiny" role="status">{conn.text}</span>}
            {conn?.phase === 'code' && (
              <div className="row"><input autoFocus autoComplete="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Brauzerdagi kodni shu yerga qo‘ying"
                onKeyDown={(e) => { if (e.key === 'Enter' && code.trim()) { const c = code; setCode(''); void api.connectCode?.(c); } }} />
                <button className="btn primary" disabled={!code.trim()} onClick={() => { const c = code; setCode(''); void api.connectCode?.(c); }}>Yuborish</button></div>
            )}
          </>}
          <details open={manual || !api.connectClaude}>
            <summary className="tiny muted">Qo‘lda qilish</summary>
            <ol className="help"><li>Terminalda <code>claude setup-token</code> ni ishga tushiring va chiqqan tokenni nusxalang.</li>
              <li>Quyiga qo‘ying va “GitHub’ga yozish” bosing (token saqlanmaydi, faqat <code>gh secret set</code> ga uzatiladi).</li></ol>
            <div className="row"><input type="password" autoComplete="off" spellCheck={false} value={tok} onChange={(e) => setTok(e.target.value)} placeholder="Token (sk-ant-oat…)" />
              <button className="btn primary" disabled={!repoOk || !ghOk || !tok.trim() || !!busy} onClick={saveSecret}>GitHub’ga yozish</button></div>
            <span className="tiny muted">Qo‘lda: GitHub repo &gt; Settings &gt; Secrets and variables &gt; Actions &gt; New repository secret, nomi: <code>{CLOUD_SECRET}</code>.</span>
          </details>
        </Step>
        </details>

        <Step n={4} ok={null} title="Telefon uchun kalit">
          <ol className="help"><li>GitHub &gt; Settings &gt; Developer settings &gt; Fine-grained tokens &gt; Generate.</li>
            <li>Repository access: <b>Only select repositories</b> — faqat <b className="mono">{info?.repo ?? 'shu repo'}</b>.</li>
            <li>Ruxsatlar: {TOKEN_PERMS}.</li>
            <li>Telefonda Bulut &gt; Sozlamalar’ga repo nomi va tokenni kiriting (token bu kanal orqali yuborilmaydi — o‘zingiz yozasiz).</li></ol>
          {info?.repo && <div className="row" style={{ alignItems: 'center', gap: 12 }}>{qr && <img src={qr} alt="Repo QR" width={96} height={96} style={{ borderRadius: 8 }} />}<Code text={info.repo} /></div>}
        </Step>

        {msg && <div className={'msg ' + (msg.ok ? 'ok' : 'bad')}>{msg.text}</div>}

        {info?.workflow && <>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <h4>Vazifalar</h4><button className="btn" onClick={() => void loadTasks()}><RefreshCw size={14} />Yangilash</button>
          </div>
          <div className="row">
            <input placeholder="Yangi vazifa sarlavhasi" value={nt.title} onChange={(e) => setNt({ ...nt, title: e.target.value })} />
            <button className="btn" disabled={!nt.title.trim()} onClick={async () => { const r = await api.createTask(pid, nt.title, nt.body); if (r.ok) { setNt({ title: '', body: '' }); void loadTasks(); } else setTmsg({ ok: false, text: r.error ?? 'Xato' }); }}><Plus size={14} />Qo‘shish</button>
          </div>
          {tmsg && <div className={'msg ' + (tmsg.ok ? 'ok' : 'bad')}>{tmsg.text}</div>}
          {tasks.length === 0 && !tmsg && <span className="tiny muted">Hozircha vazifa yo‘q. Telefondan yoki yuqoridan qo‘shing.</span>}
          {tasks.map((t) => (
            <div key={t.number}>
              <div className="task">
                <span className={'chipst ' + t.status}>{CLOUD_STATUS_LABEL[t.status]}</span>
                <span><b>#{t.number}</b> {t.title}</span>
                <span className="acts">
                  {t.pr && !t.pr.merged && t.status !== 'closed' && <button className="btn primary" disabled={t.status === 'running'} onClick={() => void run('m' + t.number, () => api.merge(pid, t.pr!.number), 'PR qabul qilindi. Sinxronlashda kod olinadi.').then(loadTasks)}><GitMerge size={14} />Qabul qilish</button>}
                  {t.status !== 'merged' && t.status !== 'closed' && <button className="btn" onClick={() => setFix({ n: t.pr?.number ?? t.number, text: '' })}>Tuzat</button>}
                  {t.pr && <a className="btn" href={t.pr.url} target="_blank" rel="noreferrer" aria-label="PR"><ExternalLink size={14} />PR</a>}
                </span>
              </div>
              {fix && fix.n === (t.pr?.number ?? t.number) && (
                <div className="row" style={{ marginTop: 6 }}>
                  <input autoFocus placeholder="Nimani tuzatish kerak? (@claude avtomatik qo‘shiladi)" value={fix.text} onChange={(e) => setFix({ ...fix, text: e.target.value })} />
                  <button className="btn primary" disabled={!fix.text.trim()} onClick={() => { const f = fix; setFix(null); void run('c' + f.n, () => api.comment(pid, f.n, f.text), 'Izoh yuborildi, Claude davom etadi').then(loadTasks); }}>Yuborish</button>
                </div>
              )}
            </div>
          ))}
        </>}
      </div>
    </div>
  );
}
