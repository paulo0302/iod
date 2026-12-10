import { Pt } from '../doc/geom';
import { IodNode, fillRuleOf } from '../doc/types';
import { localPoints, vectorPathData } from '../doc/vector';

const f = (v: number) => +v.toFixed(3);

/**
 * SVG path data of a node's geometry in its local coordinates (0..w, 0..h).
 * The single source of shape geometry: canvas drawing, hit testing and SVG
 * export all derive from it.
 */
export function pathData(n: IodNode): string {
  const { w, h } = n;
  switch (n.type) {
    case 'ELLIPSE': {
      const rx = f(Math.max(0, w / 2)),
        ry = f(Math.max(0, h / 2));
      return `M0 ${f(h / 2)}A${rx} ${ry} 0 1 0 ${f(w)} ${f(h / 2)}A${rx} ${ry} 0 1 0 0 ${f(h / 2)}Z`;
    }
    case 'LINE':
      return `M0 0L${f(w)} 0`;
    case 'POLYGON':
    case 'STAR':
      return polygonPoints(n).map((q, i) => `${i ? 'L' : 'M'}${f(q.x)} ${f(q.y)}`).join('') + 'Z';
    case 'VECTOR':
      return [vectorPathData(localPoints(n), n.closed), ...n.contours.map((c) => vectorPathData(localPoints({ points: c.points, w, h }), c.closed))].join('');
    case 'BOOLEAN':
      return n.booleanPath;
    default: {
      const r = Math.max(0, Math.min(n.cornerRadius, w / 2, h / 2));
      if (r <= 0) return `M0 0H${f(w)}V${f(h)}H0Z`;
      const a = `A${f(r)} ${f(r)} 0 0 1`;
      return `M${f(r)} 0H${f(w - r)}${a} ${f(w)} ${f(r)}V${f(h - r)}${a} ${f(w - r)} ${f(h)}H${f(r)}${a} 0 ${f(h - r)}V${f(r)}${a} ${f(r)} 0Z`;
    }
  }
}

export const shapePath = (n: IodNode) => new Path2D(pathData(n));

const measureCtx = document.createElement('canvas').getContext('2d')!;

/** Is a local point on the node's filled area or within `tol` of its outline? */
export function hitShape(n: IodNode, p: Pt, tol: number): boolean {
  const path = shapePath(n);
  const filled = n.type !== 'LINE' && (n.closed || n.type !== 'VECTOR' || n.fills.some((x) => x.visible));
  if (filled && measureCtx.isPointInPath(path, p.x, p.y, fillRuleOf(n))) return true;
  measureCtx.lineWidth = Math.max(n.strokes.some((s) => s.visible) ? n.strokeWeight : 0, tol * 2);
  return measureCtx.isPointInStroke(path, p.x, p.y);
}

export function polygonPoints(n: IodNode) {
  const count = Math.max(3, n.pointCount);
  const steps = n.type === 'STAR' ? count * 2 : count;
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / steps;
    const r = n.type === 'STAR' && i % 2 ? n.innerRadius : 1;
    pts.push({ x: n.w / 2 + Math.cos(a) * (n.w / 2) * r, y: n.h / 2 + Math.sin(a) * (n.h / 2) * r });
  }
  return pts;
}

// Text layout lives in ./text.
export { layoutText, textSize } from './text';
