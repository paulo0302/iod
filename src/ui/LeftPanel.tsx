import { useState } from 'react';
import { IodNode, isGroupLike } from '../doc/types';
import { isInstance, isSealed } from '../editor/components';
import { Assets, useLibraryUpdates } from './Assets';
import { useEditor } from './hooks';
import { Icon, TypeIcon } from './icons';

function InlineName({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  return (
    <input
      className="inline-name"
      autoFocus
      defaultValue={value}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => onDone(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') onDone(null);
      }}
    />
  );
}

function Pages() {
  const ed = useEditor();
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section className="lp-section">
      <header className="lp-head">
        <span>Páginas</span>
        <button className="icon-btn" title="Adicionar página" aria-label="Adicionar página" onClick={() => ed.addPage()}>
          <Icon.plus />
        </button>
      </header>
      <ul className="pages">
        {ed.pages().map((id) => {
          const p = ed.node(id);
          return (
            <li key={id} className={id === ed.pageId ? 'on' : ''} onClick={() => ed.setPage(id)} onDoubleClick={() => setEditing(id)}>
              {editing === id ? (
                <InlineName
                  value={p.name}
                  onDone={(v) => {
                    if (v != null) ed.rename(id, v);
                    setEditing(null);
                  }}
                />
              ) : (
                <span className="nm">{p.name}</span>
              )}
              {ed.pages().length > 1 && editing !== id && (
                <button
                  className="icon-btn row-act"
                  title="Excluir página"
                  aria-label={`Excluir ${p.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (confirm(`Excluir a página “${p.name}”? Você pode desfazer com Ctrl+Z.`)) ed.deletePage(id);
                  }}
                >
                  <Icon.trash />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type DropPos = 'before' | 'after' | 'inside';

function Layers() {
  const ed = useEditor();
  const [editing, setEditing] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; pos: DropPos } | null>(null);
  const [dragIds, setDragIds] = useState<string[]>([]);

  const rows: { n: IodNode; depth: number }[] = [];
  const walk = (id: string, depth: number) => {
    const n = ed.node(id);
    rows.push({ n, depth });
    if ((n.type === 'FRAME' || isGroupLike(n)) && ed.expanded.has(id)) [...n.children].reverse().forEach((c) => walk(c, depth + 1));
  };
  [...ed.page().children].reverse().forEach((c) => walk(c, 0));

  const onDrop = () => {
    if (!drop || !dragIds.length) return;
    const target = ed.node(drop.id);
    if (drop.pos === 'inside') ed.moveLayers(dragIds, target.id, target.children.length);
    else {
      const parent = ed.node(target.parent!);
      const i = parent.children.indexOf(target.id);
      // The tree lists children top-first, so "before" in the list means above = higher index.
      ed.moveLayers(dragIds, parent.id, drop.pos === 'before' ? i + 1 : i);
    }
    setDrop(null);
    setDragIds([]);
  };

  return (
    <section className="lp-section grow">
      <header className="lp-head">
        <span>Camadas</span>
      </header>
      {!rows.length && <p className="empty">Nada nesta página ainda. Escolha uma ferramenta na barra inferior e desenhe no canvas.</p>}
      <ul className="layers" role="tree" onDragLeave={(e) => e.currentTarget === e.target && setDrop(null)}>
        {rows.map(({ n, depth }) => {
          const container = n.type === 'FRAME' || isGroupLike(n);
          const selected = ed.selection.includes(n.id);
          const cls = ['layer', (n.isComponent || n.isComponentSet || isSealed(n)) && 'comp', selected && 'on', !n.visible && 'hidden', ed.hover === n.id && 'hover', drop?.id === n.id && 'drop-' + drop.pos].filter(Boolean).join(' ');
          return (
            <li
              key={n.id}
              role="treeitem"
              aria-selected={selected}
              className={cls}
              style={{ paddingLeft: 8 + depth * 14 }}
              draggable={editing !== n.id}
              onDragStart={(e) => {
                const ids = selected ? ed.topSelection() : [n.id];
                setDragIds(ids);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', ids.join(','));
              }}
              onDragOver={(e) => {
                if (!dragIds.length || dragIds.some((d) => ed.store.isAncestor(d, n.id))) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                const f = (e.clientY - r.top) / r.height;
                const pos: DropPos = container && f > 0.3 && f < 0.7 ? 'inside' : f < 0.5 ? 'before' : 'after';
                if (drop?.id !== n.id || drop.pos !== pos) setDrop({ id: n.id, pos });
              }}
              onDrop={(e) => {
                e.preventDefault();
                onDrop();
              }}
              onDragEnd={() => {
                setDrop(null);
                setDragIds([]);
              }}
              onMouseEnter={() => {
                ed.hover = n.id;
                ed.emit();
              }}
              onMouseLeave={() => {
                if (ed.hover === n.id) {
                  ed.hover = null;
                  ed.emit();
                }
              }}
              onClick={(e) => {
                if (e.shiftKey || e.ctrlKey || e.metaKey) ed.toggleSelect(n.id);
                else ed.select([n.id]);
              }}
              onDoubleClick={() => setEditing(n.id)}
            >
              {container ? (
                <button
                  className={'twisty' + (ed.expanded.has(n.id) ? ' open' : '')}
                  aria-label={ed.expanded.has(n.id) ? 'Recolher' : 'Expandir'}
                  onClick={(e) => {
                    e.stopPropagation();
                    ed.expanded.has(n.id) ? ed.expanded.delete(n.id) : ed.expanded.add(n.id);
                    ed.emit();
                  }}
                >
                  <Icon.chevron />
                </button>
              ) : (
                <span className="twisty" />
              )}
              <span className="ic">
                {n.isMask ? <Icon.mask /> : n.isComponent || n.isComponentSet ? <Icon.component /> : isInstance(n) ? <Icon.instance /> : <TypeIcon type={n.type} />}
              </span>
              {editing === n.id ? (
                <InlineName
                  value={n.name}
                  onDone={(v) => {
                    if (v != null) ed.rename(n.id, v);
                    setEditing(null);
                  }}
                />
              ) : (
                <span className="nm">{n.name}</span>
              )}
              <span className={'row-acts' + (n.locked || !n.visible ? ' pinned' : '')}>
                <button
                  className="icon-btn"
                  aria-label={n.locked ? 'Desbloquear' : 'Bloquear'}
                  title={n.locked ? 'Desbloquear' : 'Bloquear'}
                  onClick={(e) => {
                    e.stopPropagation();
                    ed.toggleLocked([n.id]);
                  }}
                >
                  {n.locked ? <Icon.lock /> : <Icon.unlock />}
                </button>
                <button
                  className="icon-btn"
                  aria-label={n.visible ? 'Ocultar' : 'Mostrar'}
                  title={n.visible ? 'Ocultar' : 'Mostrar'}
                  onClick={(e) => {
                    e.stopPropagation();
                    ed.toggleVisible([n.id]);
                  }}
                >
                  {n.visible ? <Icon.eye /> : <Icon.eyeOff />}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function LeftPanel() {
  const [tab, setTab] = useState<'layers' | 'assets'>('layers');
  const updates = useLibraryUpdates();
  return (
    <aside className="left-panel" aria-label="Páginas e camadas">
      <div className="lp-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'layers'} className={tab === 'layers' ? 'on' : ''} onClick={() => setTab('layers')}>
          Arquivo
        </button>
        <button role="tab" aria-selected={tab === 'assets'} className={tab === 'assets' ? 'on' : ''} onClick={() => setTab('assets')}>
          Ativos
          {updates > 0 && <span className="lp-badge" title="Há atualizações de bibliotecas" aria-label="Há atualizações de bibliotecas" />}
        </button>
      </div>
      {tab === 'layers' ? (
        <>
          <Pages />
          <Layers />
        </>
      ) : (
        <Assets />
      )}
    </aside>
  );
}
