import { useEffect, useRef, useState } from 'react';
import { RecentFile } from '../workspace';
import { Icon } from './icons';
import { fullTime, relativeTime } from './time';
import { isWebPath } from '../webfiles';

/** The start screen: new file, open, and recent files with thumbnails. */
export function Home(props: {
  recents: RecentFile[] | null;
  hasFiles: boolean;
  onNew: () => void;
  onOpen: () => void;
  onOpenRecent: (r: RecentFile) => void;
  onForget: (r: RecentFile) => void;
}) {
  const { recents } = props;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'draft' | 'file'>('all');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuFor) return;
    const close = (e: PointerEvent) => !menuRef.current?.contains(e.target as Node) && setMenuFor(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menuFor]);

  const q = query.trim().toLowerCase();
  const shown = (recents ?? []).filter((r) => (filter === 'all' || r.kind === filter) && (!q || r.name.toLowerCase().includes(q)));

  return (
    <div className="home">
      <aside className="home-side">
        <div className="home-brand">
          <span className="logo big">IOD</span>
        </div>
        <label className="home-search">
          <Icon.search />
          <input placeholder="Buscar arquivos" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar arquivos" />
        </label>
        <nav className="home-nav">
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
            <Icon.history /> Recentes
          </button>
          <button className={filter === 'draft' ? 'on' : ''} onClick={() => setFilter('draft')}>
            <Icon.page /> Rascunhos
          </button>
          {props.hasFiles && (
            <button className={filter === 'file' ? 'on' : ''} onClick={() => setFilter('file')}>
              <Icon.folder /> Arquivos salvos
            </button>
          )}
        </nav>
      </aside>
      <main className="home-main">
        <header className="home-head">
          <h1>{filter === 'draft' ? 'Rascunhos' : filter === 'file' ? 'Arquivos salvos' : 'Recentes'}</h1>
        </header>
        <div className="home-actions">
          <button className="home-action primary" onClick={props.onNew}>
            <span className="ha-icon">
              <Icon.plus />
            </span>
            <span>
              <strong>Novo arquivo de design</strong>
              <span className="muted">Começar do zero · Ctrl+N</span>
            </span>
          </button>
          <button className="home-action" onClick={props.onOpen}>
            <span className="ha-icon">
              <Icon.folder />
            </span>
            <span>
              <strong>Abrir arquivo</strong>
              <span className="muted">Um arquivo .iod do computador · Ctrl+O</span>
            </span>
          </button>
        </div>

        {recents == null ? (
          <p className="muted home-empty">Carregando…</p>
        ) : !shown.length ? (
          <p className="muted home-empty">{q ? 'Nenhum arquivo com esse nome.' : 'Nenhum arquivo ainda. Crie um novo arquivo para começar.'}</p>
        ) : (
          <ul className="home-grid">
            {shown.map((r) => (
              <li key={r.key} className="card">
                <button className="card-open" onClick={() => props.onOpenRecent(r)} title={isWebPath(r.path) ? r.name : (r.path ?? r.name)}>
                  <span className="card-thumb">{r.thumb ? <img src={r.thumb} alt="" /> : <span className="card-blank" />}</span>
                  <span className="card-meta">
                    <strong>{r.name}</strong>
                    <span className="muted" title={fullTime(r.updatedAt)}>
                      {r.branchOf ? 'Branch' : r.kind === 'draft' ? 'Rascunho' : 'Arquivo'} · Editado {relativeTime(r.updatedAt)}
                    </span>
                  </span>
                </button>
                <div className="card-menu" ref={menuFor === r.key ? menuRef : undefined}>
                  <button className="icon-btn" aria-label={`Opções de ${r.name}`} aria-expanded={menuFor === r.key} onClick={() => setMenuFor(menuFor === r.key ? null : r.key)}>
                    <Icon.dots />
                  </button>
                  {menuFor === r.key && (
                    <div className="pop down right" role="menu">
                      <button
                        role="menuitem"
                        onClick={() => {
                          setMenuFor(null);
                          props.onOpenRecent(r);
                        }}
                      >
                        <span>Abrir</span>
                      </button>
                      <button
                        role="menuitem"
                        onClick={() => {
                          setMenuFor(null);
                          props.onForget(r);
                        }}
                      >
                        <span>{r.kind === 'draft' ? 'Excluir rascunho…' : 'Remover dos recentes'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
