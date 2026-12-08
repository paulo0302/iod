import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { BooleanOp, ShapeTool } from '../doc/types';
import { Tool } from '../editor/editor';
import { useEditor } from './hooks';
import { Icon } from './icons';

const SHAPES: { tool: ShapeTool; label: string; key: string; icon: () => ReactElement }[] = [
  { tool: 'RECTANGLE', label: 'Retângulo', key: 'R', icon: Icon.rect },
  { tool: 'LINE', label: 'Linha', key: 'L', icon: Icon.line },
  { tool: 'ARROW', label: 'Seta', key: 'Shift+L', icon: Icon.arrow },
  { tool: 'ELLIPSE', label: 'Elipse', key: 'O', icon: Icon.ellipse },
  { tool: 'POLYGON', label: 'Polígono', key: '', icon: Icon.polygon },
  { tool: 'STAR', label: 'Estrela', key: '', icon: Icon.star },
];

export const BOOLEANS: { op: BooleanOp; label: string; key: string; icon: () => ReactElement }[] = [
  { op: 'UNION', label: 'Unir seleção', key: '', icon: Icon.union },
  { op: 'SUBTRACT', label: 'Subtrair seleção', key: '', icon: Icon.subtract },
  { op: 'INTERSECT', label: 'Interseção da seleção', key: '', icon: Icon.intersect },
  { op: 'EXCLUDE', label: 'Excluir sobreposição', key: '', icon: Icon.exclude },
];

/** Boolean operations on the selection, shown while they apply. */
function BooleanTools() {
  const ed = useEditor();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !menu.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  const ids = ed.topSelection();
  const bool = ids.length === 1 && ed.node(ids[0]).type === 'BOOLEAN' ? ed.node(ids[0]) : null;
  if (ids.length < 2 && !bool) return null;
  const cur = BOOLEANS.find((b) => b.op === (bool?.booleanOp ?? 'UNION'))!;
  return (
    <>
      <span className="tsep" />
      <div className="tool-group" ref={menu}>
        <button className="tool" title={cur.label} aria-label={cur.label} onClick={() => ed.booleanSelection(cur.op)}>
          <cur.icon />
        </button>
        <button className="tool caret" aria-label="Operações booleanas" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon.caret />
        </button>
        {open && (
          <div className="pop up" role="menu">
            {BOOLEANS.map((b) => (
              <button
                key={b.op}
                role="menuitem"
                className={bool?.booleanOp === b.op ? 'checked' : ''}
                onClick={() => {
                  setOpen(false);
                  ed.booleanSelection(b.op);
                }}
              >
                <b.icon />
                <span>{b.label}</span>
                <kbd />
              </button>
            ))}
            <button
              role="menuitem"
              onClick={() => {
                setOpen(false);
                ed.flattenSelection();
              }}
            >
              <Icon.flatten />
              <span>Achatar</span>
              <kbd>Ctrl+E</kbd>
            </button>
          </div>
        )}
      </div>
    </>
  );
}

export function Toolbar({ onImage }: { onImage: () => void }) {
  const ed = useEditor();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !menu.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  const btn = (tool: Tool, label: string, icon: ReactElement) => (
    <button className={'tool' + (ed.tool === tool ? ' on' : '')} title={label} aria-label={label} aria-pressed={ed.tool === tool} onClick={() => ed.setTool(tool)}>
      {icon}
    </button>
  );
  const shape = SHAPES.find((s) => s.tool === ed.lastShape)!;
  // Dev Mode only inspects: no drawing tools.
  if (ed.devMode) return null;
  const shapeActive = SHAPES.some((s) => s.tool === ed.tool);

  return (
    <div className="toolbar" role="toolbar" aria-label="Ferramentas">
      {btn('MOVE', 'Mover (V)', <Icon.move />)}
      {btn('HAND', 'Mão (H ou Espaço)', <Icon.hand />)}
      <span className="tsep" />
      {btn('FRAME', 'Frame (F)', <Icon.frame />)}
      <div className="tool-group" ref={menu}>
        <button className={'tool' + (shapeActive ? ' on' : '')} title={`${shape.label} (${shape.key || '—'})`} aria-label={shape.label} onClick={() => ed.setTool(shape.tool)}>
          <shape.icon />
        </button>
        <button className="tool caret" aria-label="Outras formas" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon.caret />
        </button>
        {open && (
          <div className="pop up" role="menu">
            <button
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onImage();
              }}
            >
              <Icon.image />
              <span>Imagem…</span>
              <kbd>Ctrl+Shift+K</kbd>
            </button>
            {SHAPES.map((s) => (
              <button
                key={s.tool}
                role="menuitem"
                className={ed.lastShape === s.tool ? 'checked' : ''}
                onClick={() => {
                  ed.setTool(s.tool);
                  setOpen(false);
                }}
              >
                <s.icon />
                <span>{s.label}</span>
                <kbd>{s.key}</kbd>
              </button>
            ))}
          </div>
        )}
      </div>
      {btn('PEN', 'Caneta (P)', <Icon.pen />)}
      {btn('TEXT', 'Texto (T)', <Icon.text />)}
      {btn('COMMENT', 'Comentário (C)', <Icon.comment />)}
      <BooleanTools />
      {ed.selection.length > 0 && (
        <button
          className={'tool' + (ed.selectedNodes().every((n) => n.isMask) ? ' on' : '')}
          title="Usar como máscara (Ctrl+Alt+M)"
          aria-label="Usar como máscara"
          aria-pressed={ed.selectedNodes().every((n) => n.isMask)}
          onClick={() => ed.toggleMask()}
        >
          <Icon.mask />
        </button>
      )}
      {ed.canCreateComponent() && (
        <>
          <span className="tsep" />
          <button className="tool" title="Criar componente (Ctrl+Alt+K)" aria-label="Criar componente" onClick={() => ed.createComponent()}>
            <Icon.component />
          </button>
        </>
      )}
    </div>
  );
}
