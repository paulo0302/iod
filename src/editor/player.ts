// The presentation player: plays a page's prototype. It owns where the viewer
// is (screen, back stack, open overlays, scroll) and which animation runs;
// src/render/present.ts draws that state and src/ui/Player.tsx feeds it input.
import { Rect, ap, inv, worldMatrix } from '../doc/geom';
import { DocStore } from '../doc/store';
import { Easing, Interaction, IodNode, TriggerType } from '../doc/types';
import { destValid, isScreen, pageOf, screenOf, screenOrigin, screensOf } from './prototype';

/** A screen shown over the current one, with the interaction that opened it. */
export interface Overlay {
  screen: string;
  it: Interaction;
}

/** Interactions that animate between two screens (or a screen and an overlay). */
export type Anim =
  | { kind: 'screen'; from: string; to: string; it: Interaction; reverse: boolean; start: number }
  | { kind: 'overlay'; ov: Overlay; reverse: boolean; start: number }
  | { kind: 'scroll'; from: number; to: number; it: Interaction; start: number };

export type FitMode = 'FIT' | 'WIDTH';

const ease: Record<Easing, (t: number) => number> = {
  LINEAR: (t) => t,
  EASE_IN: (t) => t * t * t,
  EASE_OUT: (t) => 1 - (1 - t) ** 3,
  EASE_IN_OUT: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
};

const PAD = 24;
/** How long the hotspot hints stay after a click on nothing. */
export const HINT_MS = 900;

export class Player {
  /** The screen in front (under any overlays). */
  screen: string;
  /** Screens to go back to, with the interaction that left each. */
  history: { screen: string; it: Interaction }[] = [];
  overlays: Overlay[] = [];
  /** Vertical scroll of the current screen, in screen pixels (before scaling). */
  scrollY = 0;
  anim: Anim | null = null;
  fit: FitMode = 'FIT';
  /** When the hotspot hints were last asked for (a click on nothing). */
  hintAt = -Infinity;
  /** Size of the drawing area, CSS pixels. */
  view = { w: 800, h: 600 };
  /** Layer under the pointer that reacts to hover, so entering it fires once. */
  private hoverId: string | null = null;
  private pressId: string | null = null;
  private timers: number[] = [];
  private listeners = new Set<() => void>();
  /** Called to open a link (the shell decides how). */
  openUrl: (url: string) => void = () => {};

  constructor(
    readonly store: DocStore,
    readonly pageId: string,
    readonly start: string,
  ) {
    this.screen = start;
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

  /** Back to the starting screen with nothing open; also starts the first screen's timers. */
  restart() {
    this.screen = this.start;
    this.history = [];
    this.overlays = [];
    this.scrollY = 0;
    this.anim = null;
    this.hoverId = null;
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
    const y = ov.it.overlayPosition === 'TOP' ? base.y : ov.it.overlayPosition === 'BOTTOM' ? base.y + base.h - h : base.y + (base.h - h) / 2;
    return { x, y, w, h };
  }

  /** 0..1 progress of the running animation, eased; null when nothing runs. */
  progress(now: number): number | null {
    const a = this.anim;
    if (!a) return null;
    const it = a.kind === 'overlay' ? a.ov.it : a.it;
    const t = it.duration > 0 ? Math.min(1, (now - a.start) / it.duration) : 1;
    return ease[it.easing](t);
  }

  /** Ends the animation once its time is up; true while one still runs. */
  tick(now: number): boolean {
    const a = this.anim;
    if (!a) return false;
    const it = a.kind === 'overlay' ? a.ov.it : a.it;
    if (now - a.start < it.duration) return true;
    this.anim = null;
    if (a.kind === 'scroll') this.scrollY = a.to;
    if (a.kind === 'overlay' && a.reverse) this.overlays = this.overlays.filter((o) => o !== a.ov);
    this.emit();
    return false;
  }

  // ---- Hit testing ------------------------------------------------------
  /**
   * Layers under a view point, deepest first, for the layer on top: the top
   * overlay, or the base screen when none is open. `outside` is true when an
   * overlay is open and the point misses it.
   */
  pick(px: number, py: number): { path: string[]; outside: boolean } {
    const top = this.overlays[this.overlays.length - 1];
    if (top) {
      const r = this.overlayRect(top);
      if (px < r.x || py < r.y || px > r.x + r.w || py > r.y + r.h) return { path: [], outside: true };
      const s = this.scaleOf(this.screen);
      const o = screenOrigin(this.store, top.screen);
      return { path: this.pathAt(top.screen, o.x + (px - r.x) / s, o.y + (py - r.y) / s), outside: false };
    }
    const r = this.viewport(this.screen);
    if (px < r.x || py < r.y || px > r.x + r.w || py > r.y + r.h) return { path: [], outside: false };
    const s = this.scaleOf(this.screen);
    const o = screenOrigin(this.store, this.screen);
    return { path: this.pathAt(this.screen, o.x + (px - r.x) / s, o.y + (py - r.y) / s + this.scrollY), outside: false };
  }

  /** Deepest-first chain of layers containing a page point, ending at the screen. */
  private pathAt(screenId: string, wx: number, wy: number): string[] {
    const inside = (id: string) => {
      const n = this.node(id)!;
      const q = ap(inv(worldMatrix(this.store, id)), wx, wy);
      return q.x >= 0 && q.y >= 0 && q.x <= n.w && q.y <= n.h;
    };
    const walk = (id: string): string[] | null => {
      const n = this.node(id);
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

  private usable(id: string, it: Interaction): boolean {
    if (it.action === 'URL') return !!it.url;
    if (it.action === 'BACK') return true;
    if (it.action === 'CLOSE') return true;
    return destValid(this.store, id, it);
  }

  /** Whether the pointer here would do something (for the cursor). */
  reacts(px: number, py: number): boolean {
    const { path } = this.pick(px, py);
    return !!(this.handler(path, 'CLICK') || this.handler(path, 'PRESS') || this.handler(path, 'HOVER'));
  }

  /** Layers of the front screen that react to a pointer, for the hotspot hints. */
  hotspots(): { screen: string; id: string }[] {
    const top = this.overlays[this.overlays.length - 1]?.screen ?? this.screen;
    const out: { screen: string; id: string }[] = [];
    const walk = (id: string) => {
      const n = this.node(id);
      if (!n || !n.visible) return;
      if (n.interactions.some((it) => it.trigger !== 'DELAY' && this.usable(id, it))) out.push({ screen: top, id });
      n.children.forEach(walk);
    };
    walk(top);
    return out;
  }

  // ---- Input ------------------------------------------------------------
  pointerDown(px: number, py: number, now: number) {
    // Finishes an animation whose time is up even if no frame was drawn (hidden window).
    this.tick(now);
    if (this.anim) return;
    const { path, outside } = this.pick(px, py);
    if (outside) {
      this.pressId = null;
      const top = this.overlays[this.overlays.length - 1];
      if (top.it.overlayCloseOutside) this.closeOverlay(top, now);
      return;
    }
    const press = this.handler(path, 'PRESS');
    if (press) {
      this.pressId = null;
      this.run(press.id, press.it, now);
      return;
    }
    this.pressId = this.handler(path, 'CLICK')?.id ?? null;
    if (!this.pressId && !this.handler(path, 'HOVER')) {
      this.hintAt = now;
      this.emit();
    }
  }

  pointerUp(px: number, py: number, now: number) {
    const down = this.pressId;
    this.pressId = null;
    if (!down || this.anim) return;
    const click = this.handler(this.pick(px, py).path, 'CLICK');
    if (click && click.id === down) this.run(click.id, click.it, now);
  }

  pointerMove(px: number, py: number, now: number) {
    if (this.anim) return;
    const hover = this.handler(this.pick(px, py).path, 'HOVER');
    const id = hover?.id ?? null;
    if (id === this.hoverId) return;
    this.hoverId = id;
    if (hover) this.run(hover.id, hover.it, now);
  }

  wheel(dy: number) {
    if (this.anim || this.overlays.length) return;
    const y = this.clampScroll(this.scrollY + dy / this.scaleOf(this.screen));
    if (y === this.scrollY) return;
    this.scrollY = y;
    this.emit();
  }

  /** Previous screen, or closes the top overlay first. */
  back(now: number, it?: Interaction) {
    this.tick(now);
    if (this.anim) return;
    const top = this.overlays[this.overlays.length - 1];
    if (top) return this.closeOverlay(top, now, it);
    const prev = this.history.pop();
    if (!prev) return;
    // Back plays the way in backwards, unless the back interaction asks for no animation.
    const way = it && it.transition === 'INSTANT' ? it : prev.it;
    this.go(prev.screen, way, now, true);
  }

  // ---- Actions ----------------------------------------------------------
  private run(sourceId: string, it: Interaction, now: number) {
    switch (it.action) {
      case 'NAVIGATE': {
        // From an overlay, navigating replaces what is underneath and closes the overlays.
        this.overlays = [];
        this.history.push({ screen: this.screen, it });
        this.go(it.dest, it, now, false);
        return;
      }
      case 'OVERLAY': {
        const ov: Overlay = { screen: it.dest, it };
        this.overlays = [...this.overlays, ov];
        this.anim = it.transition === 'INSTANT' ? null : { kind: 'overlay', ov, reverse: false, start: now };
        this.hoverId = null;
        this.armDelays();
        this.emit();
        return;
      }
      case 'BACK':
        return this.back(now, it);
      case 'CLOSE': {
        // Closes the overlay the layer is in, or the top one.
        const own = screenOf(this.store, sourceId)?.id;
        const ov = [...this.overlays].reverse().find((o) => o.screen === own) ?? this.overlays[this.overlays.length - 1];
        if (ov) this.closeOverlay(ov, now, it);
        return;
      }
      case 'SCROLL': {
        const target = this.node(it.dest);
        const scr = this.node(this.screen);
        if (!target || !scr || screenOf(this.store, it.dest)?.id !== this.screen) return;
        const q = ap(worldMatrix(this.store, it.dest), 0, 0);
        const to = this.clampScroll(q.y - screenOrigin(this.store, scr.id).y);
        if (to === this.scrollY) return;
        if (it.transition === 'INSTANT') this.scrollY = to;
        else this.anim = { kind: 'scroll', from: this.scrollY, to, it, start: now };
        this.emit();
        return;
      }
      case 'URL':
        if (it.url) this.openUrl(it.url);
        return;
    }
  }

  private go(to: string, it: Interaction, now: number, reverse: boolean) {
    const from = this.screen;
    this.screen = to;
    this.scrollY = 0;
    this.hoverId = null;
    this.anim = it.transition === 'INSTANT' || from === to ? null : { kind: 'screen', from, to, it, reverse, start: now };
    this.armDelays();
    this.emit();
  }

  private closeOverlay(ov: Overlay, now: number, it?: Interaction) {
    if (it?.transition === 'INSTANT' || ov.it.transition === 'INSTANT') this.overlays = this.overlays.filter((o) => o !== ov);
    else this.anim = { kind: 'overlay', ov, reverse: true, start: now };
    this.hoverId = null;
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
            if (this.anim) this.timers.push(window.setTimeout(fire, 50));
            else this.run(id, it, performance.now());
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
