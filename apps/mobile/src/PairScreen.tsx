import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Monitor, Smartphone, ScanLine, Link2, Camera, Image as ImageIcon, Share, SquarePlus, Wifi, CircleHelp } from 'lucide-react';
import { Logo } from './Logo';
import { decodeFromImageData, decodeQrFromFile, QR_NOT_FOUND } from './qrImage';

async function scanQr(): Promise<string | null> {
  const { BarcodeScanner, BarcodeFormat } = await import('@capacitor-mlkit/barcode-scanning');
  const perm = await BarcodeScanner.requestPermissions();
  if (perm.camera !== 'granted' && perm.camera !== 'limited') throw new Error('Kameraga ruxsat berilmadi');
  if (Capacitor.getPlatform() === 'android') {
    const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
    if (!available) await BarcodeScanner.installGoogleBarcodeScannerModule();
  }
  const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] });
  return barcodes[0]?.rawValue ?? null;
}

/** iPhone Safari'da, hali bosh ekranga qo'shilmagan bo'lsa true. */
export function showIosInstall(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (/[?&]ios=1/.test(location.search)) return true;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const safari = !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
  return ios && safari && !standalone;
}

const Step = ({ n, icon, title, text }: { n: number; icon: React.ReactNode; title: string; text: string }) => (
  <li className="step"><span className="step-n">{n}</span><span className="step-ic">{icon}</span><div><b>{title}</b><span>{text}</span></div></li>
);

export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Jonli kamera (faqat HTTPS / isSecureContext): har ~250ms kadrdan QR qidiradi. */
function LiveScan({ onPair, setMsg }: { onPair: (url: string) => boolean; setMsg: (m: string | null) => void }) {
  const [on, setOn] = useState(false);
  const vid = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | undefined, dead = false, timer: ReturnType<typeof setInterval> | undefined;
    const cv = document.createElement('canvas'); const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then((s) => {
      if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s; const v = vid.current!; v.srcObject = s; v.setAttribute('playsinline', 'true'); void v.play();
      timer = setInterval(() => {
        if (!v.videoWidth) return;
        const k = Math.min(1, 800 / v.videoWidth); cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k);
        ctx.drawImage(v, 0, 0, cv.width, cv.height);
        const t = decodeFromImageData(ctx.getImageData(0, 0, cv.width, cv.height));
        if (t) { if (onPair(t)) setOn(false); else setMsg('QR kod gooma havolasi emas.'); }
      }, 250);
    }).catch(() => { setMsg('Kameraga ruxsat berilmadi. Rasmga olish usulidan foydalaning.'); setOn(false); });
    return () => { dead = true; clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  return on
    ? <><video ref={vid} className="live-scan" muted playsInline /><button className="big" onClick={() => setOn(false)}>Kamerani yopish</button></>
    : <button className="big pri" onClick={() => setOn(true)}><ScanLine size={24} />Jonli skanerlash</button>;
}

/** Rasmdan QR o'qish (http'da ham ishlaydi): kamera (capture) yoki galereya. */
function PhotoQr({ onPair, setMsg, primary }: { onPair: (url: string) => boolean; setMsg: (m: string | null) => void; primary: boolean }) {
  const cam = useRef<HTMLInputElement>(null), gal = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (f?: File) => {
    if (!f) return;
    setMsg(null); setBusy(true);
    try { const v = await decodeQrFromFile(f); if (!v) setMsg(QR_NOT_FOUND); else if (!onPair(v)) setMsg('QR kod gooma havolasi emas. Kompyuterdagi gooma QR kodini suratga oling.'); }
    catch { setMsg(QR_NOT_FOUND); }
    finally { setBusy(false); }
  };
  const inp = (r: React.RefObject<HTMLInputElement | null>, capture: boolean) => (
    <input ref={r} type="file" accept="image/*" {...(capture ? { capture: 'environment' as const } : {})} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f); }} />
  );
  return (
    <>
      {inp(cam, true)}{inp(gal, false)}
      <button className={primary ? 'big pri' : 'big'} disabled={busy} onClick={() => cam.current?.click()}><Camera size={24} />{busy ? 'O‘qilmoqda…' : 'QR ni rasmga olish'}</button>
      <button className="big" disabled={busy} onClick={() => gal.current?.click()}><ImageIcon size={22} />Rasm tanlash</button>
    </>
  );
}

export function PairScreen({ onPair, error, onBack }: { onPair: (url: string) => boolean; error: string | null; onBack?: () => void }) {
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const native = Capacitor.isNativePlatform();
  const scan = async () => {
    setMsg(null);
    try { const v = await scanQr(); if (v && !onPair(v)) setMsg('QR kod gooma havolasi emas. Kompyuterdagi QR kodni skanerlang.'); }
    catch (e) { setMsg(`Skanerlab bo‘lmadi (${(e as Error).message}). Havolani pastga qo‘ying.`); }
  };
  return (
    <div className="pair">
      <div className="between"><Logo />{onBack && <button className="mini" onClick={onBack}>Bekor qilish</button>}</div>
      <h1>{onBack ? 'Yangi kompyuter qo‘shish' : 'Kompyuteringizga ulaning'}</h1>
      <p className="lead">Telefon kompyuterdagi gooma bilan juftlanadi. Bu bir marta qilinadi — keyin qayta skanerlash shart emas.</p>
      <ol className="steps">
        <Step n={1} icon={<Monitor size={26} />} title="Kompyuterda gooma’ni oching" text="Dastur ishlab turishi kerak." />
        <Step n={2} icon={<Smartphone size={26} />} title="“Telefon” tugmasini bosing" text="Ekranda QR kod chiqadi." />
        <Step n={3} icon={<ScanLine size={26} />} title={native ? 'QR kodni skanerlang' : 'QR kodni rasmga oling'} text={native ? 'Pastdagi tugma orqali.' : '“QR ni rasmga olish” tugmasini bosing.'} />
      </ol>
      {native && <button className="big pri" onClick={scan}><ScanLine size={24} />QR skanerlash</button>}
      {!native && typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && <LiveScan onPair={onPair} setMsg={setMsg} />}
      <PhotoQr onPair={onPair} setMsg={setMsg} primary={!native && !(typeof window !== 'undefined' && window.isSecureContext)} />
      <div className="card">
        <label htmlFor="pl" className="lbl"><Link2 size={18} />Havolani qo‘yish</label>
        <input id="pl" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://192.168.1.5:47321/#t=…" autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="url" />
        <button className="big" disabled={!url.trim()} onClick={() => { setMsg(null); onPair(url); }}>Ulanish</button>
      </div>
      {(msg || error) && <div className="err">{msg ?? error}</div>}
      <div className="card help">
        <h3><CircleHelp size={20} />Ulanmayaptimi?</h3>
        <ul>
          <li><Wifi size={18} />Telefon va kompyuter bitta Wi‑Fi’da bo‘lsin.</li>
          <li><Smartphone size={18} />Mobil internet o‘chiq bo‘lsin.</li>
          <li><Monitor size={18} />Kompyuterda gooma ochiq tursin.</li>
        </ul>
      </div>
      {showIosInstall() && (
        <div className="card ios">
          <h3><SquarePlus size={20} />Bosh ekranga qo‘shish</h3>
          <p>Ilovani tezroq ochish uchun:</p>
          <ol>
            <li>Safari pastidagi <Share size={18} className="inl" /> “Ulashish” tugmasini bosing.</li>
            <li>“Bosh ekranga qo‘shish” <SquarePlus size={18} className="inl" /> ni tanlang.</li>
            <li>“Qo‘shish” ni bosing.</li>
          </ol>
        </div>
      )}
    </div>
  );
}
