// Annotations: notes pinned to layers, shown beside them on the canvas.
import { useEffect, useRef, useState } from 'react';
import { worldBounds } from '../doc/geom';
import { MAX_ANNOTATION } from '../doc/types';
import { useEditor } from './hooks';
import { Icon } from './icons';

function AnnotationEditor({ id }: { id: string }) {
  const ed = useEditor();
  const n = ed.store.get(id);
  const [text, setText] = useState(n?.annotation ?? '');
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    setText(ed.store.get(id)?.annotation ?? '');
    ta.current?.focus();
  }, [ed, id]);
  if (!n) return null;
  const b = worldBounds(ed.store, id);
  const p = ed.toScreen({ x: b.x + b.w, y: b.y });
  const left = Math.min(Math.max(8, p.x + 8), ed.viewport.w - 268);
  const top = Math.min(Math.max(8, p.y), ed.viewport.h - 180);
  return (
    <form
      className="an-editor"
      style={{ left, top }}
      aria-label={`Anotação de ${n.name}`}
      onPointerDown={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        ed.setAnnotation(id, text);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') ed.editAnnotation(null);
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ed.setAnnotation(id, text);
      }}
    >
      <div className="an-head">
        <Icon.annotate />
        <strong>{n.name}</strong>
      </div>
      <textarea ref={ta} value={text} maxLength={MAX_ANNOTATION} placeholder="Escreva uma anotação…" rows={4} onChange={(e) => setText(e.target.value)} />
      <div className="an-actions">
        {n.annotation && (
          <button type="button" className="btn" onClick={() => ed.setAnnotation(id, '')}>
            Remover
          </button>
        )}
        <span className="grow" />
        <button type="button" className="btn" onClick={() => ed.editAnnotation(null)}>
          Cancelar
        </button>
        <button type="submit" className="btn primary">
          Salvar
        </button>
      </div>
    </form>
  );
}

/** Annotation cards beside their layers, and the editor for the one being written. */
export function AnnotationLayer() {
  const ed = useEditor();
  const editing = ed.annotating && ed.store.get(ed.annotating) ? ed.annotating : null;
  const cards = ed.showAnnotations ? ed.annotated() : [];
  return (
    <div className="an-layer">
      {cards.map((n) => {
        if (n.id === editing) return null;
        const b = worldBounds(ed.store, n.id);
        const p = ed.toScreen({ x: b.x + b.w, y: b.y });
        if (p.x > ed.viewport.w || p.y > ed.viewport.h || p.y < -200 || p.x < -260) return null;
        return (
          <button
            key={n.id}
            className={'an-card' + (ed.selection.includes(n.id) ? ' on' : '')}
            style={{ left: p.x + 8, top: p.y }}
            title={ed.readOnly ? n.annotation : 'Clique para editar a anotação'}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => (ed.readOnly ? ed.select([n.id]) : ed.editAnnotation(n.id))}
          >
            <span className="an-name">{n.name}</span>
            <span className="an-text">{n.annotation}</span>
          </button>
        );
      })}
      {editing && !ed.readOnly && <AnnotationEditor key={editing} id={editing} />}
    </div>
  );
}
