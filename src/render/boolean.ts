// Boolean operations on layer outlines (union, subtract, intersect,
// exclude) and flattening outlines into editable vector points. Curve
// clipping comes from the paper.js geometry library.
import paper from 'paper/dist/paper-core';
import { I, M, Rect, localMatrix, mul } from '../doc/geom';
import { DocStore } from '../doc/store';
import { BooleanOp, IodNode, VContour, VPoint, fillRuleOf } from '../doc/types';
import { pathData } from './shapes';

let ready = false;
function init() {
  if (ready) return;
  paper.setup(new paper.Size(1, 1));
  // Work items never join paper's scene graph.
  paper.settings.insertItems = false;
  ready = true;
}

const matrixOf = (m: M) => new paper.Matrix(m[0], m[1], m[2], m[3], m[4], m[5]);

/** Outline of a layer (and what it contains) in the space given by `m`; null when it has no area. */
function outline(store: DocStore, id: string, m: M): paper.PathItem | null {
  const n = store.get(id);
  if (!n || !n.visible) return null;
  const mm = mul(m, localMatrix(n));
  if (n.type === 'GROUP') {
    let acc: paper.PathItem | null = null;
    for (const c of n.children) {
      const it = outline(store, c, mm);
      if (it) acc = acc ? acc.unite(it) : it;
    }
    return acc;
  }
  // Text has no outline here; lines have no area.
  if (n.type === 'TEXT' || n.type === 'LINE') return null;
  const d = pathData(n);
  if (!d) return null;
  const it = paper.PathItem.create(d);
  it.fillRule = fillRuleOf(n);
  // Open paths enclose the area their ends would close.
  const paths: paper.Path[] = it instanceof paper.CompoundPath ? (it.children as paper.Path[]) : [it as paper.Path];
  paths.forEach((p) => (p.closed = true));
  it.transform(matrixOf(mm));
  return it;
}

function combine(a: paper.PathItem, b: paper.PathItem, op: BooleanOp) {
  if (op === 'SUBTRACT') return a.subtract(b);
  if (op === 'INTERSECT') return a.intersect(b);
  if (op === 'EXCLUDE') return a.exclude(b);
  return a.unite(b);
}

const cache = new Map<string, { d: string; bounds: Rect | null }>();

/** The combined outline of a BOOLEAN layer in its local units, and its bounds. */
export function computeBoolean(store: DocStore, id: string): { d: string; bounds: Rect | null } {
  const n = store.get(id)!;
  // Cache on what the result depends on: the operation and each child's outline and placement.
  const sigOf = (c: string): string => {
    const k = store.get(c);
    if (!k) return '';
    return `${k.visible}|${k.type}|${localMatrix(k).join(',')}|${k.type === 'GROUP' ? `[${k.children.map(sigOf).join(';')}]` : pathData(k)}`;
  };
  const sig = n.booleanOp + n.children.map(sigOf).join(';');
  const hit = cache.get(sig);
  if (hit) return hit;
  init();
  let acc: paper.PathItem | null = null;
  for (const c of n.children) {
    const it = outline(store, c, I);
    if (!it) continue;
    acc = acc ? combine(acc, it, n.booleanOp) : it;
  }
  const b = acc?.bounds;
  const out = { d: acc ? acc.pathData : '', bounds: b && (b.width > 0 || b.height > 0) ? { x: b.x, y: b.y, w: b.width, h: b.height } : null };
  if (cache.size > 300) cache.delete(cache.keys().next().value!);
  cache.set(sig, out);
  return out;
}

/** Recompute the stored outline of every boolean layer above the touched nodes (deepest first). */
export function updateBooleans(store: DocStore, touched: Iterable<string>) {
  const found = new Map<string, number>();
  for (const id of touched) {
    let depth = 0;
    const chain: string[] = [];
    for (let cur = store.get(id); cur; cur = store.get(cur.parent)) {
      chain.push(cur.id);
      depth++;
    }
    chain.forEach((c, i) => store.get(c)?.type === 'BOOLEAN' && found.set(c, depth - i));
  }
  [...found.entries()]
    .sort((a, b) => b[1] - a[1])
    .forEach(([id]) => {
      const d = computeBoolean(store, id).d;
      if (store.get(id)!.booleanPath !== d) store.update(id, { booleanPath: d });
    });
}

/**
 * The outline of a layer as vector contours in its local units, for
 * flattening: the first contour plus the rest (holes, separate pieces).
 */
export function outlineContours(n: IodNode): { first: VContour; rest: VContour[] } | null {
  const d = pathData(n);
  if (!d) return null;
  init();
  const it = paper.PathItem.create(d);
  const paths: paper.Path[] = it instanceof paper.CompoundPath ? (it.children as paper.Path[]) : [it as paper.Path];
  const contours = paths
    .filter((p) => p.segments.length)
    .map((p) => ({
      closed: p.closed,
      points: p.segments.map(
        (s): VPoint => ({
          x: s.point.x,
          y: s.point.y,
          ix: s.point.x + s.handleIn.x,
          iy: s.point.y + s.handleIn.y,
          ox: s.point.x + s.handleOut.x,
          oy: s.point.y + s.handleOut.y,
        }),
      ),
    }));
  if (!contours.length) return null;
  return { first: contours[0], rest: contours.slice(1) };
}
