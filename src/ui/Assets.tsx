import { useEffect, useState } from 'react';
import { DocStore } from '../doc/store';
import { IodNode } from '../doc/types';
import { copiedComponents, hasUpdate, offeredComponents, takeComponents, usedLibraries } from '../editor/library';
import { LoadedLibrary, libraries } from '../libraries';
import { Thumb } from './ComponentPanel';
import { useEditor, useLibraries, useSession } from './hooks';
import { Icon } from './icons';
import { LibrariesDialog } from './LibrariesUI';

/** Drag-and-drop type for a component dragged from the assets list onto the canvas. */
export const COMPONENT_DRAG = 'application/x-iod-component';
const LIB_PREFIX = 'lib:';

/**
 * The main component a drop places, from what an asset drag carries: a
 * component of this file, or one from a library, copied into the file first.
 */
export function componentForDrop(store: DocStore, data: string): string {
  if (!data.startsWith(LIB_PREFIX)) return data;
  const [key, id] = data.slice(LIB_PREFIX.length).split('\n');
  const lib = libraries.cached(key);
  if (!lib) return '';
  let copy = '';
  store.transact(() => ([copy] = takeComponents(store, lib.payload, [id])));
  return copy;
}

/** Libraries this file uses, loaded; one that is no longer published stays with what the file copied. */
function useUsedLibraries(store: DocStore): { node: IodNode; lib: LoadedLibrary | null; update: boolean }[] {
  const hub = useLibraries();
  const used = usedLibraries(store);
  const [, setTick] = useState(0);
  const keys = used.map((n) => n.library!.key).join(',');
  useEffect(() => {
    hub.ensure();
    let live = true;
    for (const k of keys ? keys.split(',') : [])
      if (hub.meta(k) && !hub.cached(k))
        hub
          .load(k)
          .then(() => live && setTick((t) => t + 1))
          .catch(() => {});
    return () => {
      live = false;
    };
  }, [hub, keys, hub.list]);
  return used.map((node) => {
    const key = node.library!.key;
    return { node, lib: hub.cached(key) ?? null, update: hasUpdate(node, hub.meta(key)?.version) };
  });
}

/** How many libraries this file uses have a newer version (for the tab's badge). */
export function useLibraryUpdates(): number {
  const ed = useEditor();
  const hub = useLibraries();
  useEffect(() => hub.ensure(), [hub]);
  return usedLibraries(ed.store).filter((n) => hasUpdate(n, hub.meta(n.library!.key)?.version)).length;
}

interface Item {
  id: string;
  name: string;
  /** What a click or drop places. */
  drag: string;
  store?: DocStore;
  place: () => void;
}

function Grid({ items }: { items: Item[] }) {
  return (
    <ul className="asset-grid">
      {items.map((c) => (
        <li key={c.id}>
          <button
            className="asset"
            title={`${c.name} — clique para inserir, ou arraste para o canvas`}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(COMPONENT_DRAG, c.drag);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={c.place}
          >
            <Thumb id={c.id} size={72} store={c.store} />
            <span className="nm">{c.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Components to place: the file's own, page by page, then each library's. Click to place an instance, or drag one onto the canvas. */
export function Assets() {
  const ed = useEditor();
  const session = useSession();
  const [q, setQ] = useState('');
  const [dialog, setDialog] = useState(false);
  const used = useUsedLibraries(ed.store);
  const term = q.trim().toLowerCase();
  const match = (name: string) => !term || name.toLowerCase().includes(term);
  const comps = ed.assets().filter((c) => match(c.name));
  const pages = ed
    .pages()
    .map((p) => ({ page: ed.node(p), list: comps.filter((c) => ed.pageOf(c.id) === p) }))
    .filter((g) => g.list.length);
  const libs = used.map(({ node, lib, update }) => {
    const key = node.library!.key;
    // From the published version when it can be read; otherwise what the file already copied.
    const items: Item[] = lib
      ? offeredComponents(lib.payload)
          .filter((c) => match(c.name))
          .map((c) => ({
            id: c.id,
            name: c.name,
            drag: `${LIB_PREFIX}${key}\n${c.place}`,
            store: lib.store,
            place: () => {
              const copy = componentForDrop(ed.store, `${LIB_PREFIX}${key}\n${c.place}`);
              if (copy) ed.createInstance(copy);
            },
          }))
      : copiedComponents(ed.store, node.id)
          .filter((c) => match(c.name))
          .map((c) => ({ id: c.id, name: c.name, drag: c.place, place: () => ed.createInstance(c.place) }));
    return { node, items, update, missing: !libraries.meta(key) };
  });
  const updates = libs.filter((l) => l.update).length;
  return (
    <section className="lp-section grow assets">
      <div className="assets-bar">
        <label className="search">
          <input type="search" placeholder="Buscar componentes" aria-label="Buscar componentes" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        </label>
        <button className="icon-btn" title="Bibliotecas" aria-label="Bibliotecas" onClick={() => setDialog(true)} disabled={!session}>
          <Icon.library />
        </button>
      </div>
      {updates > 0 && (
        <div className="assets-update" role="status">
          <span>{updates === 1 ? 'Uma biblioteca tem atualizações.' : `${updates} bibliotecas têm atualizações.`}</span>
          <button className="btn primary" onClick={() => setDialog(true)}>
            Revisar
          </button>
        </div>
      )}
      {!pages.length && !libs.some((l) => l.items.length) && (
        <p className="empty">
          {term ? 'Nenhum componente com esse nome.' : 'Nenhum componente ainda. Selecione camadas e use Ctrl+Alt+K para criar um, ou use uma biblioteca.'}
        </p>
      )}
      {pages.map(({ page, list }) => (
        <div key={page.id}>
          <header className="lp-head">
            <span>{page.name}</span>
          </header>
          <Grid items={list.map((c) => ({ id: c.id, name: c.name, drag: c.place, place: () => ed.createInstance(c.place) }))} />
        </div>
      ))}
      {libs.map(({ node, items, missing, update }) =>
        items.length ? (
          <div key={node.id}>
            <header className="lp-head" title={missing ? 'Esta biblioteca não está mais publicada; você usa as cópias que já estão no arquivo.' : undefined}>
              <span className="lib-head">
                <Icon.library /> {node.name}
                {missing ? ' (não publicada)' : update ? ' · atualização disponível' : ''}
              </span>
            </header>
            <Grid items={items} />
          </div>
        ) : null,
      )}
      {dialog && session && <LibrariesDialog onClose={() => setDialog(false)} />}
    </section>
  );
}
