// SVG export: the same geometry (pathData) and paint rules as the canvas renderer.
import { M, inv, localMatrix, mul, parentMatrix, visualBounds } from '../doc/geom';
import { DocStore } from '../doc/store';
import { BLEND_CSS, Effect, IodNode, Paint, RunStyle, effectMargin, fillRuleOf, paintOrder } from '../doc/types';
import { Picture, adjusted, loadImage, pictureDataUrl } from './images';
import { cachedOutline, isDrawStroke } from './brush';
import { radialRadius, stopsOf } from './paint';
import { hasSides, imagePlacement, sidesRegion } from './renderer';
import { pathData } from './shapes';
import { familyCss, layoutText, measure } from './text';
import { sliceExport } from '../fileio';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v: number) => +v.toFixed(3);
const matrix = (m: M) => `matrix(${m.map(num).join(' ')})`;

/**
 * Serialize layers (in world space) to a standalone SVG document. `idPrefix`
 * keeps its internal ids apart from other SVGs placed in the same page.
 */
export async function renderToSvg(store: DocStore, ids: string[], idPrefix = ''): Promise<string> {
  const b = visualBounds(store, ids);
  if (!b || b.w <= 0 || b.h <= 0) throw new Error('Nada para exportar.');
  const defs: string[] = [];
  let uid = 0;
  const id = (p: string) => `${idPrefix}${p}${++uid}`;

  /**
   * fill/stroke attributes for a solid or gradient paint. Radial gradients
   * follow the box (an ellipse) for fills and are circles for strokes and
   * text, as on the canvas.
   */
  const paintAttr = (n: IodNode, p: Paint, kind: 'fill' | 'stroke', exact = false): string => {
    if (p.type === 'SOLID' || !p.handles) return `${kind}="${p.color}"${p.opacity < 1 ? ` ${kind}-opacity="${num(p.opacity)}"` : ''}`;
    const g = id('grad');
    const stops = stopsOf(p)
      .map((s) => `<stop offset="${num(s.pos)}" stop-color="${s.color}"${s.opacity * p.opacity < 1 ? ` stop-opacity="${num(s.opacity * p.opacity)}"` : ''}/>`)
      .join('');
    const [x1, y1, x2, y2] = p.handles;
    if (p.type === 'GRADIENT_LINEAR')
      defs.push(`<linearGradient id="${g}" gradientUnits="userSpaceOnUse" x1="${num(x1 * n.w)}" y1="${num(y1 * n.h)}" x2="${num(x2 * n.w)}" y2="${num(y2 * n.h)}">${stops}</linearGradient>`);
    else if (exact)
      defs.push(`<radialGradient id="${g}" gradientUnits="userSpaceOnUse" cx="${num(x1)}" cy="${num(y1)}" r="${num(radialRadius(p.handles))}" gradientTransform="matrix(${num(n.w)} 0 0 ${num(n.h)} 0 0)">${stops}</radialGradient>`);
    else defs.push(`<radialGradient id="${g}" gradientUnits="userSpaceOnUse" cx="${num(x1 * n.w)}" cy="${num(y1 * n.h)}" r="${num(Math.hypot((x2 - x1) * n.w, (y2 - y1) * n.h))}">${stops}</radialGradient>`);
    return `${kind}="url(#${g})"`;
  };

  /** An SVG filter for shadows and layer blur (background blur has no SVG equivalent). */
  const filterOf = (n: IodNode, effects: Effect[], m: M): string => {
    const fx = effects.filter((e) => e.visible && e.type !== 'BACKGROUND_BLUR');
    if (!fx.length) return '';
    // Offsets are in page axes; the filter works in the layer's (rotated) space.
    const r = inv([m[0], m[1], m[2], m[3], 0, 0]);
    const off = (e: Effect) => ({ dx: num(r[0] * e.x + r[2] * e.y), dy: num(r[1] * e.x + r[3] * e.y) });
    const f = id('fx');
    const parts: string[] = [];
    const drops: string[] = [];
    const inners: string[] = [];
    fx.forEach((e, i) => {
      const { dx, dy } = off(e);
      const sd = num(e.blur / 2);
      const flood = `<feFlood flood-color="${e.color}" flood-opacity="${num(e.opacity)}"/>`;
      if (e.type === 'DROP_SHADOW') {
        let src = 'SourceAlpha';
        if (e.spread) {
          parts.push(`<feMorphology in="SourceAlpha" operator="${e.spread > 0 ? 'dilate' : 'erode'}" radius="${num(Math.abs(e.spread))}" result="s${i}"/>`);
          src = `s${i}`;
        }
        parts.push(`<feOffset in="${src}" dx="${dx}" dy="${dy}"/><feGaussianBlur stdDeviation="${sd}" result="b${i}"/>${flood}<feComposite in2="b${i}" operator="in" result="d${i}"/>`);
        drops.push(`d${i}`);
      } else if (e.type === 'INNER_SHADOW') {
        parts.push(
          `<feOffset in="SourceAlpha" dx="${dx}" dy="${dy}"/><feGaussianBlur stdDeviation="${sd}" result="b${i}"/><feComposite in="SourceAlpha" in2="b${i}" operator="arithmetic" k2="1" k3="-1" result="a${i}"/>${flood}<feComposite in2="a${i}" operator="in" result="i${i}"/>`,
        );
        inners.push(`i${i}`);
      }
    });
    const merge: string[] = [];
    if (drops.length) {
      parts.push(`<feMerge>${drops.map((d) => `<feMergeNode in="${d}"/>`).join('')}</feMerge><feComposite in2="SourceAlpha" operator="out" result="drops"/>`);
      merge.push('drops');
    }
    merge.push('SourceGraphic', ...inners);
    parts.push(`<feMerge result="all">${merge.map((d) => `<feMergeNode in="${d}"/>`).join('')}</feMerge>`);
    const blur = fx.find((e) => e.type === 'LAYER_BLUR' && e.blur > 0);
    if (blur) parts.push(`<feGaussianBlur in="all" stdDeviation="${num(blur.blur / 2)}"/>`);
    const pad = effectMargin(fx) + 2;
    defs.push(
      `<filter id="${f}" filterUnits="userSpaceOnUse" x="${num(-pad - n.w)}" y="${num(-pad - n.h)}" width="${num(n.w * 3 + pad * 2)}" height="${num(n.h * 3 + pad * 2)}" color-interpolation-filters="sRGB">${parts.join('')}</filter>`,
    );
    return ` filter="url(#${f})"`;
  };

  // Image sizes are needed for placement; decode every referenced image first.
  const sizes = new Map<string, Picture>();
  const refs = new Set<string>();
  const collect = (nid: string) => {
    const n = store.get(nid)!;
    n.fills.forEach((f) => f.type === 'IMAGE' && f.imageRef && refs.add(f.imageRef));
    n.children.forEach(collect);
  };
  const sliced = sliceExport(store, ids);
  (sliced ? store.get(sliced.page)!.children : ids).forEach(collect);
  for (const r of refs) {
    const url = store.doc.images[r];
    if (!url) continue;
    sizes.set(r, await loadImage(r, url));
  }

  const strokeOf = (n: IodNode, d: string): string => {
    const strokes = n.strokes.filter((s) => s.visible && s.type !== 'IMAGE');
    if (!strokes.length) return '';
    if (hasSides(n)) {
      if (!n.strokeSides.some((v) => v > 0)) return '';
      const { outer, inner } = sidesRegion(n);
      const rect = ([x, y, w, h]: number[]) => `M${num(x)} ${num(y)}h${num(w)}v${num(h)}h${num(-w)}Z`;
      let clip = '';
      if (n.strokeAlign === 'INSIDE') {
        const c = id('clip');
        defs.push(`<clipPath id="${c}"><path d="${d}"/></clipPath>`);
        clip = ` clip-path="url(#${c})"`;
      }
      return `<g${clip}>${strokes.map((s) => `<path d="${rect(outer)}${rect(inner)}" fill-rule="evenodd" ${paintAttr(n, s, 'fill')}/>`).join('')}</g>`;
    }
    if (n.strokeWeight <= 0) return '';
    if (isDrawStroke(n)) {
      const outline = cachedOutline(n);
      return outline ? strokes.map((s) => `<path d="${outline}" ${paintAttr(n, s, 'fill')}/>`).join('') : '';
    }
    const open = n.type === 'LINE' || (n.type === 'VECTOR' && !n.closed);
    const align = open ? 'CENTER' : n.strokeAlign;
    const width = align === 'CENTER' ? n.strokeWeight : n.strokeWeight * 2;
    const cap = n.strokeCap === 'NONE' ? '' : ` stroke-linecap="${n.strokeCap === 'ROUND' ? 'round' : 'square'}"`;
    const join = n.strokeJoin === 'MITER' ? '' : ` stroke-linejoin="${n.strokeJoin === 'ROUND' ? 'round' : 'bevel'}"`;
    const dash = n.dashPattern.length ? ` stroke-dasharray="${n.dashPattern.map(num).join(' ')}"` : '';
    let wrapOpen = '',
      wrapClose = '';
    if (align === 'INSIDE') {
      const c = id('clip');
      defs.push(`<clipPath id="${c}"><path d="${d}"/></clipPath>`);
      wrapOpen = `<g clip-path="url(#${c})">`;
      wrapClose = '</g>';
    } else if (align === 'OUTSIDE') {
      const m = id('mask');
      defs.push(`<mask id="${m}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000"><rect x="-100000" y="-100000" width="200000" height="200000" fill="#fff"/><path d="${d}" fill="#000"/></mask>`);
      wrapOpen = `<g mask="url(#${m})">`;
      wrapClose = '</g>';
    }
    let out = wrapOpen;
    for (const s of strokes) {
      out += `<path d="${d}" fill="none" ${paintAttr(n, s, 'stroke')} stroke-width="${num(width)}"${cap}${join}${dash}/>`;
      if (n.type === 'LINE' && n.arrowEnd) {
        const a = Math.max(8, n.strokeWeight * 4);
        out += `<path d="M${num(n.w)} 0L${num(n.w - a)} ${num(-a * 0.6)}L${num(n.w - a)} ${num(a * 0.6)}Z" ${paintAttr(n, s, 'fill')}/>`;
      }
    }
    return out + wrapClose;
  };

  const rule = (n: IodNode, kind: 'fill' | 'clip' = 'fill') => (fillRuleOf(n) === 'evenodd' ? ` ${kind}-rule="evenodd"` : '');
  const fillsOf = (n: IodNode, d: string): string => {
    let out = '';
    for (const f of n.fills) {
      if (!f.visible) continue;
      if (f.type !== 'IMAGE') {
        out += `<path d="${d}"${rule(n)} ${paintAttr(n, f, 'fill', true)}/>`;
        continue;
      }
      const raw = f.imageRef ? sizes.get(f.imageRef) : undefined;
      if (!raw || !f.imageRef) continue;
      // Turned, adjusted, animated or video pictures are written as a still PNG of what shows.
      const pic = adjusted(f.imageRef, raw, f.imageRotation ?? 0, f.filters);
      const href = pic === raw && !raw.moving ? store.doc.images[f.imageRef] : pictureDataUrl(pic);
      const c = id('clip');
      defs.push(`<clipPath id="${c}"><path d="${d}"${rule(n, 'clip')}/></clipPath>`);
      const op = f.opacity < 1 ? ` opacity="${num(f.opacity)}"` : '';
      if (f.scaleMode === 'TILE') {
        const k = f.tileScale ?? 1;
        const p = id('tile');
        defs.push(`<pattern id="${p}" patternUnits="userSpaceOnUse" width="${num(pic.w * k)}" height="${num(pic.h * k)}"><image href="${href}" width="${num(pic.w * k)}" height="${num(pic.h * k)}" preserveAspectRatio="none"/></pattern>`);
        out += `<g clip-path="url(#${c})"${op}><rect width="${num(n.w)}" height="${num(n.h)}" fill="url(#${p})"/></g>`;
        continue;
      }
      const r = imagePlacement(n.w, n.h, pic.w, pic.h, f.scaleMode, f.crop);
      out += `<g clip-path="url(#${c})"${op}><image href="${href}" x="${num(r.x)}" y="${num(r.y)}" width="${num(r.w)}" height="${num(r.h)}" preserveAspectRatio="none"/></g>`;
    }
    return out;
  };

  const text = (n: IodNode): string => {
    const fills = n.fills.filter((f) => f.visible && f.type !== 'IMAGE');
    if (!n.text) return '';
    const L = layoutText(n);
    const pieces: { x: number; y: number; text: string; style: RunStyle; w: number }[] = [];
    for (const l of L.lines) {
      const y = L.offsetY + l.top + l.baseline;
      for (const sg of l.segs) {
        if (!l.gap) pieces.push({ x: l.x + sg.x, y, text: sg.text, style: sg.style, w: sg.w });
        else {
          // Justified: each word at its own place.
          let x = l.x + sg.x;
          for (const part of sg.text.split(/([ 	])/)) {
            if (!part) continue;
            const w = measure(part, sg.style);
            if (part.trim()) pieces.push({ x, y, text: part, style: sg.style, w });
            x += w + (part.trim() ? 0 : l.gap);
          }
        }
      }
      if (l.marker) pieces.push({ x: l.marker.x, y, text: l.marker.text, style: { ...l.marker.style, textDecoration: 'NONE' }, w: 0 });
      if (l.ellipsis) pieces.push({ x: l.x + l.ellipsis.x, y, text: '…', style: l.ellipsis.style, w: 0 });
    }
    const span = (p: (typeof pieces)[number]) => {
      const st = p.style;
      const attrs = [
        `x="${num(p.x)}" y="${num(p.y)}"`,
        `font-family="${esc(familyCss(st.fontFamily))}" font-size="${num(st.fontSize)}" font-weight="${st.fontWeight}"`,
        st.italic ? 'font-style="italic"' : '',
        st.letterSpacing ? `letter-spacing="${num(st.letterSpacing)}"` : '',
        st.textDecoration === 'UNDERLINE' ? 'text-decoration="underline"' : st.textDecoration === 'STRIKETHROUGH' ? 'text-decoration="line-through"' : '',
      ].filter(Boolean);
      return { attrs: attrs.join(' '), body: esc(p.text) };
    };
    let out = '';
    // Pieces with their own colour once; the rest once per layer fill.
    for (const p of pieces.filter((q) => q.style.color)) {
      const s = span(p);
      out += `<text ${s.attrs} fill="${p.style.color}"${p.style.colorOpacity < 1 ? ` fill-opacity="${num(p.style.colorOpacity)}"` : ''} xml:space="preserve">${s.body}</text>`;
    }
    const plain = pieces.filter((q) => !q.style.color);
    for (const f of fills) out += `<g ${paintAttr(n, f, 'fill')}>${plain.map((p) => { const s = span(p); return `<text ${s.attrs} xml:space="preserve">${s.body}</text>`; }).join('')}</g>`;
    return out;
  };

  /** A parent's children; a visible mask hides itself and masks (by alpha) the layers above it. */
  const children = (ids: string[]): string => {
    let out = '';
    for (let i = 0; i < ids.length; i++) {
      const m = store.get(ids[i]);
      if (m?.isMask && m.visible) {
        const k = id('mask');
        defs.push(`<mask id="${k}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000" style="mask-type:alpha">${node(m.id, [1, 0, 0, 1, 0, 0], true)}</mask>`);
        return out + `<g mask="url(#${k})">${children(ids.slice(i + 1))}</g>`;
      }
      out += node(ids[i], [1, 0, 0, 1, 0, 0]);
    }
    return out;
  };

  const node = (nid: string, m: M, asMask = false): string => {
    const n = store.get(nid);
    if (!n || !n.visible || (n.isMask && !asMask)) return '';
    const mm = mul(m, localMatrix(n));
    const op = n.opacity < 1 ? ` opacity="${num(n.opacity)}"` : '';
    const blend = n.blendMode === 'PASS_THROUGH' ? '' : ` style="mix-blend-mode:${BLEND_CSS[n.blendMode]}${n.blendMode === 'NORMAL' && n.children.length ? ';isolation:isolate' : ''}"`;
    const open = `<g transform="${matrix(mm)}"${op}${blend}${filterOf(n, n.effects, mm)}${n.name ? ` data-name="${esc(n.name)}"` : ''}>`;
    if (n.type === 'GROUP') return open + children(n.children) + '</g>';
    if (n.type === 'TEXT') return open + text(n) + '</g>';
    const d = pathData(n);
    let inner = n.type === 'LINE' ? '' : fillsOf(n, d);
    if ((n.type === 'FRAME' || n.type === 'SECTION') && n.children.length) {
      const kids = children(paintOrder(n));
      if (n.clipsContent) {
        const c = id('clip');
        defs.push(`<clipPath id="${c}"><path d="${d}"/></clipPath>`);
        inner += `<g clip-path="url(#${c})">${kids}</g>`;
      } else inner += kids;
    }
    return open + inner + strokeOf(n, d) + '</g>';
  };

  // A mask exported on its own shows its shape; a slice shows the page area under it.
  const slice = sliced;
  const body = slice
    ? `<g transform="translate(${num(-b.x)} ${num(-b.y)})">${children(store.get(slice.page)!.children)}</g>`
    : ids.map((i) => node(i, mul([1, 0, 0, 1, -b.x, -b.y], parentMatrix(store, i)), true)).join('');
  const w = num(b.w),
    h = num(b.h);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body}</svg>`;
}
