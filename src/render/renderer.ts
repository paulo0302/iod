import { localMatrix } from '../doc/geom';
import { DocStore } from '../doc/store';
import { BLEND_CSS, BlendMode, IodNode, Paint, fillRuleOf, paintOrder } from '../doc/types';
import { cachedOutline, isDrawStroke } from './brush';
import { drawWithEffects, give, take } from './effects';
import { Picture, adjusted, imageNow } from './images';
import { fillGradientPath, hexRgba, paintStyle } from './paint';
import { shapePath } from './shapes';
import { layoutText, styleFont, TextLayout } from './text';

/** The canvas composite operation for a blend mode. */
export const compositeOf = (b: BlendMode): GlobalCompositeOperation => (b === 'PLUS_LIGHTER' ? 'lighter' : b === 'PASS_THROUGH' || b === 'NORMAL' ? 'source-over' : (BLEND_CSS[b] as GlobalCompositeOperation));

export const CANVAS_CAP: Record<IodNode['strokeCap'], CanvasLineCap> = { NONE: 'butt', ROUND: 'round', SQUARE: 'square' };

/** Whether a layer's sides have their own stroke weights. */
export const hasSides = (n: IodNode) => n.strokeSides.length === 4 && (n.type === 'RECTANGLE' || n.type === 'FRAME');

/**
 * The area covered by per-side strokes: between the box grown outward and
 * shrunk inward by each side's weight (in the share the stroke position puts
 * on each side of the edge). Filled with the even-odd rule.
 */
export function sidesRegion(n: IodNode): { outer: [number, number, number, number]; inner: [number, number, number, number] } {
  const [t, r, b, l] = n.strokeSides;
  const out = n.strokeAlign === 'INSIDE' ? 0 : n.strokeAlign === 'CENTER' ? 0.5 : 1;
  const inn = 1 - out;
  return {
    outer: [-l * out, -t * out, n.w + (l + r) * out, n.h + (t + b) * out],
    inner: [l * inn, t * inn, Math.max(0, n.w - (l + r) * inn), Math.max(0, n.h - (t + b) * inn)],
  };
}

function strokePath(ctx: CanvasRenderingContext2D, n: IodNode, path: Path2D) {
  const strokes = n.strokes.filter((s) => s.visible && s.type !== 'IMAGE');
  if (!strokes.length) return;
  if (hasSides(n)) {
    if (!n.strokeSides.some((v) => v > 0)) return;
    const { outer, inner } = sidesRegion(n);
    const region = new Path2D();
    region.rect(...outer);
    region.rect(...inner);
    ctx.save();
    if (n.strokeAlign === 'INSIDE') ctx.clip(path);
    for (const s of strokes) {
      ctx.fillStyle = paintStyle(ctx, n, s)!;
      ctx.fill(region, 'evenodd');
    }
    ctx.restore();
    return;
  }
  if (n.strokeWeight <= 0) return;
  if (isDrawStroke(n)) {
    // Brushes and width profiles: a filled outline.
    const d = cachedOutline(n);
    if (!d) return;
    const outline = new Path2D(d);
    for (const s of strokes) {
      ctx.fillStyle = paintStyle(ctx, n, s)!;
      ctx.fill(outline);
    }
    return;
  }
  const open = n.type === 'LINE' || (n.type === 'VECTOR' && !n.closed);
  const align = open ? 'CENTER' : n.strokeAlign;
  ctx.save();
  ctx.lineJoin = n.strokeJoin === 'ROUND' ? 'round' : n.strokeJoin === 'BEVEL' ? 'bevel' : 'miter';
  ctx.lineCap = CANVAS_CAP[n.strokeCap];
  if (n.dashPattern.length) ctx.setLineDash(n.dashPattern);
  if (align === 'INSIDE') {
    ctx.clip(path, fillRuleOf(n));
    ctx.lineWidth = n.strokeWeight * 2;
  } else if (align === 'OUTSIDE') {
    const outside = new Path2D();
    outside.rect(-1e5, -1e5, 2e5, 2e5);
    outside.addPath(path);
    ctx.clip(outside, 'evenodd');
    ctx.lineWidth = n.strokeWeight * 2;
  } else ctx.lineWidth = n.strokeWeight;
  for (const s of strokes) {
    const style = paintStyle(ctx, n, s)!;
    ctx.strokeStyle = style;
    ctx.stroke(path);
    if (open && n.arrowEnd) {
      const a = Math.max(8, n.strokeWeight * 4);
      ctx.fillStyle = style;
      const head = new Path2D();
      head.moveTo(n.w, 0);
      head.lineTo(n.w - a, -a * 0.6);
      head.lineTo(n.w - a, a * 0.6);
      head.closePath();
      ctx.fill(head);
    }
  }
  ctx.restore();
}

function drawText(ctx: CanvasRenderingContext2D, n: IodNode) {
  if (!n.text) return;
  const fills = n.fills.filter((f) => f.visible && f.type !== 'IMAGE');
  drawTextLayout(ctx, layoutText(n), (style) => (style.color ? [hexRgba(style.color, style.colorOpacity)] : fills.map((f) => paintStyle(ctx, n, f)!)));
}

/** Draw laid-out text; `paints` gives the fill styles of a piece (none: not drawn). */
export function drawTextLayout(ctx: CanvasRenderingContext2D, L: TextLayout, paints: (s: TextLayout['lines'][number]['segs'][number]['style']) => (string | CanvasGradient | CanvasPattern)[]) {
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  const deco = (style: TextLayout['lines'][number]['segs'][number]['style'], x: number, base: number, w: number) => {
    if (style.textDecoration === 'NONE' || w <= 0) return;
    const t = Math.max(1, style.fontSize / 14);
    const y = style.textDecoration === 'UNDERLINE' ? base + style.fontSize * 0.12 : base - style.fontSize * 0.3;
    ctx.fillRect(x, y - t / 2, w, t);
  };
  for (const l of L.lines) {
    const base = L.offsetY + l.top + l.baseline;
    const items: { text: string; x: number; w: number; style: typeof l.segs[number]['style']; gap: number }[] = l.segs.map((s) => ({ text: s.text, x: l.x + s.x, w: s.w + s.spaces * l.gap, style: s.style, gap: l.gap }));
    if (l.marker) items.push({ text: l.marker.text, x: l.marker.x, w: 0, style: { ...l.marker.style, textDecoration: 'NONE' }, gap: 0 });
    if (l.ellipsis) items.push({ text: '…', x: l.x + l.ellipsis.x, w: 0, style: l.ellipsis.style, gap: 0 });
    for (const it of items) {
      ctx.font = styleFont(it.style);
      ctx.letterSpacing = `${it.style.letterSpacing}px`;
      for (const p of paints(it.style)) {
        ctx.fillStyle = p;
        if (it.gap) {
          // Justified: place each word, widening the spaces.
          let x = it.x;
          for (const part of it.text.split(/([ 	])/)) {
            if (!part) continue;
            if (part === ' ' || part === '	') x += ctx.measureText(part).width + it.gap;
            else {
              ctx.fillText(part, x, base);
              x += ctx.measureText(part).width;
            }
          }
        } else ctx.fillText(it.text, it.x, base);
        // Decorations span the piece without its trailing spaces.
        const trimmed = it.text.replace(/[ 	]+$/, '');
        const w = trimmed.length === it.text.length ? it.w : it.w - (ctx.measureText(it.text.slice(trimmed.length)).width + (it.text.length - trimmed.length) * it.gap);
        deco(it.style, it.x, base, w);
      }
    }
  }
  ctx.restore();
}

/** Where an image of size iw×ih lands inside a w×h box. */
export function imagePlacement(w: number, h: number, iw: number, ih: number, mode: Paint['scaleMode'], crop?: Paint['crop']) {
  if (mode === 'CROP' && crop) return { x: crop[0] * w, y: crop[1] * h, w: crop[2] * w, h: crop[3] * h };
  const s = mode === 'FIT' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
  return { x: (w - iw * s) / 2, y: (h - ih * s) / 2, w: iw * s, h: ih * s };
}

/** A paint's picture as drawn: decoded, turned and adjusted. null while decoding. */
export function paintPicture(store: DocStore, f: Paint): Picture | null {
  const pic = f.imageRef ? imageNow(f.imageRef, store.doc.images[f.imageRef]) : null;
  return pic && f.imageRef ? adjusted(f.imageRef, pic, f.imageRotation ?? 0, f.filters) : null;
}

/** Draw an image paint over a w×h box (already clipped by the caller). */
export function drawPicture(ctx: CanvasRenderingContext2D, pic: Picture, f: Paint, w: number, h: number) {
  if (f.scaleMode === 'TILE') {
    const pat = ctx.createPattern(pic.src, 'repeat');
    if (!pat) return;
    const k = f.tileScale ?? 1;
    pat.setTransform(new DOMMatrix().scale(k, k));
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  const r = imagePlacement(w, h, pic.w, pic.h, f.scaleMode, f.crop);
  ctx.drawImage(pic.src, r.x, r.y, r.w, r.h);
}

function fillPaint(ctx: CanvasRenderingContext2D, store: DocStore, n: IodNode, path: Path2D, f: Paint) {
  if (f.type !== 'IMAGE') return fillGradientPath(ctx, n, path, f);
  const pic = paintPicture(store, f);
  ctx.save();
  ctx.clip(path, fillRuleOf(n));
  if (!pic) {
    // Still decoding (or missing): a neutral placeholder.
    ctx.fillStyle = 'rgba(128,128,128,0.25)';
    ctx.fill(path, fillRuleOf(n));
  } else {
    ctx.globalAlpha *= f.opacity;
    drawPicture(ctx, pic, f, n.w, n.h);
  }
  ctx.restore();
}

export interface RenderOptions {
  /** Node hidden while its text is edited in place. */
  hideId?: string | null;
  /** Drawing a mask layer's own shape (masks are otherwise not drawn). */
  asMask?: boolean;
}

/**
 * Draw a parent's children in order. A visible mask layer hides itself and
 * clips everything above it (in the same parent) to its pixels' alpha.
 */
export function drawChildren(ctx: CanvasRenderingContext2D, store: DocStore, ids: string[], opts: RenderOptions = {}) {
  for (let i = 0; i < ids.length; i++) {
    const m = store.get(ids[i]);
    if (m?.isMask && m.visible) return drawMasked(ctx, store, m.id, ids.slice(i + 1), opts);
    drawNode(ctx, store, ids[i], opts);
  }
}

function drawMasked(ctx: CanvasRenderingContext2D, store: DocStore, maskId: string, above: string[], opts: RenderOptions) {
  const W = ctx.canvas.width,
    H = ctx.canvas.height;
  if (!W || !H || !above.length) return;
  const t = ctx.getTransform();
  const content = take(W, H);
  content.ctx.setTransform(t);
  drawChildren(content.ctx, store, above, opts);
  const mask = take(W, H);
  mask.ctx.setTransform(t);
  drawNode(mask.ctx, store, maskId, { ...opts, hideId: null, asMask: true });
  content.ctx.setTransform(1, 0, 0, 1, 0, 0);
  content.ctx.globalCompositeOperation = 'destination-in';
  content.ctx.drawImage(mask.c, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(content.c, 0, 0);
  ctx.restore();
  give(mask);
  give(content);
}

/** Draw one node and its children; the context is already in parent space. */
export function drawNode(ctx: CanvasRenderingContext2D, store: DocStore, id: string, opts: RenderOptions = {}) {
  const n = store.get(id);
  if (!n || !n.visible) return;
  // A mask is only drawn as the shape that cuts the layers above it.
  if (n.isMask && !opts.asMask) return;
  ctx.save();
  const m = localMatrix(n);
  ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
  const effects = n.effects.filter((e) => e.visible);
  const inner = { ...opts, asMask: false };
  ctx.globalCompositeOperation = compositeOf(n.blendMode);
  // Blending a whole layer (or isolating a group with NORMAL) needs it drawn on its own first.
  const isolate = n.blendMode !== 'PASS_THROUGH' && (n.blendMode !== 'NORMAL' || n.children.length > 0);
  if (effects.length || isolate) drawWithEffects(ctx, n, effects, (c) => drawContent(c, store, n, inner));
  else {
    ctx.globalAlpha *= n.opacity;
    drawContent(ctx, store, n, inner);
  }
  ctx.restore();
}

/** The layer itself (fills, children, strokes) in its local space, without effects or opacity. */
function drawContent(ctx: CanvasRenderingContext2D, store: DocStore, n: IodNode, opts: RenderOptions) {
  if (n.type === 'GROUP') {
    drawChildren(ctx, store, n.children, opts);
  } else if (n.type === 'TEXT') {
    if (opts.hideId !== n.id) drawText(ctx, n);
  } else {
    const path = shapePath(n);
    if (n.type !== 'LINE') for (const f of n.fills) if (f.visible) fillPaint(ctx, store, n, path, f);
    if (n.type === 'FRAME' || n.type === 'SECTION') {
      ctx.save();
      if (n.clipsContent) ctx.clip(path);
      drawChildren(ctx, store, paintOrder(n), opts);
      ctx.restore();
    }
    strokePath(ctx, n, path);
  }
}

export function drawPage(ctx: CanvasRenderingContext2D, store: DocStore, pageId: string, opts: RenderOptions = {}) {
  const page = store.get(pageId);
  if (!page) return;
  drawChildren(ctx, store, page.children, opts);
}
