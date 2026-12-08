// Blend modes, stroke details (caps, corners, dashes, per-side weights) and
// layout grids in the properties panel.
import { useEffect, useState } from 'react';
import { BLEND_MODES, BlendMode, IodNode, LayoutGrid, MAX_GRIDS, defaultGrid } from '../doc/types';
import { ColorPicker } from './ColorPicker';
import { HexInput, Num, Section, common } from './fields';
import { useEditor } from './hooks';
import { Icon } from './icons';
import { Popover } from './Popover';

export const BLEND_LABEL: Record<BlendMode, string> = {
  PASS_THROUGH: 'Atravessar',
  NORMAL: 'Normal',
  DARKEN: 'Escurecer',
  MULTIPLY: 'Multiplicar',
  COLOR_BURN: 'Superexposição de cor',
  LIGHTEN: 'Clarear',
  SCREEN: 'Tela',
  COLOR_DODGE: 'Subexposição de cor',
  PLUS_LIGHTER: 'Soma (mais claro)',
  OVERLAY: 'Sobrepor',
  SOFT_LIGHT: 'Luz suave',
  HARD_LIGHT: 'Luz forte',
  DIFFERENCE: 'Diferença',
  EXCLUSION: 'Exclusão',
  HUE: 'Matiz',
  SATURATION: 'Saturação',
  COLOR: 'Cor',
  LUMINOSITY: 'Luminosidade',
};
/** Where the blend menu draws a separator before an entry. */
const BLEND_GROUP_START = new Set<BlendMode>(['DARKEN', 'LIGHTEN', 'OVERLAY', 'DIFFERENCE', 'HUE']);

export function BlendSelect({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const cur = common(nodes, (n) => n.blendMode);
  return (
    <select aria-label="Modo de mesclagem" title="Modo de mesclagem" value={cur ?? ''} onChange={(e) => ed.updateSelection(() => ({ blendMode: e.target.value as BlendMode }))}>
      {cur == null && <option value="">Misto</option>}
      {BLEND_MODES.map((b) => [
        BLEND_GROUP_START.has(b) && <option key={b + '-sep'} disabled>──────────</option>,
        <option key={b} value={b}>
          {BLEND_LABEL[b]}
        </option>,
      ])}
    </select>
  );
}

/** Caps, corners, dashes and per-side weights under the stroke list. */
export function StrokeDetails({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const set = (patch: Partial<IodNode>, key?: string) => ed.updateSelection(() => patch, key);
  const open = nodes.every((n) => n.type === 'LINE' || (n.type === 'VECTOR' && !n.closed));
  const boxy = nodes.every((n) => n.type === 'RECTANGLE' || n.type === 'FRAME');
  const sides = common(nodes, (n) => (n.strokeSides.length === 4 ? n.strokeSides : null));
  const dash = common(nodes, (n) => n.dashPattern);
  const dashed = dash ? dash.length > 0 : null;
  return (
    <div className="rp-sub stroke-more">
      <div className="grid2">
        {nodes.some((n) => n.type === 'LINE' || n.type === 'VECTOR') && (
          <select aria-label="Pontas do traço" title="Pontas do traço" value={common(nodes, (n) => n.strokeCap) ?? ''} onChange={(e) => set({ strokeCap: e.target.value as IodNode['strokeCap'] })}>
            {common(nodes, (n) => n.strokeCap) == null && <option value="">Misto</option>}
            <option value="NONE">Pontas retas</option>
            <option value="ROUND">Pontas redondas</option>
            <option value="SQUARE">Pontas quadradas</option>
          </select>
        )}
        {!open && (
          <select aria-label="Cantos do traço" title="Cantos do traço" value={common(nodes, (n) => n.strokeJoin) ?? ''} onChange={(e) => set({ strokeJoin: e.target.value as IodNode['strokeJoin'] })}>
            {common(nodes, (n) => n.strokeJoin) == null && <option value="">Misto</option>}
            <option value="MITER">Cantos vivos</option>
            <option value="BEVEL">Cantos chanfrados</option>
            <option value="ROUND">Cantos redondos</option>
          </select>
        )}
        <select
          aria-label="Estilo do traço"
          value={dashed == null ? '' : dashed ? 'dash' : 'solid'}
          onChange={(e) => set({ dashPattern: e.target.value === 'dash' ? [Math.max(2, 4 * (nodes[0].strokeWeight || 1)), Math.max(2, 4 * (nodes[0].strokeWeight || 1))] : [] })}
        >
          {dashed == null && <option value="">Misto</option>}
          <option value="solid">Sólido</option>
          <option value="dash">Tracejado</option>
        </select>
        {boxy && (
          <button
            className={'btn sides-btn' + (sides ? ' on' : '')}
            aria-pressed={!!sides}
            title="Espessura diferente em cada lado"
            onClick={() => ed.updateSelection((n) => ({ strokeSides: n.strokeSides.length === 4 ? [] : [n.strokeWeight, n.strokeWeight, n.strokeWeight, n.strokeWeight] }))}
          >
            Por lado
          </button>
        )}
      </div>
      {dashed && dash && (
        <div className="grid2">
          <Num label="—" title="Tamanho do traço" value={dash[0]} min={0} max={1e4} onCommit={(v, live) => set({ dashPattern: [v, dash[1] ?? v] }, live ? 'dash' : undefined)} />
          <Num label="␣" title="Espaço entre traços" value={dash[1] ?? dash[0]} min={0} max={1e4} onCommit={(v, live) => set({ dashPattern: [dash[0], v] }, live ? 'gap' : undefined)} />
        </div>
      )}
      {boxy && sides && (
        <div className="grid4">
          {(['Topo', 'Direita', 'Base', 'Esquerda'] as const).map((label, i) => (
            <Num
              key={label}
              label={label[0]}
              title={`Contorno: ${label.toLowerCase()}`}
              value={sides[i]}
              min={0}
              max={500}
              onCommit={(v, live) => ed.updateSelection((n) => ({ strokeSides: n.strokeSides.map((x, j) => (j === i ? v : x)) }), live ? `side-${i}` : undefined)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const PATTERN_LABEL: Record<LayoutGrid['pattern'], string> = { GRID: 'Grade', COLUMNS: 'Colunas', ROWS: 'Linhas' };

/** Layout grids of the selected frames. */
export function LayoutGridsSection({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const [open, setOpen] = useState<{ index: number; anchor: HTMLElement } | null>(null);
  const selKey = nodes.map((n) => n.id).join(',');
  useEffect(() => setOpen(null), [selKey]);
  if (!nodes.length || !nodes.every((n) => n.type === 'FRAME')) return null;
  const list = common(nodes, (n) => n.layoutGrids);
  const set = (fn: (g: LayoutGrid[]) => LayoutGrid[], key?: string) => ed.updateSelection((n) => ({ layoutGrids: fn(structuredClone(n.layoutGrids)) }), key);
  const setAt = (i: number, patch: Partial<LayoutGrid>, key?: string) => set((gs) => gs.map((g, j) => (j === i ? { ...g, ...patch } : g)), key);
  const g = open && list?.[open.index];
  return (
    <Section
      title="Grade de layout"
      action={
        <button
          className="icon-btn"
          title="Adicionar grade de layout"
          aria-label="Adicionar grade de layout"
          disabled={(list?.length ?? 0) >= MAX_GRIDS}
          onClick={() => set((gs) => [...(list ? gs : []), defaultGrid('GRID')])}
        >
          <Icon.plus />
        </button>
      }
    >
      {list == null ? (
        <button className="mixed" onClick={() => set(() => structuredClone(nodes[0].layoutGrids))}>
          Valores mistos — clique para usar o primeiro
        </button>
      ) : (
        list.map((grid, i) => (
          <div className={'paint' + (grid.visible ? '' : ' off')} key={i}>
            <button
              className={'icon-btn effect-btn' + (open?.index === i ? ' on' : '')}
              aria-label={`Configurar ${PATTERN_LABEL[grid.pattern].toLowerCase()}`}
              aria-expanded={open?.index === i}
              onClick={(e) => setOpen(open?.index === i ? null : { index: i, anchor: e.currentTarget })}
            >
              <Icon.grid />
            </button>
            <select
              className="grow"
              aria-label="Tipo de grade"
              value={grid.pattern}
              onChange={(e) => {
                const pattern = e.target.value as LayoutGrid['pattern'];
                set((gs) => gs.map((x, j) => (j === i ? { ...defaultGrid(pattern), visible: x.visible, color: x.color, opacity: x.opacity } : x)));
              }}
            >
              {(Object.keys(PATTERN_LABEL) as LayoutGrid['pattern'][]).map((p) => (
                <option key={p} value={p}>
                  {PATTERN_LABEL[p]}
                </option>
              ))}
            </select>
            <button className="icon-btn" aria-label={grid.visible ? 'Ocultar grade' : 'Mostrar grade'} onClick={() => setAt(i, { visible: !grid.visible })}>
              {grid.visible ? <Icon.eye /> : <Icon.eyeOff />}
            </button>
            <button
              className="icon-btn"
              aria-label="Remover grade"
              onClick={() => {
                setOpen(null);
                set((gs) => gs.filter((_, j) => j !== i));
              }}
            >
              <Icon.minus />
            </button>
          </div>
        ))
      )}
      {!ed.showGrids && list?.length ? (
        <button className="link-btn" onClick={() => ed.toggleGrids()}>
          Grades ocultas — mostrar (Ctrl+Shift+4)
        </button>
      ) : null}
      {open && g && (
        <Popover anchor={open.anchor} title={PATTERN_LABEL[g.pattern]} onClose={() => setOpen(null)}>
          <div className="grid2 pp-pad">
            {g.pattern === 'GRID' ? (
              <Num label="▦" title="Tamanho da célula" value={g.size} min={1} max={1e4} onCommit={(v, live) => setAt(open.index, { size: v }, live ? 'grid-size' : undefined)} />
            ) : (
              <>
                <Num label="#" title="Quantidade" value={g.count} min={1} max={500} onCommit={(v, live) => setAt(open.index, { count: Math.round(v) }, live ? 'grid-count' : undefined)} />
                <select aria-label="Alinhamento da grade" value={g.align} onChange={(e) => setAt(open.index, { align: e.target.value as LayoutGrid['align'] })}>
                  <option value="STRETCH">Esticar</option>
                  <option value="MIN">{g.pattern === 'ROWS' ? 'Topo' : 'Esquerda'}</option>
                  <option value="CENTER">Centro</option>
                  <option value="MAX">{g.pattern === 'ROWS' ? 'Base' : 'Direita'}</option>
                </select>
                {g.align !== 'STRETCH' && (
                  <Num label={g.pattern === 'ROWS' ? 'A' : 'L'} title={g.pattern === 'ROWS' ? 'Altura de cada linha' : 'Largura de cada coluna'} value={g.size} min={1} max={1e4} onCommit={(v, live) => setAt(open.index, { size: v }, live ? 'grid-size' : undefined)} />
                )}
                <Num label="↔" title="Espaçamento (gutter)" value={g.gutter} min={0} max={1e4} onCommit={(v, live) => setAt(open.index, { gutter: v }, live ? 'grid-gutter' : undefined)} />
                {g.align !== 'CENTER' && (
                  <Num label="⇥" title={g.align === 'STRETCH' ? 'Margem' : 'Deslocamento'} value={g.offset} min={-1e4} max={1e4} onCommit={(v, live) => setAt(open.index, { offset: v }, live ? 'grid-offset' : undefined)} />
                )}
              </>
            )}
          </div>
          <ColorPicker color={g.color} opacity={g.opacity} onChange={(c, a) => setAt(open.index, { color: c, opacity: a }, 'grid-color')} />
          <div className="pp-row">
            <HexInput value={g.color} onCommit={(c) => setAt(open.index, { color: c })} />
            <Num label="" title="Opacidade da grade" value={g.opacity} scale={100} suffix="%" min={0} max={1} onCommit={(v) => setAt(open.index, { opacity: v })} />
          </div>
        </Popover>
      )}
    </Section>
  );
}
