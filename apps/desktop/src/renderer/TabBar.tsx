import type { Project, ProjectLiveStatus } from '@gooma/shared';
import { Plus, X } from 'lucide-react';

export type Tone = 'running' | 'paused' | 'done';
interface Props {
  tabs: Project[];
  activeId: string | null;
  live: Record<string, ProjectLiveStatus>;
  tone: (p: Project) => Tone;
  unread: Set<string>;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onAdd: () => void;
}

export function TabBar({ tabs, activeId, live, tone, unread, onSelect, onClose, onAdd }: Props) {
  return (
    <nav className="tabbar">
      {tabs.map((p, i) => {
        const l = live[p.id];
        return (
          <div key={p.id} data-hint className={'tab' + (p.id === activeId ? ' on' : '')} onClick={() => onSelect(p.id)}
            onAuxClick={(e) => { if (e.button === 1) onClose(p.id); }} title={`${p.name} (Ctrl+${i + 1})`}>
            <i className={'ldot ' + tone(p)} />
            <span className="tname">{p.name}</span>
            <span className="tiny muted">{Math.round(l?.progress ?? 0)}%</span>
            {(l?.needsUser ?? 0) > 0 && <b className="tbadge" title="PM javob kutyapti">{l!.needsUser}</b>}
            {unread.has(p.id) && p.id !== activeId && <i className="udot" title="Yangi faollik" />}
            <button className="tx" aria-label="Yopish" onClick={(e) => { e.stopPropagation(); onClose(p.id); }}><X size={14} /></button>
          </div>
        );
      })}
      <button className="tadd" aria-label="Loyihalar" title="Loyihalar" onClick={onAdd}><Plus size={16} /></button>
    </nav>
  );
}
