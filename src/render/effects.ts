// Shadows and blurs. A layer with effects is drawn into an offscreen layer
// the size of the target canvas, then composited: background blur, drop
// shadows (cut out under the layer), the layer with its inner shadows, and
// finally layer blur and opacity over all of it.
import { Effect, IodNode, fillRuleOf } from '../doc/types';
import { hexRgba } from './paint';
import { shapePath } from './shapes';

interface Layer {
  c: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}
const pool: Layer[] = [];

/** A cleared offscreen canvas of w×h from a small pool; hand it back with give(). */
export function take(w: number, h: number): Layer {
  const l = pool.pop() ?? (() => {
    const c = document.createElement('canvas');
    return { c, ctx: c.getContext('2d')! };
  })();
  if (l.c.width !== w || l.c.height !== h) {
    l.c.width = w;
    l.c.height = h;
  } else {
    l.ctx.setTransform(1, 0, 0, 1, 0, 0);
    l.ctx.clearRect(0, 0, w, h);
  }
  l.ctx.setTransform(1, 0, 0, 1, 0, 0);
  l.ctx.globalAlpha = 1;
  l.ctx.globalCompositeOperation = 'source-over';
  l.ctx.filter = 'none';
  return l;
}
export const give = (l: Layer) => void (pool.length < 8 && pool.push(l));

/** CSS blur for a Figma-style blur radius (the radius is 2σ). */
const blurCss = (radius: number, zoom: number) => (radius > 0 ? `blur(${(radius / 2) * zoom}px)` : 'none');
/** Shapes whose geometry can grow or shrink a shadow (spread). */
const hasGeometry = (n: IodNode) => n.type !== 'GROUP' && n.type !== 'TEXT' && n.type !== 'LINE' && !(n.type === 'VECTOR' && !n.closed);

/**
 * Draw `n` (the context already in its local space) with its effects.
 * `content` draws the layer itself at full opacity into the given context.
 * The result is composited with the context's current composite operation
 * (the layer's blend mode).
 */
export function drawWithEffects(ctx: CanvasRenderingContext2D, n: IodNode, effects: Effect[], content: (c: CanvasRenderingContext2D) => void) {
  const W = ctx.canvas.width,
    H = ctx.canvas.height;
  if (!W || !H) return;
  const t = ctx.getTransform();
  const zoom = Math.hypot(t.a, t.b);

  // Background blur: blur what is already drawn, inside the shape.
  if (hasGeometry(n) || n.type === 'LINE') {
    for (const e of effects) {
      if (e.type !== 'BACKGROUND_BLUR' || e.blur <= 0) continue;
      const tmp = take(W, H);
      tmp.ctx.filter = blurCss(e.blur, zoom);
      tmp.ctx.drawImage(ctx.canvas, 0, 0);
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.clip(shapePath(n), fillRuleOf(n));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(tmp.c, 0, 0);
      ctx.restore();
      give(tmp);
    }
  }

  const body = take(W, H);
  body.ctx.setTransform(t);
  content(body.ctx);

  for (const e of effects) {
    if (e.type !== 'INNER_SHADOW') continue;
    // Colour everywhere except where the shifted, blurred layer is; then keep it only on the layer.
    const tmp = take(W, H);
    tmp.ctx.fillStyle = hexRgba(e.color, e.opacity);
    tmp.ctx.fillRect(0, 0, W, H);
    tmp.ctx.globalCompositeOperation = 'destination-out';
    tmp.ctx.filter = blurCss(e.blur, zoom);
    tmp.ctx.drawImage(body.c, e.x * zoom, e.y * zoom);
    body.ctx.save();
    body.ctx.setTransform(1, 0, 0, 1, 0, 0);
    body.ctx.globalCompositeOperation = 'source-atop';
    body.ctx.drawImage(tmp.c, 0, 0);
    body.ctx.restore();
    give(tmp);
  }

  const out = take(W, H);
  const drops = effects.filter((e) => e.type === 'DROP_SHADOW');
  if (drops.length) {
    for (const e of drops) {
      const sil = take(W, H);
      if (e.spread !== 0 && hasGeometry(n)) {
        sil.ctx.setTransform(t);
        const path = shapePath(n);
        sil.ctx.fillStyle = '#000';
        sil.ctx.fill(path, fillRuleOf(n));
        sil.ctx.lineJoin = 'round';
        sil.ctx.lineWidth = Math.abs(e.spread) * 2;
        if (e.spread < 0) sil.ctx.globalCompositeOperation = 'destination-out';
        sil.ctx.strokeStyle = '#000';
        sil.ctx.stroke(path);
        sil.ctx.setTransform(1, 0, 0, 1, 0, 0);
      } else sil.ctx.drawImage(body.c, 0, 0);
      sil.ctx.globalCompositeOperation = 'source-in';
      sil.ctx.fillStyle = hexRgba(e.color, e.opacity);
      sil.ctx.fillRect(0, 0, W, H);
      out.ctx.filter = blurCss(e.blur, zoom);
      out.ctx.drawImage(sil.c, e.x * zoom, e.y * zoom);
      out.ctx.filter = 'none';
      give(sil);
    }
    // Shadows don't show through the layer's own transparent parts.
    out.ctx.globalCompositeOperation = 'destination-out';
    out.ctx.drawImage(body.c, 0, 0);
    out.ctx.globalCompositeOperation = 'source-over';
  }
  out.ctx.drawImage(body.c, 0, 0);
  give(body);

  const layerBlur = effects.find((e) => e.type === 'LAYER_BLUR' && e.blur > 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha *= n.opacity;
  if (layerBlur) ctx.filter = blurCss(layerBlur.blur, zoom);
  ctx.drawImage(out.c, 0, 0);
  ctx.restore();
  give(out);
}
