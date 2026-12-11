import { useState } from 'react';
import { Capacitor } from '@capacitor/core';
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

export function PairScreen({ onPair, error }: { onPair: (url: string) => boolean; error: string | null }) {
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const scan = async () => {
    setMsg(null);
    try { const v = await scanQr(); if (v && !onPair(v)) setMsg('QR kod gooma juftlash havolasi emas.'); }
    catch (e) { setMsg(`Skanerlab bo‘lmadi (${(e as Error).message}). Havolani qo‘lda kiriting.`); }
  };
  const box: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 14, padding: 24, minHeight: '100vh', justifyContent: 'center', maxWidth: 420, margin: '0 auto' };
  const btn: React.CSSProperties = { padding: '12px 16px', borderRadius: 10, border: 0, background: '#FF5A1F', color: '#fff', font: 'inherit', fontWeight: 600 };
  return (
    <div style={box}>
      <Logo />
      <h2 style={{ margin: 0 }}>Ulash</h2>
      <p style={{ margin: 0, opacity: 0.7 }}>Kompyuterdagi gooma ilovasida «Telefon» bo‘limidagi QR kodni skanerlang.</p>
      <button style={btn} onClick={scan}>QR kodni skanerlash</button>
      <label style={{ opacity: 0.7, fontSize: 13 }}>Juftlash havolasini kiriting</label>
      <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://192.168.1.5:8787/#t=…" autoCapitalize="off" autoCorrect="off" spellCheck={false}
        style={{ padding: 12, borderRadius: 10, border: '1px solid #333', background: '#161618', color: '#fff', font: 'inherit' }} />
      <button style={{ ...btn, background: '#222' }} onClick={() => url.trim() && onPair(url)}>Ulanish</button>
      {(msg || error) && <div style={{ color: '#ff8a80', fontSize: 14 }}>{msg ?? error}</div>}
    </div>
  );
}
