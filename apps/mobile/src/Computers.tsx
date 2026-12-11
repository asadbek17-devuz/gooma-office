import { useState } from 'react';
import { MoreVertical, Pencil, Trash2, Plus, Check, Info } from 'lucide-react';
import type { Computer } from './computers';
import { lastSeenText } from './computers';
import type { CInfo } from './connection';
import { ConnBar } from './ui';

/** Kompyuter sarlavhasi: holat (nuqta rangi), oxirgi ko'rilgan, nomni o'zgartirish / o'chirish. Uzoq bosish ham amallarni ochadi. */
export function ComputerHeader({ c, info, onRetry, onRename, onRemove }: { c: Computer; info: CInfo; onRetry: () => void; onRename: (l: string) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(c.label);
  let t: ReturnType<typeof setTimeout> | undefined;
  const menu = <button className="mini ic" aria-label="Kompyuter amallari" onClick={() => setOpen((v) => !v)}><MoreVertical size={20} /></button>;
  return (
    <div className="chead" onPointerDown={() => { t = setTimeout(() => setOpen(true), 550); }} onPointerUp={() => clearTimeout(t)} onPointerLeave={() => clearTimeout(t)} onContextMenu={(e) => { e.preventDefault(); setOpen(true); }}>
      <ConnBar state={info.state} host={c.label} error={info.error} onRetry={onRetry} menu={menu} sub={info.state === 'online' ? undefined : `Oxirgi marta: ${lastSeenText(c.lastSeen)}`} />
      {open && (
        <div className="cacts">
          {edit ? (
            <div className="row"><input value={name} onChange={(e) => setName(e.target.value)} aria-label="Kompyuter nomi" />
              <button className="send" aria-label="Saqlash" disabled={!name.trim()} onClick={() => { onRename(name); setEdit(false); setOpen(false); }}><Check size={22} /></button></div>
          ) : <>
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
