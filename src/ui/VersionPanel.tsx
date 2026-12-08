import { useEffect, useState, useSyncExternalStore } from 'react';
import { DocSession } from '../session';
import { VersionMeta } from '../workspace';
import { Icon } from './icons';
import { fullTime, relativeTime } from './time';

/** Version history in place of the properties panel. */
export function VersionPanel(props: {
  session: DocSession;
  selected: string | null;
  onSelect: (v: VersionMeta | null) => void;
  onSaveVersion: () => void;
  onClose: () => void;
}) {
  const { session, selected, onSelect } = props;
  const sv = useSyncExternalStore(session.subscribe, session.getVersion);
  const [list, setList] = useState<VersionMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    session
      .versions()
      .then((v) => live && setList(v))
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [session, sv]);

  return (
    <aside className="right-panel versions" aria-label="Histórico de versões">
      <header className="rp-head vp-head">
        <span>Histórico de versões</span>
        <span className="vp-actions">
          <button className="icon-btn" title="Salvar versão" aria-label="Salvar versão" onClick={props.onSaveVersion}>
            <Icon.plus />
          </button>
          <button className="icon-btn" title="Fechar histórico" aria-label="Fechar histórico" onClick={props.onClose}>
            <Icon.close />
          </button>
        </span>
      </header>
      <ul className="vp-list">
        <li>
          <button className={'vp-item' + (selected == null ? ' on' : '')} onClick={() => onSelect(null)}>
            <span className="vp-dot current" />
            <span className="vp-text">
              <strong>Versão atual</strong>
              <span className="muted">Em edição</span>
            </span>
          </button>
        </li>
        {list?.map((v) => (
          <li key={v.id}>
            <button className={'vp-item' + (selected === v.id ? ' on' : '')} onClick={() => onSelect(v)} title={fullTime(v.at)}>
              <span className={'vp-dot' + (v.auto ? '' : ' named')} />
              <span className="vp-text">
                <strong>{v.label ?? 'Salvamento automático'}</strong>
                <span className="muted">{relativeTime(v.at)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {list && !list.length && <p className="empty">Ainda não há versões. Elas são criadas automaticamente enquanto você trabalha, ou com Ctrl+Alt+S.</p>}
      {!list && !error && <p className="empty">Carregando…</p>}
      {error && <p className="empty error">{error}</p>}
    </aside>
  );
}
