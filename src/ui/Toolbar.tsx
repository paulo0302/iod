import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { BooleanOp, ShapeTool } from '../doc/types';
import { Tool } from '../editor/editor';
import { useEditor } from './hooks';
import { Icon } from './icons';
import { DrawBar } from './DrawUI';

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

type Item = { tool: Tool; label: string; key: string; icon: () => ReactElement };
type Extra = { label: string; key?: string; icon: () => ReactElement; run: () => void; disabled?: boolean; before?: boolean };

/** Closes a menu when the pointer goes down outside it. */
function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  return { open, setOpen, ref };
}

/**
 * A group of tools behind one button: the last one used (or the active one) shows,
 * the caret lists them all with their shortcuts.
 */
function ToolGroup({ name, items, extras = [], fallback }: { name: string; items: Item[]; extras?: Extra[]; fallback?: Tool }) {
  const ed = useEditor();
  const { open, setOpen, ref } = useMenu();
  const [last, setLast] = useState<Tool>(fallback ?? items[0].tool);
  const active = items.find((i) => i.tool === ed.tool);
  const cur = active ?? items.find((i) => i.tool === last) ?? items[0];
  const pick = (t: Tool) => {
    setLast(t);
    setOpen(false);
    ed.setTool(t);
  };
  const extra = (x: Extra, i: number) => (
    <button
      key={'x' + i}
      role="menuitem"
      disabled={x.disabled}
      onClick={() => {
        setOpen(false);
        x.run();
      }}
    >
      <x.icon />
      <span>{x.label}</span>
      <kbd>{x.key ?? ''}</kbd>
    </button>
  );
  const before = extras.filter((x) => x.before);
  const after = extras.filter((x) => !x.before);
  return (
    <div className="tool-group" ref={ref}>
      <button className={'tool' + (active ? ' on' : '')} title={cur.key ? `${cur.label} (${cur.key})` : cur.label} aria-label={cur.label} aria-pressed={!!active} onClick={() => pick(cur.tool)}>
        <cur.icon />
      </button>
      <button className={'tool caret' + (open ? ' open' : '')} title={name} aria-label={name} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon.caret />
      </button>
      {open && (
        <div className="pop up" role="menu" aria-label={name}>
          {before.map(extra)}
          {before.length > 0 && <hr />}
          {items.map((i) => (
            <button key={i.tool} role="menuitem" className={cur.tool === i.tool ? 'checked' : ''} onClick={() => pick(i.tool)}>
              <i.icon />
              <span>{i.label}</span>
              <kbd>{i.key}</kbd>
            </button>
          ))}
          {after.length > 0 && <hr />}
          {after.map(extra)}
        </div>
      )}
    </div>
  );
}

/** Boolean operations on the selection, shown while they apply. */
function BooleanTools() {
  const ed = useEditor();
  const { open, setOpen, ref } = useMenu();
  const ids = ed.topSelection();
  const bool = ids.length === 1 && ed.node(ids[0]).type === 'BOOLEAN' ? ed.node(ids[0]) : null;
  if (ids.length < 2 && !bool) return null;
  const cur = BOOLEANS.find((b) => b.op === (bool?.booleanOp ?? 'UNION'))!;
  return (
    <div className="tool-group" ref={ref}>
      <button className="tool" title={cur.label} aria-label={cur.label} onClick={() => ed.booleanSelection(cur.op)}>
        <cur.icon />
      </button>
      <button className="tool caret" title="Operações booleanas" aria-label="Operações booleanas" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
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
          <hr />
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
  );
}

/** Design, Prototype and Dev Mode. */
function ModeSwitch() {
  const ed = useEditor();
  const mode = ed.devMode ? 'dev' : ed.protoMode ? 'proto' : 'design';
  const set = (m: 'design' | 'proto' | 'dev') => {
    if (m === 'dev') return ed.setDevMode(true);
    ed.setDevMode(false);
    ed.setProtoMode(m === 'proto');
  };
  const modes = [
    { m: 'design' as const, label: 'Design', key: '', icon: Icon.design },
    { m: 'proto' as const, label: 'Protótipo', key: 'Shift+E', icon: Icon.proto },
    { m: 'dev' as const, label: 'Dev Mode', key: 'Shift+D', icon: Icon.code },
  ];
  return (
    <div className="mode-switch" role="radiogroup" aria-label="Modo">
      {modes.map((x) => (
        <button
          key={x.m}
          role="radio"
          aria-checked={mode === x.m}
          className={mode === x.m ? 'on ' + x.m : ''}
          title={x.key ? `${x.label} (${x.key})` : x.label}
          aria-label={x.label}
          onClick={() => set(x.m)}
        >
          <x.icon />
        </button>
      ))}
    </div>
  );
}

const MOVE_TOOLS: Item[] = [
  { tool: 'MOVE', label: 'Mover', key: 'V', icon: Icon.move },
  { tool: 'HAND', label: 'Mão', key: 'H', icon: Icon.hand },
  { tool: 'SCALE', label: 'Escala', key: 'K', icon: Icon.scale },
];
const REVIEW_TOOLS: Item[] = [
  { tool: 'COMMENT', label: 'Comentário', key: 'C', icon: Icon.comment },
  { tool: 'ANNOTATE', label: 'Anotação', key: 'Y', icon: Icon.annotate },
  { tool: 'MEASURE', label: 'Medição', key: 'Shift+M', icon: Icon.measure },
];

export function Toolbar({ onImage }: { onImage: () => void }) {
  const ed = useEditor();
  const btn = (tool: Tool, label: string, key: string, icon: ReactElement) => (
    <button className={'tool' + (ed.tool === tool ? ' on' : '')} title={`${label} (${key})`} aria-label={label} aria-pressed={ed.tool === tool} onClick={() => ed.setTool(tool)}>
      {icon}
    </button>
  );
  const actions = (
    <button className={'tool actions-btn' + (ed.actionsOpen ? ' on' : '')} title="Ações (Ctrl+K)" aria-label="Ações" aria-haspopup="dialog" aria-expanded={ed.actionsOpen} onClick={() => ed.setActionsOpen(!ed.actionsOpen)}>
      <Icon.actions />
      <span>Ações</span>
    </button>
  );

  // Dev Mode only inspects: moving around, notes and measurements.
  if (ed.devMode)
    return (
      <div className="toolbar" role="toolbar" aria-label="Ferramentas">
        <ToolGroup name="Ferramentas de navegação" items={MOVE_TOOLS.filter((t) => t.tool !== 'SCALE')} />
        <ToolGroup name="Anotações e medições" items={REVIEW_TOOLS.filter((t) => t.tool !== 'COMMENT')} fallback="ANNOTATE" />
        <span className="tsep" />
        {actions}
        <span className="tsep" />
        <ModeSwitch />
      </div>
    );

  const hasSel = ed.selection.length > 0;
  return (
    <div className="toolbar" role="toolbar" aria-label="Ferramentas">
      {ed.tool === 'PENCIL' && <DrawBar />}
      <ToolGroup name="Ferramentas de movimento" items={MOVE_TOOLS} />
      <ToolGroup
        name="Ferramentas de região"
        items={[
          { tool: 'FRAME', label: 'Frame', key: 'F', icon: Icon.frame },
          { tool: 'SECTION', label: 'Seção', key: 'Shift+S', icon: Icon.section },
          { tool: 'SLICE', label: 'Fatia', key: 'S', icon: Icon.slice },
        ]}
        extras={[{ label: 'Envolver em seção', icon: Icon.section, run: () => ed.wrapInSection(), disabled: !hasSel || ed.hasSection(ed.selection) }]}
      />
      <ToolGroup
        name="Ferramentas de forma"
        items={SHAPES}
        fallback={ed.lastShape}
        extras={[{ label: 'Imagem…', key: 'Ctrl+Shift+K', icon: Icon.image, run: onImage }]}
      />
      <ToolGroup
        name="Ferramentas de desenho"
        items={[
          { tool: 'PEN', label: 'Caneta', key: 'P', icon: Icon.pen },
          { tool: 'PENCIL', label: 'Lápis', key: 'Shift+P', icon: Icon.pencil },
        ]}
      />
      {btn('TEXT', 'Texto', 'T', <Icon.text />)}
      <ToolGroup
        name="Comentários, anotações e medições"
        items={REVIEW_TOOLS}
        extras={[
          { label: ed.showComments ? 'Ocultar comentários' : 'Mostrar comentários', key: 'Shift+C', icon: Icon.comment, run: () => ed.toggleComments() },
          { label: ed.showAnnotations ? 'Ocultar anotações e medições' : 'Mostrar anotações e medições', icon: Icon.annotate, run: () => ed.toggleAnnotations() },
        ]}
      />
      {(hasSel || ed.canCreateComponent()) && <span className="tsep" />}
      <BooleanTools />
      {hasSel && !ed.hasSection(ed.selection) && (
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
        <button className="tool" title="Criar componente (Ctrl+Alt+K)" aria-label="Criar componente" onClick={() => ed.createComponent()}>
          <Icon.component />
        </button>
      )}
      <span className="tsep" />
      {actions}
      <span className="tsep" />
      <ModeSwitch />
    </div>
  );
}
