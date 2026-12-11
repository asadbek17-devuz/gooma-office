import { Trash2, FolderSearch } from 'lucide-react';
import type { Project } from '@gooma/shared';

/** Loyihani gooma'dan o'chirishni tasdiqlash (kompyuterdagi fayllar o'chirilmaydi). */
export function DeleteConfirm({ project, onCancel, onConfirm }: { project: Project; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="modal" role="dialog" aria-label="Loyihani o‘chirish" onClick={onCancel}>
      <div className="card" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: 0 }}>Loyihani o‘chirish: {project.name}</h3>
        <p className="muted" style={{ margin: 0 }}>Loyiha gooma'dan o‘chiriladi. Kompyuterdagi fayllar o‘chirilmaydi.</p>
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn" onClick={onCancel}>Bekor qilish</button>
          <button className="btn danger" onClick={onConfirm}><Trash2 size={16} />Loyihani o‘chirish</button>
        </div>
      </div>
    </div>
  );
}

/** Papka topilmadi holati: qayta tanlash yoki o'chirish. */
export function MissingBar({ onRelocate, onDelete }: { onRelocate: () => void; onDelete: () => void }) {
  return (
    <div className="missbar" role="alert">
      <b>Papka topilmadi</b>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn" onClick={onRelocate}><FolderSearch size={16} />Papkani qayta tanlash</button>
        <button className="btn danger" onClick={onDelete}><Trash2 size={16} />Loyihani o‘chirish</button>
      </div>
    </div>
  );
}
