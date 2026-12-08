// Draws the presentation player's state: the current screen, the transition
// in progress, open overlays and the hotspot hints.
import { M, Rect, T, mul, worldMatrix } from '../doc/geom';
import { DocStore } from '../doc/store';
import { Direction, Interaction, IodNode, Paint } from '../doc/types';
import { HINT_MS, Player } from '../editor/player';
import { drawNode } from './renderer';
import { screenOrigin } from '../editor/prototype';

const BG = '#1c1d20';
const HINT = '#3b82f6';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const VEC: Record<Direction, [number, number]> = { LEFT: [-1, 0], RIGHT: [1, 0], UP: [0, -1], DOWN: [0, 1] };

function hexLerp(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16),
    pb = parseInt(b.slice(1), 16);
  const c = (sh: number) => Math.round(lerp((pa >> sh) & 255, (pb >> sh) & 255, t));
  return '#' + ((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1);
}

function paintsLerp(a: Paint[], b: Paint[], t: number): Paint[] {
  if (a.length !== b.length) return b;
  return b.map((pb, i) => {
    const pa = a[i];
    if (pa.type !== 'SOLID' || pb.type !== 'SOLID' || pa.visible !== pb.visible) return pb;
    return { ...pb, color: hexLerp(pa.color, pb.color, t), opacity: lerp(pa.opacity, pb.opacity, t) };
  });
}

/** A layer between its look on two screens. */
function nodeLerp(a: IodNode, b: IodNode, t: number): IodNode {
  let dr = ((b.rotation - a.rotation + 540) % 360) - 180;
  if (dr === -180) dr = 180;
  return {
    ...b,
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    w: Math.max(0, lerp(a.w, b.w, t)),
    h: Math.max(0, lerp(a.h, b.h, t)),
    rotation: b.rotation - dr * (1 - t),
    opacity: lerp(a.visible ? a.opacity : 0, b.visible ? b.opacity : 0, t),
    visible: a.visible || b.visible,
    cornerRadius: lerp(a.cornerRadius, b.cornerRadius, t),
    strokeWeight: lerp(a.strokeWeight, b.strokeWeight, t),
    fontSize: lerp(a.fontSize, b.fontSize, t),
    fills: paintsLerp(a.fills, b.fills, t),
    strokes: paintsLerp(a.strokes, b.strokes, t),
  };
}

/**
 * Layers of a screen keyed by their name path below it, so the same layer on
 * two screens can be matched. Siblings with one name are told apart by order.
 */
function keyed(store: DocStore, rootId: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (id: string, prefix: string) => {
    const seen = new Map<string, number>();
    for (const c of store.get(id)?.children ?? []) {
      const n = store.get(c);
      if (!n) continue;
      const k = seen.get(n.name) ?? 0;
      seen.set(n.name, k + 1);
      const key = `${prefix}/${n.name}#${k}`;
      out.set(key, c);
      walk(c, key);
    }
  };
  walk(rootId, '');
  return out;
}

interface Place {
  rect: Rect;
  scale: number;
  scrollY: number;
  dx?: number;
  dy?: number;
  alpha?: number;
}

/** Sets up a screen's space: clipped to its rect, page coordinates scaled in. */
function enter(ctx: CanvasRenderingContext2D, n: IodNode, at: Place) {
  ctx.save();
  ctx.globalAlpha *= at.alpha ?? 1;
  ctx.translate(at.rect.x + (at.dx ?? 0), at.rect.y + (at.dy ?? 0));
  ctx.beginPath();
  ctx.rect(0, 0, at.rect.w, at.rect.h);
  ctx.clip();
  ctx.scale(at.scale, at.scale);
  ctx.translate(-n.x, -n.y - at.scrollY);
}

function drawScreen(ctx: CanvasRenderingContext2D, store: DocStore, id: string, at: Place) {
  const n = store.get(id);
  if (!n) return;
  // A screen's own placement is its page position; only its contents are drawn.
  enter(ctx, n, at);
  drawNode(ctx, store, id);
  ctx.restore();
}

/** Smart animate: layers with the same name path move between their two looks; the rest fade. */
function drawSmart(ctx: CanvasRenderingContext2D, store: DocStore, fromId: string, toId: string, t: number, at: Place) {
  const from = store.get(fromId),
    to = store.get(toId);
  if (!from || !to) return;
  const fromKeys = keyed(store, fromId);
  const toKeys = keyed(store, toId);
  const over = new Map<string, IodNode>();
  over.set(toId, { ...to, fills: paintsLerp(from.fills, to.fills, t) });
  for (const [k, id] of toKeys) {
    const b = store.get(id)!;
    const aId = fromKeys.get(k);
    const a = aId ? store.get(aId) : undefined;
    over.set(id, a && a.type === b.type ? nodeLerp(a, b, t) : { ...b, opacity: b.opacity * t });
  }
  const view = { get: (id: string | null | undefined) => (id ? (over.get(id) ?? store.get(id)) : undefined), doc: store.doc } as unknown as DocStore;
  enter(ctx, to, at);
  drawNode(ctx, view, toId);
  ctx.restore();
  // Layers only on the old screen fade out where they were.
  const fo = screenOrigin(store, from.id);
  const origin: M = T(-fo.x, -fo.y);
  for (const [k, id] of fromKeys) {
    if (toKeys.has(k)) continue;
    const parentKey = k.slice(0, k.lastIndexOf('/'));
    if (parentKey && !toKeys.has(parentKey)) continue; // drawn with its unmatched parent
    const n = store.get(id)!;
    const m = mul(origin, worldMatrix(store, n.parent!));
    ctx.save();
    ctx.globalAlpha *= 1 - t;
    ctx.translate(at.rect.x, at.rect.y);
    ctx.beginPath();
    ctx.rect(0, 0, at.rect.w, at.rect.h);
    ctx.clip();
    ctx.scale(at.scale, at.scale);
    ctx.translate(0, -at.scrollY);
    ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
    drawNode(ctx, store, id);
    ctx.restore();
  }
}

/** Offsets of the old and new screen, and whether the new one is drawn on top. */
function slide(it: Interaction, t: number, span: { w: number; h: number }) {
  const [vx, vy] = VEC[it.direction];
  const out = (k: number) => ({ dx: vx * span.w * k, dy: vy * span.h * k });
  const into = (k: number) => ({ dx: -vx * span.w * k, dy: -vy * span.h * k });
  switch (it.transition) {
    case 'MOVE_IN':
      return { from: out(0), to: into(1 - t), toOnTop: true };
    case 'MOVE_OUT':
      return { from: out(t), to: into(0), toOnTop: false };
    case 'PUSH':
      return { from: out(t), to: into(1 - t), toOnTop: true };
    case 'SLIDE_IN':
      return { from: out(t * 0.3), to: into(1 - t), toOnTop: true };
    case 'SLIDE_OUT':
      return { from: out(t), to: into((1 - t) * 0.3), toOnTop: false };
    default:
      return { from: out(0), to: into(0), toOnTop: true };
  }
}

function placeOf(p: Player, id: string, scrollY: number): Place {
  return { rect: p.viewport(id), scale: p.scaleOf(id), scrollY };
}

function shadow(ctx: CanvasRenderingContext2D, r: Rect, dx = 0, dy = 0, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#000';
  ctx.fillRect(r.x + dx, r.y + dy, r.w, r.h);
  ctx.restore();
}

export function drawPlayer(ctx: CanvasRenderingContext2D, p: Player, now: number, dpr: number) {
  const store = p.store;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, p.view.w, p.view.h);
  const a = p.anim;
  const prog = p.progress(now) ?? 1;

  if (a?.kind === 'screen') {
    // Played backwards for "back": the roles stay, time runs from 1 to 0.
    const t = a.reverse ? 1 - prog : prog;
    const [oldId, newId] = a.reverse ? [a.to, a.from] : [a.from, a.to];
    const oldAt = placeOf(p, oldId, 0),
      newAt = placeOf(p, newId, 0);
    const it = a.it;
    if (it.transition === 'DISSOLVE') {
      shadow(ctx, oldAt.rect, 0, 0, 1 - t);
      drawScreen(ctx, store, oldId, oldAt);
      shadow(ctx, newAt.rect, 0, 0, t);
      drawScreen(ctx, store, newId, { ...newAt, alpha: t });
    } else if (it.transition === 'SMART') {
      shadow(ctx, newAt.rect);
      drawSmart(ctx, store, oldId, newId, t, newAt);
    } else {
      const o = slide(it, t, p.view);
      const drawOld = () => {
        shadow(ctx, oldAt.rect, o.from.dx, o.from.dy);
        drawScreen(ctx, store, oldId, { ...oldAt, ...o.from });
      };
      const drawNew = () => {
        shadow(ctx, newAt.rect, o.to.dx, o.to.dy);
        drawScreen(ctx, store, newId, { ...newAt, ...o.to });
      };
      if (o.toOnTop) (drawOld(), drawNew());
      else (drawNew(), drawOld());
    }
  } else {
    const scrollY = a?.kind === 'scroll' ? lerp(a.from, a.to, prog) : p.scrollY;
    const at = placeOf(p, p.screen, scrollY);
    shadow(ctx, at.rect);
    drawScreen(ctx, store, p.screen, at);
    drawScrollbar(ctx, p, at, scrollY);
  }

  // Overlays, bottom to top.
  const base = p.viewport(p.screen);
  for (const ov of p.overlays) {
    if (!store.get(ov.screen)) continue;
    const animating = a?.kind === 'overlay' && a.ov === ov;
    const t = animating ? (a.reverse ? 1 - prog : prog) : 1;
    if (ov.it.overlayDim) {
      ctx.save();
      ctx.fillStyle = `rgba(0,0,0,${0.4 * t})`;
      ctx.fillRect(base.x, base.y, base.w, base.h);
      ctx.restore();
    }
    const r = p.overlayRect(ov);
    const at: Place = { rect: r, scale: p.scaleOf(p.screen), scrollY: 0 };
    const tr = ov.it.transition;
    if (tr === 'DISSOLVE' || tr === 'SMART') at.alpha = t;
    else if (tr !== 'INSTANT') {
      // Overlays come in from the edge of the screen they cover.
      const [vx, vy] = VEC[ov.it.direction];
      const k = tr === 'MOVE_OUT' || tr === 'SLIDE_OUT' ? 0 : 1 - t;
      at.dx = -vx * (vx > 0 ? r.x + r.w - base.x : base.x + base.w - r.x) * k;
      at.dy = -vy * (vy > 0 ? r.y + r.h - base.y : base.y + base.h - r.y) * k;
      if (k === 0) at.alpha = t;
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(base.x, base.y, base.w, base.h);
    ctx.clip();
    shadow(ctx, r, at.dx, at.dy, at.alpha ?? 1);
    drawScreen(ctx, store, ov.screen, at);
    ctx.restore();
  }

  // Hotspot hints after a click on nothing.
  const age = now - p.hintAt;
  if (age < HINT_MS && !a) {
    ctx.save();
    ctx.globalAlpha = 1 - age / HINT_MS;
    ctx.strokeStyle = HINT;
    ctx.fillStyle = 'rgba(59,130,246,0.18)';
    ctx.lineWidth = 2;
    const top = p.overlays[p.overlays.length - 1];
    const front = top ? p.overlayRect(top) : p.viewport(p.screen);
    const s = p.scaleOf(p.screen);
    const scr = store.get(top?.screen ?? p.screen)!;
    const sy = top ? 0 : p.scrollY;
    ctx.beginPath();
    ctx.rect(front.x, front.y, front.w, front.h);
    ctx.clip();
    for (const h of p.hotspots()) {
      if (h.id === scr.id) continue;
      const n = store.get(h.id)!;
      const so = screenOrigin(store, scr.id);
      const m = mul(T(-so.x, -so.y - sy), worldMatrix(store, h.id));
      ctx.save();
      ctx.translate(front.x, front.y);
      ctx.scale(s, s);
      ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
      ctx.beginPath();
      ctx.rect(0, 0, n.w, n.h);
      ctx.restore();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawScrollbar(ctx: CanvasRenderingContext2D, p: Player, at: Place, scrollY: number) {
  const max = p.maxScroll();
  if (max <= 0) return;
  const r = at.rect;
  const full = r.h / at.scale + max;
  const h = Math.max(24, (r.h * r.h) / (full * at.scale));
  const y = r.y + ((r.h - h) * scrollY) / max;
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.roundRect(r.x + r.w + 6, y, 4, h, 2);
  ctx.fill();
  ctx.restore();
}
