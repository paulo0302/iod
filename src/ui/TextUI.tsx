// The Text section of the properties panel: font, size, spacing, alignment, decoration,
// case, lists and truncation. While characters are selected in the edited text, the
// character settings apply to them only.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './icons';
import { IodNode, ListType, TextAlign, TextAlignV, TextCase, TextDecoration } from '../doc/types';
import { familyCss } from '../render/text';
import { styleById } from '../editor/styles';
import { HexInput, Num, common } from './fields';
import { loadFonts, useFonts } from './fonts';
import { useEditor } from './hooks';
import { Popover } from './Popover';
import { StyleRow, WEIGHTS } from './StylesUI';

function FontPicker({ value, onPick }: { value: string | null; onPick: (f: string) => void }) {
  const fonts = useFonts();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const found = fonts.filter((f) => f.toLowerCase().includes(q.trim().toLowerCase()));
  useEffect(() => setAt(Math.max(0, found.indexOf(value ?? ''))), [anchor]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at, anchor]);
  const pick = (f: string | undefined) => {
    if (!f) return;
    onPick(f);
    setAnchor(null);
    setQ('');
  };
  return (
    <>
      <button
        className="font-btn"
        aria-haspopup="listbox"
        aria-expanded={!!anchor}
        title="Fonte"
        style={value ? { fontFamily: familyCss(value) } : undefined}
        onClick={(e) => {
          // The system list needs a click (user activation) to be read.
          void loadFonts();
          setAnchor(anchor ? null : e.currentTarget);
        }}
      >
        <span>{value ?? 'Misto'}</span>
        <span className="muted">▾</span>
      </button>
      {anchor && (
        <Popover anchor={anchor} title="Fontes" onClose={() => setAnchor(null)} width={260}>
          <div
            className="font-pop"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') (e.preventDefault(), setAt((i) => Math.min(found.length - 1, i + 1)));
              else if (e.key === 'ArrowUp') (e.preventDefault(), setAt((i) => Math.max(0, i - 1)));
              else if (e.key === 'Enter') (e.preventDefault(), pick(found[at]));
            }}
          >
            <input
              autoFocus
              className="font-search"
              placeholder={`Buscar entre ${fonts.length} fontes…`}
              aria-label="Buscar fonte"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setAt(0);
              }}
            />
            <ul className="font-list" role="listbox" aria-label="Fontes" ref={list}>
              {found.map((f, i) => (
                <li key={f} role="option" aria-selected={i === at} className={(i === at ? 'on' : '') + (f === value ? ' cur' : '')} style={{ fontFamily: familyCss(f) }} onPointerMove={() => i !== at && setAt(i)} onClick={() => pick(f)}>
                  {f}
                </li>
              ))}
              {!found.length && <li className="muted">Nenhuma fonte encontrada</li>}
            </ul>
          </div>
        </Popover>
      )}
    </>
  );
}

const ALIGN: [TextAlign, ReactNode, string][] = [
  ['LEFT', <Icon.textLeft />, 'Alinhar à esquerda'],
  ['CENTER', <Icon.textCenter />, 'Centralizar'],
  ['RIGHT', <Icon.textRight />, 'Alinhar à direita'],
  ['JUSTIFIED', <Icon.textJustify />, 'Justificar'],
];
const ALIGN_V: [TextAlignV, ReactNode, string][] = [
  ['TOP', <Icon.alignTop />, 'Alinhar ao topo'],
  ['CENTER', <Icon.alignVC />, 'Centralizar na vertical'],
  ['BOTTOM', <Icon.alignBottom />, 'Alinhar à base'],
];
const DECOR: [TextDecoration, string, string][] = [
  ['NONE', '—', 'Sem decoração'],
  ['UNDERLINE', 'U', 'Sublinhado (Ctrl+U)'],
  ['STRIKETHROUGH', 'S', 'Tachado (Ctrl+Shift+X)'],
];
const CASES: [TextCase, string, string][] = [
  ['ORIGINAL', '—', 'Como foi digitado'],
  ['UPPER', 'AA', 'MAIÚSCULAS'],
  ['LOWER', 'aa', 'minúsculas'],
  ['TITLE', 'Aa', 'Iniciais Maiúsculas'],
];
const LISTS: [ListType, string, string][] = [
  ['NONE', '—', 'Sem lista'],
  ['BULLET', '•', 'Lista com marcadores (Ctrl+Shift+8)'],
  ['NUMBER', '1.', 'Lista numerada (Ctrl+Shift+7)'],
];

function Seg<T extends string>({ label, items, value, onPick }: { label: string; items: [T, ReactNode, string][]; value: T | null; onPick: (v: T) => void }) {
  return (
    <div className="seg icons" role="group" aria-label={label}>
      {items.map(([v, glyph, title]) => (
        <button key={v} className={value === v ? 'on' : ''} title={title} aria-label={title} aria-pressed={value === v} onClick={() => onPick(v)}>
          {glyph}
        </button>
      ))}
    </div>
  );
}

export function TextSection({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const [more, setMore] = useState(false);
  const range = ed.textRange();
  const v = <K extends Parameters<typeof ed.textStyleValue>[0]>(k: K) => ed.textStyleValue(k);
  const setChar = (patch: Parameters<typeof ed.setTextStyle>[0], key?: string) => ed.setTextStyle(patch, key);
  const setNode = (patch: Partial<IodNode>, key?: string) => ed.updateSelection(() => patch, key);
  const num = (k: keyof IodNode) => common(nodes, (n) => n[k] as number);
  const styled = !range && !!styleById(ed.store, common(nodes, (n) => n.textStyle) ?? '');
  const weight = v('fontWeight');
  const fixed = nodes.every((n) => n.textAutoResize === 'NONE');
  const color = range ? v('color') : null;
  return (
    <>
      {range && <div className="text-range-note">Editando {range.b - range.a} caractere{range.b - range.a === 1 ? '' : 's'} selecionado{range.b - range.a === 1 ? '' : 's'}</div>}
      {styled ? (
        <StyleRow slot="text" nodes={nodes} />
      ) : (
        <>
          <FontPicker value={v('fontFamily')} onPick={(f) => setChar({ fontFamily: f })} />
          <div className="grid2">
            <select aria-label="Peso" value={weight ?? ''} onChange={(e) => setChar({ fontWeight: +e.target.value })}>
              {weight == null && <option value="">Misto</option>}
              {WEIGHTS.map(([w, l]) => (
                <option key={w} value={w}>
                  {l}
                </option>
              ))}
            </select>
            <Num label="Aa" title="Tamanho da fonte" value={v('fontSize')} min={1} max={2000} onCommit={(x, live) => setChar({ fontSize: x }, live ? 'fs' : undefined)} />
          </div>
        </>
      )}
      <div className="grid2">
        <Num label="↕" title="Altura da linha" value={num('lineHeight')} scale={100} suffix="%" min={0.5} max={5} onCommit={(x, live) => setNode({ lineHeight: x }, live ? 'lh' : undefined)} />
        <Num label="|A|" title="Espaçamento entre letras" value={v('letterSpacing')} min={-100} max={500} step={0.1} onCommit={(x, live) => setChar({ letterSpacing: x }, live ? 'ls' : undefined)} />
        <Num label="¶" title="Espaço entre parágrafos" value={num('paragraphSpacing')} min={0} max={1000} onCommit={(x, live) => setNode({ paragraphSpacing: x }, live ? 'ps' : undefined)} />
        <button className={'btn sides-btn' + (v('italic') ? ' on' : '')} aria-pressed={v('italic') === true} title="Itálico (Ctrl+I)" onClick={() => setChar({ italic: v('italic') !== true })}>
          <i>Itálico</i>
        </button>
      </div>
      <div className="text-row">
        <Seg label="Alinhamento horizontal" items={ALIGN} value={common(nodes, (n) => n.textAlign)} onPick={(a) => setNode({ textAlign: a })} />
        {fixed && <Seg label="Alinhamento vertical" items={ALIGN_V} value={common(nodes, (n) => n.textAlignVertical)} onPick={(a) => setNode({ textAlignVertical: a })} />}
      </div>
      {range && (
        <div className="pp-row">
          <span className="muted">Cor do trecho</span>
          <HexInput value={color || '#000000'} onCommit={(c) => setChar({ color: c, colorOpacity: 1 })} />
          {color && (
            <button className="link-btn" onClick={() => setChar({ color: '' })}>
              Usar a do texto
            </button>
          )}
        </div>
      )}
      <button className="link-btn" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? 'Menos opções de texto' : 'Mais opções de texto'}
      </button>
      {more && (
        <div className="text-more">
          <label>
            <span>Decoração</span>
            <Seg label="Decoração" items={DECOR} value={v('textDecoration')} onPick={(d) => setChar({ textDecoration: d })} />
          </label>
          <label>
            <span>Maiúsculas</span>
            <Seg label="Maiúsculas e minúsculas" items={CASES} value={v('textCase')} onPick={(c) => setChar({ textCase: c })} />
          </label>
          <label>
            <span>Lista</span>
            <Seg label="Lista" items={LISTS} value={v('listType')} onPick={(l) => setChar({ listType: l })} />
          </label>
          <label className="check">
            <input type="checkbox" checked={common(nodes, (n) => n.textTruncate) ?? false} onChange={(e) => setNode({ textTruncate: e.target.checked })} />
            Truncar com "…" quando não couber
          </label>
          {common(nodes, (n) => n.textTruncate) && (
            <Num label="#" title="Máximo de linhas (0 = as que couberem)" value={num('maxLines')} min={0} max={1000} onCommit={(x) => setNode({ maxLines: Math.round(x) })} />
          )}
        </div>
      )}
    </>
  );
}
