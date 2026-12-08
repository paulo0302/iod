// Dev Mode: a layer described as CSS. Each line keeps the value it shows and,
// where the design ties it to one, the variable or style behind it.
import { DocStore } from '../doc/store';
import { BLEND_CSS, isBoard, Effect, FONT_STACK, GridTrack, IodNode, Paint, flexTrack } from '../doc/types';
import { radialRadius } from '../render/paint';
import { isAutoLayout } from './layout';
import { styleById } from './styles';
import { findVar } from './variables';

export type Unit = 'px' | 'rem';
export interface CssLine {
  prop: string;
  value: string;
  /** Shown after the line: a style name, a note. */
  note?: string;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** A CSS custom property name from a variable name: "Cores/Primária" → "cores-primaria". */
export function cssVarName(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'var'
  );
}

/** #rrggbb, or rgba() when not fully opaque. */
export function cssColor(hex: string, opacity: number): string {
  if (opacity >= 1) return hex.toLowerCase();
  const r = parseInt(hex.slice(1, 3), 16),
    g = parseInt(hex.slice(3, 5), 16),
    b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${r2(opacity)})`;
}

export class CssWriter {
  constructor(
    readonly store: DocStore,
    readonly unit: Unit = 'px',
  ) {}

  len(v: number): string {
    if (v === 0) return '0';
    return this.unit === 'rem' ? `${r4(v / 16)}rem` : `${r2(v)}px`;
  }

  /** A value, wrapped in var() when the property follows a variable. */
  private bound(n: IodNode, key: string, value: string): string {
    const id = n.varBindings[key];
    const f = id ? findVar(this.store, id) : null;
    return f ? `var(--${cssVarName(f.v.name)}, ${value})` : value;
  }

  private paint(n: IodNode, p: Paint, key: string, solidAsLayer: boolean): string {
    switch (p.type) {
      case 'SOLID': {
        const c = this.bound(n, key, cssColor(p.color, p.opacity));
        return solidAsLayer ? `linear-gradient(${c}, ${c})` : c;
      }
      case 'GRADIENT_LINEAR':
        return this.linear(n, p);
      case 'GRADIENT_RADIAL': {
        const h = p.handles ?? [0.5, 0.5, 1, 0.5];
        const rr = radialRadius(h);
        return `radial-gradient(${this.len(rr * n.w)} ${this.len(rr * n.h)} at ${r2(h[0] * 100)}% ${r2(h[1] * 100)}%, ${this.stops(p, (t) => t * 100)})`;
      }
      case 'IMAGE':
        if (p.scaleMode === 'TILE') return `url(${cssVarName(n.name)}.png) 0 0 / ${r2((p.tileScale ?? 1) * 100)}% repeat`;
        if (p.scaleMode === 'CROP' && p.crop) return `url(${cssVarName(n.name)}.png) ${this.len(p.crop[0] * n.w)} ${this.len(p.crop[1] * n.h)} / ${this.len(p.crop[2] * n.w)} ${this.len(p.crop[3] * n.h)} no-repeat`;
        return `url(${cssVarName(n.name)}.png) center / ${p.scaleMode === 'FIT' ? 'contain' : 'cover'} no-repeat`;
    }
  }

  private stops(p: Paint, at: (t: number) => number): string {
    return (p.stops ?? []).map((s) => `${cssColor(s.color, s.opacity * p.opacity)} ${r2(at(s.pos))}%`).join(', ');
  }

  /** The gradient between two handle points, along CSS's own gradient line. */
  private linear(n: IodNode, p: Paint): string {
    const [x1, y1, x2, y2] = p.handles ?? [0, 0.5, 1, 0.5];
    const dx = (x2 - x1) * n.w,
      dy = (y2 - y1) * n.h;
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d,
      uy = dy / d;
    const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    // CSS's line runs through the centre and just reaches the far corners.
    const L = Math.abs(n.w * ux) + Math.abs(n.h * uy) || 1;
    const s1 = (x1 * n.w - n.w / 2) * ux + (y1 * n.h - n.h / 2) * uy;
    return `linear-gradient(${r2(deg)}deg, ${this.stops(p, (t) => ((s1 + t * d + L / 2) / L) * 100)})`;
  }

  private shadow(e: Effect, inset: boolean): string {
    return `${inset ? 'inset ' : ''}${this.len(e.x)} ${this.len(e.y)} ${this.len(e.blur)} ${this.len(e.spread)} ${cssColor(e.color, e.opacity)}`;
  }

  /** The CSS for one layer. */
  lines(id: string): CssLine[] {
    const n = this.store.get(id);
    if (!n) return [];
    const out: CssLine[] = [];
    const add = (prop: string, value: string, note?: string) => out.push(note ? { prop, value, note } : { prop, value });
    const parent = this.store.get(n.parent);
    const inFlow = !!parent && isAutoLayout(parent) && !n.layoutAbsolute;
    const style = (sid: string) => styleById(this.store, sid)?.name;

    // Size and place.
    const fill = (axis: 'H' | 'V') => inFlow && (axis === 'H' ? n.sizingH : n.sizingV) === 'FILL';
    const mainH = parent?.layoutMode === 'HORIZONTAL';
    const inGrid = inFlow && parent?.layoutMode === 'GRID';
    if (n.type === 'LINE') add('width', this.bound(n, 'w', this.len(n.w)));
    else if (inGrid) {
      // A grid cell: stretch to fill it, or sit at its alignment.
      const self = { MIN: 'start', CENTER: 'center', MAX: 'end' } as const;
      if (fill('H')) add('justify-self', 'stretch');
      else {
        add('width', this.bound(n, 'w', this.len(n.w)));
        if (n.gridAlignH !== 'MIN') add('justify-self', self[n.gridAlignH]);
      }
      if (fill('V')) add('align-self', 'stretch');
      else {
        add('height', this.bound(n, 'h', this.len(n.h)));
        if (n.gridAlignV !== 'MIN') add('align-self', self[n.gridAlignV]);
      }
      if (n.gridCol != null || n.gridColSpan > 1) add('grid-column', n.gridCol != null ? `${n.gridCol + 1}${n.gridColSpan > 1 ? ` / span ${n.gridColSpan}` : ''}` : `span ${n.gridColSpan}`);
      if (n.gridRow != null || n.gridRowSpan > 1) add('grid-row', n.gridRow != null ? `${n.gridRow + 1}${n.gridRowSpan > 1 ? ` / span ${n.gridRowSpan}` : ''}` : `span ${n.gridRowSpan}`);
    } else {
      if (fill('H')) mainH ? add('flex', '1 0 0') : add('align-self', 'stretch');
      else add('width', this.bound(n, 'w', this.len(n.w)), n.sizingH === 'HUG' ? 'abraça o conteúdo' : undefined);
      if (fill('V')) !mainH ? add('flex', '1 0 0') : add('align-self', 'stretch');
      else add('height', this.bound(n, 'h', this.len(n.h)), n.sizingV === 'HUG' ? 'abraça o conteúdo' : undefined);
    }
    if (parent && !isBoard(parent) && !inFlow) {
      add('position', 'absolute');
      add('left', this.len(n.x));
      add('top', this.len(n.y));
    } else if (n.type === 'FRAME' && n.children.length && !isAutoLayout(n)) add('position', 'relative');
    if (n.minW != null) add('min-width', this.len(n.minW));
    if (n.maxW != null) add('max-width', this.len(n.maxW));
    if (n.minH != null) add('min-height', this.len(n.minH));
    if (n.maxH != null) add('max-height', this.len(n.maxH));
    if (n.rotation) add('transform', `rotate(${r2(n.rotation)}deg)`);

    // Auto layout.
    if (isAutoLayout(n)) {
      const align = { MIN: 'flex-start', CENTER: 'center', MAX: 'flex-end', BASELINE: 'baseline' } as const;
      if (n.layoutMode === 'GRID') {
        const track = (t: GridTrack) => (t.size === 'FIXED' ? this.len(t.value) : t.size === 'HUG' ? 'auto' : `${r2(t.value)}fr`);
        add('display', 'grid');
        add('grid-template-columns', (n.gridColumns.length ? n.gridColumns : [flexTrack()]).map(track).join(' '));
        add('grid-template-rows', (n.gridRows.length ? n.gridRows : [flexTrack()]).map(track).join(' '));
        if (n.counterSpacing || n.itemSpacing) add('gap', `${this.len(n.counterSpacing)} ${this.bound(n, 'itemSpacing', this.len(n.itemSpacing))}`);
      } else {
        const wrap = n.layoutMode === 'HORIZONTAL' && n.layoutWrap;
        add('display', 'flex');
        add('flex-direction', n.layoutMode === 'HORIZONTAL' ? 'row' : 'column');
        if (wrap) add('flex-wrap', 'wrap');
        add('justify-content', n.spaceBetween ? 'space-between' : align[n.primaryAlign]);
        add('align-items', align[n.layoutMode === 'VERTICAL' && n.counterAlign === 'BASELINE' ? 'MIN' : n.counterAlign]);
        if (wrap) add('align-content', n.counterSpaceBetween ? 'space-between' : align[n.counterAlign === 'BASELINE' ? 'MIN' : n.counterAlign]);
        if (wrap && (n.counterSpacing || (!n.spaceBetween && n.itemSpacing))) add('gap', `${n.counterSpaceBetween ? '0' : this.len(n.counterSpacing)} ${n.spaceBetween ? '0' : this.bound(n, 'itemSpacing', this.len(n.itemSpacing))}`);
        else if (!n.spaceBetween && n.itemSpacing) add('gap', this.bound(n, 'itemSpacing', this.len(n.itemSpacing)));
      }
      if (n.reverseZ) add('isolation', 'isolate', 'o primeiro item fica por cima: use z-index decrescente nos filhos');
      const pad = [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft];
      if (pad.some((v) => v)) {
        const anyBound = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].some((k) => n.varBindings[k]);
        if (!anyBound && pad.every((v) => v === pad[0])) add('padding', this.len(pad[0]));
        else if (!anyBound && pad[0] === pad[2] && pad[1] === pad[3]) add('padding', `${this.len(pad[0])} ${this.len(pad[1])}`);
        else add('padding', ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].map((k, i) => this.bound(n, k, this.len(pad[i]))).join(' '));
      }
    }
    if (n.type === 'FRAME' && n.clipsContent && n.children.length) add('overflow', 'hidden');

    // Look.
    if (n.opacity < 1) add('opacity', this.bound(n, 'opacity', String(r2(n.opacity))));
    const fills = n.fills.filter((f) => f.visible);
    if (n.type === 'TEXT') {
      const f = fills[fills.length - 1];
      if (f) add('color', f.type === 'SOLID' ? this.bound(n, 'fill', cssColor(f.color, f.opacity)) : this.paint(n, f, 'fill', false), style(n.fillStyle));
    } else if (fills.length && n.type !== 'LINE' && n.type !== 'GROUP') {
      // CSS lists backgrounds top first; layers stack their fills bottom first.
      const layers = [...fills].reverse();
      add('background', layers.map((f, i) => this.paint(n, f, 'fill', layers.length > 1 && i < layers.length - 1)).join(', '), style(n.fillStyle));
    }
    if (n.type === 'ELLIPSE') add('border-radius', '50%');
    else if (n.cornerRadius > 0 && (n.type === 'RECTANGLE' || n.type === 'FRAME')) add('border-radius', this.bound(n, 'cornerRadius', this.len(n.cornerRadius)));

    const stroke = n.strokes.find((s) => s.visible && s.type === 'SOLID');
    const sides = n.strokeSides.length === 4 && (n.type === 'RECTANGLE' || n.type === 'FRAME') ? n.strokeSides : null;
    if (stroke && sides) {
      if (sides.some((v) => v > 0)) {
        add('border-style', n.dashPattern.length ? 'dashed' : 'solid', style(n.strokeStyle));
        add('border-color', this.bound(n, 'stroke', cssColor(stroke.color, stroke.opacity)));
        add('border-width', sides.map((v) => this.len(v)).join(' '), n.strokeAlign === 'INSIDE' ? undefined : 'contorno por lado fora da caixa');
        add('box-sizing', 'border-box');
      }
    } else if (stroke && n.strokeWeight > 0) {
      const v = `${this.bound(n, 'strokeWeight', this.len(n.strokeWeight))} ${n.dashPattern.length ? 'dashed' : 'solid'} ${this.bound(n, 'stroke', cssColor(stroke.color, stroke.opacity))}`;
      if (n.type === 'LINE') add('border-top', v, style(n.strokeStyle));
      else if (n.strokeAlign === 'OUTSIDE') add('outline', v, style(n.strokeStyle) ?? 'contorno por fora');
      else {
        add('border', v, style(n.strokeStyle) ?? (n.strokeAlign === 'CENTER' ? 'contorno centralizado' : undefined));
        add('box-sizing', 'border-box');
      }
    }

    const fx = n.effects.filter((e) => e.visible);
    const shadows = fx.filter((e) => e.type === 'DROP_SHADOW' || (e.type === 'INNER_SHADOW' && n.type !== 'TEXT'));
    if (shadows.length) add(n.type === 'TEXT' ? 'text-shadow' : 'box-shadow', shadows.map((e) => (n.type === 'TEXT' ? `${this.len(e.x)} ${this.len(e.y)} ${this.len(e.blur)} ${cssColor(e.color, e.opacity)}` : this.shadow(e, e.type === 'INNER_SHADOW'))).join(', '), style(n.effectStyle));
    // Canvas blur radii are 2σ; CSS blur() takes σ.
    const blur = fx.find((e) => e.type === 'LAYER_BLUR');
    if (blur) add('filter', `blur(${this.len(blur.blur / 2)})`);
    const bg = fx.find((e) => e.type === 'BACKGROUND_BLUR');
    if (bg) add('backdrop-filter', `blur(${this.len(bg.blur / 2)})`);
    if (n.blendMode !== 'PASS_THROUGH' && n.blendMode !== 'NORMAL') add('mix-blend-mode', BLEND_CSS[n.blendMode]);

    // Type.
    if (n.type === 'TEXT') {
      const fam = FONT_STACK[n.fontFamily] ?? `'${n.fontFamily}', sans-serif`;
      add('font-family', fam, style(n.textStyle));
      add('font-size', this.bound(n, 'fontSize', this.len(n.fontSize)));
      add('font-weight', String(n.fontWeight));
      add('line-height', this.len(n.lineHeight * n.fontSize), `${r2(n.lineHeight * 100)}%`);
      if (n.italic) add('font-style', 'italic');
      if (n.letterSpacing) add('letter-spacing', this.len(n.letterSpacing));
      if (n.textAlign !== 'LEFT') add('text-align', n.textAlign === 'JUSTIFIED' ? 'justify' : n.textAlign.toLowerCase());
      if (n.textDecoration !== 'NONE') add('text-decoration', n.textDecoration === 'UNDERLINE' ? 'underline' : 'line-through');
      if (n.textCase !== 'ORIGINAL') add('text-transform', n.textCase === 'UPPER' ? 'uppercase' : n.textCase === 'LOWER' ? 'lowercase' : 'capitalize');
      if (n.paragraphSpacing) add('margin-block-end', this.len(n.paragraphSpacing), 'espaço entre parágrafos');
      if (n.listType !== 'NONE') add('list-style-type', n.listType === 'BULLET' ? 'disc' : 'decimal', 'em <ul>/<ol>');
      if (n.textAutoResize === 'NONE' && n.textAlignVertical !== 'TOP') {
        add('display', 'flex');
        add('align-items', n.textAlignVertical === 'CENTER' ? 'center' : 'flex-end');
      }
      if (n.textTruncate) {
        add('overflow', 'hidden');
        if (n.maxLines > 1) {
          add('display', '-webkit-box');
          add('-webkit-line-clamp', String(n.maxLines));
          add('-webkit-box-orient', 'vertical');
        } else {
          add('white-space', 'nowrap');
          add('text-overflow', 'ellipsis');
        }
      }
      if (n.runs.length) out.push({ prop: '', value: '', note: `${n.runs.length} trecho${n.runs.length === 1 ? '' : 's'} com estilo próprio (use <span>)` });
    }
    if (n.type === 'VECTOR' || n.type === 'BOOLEAN' || n.type === 'POLYGON' || n.type === 'STAR') out.unshift({ prop: '', value: '', note: 'forma vetorial: exporte como SVG' });
    return out;
  }

  /** The lines as a CSS block, with a comment naming the layer. */
  text(id: string): string {
    const n = this.store.get(id);
    if (!n) return '';
    const body = this.lines(id)
      .map((l) => (l.prop ? `  ${l.prop}: ${l.value};${l.note ? ` /* ${l.note} */` : ''}` : `  /* ${l.note} */`))
      .join('\n');
    return `/* ${n.name.replace(/\*\//g, '* /')} */\n.${cssVarName(n.name)} {\n${body}\n}`;
  }

  /** :root declarations for the variables a layer (and what it holds) uses. */
  variables(id: string, resolve: (varId: string, nodeId: string) => string | number | boolean | undefined): string {
    const seen = new Map<string, string>();
    const walk = (nid: string) => {
      const n = this.store.get(nid);
      if (!n) return;
      for (const [key, vid] of Object.entries(n.varBindings)) {
        const f = findVar(this.store, vid);
        if (!f || seen.has(f.v.name)) continue;
        const v = resolve(vid, nid);
        if (v === undefined) continue;
        const value = typeof v === 'number' ? (key === 'opacity' ? String(r2(v / 100)) : this.len(v)) : typeof v === 'string' && f.v.type === 'COLOR' ? v.toLowerCase() : JSON.stringify(v);
        seen.set(f.v.name, value);
      }
      n.children.forEach(walk);
    };
    walk(id);
    if (!seen.size) return '';
    return `:root {\n${[...seen].map(([name, v]) => `  --${cssVarName(name)}: ${v};`).join('\n')}\n}`;
  }
}
