import { useEffect, useRef, useState } from 'react';
import { Paint, isBoard, kindLabel } from '../doc/types';
import { CssWriter, Unit, cssColor } from '../editor/devcode';
import { isAutoLayout } from '../editor/layout';
import { NativeLang, nativeCode } from '../editor/nativecode';
import { styleById } from '../editor/styles';
import { findVar, resolveVar } from '../editor/variables';
import { ExportFormat } from '../fileio';
import { ExportRow, Section, r2 } from './fields';
import { useEditor } from './hooks';
import { Icon } from './icons';

/** Copies text and remembers which control did, for a short "Copiado". */
function useCopy(): [string | null, (text: string, key: string) => void] {
  const [done, setDone] = useState<string | null>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = (text: string, key: string) => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setDone(key);
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setDone(null), 1200);
      })
      .catch(() => setDone(null));
  };
  return [done, copy];
}

/** One inspected value: a click copies it. */
function Value({ label, value, copied, onCopy, swatch, note }: { label: string; value: string; copied: boolean; onCopy: () => void; swatch?: string; note?: string }) {
  return (
    <button className="dev-row" title={`Copiar ${value}`} onClick={onCopy}>
      <span className="muted">{label}</span>
      <span className="dev-val">
        {swatch && <span className="swatch sm" style={{ background: swatch }} />}
        <span className="dev-text">{copied ? 'Copiado' : value}</span>
      </span>
      {note && <span className="dev-note">{note}</span>}
    </button>
  );
}

const ALIGN: Record<string, string> = { MIN: 'início', CENTER: 'centro', MAX: 'fim' };
const PAINT_KIND: Record<Paint['type'], string> = { SOLID: 'Sólida', GRADIENT_LINEAR: 'Gradiente linear', GRADIENT_RADIAL: 'Gradiente radial', IMAGE: 'Imagem' };

/** Dev Mode's right panel: what the selection is, as values and code. */
export function DevPanel({ onExport }: { onExport: (ids: string[], scale: number, fmt: ExportFormat) => void }) {
  const ed = useEditor();
  const nodes = ed.selectedNodes();
  const [unit, setUnit] = useState<Unit>('px');
  const [lang, setLang] = useState<'css' | NativeLang>(() => (localStorage.getItem('iod.devLang') as 'css' | NativeLang | null) ?? 'css');
  const [scale, setScale] = useState(1);
  const [fmt, setFmt] = useState<ExportFormat>('png');
  const [copied, copy] = useCopy();
  const s = ed.store;

  if (!nodes.length) {
    const ready = ed.readyScreens();
    return (
      <>
        <div className="rp-title">
          <strong>Dev Mode</strong>
          <span className="muted">Shift+D sai</span>
        </div>
        <Section title="Inspecionar">
          <span className="muted">Clique numa camada para ver medidas, cores, tipografia e o código CSS. Com uma camada selecionada, passe o mouse sobre outra para medir a distância entre elas.</span>
        </Section>
        <Section title="Prontos para desenvolvimento">
          {!ready.length && <span className="muted">Nenhuma tela marcada. Selecione um frame da página e marque “Pronto para desenvolvimento”.</span>}
          {ready.map((n) => (
            <button
              key={n.id}
              className="dev-ready-item"
              onClick={() => {
                ed.select([n.id]);
                ed.zoomToSelection();
              }}
            >
              <span className="dev-ready-dot" aria-hidden="true" />
              {n.name}
            </button>
          ))}
        </Section>
      </>
    );
  }
  if (nodes.length > 1)
    return (
      <>
        <div className="rp-title">
          <strong>{nodes.length} selecionados</strong>
        </div>
        <Section title="Inspecionar">
          <span className="muted">Selecione uma única camada para inspecionar.</span>
        </Section>
      </>
    );

  const n = nodes[0];
  const parent = s.get(n.parent);
  const isScreen = n.type === 'SECTION' || (n.type === 'FRAME' && isBoard(parent));
  const main = n.componentId ? s.get(n.componentId) : undefined;
  const w = new CssWriter(s, unit);
  const css = w.text(n.id);
  const vars = w.variables(n.id, (vid, nid) => resolveVar(s, vid, nid));
  const varName = (key: string) => {
    const id = n.varBindings[key];
    return id ? findVar(s, id)?.v.name : undefined;
  };
  const row = (label: string, value: string, key: string, extra?: { swatch?: string; note?: string }) => (
    <Value key={key} label={label} value={value} copied={copied === key} onCopy={() => copy(value, key)} {...extra} />
  );
  const len = (v: number) => w.len(v);
  const paints = (list: Paint[], key: 'fill' | 'stroke', styleId: string) =>
    list
      .filter((p) => p.visible)
      .map((p, i) => {
        const note = varName(key) ?? styleById(s, styleId)?.name;
        if (p.type === 'SOLID') return row(PAINT_KIND.SOLID, cssColor(p.color, p.opacity), `${key}${i}`, { swatch: cssColor(p.color, p.opacity), note });
        if (p.type === 'IMAGE') return row(PAINT_KIND.IMAGE, { FILL: 'preencher', FIT: 'ajustar', CROP: 'recortar', TILE: 'repetir' }[p.scaleMode ?? 'FILL'], `${key}${i}`, { note });
        const stops = (p.stops ?? []).map((st) => `${cssColor(st.color, st.opacity * p.opacity)} ${Math.round(st.pos * 100)}%`).join(', ');
        return row(PAINT_KIND[p.type], stops, `${key}${i}`, { swatch: `linear-gradient(90deg, ${(p.stops ?? []).map((st) => cssColor(st.color, st.opacity)).join(', ')})`, note });
      });
  const fills = n.type === 'GROUP' ? [] : paints(n.fills, 'fill', n.fillStyle);
  const strokes = n.strokeWeight > 0 ? paints(n.strokes, 'stroke', n.strokeStyle) : [];
  const effects = n.effects.filter((e) => e.visible);
  const EFFECT: Record<string, string> = { DROP_SHADOW: 'Sombra', INNER_SHADOW: 'Sombra interna', LAYER_BLUR: 'Desfoque', BACKGROUND_BLUR: 'Desfoque do fundo' };

  return (
    <>
      <div className="rp-title">
        <strong>{kindLabel(n)}</strong>
        <span className="muted">{n.name}</span>
      </div>
      {isScreen && (
        <label className="check dev-ready-toggle">
          <input type="checkbox" checked={n.devReady} onChange={(e) => ed.setDevReady(n.id, e.target.checked)} />
          Pronto para desenvolvimento
        </label>
      )}
      {main && (
        <Section title="Componente">
          <button className="dev-row" disabled={!ed.pageOf(main.id)} onClick={() => ed.select([main.id])} title={ed.pageOf(main.id) ? 'Selecionar o componente principal' : 'Componente de uma biblioteca'}>
            <span className="muted">Instância de</span>
            <span className="dev-val">
              <Icon.component />
              <span className="dev-text">{main.name}</span>
            </span>
          </button>
        </Section>
      )}
      <Section title="Medidas">
        <div className="dev-grid">
          {row('Largura', len(n.w), 'w', { note: varName('w') })}
          {row('Altura', len(n.h), 'h', { note: varName('h') })}
          {!isBoard(parent) && row('X', len(n.x), 'x', { note: `em ${parent?.name}` })}
          {!isBoard(parent) && row('Y', len(n.y), 'y')}
          {n.rotation ? row('Rotação', `${r2(n.rotation)}°`, 'rot') : null}
          {n.cornerRadius > 0 && (n.type === 'RECTANGLE' || n.type === 'FRAME') ? row('Raio', len(n.cornerRadius), 'radius', { note: varName('cornerRadius') }) : null}
          {n.opacity < 1 ? row('Opacidade', `${Math.round(n.opacity * 100)}%`, 'opacity') : null}
        </div>
      </Section>
      {isAutoLayout(n) && (
        <Section title="Layout automático">
          <div className="dev-grid">
            {row('Direção', n.layoutMode === 'GRID' ? 'grade' : n.layoutMode === 'HORIZONTAL' ? (n.layoutWrap ? 'horizontal, quebrando linhas' : 'horizontal') : 'vertical', 'dir')}
            {n.layoutMode === 'GRID' && row('Grade', `${Math.max(1, n.gridColumns.length)} colunas × ${Math.max(1, n.gridRows.length)} linhas`, 'gridsize')}
            {row(n.layoutMode === 'GRID' ? 'Espaço entre colunas' : 'Espaço', n.spaceBetween && n.layoutMode !== 'GRID' ? 'automático' : len(n.itemSpacing), 'gap', { note: varName('itemSpacing') })}
            {(n.layoutMode === 'GRID' || n.layoutWrap) && row(n.layoutMode === 'GRID' ? 'Espaço entre linhas' : 'Espaço entre linhas quebradas', n.counterSpaceBetween && n.layoutMode !== 'GRID' ? 'automático' : len(n.counterSpacing), 'rowgap')}
            {row('Margens', [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft].map(len).join(' '), 'pad')}
            {n.layoutMode !== 'GRID' && row('Alinhamento', `${ALIGN[n.primaryAlign]} · ${n.counterAlign === 'BASELINE' ? 'linha de base' : ALIGN[n.counterAlign]}`, 'align')}
            {n.strokesIncluded && row('Contornos', 'incluídos no layout', 'strokes')}
            {n.reverseZ && row('Empilhamento', 'primeiro item por cima', 'z')}
          </div>
        </Section>
      )}
      {n.type === 'TEXT' && (
        <Section title="Tipografia">
          <div className="dev-grid">
            {row('Fonte', n.fontFamily, 'font', { note: styleById(s, n.textStyle)?.name })}
            {row('Tamanho', len(n.fontSize), 'fsize', { note: varName('fontSize') })}
            {row('Peso', String(n.fontWeight), 'fweight')}
            {row('Altura da linha', `${len(n.lineHeight * n.fontSize)} (${Math.round(n.lineHeight * 100)}%)`, 'lh')}
            {n.textAlign !== 'LEFT' ? row('Alinhamento', n.textAlign === 'CENTER' ? 'centro' : 'direita', 'talign') : null}
          </div>
          <button className="dev-copytext" title="Copiar o texto" onClick={() => copy(n.text, 'text')}>
            {copied === 'text' ? 'Texto copiado' : n.text || '(vazio)'}
          </button>
        </Section>
      )}
      {(fills.length > 0 || strokes.length > 0) && (
        <Section title="Cores">
          {fills.length > 0 && <span className="dev-sub">{n.type === 'TEXT' ? 'Texto' : 'Preenchimento'}</span>}
          {fills}
          {strokes.length > 0 && <span className="dev-sub">Contorno · {len(n.strokeWeight)}</span>}
          {strokes}
        </Section>
      )}
      {effects.length > 0 && (
        <Section title="Efeitos">
          {effects.map((e, i) =>
            row(EFFECT[e.type], e.type === 'LAYER_BLUR' || e.type === 'BACKGROUND_BLUR' ? len(e.blur) : `${len(e.x)} ${len(e.y)} ${len(e.blur)} ${len(e.spread)} ${cssColor(e.color, e.opacity)}`, `fx${i}`, {
              swatch: e.type.endsWith('SHADOW') ? cssColor(e.color, e.opacity) : undefined,
              note: i === 0 ? styleById(s, n.effectStyle)?.name : undefined,
            }),
          )}
        </Section>
      )}
      <Section
        title="Código"
        action={
          <span className="dev-code-opts">
            <select
              className="dev-unit"
              aria-label="Linguagem"
              value={lang}
              onChange={(e) => {
                const v = e.target.value as 'css' | NativeLang;
                setLang(v);
                localStorage.setItem('iod.devLang', v);
              }}
            >
              <option value="css">CSS</option>
              <option value="swiftui">SwiftUI</option>
              <option value="compose">Compose</option>
            </select>
            {lang === 'css' && (
              <select className="dev-unit" aria-label="Unidade" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
                <option value="px">px</option>
                <option value="rem">rem</option>
              </select>
            )}
          </span>
        }
      >
        {lang !== 'css' ? (
          <div className="dev-code">
            <button className="dev-copy" onClick={() => copy(nativeCode(s, n.id, lang), 'native')}>
              {copied === 'native' ? 'Copiado' : 'Copiar código'}
            </button>
            <pre aria-label={lang === 'swiftui' ? 'Código SwiftUI' : 'Código Jetpack Compose'}>
              <code>{nativeCode(s, n.id, lang)}</code>
            </pre>
          </div>
        ) : (
        <div className="dev-code">
          <button className="dev-copy" onClick={() => copy(vars ? `${vars}\n\n${css}` : css, 'css')}>
            {copied === 'css' ? 'Copiado' : 'Copiar CSS'}
          </button>
          <pre aria-label="Código CSS">
            {vars && (
              <>
                <code className="dev-vars">{vars}</code>
                {'\n\n'}
              </>
            )}
            <code>{css}</code>
          </pre>
        </div>
        )}
      </Section>
      <Section title="Exportar">
        <ExportRow scale={scale} setScale={setScale} fmt={fmt} setFmt={setFmt} label={`Exportar ${n.name}`} onClick={() => onExport([n.id], scale, fmt)} />
      </Section>
    </>
  );
}
