import {
  M,
  Pt,
  Rect,
  T,
  ap,
  boundsOf,
  centreToLocal,
  corners,
  inv,
  localMatrix,
  mul,
  normDeg,
  parentMatrix,
  placeFromWorld,
  rectContains,
  rectsIntersect,
  unionBounds,
  worldBounds,
  worldMatrix,
} from '../doc/geom';
import { DocStore } from '../doc/store';
import { SLOT_KEY, SLOT_TYPE, StyleSlot, fontOf, slotApplies, styleById, styleValues, stylesOf } from './styles';
import { cleanPart, formatVariantName, parseVariantName, pickVariant, setOf, boundLayers, valuesOf, variantProps, variantsOf } from './variants';
import { BooleanOp, BrushType, CommentThread, ComponentProp, MAX_AUTHOR, MAX_COMMENT, MAX_MESSAGES, MAX_THREADS, MAX_ANNOTATION, MAX_MEASURES, DEFAULT_TEXT_FONT, RUN_KEYS, RunStyle, Interaction, IodNode, Flow, makeInteraction, MAX_ACTIONS, ProtoAction, TriggerType, Style, StyleType, VarCollection, VarType, VarValue, Variable, defaultEffect, NodeType, Paint, ShapeTool, TYPE_LABEL, VPoint, paintOrder, MAX_GRID_TRACKS, flexTrack, isBoard, isGradient, isGroupLike, makeNode, newId, solid } from '../doc/types';
import { computeBoolean, outlineContours } from '../render/boolean';
import { allActions, destValid, isScreen, screenOf, screensOf, toScreen } from './prototype';
import { BINDABLE, bindable, collectionsOf, findVar } from './variables';
import { applyConstraints, cellBox, gridPlan, inFlow, isAutoLayout, paddingOf } from './layout';
import { canHostInstance, canPlace, detachInstance, instanceNodes, isInstance, isMirror, isSealed, isTopInstance, rebaseCopy, resetOverrides, swapInstance } from './components';
import { anchor, localPoints, nearestOnPath, normalize, pathBounds, splitSegment, toggleSmooth } from '../doc/vector';
import { hitShape, textSize } from '../render/shapes';
import { imagePlacement, paintPicture } from '../render/renderer';
import { pressureProfile } from '../render/brush';
import { installNormalize } from './normalize';
import { importSvg } from './svgimport';
import { caretAt, indexAt, layoutText, rangeRects, wordAt } from '../render/text';
import { baseStyle, cleanRuns, dropRunKeys, paragraphs, paragraphSpan, shiftRuns, styleAt, styleRange } from '../doc/text';

export type Tool = 'MOVE' | 'SCALE' | 'HAND' | 'FRAME' | 'SECTION' | 'SLICE' | 'PENCIL' | 'ANNOTATE' | 'MEASURE' | 'TEXT' | 'PEN' | 'COMMENT' | ShapeTool;
/** A snapping guide in world space. */
export interface Guide {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
/** Vector point editing state as drawn on screen. */
export interface PathView {
  id: string;
  closed: boolean;
  anchors: Pt[];
  handles: { index: number; which: 'in' | 'out'; at: Pt; from: Pt }[];
  sel: number | null;
}
const SNAP_PX = 5;
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export interface PointerInfo {
  sx: number;
  sy: number;
  button: number;
  shift: boolean;
  alt: boolean;
  mod: boolean;
  /** Pen pressure (0..1) when the pointer reports it. */
  pressure?: number;
  /** The pointer is a pen (stylus). */
  pen?: boolean;
}
/** What the pencil draws (Draw mode). */
export interface DrawSettings {
  brush: BrushType;
  /** Width profile of new strokes ([] = uniform); pen pressure replaces it. */
  profile: number[];
  weight: number;
  color: string;
  /** Use pen pressure for the width when drawing with a stylus. */
  pressure: boolean;
}
/** A gradient paint being edited (its colour popover is open). */
export interface PaintRef {
  id: string;
  prop: 'fills' | 'strokes';
  index: number;
}
/** The gradient's handles and stops on screen. */
export interface GradientView {
  start: Pt;
  end: Pt;
  stops: { at: Pt; color: string }[];
}
export type Overlay =
  | { kind: 'line'; id: string; p1: Pt; p2: Pt; size: string }
  | { kind: 'box'; pts: Pt[]; single: IodNode | null; size: string };

type Drag =
  | { kind: 'pan'; sx: number; sy: number; cam: { x: number; y: number } }
  | { kind: 'move'; start: Pt; items: { id: string; world: M; parentWorld: M }[]; moved: boolean; r0: Rect | null; targets: Rect[] }
  | { kind: 'pen'; index: number; start: Pt }
  | { kind: 'pathPoint'; index: number; start: Pt; orig: VPoint[]; m0: M; moved: boolean }
  | { kind: 'pathHandle'; index: number; which: 'in' | 'out'; orig: VPoint[]; m0: M }
  | { kind: 'gradient'; which: 0 | 1; m0: M }
  | { kind: 'resize'; id: string; handle: Handle; m0: M; parentWorld: M; w0: number; h0: number; sub: Record<string, IodNode> }
  | { kind: 'resizeMulti'; handle: Handle; r0: Rect; items: { id: string; c: Pt; w: number; h: number; parentWorld: M; type: NodeType }[]; sub: Record<string, IodNode> }
  | { kind: 'pencil' }
  | { kind: 'rotate'; c: Pt; a0: number; items: { id: string; rot: number; c: Pt; parentWorld: M }[] }
  | { kind: 'lineEnd'; id: string; which: 0 | 1; other: Pt; parentWorld: M }
  | { kind: 'marquee'; sx: number; sy: number; base: string[] }
  | { kind: 'connect'; from: string }
  | { kind: 'create'; tool: Tool; parentId: string; parentWorld: M; start: Pt; ssx: number; ssy: number; id: string | null };

export const BOOLEAN_NAME: Record<BooleanOp, string> = { UNION: 'União', SUBTRACT: 'Subtração', INTERSECT: 'Interseção', EXCLUDE: 'Exclusão' };

const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const SHAPE_TYPE: Record<ShapeTool, NodeType> = {
  RECTANGLE: 'RECTANGLE',
  ELLIPSE: 'ELLIPSE',
  LINE: 'LINE',
  ARROW: 'LINE',
  POLYGON: 'POLYGON',
  STAR: 'STAR',
};
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const deg = (r: number) => (r * 180) / Math.PI;

/** Per-user view preferences kept outside documents. Storage may be missing (tests) or blocked; then the default holds. */
const GRIDS_PREF = 'iod.showGrids';
function readViewPref(key: string, fallback: boolean): boolean {
  try {
    const v = globalThis.localStorage?.getItem(key);
    return v === null || v === undefined ? fallback : v === '1';
  } catch {
    return fallback;
  }
}
function writeViewPref(key: string, value: boolean) {
  try {
    globalThis.localStorage?.setItem(key, value ? '1' : '0');
  } catch {
    // Not remembered; the toggle still applies to this session.
  }
}

/**
 * Editor state that is not part of the document (selection, camera, tool)
 * plus every editing operation. UI components subscribe to it; it
 * re-emits whenever the document changes.
 */
export class Editor {
  store: DocStore;
  pageId: string;
  selection: string[] = [];
  tool: Tool = 'MOVE';
  /** Pencil stroke being drawn: its container and the points so far (world). */
  pencil: { id: string; parentId: string; pts: Pt[]; pressures: number[]; pen: boolean } | null = null;
  /** Brush, width profile, weight and colour of new pencil strokes. */
  draw: DrawSettings = { brush: 'NONE', profile: [], weight: 2, color: '#000000', pressure: true };
  setDraw(patch: Partial<DrawSettings>) {
    this.draw = { ...this.draw, ...patch };
    this.emit();
  }
  /** The stroke being drawn as a layer (for the live preview), in world units. */
  pencilPreview(): IodNode | null {
    const pen = this.pencil;
    if (!pen || pen.pts.length < 2) return null;
    return makeNode('VECTOR', {
      id: pen.id,
      w: 1,
      h: 1,
      points: pen.pts.map((p) => anchor(p.x, p.y)),
      ...this.pencilStyle(pen),
    });
  }
  private pencilStyle(pen: NonNullable<Editor['pencil']>): Partial<IodNode> {
    const d = this.draw;
    const widths = (d.pressure && pen.pen && pressureProfile(pen.pts, pen.pressures)) || d.profile;
    return { strokeWeight: d.weight, strokeCap: 'ROUND', strokeJoin: 'ROUND', brush: d.brush, strokeWidths: widths, strokes: [solid(d.color)], fills: [] };
  }
  /** The layer whose annotation is being written. */
  annotating: string | null = null;
  /** Measure tool: the first layer picked, waiting for the second. */
  measureFrom: string | null = null;
  /** Annotations and kept measurements drawn on the canvas. */
  showAnnotations = true;
  /** The actions palette (Ctrl+K) is open. */
  actionsOpen = false;
  /** Scale tool: the factor of the scale in progress (1 when none). */
  scaleRatio = 1;
  lastShape: ShapeTool = 'RECTANGLE';
  cam = { x: 0, y: 0, zoom: 1 };
  viewport = { w: 800, h: 600 };
  hover: string | null = null;
  marquee: Rect | null = null; // screen space
  editingText: string | null = null;
  /** Shows a short message to the user (set by the document view). */
  say: (msg: string) => void = () => undefined;
  /** The image paint whose crop is being edited on the canvas. */
  cropEdit: { id: string; index: number } | null = null;
  /** Selected characters [a, b) of the text being edited (a = b: just the caret). */
  textSel = { a: 0, b: 0 };
  expanded = new Set<string>();
  spaceDown = false;
  /** Alt held: distances from the one selected layer to the hovered one are shown. */
  altDown = false;
  dropTarget: string | null = null;
  /** Pen session: points in the parent's coordinates while drawing a new path. */
  pen: { id: string | null; parentId: string; pts: VPoint[] } | null = null;
  penHover: Pt | null = null; // world
  /** Point editing of one VECTOR (Enter / double-click). */
  pathEdit: { id: string; sel: number | null } | null = null;
  guides: Guide[] = [];
  paintEdit: PaintRef | null = null;
  /** Auto layout children being dragged: kept out of the flow until dropped. */
  layoutHold = new Set<string>();
  /** Where a dragged layer will land in an auto layout frame (world line). */
  insertLine: Guide | null = null;
  rulers = false;
  /** The right panel shows the prototype tab: connections draw on the canvas. */
  protoMode = false;
  /** Dev Mode: inspect and measure; the design itself is not edited. */
  devMode = false;
  /** Comment pins stay visible outside the comment tool. */
  showComments = false;
  /** Resolved threads are listed and pinned too. */
  showResolved = false;
  /** The comment thread open next to its pin. */
  openThread: string | null = null;
  /** Where a new comment is being written (page coordinates). */
  draftComment: Pt | null = null;
  /** The prototype being presented: its start screen and flow; key changes on every start. */
  presenting: { start: string; flow: string | null; key: number } | null = null;
  /** While dragging a new connection: where it ends (world) and the screen under it. */
  connecting: { from: string; to: Pt; target: string | null } | null = null;
  /** Viewing only (version preview): the pointer pans, keys only zoom. */
  readOnly = false;
  /** The camera was fitted to the page once; later views keep it. */
  cameraReady = false;
  private drag: Drag | null = null;
  private clipboard: { roots: string[]; nodes: Record<string, IodNode> } | null = null;
  private version = 0;
  private listeners = new Set<() => void>();

  constructor(store: DocStore) {
    this.store = store;
    this.pageId = this.pages()[0];
    installNormalize(store, this.layoutHold);
    store.subscribe(() => {
      this.prune();
      this.emit();
    });
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  emit() {
    this.version++;
    this.listeners.forEach((f) => f());
  }

  /** After a document swap (new / open). */
  reset() {
    this.pageId = this.pages()[0];
    this.selection = [];
    this.editingText = null;
    this.pen = null;
    this.pathEdit = null;
    this.guides = [];
    this.drag = null;
    this.hover = null;
    this.expanded.clear();
    this.zoomToFit();
  }

  private prune() {
    if (!this.store.get(this.pageId)) this.pageId = this.pages()[0];
    this.selection = this.selection.filter((id) => this.store.get(id) && this.pageOf(id) === this.pageId);
    if (this.editingText && !this.store.get(this.editingText)) this.editingText = null;
    if (this.pen?.id && !this.store.get(this.pen.id)) this.pen = null;
    if (this.paintEdit && !this.paintAt(this.paintEdit)) this.paintEdit = null;
    if (this.pathEdit) {
      const n = this.store.get(this.pathEdit.id);
      if (!n || n.type !== 'VECTOR') this.pathEdit = null;
      else if (this.pathEdit.sel != null && this.pathEdit.sel >= n.points.length) this.pathEdit.sel = null;
    }
  }

  // ---- Queries -----------------------------------------------------------
  node = (id: string) => this.store.get(id)!;
  /** Tools that select and drag layers (the scale tool resizes by scaling everything). */
  get picking() {
    return this.tool === 'MOVE' || this.tool === 'SCALE';
  }
  pages = () => this.store.get(this.store.doc.root)!.children.filter((c) => this.store.get(c)?.type === 'PAGE');
  page = () => this.node(this.pageId);
  selectedNodes = () => this.selection.map((id) => this.node(id));
  pageOf(id: string): string | null {
    let cur: string | null = id;
    while (cur) {
      const n = this.store.get(cur);
      if (!n) return null;
      if (n.type === 'PAGE') return n.id;
      cur = n.parent;
    }
    return null;
  }
  ancestors(id: string): string[] {
    const out: string[] = [];
    let cur = this.store.get(id)?.parent ?? null;
    while (cur) {
      const n = this.store.get(cur);
      if (!n || n.type === 'PAGE') break;
      out.push(cur);
      cur = n.parent;
    }
    return out;
  }
  /** Selected ids without any whose ancestor is also selected. */
  topSelection(): string[] {
    const set = new Set(this.selection);
    return this.selection.filter((id) => !this.ancestors(id).some((a) => set.has(a)));
  }
  isHiddenOrLocked(id: string) {
    let cur: string | null = id;
    while (cur) {
      const n = this.store.get(cur);
      if (!n || n.type === 'PAGE') return false;
      if (!n.visible || n.locked) return true;
      cur = n.parent;
    }
    return false;
  }

  toWorld = (sx: number, sy: number): Pt => ({ x: (sx - this.cam.x) / this.cam.zoom, y: (sy - this.cam.y) / this.cam.zoom });
  toScreen = (p: Pt): Pt => ({ x: p.x * this.cam.zoom + this.cam.x, y: p.y * this.cam.zoom + this.cam.y });

  // ---- Hit testing -------------------------------------------------------
  /** Deepest visible, unlocked layer under a world point. */
  hitTest(p: Pt): string | null {
    const tol = 4 / this.cam.zoom;
    const visit = (id: string, pm: M): string | null => {
      const n = this.store.get(id);
      if (!n || !n.visible || n.locked) return null;
      const m = mul(pm, localMatrix(n));
      const lp = ap(inv(m), p.x, p.y);
      const inBox = lp.x >= -tol && lp.y >= -tol && lp.x <= n.w + tol && lp.y <= n.h + tol;
      if (n.type === 'BOOLEAN') {
        // The combined outline is what you click; a hit goes to the child under it, if any.
        if (!hitShape(n, lp, tol)) return null;
        for (let i = n.children.length - 1; i >= 0; i--) {
          const r = visit(n.children[i], m);
          if (r) return r;
        }
        return id;
      }
      if (n.type === 'FRAME' || n.type === 'GROUP' || n.type === 'SECTION') {
        if (!(n.type === 'FRAME' && n.clipsContent && !inBox)) {
          const order = paintOrder(n);
          for (let i = order.length - 1; i >= 0; i--) {
            const r = visit(order[i], m);
            if (r) return r;
          }
        }
        if (n.type === 'GROUP') return null;
        // A screen or section with content is picked by its name label; its background acts like the canvas.
        if (n.children.length && isBoard(this.store.get(n.parent)) && !isInstance(n)) return null;
      }
      if (n.type === 'LINE') return Math.abs(lp.y) <= tol && lp.x >= -tol && lp.x <= n.w + tol ? id : null;
      // A slice is invisible: only its outline can be clicked, so what is under it stays reachable.
      if (n.type === 'SLICE') return inBox && (lp.x <= tol || lp.y <= tol || lp.x >= n.w - tol || lp.y >= n.h - tol) ? id : null;
      if (n.type === 'ELLIPSE') {
        const rx = n.w / 2 + tol,
          ry = n.h / 2 + tol;
        const dx = (lp.x - n.w / 2) / rx,
          dy = (lp.y - n.h / 2) / ry;
        return dx * dx + dy * dy <= 1 ? id : null;
      }
      if (n.type === 'VECTOR' || n.type === 'POLYGON' || n.type === 'STAR') return hitShape(n, lp, tol) ? id : null;
      return inBox ? id : null;
    };
    const page = this.page();
    for (let i = page.children.length - 1; i >= 0; i--) {
      const r = visit(page.children[i], [1, 0, 0, 1, 0, 0]);
      if (r) return r;
    }
    return null;
  }

  /** What a click on `hit` selects: groups are selected as a whole until entered. */
  selectTarget(hit: string): string {
    let t = hit;
    for (;;) {
      const p = this.store.get(this.node(t).parent);
      if (!p || !(isGroupLike(p) || isSealed(p))) break;
      const entered = this.selection.some((s) => s !== p.id && this.store.isAncestor(p.id, s));
      if (entered) break;
      t = p.id;
    }
    return t;
  }

  /**
   * Deepest frame or section (or the page) containing a world point, skipping
   * `exclude` subtrees. With `boards`, only sections count (where a section can go).
   */
  frameAt(p: Pt, exclude: string[] = [], boards = false): string {
    const visit = (id: string, pm: M): string | null => {
      const n = this.store.get(id);
      if (!n || !n.visible || exclude.some((e) => this.store.isAncestor(e, id))) return null;
      if (boards ? n.type !== 'SECTION' : (n.type !== 'FRAME' && n.type !== 'GROUP' && n.type !== 'SECTION') || isSealed(n)) return null;
      const m = mul(pm, localMatrix(n));
      const lp = ap(inv(m), p.x, p.y);
      const inside = lp.x >= 0 && lp.y >= 0 && lp.x <= n.w && lp.y <= n.h;
      if (n.type !== 'GROUP' && !inside) return null;
      for (let i = n.children.length - 1; i >= 0; i--) {
        const r = visit(n.children[i], m);
        if (r) return r;
      }
      // A component set takes only variants, so nothing is drawn or dropped into it directly.
      return (n.type === 'FRAME' || n.type === 'SECTION') && !n.locked && !n.isComponentSet ? id : null;
    };
    const page = this.page();
    for (let i = page.children.length - 1; i >= 0; i--) {
      const r = visit(page.children[i], [1, 0, 0, 1, 0, 0]);
      if (r) return r;
    }
    return this.pageId;
  }
  /** Nearest FRAME or PAGE that holds a node (groups are transparent). */
  containerOf(id: string): string {
    let cur = this.node(id).parent!;
    while (isGroupLike(this.node(cur))) cur = this.node(cur).parent!;
    return cur;
  }

  // ---- Overlay geometry (screen space) ----------------------------------
  overlay(): Overlay | null {
    const ids = this.selection.filter((id) => this.node(id).visible);
    if (!ids.length || this.editingText || this.pathEdit || this.pen) return null;
    if (ids.length === 1) {
      const n = this.node(ids[0]);
      const m = worldMatrix(this.store, n.id);
      if (n.type === 'LINE') {
        return { kind: 'line', id: n.id, p1: this.toScreen(ap(m, 0, 0)), p2: this.toScreen(ap(m, n.w, 0)), size: `${fmt(n.w)}` };
      }
      return { kind: 'box', pts: corners(n, m).map(this.toScreen), single: n, size: `${fmt(n.w)} × ${fmt(n.h)}` };
    }
    const r = unionBounds(this.store, ids)!;
    const pts = [
      { x: r.x, y: r.y },
      { x: r.x + r.w, y: r.y },
      { x: r.x + r.w, y: r.y + r.h },
      { x: r.x, y: r.y + r.h },
    ].map(this.toScreen);
    return { kind: 'box', pts, single: null, size: `${fmt(r.w)} × ${fmt(r.h)}` };
  }
  handlePoints(o: Extract<Overlay, { kind: 'box' }>): Record<Handle, Pt> {
    const [a, b, c, d] = o.pts;
    return { nw: a, n: mid(a, b), ne: b, e: mid(b, c), se: c, s: mid(c, d), sw: d, w: mid(d, a) };
  }
  visibleHandles(o: Extract<Overlay, { kind: 'box' }>): Handle[] {
    if (this.devMode) return [];
    if (o.single?.type === 'TEXT') return ['e', 'w', 'ne', 'se', 'sw', 'nw'];
    const [a, b, , d] = o.pts;
    const small = Math.hypot(b.x - a.x, b.y - a.y) < 24 || Math.hypot(d.x - a.x, d.y - a.y) < 24;
    return small ? ['nw', 'ne', 'se', 'sw'] : HANDLES;
  }
  /** Which overlay control is under a screen point. */
  overlayHit(sx: number, sy: number): { handle?: Handle; rotate?: boolean; lineEnd?: 0 | 1 } | null {
    const o = this.overlay();
    if (!o) return null;
    if (o.kind === 'line') {
      if (Math.hypot(sx - o.p1.x, sy - o.p1.y) < 7) return { lineEnd: 0 };
      if (Math.hypot(sx - o.p2.x, sy - o.p2.y) < 7) return { lineEnd: 1 };
      return null;
    }
    if (o.single?.locked) return null;
    const hp = this.handlePoints(o);
    for (const h of this.visibleHandles(o)) if (Math.abs(sx - hp[h].x) <= 6 && Math.abs(sy - hp[h].y) <= 6) return { handle: h };
    // Rotation zone: just outside each corner (sections don't rotate).
    if (this.selection.some((id) => this.node(id).type === 'SECTION')) return null;
    for (const h of ['nw', 'ne', 'se', 'sw'] as Handle[]) {
      const d = Math.hypot(sx - hp[h].x, sy - hp[h].y);
      if (d > 6 && d < 22 && !this.pointInQuad({ x: sx, y: sy }, o.pts)) return { rotate: true };
    }
    return null;
  }
  private pointInQuad(p: Pt, q: Pt[]) {
    let inside = false;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
      if (q[i].y > p.y !== q[j].y > p.y && p.x < ((q[j].x - q[i].x) * (p.y - q[i].y)) / (q[j].y - q[i].y) + q[i].x) inside = !inside;
    }
    return inside;
  }
  /** The gradient paint `r` points at, if it is still a gradient on the only selected layer. */
  paintAt(r: PaintRef): Paint | null {
    const n = this.store.get(r.id);
    const p = n && this.selection.length === 1 && this.selection[0] === r.id ? n[r.prop][r.index] : null;
    return p && isGradient(p) && p.handles ? p : null;
  }

  gradientView(): GradientView | null {
    const r = this.paintEdit;
    const p = r && this.paintAt(r);
    if (!r || !p?.handles) return null;
    const n = this.node(r.id);
    const m = worldMatrix(this.store, r.id);
    const at = (x: number, y: number) => this.toScreen(ap(m, x * n.w, y * n.h));
    const [x1, y1, x2, y2] = p.handles;
    return {
      start: at(x1, y1),
      end: at(x2, y2),
      stops: (p.stops ?? []).map((s) => ({ at: at(x1 + (x2 - x1) * s.pos, y1 + (y2 - y1) * s.pos), color: s.color })),
    };
  }

  private gradientHit(sx: number, sy: number): 0 | 1 | null {
    const v = this.gradientView();
    if (!v) return null;
    if (Math.hypot(v.end.x - sx, v.end.y - sy) < 8) return 1;
    if (Math.hypot(v.start.x - sx, v.start.y - sy) < 8) return 0;
    return null;
  }

  cursorAt(sx: number, sy: number): string {
    if (this.spaceDown || this.tool === 'HAND' || this.readOnly) return this.drag?.kind === 'pan' ? 'grabbing' : 'grab';
    if (this.tool === 'TEXT') return 'text';
    if (!this.picking) return this.tool === 'ANNOTATE' || this.tool === 'MEASURE' ? 'pointer' : 'crosshair';
    if (this.gradientHit(sx, sy) != null) return 'move';
    if (this.connectHandleHit(sx, sy)) return 'crosshair';
    const h = this.overlayHit(sx, sy);
    if (h?.lineEnd != null) return 'move';
    if (h?.rotate) return 'alias';
    if (h?.handle) {
      const o = this.overlay() as Extract<Overlay, { kind: 'box' }>;
      const rot = o.single ? worldRotation(this.store, o.single.id) : 0;
      const base = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 }[h.handle];
      const a = (((base + rot) % 180) + 180) % 180;
      return a < 22.5 || a >= 157.5 ? 'ns-resize' : a < 67.5 ? 'nesw-resize' : a < 112.5 ? 'ew-resize' : 'nwse-resize';
    }
    return 'default';
  }

  // ---- Camera ------------------------------------------------------------
  zoomAt(factor: number, sx = this.viewport.w / 2, sy = this.viewport.h / 2) {
    const w = this.toWorld(sx, sy);
    this.cam.zoom = Math.min(256, Math.max(0.02, this.cam.zoom * factor));
    this.cam.x = sx - w.x * this.cam.zoom;
    this.cam.y = sy - w.y * this.cam.zoom;
    this.emit();
  }
  setZoom(z: number) {
    this.zoomAt(z / this.cam.zoom);
  }
  panBy(dx: number, dy: number) {
    this.cam.x += dx;
    this.cam.y += dy;
    this.emit();
  }
  zoomToRect(r: Rect | null, maxZoom = 1) {
    const { w, h } = this.viewport;
    if (!r || r.w <= 0 || r.h <= 0) {
      this.cam = { x: w / 2, y: h / 2, zoom: 1 };
      if (r) (this.cam.x -= r.x), (this.cam.y -= r.y);
      return this.emit();
    }
    const z = Math.min(maxZoom, Math.max(0.02, Math.min((w - 120) / r.w, (h - 120) / r.h)));
    this.cam = { zoom: z, x: (w - r.w * z) / 2 - r.x * z, y: (h - r.h * z) / 2 - r.y * z };
    this.emit();
  }
  zoomToFit = () => this.zoomToRect(unionBounds(this.store, this.page().children.filter((c) => this.node(c).visible)));
  zoomToSelection = () => this.zoomToRect(unionBounds(this.store, this.selection), 4);

  // ---- Selection, tools, pages ------------------------------------------
  select(ids: string[]) {
    this.selection = [...new Set(ids)];
    if (this.cropEdit && !this.selection.includes(this.cropEdit.id)) this.cropEdit = null;
    for (const id of ids) for (const a of this.ancestors(id)) this.expanded.add(a);
    this.emit();
  }
  toggleSelect(id: string) {
    this.select(this.selection.includes(id) ? this.selection.filter((s) => s !== id) : [...this.selection, id]);
  }
  setTool(t: Tool) {
    if (this.devMode && !['MOVE', 'HAND', 'ANNOTATE', 'MEASURE'].includes(t)) return;
    if (t !== 'ANNOTATE') this.annotating = null;
    if (t !== 'MEASURE') this.measureFrom = null;
    if (this.editingText) this.finishTextEdit();
    if (this.pen && t !== 'PEN') this.finishPen();
    if (this.pathEdit && t !== 'MOVE') this.exitPathEdit();
    if (this.tool === 'COMMENT' && t !== 'COMMENT') {
      this.draftComment = null;
      if (!this.showComments) this.openThread = null;
    }
    this.tool = t;
    if (t in SHAPE_TYPE) this.lastShape = t as ShapeTool;
    this.emit();
  }
  setPage(id: string) {
    if (this.editingText) this.finishTextEdit();
    this.openThread = null;
    this.draftComment = null;
    this.pageId = id;
    this.selection = [];
    this.zoomToFit();
  }
  addPage() {
    const root = this.store.doc.root;
    const n = this.pages().length + 1;
    const page = makeNode('PAGE', { name: `Página ${n}`, fills: [solid('#f2f3f5')] });
    this.store.transact(() => this.store.insert(page, root));
    this.setPage(page.id);
  }
  deletePage(id: string) {
    if (this.pages().length < 2) return;
    this.store.transact(() => this.store.remove(id));
    if (this.pageId === id) this.setPage(this.pages()[0]);
  }
  rename(id: string, name: string) {
    const v = name.trim();
    if (v) this.store.transact(() => this.store.update(id, { name: v.slice(0, 200) }));
  }

  // ---- Editing helpers ---------------------------------------------------
  /** Move a node by a world-space delta, regardless of parent rotation. */
  private moveByWorld(id: string, dx: number, dy: number) {
    const n = this.node(id);
    const pw = parentMatrix(this.store, id);
    const ip = inv(pw);
    const d = { x: ip[0] * dx + ip[2] * dy, y: ip[1] * dx + ip[3] * dy };
    this.store.update(id, { x: n.x + d.x, y: n.y + d.y });
  }
  private setWorldCentre(id: string, c: Pt, w: number, h: number, parentWorld: M, extra: Partial<IodNode> = {}) {
    const p = centreToLocal(parentWorld, c, w, h);
    this.store.update(id, { x: p.x, y: p.y, w, h, ...extra });
  }
  /** Re-fit text box to its content. */
  fitText(id: string) {
    const n = this.node(id);
    if (n.type !== 'TEXT') return;
    if (n.textAutoResize === 'NONE') return;
    const s = textSize(n);
    if (n.textAutoResize === 'WIDTH_AND_HEIGHT') this.store.update(id, { w: Math.max(1, s.w), h: s.h });
    else this.store.update(id, { h: s.h });
  }
  /** Shrink/grow every group above the given nodes to fit its children. */
  fitGroups(ids: string[]) {
    const groups = new Set<string>();
    for (const id of ids) for (const a of [id, ...this.ancestors(id)]) if (isGroupLike(this.store.get(a))) groups.add(a);
    // Deepest first so parents see their children's final boxes.
    const sorted = [...groups].sort((a, b) => this.ancestors(b).length - this.ancestors(a).length);
    for (const g of sorted) this.fitGroup(g);
  }
  private fitGroup(gid: string) {
    const g = this.store.get(gid);
    if (!g) return;
    if (!g.children.length) return this.store.remove(gid);
    // A boolean's box is its result's; a group's is its children's, where a
    // mask stands for the layers above it (they only show inside it).
    const mask = g.type === 'GROUP' ? g.children.findIndex((c) => this.node(c).isMask && this.node(c).visible) : -1;
    const boxed = mask >= 0 ? g.children.slice(0, mask + 1) : g.children;
    const b = (g.type === 'BOOLEAN' ? computeBoolean(this.store, gid).bounds : null) ?? boundsOf(boxed.flatMap((c) => corners(this.node(c), localMatrix(this.node(c)))));
    if (Math.abs(b.x) < 1e-6 && Math.abs(b.y) < 1e-6 && Math.abs(b.w - g.w) < 1e-6 && Math.abs(b.h - g.h) < 1e-6) return;
    const newWorld = mul(worldMatrix(this.store, gid), T(b.x, b.y));
    const pw = parentMatrix(this.store, gid);
    const place = placeFromWorld({ ...g, w: b.w, h: b.h }, newWorld, pw);
    this.store.update(gid, { ...place, w: b.w, h: b.h });
    for (const c of g.children) {
      const cn = this.node(c);
      this.store.update(c, { x: cn.x - b.x, y: cn.y - b.y });
    }
  }
  /** Reparent preserving the node's on-screen placement. */
  private reparentKeep(id: string, parentId: string, index?: number) {
    const n = this.node(id);
    const world = worldMatrix(this.store, id);
    const place = placeFromWorld(n, world, worldMatrix(this.store, parentId));
    this.store.reparent(id, parentId, index);
    this.store.update(id, place);
  }

  updateSelection(fn: (n: IodNode) => Partial<IodNode> | null, mergeKey?: string) {
    const ids = [...this.selection];
    if (!ids.length) return;
    this.store.transact(() => {
      for (const id of ids) {
        const patch = fn(this.node(id));
        if (patch) this.store.update(id, patch);
        if (this.node(id).type === 'TEXT') this.fitText(id);
      }
      this.fitGroups(ids);
    }, mergeKey);
  }
  /** Set a geometry value on the selection (as shown in the panel). */
  setGeometry(key: 'x' | 'y' | 'w' | 'h' | 'rotation', value: number) {
    const ids = [...this.selection];
    this.store.transact(() => {
      for (const id of ids) {
        const n = this.node(id);
        if (key === 'x' || key === 'y') this.store.update(id, { [key]: value });
        else if (key === 'rotation') {
          if (n.type === 'SECTION') continue;
          const c = ap(worldMatrix(this.store, id), n.w / 2, n.h / 2);
          this.store.update(id, { rotation: normDeg(value) });
          this.setWorldCentre(id, c, n.w, n.h, parentMatrix(this.store, id));
        } else {
          const v = Math.max(key === 'h' && n.type === 'LINE' ? 0 : 1, value);
          if (n.type === 'TEXT') {
            if (key === 'w') this.store.update(id, { w: v, textAutoResize: n.textAutoResize === 'NONE' ? 'NONE' : 'HEIGHT' });
            else this.store.update(id, { h: v, textAutoResize: 'NONE' });
            this.fitText(id);
          } else if (isGroupLike(n)) {
            const sx = key === 'w' && n.w ? v / n.w : 1,
              sy = key === 'h' && n.h ? v / n.h : 1;
            this.scaleChildren(id, sx, sy, this.snapshotSubtree(id));
            this.store.update(id, { [key]: v });
          } else {
            // The node changes in place: keep the old size for the constraints.
            const w0 = n.w,
              h0 = n.h;
            this.store.update(id, { [key]: v });
            this.afterManualResize(id, w0, h0);
          }
        }
      }
      this.fitGroups(ids);
    });
  }

  /**
   * After the user sets a layer's size: an axis that hugged or filled becomes
   * fixed (as typed or dragged), and a frame's children follow their constraints.
   */
  private afterManualResize(id: string, w0: number, h0: number) {
    const n = this.node(id);
    const patch: Partial<IodNode> = {};
    if (Math.abs(n.w - w0) > 1e-6 && n.sizingH !== 'FIXED' && n.type !== 'TEXT') patch.sizingH = 'FIXED';
    if (Math.abs(n.w - w0) > 1e-6 && n.type === 'TEXT' && n.sizingH === 'FILL') patch.sizingH = 'FIXED';
    if (Math.abs(n.h - h0) > 1e-6 && n.sizingV !== 'FIXED' && n.type !== 'TEXT') patch.sizingV = 'FIXED';
    if (Object.keys(patch).length) this.store.update(id, patch);
    applyConstraints(this.store, id, w0, h0);
  }

  private snapshotSubtree(id: string): Record<string, IodNode> {
    const out: Record<string, IodNode> = {};
    const walk = (i: string) => {
      const n = this.node(i);
      out[i] = structuredClone(n);
      n.children.forEach(walk);
    };
    walk(id);
    return out;
  }
  /** Scale a container's children (positions and sizes) from a snapshot. */
  private scaleChildren(id: string, sx: number, sy: number, snap: Record<string, IodNode>) {
    for (const c of snap[id].children) {
      const o = snap[c];
      if (!o) continue;
      const patch: Partial<IodNode> = { x: o.x * sx, y: o.y * sy };
      if (o.type === 'TEXT') {
        if (o.textAutoResize !== 'WIDTH_AND_HEIGHT') patch.w = Math.max(1, o.w * sx);
        if (o.textAutoResize === 'NONE') patch.h = Math.max(1, o.h * sy);
      } else {
        patch.w = Math.max(o.type === 'LINE' ? 0 : 1, o.w * sx);
        patch.h = o.type === 'LINE' ? 0 : Math.max(1, o.h * sy);
      }
      this.store.update(c, patch);
      if (o.type === 'TEXT') this.fitText(c);
      if (isGroupLike(o)) this.scaleChildren(c, sx, sy, snap);
    }
  }

  // ---- Structure operations ---------------------------------------------
  /** Selected layers that can be moved, removed or regrouped (not those inside an instance). */
  private structural(): string[] {
    return this.topSelection().filter((id) => !isMirror(this.node(id)));
  }

  deleteSelection() {
    const ids = this.structural();
    if (!ids.length) return;
    const parents = ids.map((id) => this.node(id).parent!);
    this.store.transact(() => {
      ids.forEach((id) => this.store.remove(id));
      this.fitGroups(parents.filter((p) => this.store.get(p)));
    });
    this.selection = [];
    this.emit();
  }

  private cloneSubtree(id: string, into: Record<string, IodNode>, src: Record<string, IodNode>, parent: string | null): string {
    const o = src[id];
    const nid = newId();
    const copy: IodNode = { ...structuredClone(o), id: nid, parent, children: [] };
    into[nid] = copy;
    copy.children = o.children.filter((c) => src[c]).map((c) => this.cloneSubtree(c, into, src, nid));
    return nid;
  }

  /**
   * A detached copy of a layer from `src`, ready to insert: a main component
   * copies as an instance of it, and a layer from inside an instance stands
   * on its own.
   */
  private copyOf(id: string, src: Record<string, IodNode>): { root: string; nodes: Record<string, IodNode> } {
    const o = src[id];
    if (o.isComponent && this.store.get(id)?.isComponent) {
      const r = instanceNodes(this.store, id);
      Object.assign(r.nodes[r.root], { x: o.x, y: o.y, rotation: o.rotation });
      return r;
    }
    const nodes: Record<string, IodNode> = {};
    const root = this.cloneSubtree(id, nodes, src, null);
    if (isMirror(o)) rebaseCopy(this.store, root, nodes);
    return { root, nodes };
  }

  duplicateSelection(offset = 10) {
    // Duplicating a variant adds a variant to its set.
    if (this.selection.length === 1 && setOf(this.store, this.selection[0])) return this.addVariant();
    const ids = this.structural().filter((id) => !setOf(this.store, id));
    if (!ids.length) return;
    const created: string[] = [];
    this.store.transact(() => {
      for (const id of ids) {
        const { root, nodes } = this.copyOf(id, this.snapshotSubtree(id));
        const n = this.node(id);
        const parent = this.node(n.parent!);
        nodes[root].x += offset;
        nodes[root].y += offset;
        if (!n.isComponent) nodes[root].name = n.name;
        this.store.insertTree(root, nodes, parent.id, parent.children.indexOf(id) + 1);
        created.push(root);
      }
      this.fitGroups(created);
    });
    this.select(created);
  }

  copy() {
    const ids = this.topSelection();
    if (!ids.length) return false;
    const nodes: Record<string, IodNode> = {};
    for (const id of ids) Object.assign(nodes, this.snapshotSubtree(id));
    this.clipboard = { roots: ids, nodes };
    return true;
  }
  cut() {
    if (this.copy()) this.deleteSelection();
  }
  paste() {
    if (!this.clipboard) return;
    const sel = this.selection.length === 1 ? this.node(this.selection[0]) : null;
    let target = sel && (sel.type === 'FRAME' || sel.type === 'SECTION') ? sel.id : sel ? this.node(sel.parent!).id : this.pageId;
    while (isSealed(this.node(target)) || this.node(target).isComponentSet) target = this.node(target).parent!;
    const created: string[] = [];
    this.store.transact(() => {
      for (const r of this.clipboard!.roots) {
        const { root, nodes } = this.copyOf(r, this.clipboard!.nodes);
        this.store.insertTree(root, nodes, target);
        // A component can't end up inside itself: such a copy goes on the page.
        if (!canPlace(this.store, [root], target)) this.reparentKeep(root, this.boardOf(target));
        created.push(root);
      }
      this.fitGroups(created);
    });
    this.select(created);
  }

  /** Wrap the selection in a new GROUP or FRAME. */
  wrapSelection(type: 'GROUP' | 'FRAME') {
    const ids = this.topSelection();
    // Sections only go on the page or in sections, never in a group or frame.
    if (!ids.length || ids.some((id) => isMirror(this.node(id))) || this.hasSection(ids)) return;
    const first = this.node(ids[0]);
    const parentId = first.parent!;
    const parent = this.node(parentId);
    const ordered = [...ids].sort((a, b) => parent.children.indexOf(a) - parent.children.indexOf(b));
    let wrapId = '';
    this.store.transact(() => {
      ordered.forEach((id) => {
        if (this.node(id).parent !== parentId) this.reparentKeep(id, parentId);
      });
      const b = boundsOf(ordered.flatMap((id) => corners(this.node(id), localMatrix(this.node(id)))));
      const top = Math.max(...ordered.map((id) => parent.children.indexOf(id)));
      const wrap = makeNode(type, {
        name: type === 'GROUP' ? 'Grupo' : 'Frame',
        x: Math.round(b.x * 100) / 100,
        y: Math.round(b.y * 100) / 100,
        w: b.w,
        h: b.h,
        fills: [],
        clipsContent: false,
      });
      wrapId = wrap.id;
      this.store.insert(wrap, parentId, top + 1);
      for (const id of ordered) {
        const n = this.node(id);
        this.store.reparent(id, wrap.id);
        this.store.update(id, { x: n.x - wrap.x, y: n.y - wrap.y });
      }
      this.fitGroups([parentId]);
    });
    this.select([wrapId]);
  }
  // ---- Scale tool ----------------------------------------------------------
  /** Scale a layer and everything in it from a snapshot: sizes, strokes, radii, type, effects, spacing. */
  private scaleDeep(id: string, k: number, snap: Record<string, IodNode>, root: boolean) {
    const o = snap[id];
    if (!o || !this.store.get(id)) return;
    const m = (v: number) => v * k;
    const patch: Partial<IodNode> = {
      w: o.type === 'LINE' ? Math.max(0, m(o.w)) : Math.max(0.01, m(o.w)),
      h: o.type === 'LINE' ? 0 : Math.max(0.01, m(o.h)),
      strokeWeight: m(o.strokeWeight),
      strokeSides: o.strokeSides.map(m),
      dashPattern: o.dashPattern.map(m),
      cornerRadius: m(o.cornerRadius),
      fontSize: Math.max(0.5, m(o.fontSize)),
      effects: o.effects.map((e) => ({ ...e, x: m(e.x), y: m(e.y), blur: m(e.blur), spread: m(e.spread) })),
      itemSpacing: m(o.itemSpacing),
      paddingTop: m(o.paddingTop),
      paddingRight: m(o.paddingRight),
      paddingBottom: m(o.paddingBottom),
      paddingLeft: m(o.paddingLeft),
      layoutGrids: o.layoutGrids.map((g) => ({ ...g, size: Math.max(1, m(g.size)), gutter: m(g.gutter), offset: m(g.offset) })),
    };
    if (!root) Object.assign(patch, { x: m(o.x), y: m(o.y) });
    this.store.update(id, patch);
    for (const c of o.children) this.scaleDeep(c, k, snap, false);
  }
  /** The scale factor a handle drag asks for (proportional; corners take the larger axis). */
  private scaleFactor(h: Handle, pl: Pt, w0: number, h0: number) {
    const rx = !w0 ? null : h.includes('e') ? pl.x / w0 : h.includes('w') ? (w0 - pl.x) / w0 : null;
    const ry = !h0 ? null : h.includes('s') ? pl.y / h0 : h.includes('n') ? (h0 - pl.y) / h0 : null;
    const k = rx != null && ry != null ? Math.max(rx, ry) : (rx ?? ry ?? 1);
    return Number.isFinite(k) ? Math.max(0.01, k) : 1;
  }
  /** Scale tool (K) on one layer: everything grows or shrinks with it, the opposite side stays put. */
  private doScale(d: Extract<Drag, { kind: 'resize' }>, w: Pt) {
    const h = d.handle;
    const k = this.scaleFactor(h, ap(inv(d.m0), w.x, w.y), d.w0, d.h0);
    const nw = d.w0 * k,
      nh = d.h0 * k;
    const nx = h.includes('w') ? d.w0 - nw : h.includes('e') ? 0 : (d.w0 - nw) / 2;
    const ny = h.includes('n') ? d.h0 - nh : h.includes('s') ? 0 : (d.h0 - nh) / 2;
    this.store.transact(() => {
      this.scaleDeep(d.id, k, d.sub, true);
      const p = centreToLocal(d.parentWorld, ap(d.m0, nx + nw / 2, ny + nh / 2), nw, nh);
      this.store.update(d.id, { x: p.x, y: p.y });
      if (this.node(d.id).type === 'TEXT') this.fitText(d.id);
      this.fitGroups([d.id]);
    });
    this.scaleRatio = k;
    this.emit();
  }
  /** Scale tool on several layers: they scale together around the opposite side of their box. */
  private doScaleMulti(d: Extract<Drag, { kind: 'resizeMulti' }>, w: Pt) {
    const r = d.r0;
    const k = this.scaleFactor(d.handle, { x: w.x - r.x, y: w.y - r.y }, r.w, r.h);
    const h = d.handle;
    const ax = h.includes('w') ? r.x + r.w : h.includes('e') ? r.x : r.x + r.w / 2;
    const ay = h.includes('n') ? r.y + r.h : h.includes('s') ? r.y : r.y + r.h / 2;
    this.store.transact(() => {
      for (const it of d.items) {
        this.scaleDeep(it.id, k, d.sub, true);
        const n = this.node(it.id);
        this.setWorldCentre(it.id, { x: ax + (it.c.x - ax) * k, y: ay + (it.c.y - ay) * k }, n.w, n.h, it.parentWorld);
        if (n.type === 'TEXT') this.fitText(it.id);
      }
      this.fitGroups(d.items.map((i) => i.id));
    });
    this.scaleRatio = k;
    this.emit();
  }

  // ---- Pencil ---------------------------------------------------------------
  /** End a pencil stroke: simplify it and keep it as a smooth open vector. */
  private finishPencil() {
    const pen = this.pencil;
    this.pencil = null;
    if (!pen || pen.pts.length < 2 || !this.store.get(pen.parentId)) return this.emit();
    const im = inv(worldMatrix(this.store, pen.parentId));
    const local = simplify(
      pen.pts.map((p) => ap(im, p.x, p.y)),
      1.5 / this.cam.zoom,
    );
    if (local.length < 2) return this.emit();
    // Smooth handles through the kept points (Catmull-Rom).
    const pts: VPoint[] = local.map((p, i) => {
      if (i === 0 || i === local.length - 1) return anchor(p.x, p.y);
      const a = local[i - 1],
        b = local[i + 1];
      const tx = (b.x - a.x) / 6,
        ty = (b.y - a.y) / 6;
      return { x: p.x, y: p.y, ix: p.x - tx, iy: p.y - ty, ox: p.x + tx, oy: p.y + ty };
    });
    const count = this.node(pen.parentId).children.filter((c) => this.node(c).type === 'VECTOR').length;
    const node = makeNode('VECTOR', { id: pen.id, x: 0, y: 0, w: 0, h: 0, name: `Traço ${count + 1}`, ...this.pencilStyle(pen) });
    this.store.transact(() => {
      this.store.insert(node, pen.parentId);
      this.writePoints(node.id, pts, false);
    });
    this.selection = [node.id];
    this.emit();
  }

  // ---- Annotations and measurements -----------------------------------------
  /** The layer the annotate and measure tools pick at a point: what a click would select, or the frame there. */
  pickAt(w: Pt): string | null {
    const hit = this.hitTest(w);
    if (hit) return this.selectTarget(hit);
    const f = this.frameAt(w);
    return f === this.pageId ? null : f;
  }
  private annotateAt(w: Pt) {
    const id = this.devMode ? this.devPick(w) : this.pickAt(w);
    this.annotating = id;
    this.select(id ? [id] : []);
  }
  /** Write (or clear, with empty text) a layer's annotation. */
  setAnnotation(id: string, text: string) {
    const n = this.store.get(id);
    if (!n) return;
    const t = text.trim().slice(0, MAX_ANNOTATION);
    if (t !== n.annotation) this.store.transact(() => this.store.update(id, { annotation: t }));
    this.annotating = null;
    this.emit();
  }
  editAnnotation(id: string | null) {
    this.annotating = id;
    if (id) this.select([id]);
    else this.emit();
  }
  /** Layers on this page with an annotation. */
  annotated(): IodNode[] {
    const out: IodNode[] = [];
    const walk = (id: string) => {
      for (const c of this.node(id).children) {
        const n = this.node(c);
        if (!n.visible) continue;
        if (n.annotation) out.push(n);
        walk(c);
      }
    };
    walk(this.pageId);
    return out;
  }
  private measureAt(w: Pt) {
    const id = this.devMode ? this.devPick(w) : this.pickAt(w);
    if (!id) {
      this.measureFrom = null;
      return this.select([]);
    }
    if (!this.measureFrom || this.measureFrom === id) {
      this.measureFrom = id;
      return this.select([id]);
    }
    this.addMeasure(this.measureFrom, id);
    this.measureFrom = null;
    this.select([id]);
  }
  addMeasure(a: string, b: string) {
    const page = this.page();
    if (page.measures.length >= MAX_MEASURES || page.measures.some((m) => (m.a === a && m.b === b) || (m.a === b && m.b === a))) return;
    // Overlapping layers have no gap to keep.
    if (!this.measureBetween(a, b).length) return;
    this.store.transact(() => this.store.update(page.id, { measures: [...page.measures, { id: newId(), a, b }] }));
  }
  removeMeasure(id: string) {
    const page = this.page();
    this.store.transact(() => this.store.update(page.id, { measures: page.measures.filter((m) => m.id !== id) }));
  }
  /** Kept measurements whose layers are still on this page and visible, with their lines. */
  savedMeasures(): { id: string; lines: { a: Pt; b: Pt; d: number }[] }[] {
    return this.page()
      .measures.filter((m) => this.pageOf(m.a) === this.pageId && this.pageOf(m.b) === this.pageId && !this.isHiddenOrLocked(m.a) && !this.isHiddenOrLocked(m.b))
      .map((m) => ({ id: m.id, lines: this.measureBetween(m.a, m.b) }));
  }
  toggleAnnotations() {
    this.showAnnotations = !this.showAnnotations;
    this.emit();
  }
  setActionsOpen(on: boolean) {
    this.actionsOpen = on;
    this.emit();
  }

  /** Whether any of these layers is a section. */
  hasSection(ids: string[]) {
    return ids.some((id) => this.store.get(id)?.type === 'SECTION');
  }
  /** The nearest section or page holding (or being) a layer. */
  boardOf(id: string): string {
    let cur: string | null = id;
    while (cur) {
      const n = this.store.get(cur);
      if (!n) break;
      if (isBoard(n)) return n.id;
      cur = n.parent;
    }
    return this.pageId;
  }

  /** A new section takes the layers on its board that lie entirely inside it. */
  private adoptInto(sectionId: string) {
    const sec = this.node(sectionId);
    const board = this.node(sec.parent!);
    const r = worldBounds(this.store, sectionId);
    const inside = board.children.filter((c) => {
      if (c === sectionId || isMirror(this.node(c))) return false;
      const b = worldBounds(this.store, c);
      return b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h;
    });
    if (!inside.length) return;
    // The section goes below what it takes, so those keep their stacking.
    this.store.reparent(sectionId, board.id, Math.min(...inside.map((c) => board.children.indexOf(c))));
    for (const c of inside) this.reparentKeep(c, sectionId);
  }

  /** Put the selected layers (all on one section or the page) in a new section around them. */
  wrapInSection() {
    const ids = this.topSelection();
    if (!ids.length || ids.some((id) => isMirror(this.node(id)))) return;
    const boardId = this.node(ids[0]).parent!;
    if (!isBoard(this.node(boardId)) || ids.some((id) => this.node(id).parent !== boardId)) return;
    const b = unionBounds(this.store, ids)!;
    const pad = 40;
    const local = ap(inv(worldMatrix(this.store, boardId)), b.x - pad, b.y - pad);
    const siblings = this.node(boardId).children.filter((c) => this.node(c).type === 'SECTION').length;
    const sec = makeNode('SECTION', { name: `Seção ${siblings + 1}`, x: Math.round(local.x), y: Math.round(local.y), w: Math.round(b.w + pad * 2), h: Math.round(b.h + pad * 2) });
    const board = this.node(boardId);
    const at = Math.min(...ids.map((id) => board.children.indexOf(id)));
    this.store.transact(() => {
      this.store.insert(sec, boardId, at);
      const ordered = [...ids].sort((a, c) => this.node(boardId).children.indexOf(a) - this.node(boardId).children.indexOf(c));
      for (const id of ordered) this.reparentKeep(id, sec.id);
    });
    this.select([sec.id]);
  }

  /**
   * Ctrl+Alt+M: group the selection with its bottom layer as a mask (the
   * layers above show only through its shape), or, when every selected layer
   * already is a mask, turn them back into plain layers.
   */
  toggleMask() {
    const ids = this.topSelection();
    if (!ids.length || ids.some((id) => isMirror(this.node(id))) || this.hasSection(ids)) return;
    if (ids.every((id) => this.node(id).isMask)) {
      this.store.transact(() => {
        ids.forEach((id) => this.store.update(id, { isMask: false }));
        this.fitGroups(ids);
      });
      return this.emit();
    }
    this.store.transact(() => {
      this.wrapSelection('GROUP');
      const group = this.node(this.selection[0]);
      if (group?.type !== 'GROUP') return;
      this.store.update(group.id, { name: 'Grupo de máscara' });
      this.store.update(group.children[0], { isMask: true });
      this.fitGroups([group.children[0]]);
    });
  }

  /**
   * Shift+A: turn the selected frame into an auto layout frame, or wrap the
   * selection in a new one. Direction, spacing and padding are read from how
   * the layers already sit, so nothing jumps more than it must.
   */
  addAutoLayout() {
    const ids = this.topSelection();
    // Adding auto layout reorders children, which an instance can't do.
    if (!ids.length || ids.some((id) => isMirror(this.node(id))) || (ids.length === 1 && isInstance(this.node(ids[0]))) || this.hasSection(ids)) return;
    const one = ids.length === 1 ? this.node(ids[0]) : null;
    let frameId = one && one.type === 'FRAME' && !isAutoLayout(one) ? one.id : '';
    this.store.transact(() => {
      if (!frameId) {
        this.wrapSelection('FRAME');
        frameId = this.selection[0];
      }
      const f = this.node(frameId);
      const kids = f.children.map((c) => this.node(c)).filter((n) => n.visible && !n.layoutAbsolute);
      const box = (n: IodNode) => boundsOf(corners(n, localMatrix(n)));
      const boxes = kids.map(box);
      const cx = boxes.map((b) => b.x + b.w / 2),
        cy = boxes.map((b) => b.y + b.h / 2);
      const spread = (v: number[]) => (v.length ? Math.max(...v) - Math.min(...v) : 0);
      const row = spread(cx) >= spread(cy);
      const order = kids.map((n, i) => ({ n, b: boxes[i] })).sort((a, b) => (row ? a.b.x - b.b.x : a.b.y - b.b.y));
      const gaps = order.slice(1).map((o, i) => (row ? o.b.x - (order[i].b.x + order[i].b.w) : o.b.y - (order[i].b.y + order[i].b.h)));
      gaps.sort((a, b) => a - b);
      const spacing = gaps.length ? Math.max(0, Math.round(gaps[Math.floor(gaps.length / 2)])) : 10;
      const all = boxes.length ? boundsOf(boxes.flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h }])) : null;
      const pad = (v: number) => Math.max(0, Math.round(v));
      // Flow order follows the layer order: put the layers in reading order.
      const rest = f.children.filter((c) => !kids.some((k) => k.id === c));
      order.forEach((o, i) => this.store.reparent(o.n.id, frameId, i));
      rest.forEach((c) => this.store.reparent(c, frameId));
      this.store.update(frameId, {
        layoutMode: row ? 'HORIZONTAL' : 'VERTICAL',
        itemSpacing: spacing,
        spaceBetween: false,
        paddingLeft: all ? pad(all.x) : 10,
        paddingTop: all ? pad(all.y) : 10,
        paddingRight: all ? pad(f.w - all.x - all.w) : 10,
        paddingBottom: all ? pad(f.h - all.y - all.h) : 10,
        primaryAlign: 'MIN',
        counterAlign: 'MIN',
        sizingH: kids.length ? 'HUG' : 'FIXED',
        sizingV: kids.length ? 'HUG' : 'FIXED',
      });
    });
    this.select([frameId]);
  }

  /** Alt+Shift+A: back to a plain frame; layers stay where they are. */
  removeAutoLayout() {
    const frames = this.selection.filter((id) => isAutoLayout(this.node(id)));
    if (!frames.length) return;
    this.store.transact(() => {
      for (const id of frames) {
        this.store.update(id, { layoutMode: 'NONE', sizingH: 'FIXED', sizingV: 'FIXED' });
        for (const c of this.node(id).children) if (this.node(c).sizingH === 'FILL' || this.node(c).sizingV === 'FILL') this.store.update(c, { sizingH: 'FIXED', sizingV: this.node(c).type === 'TEXT' ? 'HUG' : 'FIXED' });
      }
    });
  }

  /**
   * Change the selected auto layout frames' direction. Turning a row or column
   * into a grid picks a near-square number of columns for its items and lets
   * them flow into the cells in layer order.
   */
  setLayoutMode(mode: 'HORIZONTAL' | 'VERTICAL' | 'GRID') {
    const frames = this.selection.filter((id) => isAutoLayout(this.node(id)));
    if (!frames.length) return;
    this.store.transact(() => {
      for (const id of frames) {
        const f = this.node(id);
        if (f.layoutMode === mode) continue;
        const patch: Partial<IodNode> = { layoutMode: mode };
        if (mode === 'GRID') {
          const count = Math.max(1, f.children.filter((c) => inFlow(this.store, this.node(c))).length);
          const cols = Math.min(MAX_GRID_TRACKS, Math.ceil(Math.sqrt(count)));
          const rows = Math.min(MAX_GRID_TRACKS, Math.ceil(count / cols));
          patch.gridColumns = Array.from({ length: cols }, flexTrack);
          patch.gridRows = Array.from({ length: rows }, flexTrack);
          patch.counterSpacing = f.itemSpacing;
          for (const c of f.children) this.store.update(c, { gridRow: null, gridCol: null });
        }
        if (mode === 'VERTICAL') patch.layoutWrap = false;
        if (mode === 'VERTICAL' && f.counterAlign === 'BASELINE') patch.counterAlign = 'MIN';
        this.store.update(id, patch);
      }
    });
  }

  /** Add or remove grid columns or rows of the selected grid frames (new tracks copy the last one). */
  setGridCount(axis: 'gridColumns' | 'gridRows', count: number) {
    const n = Math.max(1, Math.min(MAX_GRID_TRACKS, Math.round(count)));
    this.updateSelection((f) => {
      if (f.layoutMode !== 'GRID') return {};
      const cur = f[axis].length ? f[axis] : [flexTrack()];
      return { [axis]: cur.length >= n ? cur.slice(0, n) : [...cur, ...Array.from({ length: n - cur.length }, () => ({ ...cur[cur.length - 1] }))] };
    });
  }

  /**
   * Combine the selected layers into a boolean layer (styled like the bottom
   * one), or change the operation of a selected boolean layer.
   */
  booleanSelection(op: BooleanOp) {
    const ids = this.topSelection();
    if (ids.length === 1 && this.node(ids[0]).type === 'BOOLEAN') {
      this.store.transact(() => {
        this.store.update(ids[0], { booleanOp: op, name: BOOLEAN_NAME[op] });
        this.fitGroups([ids[0]]);
      });
      return;
    }
    if (ids.length < 2 || ids.some((id) => isMirror(this.node(id))) || this.hasSection(ids)) return;
    let bid = '';
    this.store.transact(() => {
      this.wrapSelection('GROUP');
      bid = this.selection[0];
      const base = this.node(this.node(bid).children[0]);
      this.store.update(bid, {
        type: 'BOOLEAN',
        name: BOOLEAN_NAME[op],
        booleanOp: op,
        fills: structuredClone(base.type === 'LINE' ? [] : base.fills),
        strokes: structuredClone(base.strokes),
        strokeWeight: base.strokeWeight,
        strokeAlign: base.type === 'LINE' || base.type === 'VECTOR' ? 'CENTER' : base.strokeAlign,
      });
      this.store.update(bid, { booleanPath: computeBoolean(this.store, bid).d });
      this.fitGroups([bid]);
    });
    this.expanded.delete(bid);
    this.select([bid]);
  }

  /** Ctrl+E: turn shapes and boolean layers into plain vectors with their current outline. */
  flattenSelection() {
    const ids = this.structural().filter((id) => !['TEXT', 'GROUP', 'FRAME', 'SECTION', 'VECTOR'].includes(this.node(id).type));
    if (!ids.length) return;
    this.store.transact(() => {
      for (const id of ids) {
        const n = this.node(id);
        const c = outlineContours(n);
        if (!c) continue;
        const norm = (pts: VPoint[]) => normalize(pts, { x: 0, y: 0, w: n.w, h: n.h });
        for (const k of [...n.children]) this.store.remove(k);
        this.store.update(id, {
          type: 'VECTOR',
          booleanPath: '',
          contours: c.rest.map((r) => ({ points: norm(r.points), closed: r.closed })),
          points: norm(c.first.points),
          closed: c.first.closed,
        });
        // Re-fit the box to the outline.
        this.writePoints(id, c.first.points, c.first.closed);
      }
    });
  }

  // ---- Components --------------------------------------------------------
  /** Main components in the document, page by page. */
  components(): IodNode[] {
    const out: IodNode[] = [];
    const walk = (id: string) => {
      const n = this.store.get(id);
      if (!n) return;
      if (n.isComponent) out.push(n);
      else n.children.forEach(walk);
    };
    // The file's own: copies taken from libraries live outside the pages.
    this.pages().forEach(walk);
    return out;
  }

  /** Whether the selection can become a component (Ctrl+Alt+K). */
  canCreateComponent(): boolean {
    const ids = this.topSelection();
    if (!ids.length || ids.some((id) => isMirror(this.node(id)) || this.node(id).isComponent) || this.hasSection(ids)) return false;
    // A main component can't sit inside another component or contain one.
    if (this.ancestors(ids[0]).some((a) => this.node(a).isComponent)) return false;
    const hasMain = (id: string): boolean => this.node(id).isComponent || this.node(id).children.some(hasMain);
    return !ids.some(hasMain);
  }

  /** Ctrl+Alt+K: make the selected frame a main component, or wrap the selection in a new one. */
  createComponent() {
    if (!this.canCreateComponent()) return;
    const ids = this.topSelection();
    const one = ids.length === 1 ? this.node(ids[0]) : null;
    const k = this.components().length + 1;
    let id = '';
    this.store.transact(() => {
      if (one && one.type === 'FRAME' && !isInstance(one)) id = one.id;
      else {
        this.wrapSelection('FRAME');
        id = this.selection[0];
        this.store.update(id, { name: `Componente ${k}` });
      }
      this.store.update(id, { isComponent: true });
    });
    this.select([id]);
  }

  /** Library entries: components on their own, and each set as one entry (placing its first variant). */
  /** The visible frames at the top of the current page (sections opened), in reading order: top to bottom, then left to right. */
  pageFrames(): string[] {
    const out: string[] = [];
    const walk = (ids: string[]) => {
      for (const id of ids) {
        const n = this.node(id);
        if (!n.visible) continue;
        if (n.type === 'FRAME') out.push(id);
        else if (n.type === 'SECTION') walk(n.children);
      }
    };
    walk(this.node(this.pageId).children);
    const box = new Map(out.map((id) => [id, worldBounds(this.store, id)]));
    return out.sort((a, b) => {
      const p = box.get(a)!,
        q = box.get(b)!;
      // Frames whose tops are close count as one row.
      return Math.abs(p.y - q.y) > Math.min(p.h, q.h) / 2 ? p.y - q.y : p.x - q.x;
    });
  }

  assets(): { id: string; name: string; place: string }[] {
    const out: { id: string; name: string; place: string }[] = [];
    const walk = (id: string) => {
      const n = this.store.get(id);
      if (!n) return;
      if (n.isComponentSet) {
        const v = variantsOf(this.store, id)[0];
        if (v) out.push({ id, name: n.name, place: v.id });
      } else if (n.isComponent) out.push({ id, name: n.name, place: id });
      else n.children.forEach(walk);
    };
    // The file's own: copies taken from libraries live outside the pages.
    this.pages().forEach(walk);
    return out;
  }

  // ---- Variants ----------------------------------------------------------
  /** Whether the selection is main components that can become variants of one set. */
  canCombine(): boolean {
    const ids = this.topSelection();
    return ids.length > 0 && ids.every((id) => this.node(id).isComponent && !setOf(this.store, id) && this.node(id).parent === this.node(ids[0]).parent);
  }

  /** Put the selected main components in a new component set, as its variants. */
  combineAsVariants() {
    if (!this.canCombine()) return;
    const ids = this.topSelection();
    const first = this.node(ids[0]);
    const setName = parseVariantName(first.name) ? 'Componente' : first.name;
    let setId = '';
    this.store.transact(() => {
      const props: ComponentProp[] = [];
      ids.forEach((id, i) => {
        const n = this.node(id);
        // Names that list no values become the value of one property.
        if (!parseVariantName(n.name)) this.store.update(id, { name: formatVariantName({ Propriedade: cleanPart(n.name) || `Variante ${i + 1}` }) });
        // Text and boolean properties move to the set, shared by every variant.
        props.push(...n.componentProps);
        if (n.componentProps.length) this.store.update(id, { componentProps: [] });
      });
      this.wrapSelection('FRAME');
      setId = this.selection[0];
      this.store.update(setId, { isComponentSet: true, name: setName, componentProps: props, fills: [], strokes: [] });
      this.fitSet(setId);
    });
    this.select([setId]);
  }

  /** Keep a 20px margin around a set's variants (they stay where they are on the canvas). */
  private fitSet(id: string) {
    const set = this.node(id);
    const kids = set.children.map((c) => this.node(c));
    if (!kids.length) return;
    const pad = 20;
    const b = boundsOf(kids.flatMap((k) => corners(k, localMatrix(k))));
    const w = b.w + pad * 2,
      h = b.h + pad * 2;
    const place = placeFromWorld({ ...set, w, h }, mul(worldMatrix(this.store, id), T(b.x - pad, b.y - pad)), parentMatrix(this.store, id));
    this.store.update(id, { ...place, w, h });
    for (const k of kids) this.store.update(k.id, { x: k.x - b.x + pad, y: k.y - b.y + pad });
  }

  /** A copy of the selected variant (or the set's last one) as a new variant below the others. */
  addVariant() {
    const sel = this.selection.length === 1 ? this.node(this.selection[0]) : null;
    const base = sel?.isComponentSet ? variantsOf(this.store, sel.id).at(-1) : sel?.isComponent ? sel : null;
    if (!base) return;
    let created = '';
    this.store.transact(() => {
      if (!setOf(this.store, base.id)) {
        this.select([base.id]);
        this.combineAsVariants();
      }
      const setId = setOf(this.store, base.id)!.id;
      const b = this.node(base.id);
      const nodes: Record<string, IodNode> = {};
      const root = this.cloneSubtree(b.id, nodes, this.snapshotSubtree(b.id), null);
      const vals = valuesOf(b);
      const key = variantProps(this.store, setId)[0].name;
      const taken = new Set(variantsOf(this.store, setId).map((v) => v.name));
      let k = 2,
        name: string;
      do name = formatVariantName({ ...vals, [key]: `${vals[key]} ${k++}` });
      while (taken.has(name));
      const lowest = Math.max(...variantsOf(this.store, setId).map((v) => v.y + v.h));
      Object.assign(nodes[root], { name, x: b.x, y: lowest + 20 });
      this.store.insertTree(root, nodes, setId);
      this.fitSet(setId);
      created = root;
    });
    this.select([created]);
  }

  /** Set one property value of a variant (renames it). */
  setVariantValue(compId: string, prop: string, value: string) {
    const v = cleanPart(value);
    if (!v) return;
    this.store.transact(() => this.store.update(compId, { name: formatVariantName({ ...valuesOf(this.node(compId)), [prop]: v }) }));
  }

  /** Rename a variant property in every variant of a set. */
  renameVariantProp(setId: string, from: string, to: string) {
    const name = cleanPart(to);
    if (!name || name === from || variantProps(this.store, setId).some((p) => p.name === name)) return;
    this.store.transact(() => {
      for (const v of variantsOf(this.store, setId)) {
        const vals = Object.fromEntries(Object.entries(valuesOf(v)).map(([k, x]) => [k === from ? name : k, x]));
        this.store.update(v.id, { name: formatVariantName(vals) });
      }
    });
  }

  /** A new variant property, "Padrão" in every variant. */
  addVariantProp(setId: string) {
    const names = variantProps(this.store, setId).map((p) => p.name);
    let k = names.length + 1;
    while (names.includes(`Propriedade ${k}`)) k++;
    this.store.transact(() => {
      for (const v of variantsOf(this.store, setId)) this.store.update(v.id, { name: formatVariantName({ ...valuesOf(v), [`Propriedade ${k}`]: 'Padrão' }) });
    });
  }

  /** Switch the selected instances of a set to the variant with `prop` = `value`. */
  setInstanceVariant(prop: string, value: string) {
    const ids = this.selection.filter((id) => isTopInstance(this.node(id)));
    this.store.transact(() => {
      for (const id of ids) {
        const main = this.store.get(this.node(id).componentId);
        const set = main && setOf(this.store, main.id);
        if (!main || !set) continue;
        const v = pickVariant(this.store, set.id, valuesOf(main), prop, value);
        if (v && v.id !== main.id) swapInstance(this.store, id, v.id);
      }
      this.fitGroups(ids);
    });
  }

  // ---- Styles ----------------------------------------------------------
  styles(type?: StyleType): Style[] {
    const all = stylesOf(this.store);
    return type ? all.filter((s) => s.type === type) : all;
  }

  private setStyles(fn: (list: Style[]) => Style[], mergeKey?: string) {
    const root = this.store.doc.root;
    this.store.transact(() => this.store.update(root, { styles: fn(structuredClone(stylesOf(this.store))) }), mergeKey);
  }

  /** A new style holding the first selected layer's values in `slot`; the selection then follows it. */
  createStyleFromSelection(slot: StyleSlot, name: string) {
    const n = this.selectedNodes().find((x) => slotApplies(x, slot));
    if (!n) return;
    const st: Style = { id: newId(), name: name.trim() || 'Estilo', type: SLOT_TYPE[slot], paints: [], font: { ...DEFAULT_TEXT_FONT }, effects: [], lib: '' };
    if (slot === 'fill') st.paints = structuredClone(n.fills);
    else if (slot === 'stroke') st.paints = structuredClone(n.strokes);
    else if (slot === 'text') st.font = fontOf(n);
    else st.effects = structuredClone(n.effects);
    this.store.transact(() => {
      this.setStyles((l) => [...l, st]);
      this.applyStyle(slot, st.id);
    });
  }

  /** A new style with default values (from the local styles list). Returns its id. */
  addStyle(type: StyleType): string {
    const count = this.styles(type).filter((x) => !x.lib).length + 1;
    const base = type === 'PAINT' ? 'Cor' : type === 'TEXT' ? 'Texto' : 'Efeito';
    const st: Style = {
      id: newId(),
      name: `${base} ${count}`,
      type,
      paints: type === 'PAINT' ? [solid('#d9d9d9')] : [],
      font: { ...DEFAULT_TEXT_FONT },
      effects: type === 'EFFECT' ? [defaultEffect('DROP_SHADOW')] : [],
      lib: '',
    };
    this.setStyles((l) => [...l, st]);
    return st.id;
  }

  /** Make the selection follow a style in one slot. */
  applyStyle(slot: StyleSlot, styleId: string) {
    const st = styleById(this.store, styleId);
    const ids = this.selection.filter((id) => slotApplies(this.node(id), slot));
    if (!st || st.type !== SLOT_TYPE[slot] || !ids.length) return;
    this.store.transact(() => {
      for (const id of ids) {
        this.store.update(id, { [SLOT_KEY[slot]]: styleId, ...styleValues(st, slot) });
        if (slot === 'text') this.fitText(id);
      }
      this.fitGroups(ids);
    });
  }

  /** Stop following a style; the layers keep its values as their own. */
  detachStyle(slot: StyleSlot) {
    const ids = this.selection.filter((id) => this.node(id)[SLOT_KEY[slot]]);
    if (ids.length) this.store.transact(() => ids.forEach((id) => this.store.update(id, { [SLOT_KEY[slot]]: '' })));
  }

  /** Change a style; every layer that follows it changes too. Library styles change only in their library. */
  updateStyle(id: string, patch: Partial<Omit<Style, 'id' | 'type' | 'lib'>>, mergeKey?: string) {
    this.setStyles((l) => l.map((s) => (s.id === id && !s.lib ? { ...s, ...patch } : s)), mergeKey);
  }

  /** Delete a style; layers that used it keep its values. */
  deleteStyle(id: string) {
    this.setStyles((l) => l.filter((s) => s.id !== id || !!s.lib));
  }

  // ---- Dev Mode ---------------------------------------------------------
  setDevMode(on: boolean) {
    if (this.devMode === on) return;
    if (on) {
      if (this.editingText) this.finishTextEdit();
      if (this.pathEdit) this.exitPathEdit();
      if (this.pen) this.finishPen();
      this.tool = 'MOVE';
      this.protoMode = false;
      this.draftComment = null;
      this.paintEdit = null;
    }
    this.devMode = on;
    this.emit();
  }

  /** In Dev Mode a click picks the deepest layer, or the frame around the point. */
  devPick(p: Pt): string | null {
    const hit = this.hitTest(p);
    if (hit) return hit;
    const f = this.frameAt(p);
    return this.store.get(f)?.type === 'PAGE' ? null : f;
  }

  /** Marks a screen ready (or not) for development. */
  setDevReady(id: string, on: boolean) {
    const n = this.store.get(id);
    if (!n || !(n.type === 'SECTION' || isScreen(this.store, n))) return;
    this.store.transact(() => this.store.update(id, { devReady: on }));
  }

  /** The current page's screens and sections marked ready for development. */
  readyScreens(): IodNode[] {
    const out: IodNode[] = [];
    const walk = (id: string) => {
      for (const c of this.node(id).children) {
        const n = this.node(c);
        if ((n.type === 'FRAME' || n.type === 'SECTION') && n.devReady) out.push(n);
        if (n.type === 'SECTION') walk(c);
      }
    };
    walk(this.pageId);
    return out;
  }

  /**
   * Distances between the selected layer and the hovered one, in page units:
   * lines with their length, for the canvas to draw.
   */
  measurements(): { a: Pt; b: Pt; d: number }[] {
    if (this.selection.length !== 1 || !this.hover || this.hover === this.selection[0]) return [];
    return this.measureBetween(this.selection[0], this.hover);
  }
  /** Distance lines between two layers (or between one and the layer holding it). */
  measureBetween(aId: string, bId: string): { a: Pt; b: Pt; d: number }[] {
    const A = worldBounds(this.store, aId);
    const B = worldBounds(this.store, bId);
    const out: { a: Pt; b: Pt; d: number }[] = [];
    const seg = (a: Pt, b: Pt) => {
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > 0.01) out.push({ a, b, d });
    };
    const inside = (o: Rect, i: Rect) => rectContains(o, i);
    if (inside(B, A) || inside(A, B)) {
      // One holds the other: the four gaps between their edges.
      const [o, i] = inside(B, A) ? [B, A] : [A, B];
      const cy = i.y + i.h / 2,
        cx = i.x + i.w / 2;
      seg({ x: o.x, y: cy }, { x: i.x, y: cy });
      seg({ x: i.x + i.w, y: cy }, { x: o.x + o.w, y: cy });
      seg({ x: cx, y: o.y }, { x: cx, y: i.y });
      seg({ x: cx, y: i.y + i.h }, { x: cx, y: o.y + o.h });
      return out;
    }
    // Apart: the horizontal and vertical gaps, drawn through the shared span (or A's middle).
    const ovY = [Math.max(A.y, B.y), Math.min(A.y + A.h, B.y + B.h)];
    const ovX = [Math.max(A.x, B.x), Math.min(A.x + A.w, B.x + B.w)];
    const y = ovY[0] <= ovY[1] ? (ovY[0] + ovY[1]) / 2 : A.y + A.h / 2;
    const x = ovX[0] <= ovX[1] ? (ovX[0] + ovX[1]) / 2 : A.x + A.w / 2;
    if (B.x >= A.x + A.w) seg({ x: A.x + A.w, y }, { x: B.x, y });
    else if (A.x >= B.x + B.w) seg({ x: B.x + B.w, y }, { x: A.x, y });
    if (B.y >= A.y + A.h) seg({ x, y: A.y + A.h }, { x, y: B.y });
    else if (A.y >= B.y + B.h) seg({ x, y: B.y + B.h }, { x, y: A.y });
    return out;
  }

  // ---- Comments ---------------------------------------------------------
  /** The current page's threads, oldest first. */
  comments(): CommentThread[] {
    return this.page().comments;
  }

  /** Where a thread's pin is: on its layer when that is still on the page. */
  commentPos(t: CommentThread): Pt {
    const n = this.store.get(t.node);
    if (n && this.pageOf(n.id) === this.pageId) return ap(worldMatrix(this.store, n.id), t.dx, t.dy);
    return { x: t.x, y: t.y };
  }

  /** The layer a pin at p hangs on, and p in that layer's space. */
  private anchorAt(p: Pt): Pick<CommentThread, 'x' | 'y' | 'node' | 'dx' | 'dy'> {
    const id = this.hitTest(p) ?? this.frameAt(p);
    const n = this.store.get(id);
    if (!n || n.type === 'PAGE') return { x: p.x, y: p.y, node: '', dx: 0, dy: 0 };
    const q = ap(inv(worldMatrix(this.store, id)), p.x, p.y);
    return { x: p.x, y: p.y, node: id, dx: q.x, dy: q.y };
  }

  private setComments(fn: (l: CommentThread[]) => CommentThread[]) {
    const page = this.page();
    this.store.transact(() => this.store.update(page.id, { comments: fn(structuredClone(page.comments)) }));
  }

  private editThread(id: string, fn: (t: CommentThread) => void) {
    this.setComments((l) => {
      const t = l.find((x) => x.id === id);
      if (t) fn(t);
      return l;
    });
  }

  toggleComments() {
    this.showComments = !this.showComments;
    if (!this.showComments && this.tool !== 'COMMENT') this.openThread = null;
    this.emit();
  }

  setShowResolved(on: boolean) {
    this.showResolved = on;
    const t = this.comments().find((x) => x.id === this.openThread);
    if (!on && t?.resolved) this.openThread = null;
    this.emit();
  }

  cancelDraftComment() {
    if (!this.draftComment) return;
    this.draftComment = null;
    this.emit();
  }

  /** Posts the comment being drafted; it opens as a thread. */
  addComment(text: string, author: string): string | null {
    const at = this.draftComment;
    const body = text.trim().slice(0, MAX_COMMENT);
    if (!at || !body || this.comments().length >= MAX_THREADS) return null;
    const id = newId();
    const thread: CommentThread = {
      id,
      ...this.anchorAt(at),
      resolved: false,
      messages: [{ id: newId(), author: cleanAuthor(author), text: body, at: Date.now() }],
    };
    this.draftComment = null;
    this.openThread = id;
    this.setComments((l) => [...l, thread]);
    return id;
  }

  reply(threadId: string, text: string, author: string) {
    const body = text.trim().slice(0, MAX_COMMENT);
    if (!body) return;
    this.editThread(threadId, (t) => {
      if (t.messages.length < MAX_MESSAGES) t.messages.push({ id: newId(), author: cleanAuthor(author), text: body, at: Date.now() });
    });
  }

  editMessage(threadId: string, msgId: string, text: string) {
    const body = text.trim().slice(0, MAX_COMMENT);
    if (!body) return;
    this.editThread(threadId, (t) => {
      const m = t.messages.find((x) => x.id === msgId);
      if (m && m.text !== body) Object.assign(m, { text: body, edited: Date.now() });
    });
  }

  /** Removes one message; removing the first removes the thread. */
  deleteMessage(threadId: string, msgId: string) {
    const t = this.comments().find((x) => x.id === threadId);
    if (!t) return;
    if (t.messages[0]?.id === msgId) return this.deleteThread(threadId);
    this.editThread(threadId, (x) => void (x.messages = x.messages.filter((m) => m.id !== msgId)));
  }

  deleteThread(id: string) {
    if (this.openThread === id) this.openThread = null;
    this.setComments((l) => l.filter((t) => t.id !== id));
  }

  resolveThread(id: string, resolved: boolean) {
    if (resolved && !this.showResolved && this.openThread === id) this.openThread = null;
    this.editThread(id, (t) => void (t.resolved = resolved));
  }

  /** Moves a pin; it hangs on whatever layer is under its new place. */
  moveThread(id: string, to: Pt) {
    const anchor = this.anchorAt(to);
    this.editThread(id, (t) => Object.assign(t, anchor));
  }

  /** Opens a thread, bringing its pin into view when asked. */
  openComment(id: string | null, reveal = false) {
    this.openThread = id;
    this.draftComment = null;
    const t = id ? this.comments().find((x) => x.id === id) : undefined;
    if (t && reveal) {
      const p = this.toScreen(this.commentPos(t));
      const m = 80;
      if (p.x < m || p.y < m || p.x > this.viewport.w - 340 || p.y > this.viewport.h - m) {
        const w = this.commentPos(t);
        this.cam = { ...this.cam, x: this.viewport.w / 2 - 150 - w.x * this.cam.zoom, y: this.viewport.h / 2 - w.y * this.cam.zoom };
      }
    }
    this.emit();
  }

  // ---- Prototype --------------------------------------------------------
  /**
   * Presents the page's prototype: a given flow, else the flow of the selected
   * screen, else the first flow, else the selected or first screen. False when
   * the page has no screen.
   */
  present(flowId?: string): boolean {
    const flows = this.flows();
    const sel = this.selection.length ? screenOf(this.store, this.selection[0]) : undefined;
    const flow = flows.find((f) => f.id === flowId) ?? (sel ? flows.find((f) => f.start === sel.id) : undefined) ?? (sel ? undefined : flows[0]);
    const start = flow?.start ?? sel?.id ?? screensOf(this.store, this.pageId)[0]?.id;
    if (!start) return false;
    this.presenting = { start, flow: flow?.id ?? null, key: (this.presenting?.key ?? 0) + 1 };
    this.emit();
    return true;
  }

  stopPresenting() {
    if (!this.presenting) return;
    this.presenting = null;
    this.emit();
  }

  setProtoMode(on: boolean) {
    if (this.protoMode === on) return;
    this.protoMode = on;
    this.emit();
  }

  /** Where the new-connection handle sits (screen), for one selected layer inside a screen. */
  connectHandle(): Pt | null {
    if (!this.protoMode || this.readOnly || this.devMode || this.selection.length !== 1 || this.drag) return null;
    const id = this.selection[0];
    if (!screenOf(this.store, id)) return null;
    const o = this.overlay();
    if (!o) return null;
    const [a, b, c] = o.kind === 'box' ? [o.pts[1], o.pts[2], mid(o.pts[0], o.pts[2])] : [o.p2, o.p2, o.p1];
    const m = mid(a, b);
    const len = Math.hypot(m.x - c.x, m.y - c.y) || 1;
    return { x: m.x + ((m.x - c.x) / len) * 14, y: m.y + ((m.y - c.y) / len) * 14 };
  }

  connectHandleHit(sx: number, sy: number) {
    const h = this.connectHandle();
    return !!h && Math.hypot(h.x - sx, h.y - sy) < 8;
  }

  /** The screen under a world point, other than the one a connection starts in. */
  screenAt(w: Pt, fromId: string): string | null {
    const own = screenOf(this.store, fromId)?.id;
    const list = screensOf(this.store, this.pageId);
    for (let i = list.length - 1; i >= 0; i--) {
      const n = list[i];
      if (n.id === own) continue;
      const p = ap(inv(worldMatrix(this.store, n.id)), w.x, w.y);
      if (p.x >= 0 && p.y >= 0 && p.x <= n.w && p.y <= n.h) return n.id;
    }
    return null;
  }

  private setInteractions(id: string, fn: (list: Interaction[]) => Interaction[], mergeKey?: string) {
    this.store.transact(() => this.store.update(id, { interactions: fn(structuredClone(this.node(id).interactions)) }), mergeKey);
  }

  /** A new interaction on a layer, with one action. Returns its id. */
  addInteraction(id: string, props: Partial<ProtoAction> = {}, trigger: TriggerType = 'CLICK'): string {
    const it = makeInteraction(props, trigger);
    this.store.transact(() => {
      this.setInteractions(id, (l) => [...l, it]);
      if (toScreen(it.actions[0].action) && it.actions[0].dest) this.ensureFlow(id);
    });
    return it.id;
  }

  /** Change an interaction's trigger, delay or key. */
  updateInteraction(id: string, iid: string, patch: Partial<Omit<Interaction, 'id' | 'actions'>>, mergeKey?: string) {
    this.setInteractions(id, (l) => l.map((x) => (x.id === iid ? { ...x, ...patch } : x)), mergeKey);
  }

  /** Replace an interaction's actions (conditions' branches included). */
  setActions(id: string, iid: string, actions: ProtoAction[], mergeKey?: string) {
    this.store.transact(() => {
      this.setInteractions(id, (l) => l.map((x) => (x.id === iid ? { ...x, actions: actions.slice(0, MAX_ACTIONS) } : x)), mergeKey);
      if (allActions(actions).some((x) => toScreen(x.action) && x.dest)) this.ensureFlow(id);
    }, mergeKey);
  }

  removeInteraction(id: string, iid: string) {
    this.setInteractions(id, (l) => l.filter((x) => x.id !== iid));
  }

  /** Connect a layer to a screen: reuse its click navigation (or overlay) if it has one, else add one. */
  connect(fromId: string, screenId: string) {
    const n = this.node(fromId);
    const first = (x: Interaction) => x.actions[0];
    const it = n.interactions.find((x) => x.trigger === 'CLICK' && first(x) && toScreen(first(x).action)) ?? n.interactions.find((x) => first(x) && toScreen(first(x).action) && !destValid(this.store, fromId, first(x)));
    if (it) this.setActions(fromId, it.id, [{ ...it.actions[0], dest: screenId }, ...it.actions.slice(1)]);
    else this.addInteraction(fromId, { dest: screenId });
  }

  /** The first connection on a page also starts a flow at its screen. */
  private ensureFlow(fromId: string) {
    const page = this.node(this.pageId);
    const start = screenOf(this.store, fromId);
    if (!start || this.flows().length) return;
    this.store.update(page.id, { flows: [{ id: newId(), name: 'Fluxo 1', start: start.id }] });
  }

  /** The current page's flows whose start screen still exists. */
  flows(): Flow[] {
    const page = this.page();
    return page.flows.filter((f) => isScreen(this.store, this.store.get(f.start)) && this.pageOf(f.start) === page.id);
  }

  private setFlows(fn: (l: Flow[]) => Flow[]) {
    const page = this.page();
    this.store.transact(() => this.store.update(page.id, { flows: fn(this.flows().map((f) => ({ ...f }))) }));
  }

  /** Start a new flow at a screen. */
  addFlow(screenId: string) {
    const names = new Set(this.flows().map((f) => f.name));
    let k = this.flows().length + 1;
    while (names.has(`Fluxo ${k}`)) k++;
    this.setFlows((l) => [...l, { id: newId(), name: `Fluxo ${k}`, start: screenId }]);
  }

  renameFlow(flowId: string, name: string) {
    if (name.trim()) this.setFlows((l) => l.map((f) => (f.id === flowId ? { ...f, name: name.trim().slice(0, 100) } : f)));
  }

  removeFlow(flowId: string) {
    this.setFlows((l) => l.filter((f) => f.id !== flowId));
  }

  // ---- Variables --------------------------------------------------------
  variables(): VarCollection[] {
    return collectionsOf(this.store);
  }

  private setVars(fn: (list: VarCollection[]) => VarCollection[], mergeKey?: string) {
    const root = this.store.doc.root;
    this.store.transact(() => this.store.update(root, { variables: fn(structuredClone(collectionsOf(this.store))) }), mergeKey);
  }

  // Collections copied from a library change only in their library.
  private editCollection(colId: string, fn: (c: VarCollection) => void, mergeKey?: string) {
    this.setVars((l) => {
      const c = l.find((x) => x.id === colId);
      if (c && !c.lib) fn(c);
      return l;
    }, mergeKey);
  }

  private editVariable(varId: string, fn: (v: Variable) => void, mergeKey?: string) {
    this.setVars((l) => {
      for (const c of l) {
        const v = c.variables.find((x) => x.id === varId);
        if (v && !c.lib) fn(v);
      }
      return l;
    }, mergeKey);
  }

  /** A new collection with one mode. Returns its id. */
  addCollection(): string {
    const id = newId();
    const name = `Coleção ${this.variables().filter((c) => !c.lib).length + 1}`;
    this.setVars((l) => [...l, { id, name, modes: [{ id: newId(), name: 'Modo 1' }], variables: [], lib: '' }]);
    return id;
  }

  renameCollection(colId: string, name: string) {
    if (name.trim()) this.editCollection(colId, (c) => (c.name = name.trim().slice(0, 100)));
  }

  /** Delete a collection; layers bound to its variables keep their values. */
  deleteCollection(colId: string) {
    if (this.variables().find((c) => c.id === colId)?.lib) return;
    const gone = new Set(this.variables().find((c) => c.id === colId)?.variables.map((v) => v.id));
    this.setVars((l) => this.inlineAliases(l.filter((c) => c.id !== colId), gone));
  }

  /** A new mode, starting with the first mode's values. */
  addMode(colId: string) {
    this.editCollection(colId, (c) => {
      if (c.modes.length >= 40) return;
      const m = { id: newId(), name: `Modo ${c.modes.length + 1}` };
      for (const v of c.variables) if (c.modes[0].id in v.values) v.values[m.id] = structuredClone(v.values[c.modes[0].id]);
      c.modes.push(m);
    });
  }

  renameMode(colId: string, modeId: string, name: string) {
    if (name.trim()) this.editCollection(colId, (c) => c.modes.forEach((m) => m.id === modeId && (m.name = name.trim().slice(0, 100))));
  }

  /** Delete a mode (a collection keeps at least one); layers using it fall back to the first mode. */
  deleteMode(colId: string, modeId: string) {
    this.editCollection(colId, (c) => {
      if (c.modes.length < 2) return;
      c.modes = c.modes.filter((m) => m.id !== modeId);
      for (const v of c.variables) delete v.values[modeId];
    });
  }

  /** A new variable with a default value in every mode. Returns its id. */
  addVariable(colId: string, type: VarType): string {
    const id = newId();
    const base: Record<VarType, [string, VarValue]> = { COLOR: ['cor', '#d9d9d9'], NUMBER: ['número', 0], STRING: ['texto', 'Texto'], BOOLEAN: ['booleano', true] };
    this.editCollection(colId, (c) => {
      const n = c.variables.filter((v) => v.type === type).length + 1;
      c.variables.push({ id, name: `${base[type][0]}-${n}`, type, values: Object.fromEntries(c.modes.map((m) => [m.id, base[type][1]])) });
    });
    return id;
  }

  renameVariable(varId: string, name: string) {
    if (name.trim()) this.editVariable(varId, (v) => (v.name = name.trim().slice(0, 200)));
  }

  /** Delete a variable; bound layers keep their values and aliases to it take its value. */
  deleteVariable(varId: string) {
    if (findVar(this.store, varId)?.col.lib) return;
    this.setVars((l) => this.inlineAliases(l.map((c) => ({ ...c, variables: c.variables.filter((v) => v.id !== varId) })), new Set([varId])));
  }

  /** Replace aliases to removed variables with the value they had (first mode when the modes differ). */
  private inlineAliases(list: VarCollection[], gone: Set<string>): VarCollection[] {
    if (!gone.size) return list;
    for (const c of list)
      for (const v of c.variables)
        for (const [m, val] of Object.entries(v.values)) {
          let x: VarValue | undefined = val;
          for (let d = 0; d < 10 && x != null && typeof x === 'object' && gone.has(x.alias); d++) {
            const f = findVar(this.store, x.alias); // still the old list: the removal isn't stored yet
            x = f ? (f.v.values[m] ?? f.v.values[f.col.modes[0].id]) : undefined;
          }
          if (x == null || (typeof x === 'object' && gone.has(x.alias))) delete v.values[m];
          else v.values[m] = x;
        }
    return list;
  }

  /** Set a variable's value in one mode: a literal, or an alias to another variable of the same type. */
  setVarValue(varId: string, modeId: string, value: VarValue, mergeKey?: string) {
    if (typeof value === 'object') {
      const t = findVar(this.store, value.alias);
      const self = findVar(this.store, varId);
      if (!t || !self || t.v.type !== self.v.type || this.aliasReaches(value.alias, varId)) return;
    }
    this.editVariable(varId, (v) => (v.values[modeId] = value), mergeKey);
  }

  /** Whether following aliases from a variable can reach another (to refuse cycles). */
  aliasReaches(from: string, to: string, depth = 0): boolean {
    if (from === to) return true;
    const f = findVar(this.store, from);
    if (!f || depth > 20) return false;
    return Object.values(f.v.values).some((x) => typeof x === 'object' && this.aliasReaches(x.alias, to, depth + 1));
  }

  /** The properties every selected layer can bind to a variable. */
  bindableKeys() {
    const ns = this.selectedNodes();
    return ns.length ? BINDABLE.filter((b) => ns.every((n) => b.applies(n))) : [];
  }

  /** Bind a property of the selected layers to a variable. */
  bindVariable(key: string, varId: string) {
    const b = bindable(key);
    const f = findVar(this.store, varId);
    if (!b || !f || f.v.type !== b.type) return;
    const ids = this.selection.filter((id) => b.applies(this.node(id)));
    if (!ids.length) return;
    this.store.transact(() => {
      for (const id of ids) {
        const n = this.node(id);
        const patch: Partial<IodNode> = { varBindings: { ...n.varBindings, [key]: varId } };
        // A size set by a variable is a fixed size.
        if (key === 'w' && n.sizingH !== 'FIXED') patch.sizingH = 'FIXED';
        if (key === 'h' && n.sizingV !== 'FIXED') patch.sizingV = 'FIXED';
        this.store.update(id, patch);
      }
      this.fitGroups(ids);
    });
  }

  /** Stop following a variable; the layers keep the value. */
  unbindVariable(key: string) {
    const ids = this.selection.filter((id) => this.node(id).varBindings[key]);
    if (!ids.length) return;
    this.store.transact(() =>
      ids.forEach((id) => {
        const rest = { ...this.node(id).varBindings };
        delete rest[key];
        this.store.update(id, { varBindings: rest });
      }),
    );
  }

  /** Pick a collection's mode for the selection (or the page when nothing is selected); '' goes back to inheriting. */
  setMode(colId: string, modeId: string) {
    const ids = this.selection.length ? this.selection : [this.pageId];
    this.store.transact(() =>
      ids.forEach((id) => {
        const m = { ...this.node(id).varModes };
        if (modeId) m[colId] = modeId;
        else delete m[colId];
        this.store.update(id, { varModes: m });
      }),
    );
  }

  // ---- Component properties ---------------------------------------------
  /** Add a text or boolean property to a main component or set, optionally bound to a layer in it. */
  addComponentProp(ownerId: string, type: ComponentProp['type'], bindTo?: string) {
    const owner = this.node(ownerId);
    const layer = bindTo ? this.node(bindTo) : null;
    const base = layer ? (type === 'TEXT' ? layer.name : `Mostrar ${layer.name}`) : type === 'TEXT' ? 'Texto' : 'Booleana';
    let name = base,
      k = 2;
    while (owner.componentProps.some((p) => p.name === name)) name = `${base} ${k++}`;
    const prop: ComponentProp = { id: newId(), name, type };
    this.store.transact(() => {
      this.store.update(ownerId, { componentProps: [...owner.componentProps, prop] });
      if (layer) this.store.update(layer.id, type === 'TEXT' ? { propText: prop.id } : { propVisible: prop.id });
    });
  }

  renameComponentProp(ownerId: string, propId: string, name: string) {
    const owner = this.node(ownerId);
    const v = name.trim().slice(0, 100);
    if (!v || owner.componentProps.some((p) => p.name === v && p.id !== propId)) return;
    this.store.transact(() => this.store.update(ownerId, { componentProps: owner.componentProps.map((p) => (p.id === propId ? { ...p, name: v } : p)) }));
  }

  /** Remove a property and unbind the layers that used it. */
  removeComponentProp(ownerId: string, propId: string) {
    const owner = this.node(ownerId);
    this.store.transact(() => {
      this.store.update(ownerId, { componentProps: owner.componentProps.filter((p) => p.id !== propId) });
      const walk = (id: string) => {
        const n = this.node(id);
        if (n.propText === propId) this.store.update(id, { propText: '' });
        if (n.propVisible === propId) this.store.update(id, { propVisible: '' });
        n.children.forEach(walk);
      };
      walk(ownerId);
    });
  }

  /** Bind (or unbind, with '') a layer inside a main component to a property. */
  bindProp(layerId: string, kind: 'text' | 'visible', propId: string) {
    this.store.transact(() => this.store.update(layerId, kind === 'text' ? { propText: propId } : { propVisible: propId }));
  }

  /** Give a property a value on the selected instances: the words of its text layers, or whether its layers show. */
  setInstanceProp(prop: ComponentProp, value: string | boolean) {
    const ids = this.selection.filter((id) => isTopInstance(this.node(id)));
    this.store.transact(
      () => {
        for (const id of ids)
          for (const n of boundLayers(this.store, id, prop)) {
            if (prop.type === 'TEXT') {
              this.store.update(n.id, { text: String(value) });
              this.fitText(n.id);
            } else this.store.update(n.id, { visible: !!value });
          }
        this.fitGroups(ids);
      },
      prop.type === 'TEXT' ? 'prop-' + prop.id : undefined,
    );
  }

  /** Place a new instance of a main component with its centre at `at` (world; default: the view centre). */
  createInstance(compId: string, at?: Pt) {
    // A set places its first (default) variant.
    if (this.store.get(compId)?.isComponentSet) compId = variantsOf(this.store, compId)[0]?.id ?? '';
    const c = this.store.get(compId);
    if (!c?.isComponent) return;
    const centre = at ?? this.toWorld(this.viewport.w / 2, this.viewport.h / 2);
    let parent = this.frameAt(centre);
    if (!canHostInstance(this.store, compId, parent)) parent = this.pageId;
    const { root, nodes } = instanceNodes(this.store, compId);
    nodes[root].rotation = 0;
    this.store.transact(() => {
      this.store.insertTree(root, nodes, parent);
      this.setWorldCentre(root, centre, nodes[root].w, nodes[root].h, worldMatrix(this.store, parent));
      this.fitGroups([root]);
    });
    this.select([root]);
  }

  /** An instance next to its main component (right of it). */
  createInstanceBeside(compId: string) {
    const c = this.store.get(compId);
    if (!c) return;
    const m = worldMatrix(this.store, compId);
    const centre = ap(m, c.w / 2, c.h / 2);
    if (this.pageOf(compId) !== this.pageId) this.setPage(this.pageOf(compId)!);
    this.createInstance(compId, { x: centre.x + c.w + 40, y: centre.y });
  }

  /** Select a main component, switching page and moving the view to it. */
  goToComponent(compId: string) {
    const page = this.pageOf(compId);
    if (!page) return;
    if (page !== this.pageId) this.setPage(page);
    this.select([compId]);
    this.zoomToSelection();
  }

  /** Ctrl+Alt+B: turn the selected instances into plain layers. */
  detachSelection() {
    const ids = this.selection.filter((id) => isTopInstance(this.node(id)));
    if (!ids.length) return;
    this.store.transact(() => ids.forEach((id) => detachInstance(this.store, id)));
    this.emit();
  }

  /** Undo every override on the selected instances (or layers inside them). */
  resetSelection() {
    const ids = this.selection.filter((id) => isSealed(this.node(id)));
    if (!ids.length) return;
    this.store.transact(() => {
      ids.forEach((id) => resetOverrides(this.store, id));
      this.fitGroups(ids);
    });
  }

  /** Show another main component in the selected instances. */
  swapSelection(compId: string) {
    const ids = this.selection.filter((id) => isTopInstance(this.node(id)) && this.node(id).componentId !== compId && canHostInstance(this.store, compId, this.node(id).parent!));
    if (!ids.length || !this.store.get(compId)?.isComponent) return;
    this.store.transact(() => {
      ids.forEach((id) => swapInstance(this.store, id, compId));
      this.fitGroups(ids);
    });
  }

  ungroupSelection() {
    const groups = this.selection.filter((id) => ['GROUP', 'FRAME', 'BOOLEAN'].includes(this.node(id).type) && this.node(id).children.length && !isSealed(this.node(id)));
    if (!groups.length) return;
    const freed: string[] = [];
    this.store.transact(() => {
      for (const g of groups) {
        const gn = this.node(g);
        const parent = this.node(gn.parent!);
        let index = parent.children.indexOf(g);
        for (const c of [...gn.children]) {
          this.reparentKeep(c, parent.id, index++);
          freed.push(c);
        }
        this.store.remove(g);
      }
      this.fitGroups(freed);
    });
    this.select(freed);
  }

  reorder(kind: 'forward' | 'backward' | 'front' | 'back') {
    const ids = this.structural();
    if (!ids.length) return;
    this.store.transact(() => {
      for (const id of kind === 'forward' || kind === 'front' ? [...ids].reverse() : ids) {
        const p = this.node(this.node(id).parent!);
        const i = p.children.indexOf(id);
        const to = kind === 'front' ? p.children.length - 1 : kind === 'back' ? 0 : kind === 'forward' ? Math.min(p.children.length - 1, i + 1) : Math.max(0, i - 1);
        if (to !== i) this.store.reparent(id, p.id, to);
      }
    });
  }

  /** Move layers in the tree (drag and drop in the layers panel). */
  moveLayers(ids: string[], parentId: string, index: number) {
    const valid = ids.filter((id) => !this.store.isAncestor(id, parentId) && !isMirror(this.node(id)));
    if (!valid.length || !canPlace(this.store, valid, parentId)) return;
    const oldParents = valid.map((id) => this.node(id).parent!);
    this.store.transact(() => {
      let i = index;
      for (const id of valid) {
        const cur = this.node(id);
        if (cur.parent === parentId && this.node(parentId).children.indexOf(id) < i) i--;
        this.reparentKeep(id, parentId, i++);
      }
      this.fitGroups([...oldParents, ...valid].filter((x) => this.store.get(x)));
    });
    this.select(valid);
  }

  align(kind: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom') {
    const ids = this.topSelection();
    if (!ids.length) return;
    let ref: Rect | null;
    if (ids.length === 1) {
      const p = this.node(this.node(ids[0]).parent!);
      if (p.type === 'PAGE') return;
      ref = worldBounds(this.store, p.id);
    } else ref = unionBounds(this.store, ids);
    if (!ref) return;
    this.store.transact(() => {
      for (const id of ids) {
        const b = worldBounds(this.store, id);
        let dx = 0,
          dy = 0;
        if (kind === 'left') dx = ref!.x - b.x;
        if (kind === 'hcenter') dx = ref!.x + ref!.w / 2 - (b.x + b.w / 2);
        if (kind === 'right') dx = ref!.x + ref!.w - (b.x + b.w);
        if (kind === 'top') dy = ref!.y - b.y;
        if (kind === 'vcenter') dy = ref!.y + ref!.h / 2 - (b.y + b.h / 2);
        if (kind === 'bottom') dy = ref!.y + ref!.h - (b.y + b.h);
        this.moveByWorld(id, dx, dy);
      }
      this.fitGroups(ids);
    });
  }

  nudge(dx: number, dy: number) {
    const ids = this.topSelection().filter((id) => !this.node(id).locked);
    if (!ids.length) return;
    this.store.transact(() => {
      ids.forEach((id) => this.moveByWorld(id, dx, dy));
      this.fitGroups(ids);
    }, 'nudge');
  }

  toggleVisible(ids = this.selection) {
    if (!ids.length) return;
    const show = ids.some((id) => !this.node(id).visible);
    this.store.transact(() => ids.forEach((id) => this.store.update(id, { visible: show })));
  }
  toggleLocked(ids = this.selection) {
    if (!ids.length) return;
    const lock = ids.some((id) => !this.node(id).locked);
    this.store.transact(() => ids.forEach((id) => this.store.update(id, { locked: lock })));
    if (lock) this.select(this.selection.filter((id) => !ids.includes(id)));
  }

  /** Layout grids drawn over frames (Ctrl+Shift+4). A view preference, remembered across launches like Figma's. */
  showGrids = readViewPref(GRIDS_PREF, true);
  toggleGrids() {
    this.showGrids = !this.showGrids;
    writeViewPref(GRIDS_PREF, this.showGrids);
    this.emit();
  }

  toggleRulers() {
    this.rulers = !this.rulers;
    this.emit();
  }
  selectAll() {
    const sel = this.selection[0];
    const parent = sel ? this.node(this.node(sel).parent!) : this.page();
    this.select(parent.children.filter((c) => this.node(c).visible && !this.node(c).locked));
  }

  // ---- Text editing ------------------------------------------------------
  startTextEdit(id: string) {
    this.editingText = id;
    this.selection = [id];
    const len = this.node(id).text.length;
    this.textSel = { a: 0, b: len };
    this.emit();
  }
  /** The caret or selection inside the text being edited (from its input box). */
  setTextSel(a: number, b: number) {
    if (this.textSel.a === a && this.textSel.b === b) return;
    this.textSel = { a: Math.min(a, b), b: Math.max(a, b) };
    this.emit();
  }
  setText(id: string, text: string) {
    const n = this.node(id);
    const autoName = (t: string) => t.trim().split('\n')[0].slice(0, 40) || TYPE_LABEL.TEXT;
    // A text layer keeps following its content until it is renamed by hand.
    const following = n.name === TYPE_LABEL.TEXT || n.name === autoName(n.text);
    const runs = shiftRuns(n.runs, n.text, text);
    this.store.transact(() => {
      this.store.update(id, following ? { text, name: autoName(text), runs } : { text, runs });
      this.fitText(id);
      this.fitGroups([id]);
    }, 'text-' + id);
  }
  finishTextEdit() {
    const id = this.editingText;
    if (!id) return;
    this.editingText = null;
    const n = this.store.get(id);
    if (n && !n.text.trim()) {
      const parent = n.parent!;
      this.store.transact(() => {
        this.store.remove(id);
        this.fitGroups([parent].filter((p) => this.store.get(p)));
      });
      this.selection = [];
    }
    this.tool = 'MOVE';
    this.emit();
  }

  // ---- Character and paragraph styles ------------------------------------
  /** The characters selected inside the text being edited, when there are any. */
  textRange(): { id: string; a: number; b: number } | null {
    const id = this.editingText;
    if (!id || !this.store.get(id) || this.textSel.a === this.textSel.b) return null;
    return { id, ...this.textSel };
  }
  /**
   * A character style over what is being styled: the selected characters while editing,
   * otherwise every character of the selected text layers. null when it varies.
   */
  textStyleValue<K extends keyof RunStyle>(key: K): RunStyle[K] | null {
    const r = this.textRange();
    const parts: { n: IodNode; a: number; b: number }[] = r
      ? [{ n: this.node(r.id), a: r.a, b: r.b }]
      : this.selectedNodes()
          .filter((n) => n.type === 'TEXT')
          .map((n) => ({ n, a: 0, b: Math.max(1, n.text.length) }));
    let v: RunStyle[K] | undefined;
    for (const { n, a, b } of parts) {
      const cuts = new Set([a, ...n.runs.flatMap((x) => [x.start, x.end]).filter((i) => i > a && i < b)]);
      const keyChars = key === 'listType' ? (() => { const s = paragraphSpan(n.text, a, b); return [s.start]; })() : [...cuts];
      for (const i of keyChars) {
        const x = styleAt(n, i)[key];
        if (v === undefined) v = x;
        else if (v !== x) return null;
      }
    }
    return v ?? null;
  }
  /**
   * Set character styles: on the selected characters while editing, otherwise on the whole of
   * every selected text layer (its runs stop overriding them). Lists apply to whole paragraphs.
   */
  setTextStyle(patch: Partial<RunStyle>, mergeKey?: string) {
    const keys = Object.keys(patch) as (keyof RunStyle)[];
    if (!keys.every((k) => (RUN_KEYS as readonly string[]).includes(k))) return;
    const r = this.textRange() ?? (this.editingText && patch.listType ? { id: this.editingText, ...this.textSel } : null);
    const ids = r ? [r.id] : this.selectedNodes().filter((n) => n.type === 'TEXT' && !this.isHiddenOrLocked(n.id)).map((n) => n.id);
    if (!ids.length) return;
    this.store.transact(() => {
      for (const id of ids) {
        const n = this.node(id);
        if (r) {
          const span = patch.listType ? paragraphSpan(n.text, r.a, r.b) : { start: r.a, end: r.b };
          let runs = styleRange(n, span.start, span.end, patch);
          // An empty last paragraph has no character to carry its list: the layer's own setting covers it.
          if (patch.listType && span.end === n.text.length && (n.text.endsWith('\n') || !n.text) && n.listType !== patch.listType) {
            // Earlier paragraphs keep the list they show now.
            let m: IodNode = { ...n, runs };
            for (const p of paragraphs(n.text)) {
              if (p.start >= span.start) break;
              m = { ...m, runs: styleRange(m, p.start, p.end + 1, { listType: styleAt(m, p.start).listType }) };
            }
            m = { ...m, listType: patch.listType };
            runs = cleanRuns(m.runs, n.text.length, baseStyle(m));
            this.store.update(id, { listType: patch.listType });
          }
          this.store.update(id, { runs });
        } else {
          const own: Partial<IodNode> = {};
          for (const k of keys) {
            if (k === 'color') own.fills = [solid(patch.color || '#000000', patch.colorOpacity ?? 1)];
            else if (k !== 'colorOpacity') Object.assign(own, { [k]: patch[k] });
          }
          this.store.update(id, { ...own, runs: dropRunKeys(n, keys) });
        }
        this.fitText(id);
        this.fitGroups([id]);
      }
    }, mergeKey);
  }
  /** Bold, italic, underline, strikethrough and lists switched on and off (Ctrl+B, I, U, Shift+X, Shift+7/8). */
  toggleTextStyle(kind: 'bold' | 'italic' | 'underline' | 'strike' | 'bullet' | 'number') {
    if (kind === 'bold') {
      const w = this.textStyleValue('fontWeight');
      return this.setTextStyle({ fontWeight: w != null && w >= 600 ? 400 : 700 });
    }
    if (kind === 'italic') return this.setTextStyle({ italic: this.textStyleValue('italic') !== true });
    if (kind === 'underline' || kind === 'strike') {
      const d = kind === 'underline' ? 'UNDERLINE' : 'STRIKETHROUGH';
      return this.setTextStyle({ textDecoration: this.textStyleValue('textDecoration') === d ? 'NONE' : d });
    }
    const l = kind === 'bullet' ? 'BULLET' : 'NUMBER';
    this.setTextStyle({ listType: this.textStyleValue('listType') === l ? 'NONE' : l });
  }
  /** Where the caret and selection of the text being edited are, in world units. */
  textCaret(): { caret: { x: number; y: number; h: number }; rects: { x: number; y: number; w: number; h: number }[]; m: M } | null {
    const id = this.editingText;
    const n = id ? this.store.get(id) : null;
    if (!n) return null;
    const L = layoutText(n);
    return { caret: caretAt(L, this.textSel.b), rects: rangeRects(L, this.textSel.a, this.textSel.b), m: worldMatrix(this.store, n.id) };
  }
  /** The character position of the text being edited nearest a world point. */
  textIndexAt(w: Pt): number | null {
    const n = this.editingText ? this.store.get(this.editingText) : null;
    if (!n) return null;
    const p = ap(inv(worldMatrix(this.store, n.id)), w.x, w.y);
    return indexAt(layoutText(n), p);
  }
  /** Is a world point on the text being edited (with a little slack)? */
  onEditingText(w: Pt): boolean {
    const n = this.editingText ? this.store.get(this.editingText) : null;
    if (!n) return false;
    const p = ap(inv(worldMatrix(this.store, n.id)), w.x, w.y);
    const pad = 4 / this.cam.zoom;
    return p.x >= -pad && p.y >= -pad && p.x <= n.w + pad && p.y <= n.h + pad;
  }
  wordAround(i: number) {
    const n = this.editingText ? this.store.get(this.editingText) : null;
    return n ? wordAt(n.text, i) : { a: i, b: i };
  }

  // ---- Vector paths ------------------------------------------------------
  /**
   * Store absolute points (in the node's current local frame) on a VECTOR,
   * re-fitting its box to the curve while keeping it in place on screen.
   */
  private writePoints(id: string, pts: VPoint[], closed: boolean) {
    const n = this.node(id);
    // Other contours keep their place; the box fits all of them.
    const extras = n.contours.map((c) => ({ closed: c.closed, points: localPoints({ points: c.points, w: n.w, h: n.h }) }));
    const all = [{ points: pts, closed }, ...extras].filter((c) => c.points.length).map((c) => pathBounds(c.points, c.closed));
    const b = all.length ? boundsOf(all.flatMap((r) => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }])) : pathBounds(pts, closed);
    const world = mul(worldMatrix(this.store, id), T(b.x, b.y));
    const place = placeFromWorld({ ...n, w: b.w, h: b.h }, world, parentMatrix(this.store, id));
    this.store.update(id, { ...place, w: b.w, h: b.h, points: normalize(pts, b), closed, contours: extras.map((c) => ({ points: normalize(c.points, b), closed: c.closed })) });
    this.fitGroups([id]);
  }
  /** Pen points (parent coordinates) → the node's local frame (pen paths are unrotated). */
  private penToLocal(id: string, pts: VPoint[]): VPoint[] {
    const n = this.node(id);
    return pts.map((p) => ({ x: p.x - n.x, y: p.y - n.y, ix: p.ix - n.x, iy: p.iy - n.y, ox: p.ox - n.x, oy: p.oy - n.y }));
  }
  private penDown(w: Pt, e: PointerInfo) {
    if (this.pen && this.pen.id && this.pen.pts.length >= 2) {
      const first = this.toScreen(ap(parentMatrix(this.store, this.pen.id), this.pen.pts[0].x, this.pen.pts[0].y));
      if (Math.hypot(first.x - e.sx, first.y - e.sy) < 8) {
        const id = this.pen.id;
        this.store.transact(() => this.writePoints(id, this.penToLocal(id, this.pen!.pts), true));
        return this.finishPen();
      }
    }
    if (!this.pen) {
      this.select([]);
      this.pen = { id: null, parentId: this.frameAt(w), pts: [] };
    }
    const pen = this.pen;
    let p = ap(inv(worldMatrix(this.store, pen.parentId)), w.x, w.y);
    const last = pen.pts[pen.pts.length - 1];
    if (e.shift && last) {
      const s = snap45(last, p);
      p = s;
    }
    pen.pts.push(anchor(p.x, p.y));
    this.store.begin('pen');
    if (!pen.id) {
      const count = this.node(pen.parentId).children.filter((c) => this.node(c).type === 'VECTOR').length;
      const node = makeNode('VECTOR', { x: p.x, y: p.y, w: 0, h: 0, points: [anchor(0, 0)], name: `Vetor ${count + 1}` });
      this.store.insert(node, pen.parentId);
      pen.id = node.id;
    }
    this.writePoints(pen.id, this.penToLocal(pen.id, pen.pts), false);
    this.drag = { kind: 'pen', index: pen.pts.length - 1, start: p };
    this.emit();
  }
  /** End the pen session; a path needs at least two points to stay. */
  finishPen() {
    const pen = this.pen;
    this.pen = null;
    this.penHover = null;
    if (pen?.id && this.store.get(pen.id)) {
      if (pen.pts.length < 2) this.store.transact(() => this.store.remove(pen.id!));
      else this.selection = [pen.id];
    }
    this.tool = 'MOVE';
    this.emit();
  }

  enterPathEdit(id: string) {
    if (this.node(id).type !== 'VECTOR' || this.node(id).locked) return;
    this.selection = [id];
    this.pathEdit = { id, sel: null };
    this.emit();
  }
  exitPathEdit() {
    if (!this.pathEdit) return;
    this.pathEdit = null;
    this.emit();
  }
  /** Screen geometry of the path being edited (anchors, and handles of the selected point). */
  pathView(): PathView | null {
    const pe = this.pathEdit;
    const n = pe && this.store.get(pe.id);
    if (!pe || !n) return null;
    const m = worldMatrix(this.store, n.id);
    const s = (x: number, y: number) => this.toScreen(ap(m, x, y));
    const pts = localPoints(n);
    const handles: PathView['handles'] = [];
    if (pe.sel != null && pts[pe.sel]) {
      const p = pts[pe.sel];
      const from = s(p.x, p.y);
      if (p.ix !== p.x || p.iy !== p.y) handles.push({ index: pe.sel, which: 'in', at: s(p.ix, p.iy), from });
      if (p.ox !== p.x || p.oy !== p.y) handles.push({ index: pe.sel, which: 'out', at: s(p.ox, p.oy), from });
    }
    return { id: n.id, closed: n.closed, anchors: pts.map((p) => s(p.x, p.y)), handles, sel: pe.sel };
  }
  /** Pointer down while editing points. Returns false when the click leaves the path. */
  private pathDown(w: Pt, e: PointerInfo): boolean {
    const pe = this.pathEdit!;
    const view = this.pathView();
    if (!view) return false;
    const n = this.node(pe.id);
    const orig = localPoints(n);
    const local = ap(inv(worldMatrix(this.store, n.id)), w.x, w.y);
    const near = (p: Pt) => Math.hypot(p.x - e.sx, p.y - e.sy) < 7;
    const m0 = worldMatrix(this.store, n.id);
    const h = view.handles.find((q) => near(q.at));
    if (h) {
      this.store.begin();
      this.drag = { kind: 'pathHandle', index: h.index, which: h.which, orig, m0 };
      return true;
    }
    const i = view.anchors.findIndex(near);
    if (i >= 0) {
      pe.sel = i;
      this.store.begin();
      this.drag = { kind: 'pathPoint', index: i, start: local, orig, m0, moved: false };
      this.emit();
      return true;
    }
    const hit = nearestOnPath(orig, n.closed, local);
    if (hit && hit.d * this.cam.zoom < 6) {
      // Click on a segment: add a point there without changing the curve.
      const split = splitSegment(orig, hit.seg, hit.t);
      this.store.begin();
      this.writePoints(n.id, split.pts, n.closed);
      pe.sel = split.index;
      const m1 = worldMatrix(this.store, n.id);
      this.drag = { kind: 'pathPoint', index: split.index, start: ap(inv(m1), w.x, w.y), orig: localPoints(this.node(n.id)), m0: m1, moved: false };
      this.emit();
      return true;
    }
    if (hitShape(n, local, 4 / this.cam.zoom)) {
      // Inside the shape: stay in point editing, just drop the point selection.
      pe.sel = null;
      this.emit();
      return true;
    }
    return false;
  }
  private pathDrag(d: Extract<Drag, { kind: 'pathPoint' | 'pathHandle' }>, w: Pt, e: PointerInfo) {
    const id = this.pathEdit?.id;
    if (!id) return;
    const n = this.node(id);
    // The box re-fits while dragging, so work in the frame the drag started in.
    const at = ap(inv(d.m0), w.x, w.y);
    const pts = d.orig.map((p) => ({ ...p }));
    if (d.kind === 'pathPoint') {
      let dx = at.x - d.start.x,
        dy = at.y - d.start.y;
      if (!d.moved && Math.hypot(dx, dy) * this.cam.zoom < 2) return;
      d.moved = true;
      if (e.shift) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
      const p = pts[d.index];
      Object.assign(p, { x: p.x + dx, y: p.y + dy, ix: p.ix + dx, iy: p.iy + dy, ox: p.ox + dx, oy: p.oy + dy });
    } else {
      const p = pts[d.index];
      const [hx, hy, ox, oy] = d.which === 'in' ? ['ix', 'iy', 'ox', 'oy'] as const : ['ox', 'oy', 'ix', 'iy'] as const;
      p[hx] = at.x;
      p[hy] = at.y;
      // Handles stay mirrored (smooth point) unless Alt breaks them.
      if (!e.alt) {
        p[ox] = 2 * p.x - at.x;
        p[oy] = 2 * p.y - at.y;
      }
    }
    this.store.transact(() => this.writePoints(id, toFrame(pts, mul(inv(worldMatrix(this.store, id)), d.m0)), n.closed));
  }
  private editPoints(fn: (pts: VPoint[], closed: boolean) => VPoint[] | null) {
    const pe = this.pathEdit;
    if (!pe) return;
    const n = this.node(pe.id);
    const next = fn(localPoints(n), n.closed);
    if (!next) return;
    this.store.transact(() => {
      if (next.length < 2) {
        const parent = n.parent!;
        this.store.remove(n.id);
        this.fitGroups([parent].filter((p) => this.store.get(p)));
      } else this.writePoints(n.id, next, n.closed && next.length > 2);
    });
  }
  deleteSelectedPoint() {
    const sel = this.pathEdit?.sel;
    if (sel == null) return;
    this.editPoints((pts) => pts.filter((_, i) => i !== sel));
    if (this.pathEdit) this.pathEdit.sel = null;
    this.emit();
  }
  togglePointSmooth(i: number) {
    this.editPoints((pts, closed) => toggleSmooth(pts, i, closed));
  }

  // ---- Snapping -----------------------------------------------------------
  /** World boxes that moving layers can snap to: their siblings and their container. */
  private snapTargets(moving: string[]): Rect[] {
    const first = moving[0];
    if (!first) return [];
    const parentId = this.node(first).parent!;
    const parent = this.node(parentId);
    const out: Rect[] = [];
    for (const c of parent.children) {
      if (moving.some((m) => this.store.isAncestor(m, c) || this.store.isAncestor(c, m))) continue;
      const n = this.node(c);
      if (n.visible) out.push(worldBounds(this.store, c));
    }
    if (parent.type !== 'PAGE') out.push(worldBounds(this.store, parentId));
    return out;
  }
  /** Snap a rect's edges/centre to targets; returns the correction and the guides to show. */
  private snapRect(r: Rect, targets: Rect[]): { dx: number; dy: number; guides: Guide[] } {
    const tol = SNAP_PX / this.cam.zoom;
    let bx: { d: number; v: number; t: Rect } | null = null,
      by: { d: number; v: number; t: Rect } | null = null;
    const xs = [r.x, r.x + r.w / 2, r.x + r.w],
      ys = [r.y, r.y + r.h / 2, r.y + r.h];
    for (const t of targets) {
      for (const tv of [t.x, t.x + t.w / 2, t.x + t.w])
        for (const v of xs) if (Math.abs(tv - v) <= tol && (!bx || Math.abs(tv - v) < Math.abs(bx.d))) bx = { d: tv - v, v: tv, t };
      for (const tv of [t.y, t.y + t.h / 2, t.y + t.h])
        for (const v of ys) if (Math.abs(tv - v) <= tol && (!by || Math.abs(tv - v) < Math.abs(by.d))) by = { d: tv - v, v: tv, t };
    }
    const dx = bx?.d ?? 0,
      dy = by?.d ?? 0;
    const s = { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h };
    const guides: Guide[] = [];
    // Draw a guide for every target aligned with the snapped rect on that line.
    const eps = 0.01;
    for (const t of targets) {
      if (bx)
        for (const tv of [t.x, t.x + t.w / 2, t.x + t.w])
          if (Math.abs(tv - bx.v) < eps) guides.push({ x1: bx.v, y1: Math.min(s.y, t.y), x2: bx.v, y2: Math.max(s.y + s.h, t.y + t.h) });
      if (by)
        for (const tv of [t.y, t.y + t.h / 2, t.y + t.h])
          if (Math.abs(tv - by.v) < eps) guides.push({ x1: Math.min(s.x, t.x), y1: by.v, x2: Math.max(s.x + s.w, t.x + t.w), y2: by.v });
    }
    return { dx, dy, guides };
  }
  /** Snap a single world point (drawing and resizing). */
  private snapPoint(p: Pt, exclude: string[], container: string): Pt {
    const parent = this.node(container);
    const targets: Rect[] = parent.children.filter((c) => !exclude.some((x) => this.store.isAncestor(x, c)) && this.node(c).visible).map((c) => worldBounds(this.store, c));
    if (parent.type !== 'PAGE') targets.push(worldBounds(this.store, container));
    const s = this.snapRect({ x: p.x, y: p.y, w: 0, h: 0 }, targets);
    this.guides = s.guides;
    return { x: p.x + s.dx, y: p.y + s.dy };
  }

  // ---- Images -------------------------------------------------------------
  /** Place images as image-filled rectangles at their natural size (capped), centred on a world point. */
  insertImages(images: { ref: string; url: string; width: number; height: number; name: string }[], at?: Pt) {
    if (!images.length) return;
    if (this.editingText) this.finishTextEdit();
    const c = at ?? this.toWorld(this.viewport.w / 2, this.viewport.h / 2);
    const parentId = this.frameAt(c);
    const pw = worldMatrix(this.store, parentId);
    const ids: string[] = [];
    this.store.transact(() => {
      images.forEach((img, i) => {
        this.store.addImage(img.ref, img.url);
        const s = Math.min(1, 2000 / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * s)),
          h = Math.max(1, Math.round(img.height * s));
        const p = centreToLocal(pw, { x: c.x + i * 20, y: c.y + i * 20 }, w, h);
        const fill: Paint = { type: 'IMAGE', color: '#d9d9d9', opacity: 1, visible: true, imageRef: img.ref, scaleMode: 'FILL' };
        const node = makeNode('RECTANGLE', { name: img.name.slice(0, 200) || 'Imagem', x: Math.round(p.x), y: Math.round(p.y), w, h, fills: [fill] });
        this.store.insert(node, parentId);
        ids.push(node.id);
      });
    });
    this.tool = 'MOVE';
    this.select(ids);
  }

  /**
   * Bring SVG markup in as layers: a frame the SVG's size, centred at `at`
   * (or the view), holding its shapes, text, groups and pictures. One undo step.
   * Returns what could not be imported.
   */
  insertSvg(text: string, name: string, at?: Pt): string[] {
    if (this.readOnly || this.devMode) return [];
    if (this.editingText) this.finishTextEdit();
    const r = importSvg(text, name);
    const c = at ?? this.toWorld(this.viewport.w / 2, this.viewport.h / 2);
    const parentId = this.frameAt(c);
    const root = r.nodes[r.root];
    const p = centreToLocal(worldMatrix(this.store, parentId), c, root.w, root.h);
    root.x = Math.round(p.x);
    root.y = Math.round(p.y);
    const texts = Object.values(r.nodes).filter((n) => n.type === 'TEXT').map((n) => n.id);
    this.store.transact(() => {
      for (const [ref, url] of Object.entries(r.images)) this.store.addImage(ref, url);
      this.store.insertTree(r.root, r.nodes, parentId);
      for (const id of texts) this.fitText(id);
    });
    this.tool = 'MOVE';
    this.select([r.root]);
    return r.skipped;
  }

  // ---- Image paints: crop, turn, replace --------------------------------------
  /** Edit an image paint's crop on the canvas (switching it to the crop mode). */
  startCrop(id: string, index: number) {
    const n = this.store.get(id);
    const f = n?.fills[index];
    if (!n || f?.type !== 'IMAGE' || this.readOnly || this.devMode) return;
    if (this.editingText) this.finishTextEdit();
    if (f.scaleMode !== 'CROP' || !f.crop) {
      // Start from what shows now.
      const pic = paintPicture(this.store, f);
      const r = pic ? imagePlacement(n.w, n.h, pic.w, pic.h, f.scaleMode === 'TILE' ? 'FILL' : f.scaleMode, f.crop) : { x: 0, y: 0, w: n.w, h: n.h };
      const crop: [number, number, number, number] = [r.x / n.w, r.y / n.h, r.w / n.w, r.h / n.h];
      this.store.transact(() => this.store.update(id, { fills: n.fills.map((p, i) => (i === index ? { ...p, scaleMode: 'CROP' as const, crop } : p)) }));
    }
    this.cropEdit = { id, index };
    this.selection = [id];
    this.emit();
  }
  setCrop(crop: [number, number, number, number], mergeKey = 'crop') {
    const c = this.cropEdit;
    const n = c && this.store.get(c.id);
    if (!c || !n) return;
    this.store.transact(() => this.store.update(c.id, { fills: n.fills.map((p, i) => (i === c.index ? { ...p, crop } : p)) }), mergeKey);
  }
  endCrop() {
    if (!this.cropEdit) return;
    this.cropEdit = null;
    this.emit();
  }
  /** Turn the picture of an image paint a quarter turn, on every selected layer that has one there. */
  rotateImage(index: number) {
    this.updateSelection((n) => {
      const f = n.fills[index];
      if (f?.type !== 'IMAGE') return null;
      const rot = ((f.imageRotation ?? 0) + 90) % 360;
      // A crop keeps its centre and swaps its proportions with the picture.
      let crop = f.crop;
      if (f.scaleMode === 'CROP' && crop) {
        const [x, y, w, h] = crop;
        const cx = x + w / 2,
          cy = y + h / 2;
        const nw = (h * n.h) / n.w,
          nh = (w * n.w) / n.h;
        crop = [cx - nw / 2, cy - nh / 2, nw, nh];
      }
      return { fills: n.fills.map((p, i) => (i === index ? { ...p, imageRotation: rot, crop } : p)) };
    });
  }
  /** Put another picture in an image paint of the selected layers. */
  replaceImage(index: number, img: { ref: string; url: string }) {
    this.store.transact(() => {
      this.store.addImage(img.ref, img.url);
      for (const id of this.selection) {
        const n = this.node(id);
        if (n.fills[index]?.type !== 'IMAGE') continue;
        this.store.update(id, { fills: n.fills.map((p, i) => (i === index ? { ...p, imageRef: img.ref, imageRotation: 0, crop: undefined, scaleMode: p.scaleMode === 'CROP' ? 'FILL' : p.scaleMode } : p)) });
      }
    });
  }

  // ---- Pointer interaction ----------------------------------------------
  pointerDown(e: PointerInfo) {
    if (this.editingText) this.finishTextEdit();
    if (this.cropEdit) this.endCrop();
    const w = this.toWorld(e.sx, e.sy);
    if (e.button === 1 || this.spaceDown || this.tool === 'HAND' || this.readOnly) {
      this.drag = { kind: 'pan', sx: e.sx, sy: e.sy, cam: { x: this.cam.x, y: this.cam.y } };
      return this.emit();
    }
    if (e.button !== 0) return;
    if (this.tool === 'ANNOTATE') return this.annotateAt(w);
    if (this.tool === 'MEASURE') return this.measureAt(w);
    if (this.devMode) {
      const id = this.devPick(w);
      return this.select(id ? [id] : []);
    }
    if (this.tool === 'PEN') return this.penDown(w, e);
    if (this.tool === 'PENCIL') {
      this.select([]);
      this.pencil = { id: newId(), parentId: this.frameAt(w), pts: [w], pressures: [e.pressure ?? 0.5], pen: !!e.pen };
      this.drag = { kind: 'pencil' };
      return this.emit();
    }
    if (this.pathEdit && this.tool === 'MOVE') {
      if (this.pathDown(w, e)) return;
      this.exitPathEdit();
    }

    if (this.tool === 'COMMENT') {
      // A click on the canvas starts a new comment there (or closes the open one).
      if (this.openThread || this.draftComment) {
        this.openThread = null;
        this.draftComment = null;
      } else this.draftComment = w;
      return this.emit();
    }
    if (!this.picking) {
      const parentId = this.frameAt(w, [], this.tool === 'SECTION');
      const start = this.tool === 'TEXT' ? w : this.snapPoint(w, [], parentId);
      this.store.begin();
      this.drag = { kind: 'create', tool: this.tool, parentId, parentWorld: worldMatrix(this.store, parentId), start, ssx: e.sx, ssy: e.sy, id: null };
      return;
    }

    const gh = this.gradientHit(e.sx, e.sy);
    if (gh != null && this.paintEdit) {
      this.store.begin();
      this.drag = { kind: 'gradient', which: gh, m0: worldMatrix(this.store, this.paintEdit.id) };
      return;
    }

    if (this.connectHandleHit(e.sx, e.sy)) {
      this.drag = { kind: 'connect', from: this.selection[0] };
      this.connecting = { from: this.selection[0], to: w, target: null };
      return this.emit();
    }

    const oh = this.overlayHit(e.sx, e.sy);
    if (oh?.lineEnd != null) {
      const id = this.selection[0];
      const n = this.node(id);
      const m = worldMatrix(this.store, id);
      const other = oh.lineEnd === 0 ? ap(m, n.w, 0) : ap(m, 0, 0);
      this.store.begin();
      this.drag = { kind: 'lineEnd', id, which: oh.lineEnd, other, parentWorld: parentMatrix(this.store, id) };
      return;
    }
    if (oh?.handle) {
      this.store.begin();
      if (this.selection.length === 1) {
        const id = this.selection[0];
        const n = this.node(id);
        this.drag = {
          kind: 'resize',
          id,
          handle: oh.handle,
          m0: worldMatrix(this.store, id),
          parentWorld: parentMatrix(this.store, id),
          w0: n.w,
          h0: n.h,
          sub: isGroupLike(n) || this.tool === 'SCALE' ? this.snapshotSubtree(id) : {},
        };
      } else {
        this.drag = {
          kind: 'resizeMulti',
          handle: oh.handle,
          r0: unionBounds(this.store, this.selection)!,
          items: this.topSelection().map((id) => {
            const n = this.node(id);
            return { id, c: ap(worldMatrix(this.store, id), n.w / 2, n.h / 2), w: n.w, h: n.h, parentWorld: parentMatrix(this.store, id), type: n.type };
          }),
          sub: this.tool === 'SCALE' ? Object.assign({}, ...this.topSelection().map((id) => this.snapshotSubtree(id))) : {},
        };
      }
      return;
    }
    if (oh?.rotate) {
      const ids = this.topSelection();
      const r = unionBounds(this.store, ids)!;
      const c = ids.length === 1 ? ap(worldMatrix(this.store, ids[0]), this.node(ids[0]).w / 2, this.node(ids[0]).h / 2) : { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      this.store.begin();
      this.drag = {
        kind: 'rotate',
        c,
        a0: deg(Math.atan2(w.y - c.y, w.x - c.x)),
        items: ids.map((id) => {
          const n = this.node(id);
          return { id, rot: n.rotation, c: ap(worldMatrix(this.store, id), n.w / 2, n.h / 2), parentWorld: parentMatrix(this.store, id) };
        }),
      };
      return;
    }

    const hit = this.hitTest(w);
    if (hit) {
      const target = this.selectTarget(hit);
      if (e.shift) this.toggleSelect(target);
      else if (!this.selection.includes(target)) this.select([target]);
      if (!this.selection.includes(target)) return;
      this.store.begin();
      if (e.alt) {
        // Alt-drag duplicates: move the copies, leave the originals.
        this.duplicateSelection(0);
      }
      const items = this.structural()
        .filter((id) => !this.node(id).locked)
        .map((id) => ({ id, world: worldMatrix(this.store, id), parentWorld: parentMatrix(this.store, id) }));
      this.drag = this.moveDrag(w, items);
      return;
    }
    this.drag = { kind: 'marquee', sx: e.sx, sy: e.sy, base: e.shift ? [...this.selection] : [] };
    if (!e.shift) this.select([]);
  }

  /** Start moving a specific layer (e.g. dragging a frame by its name label). */
  startMove(id: string, e: PointerInfo) {
    if (this.editingText) this.finishTextEdit();
    if (e.shift) this.toggleSelect(id);
    else if (!this.selection.includes(id)) this.select([id]);
    if (!this.selection.includes(id) || this.node(id).locked) return;
    this.store.begin();
    const items = this.structural()
      .filter((s) => !this.node(s).locked)
      .map((s) => ({ id: s, world: worldMatrix(this.store, s), parentWorld: parentMatrix(this.store, s) }));
    this.drag = this.moveDrag(this.toWorld(e.sx, e.sy), items);
  }
  /**
   * Where a layer dropped at world point `w` joins an auto layout frame's
   * flow: before/after which sibling, and the marker line to show.
   */
  /**
   * Where a drop at `w` joins an auto layout frame: between which items (and
   * the marker line), or, in a grid, which cell.
   */
  private flowInsert(frameId: string, w: Pt, exclude: string[]): { before: string | null; after: string | null; line: Guide; cell?: { r: number; c: number } } {
    const f = this.node(frameId);
    const m = worldMatrix(this.store, frameId);
    const lp = ap(inv(m), w.x, w.y);
    const seg = (x1: number, y1: number, x2: number, y2: number): Guide => {
      const a = ap(m, x1, y1),
        b = ap(m, x2, y2);
      return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    };
    if (f.layoutMode === 'GRID') {
      // The cell under the pointer (the edge tracks take what lies beyond them).
      const plan = gridPlan(this.store, f);
      const pick = (t: { at: number; size: number }[], v: number) => Math.max(0, t.findIndex((x, i) => i === t.length - 1 || v < x.at + x.size + (t[i + 1].at - x.at - x.size) / 2));
      const c = pick(plan.cols, lp.x),
        r = pick(plan.rows, lp.y);
      const box = cellBox(plan, { r, c, rs: 1, cs: 1 });
      return { before: null, after: null, cell: { r, c }, line: seg(box.x, box.y, box.x, box.y + Math.max(1, box.h)) };
    }
    const row = f.layoutMode === 'HORIZONTAL';
    const P = paddingOf(f);
    const sibs = f.children.map((c) => this.node(c)).filter((n) => !exclude.includes(n.id) && n.visible && !n.layoutAbsolute);
    const start = (n: IodNode) => (row ? n.x : n.y),
      size = (n: IodNode) => (row ? n.w : n.h);
    // Wrapped rows: the line under the pointer, then the place in it.
    let line = sibs;
    if (row && f.layoutWrap && sibs.length) {
      const lines: IodNode[][] = [];
      for (const n of sibs) {
        const last = lines[lines.length - 1];
        if (last && n.x > last[last.length - 1].x) last.push(n);
        else lines.push([n]);
      }
      const span = (l: IodNode[]) => ({ y0: Math.min(...l.map((n) => n.y)), y1: Math.max(...l.map((n) => n.y + n.h)) });
      line = lines.find((l, i) => i === lines.length - 1 || lp.y < (span(l).y1 + span(lines[i + 1]).y0) / 2)!;
    }
    const pos = row ? lp.x : lp.y;
    let k = 0;
    line.forEach((n, i) => {
      if (start(n) + size(n) / 2 < pos) k = i + 1;
    });
    const gap = f.spaceBetween ? 0 : f.itemSpacing;
    let at: number;
    if (!line.length) at = row ? P.l : P.t;
    else if (k === 0) at = start(line[0]) - gap / 2;
    else if (k === line.length) at = start(line[k - 1]) + size(line[k - 1]) + gap / 2;
    else at = (start(line[k - 1]) + size(line[k - 1]) + start(line[k])) / 2;
    let c0 = row ? P.t : P.l,
      c1 = row ? f.h - P.b : f.w - P.r;
    if (line !== sibs && line.length) {
      c0 = Math.min(...line.map((n) => n.y));
      c1 = Math.max(...line.map((n) => n.y + n.h));
    }
    const before = k < line.length ? line[k].id : (sibs[sibs.indexOf(line[line.length - 1]) + 1]?.id ?? null);
    const after = k > 0 ? line[k - 1].id : (sibs[sibs.indexOf(line[0]) - 1]?.id ?? null);
    return { before, after, line: row ? seg(at, c0, at, Math.max(c0 + 1, c1)) : seg(c0, at, Math.max(c0 + 1, c1), at) };
  }

  private moveDrag(start: Pt, items: { id: string; world: M; parentWorld: M }[]): Drag {
    const ids = items.map((i) => i.id);
    return { kind: 'move', start, items, moved: false, r0: unionBounds(this.store, ids), targets: this.snapTargets(ids) };
  }
  get dragging() {
    return this.drag?.kind ?? null;
  }

  pointerMove(e: PointerInfo) {
    const d = this.drag;
    const w = this.toWorld(e.sx, e.sy);
    if (!d && this.tool === 'PEN') {
      this.penHover = w;
      return this.emit();
    }
    if (!d) {
      const looks = this.picking || this.tool === 'ANNOTATE' || this.tool === 'MEASURE';
      const hit = looks && !this.spaceDown && !this.readOnly ? (this.devMode ? this.devPick(w) : this.pickAt(w)) : null;
      const h = hit && !this.devMode && this.picking ? this.selectTarget(hit) : hit;
      if (h !== this.hover || e.alt !== this.altDown) {
        this.hover = h;
        this.altDown = e.alt;
        this.emit();
      }
      return;
    }
    switch (d.kind) {
      case 'connect':
        this.connecting = { from: d.from, to: w, target: this.screenAt(w, d.from) };
        return this.emit();
      case 'pan':
        this.cam.x = d.cam.x + e.sx - d.sx;
        this.cam.y = d.cam.y + e.sy - d.sy;
        return this.emit();
      case 'move': {
        let dx = w.x - d.start.x,
          dy = w.y - d.start.y;
        if (!d.moved && Math.hypot(dx * this.cam.zoom, dy * this.cam.zoom) < 3) return;
        if (!d.moved) {
          // Auto layout children leave the flow while dragged; the rest close the gap.
          for (const it of d.items) if (inFlow(this.store, this.node(it.id))) this.layoutHold.add(it.id);
        }
        d.moved = true;
        let lock: 'x' | 'y' | null = null;
        if (e.shift) Math.abs(dx) > Math.abs(dy) ? ((dy = 0), (lock = 'y')) : ((dx = 0), (lock = 'x'));
        if (d.r0) {
          const s = this.snapRect({ ...d.r0, x: d.r0.x + dx, y: d.r0.y + dy }, d.targets);
          if (lock !== 'x') dx += s.dx;
          if (lock !== 'y') dy += s.dy;
          // Vertical guides belong to the x axis, horizontal ones to y; a locked axis shows none.
          this.guides = s.guides.filter((g) => (g.x1 === g.x2 ? lock !== 'x' : lock !== 'y'));
        }
        this.store.transact(() => {
          for (const it of d.items) {
            const n = this.node(it.id);
            const place = placeFromWorld(n, mul(T(dx, dy), it.world), it.parentWorld);
            if (!n.rotation) (place.x = Math.round(place.x)), (place.y = Math.round(place.y));
            this.store.update(it.id, place);
          }
        });
        const exclude = d.items.map((i) => i.id);
        const target = this.frameAt(w, exclude, this.hasSection(exclude));
        this.dropTarget = d.items.some((i) => this.containerOf(i.id) !== target) ? target : null;
        this.insertLine = isAutoLayout(this.store.get(target)) ? this.flowInsert(target, w, exclude).line : null;
        return;
      }
      case 'pencil': {
        const pts = this.pencil?.pts;
        const last = pts?.[pts.length - 1];
        if (pts && last && Math.hypot(w.x - last.x, w.y - last.y) * this.cam.zoom >= 2) {
          pts.push(w);
          this.pencil!.pressures.push(e.pressure ?? 0.5);
          this.emit();
        }
        return;
      }
      case 'resize': {
        if (this.tool === 'SCALE') return this.doScale(d, w);
        const unrotated = Math.abs(worldRotation(this.store, d.id)) < 1e-6;
        return this.doResize(d, unrotated ? this.snapPoint(w, [d.id], this.node(d.id).parent!) : w, e);
      }
      case 'pen': {
        const pen = this.pen;
        if (!pen?.id) return;
        const p = ap(inv(worldMatrix(this.store, pen.parentId)), w.x, w.y);
        if (Math.hypot(p.x - d.start.x, p.y - d.start.y) * this.cam.zoom < 2) return;
        // Dragging out of a new point pulls symmetric handles.
        const a = pen.pts[d.index];
        Object.assign(a, { ox: p.x, oy: p.y, ix: 2 * a.x - p.x, iy: 2 * a.y - p.y });
        const id = pen.id;
        this.store.transact(() => this.writePoints(id, this.penToLocal(id, pen.pts), false));
        return;
      }
      case 'pathPoint':
      case 'pathHandle':
        return this.pathDrag(d, w, e);
      case 'gradient': {
        const r = this.paintEdit;
        if (!r || !this.paintAt(r)) return;
        const n = this.node(r.id);
        const local = ap(inv(d.m0), w.x, w.y);
        const nx = n.w ? local.x / n.w : 0,
          ny = n.h ? local.y / n.h : 0;
        const paints = structuredClone(n[r.prop]);
        const h = paints[r.index].handles!;
        if (d.which === 0) [h[0], h[1]] = [nx, ny];
        else [h[2], h[3]] = [nx, ny];
        this.store.transact(() => this.store.update(r.id, { [r.prop]: paints }));
        return;
      }
      case 'resizeMulti':
        return this.tool === 'SCALE' ? this.doScaleMulti(d, w) : this.doResizeMulti(d, w, e);
      case 'rotate': {
        let delta = deg(Math.atan2(w.y - d.c.y, w.x - d.c.x)) - d.a0;
        if (e.shift) delta = Math.round((d.items[0].rot + delta) / 15) * 15 - d.items[0].rot;
        const r = (delta * Math.PI) / 180,
          cs = Math.cos(r),
          sn = Math.sin(r);
        this.store.transact(() => {
          for (const it of d.items) {
            const n = this.node(it.id);
            const vx = it.c.x - d.c.x,
              vy = it.c.y - d.c.y;
            const nc = { x: d.c.x + vx * cs - vy * sn, y: d.c.y + vx * sn + vy * cs };
            this.store.update(it.id, { rotation: normDeg(it.rot + delta) });
            this.setWorldCentre(it.id, nc, n.w, n.h, it.parentWorld);
          }
        });
        return;
      }
      case 'lineEnd': {
        let p = w;
        if (e.shift) p = snap45(d.other, w);
        const [a, b] = d.which === 0 ? [p, d.other] : [d.other, p];
        this.store.transact(() => this.store.update(d.id, lineFromPoints(a, b, d.parentWorld)));
        return;
      }
      case 'marquee': {
        const r = { x: Math.min(d.sx, e.sx), y: Math.min(d.sy, e.sy), w: Math.abs(e.sx - d.sx), h: Math.abs(e.sy - d.sy) };
        this.marquee = r;
        const a = this.toWorld(r.x, r.y);
        const wr = { x: a.x, y: a.y, w: r.w / this.cam.zoom, h: r.h / this.cam.zoom };
        const hits: string[] = [];
        for (const c of this.page().children) {
          const n = this.node(c);
          if (!n.visible || n.locked) continue;
          const b = worldBounds(this.store, c);
          if (n.type === 'FRAME') {
            if (rectContains(wr, b)) hits.push(c);
            else
              for (const k of n.children) {
                const kn = this.node(k);
                if (kn.visible && !kn.locked && rectsIntersect(wr, worldBounds(this.store, k))) hits.push(k);
              }
          } else if (rectsIntersect(wr, b)) hits.push(c);
        }
        this.selection = [...new Set([...d.base, ...hits])];
        return this.emit();
      }
      case 'create':
        return this.doCreate(d, this.createPoint(d, w), e, false);
    }
  }
  private createPoint(d: Extract<Drag, { kind: 'create' }>, w: Pt) {
    return d.tool === 'TEXT' ? w : this.snapPoint(w, d.id ? [d.id] : [], d.parentId);
  }

  pointerUp(e: PointerInfo) {
    const d = this.drag;
    this.drag = null;
    this.marquee = null;
    if (!d) return;
    const w = this.toWorld(e.sx, e.sy);
    const snapped = d.kind === 'create' ? this.createPoint(d, w) : w;
    this.guides = [];
    if (d.kind === 'pan' || d.kind === 'marquee') return this.emit();
    if (d.kind === 'pencil') return this.finishPencil();
    this.scaleRatio = 1;
    if (d.kind === 'connect') {
      const t = this.connecting?.target;
      this.connecting = null;
      if (t) this.connect(d.from, t);
      return this.emit();
    }
    if (d.kind === 'pen' || d.kind === 'pathPoint' || d.kind === 'pathHandle' || d.kind === 'gradient') {
      this.store.end();
      return this.emit();
    }
    if (d.kind === 'create') {
      this.doCreate(d, snapped, e, true);
      if (d.id && d.tool === 'SECTION') this.adoptInto(d.id);
      this.store.end();
      if (d.id) {
        this.select([d.id]);
        if (d.tool === 'TEXT') this.startTextEdit(d.id);
      }
      this.tool = 'MOVE';
      return this.emit();
    }
    if (d.kind === 'move' && d.moved) {
      const ids = d.items.map((i) => i.id);
      let target = this.frameAt(w, ids, this.hasSection(ids));
      if (!canPlace(this.store, ids, target)) target = this.boardOf(target);
      const oldParents = d.items.map((i) => this.node(i.id).parent!);
      const flow = isAutoLayout(this.store.get(target)) ? this.flowInsert(target, w, ids) : null;
      this.layoutHold.clear();
      this.insertLine = null;
      this.store.transact(() => {
        if (flow) {
          // Dropped into an auto layout frame: join its flow at the marked place.
          const ordered = [...ids].sort((a, b) => this.node(target).children.indexOf(a) - this.node(target).children.indexOf(b));
          for (const id of ordered) {
            if (this.node(id).parent !== target) this.reparentKeep(id, target);
            const rest = this.node(target).children.filter((c) => c !== id);
            const at = flow.before ? rest.indexOf(flow.before) : flow.after ? rest.indexOf(flow.after) + 1 : rest.length;
            this.store.reparent(id, target, at < 0 ? rest.length : at);
            flow.after = id;
            flow.before = flow.before && rest.includes(flow.before) ? flow.before : null;
            if (this.node(id).layoutAbsolute) this.store.update(id, { layoutAbsolute: false });
            // In a grid the first item takes the cell it was dropped on; the rest flow after it.
            if (flow.cell) {
              const cell = flow.cell;
              if (id === ordered[0])
                for (const c of this.node(target).children) {
                  const k = this.node(c);
                  if (c !== id && k.gridRow === cell.r && k.gridCol === cell.c) this.store.update(c, { gridRow: null, gridCol: null });
                }
              this.store.update(id, id === ordered[0] ? { gridRow: cell.r, gridCol: cell.c } : { gridRow: null, gridCol: null });
            }
          }
        } else for (const it of d.items) if (this.containerOf(it.id) !== target) this.reparentKeep(it.id, target);
        this.fitGroups([...d.items.map((i) => i.id), ...oldParents].filter((x) => this.store.get(x)));
      });
    } else if (d.kind !== 'move') {
      const ids = d.kind === 'resize' || d.kind === 'lineEnd' ? [d.id] : d.items.map((i) => i.id);
      this.store.transact(() => this.fitGroups(ids));
    }
    this.dropTarget = null;
    this.store.end();
    this.emit();
  }

  doubleClick(e: PointerInfo) {
    if (!this.picking || this.readOnly || this.devMode) return;
    const view = this.pathView();
    if (view) {
      const i = view.anchors.findIndex((p) => Math.hypot(p.x - e.sx, p.y - e.sy) < 7);
      if (i >= 0) this.togglePointSmooth(i);
      return;
    }
    const w = this.toWorld(e.sx, e.sy);
    const hit = this.hitTest(w);
    if (!hit) return;
    const sel = this.selection.length === 1 ? this.node(this.selection[0]) : null;
    const hn = this.node(hit);
    if (hn.type === 'TEXT' && (sel?.id === hit || this.selectTarget(hit) === hit)) return this.startTextEdit(hit);
    if (hn.type === 'VECTOR' && (sel?.id === hit || this.selectTarget(hit) === hit)) return this.enterPathEdit(hit);
    if (sel && (isGroupLike(sel) || sel.type === 'FRAME' || sel.type === 'SECTION') && this.store.isAncestor(sel.id, hit) && sel.id !== hit) {
      // Enter the container: select its direct child under the pointer.
      let t = hit;
      while (this.node(t).parent !== sel.id) t = this.node(t).parent!;
      this.select([t]);
    }
  }

  private doCreate(d: Extract<Drag, { kind: 'create' }>, w: Pt, e: PointerInfo, final: boolean) {
    const dragged = Math.hypot(e.sx - d.ssx, e.sy - d.ssy) > 3;
    if (!d.id && !dragged && !final) return;
    const ip = inv(d.parentWorld);
    const ps = ap(ip, d.start.x, d.start.y);
    const isLine = d.tool === 'LINE' || d.tool === 'ARROW';
    if (!d.id) {
      const type: NodeType = d.tool === 'FRAME' || d.tool === 'SECTION' || d.tool === 'SLICE' || d.tool === 'TEXT' ? d.tool : SHAPE_TYPE[d.tool as ShapeTool];
      const siblings = this.node(d.parentId).children.filter((c) => this.node(c).type === type).length;
      const props: Partial<IodNode> = { x: Math.round(ps.x), y: Math.round(ps.y), w: dragged ? 1 : 100, h: isLine ? 0 : dragged ? 1 : 100 };
      if (d.tool === 'ARROW') Object.assign(props, { arrowEnd: true, name: 'Seta' });
      if (type === 'FRAME') props.name = `Frame ${siblings + 1}`;
      if (type === 'SECTION') props.name = `Seção ${siblings + 1}`;
      if (type === 'SLICE') props.name = `Fatia ${siblings + 1}`;
      if (type === 'TEXT') Object.assign(props, { text: '', textAutoResize: dragged ? 'HEIGHT' : 'WIDTH_AND_HEIGHT', w: dragged ? 1 : 1, h: 20 });
      const node = makeNode(type, props);
      if (type === 'TEXT') node.name = 'Texto';
      this.store.insert(node, d.parentId);
      d.id = node.id;
      if (!dragged) {
        if (type === 'TEXT') this.fitText(node.id);
        return;
      }
    }
    if (!dragged) return;
    if (isLine) {
      const end = e.shift ? snap45(d.start, w) : w;
      this.store.update(d.id, lineFromPoints(d.start, end, d.parentWorld));
      return;
    }
    const pw = ap(ip, w.x, w.y);
    let dx = pw.x - ps.x,
      dy = pw.y - ps.y;
    if (e.shift) {
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * m;
      dy = Math.sign(dy || 1) * m;
    }
    if (e.alt) {
      const x = Math.round(ps.x - Math.abs(dx)),
        y = Math.round(ps.y - Math.abs(dy));
      this.store.update(d.id, { x, y, w: Math.max(1, Math.round(Math.abs(dx) * 2)), h: Math.max(1, Math.round(Math.abs(dy) * 2)) });
    } else {
      const x1 = Math.round(Math.min(ps.x, ps.x + dx)),
        y1 = Math.round(Math.min(ps.y, ps.y + dy));
      const x2 = Math.round(Math.max(ps.x, ps.x + dx)),
        y2 = Math.round(Math.max(ps.y, ps.y + dy));
      this.store.update(d.id, { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) });
    }
    if (d.tool === 'TEXT') this.fitText(d.id);
  }

  private doResize(d: Extract<Drag, { kind: 'resize' }>, w: Pt, e: PointerInfo) {
    const n = this.node(d.id);
    const pl = ap(inv(d.m0), w.x, w.y);
    const h = d.handle;
    let x1 = 0,
      y1 = 0,
      x2 = d.w0,
      y2 = d.h0;
    if (h.includes('w')) x1 = pl.x;
    if (h.includes('e')) x2 = pl.x;
    if (h.includes('n')) y1 = pl.y;
    if (h.includes('s')) y2 = pl.y;
    const corner = h.length === 2;
    if (e.shift && n.type !== 'TEXT') {
      if (corner) {
        const sx = (x2 - x1) / (d.w0 || 1),
          sy = (y2 - y1) / (d.h0 || 1);
        const s = Math.max(Math.abs(sx), Math.abs(sy));
        if (h.includes('w')) x1 = x2 - d.w0 * s * Math.sign(sx || 1);
        else x2 = x1 + d.w0 * s * Math.sign(sx || 1);
        if (h.includes('n')) y1 = y2 - d.h0 * s * Math.sign(sy || 1);
        else y2 = y1 + d.h0 * s * Math.sign(sy || 1);
      } else if (h === 'e' || h === 'w') {
        const nh = d.h0 * Math.abs((x2 - x1) / (d.w0 || 1));
        y1 = (d.h0 - nh) / 2;
        y2 = y1 + nh;
      } else {
        const nw = d.w0 * Math.abs((y2 - y1) / (d.h0 || 1));
        x1 = (d.w0 - nw) / 2;
        x2 = x1 + nw;
      }
    }
    if (e.alt) {
      if (h.includes('e')) x1 = d.w0 - x2;
      if (h.includes('w')) x2 = d.w0 - x1;
      if (h.includes('s')) y1 = d.h0 - y2;
      if (h.includes('n')) y2 = d.h0 - y1;
    }
    const nx = Math.min(x1, x2);
    const nw = Math.max(1, Math.round(Math.abs(x2 - x1)));
    let ny = Math.min(y1, y2);
    let nh = Math.max(1, Math.round(Math.abs(y2 - y1)));
    this.store.transact(() => {
      if (n.type === 'TEXT') {
        // Dragging a top or bottom edge fixes the box; side handles keep the height following the text.
        const fixed = h.includes('n') || h.includes('s') || n.textAutoResize === 'NONE';
        if (fixed) this.store.update(d.id, { textAutoResize: 'NONE' });
        else {
          const s = textSize(n, { w: nw, textAutoResize: 'HEIGHT' });
          ny = 0;
          nh = s.h;
          this.store.update(d.id, { textAutoResize: 'HEIGHT' });
        }
      } else if (isGroupLike(n)) {
        this.scaleChildren(d.id, nw / (d.w0 || 1), nh / (d.h0 || 1), d.sub);
      }
      const c = ap(d.m0, nx + nw / 2, ny + nh / 2);
      const p = centreToLocal(d.parentWorld, c, nw, nh);
      if (!n.rotation) (p.x = Math.round(p.x)), (p.y = Math.round(p.y));
      const w0 = this.node(d.id).w,
        h0 = this.node(d.id).h;
      const x0 = this.node(d.id).x,
        y0 = this.node(d.id).y;
      this.store.update(d.id, { x: p.x, y: p.y, w: nw, h: nh });
      // Resizing a section doesn't move what is in it.
      if (n.type === 'SECTION') for (const c of n.children) this.store.update(c, { x: this.node(c).x - (p.x - x0), y: this.node(c).y - (p.y - y0) });
      this.afterManualResize(d.id, w0, h0);
    });
  }

  private doResizeMulti(d: Extract<Drag, { kind: 'resizeMulti' }>, w: Pt, e: PointerInfo) {
    const r = d.r0;
    let x1 = r.x,
      y1 = r.y,
      x2 = r.x + r.w,
      y2 = r.y + r.h;
    const h = d.handle;
    if (h.includes('w')) x1 = w.x;
    if (h.includes('e')) x2 = w.x;
    if (h.includes('n')) y1 = w.y;
    if (h.includes('s')) y2 = w.y;
    let sx = r.w ? (x2 - x1) / r.w : 1,
      sy = r.h ? (y2 - y1) / r.h : 1;
    if (e.shift && h.length === 2) {
      const s = Math.max(Math.abs(sx), Math.abs(sy));
      sx = Math.sign(sx || 1) * s;
      sy = Math.sign(sy || 1) * s;
      if (h.includes('w')) x1 = x2 - r.w * sx;
      if (h.includes('n')) y1 = y2 - r.h * sy;
    }
    this.store.transact(() => {
      for (const it of d.items) {
        const c = { x: x1 + (it.c.x - r.x) * sx, y: y1 + (it.c.y - r.y) * sy };
        if (it.type === 'TEXT') {
          const n = this.node(it.id);
          this.setWorldCentre(it.id, c, n.w, n.h, it.parentWorld);
        } else {
          const nw = Math.max(it.type === 'LINE' ? 0 : 1, it.w * Math.abs(sx));
          const nh = it.type === 'LINE' ? 0 : Math.max(1, it.h * Math.abs(sy));
          const n = this.node(it.id);
          const w0 = n.w,
            h0 = n.h;
          this.setWorldCentre(it.id, c, nw, nh, it.parentWorld);
          this.afterManualResize(it.id, w0, h0);
        }
      }
    });
  }

  // ---- Keyboard ----------------------------------------------------------
  /** Returns true when the key was handled. */
  handleKey(e: KeyboardEvent): boolean {
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (this.readOnly) {
      if (e.shiftKey && e.code === 'Digit1') return this.zoomToFit(), true;
      if (k === '=' || k === '+') return this.zoomAt(1.25), true;
      if (k === '-') return this.zoomAt(0.8), true;
      return false;
    }
    if (e.shiftKey && !mod && k === 'd') return this.setDevMode(!this.devMode), true;
    if (mod && !e.shiftKey && !e.altKey && k === 'k') return this.setActionsOpen(true), true;
    if (!mod && !e.altKey && k === 'y' && !e.shiftKey) return this.setTool('ANNOTATE'), true;
    if (!mod && !e.altKey && e.shiftKey && k === 'm') return this.setTool('MEASURE'), true;
    if (!mod && k === 'escape' && (this.tool === 'ANNOTATE' || this.tool === 'MEASURE')) return this.setTool('MOVE'), true;
    if (this.devMode) {
      // Dev Mode only looks: zoom, leave a layer, present.
      if (mod && e.altKey && k === 'enter') return this.present(), true;
      if (e.shiftKey && e.code === 'Digit1') return this.zoomToFit(), true;
      if (e.shiftKey && e.code === 'Digit2') return this.zoomToSelection(), true;
      if (mod && (k === '=' || k === '+')) return this.zoomAt(1.25), true;
      if (mod && k === '-') return this.zoomAt(0.8), true;
      if (k === 'escape') {
        const p = this.selection.length === 1 ? this.store.get(this.node(this.selection[0]).parent) : null;
        return this.select(p && p.type !== 'PAGE' ? [p.id] : []), true;
      }
      return false;
    }
    if (mod && e.altKey && k === 'enter') return this.present(), true;
    if (this.pen && (k === 'escape' || k === 'enter')) return this.finishPen(), true;
    if (this.cropEdit && (k === 'escape' || k === 'enter')) return this.endCrop(), true;
    if (this.pathEdit) {
      if (k === 'escape' || k === 'enter') return this.exitPathEdit(), true;
      if ((k === 'delete' || k === 'backspace') && this.pathEdit.sel != null) return this.deleteSelectedPoint(), true;
    }
    if (mod && this.pen && (k === 'z' || k === 'y')) this.finishPen();
    if (mod) {
      if (k === 'z') return e.shiftKey ? this.store.redo() : this.store.undo(), true;
      if (k === 'y') return this.store.redo(), true;
      if (k === 'c') return this.copy(), true;
      if (k === 'x') return this.cut(), true;
      if (k === 'v') return this.paste(), true;
      if (k === 'd') return this.duplicateSelection(), true;
      if (k === 'a') return this.selectAll(), true;
      if (k === 'g' && e.altKey) return this.wrapSelection('FRAME'), true;
      if (k === 'm' && e.altKey) return this.toggleMask(), true;
      if (e.code === 'Digit4' && e.shiftKey) return this.toggleGrids(), true;
      if (k === 'k' && e.altKey) return this.createComponent(), true;
      if (k === 'b' && e.altKey) return this.detachSelection(), true;
      if (this.selectedNodes().some((n) => n.type === 'TEXT') && !e.altKey) {
        if (k === 'b' && !e.shiftKey) return this.toggleTextStyle('bold'), true;
        if (k === 'i' && !e.shiftKey) return this.toggleTextStyle('italic'), true;
        if (k === 'u' && !e.shiftKey) return this.toggleTextStyle('underline'), true;
        if (k === 'x' && e.shiftKey) return this.toggleTextStyle('strike'), true;
        if (e.code === 'Digit8' && e.shiftKey) return this.toggleTextStyle('bullet'), true;
        if (e.code === 'Digit7' && e.shiftKey) return this.toggleTextStyle('number'), true;
      }
      if (k === 'e' && !e.shiftKey && !e.altKey) return this.flattenSelection(), true;
      if (k === 'g') return e.shiftKey ? this.ungroupSelection() : this.wrapSelection('GROUP'), true;
      if (e.code === 'BracketRight') return this.reorder(e.shiftKey ? 'front' : 'forward'), true;
      if (e.code === 'BracketLeft') return this.reorder(e.shiftKey ? 'back' : 'backward'), true;
      if (k === 'h' && e.shiftKey) return this.toggleVisible(), true;
      if (k === 'l' && e.shiftKey) return this.toggleLocked(), true;
      if (k === '=' || k === '+') return this.zoomAt(1.25), true;
      if (k === '-') return this.zoomAt(0.8), true;
      if (k === '0') return this.setZoom(1), true;
      return false;
    }
    if (e.shiftKey && e.code === 'Digit1') return this.zoomToFit(), true;
    if (e.shiftKey && e.code === 'Digit2') return this.zoomToSelection(), true;
    if (e.shiftKey && e.code === 'Digit0') return this.setZoom(1), true;
    if (k === '+' || k === '=') return this.zoomAt(1.25), true;
    if (k === '-') return this.zoomAt(0.8), true;
    if (k === 'delete' || k === 'backspace') return this.deleteSelection(), true;
    if (k.startsWith('arrow')) {
      const s = e.shiftKey ? 10 : 1;
      this.nudge(k === 'arrowleft' ? -s : k === 'arrowright' ? s : 0, k === 'arrowup' ? -s : k === 'arrowdown' ? s : 0);
      return true;
    }
    if (k === 'escape' && (this.draftComment || this.openThread)) {
      this.draftComment = null;
      this.openThread = null;
      return this.emit(), true;
    }
    if (k === 'escape') {
      const first = this.selection[0];
      const parent = first ? this.node(this.node(first).parent!) : null;
      if (this.tool !== 'MOVE') this.setTool('MOVE');
      else this.select(parent && parent.type !== 'PAGE' ? [parent.id] : []);
      return true;
    }
    if (k === 'enter') {
      const sel = this.selection.length === 1 ? this.node(this.selection[0]) : null;
      if (sel?.type === 'TEXT') this.startTextEdit(sel.id);
      else if (sel?.type === 'VECTOR') this.enterPathEdit(sel.id);
      else if (sel && sel.children.length) this.select([...sel.children]);
      return true;
    }
    if (e.shiftKey && e.altKey && k === 'a') return this.removeAutoLayout(), true;
    if (e.shiftKey && k === 'e') return this.setProtoMode(!this.protoMode), true;
    if (e.shiftKey && k === 'c') return this.toggleComments(), true;
    if (e.shiftKey && k === 'a') return this.addAutoLayout(), true;
    if (e.shiftKey && k === 'l') return this.setTool('ARROW'), true;
    if (e.shiftKey && k === 's') return this.setTool('SECTION'), true;
    if (e.shiftKey && k === 'p') return this.setTool('PENCIL'), true;
    if (e.shiftKey && k === 'r') return this.toggleRulers(), true;
    if (e.altKey || e.shiftKey) return false;
    const tools: Record<string, Tool> = { c: 'COMMENT', v: 'MOVE', k: 'SCALE', h: 'HAND', f: 'FRAME', a: 'FRAME', s: 'SLICE', r: 'RECTANGLE', o: 'ELLIPSE', l: 'LINE', t: 'TEXT', p: 'PEN' };
    if (tools[k]) return this.setTool(tools[k]), true;
    return false;
  }
}

function fmt(v: number) {
  return String(Math.round(v * 100) / 100);
}
export function worldRotation(store: DocStore, id: string) {
  const m = worldMatrix(store, id);
  return (Math.atan2(m[1], m[0]) * 180) / Math.PI;
}
function snap45(a: Pt, b: Pt): Pt {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const l = Math.hypot(dx, dy);
  return { x: a.x + Math.cos(ang) * l, y: a.y + Math.sin(ang) * l };
}
/** LINE node geometry from two world points. */
export function lineFromPoints(a: Pt, b: Pt, parentWorld: M): Partial<IodNode> {
  const ip = inv(parentWorld);
  const p1 = ap(ip, a.x, a.y),
    p2 = ap(ip, b.x, b.y);
  const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const cx = (p1.x + p2.x) / 2,
    cy = (p1.y + p2.y) / 2;
  return { x: cx - len / 2, y: cy, w: len, h: 0, rotation: normDeg(deg(Math.atan2(p2.y - p1.y, p2.x - p1.x))) };
}

/** Re-express absolute points through a frame change matrix. */
function toFrame(pts: VPoint[], m: M): VPoint[] {
  return pts.map((p) => {
    const a = ap(m, p.x, p.y),
      i = ap(m, p.ix, p.iy),
      o = ap(m, p.ox, p.oy);
    return { x: a.x, y: a.y, ix: i.x, iy: i.y, ox: o.x, oy: o.y };
  });
}

/** Names shown on comments: trimmed, one line, never empty. */
export function cleanAuthor(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_AUTHOR) || 'Anônimo';
}

/** Ramer-Douglas-Peucker: drop points closer than `eps` to the line their neighbours make. */
function simplify(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts;
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const a = pts[i],
      b = pts[j];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let far = -1,
      fd = eps;
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs((b.x - a.x) * (a.y - pts[k].y) - (a.x - pts[k].x) * (b.y - a.y)) / len;
      if (d > fd) (fd = d), (far = k);
    }
    if (far >= 0) {
      keep[far] = true;
      stack.push([i, far], [far, j]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
