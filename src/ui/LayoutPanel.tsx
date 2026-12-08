import { useState } from 'react';
import { Constraint, IodNode, LayoutAlign, Sizing } from '../doc/types';
import { inFlow, isAutoLayout, sizingOf } from '../editor/layout';
import { Num, Section, common } from './fields';
import { useEditor } from './hooks';
import { Icon } from './icons';

const SIZING_NAME: Record<Sizing, string> = { FIXED: 'Fixa', HUG: 'Abraçar conteúdo', FILL: 'Preencher contêiner' };

/** Width and height behaviour: fixed, hug contents, or fill the auto layout parent. */
export function SizingRow({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const s = ed.store;
  const options = (n: IodNode, axis: 'h' | 'v'): Sizing[] => {
    const out: Sizing[] = ['FIXED'];
    if (isAutoLayout(n) || (n.type === 'TEXT' && axis === 'h')) out.push('HUG');
    if (n.parent && isAutoLayout(s.get(n.parent)) && !n.layoutAbsolute && n.type !== 'LINE') out.push('FILL');
    return out;
  };
  const axes = (['h', 'v'] as const).filter((a) => !(a === 'v' && nodes.some((n) => n.type === 'TEXT' || n.type === 'LINE')));
  const shown = axes.filter((a) => nodes.every((n) => options(n, a).length > 1));
  if (!shown.length) return null;
  const set = (axis: 'h' | 'v', v: Sizing) =>
    ed.updateSelection((n) => {
      if (n.type === 'TEXT' && axis === 'h') return v === 'FILL' ? { sizingH: 'FILL' } : { sizingH: v, textAutoResize: v === 'HUG' ? 'WIDTH_AND_HEIGHT' : 'HEIGHT' };
      return axis === 'h' ? { sizingH: v } : { sizingV: v };
    });
  return (
    <div className="grid2">
      {(['h', 'v'] as const).map((a) =>
        shown.includes(a) ? (
          <select key={a} aria-label={a === 'h' ? 'Largura' : 'Altura'} value={common(nodes, (n) => sizingOf(s, n, a)) ?? ''} onChange={(e) => set(a, e.target.value as Sizing)}>
            {common(nodes, (n) => sizingOf(s, n, a)) == null && <option value="">Misto</option>}
            {options(nodes[0], a).map((o) => (
              <option key={o} value={o}>
                {SIZING_NAME[o]}
              </option>
            ))}
          </select>
        ) : (
          <span key={a} />
        ),
      )}
    </div>
  );
}

/** For children of auto layout frames: take the layer out of the flow. */
export function AbsoluteToggle({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  if (!nodes.every((n) => n.parent && isAutoLayout(ed.store.get(n.parent)))) return null;
  return (
    <label className="check" title="A camada fica onde você a colocar, fora do fluxo do auto layout">
      <input type="checkbox" checked={common(nodes, (n) => n.layoutAbsolute) ?? false} onChange={(e) => ed.updateSelection(() => ({ layoutAbsolute: e.target.checked }))} />
      Posição absoluta (ignorar auto layout)
    </label>
  );
}

const ALIGNS: LayoutAlign[] = ['MIN', 'CENTER', 'MAX'];
/** Two paddings shown as one value when they match on every node. */
const pair = (nodes: IodNode[], a: keyof IodNode, b: keyof IodNode) => common(nodes, (n) => (n[a] === n[b] ? (n[a] as number) : null));

/** Auto layout of the selected frames: direction, alignment, spacing, padding. */
export function AutoLayoutSection({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const [each, setEach] = useState(false);
  if (!nodes.every((n) => n.type === 'FRAME')) return null;
  const on = nodes.every(isAutoLayout);
  const set = (patch: Partial<IodNode>, key?: string) => ed.updateSelection(() => patch, key);
  const val = <K extends keyof IodNode>(k: K) => common(nodes, (n) => n[k]);
  const numVal = (k: keyof IodNode) => common(nodes, (n) => n[k] as number);

  if (!on)
    return (
      <Section
        title="Auto layout"
        action={
          <button className="icon-btn" title="Adicionar auto layout (Shift+A)" aria-label="Adicionar auto layout" onClick={() => (nodes.length === 1 ? ed.addAutoLayout() : set({ layoutMode: 'VERTICAL', sizingH: 'HUG', sizingV: 'HUG' }))}>
            <Icon.plus />
          </button>
        }
      >
        {null}
      </Section>
    );

  const mode = val('layoutMode');
  const row = mode === 'HORIZONTAL';
  const pa = val('primaryAlign'),
    ca = val('counterAlign');
  const between = val('spaceBetween');
  return (
    <Section
      title="Auto layout"
      action={
        <button className="icon-btn" title="Remover auto layout (Alt+Shift+A)" aria-label="Remover auto layout" onClick={() => ed.removeAutoLayout()}>
          <Icon.minus />
        </button>
      }
    >
      <div className="al-top">
        <div className="seg al-dir" role="group" aria-label="Direção">
          <button className={mode === 'VERTICAL' ? 'on' : ''} title="Vertical" aria-label="Vertical" onClick={() => set({ layoutMode: 'VERTICAL' })}>
            ↓
          </button>
          <button className={mode === 'HORIZONTAL' ? 'on' : ''} title="Horizontal" aria-label="Horizontal" onClick={() => set({ layoutMode: 'HORIZONTAL' })}>
            →
          </button>
        </div>
        <div className="al-grid" role="group" aria-label="Alinhamento">
          {ALIGNS.map((r) =>
            ALIGNS.map((c) => {
              // Columns run along x, rows along y; map them to the main/cross axes.
              const prim = row ? c : r,
                cross = row ? r : c;
              const active = ca === cross && (between ? true : pa === prim);
              const label = `${r === 'MIN' ? 'Topo' : r === 'MAX' ? 'Base' : 'Meio'}, ${c === 'MIN' ? 'esquerda' : c === 'MAX' ? 'direita' : 'centro'}`;
              return (
                <button key={r + c} className={'al-cell' + (active ? ' on' : '')} title={label} aria-label={label} aria-pressed={active} onClick={() => set(between ? { counterAlign: cross } : { primaryAlign: prim, counterAlign: cross })}>
                  <span />
                </button>
              );
            }),
          )}
        </div>
      </div>
      <div className="grid2">
        {between ? (
          <button className="num al-auto" title="Espaçamento automático: distribui o espaço livre" onClick={() => set({ spaceBetween: false })}>
            <span className="num-label">{row ? '↔' : '↕'}</span>Auto
          </button>
        ) : (
          <Num label={row ? '↔' : '↕'} title="Espaço entre itens" value={numVal('itemSpacing')} onCommit={(v, live) => set({ itemSpacing: v }, live ? 'al-gap' : undefined)} />
        )}
        <label className="check">
          <input type="checkbox" checked={between ?? false} onChange={(e) => set({ spaceBetween: e.target.checked })} />
          Distribuir
        </label>
        {each ? (
          <>
            <Num label="↑" title="Margem interna superior" value={numVal('paddingTop')} min={0} onCommit={(v, live) => set({ paddingTop: v }, live ? 'al-pt' : undefined)} />
            <Num label="→" title="Margem interna direita" value={numVal('paddingRight')} min={0} onCommit={(v, live) => set({ paddingRight: v }, live ? 'al-pr' : undefined)} />
            <Num label="↓" title="Margem interna inferior" value={numVal('paddingBottom')} min={0} onCommit={(v, live) => set({ paddingBottom: v }, live ? 'al-pb' : undefined)} />
            <Num label="←" title="Margem interna esquerda" value={numVal('paddingLeft')} min={0} onCommit={(v, live) => set({ paddingLeft: v }, live ? 'al-pl' : undefined)} />
          </>
        ) : (
          <>
            <Num
              label="|↔|"
              title="Margem interna horizontal"
              value={pair(nodes, 'paddingLeft', 'paddingRight')}
              min={0}
              onCommit={(v, live) => set({ paddingLeft: v, paddingRight: v }, live ? 'al-ph' : undefined)}
            />
            <Num
              label="|↕|"
              title="Margem interna vertical"
              value={pair(nodes, 'paddingTop', 'paddingBottom')}
              min={0}
              onCommit={(v, live) => set({ paddingTop: v, paddingBottom: v }, live ? 'al-pv' : undefined)}
            />
          </>
        )}
      </div>
      <button className="mixed" onClick={() => setEach(!each)}>
        {each ? 'Margens horizontal e vertical' : 'Margem de cada lado'}
      </button>
    </Section>
  );
}

const CONSTRAINT_H: [Constraint, string][] = [
  ['MIN', 'Esquerda'],
  ['MAX', 'Direita'],
  ['STRETCH', 'Esquerda e direita'],
  ['CENTER', 'Centro'],
  ['SCALE', 'Escala'],
];
const CONSTRAINT_V: [Constraint, string][] = [
  ['MIN', 'Topo'],
  ['MAX', 'Base'],
  ['STRETCH', 'Topo e base'],
  ['CENTER', 'Centro'],
  ['SCALE', 'Escala'],
];

/** How layers follow when their frame is resized (frames without auto layout). */
export function ConstraintsSection({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const s = ed.store;
  const applies = nodes.every((n) => {
    const p = s.get(n.parent);
    return p?.type === 'FRAME' && !inFlow(s, n);
  });
  if (!applies) return null;
  const h = common(nodes, (n) => n.constraintH),
    v = common(nodes, (n) => n.constraintV);
  const set = (patch: Partial<IodNode>) => ed.updateSelection(() => patch);
  const box = (k: 'h' | 'v', c: Constraint) => {
    const cur = k === 'h' ? h : v;
    const on = cur === c || (cur === 'STRETCH' && (c === 'MIN' || c === 'MAX'));
    return on ? ' on' : '';
  };
  // Clicking a side toggles it; both sides together means stretch.
  const side = (k: 'h' | 'v', c: 'MIN' | 'MAX' | 'CENTER') => {
    const cur = k === 'h' ? h : v;
    let next: Constraint = c;
    if (c !== 'CENTER' && (cur === 'MIN' || cur === 'MAX') && cur !== c) next = 'STRETCH';
    else if (c !== 'CENTER' && cur === 'STRETCH') next = c === 'MIN' ? 'MAX' : 'MIN';
    set(k === 'h' ? { constraintH: next } : { constraintV: next });
  };
  return (
    <Section title="Restrições">
      <div className="cons">
        <div className="cons-box" role="group" aria-label="Restrições">
          <button className={'cons-t' + box('v', 'MIN')} aria-label="Fixar ao topo" onClick={() => side('v', 'MIN')} />
          <button className={'cons-b' + box('v', 'MAX')} aria-label="Fixar à base" onClick={() => side('v', 'MAX')} />
          <button className={'cons-l' + box('h', 'MIN')} aria-label="Fixar à esquerda" onClick={() => side('h', 'MIN')} />
          <button className={'cons-r' + box('h', 'MAX')} aria-label="Fixar à direita" onClick={() => side('h', 'MAX')} />
          <button className={'cons-ch' + box('h', 'CENTER')} aria-label="Centralizar na horizontal" onClick={() => side('h', 'CENTER')} />
          <button className={'cons-cv' + box('v', 'CENTER')} aria-label="Centralizar na vertical" onClick={() => side('v', 'CENTER')} />
          <span className="cons-inner" />
        </div>
        <div className="cons-selects">
          <select aria-label="Restrição horizontal" value={h ?? ''} onChange={(e) => set({ constraintH: e.target.value as Constraint })}>
            {h == null && <option value="">Misto</option>}
            {CONSTRAINT_H.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <select aria-label="Restrição vertical" value={v ?? ''} onChange={(e) => set({ constraintV: e.target.value as Constraint })}>
            {v == null && <option value="">Misto</option>}
            {CONSTRAINT_V.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </div>
    </Section>
  );
}
