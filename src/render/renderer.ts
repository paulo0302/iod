import { localMatrix } from '../doc/geom';
import { DocStore } from '../doc/store';
import { IodNode, Paint } from '../doc/types';
import { drawWithEffects } from './effects';
import { imageNow } from './images';
import { fillGradientPath, paintStyle } from './paint';
import { fontCss, layoutText, shapePath } from './shapes';

function strokePath(ctx: CanvasRenderingContext2D, n: IodNode, path: Path2D) {
  const strokes = n.strokes.filter((s) => s.visible && s.type !== 'IMAGE');
  if (!strokes.length || n.strokeWeight <= 0) return;
  const open = n.type === 'LINE' || (n.type === 'VECTOR' && !n.closed);
  const align = open ? 'CENTER' : n.strokeAlign;
  ctx.save();
  ctx.lineJoin = n.type === 'VECTOR' ? 'round' : 'miter';
  ctx.lineCap = n.type === 'LINE' ? 'round' : 'butt';
  if (align === 'INSIDE') {
    ctx.clip(path);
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
  const fills = n.fills.filter((f) => f.visible && f.type !== 'IMAGE');
  if (!fills.length || !n.text) return;
  const layout = layoutText(n);
  ctx.font = fontCss(n);
  ctx.textBaseline = 'middle';
  for (const f of fills) {
    ctx.fillStyle = paintStyle(ctx, n, f)!;
    layout.lines.forEach((line, i) => {
      const x = n.textAlign === 'CENTER' ? (n.w - line.width) / 2 : n.textAlign === 'RIGHT' ? n.w - line.width : 0;
      ctx.fillText(line.text, x, i * layout.lineHeightPx + layout.lineHeightPx / 2);
    });
  }
}

/** Where an image of size iw×ih lands inside a w×h box. */
export function imagePlacement(w: number, h: number, iw: number, ih: number, mode: Paint['scaleMode']) {
  const s = mode === 'FIT' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
  return { x: (w - iw * s) / 2, y: (h - ih * s) / 2, w: iw * s, h: ih * s };
}

function fillPaint(ctx: CanvasRenderingContext2D, store: DocStore, n: IodNode, path: Path2D, f: Paint) {
  if (f.type !== 'IMAGE') return fillGradientPath(ctx, n, path, f);
  const img = f.imageRef ? imageNow(f.imageRef, store.doc.images[f.imageRef]) : null;
  ctx.save();
  ctx.clip(path);
  if (!img) {
    // Still decoding (or missing): a neutral placeholder.
    ctx.fillStyle = 'rgba(128,128,128,0.25)';
    ctx.fill(path);
  } else {
    const r = imagePlacement(n.w, n.h, img.naturalWidth, img.naturalHeight, f.scaleMode);
    ctx.globalAlpha *= f.opacity;
    ctx.drawImage(img, r.x, r.y, r.w, r.h);
  }
  ctx.restore();
}

export interface RenderOptions {
  /** Node hidden while its text is edited in place. */
  hideId?: string | null;
}

/** Draw one node and its children; the context is already in parent space. */
export function drawNode(ctx: CanvasRenderingContext2D, store: DocStore, id: string, opts: RenderOptions = {}) {
  const n = store.get(id);
  if (!n || !n.visible) return;
  ctx.save();
  const m = localMatrix(n);
  ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
  const effects = n.effects.filter((e) => e.visible);
  if (effects.length) drawWithEffects(ctx, n, effects, (c) => drawContent(c, store, n, opts));
  else {
    ctx.globalAlpha *= n.opacity;
    drawContent(ctx, store, n, opts);
  }
  ctx.restore();
}

/** The layer itself (fills, children, strokes) in its local space, without effects or opacity. */
function drawContent(ctx: CanvasRenderingContext2D, store: DocStore, n: IodNode, opts: RenderOptions) {
  if (n.type === 'GROUP') {
    for (const c of n.children) drawNode(ctx, store, c, opts);
  } else if (n.type === 'TEXT') {
    if (opts.hideId !== n.id) drawText(ctx, n);
  } else {
    const path = shapePath(n);
    if (n.type !== 'LINE') for (const f of n.fills) if (f.visible) fillPaint(ctx, store, n, path, f);
    if (n.type === 'FRAME') {
      ctx.save();
      if (n.clipsContent) ctx.clip(path);
      for (const c of n.children) drawNode(ctx, store, c, opts);
      ctx.restore();
    }
    strokePath(ctx, n, path);
  }
}

export function drawPage(ctx: CanvasRenderingContext2D, store: DocStore, pageId: string, opts: RenderOptions = {}) {
  const page = store.get(pageId);
  if (!page) return;
  for (const c of page.children) drawNode(ctx, store, c, opts);
}
