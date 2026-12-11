import { useState } from 'react';
import { MoreVertical, Pencil, Trash2, Plus, Check, Info, Copy, Smartphone } from 'lucide-react';
import type { Computer } from './computers';
import { lastSeenText } from './computers';
import type { CInfo } from './connection';
import { ConnBar } from './ui';

/** Kompyuter sarlavhasi: holat (nuqta rangi), oxirgi ko'rilgan, nomni o'zgartirish / o'chirish. Uzoq bosish ham amallarni ochadi. */
export function ComputerHeader({ c, info, onRetry, onRename, onRemove, onManual }: { c: Computer; info: CInfo; onRetry: () => void; onRename: (l: string) => void; onRemove: () => void; onManual?: (url: string) => boolean }) {
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(c.label);
  const [man, setMan] = useState(c.manualUrl ?? '');
  const [manErr, setManErr] = useState(false);
  let t: ReturnType<typeof setTimeout> | undefined;
  const menu = <button className="mini ic" aria-label="Kompyuter amallari" onClick={() => setOpen((v) => !v)}><MoreVertical size={20} /></button>;
  return (
    <div className="chead" onPointerDown={() => { t = setTimeout(() => setOpen(true), 550); }} onPointerUp={() => clearTimeout(t)} onPointerLeave={() => clearTimeout(t)} onContextMenu={(e) => { e.preventDefault(); setOpen(true); }}>
      <ConnBar state={info.state} host={c.label} error={info.error} onRetry={onRetry} menu={menu} sub={info.state === 'online' ? undefined : `Oxirgi marta: ${lastSeenText(c.lastSeen)}`} />
      {info.state === 'online' && info.route && <span className="route-badge" data-route={info.route}>{info.route === 'tunnel' ? 'Internet orqali' : 'Wi‑Fi orqali'}</span>}
      {open && (
        <div className="cacts">
          {edit ? (
            <div className="row"><input value={name} onChange={(e) => setName(e.target.value)} aria-label="Kompyuter nomi" />
              <button className="send" aria-label="Saqlash" disabled={!name.trim()} onClick={() => { onRename(name); setEdit(false); setOpen(false); }}><Check size={22} /></button></div>
          ) : <>
            {onManual && <div className="row"><input value={man} onChange={(e) => { setMan(e.target.value); setManErr(false); }} placeholder="https://….trycloudflare.com (internet manzili)" aria-label="Internet manzili" autoCapitalize="off" spellCheck={false} inputMode="url" aria-invalid={manErr} />
              <button className="send" aria-label="Manzilni saqlash" onClick={() => setManErr(!onManual(man))}><Check size={22} /></button></div>}
            <button className="big" onClick={() => setEdit(true)}><Pencil size={20} />Nomini o‘zgartirish</button>
            <button className="big bad" onClick={() => { if (confirm(`“${c.label}” telefondan o‘chirilsinmi? Qayta ulash uchun QR kerak bo‘ladi.`)) onRemove(); }}><Trash2 size={20} />O‘chirish</button>
          </>}
        </div>
      )}
    </div>
  );
}

export const AddComputer = ({ onClick }: { onClick: () => void }) => (
  <>
    <button className="big" onClick={onClick}><Plus size={22} />Kompyuter qo‘shish</button>
    <p className="note"><Info size={16} />Kompyuterlar bitta ilovada birga ko‘rinadi. Boshqa kompyuterning QR havolasini shu yerga qo‘ying — Kamera bilan ochsangiz alohida ilova ochiladi.</p>
  </>
);

async function copyText(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* zaxira */ }
  const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, t.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* */ }
  ta.remove(); return ok;
}

/** Juftlash havolasi Kamera orqali yangi origin'da ochilganda: asosiy ilovaga qo'shishni tushuntiradi. */
export function DirectOpenCard({ host, secret, onUseHere }: { host: string; secret: string; onUseHere: () => void }) {
  const link = `http://${host}/#t=${secret}`;
  const [done, setDone] = useState<boolean | null>(null);
  return (
    <div className="card">
      <h3><Smartphone size={20} />Bu kompyuterni asosiy gooma ilovangizga qo‘shmoqchimisiz?</h3>
      <button className="big pri" onClick={async () => setDone(await copyText(link))}><Copy size={22} />{done ? 'Nusxalandi' : 'Havolani nusxalash'}</button>
      {done === false && <><p className="note">Avtomatik nusxalanmadi. Havolani qo‘lda belgilab nusxalang:</p><input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Havola" /></>}
      <ol>
        <li>Bosh ekrandagi gooma’ni oching.</li>
        <li>“Kompyuter qo‘shish” ni bosing.</li>
        <li>Havolani qo‘ying.</li>
      </ol>
      <button className="mini" onClick={onUseHere}>Faqat shu yerda ishlatish</button>
    </div>
  );
}
