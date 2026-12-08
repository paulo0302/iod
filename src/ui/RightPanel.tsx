import { useEffect, useState } from 'react';
import { DevPanel } from './DevPanel';
import { CommentsPanel } from './Comments';
import { ComponentSection } from './ComponentPanel';
import { EFFECT_NAME, LocalStyles, StyleButton, StyleRow, WEIGHTS } from './StylesUI';
import { SLOT_KEY, styleById } from '../editor/styles';
import { Effect, EffectType, FONT_STACK, IodNode, Paint, kindLabel, defaultEffect, isGradient, isShadow, solid } from '../doc/types';
import { ColorPicker } from './ColorPicker';
import { PaintPopover, paintName, swatchCss } from './PaintPopover';
import { Popover } from './Popover';
import { ExportRow, HexInput, Num, Section, common } from './fields';
import { AbsoluteToggle, AutoLayoutSection, ConstraintsSection, SizingRow } from './LayoutPanel';
import { useEditor } from './hooks';
import { Icon } from './icons';
import type { ExportFormat } from '../fileio';
import { BOOLEANS } from './Toolbar';
import { LocalVariables, VariablesSection } from './VariablesUI';
import { PanelTabs, PrototypePanel } from './PrototypeUI';
import { BlendSelect, LayoutGridsSection, StrokeDetails } from './AppearanceUI';

/** Which colour or effect popover is open in the properties panel. */
type Pop = { kind: 'paint'; prop: 'fills' | 'strokes'; index: number; anchor: HTMLElement } | { kind: 'effect'; index: number; anchor: HTMLElement };
interface PopProps {
  pop: Pop | null;
  setPop: (p: Pop | null) => void;
}

function Paints({ nodes, prop, title, addColor, pop, setPop }: { nodes: IodNode[]; prop: 'fills' | 'strokes'; title: string; addColor: string } & PopProps) {
  const ed = useEditor();
  const list = common(nodes, (n) => n[prop]);
  const set = (fn: (p: Paint[]) => Paint[], key?: string) => ed.updateSelection((n) => ({ [prop]: fn(structuredClone(n[prop])) }), key);
  const setAt = (i: number, fn: (p: Paint) => Paint, key?: string) => set((ps) => ps.map((q, j) => (j === i ? fn(q) : q)), key);
  const open = pop?.kind === 'paint' && pop.prop === prop ? pop : null;
  const toggle = (i: number, el: HTMLElement) => setPop(open?.index === i ? null : { kind: 'paint', prop, index: i, anchor: el });
  const slot = prop === 'fills' ? 'fill' : 'stroke';
  const styled = !!styleById(ed.store, common(nodes, (n) => n[SLOT_KEY[slot]]) ?? '');
  return (
    <Section
      title={title}
      action={
        <span className="head-acts">
          <StyleButton slot={slot} nodes={nodes} />
          <button className="icon-btn" title={`Adicionar ${title.toLowerCase()}`} aria-label={`Adicionar ${title.toLowerCase()}`} onClick={() => set(() => [...(list ?? []), solid(addColor)])}>
            <Icon.plus />
          </button>
        </span>
      }
    >
      {styled ? (
        <StyleRow slot={slot} nodes={nodes} />
      ) : list == null ? (
        <button className="mixed" onClick={() => set(() => structuredClone(nodes[0][prop]))}>
          Valores mistos — clique para usar o primeiro
        </button>
      ) : (
        list.map((p, i) => (
          <div className={'paint' + (p.visible ? '' : ' off')} key={i}>
            <button
              className={'swatch' + (open?.index === i ? ' on' : '')}
              style={{ background: swatchCss(p, ed.store.doc.images) }}
              aria-label={`Editar ${paintName(p).toLowerCase()} ${i + 1}`}
              aria-expanded={open?.index === i}
              onClick={(e) => toggle(i, e.currentTarget)}
            />
            {p.type === 'SOLID' ? (
              <HexInput value={p.color} onCommit={(v) => setAt(i, (q) => ({ ...q, color: v }))} />
            ) : (
              <button className="paint-name" onClick={(e) => toggle(i, e.currentTarget.previousElementSibling as HTMLElement)}>
                {paintName(p)}
              </button>
            )}
            <Num
              label=""
              title="Opacidade da pintura"
              value={p.opacity}
              scale={100}
              suffix="%"
              min={0}
              max={1}
              onCommit={(v, live) => setAt(i, (q) => ({ ...q, opacity: v }), live ? `${prop}-op-${i}` : undefined)}
            />
            <button className="icon-btn" aria-label={p.visible ? 'Ocultar pintura' : 'Mostrar pintura'} onClick={() => setAt(i, (q) => ({ ...q, visible: !q.visible }))}>
              {p.visible ? <Icon.eye /> : <Icon.eyeOff />}
            </button>
            <button
              className="icon-btn"
              aria-label="Remover pintura"
              onClick={() => {
                if (open) setPop(null);
                set((ps) => ps.filter((_, j) => j !== i));
              }}
            >
              <Icon.minus />
            </button>
          </div>
        ))
      )}
      {open && list?.[open.index] && (
        <PaintPopover
          anchor={open.anchor}
          paint={list[open.index]}
          images={ed.store.doc.images}
          onChange={(np) => setAt(open.index, () => np, `${prop}-paint-${open.index}`)}
          onClose={() => setPop(null)}
        >
          <div className="pp-image">
            <img className="pp-image-thumb" src={list[open.index].imageRef ? ed.store.doc.images[list[open.index].imageRef!] : undefined} alt="" />
            <select
              aria-label="Ajuste da imagem"
              value={list[open.index].scaleMode ?? 'FILL'}
              onChange={(e) => setAt(open.index, (q) => ({ ...q, scaleMode: e.target.value as Paint['scaleMode'] }))}
            >
              <option value="FILL">Preencher</option>
              <option value="FIT">Ajustar</option>
            </select>
          </div>
        </PaintPopover>
      )}
    </Section>
  );
}


function Effects({ nodes, pop, setPop }: { nodes: IodNode[] } & PopProps) {
  const ed = useEditor();
  const list = common(nodes, (n) => n.effects);
  const set = (fn: (e: Effect[]) => Effect[], key?: string) => ed.updateSelection((n) => ({ effects: fn(structuredClone(n.effects)) }), key);
  const setAt = (i: number, patch: Partial<Effect>, key?: string) => set((es) => es.map((e, j) => (j === i ? { ...e, ...patch } : e)), key);
  const open = pop?.kind === 'effect' ? pop : null;
  const fx = open && list?.[open.index];
  return (
    <Section
      title="Efeitos"
      action={
        <span className="head-acts">
          <StyleButton slot="effect" nodes={nodes} />
          <button className="icon-btn" title="Adicionar efeito" aria-label="Adicionar efeito" onClick={() => set((es) => [...(list ? es : []), defaultEffect('DROP_SHADOW')])}>
            <Icon.plus />
          </button>
        </span>
      }
    >
      {styleById(ed.store, common(nodes, (n) => n.effectStyle) ?? '') ? (
        <StyleRow slot="effect" nodes={nodes} />
      ) : list == null ? (
        <button className="mixed" onClick={() => set(() => structuredClone(nodes[0].effects))}>
          Valores mistos — clique para usar o primeiro
        </button>
      ) : (
        list.map((e, i) => (
          <div className={'paint' + (e.visible ? '' : ' off')} key={i}>
            <button
              className={'icon-btn effect-btn' + (open?.index === i ? ' on' : '')}
              aria-label={`Configurar ${EFFECT_NAME[e.type].toLowerCase()}`}
              aria-expanded={open?.index === i}
              onClick={(ev) => setPop(open?.index === i ? null : { kind: 'effect', index: i, anchor: ev.currentTarget })}
            >
              <Icon.effect />
            </button>
            <select
              className="grow"
              aria-label="Tipo de efeito"
              value={e.type}
              onChange={(ev) => {
                const type = ev.target.value as EffectType;
                // Keep the numbers that still make sense for the new type.
                setAt(i, isShadow(e) === isShadow({ ...e, type }) ? { type } : { ...defaultEffect(type), visible: e.visible, blur: e.blur });
              }}
            >
              {(Object.keys(EFFECT_NAME) as EffectType[]).map((t) => (
                <option key={t} value={t}>
                  {EFFECT_NAME[t]}
                </option>
              ))}
            </select>
            <button className="icon-btn" aria-label={e.visible ? 'Ocultar efeito' : 'Mostrar efeito'} onClick={() => setAt(i, { visible: !e.visible })}>
              {e.visible ? <Icon.eye /> : <Icon.eyeOff />}
            </button>
            <button
              className="icon-btn"
              aria-label="Remover efeito"
              onClick={() => {
                if (open) setPop(null);
                set((es) => es.filter((_, j) => j !== i));
              }}
            >
              <Icon.minus />
            </button>
          </div>
        ))
      )}
      {open && fx && (
        <Popover anchor={open.anchor} title={EFFECT_NAME[fx.type]} onClose={() => setPop(null)}>
          <div className="grid2 pp-pad">
            {isShadow(fx) && (
              <>
                <Num label="X" title="Deslocamento X" value={fx.x} onCommit={(v, live) => setAt(open.index, { x: v }, live ? 'fx-x' : undefined)} />
                <Num label="Y" title="Deslocamento Y" value={fx.y} onCommit={(v, live) => setAt(open.index, { y: v }, live ? 'fx-y' : undefined)} />
              </>
            )}
            <Num label={<Icon.effect />} title="Desfoque" value={fx.blur} min={0} max={1000} onCommit={(v, live) => setAt(open.index, { blur: v }, live ? 'fx-blur' : undefined)} />
            {fx.type === 'DROP_SHADOW' && <Num label="↔" title="Expansão (spread)" value={fx.spread} onCommit={(v, live) => setAt(open.index, { spread: v }, live ? 'fx-spread' : undefined)} />}
          </div>
          {isShadow(fx) && (
            <>
              <ColorPicker color={fx.color} opacity={fx.opacity} onChange={(c, a) => setAt(open.index, { color: c, opacity: a }, 'fx-color')} />
              <div className="pp-row">
                <HexInput value={fx.color} onCommit={(c) => setAt(open.index, { color: c })} />
                <Num label="" title="Opacidade da sombra" value={fx.opacity} scale={100} suffix="%" min={0} max={1} onCommit={(v) => setAt(open.index, { opacity: v })} />
              </div>
            </>
          )}
        </Popover>
      )}
    </Section>
  );
}

const ALIGN = [
  ['left', Icon.alignLeft, 'Alinhar à esquerda'],
  ['hcenter', Icon.alignHC, 'Centralizar na horizontal'],
  ['right', Icon.alignRight, 'Alinhar à direita'],
  ['top', Icon.alignTop, 'Alinhar ao topo'],
  ['vcenter', Icon.alignVC, 'Centralizar na vertical'],
  ['bottom', Icon.alignBottom, 'Alinhar à base'],
] as const;

export function RightPanel({ onExport }: { onExport: (ids: string[], scale: number, fmt: ExportFormat) => void }) {
  const ed = useEditor();
  const nodes = ed.selectedNodes();
  const [scale, setScale] = useState(1);
  const [fmt, setFmt] = useState<ExportFormat>('png');
  const [pop, setPop] = useState<Pop | null>(null);
  const selKey = ed.selection.join(',');
  // A new selection closes any open popover.
  useEffect(() => setPop(null), [selKey]);
  // While a gradient's popover is open, its handles show on the canvas.
  const openPaint = pop?.kind === 'paint' && nodes.length === 1 ? nodes[0][pop.prop][pop.index] : null;
  const wantEdit = pop?.kind === 'paint' && openPaint && isGradient(openPaint) ? `${nodes[0].id}|${pop.prop}|${pop.index}` : '';
  useEffect(() => {
    const [id, prop, index] = wantEdit.split('|');
    ed.paintEdit = wantEdit ? { id, prop: prop as 'fills' | 'strokes', index: +index } : null;
    ed.emit();
    return () => {
      ed.paintEdit = null;
    };
  }, [ed, wantEdit]);

  if (ed.devMode)
    return (
      <aside className="right-panel dev" aria-label="Inspecionar">
        <DevPanel onExport={onExport} />
      </aside>
    );
  if (ed.tool === 'COMMENT')
    return (
      <aside className="right-panel" aria-label="Comentários">
        <CommentsPanel />
      </aside>
    );
  if (ed.protoMode)
    return (
      <aside className="right-panel" aria-label="Propriedades">
        <PanelTabs />
        <PrototypePanel nodes={nodes} />
      </aside>
    );

  if (!nodes.length) {
    const page = ed.page();
    const bg = page.fills[0]?.color ?? '#f2f3f5';
    return (
      <aside className="right-panel" aria-label="Propriedades">
        <PanelTabs />
        <Section title="Página">
          <div className="paint">
            <input
              type="color"
              value={bg}
              aria-label="Cor de fundo da página"
              onChange={(e) => ed.store.transact(() => ed.store.update(page.id, { fills: [solid(e.target.value)] }), 'page-bg')}
            />
            <HexInput value={bg} onCommit={(v) => ed.store.transact(() => ed.store.update(page.id, { fills: [solid(v)] }))} />
          </div>
        </Section>
        <LocalStyles />
        <LocalVariables />
        <Section title="Exportar">
          <ExportRow scale={scale} setScale={setScale} fmt={fmt} setFmt={setFmt} label="Exportar página" disabled={!page.children.length} onClick={() => onExport(page.children.filter((c) => ed.node(c).visible), scale, fmt)} />
        </Section>
        <Section title="Atalhos">
          <ul className="shortcuts">
            <li><span>Frame · retângulo · elipse</span><kbd>F R O</kbd></li>
            <li><span>Linha · seta · texto</span><kbd>L ⇧L T</kbd></li>
            <li><span>Agrupar · desagrupar</span><kbd>Ctrl G · Ctrl ⇧G</kbd></li>
            <li><span>Envolver em frame</span><kbd>Ctrl Alt G</kbd></li>
            <li><span>Duplicar · arrastar com Alt</span><kbd>Ctrl D</kbd></li>
            <li><span>Ajustar · seleção · 100%</span><kbd>⇧1 ⇧2 ⇧0</kbd></li>
          </ul>
        </Section>
      </aside>
    );
  }

  const one = nodes.length === 1 ? nodes[0] : null;
  const types = new Set(nodes.map((n) => n.type));
  const only = (...t: IodNode['type'][]) => [...types].every((x) => t.includes(x));
  const num = (key: keyof IodNode) => common(nodes, (n) => n[key] as number);
  const set = (patch: Partial<IodNode>, key?: string) => ed.updateSelection(() => patch, key);
  const parentIsPage = one ? ed.node(one.parent!).type === 'PAGE' : false;

  return (
    <aside className="right-panel" aria-label="Propriedades">
      <PanelTabs />
      <div className="rp-title">
        <strong>{one ? kindLabel(one) : `${nodes.length} selecionados`}</strong>
        {one && <span className="muted">{one.name}</span>}
      </div>

      <Section title="Posição">
        <div className="align-row">
          {ALIGN.map(([k, I, t]) => (
            <button key={k} className="icon-btn" title={t} aria-label={t} disabled={!!one && parentIsPage} onClick={() => ed.align(k)}>
              <I />
            </button>
          ))}
        </div>
        <div className="grid2">
          <Num label="X" title="Posição X" value={num('x')} onCommit={(v) => ed.setGeometry('x', v)} />
          <Num label="Y" title="Posição Y" value={num('y')} onCommit={(v) => ed.setGeometry('y', v)} />
          {!types.has('SECTION') && <Num label={<Icon.rotate />} title="Rotação" value={num('rotation')} scale={-1} suffix="°" onCommit={(v) => ed.setGeometry('rotation', v)} />}
        </div>
        <AbsoluteToggle nodes={nodes} />
      </Section>

      <ComponentSection nodes={nodes} />
      <VariablesSection nodes={nodes} />

      {one?.type === 'BOOLEAN' && (
        <Section title="Operação booleana">
          <div className="seg bool-ops" role="group" aria-label="Operação booleana">
            {BOOLEANS.map((b) => (
              <button key={b.op} className={one.booleanOp === b.op ? 'on' : ''} title={b.label} aria-label={b.label} aria-pressed={one.booleanOp === b.op} onClick={() => ed.booleanSelection(b.op)}>
                <b.icon />
              </button>
            ))}
            <button title="Achatar (Ctrl+E)" aria-label="Achatar" onClick={() => ed.flattenSelection()}>
              <Icon.flatten />
            </button>
          </div>
        </Section>
      )}

      <AutoLayoutSection nodes={nodes} />

      <Section title="Layout">
        <div className="grid2">
          <Num label="L" title={only('LINE') ? 'Comprimento' : 'Largura'} value={num('w')} min={only('LINE') ? 0 : 1} onCommit={(v) => ed.setGeometry('w', v)} />
          {!only('LINE') && <Num label="A" title="Altura" value={num('h')} min={1} onCommit={(v) => ed.setGeometry('h', v)} />}
        </div>
        <SizingRow nodes={nodes} />
        {only('TEXT') && (
          <div className="seg" role="group" aria-label="Redimensionamento do texto">
            {(
              [
                ['WIDTH_AND_HEIGHT', 'Largura auto'],
                ['HEIGHT', 'Altura auto'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} className={common(nodes, (n) => n.textAutoResize) === v ? 'on' : ''} onClick={() => set({ textAutoResize: v, sizingH: v === 'WIDTH_AND_HEIGHT' ? 'HUG' : 'FIXED' })}>
                {l}
              </button>
            ))}
          </div>
        )}
        {only('FRAME') && (
          <label className="check">
            <input type="checkbox" checked={common(nodes, (n) => n.clipsContent) ?? false} onChange={(e) => set({ clipsContent: e.target.checked })} />
            Recortar conteúdo
          </label>
        )}
      </Section>

      <ConstraintsSection nodes={nodes} />

      {!types.has('SECTION') && (
      <Section title="Aparência">
        <div className="grid2">
          <Num label={<Icon.opacity />} title="Opacidade" value={num('opacity')} scale={100} suffix="%" min={0} max={1} onCommit={(v, live) => set({ opacity: v }, live ? 'opacity' : undefined)} />
          <BlendSelect nodes={nodes} />
          {only('RECTANGLE', 'FRAME') && <Num label={<Icon.radius />} title="Raio dos cantos" value={num('cornerRadius')} min={0} onCommit={(v, live) => set({ cornerRadius: v }, live ? 'radius' : undefined)} />}
        </div>
      </Section>
      )}

      {only('POLYGON', 'STAR') && (
        <Section title={only('STAR') ? 'Estrela' : 'Polígono'}>
          <div className="grid2">
            <Num label="#" title={only('STAR') ? 'Pontas' : 'Lados'} value={num('pointCount')} min={3} max={60} onCommit={(v) => set({ pointCount: Math.round(v) })} />
            {only('STAR') && <Num label="%" title="Raio interno" value={num('innerRadius')} scale={100} suffix="%" min={0.01} max={1} onCommit={(v, live) => set({ innerRadius: v }, live ? 'inner' : undefined)} />}
          </div>
        </Section>
      )}

      {only('TEXT') && (
        <Section title="Texto" action={<StyleButton slot="text" nodes={nodes} />}>
          {styleById(ed.store, common(nodes, (n) => n.textStyle) ?? '') ? (
            <StyleRow slot="text" nodes={nodes} />
          ) : (
          <>
          <select aria-label="Fonte" value={common(nodes, (n) => n.fontFamily) ?? ''} onChange={(e) => set({ fontFamily: e.target.value })}>
            {common(nodes, (n) => n.fontFamily) == null && <option value="">Misto</option>}
            {Object.keys(FONT_STACK).map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <div className="grid2">
            <select aria-label="Peso" value={common(nodes, (n) => n.fontWeight) ?? ''} onChange={(e) => set({ fontWeight: +e.target.value })}>
              {common(nodes, (n) => n.fontWeight) == null && <option value="">Misto</option>}
              {WEIGHTS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <Num label="Aa" title="Tamanho da fonte" value={num('fontSize')} min={1} max={2000} onCommit={(v, live) => set({ fontSize: v }, live ? 'fs' : undefined)} />
            <Num label="↕" title="Altura da linha" value={num('lineHeight')} scale={100} suffix="%" min={0.5} max={5} onCommit={(v, live) => set({ lineHeight: v }, live ? 'lh' : undefined)} />
          </div>
          </>
          )}
          <div className="seg" role="group" aria-label="Alinhamento do texto">
            {(
              [
                ['LEFT', 'Esquerda'],
                ['CENTER', 'Centro'],
                ['RIGHT', 'Direita'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} className={common(nodes, (n) => n.textAlign) === v ? 'on' : ''} onClick={() => set({ textAlign: v })}>
                {l}
              </button>
            ))}
          </div>
        </Section>
      )}

      {!types.has('LINE') && !types.has('GROUP') && <Paints nodes={nodes} prop="fills" title="Preenchimento" addColor={only('TEXT') ? '#000000' : '#d9d9d9'} pop={pop} setPop={setPop} />}

      {!types.has('GROUP') && (
        <>
          <Paints nodes={nodes} prop="strokes" title="Contorno" addColor="#000000" pop={pop} setPop={setPop} />
          {nodes.some((n) => n.strokes.length) && (
            <div className="rp-sub grid2">
              {!only('LINE') && (
                <select aria-label="Posição do contorno" value={common(nodes, (n) => n.strokeAlign) ?? ''} onChange={(e) => set({ strokeAlign: e.target.value as IodNode['strokeAlign'] })}>
                  {common(nodes, (n) => n.strokeAlign) == null && <option value="">Misto</option>}
                  <option value="INSIDE">Dentro</option>
                  <option value="CENTER">Centro</option>
                  <option value="OUTSIDE">Fora</option>
                </select>
              )}
              {!nodes.every((n) => n.strokeSides.length === 4) && (
                <Num label="≡" title="Espessura do contorno" value={num('strokeWeight')} min={0} max={500} onCommit={(v, live) => set({ strokeWeight: v }, live ? 'sw' : undefined)} />
              )}
              {only('LINE') && (
                <select aria-label="Ponta final" value={String(common(nodes, (n) => n.arrowEnd) ?? '')} onChange={(e) => set({ arrowEnd: e.target.value === 'true' })}>
                  <option value="false">Sem ponta</option>
                  <option value="true">Seta</option>
                </select>
              )}
            </div>
          )}
          {nodes.some((n) => n.strokes.length) && <StrokeDetails nodes={nodes} />}
        </>
      )}

      {!types.has('SECTION') && <Effects nodes={nodes} pop={pop} setPop={setPop} />}

      <LayoutGridsSection nodes={nodes} />

      <Section title="Exportar">
        <ExportRow scale={scale} setScale={setScale} fmt={fmt} setFmt={setFmt} label={one ? `Exportar ${one.name}` : `Exportar ${nodes.length} camadas`} onClick={() => onExport(ed.topSelection(), scale, fmt)} />
      </Section>
    </aside>
  );
}

