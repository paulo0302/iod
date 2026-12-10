// Paint styles shared by the canvas renderer: solid colours and gradients.
import { ColorStop, IodNode, Paint, fillRuleOf } from '../doc/types';

export function hexRgba(hex: string, alpha: number) {
  const r = parseInt(hex.slice(1, 3), 16),
    g = parseInt(hex.slice(3, 5), 16),
    b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
export const rgba = (p: Pick<Paint, 'color' | 'opacity'>) => hexRgba(p.color, p.opacity);

export const stopsOf = (p: Paint): ColorStop[] => p.stops ?? [];

function addStops(g: CanvasGradient, p: Paint) {
  for (const s of stopsOf(p)) g.addColorStop(Math.min(1, Math.max(0, s.pos)), hexRgba(s.color, s.opacity * p.opacity));
  return g;
}

/** The radial gradient's radius in normalized box units. */
export const radialRadius = (h: NonNullable<Paint['handles']>) => Math.max(1e-6, Math.hypot(h[2] - h[0], h[3] - h[1]));

/**
 * A canvas style in the node's local space. Radial gradients are circles
 * here (used for strokes and text); fills use fillPaintPath for the exact
 * ellipse that follows the box.
 */
export function paintStyle(ctx: CanvasRenderingContext2D, n: IodNode, p: Paint): string | CanvasGradient | null {
  if (p.type === 'SOLID') return rgba(p);
  if (p.type === 'IMAGE' || !p.handles) return null;
  const [x1, y1, x2, y2] = p.handles;
  if (p.type === 'GRADIENT_LINEAR') return addStops(ctx.createLinearGradient(x1 * n.w, y1 * n.h, x2 * n.w, y2 * n.h), p);
  const r = Math.max(1e-6, Math.hypot((x2 - x1) * n.w, (y2 - y1) * n.h));
  return addStops(ctx.createRadialGradient(x1 * n.w, y1 * n.h, 0, x1 * n.w, y1 * n.h, r), p);
}

/** Fill a path with a solid or gradient paint (radial gradients as box-shaped ellipses). */
export function fillGradientPath(ctx: CanvasRenderingContext2D, n: IodNode, path: Path2D, p: Paint) {
  if (p.type !== 'GRADIENT_RADIAL' || !p.handles) {
    const style = paintStyle(ctx, n, p);
    if (!style) return;
    ctx.fillStyle = style;
    return ctx.fill(path, fillRuleOf(n));
  }
  if (n.w <= 0 || n.h <= 0) return;
  const [x1, y1] = p.handles;
  const r = radialRadius(p.handles);
  ctx.save();
  ctx.clip(path, fillRuleOf(n));
  ctx.transform(n.w, 0, 0, n.h, 0, 0);
  ctx.fillStyle = addStops(ctx.createRadialGradient(x1, y1, 0, x1, y1, r), p);
  ctx.fillRect(-1e3, -1e3, 2e3, 2e3);
  ctx.restore();
}
