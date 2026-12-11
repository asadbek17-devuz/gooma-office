import { useState } from 'react';
import { bridge } from '../bridge';
import { Logo } from '../Logo';
import { Check, CheckCircle2, LogOut, Mail } from 'lucide-react';

export function Login({ onDone }: { onDone: () => void }) {
  const [st, setSt] = useState<'idle' | 'wait' | 'ok'>('idle');
  const [err, setErr] = useState('');
  const go = async () => {
    setSt('wait'); setErr('');
    const r = await bridge.auth.login();
    if (r.ok) { setSt('ok'); setTimeout(onDone, 900); } else { setSt('idle'); setErr(r.error ?? 'Kirib bo\'lmadi'); }
  };
  const steps = ['“Gmail orqali kirish”ni bosing', 'Brauzer ochiladi — akkauntni tanlang', 'Ruxsat bering', 'gooma ga avtomatik qaytasiz'];
  return (
    <div className="center">
      <div className="login">
        <div className="intro">
          <Logo size={64} />
          <h1>Oxirgi qadam: Claude'ni ulang</h1>
          <p>Terminaldagi Claude kabi: brauzer ochiladi, Gmail akkauntingizni tanlaysiz va gooma ga qaytasiz.</p>
          <ol>{steps.map((t, i) => <li key={i}><b>{i + 1}</b>{t}</li>)}</ol>
        </div>
        <div className="box">
          <div className="onb-steps">
            <span className="done"><i><Check size={13} /></i>Hisob</span><em />
            <span className="cur"><i>2</i>Claude ulash</span><em />
            <span><i>3</i>Loyihalar</span>
          </div>
          <h2>Claude akkauntini ulang</h2>
          <p className="tiny muted" style={{ margin: '0 0 6px' }}>Agentlar sizning Claude akkauntingiz orqali ishlaydi. Ulamasdan davom etib bo‘lmaydi.</p>
          {st === 'idle' && (<>
            <button className="btn light big wide" onClick={go}>
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden><path d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4z" fill="#4285F4"/><path d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z" fill="#34A853"/><path d="M6.4 14a6 6 0 0 1 0-3.9V7.5H3.1a10 10 0 0 0 0 9z" fill="#FBBC05"/><path d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.5l3.3 2.6C7.2 7.7 9.4 5.9 12 5.9z" fill="#EA4335"/></svg>
              Gmail orqali kirish
            </button>
            <button className="btn big wide" onClick={go}><Mail size={18} />Claude akkaunt (email) bilan</button>
          </>)}
          {st === 'wait' && <div className="status"><span className="spinner" /> Brauzerda davom eting…</div>}
          {st === 'ok' && <div className="status ok"><CheckCircle2 size={22} />Kirdingiz!</div>}
          {err && <div className="err">{err}</div>}
          <div className="or">yoki</div>
          <p className="tiny muted" style={{ margin: 0 }}>API kalit bilan ishlash uchun ANTHROPIC_API_KEY muhit o‘zgaruvchisini o‘rnatib, ilovani qayta ishga tushiring.</p>
          <button className="link" onClick={() => { void bridge.users?.logout().then(() => location.reload()); }}><LogOut size={14} /> Boshqa foydalanuvchi</button>
        </div>
      </div>
    </div>
  );
}
