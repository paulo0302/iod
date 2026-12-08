// Geometry of VECTOR paths. Points here are absolute (node-local or
// parent-local units); IodNode.points stores them normalized to the box.
import type { Pt, Rect } from './geom';
import type { IodNode, VPoint } from './types';

export const anchor = (x: number, y: number): VPoint => ({ x, y, ix: x, iy: y, ox: x, oy: y });
export const isSharp = (p: VPoint) => p.ix === p.x && p.iy === p.y && p.ox === p.x && p.oy === p.y;

/** The node's points in its local units (0..w, 0..h). */
export function localPoints(n: Pick<IodNode, 'points' | 'w' | 'h'>): VPoint[] {
  const { w, h } = n;
  return n.points.map((p) => ({ x: p.x * w, y: p.y * h, ix: p.ix * w, iy: p.iy * h, ox: p.ox * w, oy: p.oy * h }));
}

/** Segment i runs from point i to point i+1 (wrapping when closed). */
export function segmentCount(pts: VPoint[], closed: boolean) {
  return pts.length < 2 ? 0 : closed ? pts.length : pts.length - 1;
}
export function segment(pts: VPoint[], i: number): [Pt, Pt, Pt, Pt] {
  const a = pts[i],
    b = pts[(i + 1) % pts.length];
  return [
    { x: a.x, y: a.y },
    { x: a.ox, y: a.oy },
    { x: b.ix, y: b.iy },
    { x: b.x, y: b.y },
  ];
}
export function cubicAt([p0, p1, p2, p3]: [Pt, Pt, Pt, Pt], t: number): Pt {
  const u = 1 - t;
  const a = u * u * u,
    b = 3 * u * u * t,
    c = 3 * u * t * t,
    d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}

/** Tight bounds of the drawn curve (sampled; handles outside the curve don't count). */
export function pathBounds(pts: VPoint[], closed: boolean): Rect {
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  const add = (p: Pt) => {
    x1 = Math.min(x1, p.x);
    y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x);
    y2 = Math.max(y2, p.y);
  };
  pts.forEach(add);
  for (let i = 0; i < segmentCount(pts, closed); i++) {
    const s = segment(pts, i);
    for (let k = 1; k < 24; k++) add(cubicAt(s, k / 24));
  }
  if (!pts.length) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Normalize absolute points to a box, for storage in IodNode.points. */
export function normalize(pts: VPoint[], b: Rect): VPoint[] {
  const nx = (v: number) => (b.w > 1e-9 ? (v - b.x) / b.w : 0);
  const ny = (v: number) => (b.h > 1e-9 ? (v - b.y) / b.h : 0);
  return pts.map((p) => ({ x: nx(p.x), y: ny(p.y), ix: nx(p.ix), iy: ny(p.iy), ox: nx(p.ox), oy: ny(p.oy) }));
}

/** SVG path data for absolute points. */
export function vectorPathData(pts: VPoint[], closed: boolean): string {
  if (!pts.length) return '';
  const f = (v: number) => +v.toFixed(3);
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 0; i < segmentCount(pts, closed); i++) {
    const [, c1, c2, e] = segment(pts, i);
    d += `C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(e.x)} ${f(e.y)}`;
  }
  return closed ? d + 'Z' : d;
}

/** Closest point on the path to p: segment index, parameter and distance. */
export function nearestOnPath(pts: VPoint[], closed: boolean, p: Pt): { seg: number; t: number; d: number } | null {
  let best: { seg: number; t: number; d: number } | null = null;
  for (let i = 0; i < segmentCount(pts, closed); i++) {
    const s = segment(pts, i);
    for (let k = 0; k <= 48; k++) {
      const q = cubicAt(s, k / 48);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (!best || d < best.d) best = { seg: i, t: k / 48, d };
    }
  }
  return best;
}

/** Insert an anchor on segment `seg` at parameter t without changing the curve (de Casteljau). */
export function splitSegment(pts: VPoint[], seg: number, t: number): { pts: VPoint[]; index: number } {
  const [p0, p1, p2, p3] = segment(pts, seg);
  const straight = p1.x === p0.x && p1.y === p0.y && p2.x === p3.x && p2.y === p3.y;
  if (straight) {
    // A straight segment stays straight: the new anchor is a sharp corner.
    const out = pts.map((q) => ({ ...q }));
    out.splice(seg + 1, 0, anchor(p0.x + (p3.x - p0.x) * t, p0.y + (p3.y - p0.y) * t));
    return { pts: out, index: seg + 1 };
  }
  const lerp = (a: Pt, b: Pt): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const a = lerp(p0, p1),
    b = lerp(p1, p2),
    c = lerp(p2, p3);
  const d = lerp(a, b),
    e = lerp(b, c);
  const m = lerp(d, e);
  const out = pts.map((q) => ({ ...q }));
  const i0 = seg,
    i1 = (seg + 1) % pts.length;
  out[i0].ox = a.x;
  out[i0].oy = a.y;
  out[i1].ix = c.x;
  out[i1].iy = c.y;
  const mid: VPoint = { x: m.x, y: m.y, ix: d.x, iy: d.y, ox: e.x, oy: e.y };
  out.splice(seg + 1, 0, mid);
  return { pts: out, index: seg + 1 };
}

/** Toggle an anchor between a sharp corner and a smooth curve. */
export function toggleSmooth(pts: VPoint[], i: number, closed: boolean): VPoint[] {
  const out = pts.map((q) => ({ ...q }));
  const p = out[i];
  if (!isSharp(p)) {
    Object.assign(p, { ix: p.x, iy: p.y, ox: p.x, oy: p.y });
    return out;
  }
  const n = pts.length;
  const prev = i > 0 ? pts[i - 1] : closed ? pts[n - 1] : null;
  const next = i < n - 1 ? pts[i + 1] : closed ? pts[0] : null;
  const a = prev ?? p,
    b = next ?? p;
  let dx = b.x - a.x,
    dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  const lin = prev ? Math.hypot(p.x - prev.x, p.y - prev.y) / 3 : 0;
  const lout = next ? Math.hypot(next.x - p.x, next.y - p.y) / 3 : 0;
  Object.assign(p, { ix: p.x - dx * lin, iy: p.y - dy * lin, ox: p.x + dx * lout, oy: p.y + dy * lout });
  return out;
}
