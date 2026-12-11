import { useEffect, useState } from 'react';
import type { Project } from '@gooma/shared';
import { bridge } from '../bridge';
import { Logo } from '../Logo';
import { ArrowRight, Plus, FolderOpen } from 'lucide-react';

const ST = { running: 'Ishlayapti', paused: 'Pauzada', done: 'Tugagan' } as const;

export function Projects({ onNew, onOpen }: { onNew: () => void; onOpen: (p: Project) => void }) {
  const [list, setList] = useState<Project[] | null>(null);
  useEffect(() => { bridge.listProjects().then(setList).catch(() => setList([])); }, []);
  return (
    <div className="page">
      <div className="wrap">
        <header className="top"><Logo size={30} /><button className="btn primary" onClick={onNew}><Plus size={16} />Yangi loyiha</button></header>
        <div className="hero"><div><div className="eyebrow">Ofislaringiz</div><h1>Loyihalar</h1><p>Har loyihaning o‘z jamoasi va sessiyasi bor — qolgan joyidan davom etadi.</p></div></div>
        {list && list.length === 0 && (
          <div className="empty"><h2>Hali loyiha yo‘q</h2><span>Birinchi jamoangizni tuzing — PM qolganini o‘zi tashkil qiladi.</span><button className="btn primary big" onClick={onNew}>Jamoa tuzish</button></div>
        )}
        <div className="grid">
          {(list ?? []).map((p) => (
            <div className="card proj" key={p.id}>
              <div className="rhead"><b>{p.name}</b><span className={'pill ' + p.status}><i className="dot" />{ST[p.status]}</span></div>
              <div className="tiny muted mono ih"><FolderOpen size={14} />{p.path}</div>
              <div className="tiny muted">Oxirgi faollik: {new Date(p.lastActiveAt).toLocaleString('uz-UZ')}</div>
              <button className="btn primary" onClick={() => onOpen(p)}>Ofisga kirish<ArrowRight size={16} /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
