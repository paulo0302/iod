// Tweening between two looks of a layer (smart animate): numbers, rotation
// the short way round and solid paints. Layers are matched by name path.
import { DocStore } from './store';
import { Direction, IodNode, Paint } from './types';

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const VEC: Record<Direction, [number, number]> = { LEFT: [-1, 0], RIGHT: [1, 0], UP: [0, -1], DOWN: [0, 1] };

function hexLerp(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16),
    pb = parseInt(b.slice(1), 16);
  const c = (sh: number) => Math.round(lerp((pa >> sh) & 255, (pb >> sh) & 255, t));
  return '#' + ((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1);
}

export function paintsLerp(a: Paint[], b: Paint[], t: number): Paint[] {
  if (a.length !== b.length) return b;
  return b.map((pb, i) => {
    const pa = a[i];
    if (pa.type !== 'SOLID' || pb.type !== 'SOLID' || pa.visible !== pb.visible) return pb;
    return { ...pb, color: hexLerp(pa.color, pb.color, t), opacity: lerp(pa.opacity, pb.opacity, t) };
  });
}

/** A layer between its look on two screens. */
export function nodeLerp(a: IodNode, b: IodNode, t: number): IodNode {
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
export function keyed(store: DocStore, rootId: string): Map<string, string> {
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

