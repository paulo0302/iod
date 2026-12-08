// Auto layout and constraints. The store runs relayout() at the end of every
// transaction with the nodes it touched, so the document is always laid out
// and undo records the laid-out state in the same step.
import { boundsOf, corners, localMatrix } from '../doc/geom';
import { DocStore } from '../doc/store';
import { IodNode, Sizing } from '../doc/types';
import { textSize } from '../render/shapes';

export const isAutoLayout = (n: IodNode | undefined) => !!n && n.type === 'FRAME' && n.layoutMode !== 'NONE';

/** Whether `n` takes part in its parent's auto layout flow. */
export function inFlow(store: DocStore, n: IodNode, hold?: Set<string>) {
  return n.visible && !n.layoutAbsolute && isAutoLayout(store.get(n.parent)) && !hold?.has(n.id);
}

/** Width sizing as it behaves: text width follows its auto-resize mode unless it fills. */
export function sizingOf(store: DocStore, n: IodNode, axis: 'h' | 'v'): Sizing {
  const s = axis === 'h' ? n.sizingH : n.sizingV;
  if (s === 'FILL') return inFlow(store, n) ? 'FILL' : 'FIXED';
  if (n.type === 'TEXT') return axis === 'v' || n.textAutoResize === 'WIDTH_AND_HEIGHT' ? 'HUG' : 'FIXED';
  if (s === 'HUG') return isAutoLayout(n) ? 'HUG' : 'FIXED';
  return 'FIXED';
}

/** The box a child occupies in its parent (its rotated bounds), relative to its x/y. */
function footprint(n: IodNode) {
  if (!n.rotation) return { dx: 0, dy: 0, w: n.w, h: n.h };
  const b = boundsOf(corners(n, localMatrix({ ...n, x: 0, y: 0 })));
  return { dx: b.x, dy: b.y, w: b.w, h: b.h };
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/**
 * Move a non auto layout frame's children by their constraints after its
 * size changed from (w0, h0). Each step is relative, so repeated calls during
 * a resize land where one call would.
 */
export function applyConstraints(store: DocStore, id: string, w0: number, h0: number) {
  const f = store.get(id);
  if (!f || f.type !== 'FRAME' || isAutoLayout(f)) return;
  const dw = f.w - w0,
    dh = f.h - h0;
  if (near(dw, 0) && near(dh, 0)) return;
  const sx = w0 ? f.w / w0 : 1,
    sy = h0 ? f.h / h0 : 1;
  for (const c of f.children) {
    const n = store.get(c)!;
    const patch: Partial<IodNode> = {};
    const axis = (pos: number, size: number, d: number, s: number, k: IodNode['constraintH']) => {
      if (k === 'MAX') return { pos: pos + d, size };
      if (k === 'CENTER') return { pos: pos + d / 2, size };
      if (k === 'STRETCH') return { pos, size: Math.max(1, size + d) };
      if (k === 'SCALE') return { pos: pos * s, size: Math.max(1, size * s) };
      return { pos, size };
    };
    const hz = axis(n.x, n.w, dw, sx, n.constraintH);
    const vt = axis(n.y, n.h, dh, sy, n.constraintV);
    patch.x = hz.pos;
    patch.y = vt.pos;
    if (n.type !== 'TEXT' || n.textAutoResize === 'HEIGHT') patch.w = hz.size;
    if (n.type !== 'TEXT' && n.type !== 'LINE') patch.h = vt.size;
    if (n.x === patch.x && n.y === patch.y && n.w === (patch.w ?? n.w) && n.h === (patch.h ?? n.h)) continue;
    const ow = n.w,
      oh = n.h;
    store.update(c, patch);
    if (n.type === 'TEXT') fitTextIn(store, c);
    if (n.type === 'FRAME') {
      if (isAutoLayout(n)) layoutFrame(store, c, new Set());
      else applyConstraints(store, c, ow, oh);
    }
  }
}

/** Size a text layer to its content, as its auto-resize mode says. */
export function fitTextIn(store: DocStore, id: string) {
  const n = store.get(id)!;
  const s = textSize(n);
  if (n.textAutoResize === 'WIDTH_AND_HEIGHT') store.update(id, { w: Math.max(1, s.w), h: s.h });
  else if (!near(n.h, s.h)) store.update(id, { h: s.h });
}

/** Set a child's size from its auto layout parent, cascading into it. */
function resizeChild(store: DocStore, id: string, w: number, h: number, hold: Set<string>) {
  const n = store.get(id)!;
  if (near(n.w, w) && near(n.h, h)) return;
  const ow = n.w,
    oh = n.h;
  if (n.type === 'TEXT') {
    store.update(id, { w, textAutoResize: 'HEIGHT' });
    fitTextIn(store, id);
    return;
  }
  store.update(id, { w, h: n.type === 'LINE' ? 0 : h });
  if (isAutoLayout(n)) layoutFrame(store, id, hold);
  else applyConstraints(store, id, ow, oh);
}

/** Lay out one auto layout frame: fill sizes, hug size, then positions. */
export function layoutFrame(store: DocStore, id: string, hold: Set<string>) {
  const f = store.get(id);
  if (!isAutoLayout(f)) return;
  const row = f!.layoutMode === 'HORIZONTAL';
  // Layers being dragged keep their slot (so the frame doesn't jump) but aren't moved.
  const items = f!.children.map((c) => store.get(c)!).filter((n) => inFlow(store, n));
  const padMain0 = row ? f!.paddingLeft : f!.paddingTop,
    padMain1 = row ? f!.paddingRight : f!.paddingBottom,
    padCross0 = row ? f!.paddingTop : f!.paddingLeft,
    padCross1 = row ? f!.paddingBottom : f!.paddingRight;
  const mainAxis = row ? 'h' : 'v',
    crossAxis = row ? 'v' : 'h';
  const hugMain = sizingOf(store, f!, mainAxis) === 'HUG',
    hugCross = sizingOf(store, f!, crossAxis) === 'HUG';
  const gap = f!.itemSpacing;

  // 1. Fill sizes (only along axes the frame itself decides).
  const fillMain = hugMain ? [] : items.filter((n) => sizingOf(store, n, mainAxis) === 'FILL' && !n.rotation);
  const fixedMain = items.filter((n) => !fillMain.includes(n)).reduce((s, n) => s + (row ? footprint(n).w : footprint(n).h), 0);
  const inner = (row ? f!.w : f!.h) - padMain0 - padMain1;
  const innerCross = (row ? f!.h : f!.w) - padCross0 - padCross1;
  const share = fillMain.length ? Math.max(1, (inner - fixedMain - (f!.spaceBetween ? 0 : gap * (items.length - 1))) / fillMain.length) : 0;
  for (const n of items) {
    if (n.rotation || hold.has(n.id)) continue;
    const fm = fillMain.includes(n);
    const fc = !hugCross && sizingOf(store, n, crossAxis) === 'FILL';
    if (!fm && !fc) continue;
    const w = row ? (fm ? share : fc ? Math.max(1, innerCross) : n.w) : fc ? Math.max(1, innerCross) : n.w;
    const h = row ? (fc ? Math.max(1, innerCross) : n.h) : fm ? share : n.h;
    resizeChild(store, n.id, w, h, hold);
  }

  // 2. Hug: the frame wraps its flow.
  const fps = items.map((n) => footprint(store.get(n.id)!));
  const sumMain = fps.reduce((s, p) => s + (row ? p.w : p.h), 0);
  const maxCross = fps.reduce((s, p) => Math.max(s, row ? p.h : p.w), 0);
  const patch: Partial<IodNode> = {};
  if (hugMain) {
    const v = Math.max(1, sumMain + gap * Math.max(0, items.length - 1) + padMain0 + padMain1);
    if (!near(v, row ? f!.w : f!.h)) patch[row ? 'w' : 'h'] = v;
  }
  if (hugCross) {
    const v = Math.max(1, maxCross + padCross0 + padCross1);
    if (!near(v, row ? f!.h : f!.w)) patch[row ? 'h' : 'w'] = v;
  }
  if (Object.keys(patch).length) store.update(id, patch);
  const main = (row ? f!.w : f!.h) - padMain0 - padMain1;
  const cross = (row ? f!.h : f!.w) - padCross0 - padCross1;

  // 3. Positions along the main axis, then across.
  let step = gap,
    at = padMain0;
  if (f!.spaceBetween && items.length > 1) step = (main - sumMain) / (items.length - 1);
  else {
    const free = main - sumMain - gap * Math.max(0, items.length - 1);
    if (f!.primaryAlign === 'CENTER') at += free / 2;
    else if (f!.primaryAlign === 'MAX') at += free;
  }
  items.forEach((n, i) => {
    const p = fps[i];
    const size = row ? p.h : p.w;
    const c = f!.counterAlign === 'CENTER' ? padCross0 + (cross - size) / 2 : f!.counterAlign === 'MAX' ? padCross0 + cross - size : padCross0;
    const px = row ? at : c,
      py = row ? c : at;
    const x = px - p.dx,
      y = py - p.dy;
    if (!hold.has(n.id) && (!near(n.x, x) || !near(n.y, y))) store.update(n.id, { x, y });
    at += (row ? p.w : p.h) + step;
  });
}

function depth(store: DocStore, id: string) {
  let d = 0;
  for (let cur = store.get(id)?.parent; cur; cur = store.get(cur)?.parent) d++;
  return d;
}

/**
 * Re-lay out every auto layout frame affected by the touched nodes: deepest
 * first so hugging frames see their children's sizes, then outermost first
 * so filled children get their parents' final sizes.
 */
export function relayout(store: DocStore, touched: Iterable<string>, hold: Set<string>) {
  const frames = new Set<string>();
  for (const id of touched) {
    for (let cur: string | null | undefined = id; cur; cur = store.get(cur)?.parent) {
      const n = store.get(cur);
      if (!n) break;
      if (isAutoLayout(n)) frames.add(cur);
    }
  }
  if (!frames.size) return;
  const order = [...frames].map((id) => ({ id, d: depth(store, id) }));
  order.sort((a, b) => b.d - a.d).forEach((f) => layoutFrame(store, f.id, hold));
  order.sort((a, b) => a.d - b.d).forEach((f) => layoutFrame(store, f.id, hold));
}
