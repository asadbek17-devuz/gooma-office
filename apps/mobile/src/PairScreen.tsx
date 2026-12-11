import { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Monitor, Smartphone, ScanLine, Link2, Share, SquarePlus, Wifi, CircleHelp } from 'lucide-react';
import { Logo } from './Logo';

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
        <Step n={3} icon={<ScanLine size={26} />} title={native ? 'QR kodni skanerlang' : 'QR kodni iPhone Kamerasi bilan skanerlang'} text={native ? 'Pastdagi tugma orqali.' : 'Chiqqan havolani bosing — ilova ochiladi.'} />
      </ol>
      {native && <button className="big pri" onClick={scan}><ScanLine size={24} />QR skanerlash</button>}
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
