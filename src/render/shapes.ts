import { Pt } from '../doc/geom';
import { FONT_STACK, IodNode } from '../doc/types';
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

/** Is a local point on the node's filled area or within `tol` of its outline? */
export function hitShape(n: IodNode, p: Pt, tol: number): boolean {
  const path = shapePath(n);
  const filled = n.type !== 'LINE' && (n.closed || n.type !== 'VECTOR' || n.fills.some((x) => x.visible));
  if (filled && measureCtx.isPointInPath(path, p.x, p.y)) return true;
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

// ---- Text layout -------------------------------------------------------

const measureCtx = document.createElement('canvas').getContext('2d')!;
export const fontCss = (n: Pick<IodNode, 'fontWeight' | 'fontSize' | 'fontFamily'>) =>
  `${n.fontWeight} ${n.fontSize}px ${FONT_STACK[n.fontFamily] ?? FONT_STACK.Inter}`;

export interface TextLayout {
  lines: { text: string; width: number }[];
  width: number;
  height: number;
  lineHeightPx: number;
}

export function layoutText(n: IodNode, override?: Partial<IodNode>): TextLayout {
  const t = { ...n, ...override };
  measureCtx.font = fontCss(t);
  const lineHeightPx = t.fontSize * t.lineHeight;
  const lines: { text: string; width: number }[] = [];
  const paragraphs = (t.text || '').split('\n');
  for (const para of paragraphs) {
    if (t.textAutoResize === 'WIDTH_AND_HEIGHT') {
      lines.push({ text: para, width: measureCtx.measureText(para).width });
      continue;
    }
    // Wrap words to the fixed width.
    const words = para.split(/(\s+)/);
    let cur = '';
    for (const word of words) {
      const next = cur + word;
      if (cur && measureCtx.measureText(next).width > t.w && word.trim()) {
        lines.push({ text: cur.trimEnd(), width: measureCtx.measureText(cur.trimEnd()).width });
        cur = word.trimStart();
      } else cur = next;
    }
    lines.push({ text: cur, width: measureCtx.measureText(cur).width });
  }
  const width = t.textAutoResize === 'WIDTH_AND_HEIGHT' ? Math.max(1, ...lines.map((l) => l.width)) : t.w;
  return { lines, width: Math.ceil(width), height: Math.max(lineHeightPx, lines.length * lineHeightPx), lineHeightPx };
}

/** Size a text node should have for its content. */
export function textSize(n: IodNode, override?: Partial<IodNode>) {
  const l = layoutText(n, override);
  return { w: l.width, h: Math.ceil(l.height) };
}
