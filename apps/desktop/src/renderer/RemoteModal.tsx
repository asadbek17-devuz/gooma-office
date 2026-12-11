import { useEffect, useState } from 'react';
import type { RemoteStatus } from '@gooma/shared';
import { Smartphone, Copy, Check, RefreshCw, X } from 'lucide-react';
import { bridge, isMock } from './bridge';

export function RemoteModal({ onClose }: { onClose: () => void }) {
  const [st, setSt] = useState<RemoteStatus>({ running: false });
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');
  const api = bridge.remote;

  useEffect(() => { void api?.status().then(setSt).catch(() => {}); }, [api]);
  useEffect(() => {
    if (!st.running || !api) return;
    const t = setInterval(() => { void api.status().then(setSt).catch(() => {}); }, 3000);
    return () => clearInterval(t);
  }, [st.running, api]);

  const run = async (f: () => Promise<RemoteStatus | void>) => {
    setBusy(true); setErr('');
    try { const r = await f(); setSt(r ?? { running: false }); } catch (e) { setErr(String((e as Error).message ?? e)); }
    setBusy(false);
  };
  const toggle = (on: boolean) => {
    if (isMock || !api) { setSt(on ? { running: true, pairingUrl: 'http://192.168.0.10:4545/#t=demo' } : { running: false }); return; }
    void run(() => (on ? api.start() : api.stop().then(() => undefined)));
  };
  const copy = () => {
    if (!st.pairingUrl) return;
    void navigator.clipboard.writeText(st.pairingUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }).catch(() => {});
  };

  return (
    <div className="modal" onClick={onClose}>
      <div className="card" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}><Smartphone size={18} />Telefon</h3>
          <button className="btn" aria-label="Yopish" onClick={onClose}><X size={16} /></button>
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
          <input type="checkbox" checked={st.running} disabled={busy} onChange={(e) => toggle(e.target.checked)} /> Telefondan boshqarish
        </label>
        {err && <div className="tiny" style={{ color: 'var(--orange-2)' }}>{err}</div>}
        {st.running && (
          <>
            <div style={{ display: 'grid', placeItems: 'center' }}>
              {st.qrDataUrl
                ? <img src={st.qrDataUrl} alt="QR kod" width={200} height={200} style={{ borderRadius: 12, background: '#fff' }} />
                : <div style={{ width: 200, height: 200, borderRadius: 12, background: 'repeating-conic-gradient(#222 0 25%, #eee 0 50%) 0 0/20px 20px', opacity: .6 }} aria-label="QR (namuna)" />}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <code className="tiny" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{st.pairingUrl}</code>
              <button className="btn" onClick={copy} aria-label="Nusxalash">{copied ? <Check size={16} /> : <Copy size={16} />}</button>
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="tiny muted">Ulangan telefonlar: {st.clients ?? '—'}</span>
              <button className="btn" disabled={busy || isMock || !api} onClick={() => api && void run(() => api.rotate())}><RefreshCw size={16} />Yangi kalit</button>
            </div>
          </>
        )}
        {st.running && api?.setTunnel && (
          <>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" checked={!!st.tunnelWanted} disabled={busy} onChange={(e) => void run(() => api.setTunnel!(e.target.checked))} /> Internet orqali ulanish
            </label>
            {st.tunnelWanted && (
              <div className="tiny muted" style={{ lineHeight: 1.5 }}>
                {st.tunnel === 'on' && <>Yoniq: <code>{st.tunnelUrl}</code></>}
                {st.tunnelProgress !== undefined && <>Yuklanmoqda: {Math.round(st.tunnelProgress * 100)}%<br /></>}
                {st.tunnel === 'starting' && 'Tunnel ochilmoqda…'}
                {st.tunnel === 'error' && 'Tunnel uzildi, qayta uriniladi…'}
                {st.tunnel === 'missing' && (
                  <>cloudflared topilmadi. {st.tunnelAsset
                    ? <button className="btn" disabled={busy} onClick={() => void run(async () => { const r = await api.installTunnel!(); if (!r.ok) setErr(r.error ?? 'Xato'); return api.status(); })}>Yuklab olish va yoqish</button>
                    : 'cloudflared ni qo‘lda o‘rnating.'}</>
                )}
              </div>
            )}
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" checked={!!st.keepAwake} disabled={busy} onChange={(e) => void run(() => api.setKeepAwake!(e.target.checked))} /> Uxlab qolmasin
            </label>
            <div className="tiny muted" style={{ lineHeight: 1.5 }}>
              Qopqoq yopilganda ham ishlashi uchun tizim sozlamalarida ‘qopqoq yopilganda hech narsa qilmasin’ ni tanlang.
            </div>
            <div className="tiny" style={{ lineHeight: 1.5 }}>
              Uydan tashqarida ishlatish uchun telefonda shu manzilni oching va bosh ekranga qo‘shing: <code>{st.appUrl ?? 'https://asadbek17-devuz.github.io/gooma-release/app/'}</code>
            </div>
            {st.appQrDataUrl && <div style={{ display: 'grid', placeItems: 'center' }}><img src={st.appQrDataUrl} alt="Internet uchun QR kod" width={160} height={160} style={{ borderRadius: 12, background: '#fff' }} /></div>}
          </>
        )}
        <div className="tiny muted" style={{ lineHeight: 1.5 }}>
          iPhone: havolani Safari’da oching, Ulashish tugmasini bosing va “Bosh ekranga qo‘shish”ni tanlang.<br />
          Uydan tashqarida ishlash uchun Tailscale yoki Cloudflare Tunnel (bepul) ishlating. Kompyuter yoqiq turishi kerak.
        </div>
      </div>
    </div>
  );
}
