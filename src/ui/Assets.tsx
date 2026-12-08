import { useState } from 'react';
import { Thumb } from './ComponentPanel';
import { useEditor } from './hooks';

/** Drag-and-drop type for a main component dragged from the assets list onto the canvas. */
export const COMPONENT_DRAG = 'application/x-iod-component';

/** Local components, page by page: click to place an instance, or drag one onto the canvas. */
export function Assets() {
  const ed = useEditor();
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const comps = ed.assets().filter((c) => !term || c.name.toLowerCase().includes(term));
  const pages = ed.pages().map((p) => ({ page: ed.node(p), list: comps.filter((c) => ed.pageOf(c.id) === p) })).filter((g) => g.list.length);
  return (
    <section className="lp-section grow assets">
      <label className="search">
        <input type="search" placeholder="Buscar componentes" aria-label="Buscar componentes" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      </label>
      {!pages.length && (
        <p className="empty">
          {term ? 'Nenhum componente com esse nome.' : 'Nenhum componente ainda. Selecione camadas e use Ctrl+Alt+K para criar um.'}
        </p>
      )}
      {pages.map(({ page, list }) => (
        <div key={page.id}>
          <header className="lp-head">
            <span>{page.name}</span>
          </header>
          <ul className="asset-grid">
            {list.map((c) => (
              <li key={c.id}>
                <button
                  className="asset"
                  title={`${c.name} — clique para inserir, ou arraste para o canvas`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(COMPONENT_DRAG, c.place);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => ed.createInstance(c.place)}
                >
                  <Thumb id={c.id} size={72} />
                  <span className="nm">{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
