import { useSyncExternalStore } from 'react';
import { DocSession } from '../session';
import { Icon } from './icons';
import { isWebPath } from '../webfiles';

function Tab({ session, active, onSelect, onClose }: { session: DocSession; active: boolean; onSelect: () => void; onClose: () => void }) {
  useSyncExternalStore(session.subscribe, session.getVersion);
  const unsaved = session.dirty && session.file.kind === 'file';
  return (
    <div
      className={'tab' + (active ? ' on' : '')}
      role="tab"
      aria-selected={active}
      title={isWebPath(session.file.path) ? session.file.name : (session.file.path ?? session.file.name)}
      onClick={onSelect}
      onAuxClick={(e) => e.button === 1 && onClose()}
    >
      <Icon.frame />
      <span className="tab-name">{session.file.name}</span>
      {unsaved && <span className="dirty" aria-label="Alterações não salvas" />}
      <button
        className="tab-close"
        aria-label={`Fechar ${session.file.name}`}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        <Icon.close />
      </button>
    </div>
  );
}

export function TabBar(props: { sessions: DocSession[]; active: string; onSelect: (key: string) => void; onClose: (key: string) => void }) {
  return (
    <nav className="tabbar" role="tablist" aria-label="Arquivos abertos">
      <button className={'tab home-tab' + (props.active === 'home' ? ' on' : '')} role="tab" aria-selected={props.active === 'home'} aria-label="Início" title="Início" onClick={() => props.onSelect('home')}>
        <Icon.home />
      </button>
      {props.sessions.map((s) => (
        <Tab key={s.key} session={s} active={props.active === s.key} onSelect={() => props.onSelect(s.key)} onClose={() => props.onClose(s.key)} />
      ))}
    </nav>
  );
}
