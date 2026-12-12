// The presentation player: plays a page's prototype. It owns where the viewer
// is (screen, back stack, open overlays, scroll offsets), which animation runs
// and the prototype's state (variables, modes, swapped variants). That state
// lives in a working copy of the document, rebuilt from the editor's document
// when it changes, so the file itself is never touched.
// src/render/present.ts draws the state and src/ui/Player.tsx feeds it input.
import { Rect, ap, inv, worldMatrix } from '../doc/geom';
import { DocStore } from '../doc/store';
import { Easing, Interaction, IodNode, ProtoAction, TriggerType, VarCollection } from '../doc/types';
import { isTopInstance, swapInstance } from './components';
import { evaluate, parseExpr, truthy, Value } from './expr';
import { installNormalize } from './normalize';
import { destValid, isScreen, pageOf, screenOf, screenOrigin, screensOf } from './prototype';
import { collectionsOf, resolveVar } from './variables';

/** A screen shown over the current one, with the action that opened it. */
export interface Overlay {
  screen: string;
  act: ProtoAction;
}

/** A scroll offset in page units: how far a frame's contents moved up and left. */
export interface Offset {
  x: number;
  y: number;
}

/** What animates: a screen change, an overlay, a scroll or an instance changing variant. */
export type Anim =
  | { kind: 'screen'; from: string; to: string; act: ProtoAction; reverse: boolean; start: number }
  | { kind: 'overlay'; ov: Overlay; reverse: boolean; start: number }
  | { kind: 'scroll'; frame: string | null; from: Offset; to: Offset; act: ProtoAction; start: number }
  | { kind: 'change'; inst: string; before: Record<string, IodNode>; act: ProtoAction; start: number };

export type FitMode = 'FIT' | 'WIDTH';

// ---- Easing -------------------------------------------------------------
const C1 = 1.70158,
  C2 = C1 * 1.525,
  C3 = C1 + 1;

/** Springs: stiffness and damping for a mass of 1. Their length comes from the physics. */
const SPRINGS: Partial<Record<Easing, { k: number; c: number }>> = {
  GENTLE: { k: 100, c: 15 },
  QUICK: { k: 300, c: 20 },
  BOUNCY: { k: 600, c: 15 },
  SLOW: { k: 80, c: 20 },
};
export const isSpring = (e: Easing) => !!SPRINGS[e];

/** Position of a spring released from 0 towards 1, at `t` seconds. */
function springAt(k: number, c: number, t: number): number {
  const w0 = Math.sqrt(k),
    z = c / (2 * w0);
  if (z < 1) {
    const wd = w0 * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t));
  }
  if (z === 1) return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  const s = Math.sqrt(z * z - 1);
  const r1 = -w0 * (z - s),
    r2 = -w0 * (z + s);
  return 1 + (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r1 - r2);
}

/** Seconds until a spring stays within 0.1% of its rest. */
function springSettle(k: number, c: number): number {
  const w0 = Math.sqrt(k),
    z = c / (2 * w0);
  const decay = z < 1 ? z * w0 : w0 * (z - Math.sqrt(z * z - 1));
  return Math.log(1000) / decay;
}

/** A CSS-like cubic Bézier timing curve through (0,0), (x1,y1), (x2,y2), (1,1). */
function bezier(x1: number, y1: number, x2: number, y2: number, t: number): number {
  const cx = 3 * x1,
    bx = 3 * (x2 - x1) - cx,
    ax = 1 - cx - bx;
  const cy = 3 * y1,
    by = 3 * (y2 - y1) - cy,
    ay = 1 - cy - by;
  const X = (s: number) => ((ax * s + bx) * s + cx) * s;
  const dX = (s: number) => (3 * ax * s + 2 * bx) * s + cx;
  let s = t;
  for (let i = 0; i < 8; i++) {
    const e = X(s) - t;
    if (Math.abs(e) < 1e-6) break;
    const d = dX(s);
    if (Math.abs(d) < 1e-6) break;
    s -= e / d;
  }
  if (s < 0 || s > 1 || Math.abs(X(s) - t) > 1e-4) {
    // Newton wandered off: bisect.
    let lo = 0,
      hi = 1;
    s = t;
    for (let i = 0; i < 40; i++) {
      if (X(s) < t) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
  }
  return ((ay * s + by) * s + cy) * s;
}

const CURVES: Record<Exclude<Easing, 'GENTLE' | 'QUICK' | 'BOUNCY' | 'SLOW' | 'CUSTOM'>, (t: number) => number> = {
  LINEAR: (t) => t,
  EASE_IN: (t) => t * t * t,
  EASE_OUT: (t) => 1 - (1 - t) ** 3,
  EASE_IN_OUT: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  EASE_IN_BACK: (t) => C3 * t * t * t - C1 * t * t,
  EASE_OUT_BACK: (t) => 1 + C3 * (t - 1) ** 3 + C1 * (t - 1) ** 2,
  EASE_IN_OUT_BACK: (t) => (t < 0.5 ? ((2 * t) ** 2 * ((C2 + 1) * 2 * t - C2)) / 2 : ((2 * t - 2) ** 2 * ((C2 + 1) * (t * 2 - 2) + C2) + 2) / 2),
};

/** How long an action's animation lasts, ms: springs decide their own. */
export function durationOf(a: ProtoAction): number {
  const sp = SPRINGS[a.easing];
  return sp ? Math.round(springSettle(sp.k, sp.c) * 1000) : a.duration;
}

/** Eased progress for linear time `t` in 0..1 (may overshoot 1 on the way). */
export function eased(a: ProtoAction, t: number): number {
  if (t >= 1) return 1;
  const sp = SPRINGS[a.easing];
  if (sp) return springAt(sp.k, sp.c, t * springSettle(sp.k, sp.c));
  if (a.easing === 'CUSTOM') return bezier(a.bezier[0], a.bezier[1], a.bezier[2], a.bezier[3], t);
  return CURVES[a.easing as keyof typeof CURVES](t);
}

const PAD = 24;
/** How long the hotspot hints stay after a click on nothing. */
export const HINT_MS = 900;
/** How far the pointer moves before a press becomes a drag, CSS pixels. */
const DRAG_PX = 6;
const NO_SCROLL: Offset = { x: 0, y: 0 };

/** A key event as an interaction's key string: modifiers first, e.g. "Ctrl+Shift+K". */
export function keyName(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): string {
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (k === 'Control' || k === 'Meta' || k === 'Alt' || k === 'Shift') return k;
  const mods = [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey && e.key.length !== 1 ? 'Shift' : ''].filter(Boolean);
  return [...mods, k === ' ' ? 'Space' : k].join('+');
}

/** What a trigger started that ends when it ends ("while hovering", "while pressing"). */
type Revert = () => void;

export class Player {
  /** The working copy the prototype runs on. */
  store: DocStore;
  /** The screen in front (under any overlays). */
  screen: string;
  /** Screens to go back to, with the action that left each. */
  history: { screen: string; act: ProtoAction }[] = [];
  overlays: Overlay[] = [];
  /** Vertical scroll of the current screen, in screen pixels (before scaling). */
  scrollY = 0;
  /** Scroll offsets of frames that scroll inside a screen. */
  scrolls = new Map<string, Offset>();
  anim: Anim | null = null;
  /** Like Figma: a screen fills the width and a tall one scrolls. */
  fit: FitMode = 'WIDTH';
  /** When the hotspot hints were last asked for (a click on nothing). */
  hintAt = -Infinity;
  /** Last problem with an action (a bad expression), shown in the bar. */
  notice = '';
  /** Size of the drawing area, CSS pixels. */
  view = { w: 800, h: 600 };
  /** Prototype state, re-applied when the working copy is rebuilt. */
  private vars = new Map<string, Value>();
  private modes = new Map<string, string>();
  private swaps = new Map<string, string>();
  /** Layers under the pointer, deepest first (for enter / leave). */
  private under: string[] = [];
  private hover: { id: string; revert: Revert[]; overlay?: Overlay } | null = null;
  private press: { path: string[]; x: number; y: number; dragged: boolean; revert: Revert[] } | null = null;
  private timers: number[] = [];
  private listeners = new Set<() => void>();
  /** Called to open a link (the shell decides how). */
  openUrl: (url: string) => void = () => {};

  constructor(
    readonly live: DocStore,
    readonly pageId: string,
    readonly start: string,
  ) {
    this.store = this.fork();
    this.screen = start;
  }

  private fork(): DocStore {
    const doc = this.live.doc;
    // Images are immutable and shared; nodes are copied.
    const s = new DocStore({ ...doc, nodes: structuredClone(doc.nodes) });
    installNormalize(s);
    return s;
  }

  /** The editor's document changed: rebuild the working copy and re-apply the prototype's state. */
  resync() {
    this.store = this.fork();
    this.store.transact(() => {
      if (this.vars.size) this.writeVars();
      if (this.modes.size) this.writeModes();
      for (const [inst, comp] of this.swaps) if (this.store.get(inst) && this.store.get(comp)?.isComponent) swapInstance(this.store, inst, comp);
    });
    if (this.anim?.kind === 'change') this.anim = null;
    this.overlays = this.overlays.filter((o) => this.store.get(o.screen));
    this.armDelays();
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private emit() {
    this.listeners.forEach((f) => f());
  }

  dispose() {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
    this.listeners.clear();
  }

  node(id: string): IodNode | undefined {
    return this.store.get(id);
  }

  /** Back to the starting screen with nothing open and the prototype's state reset. */
  restart() {
    this.vars.clear();
    this.modes.clear();
    this.swaps.clear();
    this.store = this.fork();
    this.screen = this.start;
    this.history = [];
    this.overlays = [];
    this.scrollY = 0;
    this.scrolls.clear();
    this.anim = null;
    this.hover = null;
    this.press = null;
    this.under = [];
    this.notice = '';
    this.armDelays();
    this.emit();
  }

  setFit(f: FitMode) {
    this.fit = f;
    this.scrollY = this.clampScroll(this.scrollY);
    this.emit();
  }

  setView(w: number, h: number) {
    this.view = { w, h };
    this.scrollY = this.clampScroll(this.scrollY);
  }

  /** Still valid: the screen exists on the page. A deleted screen ends the presentation. */
  alive(): boolean {
    const n = this.node(this.screen);
    return isScreen(this.store, n) && pageOf(this.store, n!.id)?.id === this.pageId;
  }

  // ---- Geometry ---------------------------------------------------------
  /** Scale for a screen in the current fit mode. */
  scaleOf(id: string): number {
    const n = this.node(id);
    if (!n) return 1;
    const aw = Math.max(40, this.view.w - PAD * 2),
      ah = Math.max(40, this.view.h - PAD * 2);
    const sw = Math.min(1, aw / n.w);
    return this.fit === 'WIDTH' ? sw : Math.min(sw, ah / n.h);
  }

  /** Where a base screen sits in the view (unscrolled), CSS pixels. */
  rectOf(id: string): Rect {
    const n = this.node(id)!;
    const s = this.scaleOf(id);
    const w = n.w * s,
      h = n.h * s;
    const x = (this.view.w - w) / 2;
    // Taller than the view: the top edge starts at the padding and the rest scrolls.
    const y = h > this.view.h - PAD * 2 ? PAD : (this.view.h - h) / 2;
    return { x, y, w, h };
  }

  /** The visible part of the base screen: the view's height, or the screen when it is shorter. */
  viewport(id: string): Rect {
    const r = this.rectOf(id);
    return { x: r.x, y: r.y, w: r.w, h: Math.min(r.h, this.view.h - PAD * 2) };
  }

  maxScroll(id = this.screen): number {
    const n = this.node(id);
    if (!n) return 0;
    const s = this.scaleOf(id);
    return Math.max(0, (this.rectOf(id).h - this.viewport(id).h) / s);
  }

  private clampScroll(y: number) {
    return Math.max(0, Math.min(this.maxScroll(), y));
  }

  /** Where an overlay sits: inside the base screen's visible area, at its position. */
  overlayRect(ov: Overlay): Rect {
    const n = this.node(ov.screen)!;
    const base = this.viewport(this.screen);
    const s = this.scaleOf(this.screen);
    const w = n.w * s,
      h = n.h * s;
    const x = base.x + (base.w - w) / 2;
    const y = ov.act.overlayPosition === 'TOP' ? base.y : ov.act.overlayPosition === 'BOTTOM' ? base.y + base.h - h : base.y + (base.h - h) / 2;
    return { x, y, w, h };
  }

  // ---- Scrolling frames -------------------------------------------------
  /** A frame inside a screen whose contents scroll. */
  private scrollable(n: IodNode | undefined): n is IodNode {
    return !!n && n.type === 'FRAME' && n.overflow !== 'NONE' && !isScreen(this.store, n);
  }

  /** How far a scrolling frame's contents can move. */
  maxOffset(id: string): Offset {
    const n = this.node(id);
    if (!this.scrollable(n)) return NO_SCROLL;
    let r = 0,
      b = 0;
    for (const c of n.children) {
      const k = this.node(c);
      if (!k || !k.visible || k.scrollBehavior === 'FIXED') continue;
      r = Math.max(r, k.x + k.w);
      b = Math.max(b, k.y + k.h);
    }
    const ax = n.layoutMode !== 'NONE' ? n.paddingRight : 0,
      ay = n.layoutMode !== 'NONE' ? n.paddingBottom : 0;
    return {
      x: n.overflow === 'HORIZONTAL' || n.overflow === 'BOTH' ? Math.max(0, r + ax - n.w) : 0,
      y: n.overflow === 'VERTICAL' || n.overflow === 'BOTH' ? Math.max(0, b + ay - n.h) : 0,
    };
  }

  /** A frame's scroll offset now, mid-animation included; null is the screen. */
  offsetOf(frame: string | null, now: number): Offset {
    const a = this.anim;
    if (a?.kind === 'scroll' && a.frame === frame) {
      const t = this.progress(now) ?? 1;
      return { x: a.from.x + (a.to.x - a.from.x) * t, y: a.from.y + (a.to.y - a.from.y) * t };
    }
    return frame ? (this.scrolls.get(frame) ?? NO_SCROLL) : { x: 0, y: this.scrollY };
  }

  /**
   * The working copy as the viewer sees it: contents of scrolling frames moved
   * by their offsets, and fixed or sticky layers held in place. Drawing and hit
   * testing both read it.
   */
  scene(now: number): DocStore {
    const over = new Map<string, IodNode>();
    const store = this.store;
    const roots = [this.screen, ...this.overlays.map((o) => o.screen)];
    roots.forEach((rootId, i) => {
      const root = store.get(rootId);
      if (!root) return;
      // The base screen scrolls as a whole; its fixed and sticky children stay.
      const sy = i === 0 ? this.offsetOf(null, now).y : 0;
      if (sy)
        for (const c of root.children) {
          const k = store.get(c);
          if (!k) continue;
          if (k.scrollBehavior === 'FIXED') over.set(c, { ...k, y: k.y + sy });
          else if (k.scrollBehavior === 'STICKY' && k.y < sy) over.set(c, { ...k, y: sy });
        }
      const walk = (id: string) => {
        const n = store.get(id);
        if (!n || !n.visible) return;
        if (id !== rootId && this.scrollable(n)) {
          const o = this.offsetOf(id, now);
          if (o.x || o.y)
            for (const c of n.children) {
              const k = store.get(c);
              if (!k || k.scrollBehavior === 'FIXED') continue;
              let x = k.x - o.x,
                y = k.y - o.y;
              if (k.scrollBehavior === 'STICKY') {
                x = Math.max(x, Math.min(k.x, 0));
                y = Math.max(y, Math.min(k.y, 0));
              }
              over.set(c, { ...k, x, y });
            }
        }
        n.children.forEach(walk);
      };
      walk(rootId);
    });
    if (!over.size) return store;
    return { get: (id: string | null | undefined) => (id ? (over.get(id) ?? store.get(id)) : undefined), doc: store.doc } as unknown as DocStore;
  }

  // ---- Animation ----------------------------------------------------------
  private actOf(a: Anim): ProtoAction {
    return a.kind === 'overlay' ? a.ov.act : a.act;
  }

  /** 0..1 progress of the running animation, eased (springs may overshoot); null when nothing runs. */
  progress(now: number): number | null {
    const a = this.anim;
    if (!a) return null;
    const act = this.actOf(a);
    const d = durationOf(act);
    return eased(act, d > 0 ? Math.min(1, (now - a.start) / d) : 1);
  }

  /** Ends the animation once its time is up; true while one still runs. */
  tick(now: number): boolean {
    const a = this.anim;
    if (!a) return false;
    if (now - a.start < durationOf(this.actOf(a))) return true;
    this.finish();
    this.emit();
    return false;
  }

  /** Settles the running animation at its end. */
  private finish() {
    const a = this.anim;
    if (!a) return;
    this.anim = null;
    if (a.kind === 'scroll') {
      if (a.frame) this.scrolls.set(a.frame, a.to);
      else this.scrollY = a.to.y;
    }
    if (a.kind === 'overlay' && a.reverse) this.overlays = this.overlays.filter((o) => o !== a.ov);
  }

  /** Starts an animation; one still running jumps to its end first. */
  private animate(a: Anim | null) {
    this.finish();
    this.anim = a;
  }

  // ---- Hit testing ------------------------------------------------------
  /**
   * Layers under a view point, deepest first, for the layer on top: the top
   * overlay, or the base screen when none is open. `outside` is true when an
   * overlay is open and the point misses it.
   */
  pick(px: number, py: number, now = performance.now()): { path: string[]; outside: boolean } {
    const top = this.overlays[this.overlays.length - 1];
    if (top) {
      const r = this.overlayRect(top);
      if (px < r.x || py < r.y || px > r.x + r.w || py > r.y + r.h) return { path: [], outside: true };
      return { path: this.pathIn(top.screen, r, 0, px, py, now), outside: false };
    }
    return { path: this.pickBase(px, py, now), outside: false };
  }

  /** Layers of the base screen under a view point, ignoring overlays. */
  private pickBase(px: number, py: number, now: number): string[] {
    const r = this.viewport(this.screen);
    if (px < r.x || py < r.y || px > r.x + r.w || py > r.y + r.h) return [];
    return this.pathIn(this.screen, r, this.offsetOf(null, now).y, px, py, now);
  }

  private pathIn(screenId: string, r: Rect, scrollY: number, px: number, py: number, now: number): string[] {
    const s = this.scaleOf(this.screen);
    const o = screenOrigin(this.store, screenId);
    return this.pathAt(this.scene(now), screenId, o.x + (px - r.x) / s, o.y + (py - r.y) / s + scrollY);
  }

  /** Deepest-first chain of layers containing a page point, ending at the screen. */
  private pathAt(view: DocStore, screenId: string, wx: number, wy: number): string[] {
    const inside = (id: string) => {
      const n = view.get(id)!;
      const q = ap(inv(worldMatrix(view, id)), wx, wy);
      return q.x >= 0 && q.y >= 0 && q.x <= n.w && q.y <= n.h;
    };
    const walk = (id: string): string[] | null => {
      const n = view.get(id);
      if (!n || !n.visible) return null;
      const hit = inside(id);
      // A clipping frame hides its children outside its box.
      if (!hit && n.type === 'FRAME' && n.clipsContent) return null;
      for (let i = n.children.length - 1; i >= 0; i--) {
        const sub = walk(n.children[i]);
        if (sub) return [...sub, id];
      }
      return hit ? [id] : null;
    };
    return walk(screenId) ?? [];
  }

  /** The first layer in a chain (deepest first) with an interaction for a trigger. */
  private handler(path: string[], trigger: TriggerType): { id: string; it: Interaction } | null {
    for (const id of path) {
      const it = this.node(id)?.interactions.find((x) => x.trigger === trigger && this.usable(id, x));
      if (it) return { id, it };
    }
    return null;
  }

  /** An interaction does something when one of its actions can run. */
  private usable(id: string, it: Interaction): boolean {
    const ok = (list: ProtoAction[]): boolean => list.some((a) => (a.action === 'CONDITIONAL' ? ok(a.then) || ok(a.otherwise) : destValid(this.store, id, a)));
    return ok(it.actions);
  }

  private static POINTER: TriggerType[] = ['CLICK', 'PRESS', 'HOVER', 'DRAG', 'MOUSE_DOWN', 'MOUSE_UP', 'MOUSE_ENTER', 'MOUSE_LEAVE'];

  /** Whether the pointer here would do something (for the cursor). */
  reacts(px: number, py: number): boolean {
    const { path } = this.pick(px, py);
    return Player.POINTER.some((t) => this.handler(path, t));
  }

  /** Layers of the front screen that react to a pointer, for the hotspot hints. */
  hotspots(): { screen: string; id: string }[] {
    const top = this.overlays[this.overlays.length - 1]?.screen ?? this.screen;
    const out: { screen: string; id: string }[] = [];
    const walk = (id: string) => {
      const n = this.node(id);
      if (!n || !n.visible) return;
      if (n.interactions.some((it) => Player.POINTER.includes(it.trigger) && this.usable(id, it))) out.push({ screen: top, id });
      n.children.forEach(walk);
    };
    walk(top);
    return out;
  }

  // ---- Input ------------------------------------------------------------
  pointerDown(px: number, py: number, now: number) {
    // Finishes an animation whose time is up even if no frame was drawn (hidden window).
    this.tick(now);
    if (this.anim && this.anim.kind !== 'change') return;
    const { path, outside } = this.pick(px, py, now);
    if (outside) {
      this.press = null;
      const top = this.overlays[this.overlays.length - 1];
      if (top.act.overlayCloseOutside) this.closeOverlay(top, now);
      return;
    }
    this.press = { path, x: px, y: py, dragged: false, revert: [] };
    const down = this.handler(path, 'MOUSE_DOWN');
    if (down) this.fire(down, now);
    const press = this.handler(path, 'PRESS');
    if (press && this.press) this.press.revert = this.fire(press, now);
    if (!down && !press && !(['CLICK', 'DRAG', 'MOUSE_UP', 'HOVER'] as TriggerType[]).some((t) => this.handler(path, t))) {
      this.hintAt = now;
      this.emit();
    }
  }

  pointerUp(px: number, py: number, now: number) {
    const p = this.press;
    this.press = null;
    if (!p) return;
    p.revert.forEach((r) => r());
    if (p.dragged) return;
    const { path } = this.pick(px, py, now);
    const up = this.handler(path, 'MOUSE_UP');
    if (up) this.fire(up, now);
    if (this.anim && this.anim.kind !== 'change') return;
    // A click: released over the layer that was pressed.
    const click = this.handler(p.path, 'CLICK');
    if (click && path.includes(click.id)) this.fire(click, now);
  }

  pointerMove(px: number, py: number, now: number) {
    const p = this.press;
    if (p && !p.dragged && Math.hypot(px - p.x, py - p.y) > DRAG_PX) {
      const drag = this.handler(p.path, 'DRAG');
      if (drag) {
        p.dragged = true;
        this.fire(drag, now);
      }
    }
    if (this.anim && this.anim.kind !== 'change') return;
    const { path } = this.pick(px, py, now);
    // Enter and leave: layers that came under or left the pointer.
    const was = this.under;
    this.under = path;
    const left = was.filter((id) => !path.includes(id));
    const entered = path.filter((id) => !was.includes(id));
    const leave = this.handler(left, 'MOUSE_LEAVE');
    if (leave) this.fire(leave, now);
    const enter = this.handler(entered, 'MOUSE_ENTER');
    if (enter) this.fire(enter, now);
    // While hovering: ends when the pointer leaves the layer (or the overlay it opened).
    const h = this.hover;
    if (h && !path.includes(h.id)) {
      const ov = h.overlay && this.overlays.includes(h.overlay);
      const keep = ov && (this.pickBase(px, py, now).includes(h.id) || this.inside(this.overlayRect(h.overlay!), px, py));
      if (!keep) {
        this.hover = null;
        h.revert.forEach((r) => r());
      }
    }
    if (!this.hover) {
      const hover = this.handler(path, 'HOVER');
      if (hover) {
        const n = this.overlays.length;
        const revert = this.fire(hover, now);
        this.hover = { id: hover.id, revert, overlay: this.overlays.length > n ? this.overlays[this.overlays.length - 1] : undefined };
      }
    }
  }

  private inside(r: Rect, px: number, py: number) {
    return px >= r.x && py >= r.y && px <= r.x + r.w && py <= r.y + r.h;
  }

  /** Scrolls the deepest frame under the pointer that can still move that way, else the screen. Shift scrolls sideways. */
  wheel(px: number, py: number, dx: number, dy: number, now = performance.now()) {
    if (this.anim && this.anim.kind !== 'change') return;
    const s = this.scaleOf(this.screen);
    const mx = dx / s,
      my = dy / s;
    const { path } = this.pick(px, py, now);
    for (const id of path) {
      if (!this.scrollable(this.node(id))) continue;
      const max = this.maxOffset(id);
      const cur = this.scrolls.get(id) ?? NO_SCROLL;
      const next = { x: Math.max(0, Math.min(max.x, cur.x + mx)), y: Math.max(0, Math.min(max.y, cur.y + my)) };
      if (next.x !== cur.x || next.y !== cur.y) {
        this.scrolls.set(id, next);
        this.emit();
        return;
      }
    }
    if (this.overlays.length || !my) return;
    const y = this.clampScroll(this.scrollY + my);
    if (y === this.scrollY) return;
    this.scrollY = y;
    this.emit();
  }

  /** A key went down: runs the front screen's key interactions for it. True when one ran. */
  key(name: string, now: number): boolean {
    this.tick(now);
    const front = this.overlays[this.overlays.length - 1]?.screen ?? this.screen;
    const want = name.toLowerCase();
    let found: { id: string; it: Interaction } | null = null;
    const walk = (id: string) => {
      const n = this.node(id);
      if (!n || !n.visible || found) return;
      for (let i = n.children.length - 1; i >= 0 && !found; i--) walk(n.children[i]);
      const it = n.interactions.find((x) => x.trigger === 'KEY' && x.key.toLowerCase() === want && this.usable(id, x));
      if (it && !found) found = { id, it };
    };
    walk(front);
    if (!found) return false;
    if (this.anim && this.anim.kind !== 'change') return true;
    this.fire(found, now);
    return true;
  }

  /** Previous screen, or closes the top overlay first. */
  back(now: number, act?: ProtoAction) {
    this.tick(now);
    if (this.anim && this.anim.kind !== 'change') return;
    const top = this.overlays[this.overlays.length - 1];
    if (top) return this.closeOverlay(top, now, act);
    const prev = this.history.pop();
    if (!prev) return;
    // Back plays the way in backwards, unless the back action asks for no animation.
    const way = act && act.transition === 'INSTANT' ? act : prev.act;
    this.go(prev.screen, way, now, true);
  }

  // ---- Actions ----------------------------------------------------------
  /** Runs an interaction; returns what undoes its "while" part. */
  private fire(h: { id: string; it: Interaction }, now: number): Revert[] {
    const reverts: Revert[] = [];
    this.runAll(h.id, h.it.actions, now, reverts);
    this.emit();
    return reverts;
  }

  private runAll(sourceId: string, list: ProtoAction[], now: number, reverts: Revert[]) {
    for (const a of list) this.run(sourceId, a, now, reverts);
  }

  private run(sourceId: string, a: ProtoAction, now: number, reverts: Revert[]) {
    if (a.action !== 'CONDITIONAL' && !destValid(this.store, sourceId, a)) return;
    switch (a.action) {
      case 'NAVIGATE': {
        // From an overlay, navigating replaces what is underneath and closes the overlays.
        this.overlays = [];
        this.history.push({ screen: this.screen, act: a });
        this.go(a.dest, a, now, false);
        return;
      }
      case 'OVERLAY': {
        const ov: Overlay = { screen: a.dest, act: a };
        this.overlays = [...this.overlays, ov];
        this.animate(a.transition === 'INSTANT' ? null : { kind: 'overlay', ov, reverse: false, start: now });
        this.armDelays();
        reverts.push(() => {
          if (this.overlays.includes(ov)) this.closeOverlay(ov, performance.now());
        });
        return;
      }
      case 'SWAP_OVERLAY': {
        const ov: Overlay = { screen: a.dest, act: a };
        // Without an overlay open it opens one.
        this.overlays = [...this.overlays.slice(0, -1), ov];
        this.animate(a.transition === 'INSTANT' ? null : { kind: 'overlay', ov, reverse: false, start: now });
        this.armDelays();
        return;
      }
      case 'BACK':
        return this.back(now, a);
      case 'CLOSE': {
        // Closes the overlay the layer is in, or the top one.
        const own = screenOf(this.store, sourceId)?.id;
        const ov = [...this.overlays].reverse().find((o) => o.screen === own) ?? this.overlays[this.overlays.length - 1];
        if (ov) this.closeOverlay(ov, now, a);
        return;
      }
      case 'SCROLL':
        return this.scrollTo(a, now);
      case 'URL':
        if (a.url) this.openUrl(a.url);
        return;
      case 'CHANGE_TO': {
        const inst = this.instanceAt(sourceId);
        if (!inst || inst.componentId === a.dest) return;
        const prev = inst.componentId;
        this.changeTo(inst.id, a.dest, a, now);
        reverts.push(() => {
          if (this.node(inst.id)?.componentId === a.dest) this.changeTo(inst.id, prev, a, performance.now());
        });
        return;
      }
      case 'SET_VARIABLE': {
        const v = this.compute(a.expr, sourceId);
        if (v === undefined) return;
        this.vars.set(a.variable, v);
        this.store.transact(() => this.writeVars());
        return;
      }
      case 'SET_MODE':
        this.modes.set(a.collection, a.mode);
        this.store.transact(() => this.writeModes());
        return;
      case 'CONDITIONAL': {
        const ok = a.cond.trim() ? this.compute(a.cond, sourceId) : true;
        if (ok === undefined) return;
        this.runAll(sourceId, truthy(ok) ? a.then : a.otherwise, now, reverts);
        return;
      }
    }
  }

  /** Evaluates an expression with the prototype's variables; problems go to the notice. */
  private compute(src: string, sourceId: string): Value | undefined {
    const p = parseExpr(src);
    if (!p.ok) {
      this.notice = `${src}: ${p.error}`;
      return undefined;
    }
    try {
      return evaluate(p.node, (name) => {
        const v = this.varByName(name);
        return v ? resolveVar(this.store, v, sourceId) : undefined;
      });
    } catch (e) {
      this.notice = (e as Error).message;
      return undefined;
    }
  }

  /** A variable by its name, or "Coleção/Nome". */
  private varByName(name: string): string | undefined {
    const want = name.trim().toLowerCase();
    for (const col of collectionsOf(this.store)) {
      const v = col.variables.find((x) => x.name.toLowerCase() === want || `${col.name}/${x.name}`.toLowerCase() === want);
      if (v) return v.id;
    }
    return undefined;
  }

  /** Writes the variables the prototype set, in every mode, converted to each variable's type. */
  private writeVars() {
    const root = this.store.doc.root;
    const cols: VarCollection[] = collectionsOf(this.store).map((col) => ({
      ...col,
      variables: col.variables.map((v) => {
        if (!this.vars.has(v.id)) return v;
        const x = this.vars.get(v.id)!;
        const val =
          v.type === 'NUMBER' ? (typeof x === 'number' ? x : typeof x === 'boolean' ? +x : parseFloat(x) || 0)
          : v.type === 'BOOLEAN' ? truthy(x)
          : v.type === 'STRING' ? (typeof x === 'number' ? String(+x.toFixed(6)) : String(x))
          : typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) ? x.toLowerCase()
          : null;
        if (val === null) return v;
        return { ...v, values: Object.fromEntries(col.modes.map((m) => [m.id, val])) };
      }),
    }));
    this.store.update(root, { variables: cols });
  }

  /** The modes the prototype picked apply to the whole page. */
  private writeModes() {
    const page = this.store.get(this.pageId);
    if (page) this.store.update(page.id, { varModes: { ...page.varModes, ...Object.fromEntries(this.modes) } });
  }

  /** The instance a "change to" acts on: the nearest top instance around the layer. */
  private instanceAt(id: string): IodNode | null {
    for (let cur = this.node(id); cur; cur = this.node(cur.parent ?? '')) if (isTopInstance(cur)) return cur;
    return null;
  }

  private changeTo(instId: string, compId: string, a: ProtoAction, now: number) {
    const before: Record<string, IodNode> = {};
    const keep = (id: string) => {
      const n = this.node(id);
      if (!n) return;
      before[id] = structuredClone(n);
      n.children.forEach(keep);
    };
    if (a.transition !== 'INSTANT') keep(instId);
    this.store.transact(() => swapInstance(this.store, instId, compId));
    this.swaps.set(instId, compId);
    this.animate(a.transition === 'INSTANT' ? null : { kind: 'change', inst: instId, before, act: a, start: now });
    this.emit();
  }

  /** Scrolls to a layer: inside the frame that scrolls around it, or the screen. */
  private scrollTo(a: ProtoAction, now: number) {
    const scr = this.node(this.screen);
    if (!scr || screenOf(this.store, a.dest)?.id !== this.screen) return;
    let frame: IodNode | null = null;
    for (let cur = this.node(this.node(a.dest)?.parent ?? ''); cur && cur.id !== scr.id; cur = this.node(cur.parent ?? ''))
      if (this.scrollable(cur as IodNode)) {
        frame = cur as IodNode;
        break;
      }
    let from: Offset, to: Offset;
    if (frame) {
      // The layer's corner in the frame's own space, unscrolled.
      const w = ap(worldMatrix(this.store, a.dest), 0, 0);
      const q = ap(inv(worldMatrix(this.store, frame.id)), w.x, w.y);
      const max = this.maxOffset(frame.id);
      from = this.scrolls.get(frame.id) ?? NO_SCROLL;
      to = { x: Math.max(0, Math.min(max.x, q.x)), y: Math.max(0, Math.min(max.y, q.y)) };
    } else {
      const q = ap(worldMatrix(this.store, a.dest), 0, 0);
      from = { x: 0, y: this.scrollY };
      to = { x: 0, y: this.clampScroll(q.y - screenOrigin(this.store, scr.id).y) };
    }
    if (from.x === to.x && from.y === to.y) return;
    if (a.transition === 'INSTANT') {
      if (frame) this.scrolls.set(frame.id, to);
      else this.scrollY = to.y;
      this.emit();
    } else this.animate({ kind: 'scroll', frame: frame?.id ?? null, from, to, act: a, start: now });
  }

  private go(to: string, act: ProtoAction, now: number, reverse: boolean) {
    const from = this.screen;
    this.animate(null);
    this.screen = to;
    this.scrollY = 0;
    this.scrolls.clear();
    this.hover = null;
    this.under = [];
    this.anim = act.transition === 'INSTANT' || from === to ? null : { kind: 'screen', from, to, act, reverse, start: now };
    this.armDelays();
    this.emit();
  }

  private closeOverlay(ov: Overlay, now: number, act?: ProtoAction) {
    if (act?.transition === 'INSTANT' || ov.act.transition === 'INSTANT') {
      this.overlays = this.overlays.filter((o) => o !== ov);
      if (this.anim?.kind === 'overlay' && this.anim.ov === ov) this.anim = null;
    } else this.animate({ kind: 'overlay', ov, reverse: true, start: now });
    this.under = [];
    this.armDelays();
    this.emit();
  }

  /** Starts the "after delay" interactions of the screen in front. */
  private armDelays() {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
    const front = this.overlays[this.overlays.length - 1]?.screen ?? this.screen;
    const walk = (id: string) => {
      const n = this.node(id);
      if (!n || !n.visible) return;
      for (const it of n.interactions)
        if (it.trigger === 'DELAY' && this.usable(id, it)) {
          // Waits for a running animation to finish before acting.
          const fire = () => {
            if (this.anim && this.anim.kind !== 'change') this.timers.push(window.setTimeout(fire, 50));
            else this.fire({ id, it }, performance.now());
          };
          this.timers.push(window.setTimeout(fire, it.delay));
        }
      n.children.forEach(walk);
    };
    walk(front);
  }

  /** Screens a viewer can choose from (the page's screens). */
  screens(): IodNode[] {
    return screensOf(this.store, this.pageId);
  }
}
