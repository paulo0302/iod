// SVG export: the same geometry (pathData) and paint rules as the canvas renderer.
import { M, inv, localMatrix, mul, parentMatrix, visualBounds } from '../doc/geom';
import { DocStore } from '../doc/store';
import { Effect, FONT_STACK, IodNode, Paint, effectMargin } from '../doc/types';
import { loadImage } from './images';
import { radialRadius, stopsOf } from './paint';
import { imagePlacement } from './renderer';
import { layoutText, pathData } from './shapes';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v: number) => +v.toFixed(3);
const matrix = (m: M) => `matrix(${m.map(num).join(' ')})`;

/** Serialize layers (in world space) to a standalone SVG document. */
export async function renderToSvg(store: DocStore, ids: string[]): Promise<string> {
  const b = visualBounds(store, ids);
  if (!b || b.w <= 0 || b.h <= 0) throw new Error('Nada para exportar.');
  const defs: string[] = [];
  let uid = 0;
  const id = (p: string) => `${p}${++uid}`;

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
  const sizes = new Map<string, { w: number; h: number }>();
  const refs = new Set<string>();
  const collect = (nid: string) => {
    const n = store.get(nid)!;
    n.fills.forEach((f) => f.type === 'IMAGE' && f.imageRef && refs.add(f.imageRef));
    n.children.forEach(collect);
  };
  ids.forEach(collect);
  for (const r of refs) {
    const url = store.doc.images[r];
    if (!url) continue;
    const img = await loadImage(r, url);
    sizes.set(r, { w: img.naturalWidth, h: img.naturalHeight });
  }

  const strokeOf = (n: IodNode, d: string): string => {
    const strokes = n.strokes.filter((s) => s.visible && s.type !== 'IMAGE');
    if (!strokes.length || n.strokeWeight <= 0) return '';
    const open = n.type === 'LINE' || (n.type === 'VECTOR' && !n.closed);
    const align = open ? 'CENTER' : n.strokeAlign;
    const width = align === 'CENTER' ? n.strokeWeight : n.strokeWeight * 2;
    const cap = n.type === 'LINE' ? ' stroke-linecap="round"' : '';
    const join = n.type === 'VECTOR' ? ' stroke-linejoin="round"' : '';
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
      out += `<path d="${d}" fill="none" ${paintAttr(n, s, 'stroke')} stroke-width="${num(width)}"${cap}${join}/>`;
      if (n.type === 'LINE' && n.arrowEnd) {
        const a = Math.max(8, n.strokeWeight * 4);
        out += `<path d="M${num(n.w)} 0L${num(n.w - a)} ${num(-a * 0.6)}L${num(n.w - a)} ${num(a * 0.6)}Z" ${paintAttr(n, s, 'fill')}/>`;
      }
    }
    return out + wrapClose;
  };

  const fillsOf = (n: IodNode, d: string): string => {
    let out = '';
    for (const f of n.fills) {
      if (!f.visible) continue;
      if (f.type !== 'IMAGE') {
        out += `<path d="${d}" ${paintAttr(n, f, 'fill', true)}/>`;
        continue;
      }
      const size = f.imageRef ? sizes.get(f.imageRef) : undefined;
      if (!size || !f.imageRef) continue;
      const r = imagePlacement(n.w, n.h, size.w, size.h, f.scaleMode);
      const c = id('clip');
      defs.push(`<clipPath id="${c}"><path d="${d}"/></clipPath>`);
      out += `<g clip-path="url(#${c})"${f.opacity < 1 ? ` opacity="${num(f.opacity)}"` : ''}><image href="${store.doc.images[f.imageRef]}" x="${num(r.x)}" y="${num(r.y)}" width="${num(r.w)}" height="${num(r.h)}" preserveAspectRatio="none"/></g>`;
    }
    return out;
  };

  const text = (n: IodNode): string => {
    const fills = n.fills.filter((f) => f.visible && f.type !== 'IMAGE');
    if (!fills.length || !n.text) return '';
    const l = layoutText(n);
    const anchor = n.textAlign === 'CENTER' ? 'middle' : n.textAlign === 'RIGHT' ? 'end' : 'start';
    const x = n.textAlign === 'CENTER' ? n.w / 2 : n.textAlign === 'RIGHT' ? n.w : 0;
    const font = `font-family="${esc(FONT_STACK[n.fontFamily] ?? FONT_STACK.Inter)}" font-size="${num(n.fontSize)}" font-weight="${n.fontWeight}"`;
    const lines = l.lines.map((line, i) => `<tspan x="${num(x)}" y="${num(i * l.lineHeightPx + l.lineHeightPx / 2)}">${esc(line.text) || ' '}</tspan>`).join('');
    return fills.map((f) => `<text ${font} text-anchor="${anchor}" dominant-baseline="central" xml:space="preserve" ${paintAttr(n, f, 'fill')}>${lines}</text>`).join('');
  };

  const node = (nid: string, m: M): string => {
    const n = store.get(nid);
    if (!n || !n.visible) return '';
    const mm = mul(m, localMatrix(n));
    const op = n.opacity < 1 ? ` opacity="${num(n.opacity)}"` : '';
    const open = `<g transform="${matrix(mm)}"${op}${filterOf(n, n.effects, mm)}${n.name ? ` data-name="${esc(n.name)}"` : ''}>`;
    if (n.type === 'GROUP') return open + n.children.map((c) => node(c, [1, 0, 0, 1, 0, 0])).join('') + '</g>';
    if (n.type === 'TEXT') return open + text(n) + '</g>';
    const d = pathData(n);
    let inner = n.type === 'LINE' ? '' : fillsOf(n, d);
    if (n.type === 'FRAME' && n.children.length) {
      const kids = n.children.map((c) => node(c, [1, 0, 0, 1, 0, 0])).join('');
      if (n.clipsContent) {
        const c = id('clip');
        defs.push(`<clipPath id="${c}"><path d="${d}"/></clipPath>`);
        inner += `<g clip-path="url(#${c})">${kids}</g>`;
      } else inner += kids;
    }
    return open + inner + strokeOf(n, d) + '</g>';
  };

  const body = ids.map((i) => node(i, mul([1, 0, 0, 1, -b.x, -b.y], parentMatrix(store, i)))).join('');
  const w = num(b.w),
    h = num(b.h);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body}</svg>`;
}
