import { useEffect, useLayoutEffect, useRef } from 'react';
import { M, Pt, ap, inv, mul, unionBounds, worldMatrix, worldBounds } from '../doc/geom';
import { gridBands } from '../doc/types';
import { familyCss } from '../render/text';
import { hexRgba } from '../render/paint';
import { Editor, PointerInfo } from '../editor/editor';
import { onImageLoad } from '../render/images';
import { drawPage, paintPicture } from '../render/renderer';
import { pathData, shapePath } from '../render/shapes';
import { isDrawStroke, strokeOutline } from '../render/brush';
import { useEditor } from './hooks';
import { isSealed } from '../editor/components';
import { gridPlan } from '../editor/layout';
import { COMPONENT_DRAG, componentForDrop } from './Assets';
import { isPlaceable } from '../fileio';
import { connectionsOn } from '../editor/prototype';

const ACCENT = '#14b8a6';
/** Components, instances and the layers inside them are marked in violet. */
const COMPONENT = '#8b5cf6';
const GUIDE = '#f43f5e';
/** Prototype connections and flow starts. */
const PROTO = '#3b82f6';
const READY = '#16a34a';
/** Kept measurements. */
const MEASURE = '#d946ef';
/** Screen boxes of the kept measurements' labels, for removing one with a click. */
const measureHits: { id: string; x: number; y: number; w: number; h: number }[] = [];
const LABEL_FONT = "500 11px Inter, 'Segoe UI', sans-serif";
const RULER = 20;

/** Tick spacing in world units that keeps labels about 80px apart on screen. */
function tickStep(zoom: number) {
  const target = 80 / zoom;
  const p = Math.pow(10, Math.floor(Math.log10(target)));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= target) ?? 10 * p;
}

function drawRulers(ctx: CanvasRenderingContext2D, ed: Editor, dpr: number) {
  const { w, h } = ed.viewport;
  const { zoom, x: cx, y: cy } = ed.cam;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#24262b';
  ctx.fillRect(0, 0, w, RULER);
  ctx.fillRect(0, 0, RULER, h);
  // Selection extent highlighted on both rulers.
  const sel = ed.selection.length ? unionBounds(ed.store, ed.selection) : null;
  if (sel) {
    ctx.fillStyle = 'rgba(20,184,166,0.28)';
    ctx.fillRect(sel.x * zoom + cx, 0, sel.w * zoom, RULER);
    ctx.fillRect(0, sel.y * zoom + cy, RULER, sel.h * zoom);
  }
  const step = tickStep(zoom);
  ctx.strokeStyle = '#4a4f57';
  ctx.fillStyle = '#9097a1';
  ctx.font = "10px Inter, 'Segoe UI', sans-serif";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.textBaseline = 'top';
  for (let v = Math.floor(-cx / zoom / step) * step; v * zoom + cx < w; v += step) {
    const sx = Math.round(v * zoom + cx) + 0.5;
    if (sx < RULER) continue;
    ctx.moveTo(sx, RULER - 6);
    ctx.lineTo(sx, RULER);
    ctx.fillText(String(Math.round(v)), sx + 3, 3);
  }
  for (let v = Math.floor(-cy / zoom / step) * step; v * zoom + cy < h; v += step) {
    const sy = Math.round(v * zoom + cy) + 0.5;
    if (sy < RULER) continue;
    ctx.moveTo(RULER - 6, sy);
    ctx.lineTo(RULER, sy);
    ctx.save();
    ctx.translate(3, sy - 3);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(String(Math.round(v)), 0, 0);
    ctx.restore();
  }
  ctx.moveTo(0, RULER - 0.5);
  ctx.lineTo(w, RULER - 0.5);
  ctx.moveTo(RULER - 0.5, 0);
  ctx.lineTo(RULER - 0.5, h);
  ctx.stroke();
  ctx.fillStyle = '#24262b';
  ctx.fillRect(0, 0, RULER, RULER);
}

/** Pen rubber band, point-editing handles and snapping guides. */
function drawToolOverlays(ctx: CanvasRenderingContext2D, ed: Editor, dpr: number) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineWidth = 1;
  const dot = (p: { x: number; y: number }, filled: boolean, r = 3.5) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = filled ? ACCENT : '#fff';
    ctx.fill();
    ctx.strokeStyle = ACCENT;
    ctx.stroke();
  };

  if (ed.insertLine) {
    // Where the dragged layer will land in the auto layout flow.
    const p1 = ed.toScreen({ x: ed.insertLine.x1, y: ed.insertLine.y1 }),
      p2 = ed.toScreen({ x: ed.insertLine.x2, y: ed.insertLine.y2 });
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.lineWidth = 1;
  }
  const gv = ed.gradientView();
  if (gv) {
    // Gradient line: white with a dark edge so it reads on any colour.
    ctx.lineCap = 'round';
    for (const [w, c] of [[3, 'rgba(0,0,0,0.35)'], [1.5, '#fff']] as const) {
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.beginPath();
      ctx.moveTo(gv.start.x, gv.start.y);
      ctx.lineTo(gv.end.x, gv.end.y);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
    const knob = (p: { x: number; y: number }, fill: string, r: number) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.shadowColor = 'rgba(0,0,0,0.4)';
      ctx.shadowBlur = 3;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r - 2, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    };
    knob(gv.start, '#fff', 6);
    knob(gv.end, '#fff', 6);
    ctx.beginPath();
    ctx.arc(gv.start.x, gv.start.y, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = ACCENT;
    ctx.fill();
    for (const st of gv.stops) knob(st.at, st.color, 5);
  }

  const pen = ed.pen;
  if (pen?.id && ed.store.get(pen.id)) {
    const pm = worldMatrix(ed.store, pen.parentId);
    const pts = pen.pts.map((p) => ed.toScreen(ap(pm, p.x, p.y)));
    const last = pen.pts[pen.pts.length - 1];
    if (ed.penHover && last && !ed.dragging) {
      const h = ed.toScreen(ed.penHover);
      const o = ed.toScreen(ap(pm, last.ox, last.oy));
      const a = pts[pts.length - 1];
      ctx.strokeStyle = ACCENT;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.bezierCurveTo(o.x, o.y, h.x, h.y, h.x, h.y);
      ctx.stroke();
    }
    if (last && (last.ox !== last.x || last.oy !== last.y)) {
      const a = pts[pts.length - 1];
      for (const [hx, hy] of [
        [last.ix, last.iy],
        [last.ox, last.oy],
      ]) {
        const q = ed.toScreen(ap(pm, hx, hy));
        ctx.strokeStyle = ACCENT;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
        dot(q, false, 2.5);
      }
    }
    pts.forEach((p, i) => dot(p, i === pts.length - 1));
  }

  const view = ed.pathView();
  if (view) {
    const n = ed.store.get(view.id)!;
    const m = mul([ed.cam.zoom, 0, 0, ed.cam.zoom, ed.cam.x, ed.cam.y], worldMatrix(ed.store, n.id));
    ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5]);
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5 / ed.cam.zoom;
    ctx.stroke(shapePath(n));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 1;
    for (const hd of view.handles) {
      ctx.strokeStyle = ACCENT;
      ctx.beginPath();
      ctx.moveTo(hd.from.x, hd.from.y);
      ctx.lineTo(hd.at.x, hd.at.y);
      ctx.stroke();
      dot(hd.at, false, 3);
    }
    view.anchors.forEach((p, i) => dot(p, i === view.sel, 4));
  }

  if (ed.guides.length) {
    ctx.strokeStyle = GUIDE;
    ctx.fillStyle = GUIDE;
    ctx.beginPath();
    for (const g of ed.guides) {
      const a = ed.toScreen({ x: g.x1, y: g.y1 }),
        b = ed.toScreen({ x: g.x2, y: g.y2 });
      const ax = Math.round(a.x) + 0.5,
        ay = Math.round(a.y) + 0.5,
        bx = Math.round(b.x) + 0.5,
        by = Math.round(b.y) + 0.5;
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      for (const [x, y] of [
        [ax, ay],
        [bx, by],
      ]) {
        ctx.moveTo(x - 2.5, y - 2.5);
        ctx.lineTo(x + 2.5, y + 2.5);
        ctx.moveTo(x + 2.5, y - 2.5);
        ctx.lineTo(x - 2.5, y + 2.5);
      }
    }
    ctx.stroke();
  }
}

interface Label {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function info(e: React.PointerEvent | React.MouseEvent, el: HTMLElement): PointerInfo {
  const r = el.getBoundingClientRect();
  const pe = 'pointerType' in e ? e : null;
  return { sx: e.clientX - r.left, sy: e.clientY - r.top, button: e.button, shift: e.shiftKey, alt: e.altKey, mod: e.ctrlKey || e.metaKey, pressure: pe?.pressure, pen: pe?.pointerType === 'pen' };
}

/** A curved arrow between two screen rects, leaving the side that faces the target. */
function connector(ctx: CanvasRenderingContext2D, a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number } | Pt) {
  const bx = 'w' in b ? b.x + b.w / 2 : b.x;
  const right = bx >= a.x + a.w / 2;
  const p1 = { x: right ? a.x + a.w : a.x, y: a.y + a.h / 2 };
  const p2 = 'w' in b ? { x: right ? b.x : b.x + b.w, y: Math.min(b.y + b.h - 8, Math.max(b.y + 8, p1.y)) } : b;
  const bend = Math.max(30, Math.abs(p2.x - p1.x) / 2) * (right ? 1 : -1);
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.bezierCurveTo(p1.x + bend, p1.y, p2.x - bend, p2.y, p2.x, p2.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(p1.x, p1.y, 3.5, 0, Math.PI * 2);
  ctx.fill();
  if ('w' in b) {
    const d = right ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(p2.x, p2.y);
    ctx.lineTo(p2.x - 8 * d, p2.y - 5);
    ctx.lineTo(p2.x - 8 * d, p2.y + 5);
    ctx.closePath();
    ctx.fill();
  }
}

/** Prototype tab: connections, flow starts and the new-connection handle. */
function drawPrototype(ctx: CanvasRenderingContext2D, ed: Editor, dpr: number) {
  const store = ed.store;
  const rectOf = (id: string) => {
    const r = unionBounds(store, [id]);
    if (!r) return null;
    const p = ed.toScreen({ x: r.x, y: r.y });
    return { x: p.x, y: p.y, w: r.w * ed.cam.zoom, h: r.h * ed.cam.zoom };
  };
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineWidth = 1.5;
  const sel = new Set(ed.selection);
  // The selection's own connections are drawn last, on top and full strength.
  const list = connectionsOn(store, ed.pageId).sort((x, y) => +sel.has(x.from) - +sel.has(y.from));
  for (const c of list) {
    const a = rectOf(c.from),
      b = rectOf(c.to);
    if (!a || !b) continue;
    ctx.globalAlpha = sel.size && !sel.has(c.from) ? 0.35 : 1;
    ctx.strokeStyle = ctx.fillStyle = PROTO;
    if (c.act.action !== 'NAVIGATE') ctx.setLineDash([5, 4]);
    connector(ctx, a, b);
    ctx.setLineDash([]);
  }
  ctx.globalAlpha = 1;
  // Flow starts: a badge above the start screen's top right corner.
  ctx.font = LABEL_FONT;
  ctx.textBaseline = 'middle';
  const stacked: Record<string, number> = {};
  for (const f of ed.flows()) {
    const r = rectOf(f.start);
    if (!r) continue;
    const k = (stacked[f.start] = (stacked[f.start] ?? 0) + 1);
    const text = '▶ ' + f.name;
    const tw = ctx.measureText(text).width + 12;
    const x = r.x + r.w - tw,
      y = r.y - 22 * k;
    ctx.fillStyle = PROTO;
    ctx.beginPath();
    ctx.roundRect(x, y, tw, 18, 4);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x + 6, y + 9.5);
  }
  // Dragging a new connection.
  const cn = ed.connecting;
  if (cn) {
    const a = rectOf(cn.from);
    const t = cn.target ? rectOf(cn.target) : null;
    ctx.strokeStyle = ctx.fillStyle = PROTO;
    if (t) {
      ctx.lineWidth = 2;
      ctx.strokeRect(t.x, t.y, t.w, t.h);
      ctx.lineWidth = 1.5;
    }
    if (a) connector(ctx, a, t ?? ed.toScreen(cn.to));
  }
  const h = ed.connectHandle();
  if (h) {
    ctx.fillStyle = PROTO;
    ctx.beginPath();
    ctx.arc(h.x, h.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(h.x - 3.5, h.y);
    ctx.lineTo(h.x + 3.5, h.y);
    ctx.moveTo(h.x, h.y - 3.5);
    ctx.lineTo(h.x, h.y + 3.5);
    ctx.stroke();
  }
}

/** Measurements: the live one (measure tool, Dev Mode, or Alt in Design) and the kept ones. */
function drawMeasurements(ctx: CanvasRenderingContext2D, ed: Editor, dpr: number) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  measureHits.length = 0;
  if (ed.showAnnotations) for (const m of ed.savedMeasures()) drawMeasureLines(ctx, ed, m.lines, MEASURE, m.id);
  // Outside the measure tool: Dev Mode always, Design while Alt is held (as in Figma), from the one selected layer.
  const live = ed.tool !== 'MEASURE' && (ed.devMode || (ed.altDown && !ed.dragging));
  const from = ed.tool === 'MEASURE' ? ed.measureFrom : live && ed.selection.length === 1 ? ed.selection[0] : null;
  const to = ed.hover;
  if (!from || !to || from === to || !ed.store.get(from) || !ed.store.get(to)) return;
  const lines = ed.measureBetween(from, to);
  if (!lines.length) return;
  // The hovered layer's box, dashed.
  const hb = worldBounds(ed.store, to);
  const p0 = ed.toScreen({ x: hb.x, y: hb.y });
  ctx.save();
  ctx.strokeStyle = GUIDE;
  ctx.setLineDash([4, 3]);
  ctx.strokeRect(p0.x + 0.5, p0.y + 0.5, hb.w * ed.cam.zoom, hb.h * ed.cam.zoom);
  ctx.restore();
  drawMeasureLines(ctx, ed, lines, GUIDE, null);
}

function drawMeasureLines(ctx: CanvasRenderingContext2D, ed: Editor, lines: { a: Pt; b: Pt; d: number }[], color: string, savedId: string | null) {
  ctx.font = LABEL_FONT;
  ctx.textBaseline = 'middle';
  for (const l of lines) {
    const a = ed.toScreen(l.a),
      b = ed.toScreen(l.b);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    // End ticks across the line.
    const vert = Math.abs(a.x - b.x) < Math.abs(a.y - b.y);
    for (const q of [a, b]) {
      if (vert) {
        ctx.moveTo(q.x - 4, q.y);
        ctx.lineTo(q.x + 4, q.y);
      } else {
        ctx.moveTo(q.x, q.y - 4);
        ctx.lineTo(q.x, q.y + 4);
      }
    }
    ctx.stroke();
    const t = String(Math.round(l.d * 100) / 100);
    const tw = ctx.measureText(t).width + 8;
    const mx = (a.x + b.x) / 2,
      my = (a.y + b.y) / 2;
    const bx = vert ? mx + 6 : mx - tw / 2,
      by = vert ? my - 8 : my + 6;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(bx, by, tw, 16, 3);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(t, bx + 4, by + 8.5);
    if (savedId) measureHits.push({ id: savedId, x: bx, y: by, w: tw, h: 16 });
  }
}

/** Slices: a dashed outline, since they draw nothing themselves. */
function drawSlices(ctx: CanvasRenderingContext2D, ed: Editor, dpr: number) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.save();
  ctx.strokeStyle = '#8c8c8c';
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  const walk = (id: string) => {
    for (const c of ed.store.get(id)?.children ?? []) {
      const n = ed.store.get(c)!;
      if (!n.visible) continue;
      if (n.type === 'SLICE') {
        const m = worldMatrix(ed.store, c);
        const q = [ap(m, 0, 0), ap(m, n.w, 0), ap(m, n.w, n.h), ap(m, 0, n.h)].map((p) => ed.toScreen(p));
        ctx.beginPath();
        q.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.stroke();
      } else walk(c);
    }
  };
  walk(ed.pageId);
  ctx.restore();
}

/** Cropping an image: the whole picture faintly, its box and corner handles. */
function drawCrop(ctx: CanvasRenderingContext2D, ed: Editor, dpr: number) {
  const c = ed.cropEdit;
  const n = c && ed.store.get(c.id);
  const f = n?.fills[c!.index];
  if (!n || f?.type !== 'IMAGE' || !f.crop) return;
  const z = ed.cam.zoom;
  const m = mul([z, 0, 0, z, ed.cam.x, ed.cam.y] as M, worldMatrix(ed.store, n.id));
  const [x, y, w, h] = [f.crop[0] * n.w, f.crop[1] * n.h, f.crop[2] * n.w, f.crop[3] * n.h];
  ctx.save();
  ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5]);
  const pic = paintPicture(ed.store, f);
  if (pic) {
    ctx.globalAlpha = 0.35;
    ctx.drawImage(pic.src, x, y, w, h);
    ctx.globalAlpha = 1;
  }
  ctx.lineWidth = 1 / z;
  ctx.strokeStyle = ACCENT;
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([4 / z, 3 / z]);
  ctx.strokeRect(0, 0, n.w, n.h);
  ctx.setLineDash([]);
  const s = 8 / z;
  for (const [hx, hy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(hx - s / 2, hy - s / 2, s, s);
    ctx.strokeRect(hx - s / 2, hy - s / 2, s, s);
  }
  ctx.restore();
}

/** The text being edited: its box, the selected characters and the caret. */
function drawTextEditing(ctx: CanvasRenderingContext2D, ed: Editor, dpr: number) {
  const t = ed.textCaret();
  if (!t) return;
  const n = ed.store.get(ed.editingText!)!;
  const z = ed.cam.zoom;
  const m = mul([z, 0, 0, z, ed.cam.x, ed.cam.y] as M, t.m);
  ctx.save();
  ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5]);
  const px = 1 / z;
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = px;
  ctx.strokeRect(0, 0, n.w, n.h);
  ctx.fillStyle = 'rgba(20,184,166,0.28)';
  for (const r of t.rects) ctx.fillRect(r.x, r.y, r.w, r.h);
  if (!t.rects.length && caretOn) {
    ctx.fillStyle = ACCENT;
    ctx.fillRect(t.caret.x - px / 2, t.caret.y, Math.max(px, 1.5 * px), t.caret.h);
  }
  ctx.restore();
}
/** Caret blink phase (toggled by a timer while a text is being edited). */
let caretOn = true;
const NL = String.fromCharCode(10);
/** The last pointer press was in the properties panel (the edited text stays open). */
let lastDownInPanel = false;
window.addEventListener('pointerdown', (e) => (lastDownInPanel = !!(e.target as Element | null)?.closest?.('.right-panel')), true);

/** The pencil stroke being drawn. */
function drawPencil(ctx: CanvasRenderingContext2D, ed: Editor, dpr: number) {
  const n = ed.pencilPreview();
  if (!n) return;
  // Drawn as it will look: brush, width profile and pressure, in world units.
  const z = ed.cam.zoom;
  ctx.save();
  ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * ed.cam.x, dpr * ed.cam.y);
  if (isDrawStroke(n)) {
    ctx.fillStyle = ed.draw.color;
    ctx.fill(new Path2D(strokeOutline(n)));
  } else {
    ctx.strokeStyle = ed.draw.color;
    ctx.lineWidth = n.strokeWeight;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(pathData(n)));
  }
  ctx.restore();
}

/** Layout grids of the visible frames on the page, over their content and clipped to them. */
/** The cells of selected grid frames (or of the grid a selected item sits in), dashed. */
function drawAutoGrids(ctx: CanvasRenderingContext2D, ed: Editor, dpr: number) {
  const store = ed.store;
  const screen: M = [ed.cam.zoom, 0, 0, ed.cam.zoom, ed.cam.x, ed.cam.y];
  const frames = new Set<string>();
  for (const id of ed.selection) {
    const n = store.get(id);
    if (n?.layoutMode === 'GRID') frames.add(id);
    const p = store.get(n?.parent);
    if (p?.layoutMode === 'GRID') frames.add(p.id);
  }
  for (const id of frames) {
    const f = store.get(id)!;
    const plan = gridPlan(store, f);
    const m = mul(screen, worldMatrix(store, id));
    const s = Math.hypot(m[0], m[1]);
    ctx.save();
    ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5]);
    ctx.strokeStyle = 'rgba(236, 72, 153, 0.8)';
    ctx.fillStyle = 'rgba(236, 72, 153, 0.06)';
    ctx.lineWidth = 1 / s;
    ctx.setLineDash([3 / s, 3 / s]);
    for (const r of plan.rows)
      for (const c of plan.cols) {
        ctx.fillRect(c.at, r.at, c.size, r.size);
        ctx.strokeRect(c.at, r.at, c.size, r.size);
      }
    ctx.restore();
  }
}

function drawLayoutGrids(ctx: CanvasRenderingContext2D, ed: Editor, dpr: number) {
  const store = ed.store;
  const screen: M = [ed.cam.zoom, 0, 0, ed.cam.zoom, ed.cam.x, ed.cam.y];
  const visit = (id: string) => {
    const n = store.get(id);
    if (!n || !n.visible) return;
    if (n.type === 'FRAME' && n.layoutGrids.some((g) => g.visible)) {
      const m = mul(screen, worldMatrix(store, id));
      const s = Math.hypot(m[0], m[1]);
      ctx.save();
      ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5]);
      ctx.beginPath();
      ctx.rect(0, 0, n.w, n.h);
      ctx.clip();
      for (const g of n.layoutGrids) {
        if (!g.visible) continue;
        ctx.fillStyle = ctx.strokeStyle = hexRgba(g.color, g.opacity);
        if (g.pattern === 'GRID') {
          // Too dense to read when cells are under 4 screen pixels.
          if (g.size * s < 4) continue;
          ctx.lineWidth = 1 / s;
          ctx.beginPath();
          for (let x = g.size; x < n.w; x += g.size) {
            ctx.moveTo(x, 0);
            ctx.lineTo(x, n.h);
          }
          for (let y = g.size; y < n.h; y += g.size) {
            ctx.moveTo(0, y);
            ctx.lineTo(n.w, y);
          }
          ctx.stroke();
        } else
          for (const b of gridBands(g.pattern === 'COLUMNS' ? n.w : n.h, g))
            if (g.pattern === 'COLUMNS') ctx.fillRect(b.start, 0, b.size, n.h);
            else ctx.fillRect(0, b.start, n.w, b.size);
      }
      ctx.restore();
    }
    n.children.forEach(visit);
  };
  ed.page().children.forEach(visit);
}

function draw(canvas: HTMLCanvasElement, ed: Editor, labels: Label[]) {
  const dpr = window.devicePixelRatio || 1;
  const ctx = canvas.getContext('2d')!;
  const { w, h } = ed.viewport;
  const page = ed.page();
  const store = ed.store;
  const cam = ed.cam;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = page.fills.find((f) => f.visible)?.color ?? '#f2f3f5';
  ctx.fillRect(0, 0, w, h);

  ctx.setTransform(dpr * cam.zoom, 0, 0, dpr * cam.zoom, dpr * cam.x, dpr * cam.y);
  drawPage(ctx, store, page.id);
  if (ed.showGrids && !ed.devMode) drawLayoutGrids(ctx, ed, dpr);
  if (!ed.devMode) drawAutoGrids(ctx, ed, dpr);

  // ---- Overlay (screen space) ----
  const screen: M = [cam.zoom, 0, 0, cam.zoom, cam.x, cam.y];
  const tint = (id: string) => {
    const n = store.get(id);
    return n && (n.isComponent || n.isComponentSet || isSealed(n)) ? COMPONENT : ACCENT;
  };
  const outline = (id: string, color: string, width: number) => {
    const n = store.get(id);
    if (!n) return;
    const m = mul(screen, worldMatrix(store, id));
    ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5]);
    ctx.strokeStyle = color;
    ctx.lineWidth = width / cam.zoom;
    if (n.type === 'GROUP' || n.type === 'TEXT' || n.type === 'FRAME') ctx.strokeRect(0, 0, n.w, n.h);
    else ctx.stroke(shapePath(n));
  };

  // Name labels: screens (frames on the page or in a section) above their
  // corner, sections as a tag inside theirs. Screen labels win a click.
  labels.length = 0;
  const sectionLabels: Label[] = [];
  const screens: string[] = [];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = LABEL_FONT;
  const walkBoard = (boardId: string) => {
    for (const id of store.get(boardId)!.children) {
      const n = store.get(id)!;
      if (!n.visible) continue;
      if (n.type === 'FRAME') screens.push(id);
      if (n.type !== 'SECTION') continue;
      const p = ed.toScreen(ap(worldMatrix(store, id), 0, 0));
      const maxW = n.w * cam.zoom - 16;
      if (maxW > 24) {
        let text = n.name;
        while (text.length > 1 && ctx.measureText(text).width > maxW - 16) text = text.slice(0, -2) + '…';
        const tw = ctx.measureText(text).width + 16;
        const selected = ed.selection.includes(id);
        ctx.fillStyle = selected ? ACCENT : ed.hover === id ? '#d4d7dc' : '#e4e6ea';
        ctx.beginPath();
        ctx.roundRect(p.x + 8, p.y + 8, tw, 20, 5);
        ctx.fill();
        ctx.fillStyle = selected ? '#fff' : '#2b2f36';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, p.x + 16, p.y + 18.5);
        sectionLabels.push({ id, x: p.x + 8, y: p.y + 8, w: tw, h: 20 });
        if (n.devReady && tw + 70 < maxW) {
          const bx = p.x + 8 + tw + 6;
          ctx.fillStyle = READY;
          ctx.beginPath();
          ctx.roundRect(bx, p.y + 10, 52, 16, 3);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.fillText('✓ Pronto', bx + 5, p.y + 18.5);
        }
      }
      walkBoard(id);
    }
  };
  walkBoard(page.id);
  ctx.textBaseline = 'bottom';
  for (const id of screens) {
    const n = store.get(id)!;
    const p = ed.toScreen(ap(worldMatrix(store, id), 0, 0));
    const maxW = Math.max(20, n.w * cam.zoom);
    const comp = n.isComponent || n.isComponentSet || isSealed(n);
    // Components and instances carry their mark before the name.
    let text = (n.isComponent || n.isComponentSet ? '❖ ' : comp ? '◇ ' : '') + n.name;
    if (n.isComponentSet) {
      // A set's edge is always shown, dashed.
      const m = worldMatrix(store, id);
      const q = [ap(m, 0, 0), ap(m, n.w, 0), ap(m, n.w, n.h), ap(m, 0, n.h)].map((pt) => ed.toScreen(pt));
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = COMPONENT;
      ctx.beginPath();
      q.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
    while (text.length > 1 && ctx.measureText(text).width > maxW) text = text.slice(0, -2) + '…';
    const tw = ctx.measureText(text).width;
    const selected = ed.selection.includes(id);
    ctx.fillStyle = comp ? COMPONENT : selected ? ACCENT : ed.hover === id ? '#3a3f47' : '#7a808b';
    ctx.fillText(text, p.x, p.y - 4);
    labels.push({ id, x: p.x, y: p.y - 18, w: tw, h: 15 });
    if (n.devReady && tw + 70 < maxW) {
      // Ready for development: a green tag after the name.
      const bx = p.x + tw + 8;
      ctx.fillStyle = READY;
      ctx.beginPath();
      ctx.roundRect(bx, p.y - 18, 52, 15, 3);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText('✓ Pronto', bx + 5, p.y - 4);
    }
  }
  labels.push(...sectionLabels);

  if (ed.dropTarget && ed.dropTarget !== page.id) outline(ed.dropTarget, ACCENT, 2);
  if (ed.hover && !ed.selection.includes(ed.hover) && !ed.dragging) outline(ed.hover, tint(ed.hover), 1.5);
  if (ed.selection.length > 1 || ed.dragging === 'move') for (const id of ed.selection) outline(id, tint(id), 1);

  const o = ed.overlay();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (o) {
    const color = ed.selection.every((id) => tint(id) === COMPONENT) ? COMPONENT : ACCENT;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    let badgeAt: { x: number; y: number };
    if (o.kind === 'line') {
      ctx.beginPath();
      ctx.moveTo(o.p1.x, o.p1.y);
      ctx.lineTo(o.p2.x, o.p2.y);
      ctx.stroke();
      for (const q of [o.p1, o.p2]) {
        ctx.beginPath();
        ctx.arc(q.x, q.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.stroke();
      }
      badgeAt = { x: (o.p1.x + o.p2.x) / 2, y: Math.max(o.p1.y, o.p2.y) + 10 };
    } else {
      ctx.beginPath();
      o.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.stroke();
      if (!ed.dragging || ed.dragging !== 'move') {
        const hp = ed.handlePoints(o);
        for (const k of ed.visibleHandles(o)) {
          const q = hp[k];
          ctx.fillStyle = '#fff';
          ctx.fillRect(q.x - 3.5, q.y - 3.5, 7, 7);
          ctx.strokeRect(q.x - 3.5, q.y - 3.5, 7, 7);
        }
      }
      const ys = o.pts.map((q) => q.y);
      badgeAt = { x: o.pts.reduce((s, q) => s + q.x, 0) / 4, y: Math.max(...ys) + 10 };
    }
    // Size badge.
    ctx.font = LABEL_FONT;
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(o.size).width + 10;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(badgeAt.x - tw / 2, badgeAt.y, tw, 17, 3);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(o.size, badgeAt.x - tw / 2 + 5, badgeAt.y + 9);
  }
  if (ed.marquee) {
    const r = ed.marquee;
    ctx.fillStyle = 'rgba(20,184,166,0.08)';
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = ACCENT;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w, r.h);
  }
  if (ed.protoMode) drawPrototype(ctx, ed, dpr);
  if (!ed.devMode) drawSlices(ctx, ed, dpr);
  drawMeasurements(ctx, ed, dpr);
  drawPencil(ctx, ed, dpr);
  drawTextEditing(ctx, ed, dpr);
  drawCrop(ctx, ed, dpr);
  drawToolOverlays(ctx, ed, dpr);
  if (ed.rulers) drawRulers(ctx, ed, dpr);
}

export function CanvasView({ onDropFiles }: { onDropFiles: (files: File[], at: Pt) => void }) {
  const ed = useEditor();
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<Label[]>([]);
  const ta = useRef<HTMLTextAreaElement>(null);

  // Keep the canvas sized to its box (device pixels).
  useLayoutEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.current!.width = Math.round(r.width * dpr);
      canvas.current!.height = Math.round(r.height * dpr);
      ed.viewport = { w: r.width, h: r.height };
      if (!ed.cameraReady && r.width > 0) {
        ed.cameraReady = true;
        ed.zoomToFit();
      } else ed.emit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ed]);

  // Redraw on every editor change (batched to one frame).
  useEffect(() => {
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => canvas.current && draw(canvas.current, ed, labels.current));
    };
    schedule();
    const off = ed.subscribe(schedule);
    const offImg = onImageLoad(schedule);
    document.fonts?.ready.then(schedule);
    return () => {
      off();
      offImg();
      cancelAnimationFrame(raf);
    };
  }, [ed]);

  // Wheel: pan, or zoom with Ctrl / pinch.
  useEffect(() => {
    const el = canvas.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const k = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) ed.zoomAt(Math.exp(-Math.max(-40, Math.min(40, e.deltaY * k)) * 0.01), e.clientX - r.left, e.clientY - r.top);
      else ed.panBy(-(e.shiftKey ? e.deltaY : e.deltaX) * k, -(e.shiftKey ? 0 : e.deltaY) * k);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ed]);

  // Focus the in-place text editor when it opens; keep the editor told where its caret is; blink it.
  useEffect(() => {
    if (!ed.editingText || !ta.current) return;
    const t = ta.current;
    t.focus();
    t.select();
    const sync = () => {
      if (document.activeElement === t) ed.setTextSel(t.selectionStart, t.selectionEnd);
    };
    document.addEventListener('selectionchange', sync);
    const blink = window.setInterval(() => {
      caretOn = document.activeElement === t ? !caretOn : true;
      ed.emit();
    }, 530);
    return () => {
      document.removeEventListener('selectionchange', sync);
      window.clearInterval(blink);
      caretOn = true;
    };
  }, [ed, ed.editingText]);
  /** A crop drag: moving the picture, or scaling it from a corner (the opposite one stays). */
  const cropDrag = useRef<{ kind: 'move' | 'scale'; start: Pt; crop: [number, number, number, number]; corner: [number, number] } | null>(null);
  const cropLocal = (sx: number, sy: number) => {
    const n = ed.store.get(ed.cropEdit!.id)!;
    const w = ed.toWorld(sx, sy);
    const p = ap(inv(worldMatrix(ed.store, n.id)), w.x, w.y);
    return { n, p };
  };
  /** Where a pointer drag inside the edited text started (character position). */
  const textDrag = useRef<number | null>(null);
  const selectText = (a: number, b: number) => {
    const t = ta.current;
    if (!t) return;
    t.focus();
    t.setSelectionRange(Math.min(a, b), Math.max(a, b), b < a ? 'backward' : 'forward');
    caretOn = true;
    ed.setTextSel(a, b);
  };

  const onDown = (e: React.PointerEvent) => {
    const el = canvas.current!;
    el.setPointerCapture(e.pointerId);
    const p = info(e, el);
    if (ed.cropEdit && e.button === 0 && !ed.spaceDown) {
      const { n, p: lp } = cropLocal(p.sx, p.sy);
      const f = n.fills[ed.cropEdit.index];
      if (f?.crop) {
        const [x, y, w, h] = [f.crop[0] * n.w, f.crop[1] * n.h, f.crop[2] * n.w, f.crop[3] * n.h];
        const tol = 8 / ed.cam.zoom;
        const corners: [number, number][] = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]];
        const hit = corners.findIndex(([cx, cy]) => Math.abs(lp.x - cx) <= tol && Math.abs(lp.y - cy) <= tol);
        if (hit >= 0) {
          cropDrag.current = { kind: 'scale', start: lp, crop: f.crop, corner: corners[3 - hit] };
          return;
        }
        if (lp.x >= x && lp.x <= x + w && lp.y >= y && lp.y <= y + h) {
          cropDrag.current = { kind: 'move', start: lp, crop: f.crop, corner: [0, 0] };
          return;
        }
      }
    }
    if (ed.editingText && e.button === 0 && ed.onEditingText(ed.toWorld(p.sx, p.sy))) {
      // Inside the text being edited: place the caret, pick a word (double) or paragraph (triple).
      const i = ed.textIndexAt(ed.toWorld(p.sx, p.sy)) ?? 0;
      const text = ed.store.get(ed.editingText)!.text;
      if (e.detail === 2) {
        const w = ed.wordAround(i);
        selectText(w.a, w.b);
      } else if (e.detail >= 3) {
        const a = text.lastIndexOf(NL, i - 1) + 1;
        const b = text.indexOf(NL, i);
        selectText(a, b < 0 ? text.length : b);
      } else {
        const t = ta.current!;
        const anchor = e.shiftKey ? (t.selectionDirection === 'backward' ? t.selectionEnd : t.selectionStart) : i;
        textDrag.current = anchor;
        selectText(anchor, i);
      }
      return;
    }
    if (ed.tool === 'MEASURE' && e.button === 0) {
      const hit = measureHits.find((h) => p.sx >= h.x && p.sx <= h.x + h.w && p.sy >= h.y && p.sy <= h.y + h.h);
      if (hit) return ed.removeMeasure(hit.id);
    }
    if (ed.picking && e.button === 0 && !ed.spaceDown && !ed.overlayHit(p.sx, p.sy)) {
      const label = labels.current.find((l) => p.sx >= l.x && p.sx <= l.x + l.w && p.sy >= l.y && p.sy <= l.y + l.h);
      if (label) return ed.devMode ? ed.select([label.id]) : ed.startMove(label.id, p);
    }
    ed.pointerDown(p);
  };
  const onMove = (e: React.PointerEvent) => {
    const el = canvas.current!;
    const p = info(e, el);
    const cd = cropDrag.current;
    if (cd && ed.cropEdit) {
      const { n, p: lp } = cropLocal(p.sx, p.sy);
      const [x0, y0, w0, h0] = cd.crop;
      if (cd.kind === 'move') {
        ed.setCrop([x0 + (lp.x - cd.start.x) / n.w, y0 + (lp.y - cd.start.y) / n.h, w0, h0]);
      } else {
        // Keep the picture's proportions; the corner opposite the handle stays put.
        const [ax, ay] = cd.corner;
        const k = Math.max(Math.abs(lp.x - ax) / (w0 * n.w), Math.abs(lp.y - ay) / (h0 * n.h), 0.02);
        const nw = w0 * n.w * k,
          nh = h0 * n.h * k;
        const nx = lp.x < ax ? ax - nw : ax,
          ny = lp.y < ay ? ay - nh : ay;
        ed.setCrop([nx / n.w, ny / n.h, nw / n.w, nh / n.h]);
      }
      el.style.cursor = cd.kind === 'move' ? 'move' : 'nwse-resize';
      return;
    }
    if (textDrag.current != null) {
      const i = ed.textIndexAt(ed.toWorld(p.sx, p.sy));
      if (i != null) selectText(textDrag.current, i);
      el.style.cursor = 'text';
      return;
    }
    if (ed.editingText && ed.onEditingText(ed.toWorld(p.sx, p.sy))) {
      el.style.cursor = 'text';
      return;
    }
    ed.pointerMove(p);
    if (!ed.dragging) {
      const label = ed.picking && labels.current.find((l) => p.sx >= l.x && p.sx <= l.x + l.w && p.sy >= l.y && p.sy <= l.y + l.h);
      if (label && ed.hover !== label.id) {
        ed.hover = label.id;
        ed.emit();
      }
    }
    el.style.cursor = ed.cursorAt(p.sx, p.sy);
  };
  const onUp = (e: React.PointerEvent) => {
    if (cropDrag.current) {
      cropDrag.current = null;
      return;
    }
    if (textDrag.current != null) {
      textDrag.current = null;
      return;
    }
    ed.pointerUp(info(e, canvas.current!));
  };

  // In-place text editor geometry.
  const editing = ed.editingText ? ed.store.get(ed.editingText) : null;
  let taStyle: React.CSSProperties | undefined;
  if (editing) {
    const m = worldMatrix(ed.store, editing.id);
    const p = ed.toScreen(ap(m, 0, 0));
    const rot = (Math.atan2(m[1], m[0]) * 180) / Math.PI;
    const z = ed.cam.zoom;
    const fill = editing.fills.find((f) => f.visible);
    taStyle = {
      left: p.x,
      top: p.y,
      width: editing.textAutoResize !== 'WIDTH_AND_HEIGHT' ? editing.w * z : Math.max(editing.w, 4) * z + editing.fontSize * z,
      height: editing.h * z + 2,
      transform: rot ? `rotate(${rot}deg)` : undefined,
      font: `${editing.fontWeight} ${editing.fontSize * z}px ${familyCss(editing.fontFamily)}`,
      lineHeight: editing.lineHeight,
      textAlign: editing.textAlign.toLowerCase() as 'left' | 'center' | 'right',
      color: fill ? fill.color : '#000',
      opacity: fill ? fill.opacity * editing.opacity : 1,
    };
  }

  return (
    <div
      className="canvas-wrap"
      ref={wrap}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(COMPONENT_DRAG) || [...e.dataTransfer.items].some((i) => i.kind === 'file')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        const data = e.dataTransfer.getData(COMPONENT_DRAG);
        if (data) {
          // A component dragged from the assets list (a library's is copied into the file first): an instance centred where it lands.
          e.preventDefault();
          const comp = componentForDrop(ed.store, data);
          const r = wrap.current!.getBoundingClientRect();
          if (comp) ed.createInstance(comp, ed.toWorld(e.clientX - r.left, e.clientY - r.top));
          return;
        }
        const files = [...e.dataTransfer.files].filter(isPlaceable);
        if (!files.length) return;
        e.preventDefault();
        const r = wrap.current!.getBoundingClientRect();
        onDropFiles(files, ed.toWorld(e.clientX - r.left, e.clientY - r.top));
      }}
    >
      <canvas
        ref={canvas}
        className="canvas"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={(e) => !ed.editingText && ed.doubleClick(info(e, canvas.current!))}
        onMouseDown={(e) => {
          // Clicks inside the edited text must not take the focus from its input box.
          const r = canvas.current!.getBoundingClientRect();
          if (ed.editingText && ed.onEditingText(ed.toWorld(e.clientX - r.left, e.clientY - r.top))) e.preventDefault();
        }}
        onPointerLeave={() => {
          if (ed.hover && !ed.dragging) {
            ed.hover = null;
            ed.emit();
          }
        }}
        onContextMenu={(e) => e.preventDefault()}
      />
      {editing && (
        <textarea
          ref={ta}
          className="text-edit"
          style={taStyle}
          value={editing.text}
          spellCheck={false}
          onChange={(e) => ed.setText(editing.id, e.target.value)}
          onSelect={(e) => ed.setTextSel(e.currentTarget.selectionStart, e.currentTarget.selectionEnd)}
          onBlur={() => {
            // Styling the selected characters from the properties panel keeps the text open.
            if (lastDownInPanel) return;
            ed.finishTextEdit();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            caretOn = true;
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
              e.preventDefault();
              ed.finishTextEdit();
              return;
            }
            const mod = e.ctrlKey || e.metaKey;
            const k = e.key.toLowerCase();
            const toggle = !mod || e.altKey
              ? null
              : k === 'b' && !e.shiftKey ? 'bold'
              : k === 'i' && !e.shiftKey ? 'italic'
              : k === 'u' && !e.shiftKey ? 'underline'
              : k === 'x' && e.shiftKey ? 'strike'
              : e.code === 'Digit8' && e.shiftKey ? 'bullet'
              : e.code === 'Digit7' && e.shiftKey ? 'number'
              : null;
            if (toggle) {
              e.preventDefault();
              ed.toggleTextStyle(toggle);
            }
          }}
        />
      )}
    </div>
  );
}
