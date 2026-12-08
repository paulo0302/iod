import { useState } from 'react';
import { Constraint, GridTrack, IodNode, LayoutAlign, MAX_GRID_TRACKS, Sizing, flexTrack } from '../doc/types';
import { gridPlan, inFlow, isAutoLayout, sizingOf } from '../editor/layout';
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

/** Auto layout of the selected frames: direction (rows, columns, wrap, grid), alignment, spacing, padding. */
export function AutoLayoutSection({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const [each, setEach] = useState(false);
  const [more, setMore] = useState(false);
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
  const grid = mode === 'GRID';
  const wrap = row && val('layoutWrap') === true;
  const pa = val('primaryAlign'),
    ca = val('counterAlign');
  const between = val('spaceBetween');
  const dirs: [IodNode['layoutMode'], string, string][] = [
    ['VERTICAL', '↓', 'Vertical'],
    ['HORIZONTAL', '→', 'Horizontal'],
    ['GRID', '⊞', 'Grade'],
  ];
  return (
    <Section
      title="Auto layout"
      action={
        <button className="icon-btn" title="Remover auto layout (Alt+Shift+A)" aria-label="Remover auto layout" onClick={() => ed.removeAutoLayout()}>
          <Icon.minus />
        </button>
      }
    >
      <div className="al-modes">
        <div className="seg al-dir" role="group" aria-label="Direção">
          {dirs.map(([m, glyph, label]) => (
            <button key={m} className={mode === m ? 'on' : ''} title={label} aria-label={label} aria-pressed={mode === m} onClick={() => ed.setLayoutMode(m as 'VERTICAL')}>
              {glyph}
            </button>
          ))}
          {row && (
            <button className={wrap ? 'on' : ''} title="Quebrar linha: o que não cabe vai para a linha de baixo" aria-label="Quebrar linha" aria-pressed={wrap} onClick={() => set({ layoutWrap: !wrap })}>
              ↵
            </button>
          )}
        </div>
      </div>
      {grid ? (
        <GridControls nodes={nodes} />
      ) : (
        <>
          <div className="al-top">
            <div className="al-grid" role="group" aria-label="Alinhamento">
              {ALIGNS.map((r) =>
                ALIGNS.map((c) => {
                  // Columns run along x, rows along y; map them to the main/cross axes.
                  const prim = row ? c : r,
                    cross = row ? r : c;
                  const active = (ca === cross || (ca === 'BASELINE' && cross === 'MIN')) && (between ? true : pa === prim);
                  const label = `${r === 'MIN' ? 'Topo' : r === 'MAX' ? 'Base' : 'Meio'}, ${c === 'MIN' ? 'esquerda' : c === 'MAX' ? 'direita' : 'centro'}`;
                  return (
                    <button key={r + c} className={'al-cell' + (active ? ' on' : '')} title={label} aria-label={label} aria-pressed={active} onClick={() => set(between ? { counterAlign: cross } : { primaryAlign: prim, counterAlign: cross })}>
                      <span />
                    </button>
                  );
                }),
              )}
            </div>
            <div className="al-side">
              {between ? (
                <button className="num al-auto" title="Espaçamento automático: distribui o espaço livre" onClick={() => set({ spaceBetween: false })}>
                  <span className="num-label">{row ? '↔' : '↕'}</span>Auto
                </button>
              ) : (
                <Num label={row ? '↔' : '↕'} title="Espaço entre itens" value={numVal('itemSpacing')} onCommit={(v, live) => set({ itemSpacing: v }, live ? 'al-gap' : undefined)} />
              )}
              {wrap &&
                (val('counterSpaceBetween') ? (
                  <button className="num al-auto" title="Linhas distribuídas na altura" onClick={() => set({ counterSpaceBetween: false })}>
                    <span className="num-label">↕</span>Auto
                  </button>
                ) : (
                  <Num label="↕" title="Espaço entre linhas" value={numVal('counterSpacing')} onCommit={(v, live) => set({ counterSpacing: v }, live ? 'al-rgap' : undefined)} />
                ))}
            </div>
          </div>
          <div className="al-checks">
            <label className="check">
              <input type="checkbox" checked={between ?? false} onChange={(e) => set({ spaceBetween: e.target.checked })} />
              Distribuir itens
            </label>
            {wrap && (
              <label className="check">
                <input type="checkbox" checked={val('counterSpaceBetween') ?? false} onChange={(e) => set({ counterSpaceBetween: e.target.checked })} />
                Distribuir linhas
              </label>
            )}
            {row && (
              <label className="check" title="Alinha os itens pela primeira linha de texto">
                <input type="checkbox" checked={ca === 'BASELINE'} onChange={(e) => set({ counterAlign: e.target.checked ? 'BASELINE' : 'MIN' })} />
                Linha de base
              </label>
            )}
          </div>
        </>
      )}
      <div className="grid2">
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
      <button className="link-btn" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? 'Menos opções de layout' : 'Mais opções de layout'}
      </button>
      {more && (
        <div className="al-more">
          <label className="check" title="As margens deixam espaço para o contorno do frame, e os contornos dos itens ocupam espaço">
            <input type="checkbox" checked={val('strokesIncluded') ?? false} onChange={(e) => set({ strokesIncluded: e.target.checked })} />
            Incluir contornos no layout
          </label>
          <select aria-label="Empilhamento" title="Qual item fica por cima quando eles se sobrepõem" value={String(val('reverseZ') ?? '')} onChange={(e) => set({ reverseZ: e.target.value === 'true' })}>
            {val('reverseZ') == null && <option value="">Misto</option>}
            <option value="false">Empilhar: último por cima</option>
            <option value="true">Empilhar: primeiro por cima</option>
          </select>
        </div>
      )}
    </Section>
  );
}

const TRACK_NAME: Record<GridTrack['size'], string> = { FLEX: 'Flexível', FIXED: 'Fixa', HUG: 'Abraçar' };

/** One axis of a grid: its tracks' sizing (shown when every selected grid has the same count). */
function Tracks({ nodes, axis, label }: { nodes: IodNode[]; axis: 'gridColumns' | 'gridRows'; label: string }) {
  const ed = useEditor();
  const list = common(nodes, (n) => (n[axis].length ? n[axis] : [flexTrack()]));
  if (!list) return null;
  const setTrack = (i: number, t: GridTrack, key?: string) => ed.updateSelection((n) => ({ [axis]: (n[axis].length ? n[axis] : [flexTrack()]).map((x, k) => (k === i ? t : x)) }), key);
  return (
    <div className="al-tracks" role="group" aria-label={label}>
      {list.map((t, i) => (
        <div key={i} className="al-track">
          <span className="muted">{i + 1}</span>
          <select aria-label={`${label} ${i + 1}: tamanho`} value={t.size} onChange={(e) => setTrack(i, { size: e.target.value as GridTrack['size'], value: e.target.value === 'FIXED' ? 100 : 1 })}>
            {(Object.keys(TRACK_NAME) as GridTrack['size'][]).map((k) => (
              <option key={k} value={k}>
                {TRACK_NAME[k]}
              </option>
            ))}
          </select>
          {t.size !== 'HUG' && (
            <Num
              label={t.size === 'FLEX' ? 'fr' : 'px'}
              title={t.size === 'FLEX' ? 'Peso (parte do espaço livre)' : 'Tamanho'}
              value={t.value}
              min={t.size === 'FLEX' ? 0.1 : 0}
              max={t.size === 'FLEX' ? 100 : 1e4}
              step={t.size === 'FLEX' ? 0.1 : 1}
              onCommit={(v, live) => setTrack(i, { ...t, value: v }, live ? `track-${axis}-${i}` : undefined)}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/** Columns, rows and gaps of grid frames. */
function GridControls({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const [tracks, setTracks] = useState(false);
  const count = (axis: 'gridColumns' | 'gridRows') => common(nodes, (n) => Math.max(1, n[axis].length));
  const set = (patch: Partial<IodNode>, key?: string) => ed.updateSelection(() => patch, key);
  return (
    <>
      <div className="grid2">
        <Num label="Col" title="Colunas" value={count('gridColumns')} min={1} max={MAX_GRID_TRACKS} onCommit={(v) => ed.setGridCount('gridColumns', v)} />
        <Num label="Lin" title="Linhas (crescem sozinhas quando os itens não cabem)" value={count('gridRows')} min={1} max={MAX_GRID_TRACKS} onCommit={(v) => ed.setGridCount('gridRows', v)} />
        <Num label="↔" title="Espaço entre colunas" value={common(nodes, (n) => n.itemSpacing)} onCommit={(v, live) => set({ itemSpacing: v }, live ? 'al-gap' : undefined)} />
        <Num label="↕" title="Espaço entre linhas" value={common(nodes, (n) => n.counterSpacing)} onCommit={(v, live) => set({ counterSpacing: v }, live ? 'al-rgap' : undefined)} />
      </div>
      <button className="link-btn" aria-expanded={tracks} onClick={() => setTracks(!tracks)}>
        {tracks ? 'Ocultar tamanhos das colunas e linhas' : 'Tamanhos das colunas e linhas'}
      </button>
      {tracks && (
        <>
          <span className="muted small">Colunas</span>
          <Tracks nodes={nodes} axis="gridColumns" label="Coluna" />
          <span className="muted small">Linhas</span>
          <Tracks nodes={nodes} axis="gridRows" label="Linha" />
        </>
      )}
    </>
  );
}

/** Min and max width and height, for auto layout frames and their children. */
export function LimitsRow({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const [open, setOpen] = useState(false);
  const applies = nodes.every((n) => isAutoLayout(n) || inFlow(ed.store, n));
  if (!applies) return null;
  const keys = ['minW', 'maxW', 'minH', 'maxH'] as const;
  const shown = open || nodes.some((n) => keys.some((k) => n[k] != null));
  if (!shown)
    return (
      <button className="link-btn" onClick={() => setOpen(true)}>
        Adicionar largura e altura mín./máx.
      </button>
    );
  const label: Record<(typeof keys)[number], string> = { minW: 'Largura mínima', maxW: 'Largura máxima', minH: 'Altura mínima', maxH: 'Altura máxima' };
  const short: Record<(typeof keys)[number], string> = { minW: 'L≥', maxW: 'L≤', minH: 'A≥', maxH: 'A≤' };
  return (
    <div className="al-limits">
      <div className="grid2">
        {keys.map((k) => {
          const v = common(nodes, (n) => n[k]);
          return (
            <div key={k} className="al-limit">
              <Num label={short[k]} title={label[k]} value={v} min={0} max={1e5} onCommit={(x) => ed.updateSelection(() => ({ [k]: x }))} />
              {v != null && (
                <button className="icon-btn" title={`Remover ${label[k].toLowerCase()}`} aria-label={`Remover ${label[k].toLowerCase()}`} onClick={() => ed.updateSelection(() => ({ [k]: null }))}>
                  <Icon.minus />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** For items of grid frames: their cell, span and place in it. */
export function GridItemSection({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const s = ed.store;
  if (!nodes.length || !nodes.every((n) => inFlow(s, n) && s.get(n.parent)?.layoutMode === 'GRID')) return null;
  const set = (patch: Partial<IodNode>) => ed.updateSelection(() => patch);
  const at = (k: 'gridRow' | 'gridCol') => common(nodes, (n) => n[k]);
  const auto = nodes.every((n) => n.gridRow == null || n.gridCol == null);
  const h = common(nodes, (n) => n.gridAlignH),
    v = common(nodes, (n) => n.gridAlignV);
  return (
    <Section title="Célula da grade">
      <label className="check" title="Sem posição fixa, o item ocupa a próxima célula livre">
        <input
          type="checkbox"
          checked={auto}
          onChange={(e) =>
            ed.updateSelection((n) => {
              if (e.target.checked) return { gridRow: null, gridCol: null };
              const plan = gridPlan(s, s.get(n.parent)!);
              const p = plan.cells.get(n.id);
              return { gridRow: p?.r ?? 0, gridCol: p?.c ?? 0 };
            })
          }
        />
        Posição automática
      </label>
      <div className="grid2">
        {!auto && (
          <>
            <Num label="Lin" title="Linha (1 é a primeira)" value={at('gridRow') == null ? null : at('gridRow')! + 1} min={1} max={MAX_GRID_TRACKS} onCommit={(x) => set({ gridRow: Math.round(x) - 1 })} />
            <Num label="Col" title="Coluna (1 é a primeira)" value={at('gridCol') == null ? null : at('gridCol')! + 1} min={1} max={MAX_GRID_TRACKS} onCommit={(x) => set({ gridCol: Math.round(x) - 1 })} />
          </>
        )}
        <Num label="↔×" title="Colunas que ocupa" value={common(nodes, (n) => n.gridColSpan)} min={1} max={MAX_GRID_TRACKS} onCommit={(x) => set({ gridColSpan: Math.round(x) })} />
        <Num label="↕×" title="Linhas que ocupa" value={common(nodes, (n) => n.gridRowSpan)} min={1} max={MAX_GRID_TRACKS} onCommit={(x) => set({ gridRowSpan: Math.round(x) })} />
      </div>
      <div className="al-grid al-cellpos" role="group" aria-label="Posição na célula">
        {ALIGNS.map((r) =>
          ALIGNS.map((c) => {
            const active = v === r && h === c;
            const label = `${r === 'MIN' ? 'Topo' : r === 'MAX' ? 'Base' : 'Meio'}, ${c === 'MIN' ? 'esquerda' : c === 'MAX' ? 'direita' : 'centro'} da célula`;
            return (
              <button key={r + c} className={'al-cell' + (active ? ' on' : '')} title={label} aria-label={label} aria-pressed={active} onClick={() => set({ gridAlignH: c, gridAlignV: r })}>
                <span />
              </button>
            );
          }),
        )}
      </div>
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
