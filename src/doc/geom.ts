import { DocStore } from './store';
import { IodNode, effectMargin, strokeMargin } from './types';

/** 2D affine matrix [a, b, c, d, e, f] (same layout as canvas setTransform). */
export type M = [number, number, number, number, number, number];
export interface Pt {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const I: M = [1, 0, 0, 1, 0, 0];
export const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
export function inv(m: M): M {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}
export const ap = (m: M, x: number, y: number): Pt => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
export const T = (x: number, y: number): M => [1, 0, 0, 1, x, y];
export const R = (deg: number): M => {
  const r = (deg * Math.PI) / 180,
    c = Math.cos(r),
    s = Math.sin(r);
  return [c, s, -s, c, 0, 0];
};
export const rotationOf = (m: M) => (Math.atan2(m[1], m[0]) * 180) / Math.PI;

/** Local transform: translate to box, rotate around the box centre. */
export function localMatrix(n: IodNode): M {
  if (n.type === 'DOCUMENT' || n.type === 'PAGE') return I;
  if (!n.rotation) return T(n.x, n.y);
  const cx = n.w / 2,
    cy = n.h / 2;
  return mul(mul(T(n.x + cx, n.y + cy), R(n.rotation)), T(-cx, -cy));
}

export function worldMatrix(store: DocStore, id: string): M {
  const n = store.get(id);
  if (!n) return I;
  const parent = n.parent ? worldMatrix(store, n.parent) : I;
  return mul(parent, localMatrix(n));
}
export const parentMatrix = (store: DocStore, id: string): M => {
  const p = store.get(id)?.parent;
  return p ? worldMatrix(store, p) : I;
};

export function corners(n: IodNode, m: M): Pt[] {
  return [ap(m, 0, 0), ap(m, n.w, 0), ap(m, n.w, n.h), ap(m, 0, n.h)];
}
export function boundsOf(pts: Pt[]): Rect {
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const p of pts) {
    x1 = Math.min(x1, p.x);
    y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x);
    y2 = Math.max(y2, p.y);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
export const worldBounds = (store: DocStore, id: string): Rect => {
  const n = store.get(id)!;
  return boundsOf(corners(n, worldMatrix(store, id)));
};
export function unionBounds(store: DocStore, ids: string[]): Rect | null {
  if (!ids.length) return null;
  return boundsOf(ids.flatMap((id) => corners(store.get(id)!, worldMatrix(store, id))));
}
/** Layers' bounds including what their shadows and blurs paint outside them (for export). */
export function visualBounds(store: DocStore, ids: string[]): Rect | null {
  const b = unionBounds(store, ids);
  if (!b) return null;
  const pts = [
    { x: b.x, y: b.y },
    { x: b.x + b.w, y: b.y + b.h },
  ];
  const walk = (id: string) => {
    const n = store.get(id)!;
    if (!n.visible) return;
    const m = effectMargin(n.effects) + strokeMargin(n);
    if (m) {
      const r = worldBounds(store, id);
      pts.push({ x: r.x - m, y: r.y - m }, { x: r.x + r.w + m, y: r.y + r.h + m });
    }
    n.children.forEach(walk);
  };
  ids.forEach(walk);
  return boundsOf(pts);
}
export const rectsIntersect = (a: Rect, b: Rect) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
export const rectContains = (a: Rect, b: Rect) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

/**
 * Given a node's desired world matrix, return the local x/y/rotation that
 * produce it under `parentWorld` (scale is never part of a node's matrix).
 */
export function placeFromWorld(n: IodNode, world: M, parentWorld: M): Pick<IodNode, 'x' | 'y' | 'rotation'> {
  const local = mul(inv(parentWorld), world);
  const rotation = normDeg(rotationOf(local));
  const cx = n.w / 2,
    cy = n.h / 2;
  // local = T(x+cx, y+cy) · R · T(-cx, -cy)  ⇒  solve for x, y.
  const x = local[4] - cx + (local[0] * cx + local[2] * cy);
  const y = local[5] - cy + (local[1] * cx + local[3] * cy);
  return { x, y, rotation };
}

/** Position a node of size w×h so its centre lands on world point c. */
export function centreToLocal(parentWorld: M, c: Pt, w: number, h: number): Pt {
  const p = ap(inv(parentWorld), c.x, c.y);
  return { x: p.x - w / 2, y: p.y - h / 2 };
}

export function normDeg(d: number) {
  let r = ((d % 360) + 360) % 360;
  if (r > 180) r -= 360;
  if (Math.abs(r) < 1e-9) r = 0;
  return Math.round(r * 1000) / 1000;
}
export const round2 = (v: number) => Math.round(v * 100) / 100;

export function distToSegment(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
