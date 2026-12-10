// Auto layout (rows, columns, wrapping and grids) and constraints. The store runs relayout() at the end of every
// transaction with the nodes it touched, so the document is always laid out
// and undo records the laid-out state in the same step.
import { boundsOf, corners, localMatrix } from '../doc/geom';
import { DocStore } from '../doc/store';
import { GridTrack, IodNode, LayoutAlign, Sizing, flexTrack } from '../doc/types';
import { textSize } from '../render/shapes';
import { layoutText } from '../render/text';

export const isAutoLayout = (n: IodNode | undefined) => !!n && n.type === 'FRAME' && n.layoutMode !== 'NONE';

/** Whether `n` takes part in its parent's auto layout flow. */
export function inFlow(store: DocStore, n: IodNode, hold?: Set<string>) {
  return n.visible && !n.layoutAbsolute && isAutoLayout(store.get(n.parent)) && !hold?.has(n.id);
}

/** Width sizing as it behaves: text width follows its auto-resize mode unless it fills. */
export function sizingOf(store: DocStore, n: IodNode, axis: 'h' | 'v'): Sizing {
  const s = axis === 'h' ? n.sizingH : n.sizingV;
  if (s === 'FILL') return inFlow(store, n) ? 'FILL' : 'FIXED';
  if (n.type === 'TEXT') return n.textAutoResize === 'NONE' ? 'FIXED' : axis === 'v' || n.textAutoResize === 'WIDTH_AND_HEIGHT' ? 'HUG' : 'FIXED';
  if (s === 'HUG') return isAutoLayout(n) ? 'HUG' : 'FIXED';
  return 'FIXED';
}

/** A layer's width or height within its min and max (the min wins, as in CSS). */
export const clampW = (n: IodNode, w: number) => Math.max(n.minW ?? 0, Math.min(n.maxW ?? Infinity, w));
export const clampH = (n: IodNode, h: number) => Math.max(n.minH ?? 0, Math.min(n.maxH ?? Infinity, h));

/** How much of a stroke lies outside a layer's box. */
function strokeOut(n: IodNode) {
  if (!n.strokes.some((p) => p.visible) || n.strokeWeight <= 0) return 0;
  const open = n.type === 'LINE' || (n.type === 'VECTOR' && !n.closed);
  return open || n.strokeAlign === 'CENTER' ? n.strokeWeight / 2 : n.strokeAlign === 'OUTSIDE' ? n.strokeWeight : 0;
}
/** How much of a frame's stroke lies inside it. */
function strokeIn(n: IodNode) {
  if (!n.strokes.some((p) => p.visible) || n.strokeWeight <= 0) return 0;
  return n.strokeAlign === 'INSIDE' ? n.strokeWeight : n.strokeAlign === 'CENTER' ? n.strokeWeight / 2 : 0;
}

/** Padding of an auto layout frame, with room for its stroke when strokes are included. */
export function paddingOf(f: IodNode) {
  const k = f.strokesIncluded ? strokeIn(f) : 0;
  return { t: f.paddingTop + k, r: f.paddingRight + k, b: f.paddingBottom + k, l: f.paddingLeft + k };
}

/** The box a child occupies in its parent (its rotated bounds, plus its stroke when included), relative to its x/y. */
function footprint(n: IodNode, f: IodNode) {
  const e = f.strokesIncluded ? strokeOut(n) : 0;
  if (!n.rotation) return { dx: -e, dy: -e, w: n.w + 2 * e, h: n.h + 2 * e };
  const b = boundsOf(corners(n, localMatrix({ ...n, x: 0, y: 0 })));
  return { dx: b.x - e, dy: b.y - e, w: b.w + 2 * e, h: b.h + 2 * e };
}

/** Distance from a layer's top to its first text baseline (null when it has no text). */
export function baselineOf(store: DocStore, n: IodNode): number | null {
  if (n.type === 'TEXT') {
    const L = layoutText(n);
    const l = L.lines[0];
    return l ? L.offsetY + l.top + l.baseline : null;
  }
  if (n.type !== 'FRAME' && n.type !== 'GROUP') return null;
  for (const c of n.children) {
    const k = store.get(c);
    if (!k || !k.visible || k.rotation) continue;
    const b = baselineOf(store, k);
    if (b != null) return k.y + b;
  }
  return null;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/**
 * Move a frame's children by their constraints after its size changed from
 * (w0, h0); in auto layout frames only the absolutely placed children follow
 * them. Each step is relative, so repeated calls during a resize land where
 * one call would.
 */
export function applyConstraints(store: DocStore, id: string, w0: number, h0: number) {
  const f = store.get(id);
  if (!f || f.type !== 'FRAME') return;
  const dw = f.w - w0,
    dh = f.h - h0;
  if (near(dw, 0) && near(dh, 0)) return;
  const sx = w0 ? f.w / w0 : 1,
    sy = h0 ? f.h / h0 : 1;
  for (const c of f.children) {
    const n = store.get(c)!;
    if (inFlow(store, n)) continue;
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
    if (n.type !== 'TEXT' || n.textAutoResize !== 'WIDTH_AND_HEIGHT') patch.w = hz.size;
    if ((n.type !== 'TEXT' || n.textAutoResize === 'NONE') && n.type !== 'LINE') patch.h = vt.size;
    if (n.x === patch.x && n.y === patch.y && n.w === (patch.w ?? n.w) && n.h === (patch.h ?? n.h)) continue;
    const ow = n.w,
      oh = n.h;
    store.update(c, patch);
    if (n.type === 'TEXT') fitTextIn(store, c);
    if (n.type === 'FRAME') {
      applyConstraints(store, c, ow, oh);
      if (isAutoLayout(n)) layoutFrame(store, c, new Set());
    }
  }
}

/** Size a text layer to its content, as its auto-resize mode says. */
export function fitTextIn(store: DocStore, id: string) {
  const n = store.get(id)!;
  if (n.textAutoResize === 'NONE') return;
  const s = textSize(n);
  if (n.textAutoResize === 'WIDTH_AND_HEIGHT') store.update(id, { w: Math.max(1, s.w), h: s.h });
  else if (!near(n.h, s.h)) store.update(id, { h: s.h });
}

/** Set a child's size from its auto layout parent (within its limits), cascading into it. */
function resizeChild(store: DocStore, id: string, w: number, h: number, hold: Set<string>) {
  const n = store.get(id)!;
  w = Math.max(1, clampW(n, w));
  h = Math.max(1, clampH(n, h));
  if (near(n.w, w) && near(n.h, h)) return;
  const ow = n.w,
    oh = n.h;
  if (n.type === 'TEXT') {
    store.update(id, n.textAutoResize === 'NONE' ? { w, h } : { w, textAutoResize: 'HEIGHT' });
    fitTextIn(store, id);
    return;
  }
  store.update(id, { w, h: n.type === 'LINE' ? 0 : h });
  applyConstraints(store, id, ow, oh);
  if (isAutoLayout(n)) layoutFrame(store, id, hold);
}

/**
 * Equal shares of `free` for items with limits, like CSS flexible sizes: each
 * round freezes the items whose limit wins overall (the min ones when clamping
 * adds space, the max ones when it takes space away), and the rest share again.
 */
function share(free: number, items: { min: number; max: number }[]): number[] {
  const out = new Array<number>(items.length).fill(0);
  let open = items.map((_, i) => i);
  while (open.length) {
    const each = Math.max(1, free / open.length);
    const clamped = open.map((i) => Math.max(items[i].min, Math.min(items[i].max, each)));
    const diff = clamped.reduce((s, v) => s + v - each, 0);
    if (Math.abs(diff) < 1e-9) {
      open.forEach((i, k) => (out[i] = clamped[k]));
      break;
    }
    const frozen = open.filter((_, k) => (diff > 0 ? clamped[k] > each : clamped[k] < each));
    for (const i of frozen) {
      out[i] = clamped[open.indexOf(i)];
      free -= out[i];
    }
    open = open.filter((i) => !frozen.includes(i));
  }
  return out;
}

/** Lay out one auto layout frame. */
export function layoutFrame(store: DocStore, id: string, hold: Set<string>) {
  const f = store.get(id);
  if (!isAutoLayout(f)) return;
  if (f!.layoutMode === 'GRID') layoutGrid(store, f!, hold);
  else layoutFlow(store, f!, hold);
}

const alignAt = (a: LayoutAlign | 'BASELINE', free: number) => (a === 'CENTER' ? free / 2 : a === 'MAX' ? free : 0);

/** Rows and columns: fill sizes, line breaks (wrap), hug size, then positions. */
function layoutFlow(store: DocStore, f: IodNode, hold: Set<string>) {
  const row = f.layoutMode === 'HORIZONTAL';
  const P = paddingOf(f);
  const [pm0, pm1, pc0, pc1] = row ? [P.l, P.r, P.t, P.b] : [P.t, P.b, P.l, P.r];
  const mainAxis = row ? 'h' : 'v',
    crossAxis = row ? 'v' : 'h';
  const hugMain = sizingOf(store, f, mainAxis) === 'HUG',
    hugCross = sizingOf(store, f, crossAxis) === 'HUG';
  const wrap = row && f.layoutWrap && !hugMain;
  const gap = f.itemSpacing;
  // Layers being dragged keep their slot (so the frame doesn't jump) but aren't moved.
  const items = f.children.map((c) => store.get(c)!).filter((n) => inFlow(store, n));
  const cur = (n: IodNode) => store.get(n.id)!;
  const fpMain = (n: IodNode) => (row ? footprint(cur(n), f).w : footprint(cur(n), f).h);
  const fpCross = (n: IodNode) => (row ? footprint(cur(n), f).h : footprint(cur(n), f).w);
  const minMain = (n: IodNode) => (row ? n.minW : n.minH) ?? 0;
  const maxMain = (n: IodNode) => (row ? n.maxW : n.maxH) ?? Infinity;
  const isFillMain = (n: IodNode) => !hugMain && !n.rotation && sizingOf(store, n, mainAxis) === 'FILL';
  const isFillCross = (n: IodNode) => !n.rotation && sizingOf(store, n, crossAxis) === 'FILL';
  const inner = (row ? f.w : f.h) - pm0 - pm1;

  // 1. Lines: everything on one, or as many as wrapping needs (fill items count at their minimum).
  const lines: IodNode[][] = [];
  if (!wrap) lines.push(items);
  else {
    let line: IodNode[] = [],
      used = 0;
    for (const n of items) {
      const size = isFillMain(n) ? minMain(n) : fpMain(n);
      if (line.length && used + gap + size > inner + 1e-6) {
        lines.push(line);
        line = [];
        used = 0;
      }
      used += (line.length ? gap : 0) + size;
      line.push(n);
    }
    if (line.length) lines.push(line);
  }

  // 2. Fill along the main axis: each line shares what its fixed items leave.
  for (const line of lines) {
    const fill = line.filter(isFillMain);
    if (!fill.length) continue;
    const fixed = line.filter((n) => !fill.includes(n)).reduce((s, n) => s + fpMain(n), 0);
    const free = inner - fixed - (f.spaceBetween ? 0 : gap * (line.length - 1));
    const sizes = share(free, fill.map((n) => ({ min: minMain(n), max: maxMain(n) })));
    fill.forEach((n, i) => {
      if (hold.has(n.id)) return;
      const c = cur(n);
      resizeChild(store, n.id, row ? sizes[i] : c.w, row ? c.h : sizes[i], hold);
    });
  }

  // 3. Each line's height (width in columns), with baselines lined up across a row.
  const baseline = row && f.counterAlign === 'BASELINE';
  const base = (n: IodNode) => {
    const c = cur(n);
    const b = !c.rotation ? baselineOf(store, c) : null;
    return (b ?? c.h) - footprint(c, f).dy;
  };
  const lineInfo = lines.map((line) => {
    const sized = line.filter((n) => !isFillCross(n));
    const pool = sized.length ? sized : line;
    if (baseline) {
      const above = Math.max(0, ...pool.map(base));
      const below = Math.max(0, ...pool.map((n) => fpCross(n) - base(n)));
      return { size: above + below, above };
    }
    return { size: Math.max(0, ...pool.map(fpCross)), above: 0 };
  });

  // 4. Hug: the frame wraps its lines (within its own limits).
  const lineMain = (line: IodNode[]) => line.reduce((s, n) => s + fpMain(n), 0) + gap * Math.max(0, line.length - 1);
  const crossSpacing = f.counterSpacing;
  const patch: Partial<IodNode> = {};
  const setSize = (axis: 'w' | 'h', v: number) => {
    const c = Math.max(1, axis === 'w' ? clampW(f, v) : clampH(f, v));
    if (!near(c, f[axis])) patch[axis] = c;
  };
  if (hugMain) setSize(row ? 'w' : 'h', Math.max(0, ...lines.map(lineMain)) + pm0 + pm1);
  else setSize(row ? 'w' : 'h', row ? f.w : f.h);
  if (hugCross) setSize(row ? 'h' : 'w', lineInfo.reduce((s, l) => s + l.size, 0) + crossSpacing * Math.max(0, lines.length - 1) * (wrap ? 1 : 0) + pc0 + pc1);
  else setSize(row ? 'h' : 'w', row ? f.h : f.w);
  if (Object.keys(patch).length) {
    const ow = f.w,
      oh = f.h;
    store.update(f.id, patch);
    applyConstraints(store, f.id, ow, oh);
  }
  const fr = store.get(f.id)!;
  const main = (row ? fr.w : fr.h) - pm0 - pm1;
  const cross = (row ? fr.h : fr.w) - pc0 - pc1;
  // Without wrapping the single line is the frame: fill items match it even when a hugging sibling overflows.
  if (!wrap && lineInfo[0]) lineInfo[0].size = cross;

  // 5. Fill across: the line's height (or the frame's, without wrapping).
  lines.forEach((line, li) => {
    for (const n of line) {
      if (!isFillCross(n) || hold.has(n.id)) continue;
      const size = lineInfo[li].size;
      const c = cur(n);
      resizeChild(store, n.id, row ? c.w : size, row ? size : c.h, hold);
    }
  });

  // 6. Positions: lines across, items along each line.
  const total = lineInfo.reduce((s, l) => s + l.size, 0);
  let lineStep = crossSpacing,
    lineAt = pc0;
  if (wrap) {
    if (f.counterSpaceBetween && lines.length > 1) lineStep = (cross - total) / (lines.length - 1);
    else lineAt += alignAt(f.counterAlign, cross - total - crossSpacing * Math.max(0, lines.length - 1));
  }
  lines.forEach((line, li) => {
    const L = lineInfo[li];
    const sum = line.reduce((s, n) => s + fpMain(n), 0);
    let step = gap,
      at = pm0;
    if (f.spaceBetween && line.length > 1) step = (main - sum) / (line.length - 1);
    else at += alignAt(f.primaryAlign, main - sum - gap * Math.max(0, line.length - 1));
    for (const n of line) {
      const c = cur(n);
      const p = footprint(c, f);
      const size = row ? p.h : p.w;
      const off = baseline ? L.above - base(c) : alignAt(f.counterAlign, L.size - size);
      const ca = lineAt + off;
      const x = (row ? at : ca) - p.dx,
        y = (row ? ca : at) - p.dy;
      if (!hold.has(n.id) && (!near(c.x, x) || !near(c.y, y))) store.update(n.id, { x, y });
      at += (row ? p.w : p.h) + step;
    }
    lineAt += L.size + lineStep;
  });
}

// ---- Grid ----------------------------------------------------------------------
export interface GridPlan {
  /** Column x and width, row y and height (frame-local). */
  cols: { at: number; size: number }[];
  rows: { at: number; size: number }[];
  /** Where each item in the grid sits. */
  cells: Map<string, { r: number; c: number; rs: number; cs: number }>;
  /** Rows the items need (more than the frame has when they overflow). */
  rowTracks: GridTrack[];
}

/** Size tracks: fixed ones as set, hug ones to their content, flexible ones share what is left (or hug when the frame hugs). */
function sizeTracks(tracks: GridTrack[], avail: number | null, gap: number, items: { start: number; span: number; size: number }[]): number[] {
  const out = tracks.map((t) => (t.size === 'FIXED' ? t.value : 0));
  const grows = (i: number) => tracks[i].size === 'HUG' || (tracks[i].size === 'FLEX' && avail == null);
  // Content of single-track items first, then spanning items spread over their growing tracks.
  for (const it of items) if (it.span === 1 && it.start < out.length && tracks[it.start].size !== 'FIXED') out[it.start] = Math.max(out[it.start], it.size);
  for (const it of items) {
    if (it.span === 1) continue;
    const idx = Array.from({ length: it.span }, (_, k) => it.start + k).filter((i) => i < out.length);
    const have = idx.reduce((s, i) => s + out[i], 0) + gap * (idx.length - 1);
    const room = idx.filter(grows);
    if (it.size > have && room.length) for (const i of room) out[i] += (it.size - have) / room.length;
  }
  if (avail != null) {
    const flex = tracks.map((t, i) => (t.size === 'FLEX' ? i : -1)).filter((i) => i >= 0);
    const weights = flex.reduce((s, i) => s + Math.max(0.0001, tracks[i].value), 0);
    const used = out.reduce((s, v, i) => s + (tracks[i].size === 'FLEX' ? 0 : v), 0) + gap * Math.max(0, tracks.length - 1);
    const free = Math.max(0, avail - used);
    for (const i of flex) out[i] = Math.max(out[i], (free * Math.max(0.0001, tracks[i].value)) / weights);
  }
  return out;
}

/** Where a grid frame's items go and how big its rows and columns are, from the current sizes. */
export function gridPlan(store: DocStore, f: IodNode): GridPlan {
  const P = paddingOf(f);
  const cols = f.gridColumns.length ? f.gridColumns : [flexTrack()];
  const rowTracks = [...(f.gridRows.length ? f.gridRows : [flexTrack()])];
  const nc = cols.length;
  const items = f.children.map((c) => store.get(c)!).filter((n) => inFlow(store, n));
  const taken: boolean[][] = [];
  const free = (r: number, c: number, rs: number, cs: number) => {
    for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) if (taken[i]?.[j]) return false;
    return true;
  };
  const take = (r: number, c: number, rs: number, cs: number) => {
    for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) (taken[i] ??= [])[j] = true;
  };
  const cells = new Map<string, { r: number; c: number; rs: number; cs: number }>();
  // Items with a set cell first, then the rest in reading order.
  for (const n of items) {
    if (n.gridRow == null || n.gridCol == null) continue;
    const cs = Math.min(n.gridColSpan, nc);
    const c = Math.min(n.gridCol, nc - cs);
    cells.set(n.id, { r: n.gridRow, c, rs: n.gridRowSpan, cs });
    take(n.gridRow, c, n.gridRowSpan, cs);
  }
  for (const n of items) {
    if (cells.has(n.id)) continue;
    const cs = Math.min(n.gridColSpan, nc),
      rs = n.gridRowSpan;
    for (let r = 0; ; r++) {
      const c = Array.from({ length: nc - cs + 1 }, (_, k) => k).find((k) => free(r, k, rs, cs));
      if (c != null) {
        cells.set(n.id, { r, c, rs, cs });
        take(r, c, rs, cs);
        break;
      }
    }
  }
  const need = Math.max(rowTracks.length, ...[...cells.values()].map((p) => p.r + p.rs));
  while (rowTracks.length < need) rowTracks.push({ ...rowTracks[rowTracks.length - 1] });

  const gapX = f.itemSpacing,
    gapY = f.counterSpacing;
  const hugW = sizingOf(store, f, 'h') === 'HUG',
    hugH = sizingOf(store, f, 'v') === 'HUG';
  const fp = (n: IodNode) => footprint(n, f);
  const widths = sizeTracks(
    cols,
    hugW ? null : f.w - P.l - P.r,
    gapX,
    items.filter((n) => sizingOf(store, n, 'h') !== 'FILL').map((n) => ({ start: cells.get(n.id)!.c, span: cells.get(n.id)!.cs, size: fp(n).w })),
  );
  const heights = sizeTracks(
    rowTracks,
    hugH ? null : f.h - P.t - P.b,
    gapY,
    items.filter((n) => sizingOf(store, n, 'v') !== 'FILL').map((n) => ({ start: cells.get(n.id)!.r, span: cells.get(n.id)!.rs, size: fp(n).h })),
  );
  const place = (sizes: number[], start: number, gap: number) => {
    let at = start;
    return sizes.map((size) => {
      const t = { at, size };
      at += size + gap;
      return t;
    });
  };
  return { cols: place(widths, P.l, gapX), rows: place(heights, P.t, gapY), cells, rowTracks };
}

/** The box a cell span covers. */
export function cellBox(plan: GridPlan, p: { r: number; c: number; rs: number; cs: number }) {
  const c0 = plan.cols[p.c],
    c1 = plan.cols[Math.min(plan.cols.length - 1, p.c + p.cs - 1)];
  const r0 = plan.rows[p.r],
    r1 = plan.rows[Math.min(plan.rows.length - 1, p.r + p.rs - 1)];
  return { x: c0.at, y: r0.at, w: c1.at + c1.size - c0.at, h: r1.at + r1.size - r0.at };
}

/** Grid: place items in cells, size the tracks, fill cells, hug, then position. */
function layoutGrid(store: DocStore, f: IodNode, hold: Set<string>) {
  let plan = gridPlan(store, f);
  if (plan.rowTracks.length !== f.gridRows.length) store.update(f.id, { gridRows: plan.rowTracks });
  // Fill items take their cells' size.
  for (const [id, p] of plan.cells) {
    const n = store.get(id)!;
    if (hold.has(id) || n.rotation) continue;
    const fw = sizingOf(store, n, 'h') === 'FILL',
      fh = sizingOf(store, n, 'v') === 'FILL';
    if (!fw && !fh) continue;
    const box = cellBox(plan, p);
    resizeChild(store, id, fw ? box.w : n.w, fh ? box.h : n.h, hold);
  }
  plan = gridPlan(store, f);
  // Hug: the frame wraps its tracks.
  const P = paddingOf(f);
  const last = <T extends { at: number; size: number }>(t: T[]) => t[t.length - 1];
  const patch: Partial<IodNode> = {};
  const w = Math.max(1, clampW(f, sizingOf(store, f, 'h') === 'HUG' ? last(plan.cols).at + last(plan.cols).size + P.r : f.w));
  const h = Math.max(1, clampH(f, sizingOf(store, f, 'v') === 'HUG' ? last(plan.rows).at + last(plan.rows).size + P.b : f.h));
  if (!near(w, f.w)) patch.w = w;
  if (!near(h, f.h)) patch.h = h;
  if (Object.keys(patch).length) {
    const ow = f.w,
      oh = f.h;
    store.update(f.id, patch);
    applyConstraints(store, f.id, ow, oh);
    plan = gridPlan(store, store.get(f.id)!);
  }
  for (const [id, p] of plan.cells) {
    const n = store.get(id)!;
    if (hold.has(id)) continue;
    const box = cellBox(plan, p);
    const q = footprint(n, f);
    const x = box.x + alignAt(n.gridAlignH, box.w - q.w) - q.dx,
      y = box.y + alignAt(n.gridAlignV, box.h - q.h) - q.dy;
    if (!near(n.x, x) || !near(n.y, y)) store.update(id, { x, y });
  }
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
