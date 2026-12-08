import { familyCss } from '../render/text';
import { loadFonts, useFonts } from './fonts';
import { useEffect, useState } from 'react';
import { Effect, EffectType, IodNode, Style, StyleType, defaultEffect, isShadow, solid } from '../doc/types';
import { SLOT_KEY, SLOT_TYPE, StyleSlot, slotApplies, styleById } from '../editor/styles';
import { libraryName } from '../editor/library';
import { HexInput, Num, common } from './fields';
import { useEditor } from './hooks';
import { Icon } from './icons';
import { PaintPopover, swatchCss } from './PaintPopover';
import { Popover } from './Popover';

const TYPE_TITLE: Record<StyleType, string> = { PAINT: 'Estilos de cor', TEXT: 'Estilos de texto', EFFECT: 'Estilos de efeito' };
export const WEIGHTS: [number, string][] = [
  [300, 'Light'],
  [400, 'Regular'],
  [500, 'Medium'],
  [600, 'Semibold'],
  [700, 'Bold'],
  [800, 'Extrabold'],
];
export const EFFECT_NAME: Record<EffectType, string> = {
  DROP_SHADOW: 'Sombra projetada',
  INNER_SHADOW: 'Sombra interna',
  LAYER_BLUR: 'Desfoque da camada',
  BACKGROUND_BLUR: 'Desfoque do fundo',
};

/** "Cores/Marca/Primária" → group "Cores/Marca", leaf "Primária". */
const splitName = (name: string) => {
  const i = name.lastIndexOf('/');
  return i < 0 ? { group: '', leaf: name } : { group: name.slice(0, i).trim(), leaf: name.slice(i + 1).trim() };
};

/** Styles sorted by group, with each group's header before its first style. */
function grouped(list: Style[]) {
  return [...list]
    .map((s) => ({ s, ...splitName(s.name) }))
    .sort((a, b) => a.group.localeCompare(b.group) || 0)
    .map((x, i, all) => ({ ...x, header: x.group && (i === 0 || all[i - 1].group !== x.group) ? x.group : '' }));
}

/** The file's own styles first, then each library's, under the library's name. */
function bySource(list: Style[]): { lib: string; list: Style[] }[] {
  const libs = [...new Set(list.map((s) => s.lib))].sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0));
  return libs.map((lib) => ({ lib, list: list.filter((s) => s.lib === lib) }));
}

/** A small picture of what a style sets. */
export function StylePreview({ style }: { style: Style }) {
  const ed = useEditor();
  if (style.type === 'PAINT') return <span className="swatch sm" style={{ background: style.paints[0] ? swatchCss(style.paints[0], ed.store.doc.images) : 'transparent' }} />;
  if (style.type === 'TEXT')
    return (
      <span className="style-ag" style={{ fontFamily: familyCss(style.font.fontFamily), fontWeight: style.font.fontWeight }}>
        Ag
      </span>
    );
  return (
    <span className="style-fx">
      <Icon.effect />
    </span>
  );
}

const describe = (s: Style) =>
  s.type === 'TEXT' ? `${s.font.fontSize} · ${WEIGHTS.find((w) => w[0] === s.font.fontWeight)?.[1] ?? s.font.fontWeight}` : s.type === 'EFFECT' ? s.effects.map((e) => EFFECT_NAME[e.type]).join(', ') : '';

/** A list of styles to pick from, with a way to save the current values as a new one. */
function StylePicker({ slot, nodes, anchor, onClose }: { slot: StyleSlot; nodes: IodNode[]; anchor: HTMLElement; onClose: () => void }) {
  const ed = useEditor();
  const [creating, setCreating] = useState(false);
  const current = common(nodes, (n) => n[SLOT_KEY[slot]]);
  const list = ed.styles(SLOT_TYPE[slot]);
  return (
    <Popover anchor={anchor} title={TYPE_TITLE[SLOT_TYPE[slot]]} onClose={onClose}>
      <div className="style-list">
        {!list.length && <p className="muted pp-pad">Nenhum estilo ainda.</p>}
        {bySource(list).map(({ lib, list: part }) => (
          <div key={lib || 'local'}>
            {(lib || bySource(list).length > 1) && <div className="style-source">{lib ? libraryName(ed.store, lib) : 'Este arquivo'}</div>}
            {grouped(part).map(({ s, leaf, header }) => (
              <div key={s.id}>
                {header && <div className="style-group">{header}</div>}
                <button
                  className={'style-item' + (current === s.id ? ' on' : '')}
                  onClick={() => {
                    ed.applyStyle(slot, s.id);
                    onClose();
                  }}
                >
                  <StylePreview style={s} />
                  <span className="nm">{leaf}</span>
                  <span className="muted">{describe(s)}</span>
                </button>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="pp-pad">
        {creating ? (
          <input
            className="text-field"
            autoFocus
            placeholder="Nome (use / para agrupar)"
            aria-label="Nome do novo estilo"
            onKeyDown={(e) => {
              e.stopPropagation();
              const v = (e.target as HTMLInputElement).value;
              if (e.key === 'Enter' && v.trim()) {
                ed.createStyleFromSelection(slot, v);
                onClose();
              }
              if (e.key === 'Escape') setCreating(false);
            }}
          />
        ) : (
          <button className="wide full" onClick={() => setCreating(true)}>
            Criar estilo com os valores atuais
          </button>
        )}
      </div>
    </Popover>
  );
}

/** The styles button in a section header. */
export function StyleButton({ slot, nodes }: { slot: StyleSlot; nodes: IodNode[] }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!nodes.every((n) => slotApplies(n, slot))) return null;
  return (
    <>
      <button className={'icon-btn' + (anchor ? ' on' : '')} title="Estilos" aria-label="Estilos" aria-expanded={!!anchor} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
        <Icon.styles />
      </button>
      {anchor && <StylePicker slot={slot} nodes={nodes} anchor={anchor} onClose={() => setAnchor(null)} />}
    </>
  );
}

/** The style a selection follows in one slot, shown in place of its own values; null when it follows none. */
export function StyleRow({ slot, nodes }: { slot: StyleSlot; nodes: IodNode[] }) {
  const ed = useEditor();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const id = common(nodes, (n) => n[SLOT_KEY[slot]]);
  const st = id ? styleById(ed.store, id) : undefined;
  if (!st) return null;
  return (
    <div className="style-row">
      <button className="style-item" title="Trocar estilo" onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
        <StylePreview style={st} />
        <span className="nm">{st.name}</span>
      </button>
      <button className="icon-btn" title="Desanexar estilo" aria-label="Desanexar estilo" onClick={() => ed.detachStyle(slot)}>
        <Icon.detach />
      </button>
      {anchor && <StylePicker slot={slot} nodes={nodes} anchor={anchor} onClose={() => setAnchor(null)} />}
    </div>
  );
}

/** Text style values. */
function TextStyleEditor({ st, anchor, onClose }: { st: Style; anchor: HTMLElement; onClose: () => void }) {
  const ed = useEditor();
  const set = (patch: Partial<Style['font']>, key?: string) => ed.updateStyle(st.id, { font: { ...st.font, ...patch } }, key);
  const fonts = useFonts();
  useEffect(() => void loadFonts(), []);
  return (
    <Popover anchor={anchor} title={st.name} onClose={onClose}>
      <div className="pp-pad col">
        <select aria-label="Fonte" value={st.font.fontFamily} onChange={(e) => set({ fontFamily: e.target.value })}>
          {[...new Set([st.font.fontFamily, ...fonts])].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        <div className="grid2">
          <select aria-label="Peso" value={st.font.fontWeight} onChange={(e) => set({ fontWeight: +e.target.value })}>
            {WEIGHTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <Num label="Aa" title="Tamanho da fonte" value={st.font.fontSize} min={1} max={2000} onCommit={(v, live) => set({ fontSize: v }, live ? 'st-fs' : undefined)} />
          <Num label="↕" title="Altura da linha" value={st.font.lineHeight} scale={100} suffix="%" min={0.5} max={5} onCommit={(v, live) => set({ lineHeight: v }, live ? 'st-lh' : undefined)} />
        </div>
      </div>
    </Popover>
  );
}

/** Effect style values: each effect's type, offset, blur, spread and colour. */
function EffectStyleEditor({ st, anchor, onClose }: { st: Style; anchor: HTMLElement; onClose: () => void }) {
  const ed = useEditor();
  const write = (effects: Effect[], key?: string) => ed.updateStyle(st.id, { effects }, key);
  const setAt = (i: number, patch: Partial<Effect>, key?: string) => write(st.effects.map((e, j) => (j === i ? { ...e, ...patch } : e)), key);
  return (
    <Popover anchor={anchor} title={st.name} onClose={onClose} width={268}>
      <div className="pp-pad col">
        {st.effects.map((e, i) => (
          <div className="fx-block" key={i}>
            <div className="paint">
              <select className="grow" aria-label="Tipo de efeito" value={e.type} onChange={(ev) => setAt(i, { type: ev.target.value as EffectType })}>
                {(Object.keys(EFFECT_NAME) as EffectType[]).map((t) => (
                  <option key={t} value={t}>
                    {EFFECT_NAME[t]}
                  </option>
                ))}
              </select>
              <button className="icon-btn" aria-label="Remover efeito" onClick={() => write(st.effects.filter((_, j) => j !== i))}>
                <Icon.minus />
              </button>
            </div>
            <div className="grid2">
              {isShadow(e) && (
                <>
                  <Num label="X" title="Deslocamento X" value={e.x} onCommit={(v, live) => setAt(i, { x: v }, live ? 'st-fx' : undefined)} />
                  <Num label="Y" title="Deslocamento Y" value={e.y} onCommit={(v, live) => setAt(i, { y: v }, live ? 'st-fx' : undefined)} />
                </>
              )}
              <Num label={<Icon.effect />} title="Desfoque" value={e.blur} min={0} max={1000} onCommit={(v, live) => setAt(i, { blur: v }, live ? 'st-fx' : undefined)} />
              {e.type === 'DROP_SHADOW' && <Num label="↔" title="Expansão (spread)" value={e.spread} onCommit={(v, live) => setAt(i, { spread: v }, live ? 'st-fx' : undefined)} />}
            </div>
            {isShadow(e) && (
              <div className="pp-row">
                <HexInput value={e.color} onCommit={(c) => setAt(i, { color: c })} />
                <Num label="" title="Opacidade da sombra" value={e.opacity} scale={100} suffix="%" min={0} max={1} onCommit={(v) => setAt(i, { opacity: v })} />
              </div>
            )}
          </div>
        ))}
        <button className="wide full" onClick={() => write([...st.effects, defaultEffect('DROP_SHADOW')])}>
          Adicionar efeito
        </button>
      </div>
    </Popover>
  );
}

/** The file's styles, shown when nothing is selected: add, rename, edit, delete. */
export function LocalStyles() {
  const ed = useEditor();
  const [open, setOpen] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const st = open ? styleById(ed.store, open.id) : undefined;
  return (
    <>
      {(['PAINT', 'TEXT', 'EFFECT'] as StyleType[]).map((type) => (
        <section className="rp-section" key={type}>
          <header className="rp-head">
            <span>{TYPE_TITLE[type]}</span>
            <button
              className="icon-btn"
              title="Criar estilo"
              aria-label={`Criar ${TYPE_TITLE[type].toLowerCase().replace('estilos', 'estilo')}`}
              onClick={(e) => {
                const id = ed.addStyle(type);
                setOpen({ id, anchor: e.currentTarget });
              }}
            >
              <Icon.plus />
            </button>
          </header>
          {grouped(ed.styles(type).filter((x) => !x.lib)).map(({ s, leaf, header }) => (
            <div key={s.id}>
              {header && <div className="style-group">{header}</div>}
              <div className="style-row">
                {renaming === s.id ? (
                  <input
                    className="text-field"
                    autoFocus
                    aria-label="Nome do estilo"
                    defaultValue={s.name}
                    onBlur={(e) => {
                      if (e.target.value.trim()) ed.updateStyle(s.id, { name: e.target.value.trim() });
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                  />
                ) : (
                  <button
                    className={'style-item' + (open?.id === s.id ? ' on' : '')}
                    title="Clique para editar; duplo clique para renomear"
                    onClick={(e) => setOpen(open?.id === s.id ? null : { id: s.id, anchor: e.currentTarget })}
                    onDoubleClick={() => {
                      setOpen(null);
                      setRenaming(s.id);
                    }}
                  >
                    <StylePreview style={s} />
                    <span className="nm">{leaf}</span>
                    <span className="muted">{describe(s)}</span>
                  </button>
                )}
                <button
                  className="icon-btn"
                  aria-label={`Excluir estilo ${s.name}`}
                  onClick={() => {
                    if (open?.id === s.id) setOpen(null);
                    ed.deleteStyle(s.id);
                  }}
                >
                  <Icon.minus />
                </button>
              </div>
            </div>
          ))}
        </section>
      ))}
      {open && st?.type === 'PAINT' && (
        <PaintPopover
          anchor={open.anchor}
          paint={st.paints[0] ?? solid('#d9d9d9')}
          images={ed.store.doc.images}
          onChange={(p) => ed.updateStyle(st.id, { paints: [p, ...st.paints.slice(1)] }, 'st-paint-' + st.id)}
          onClose={() => setOpen(null)}
        />
      )}
      {open && st?.type === 'TEXT' && <TextStyleEditor st={st} anchor={open.anchor} onClose={() => setOpen(null)} />}
      {open && st?.type === 'EFFECT' && <EffectStyleEditor st={st} anchor={open.anchor} onClose={() => setOpen(null)} />}
    </>
  );
}
