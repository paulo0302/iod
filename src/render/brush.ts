// Draw-mode strokes: a width profile along the stroke and brushes. Both become one
// filled outline (SVG path data in the layer's local units) that the canvas and the
// SVG export draw with the stroke paints, so they always agree.
import { Pt } from '../doc/geom';
import { IodNode, MAX_WIDTH_FACTOR } from '../doc/types';
import { cubicAt, localPoints, segment, segmentCount } from '../doc/vector';

/** Width profiles offered in the panel and the Draw bar (multipliers along the stroke). */
export const WIDTH_PROFILES: [string, string, number[]][] = [
  ['UNIFORM', 'Uniforme', []],
  ['TAPER', 'Afinar nas pontas', [0.05, 0.85, 1, 1, 0.85, 0.05]],
  ['TAPER_END', 'Afinar no fim', [1, 1, 0.9, 0.6, 0.05]],
  ['TAPER_START', 'Afinar no início', [0.05, 0.6, 0.9, 1, 1]],
  ['SWELL', 'Engrossar no meio', [0.35, 0.9, 1.4, 0.9, 0.35]],
];

/** The preset a profile matches, or null (a custom profile, e.g. from pen pressure). */
export function profileName(widths: number[]): string | null {
  const hit = WIDTH_PROFILES.find(([, , w]) => w.length === widths.length && w.every((v, i) => Math.abs(v - widths[i]) < 1e-6));
  return hit ? hit[0] : null;
}

/** Whether a layer's stroke is drawn as a Draw-mode outline instead of a plain stroke. */
export const isDrawStroke = (n: IodNode) => (n.type === 'VECTOR' || n.type === 'LINE') && (n.brush !== 'NONE' || n.strokeWidths.length >= 2);

/** The profile multiplier at a fraction (0..1) of the stroke's length (smooth between stops). */
export function widthAt(widths: number[], t: number): number {
  if (widths.length < 2) return 1;
  const x = Math.min(1, Math.max(0, t)) * (widths.length - 1);
  const i = Math.min(widths.length - 2, Math.floor(x));
  const k = (1 - Math.cos((x - i) * Math.PI)) / 2;
  return widths[i] + (widths[i + 1] - widths[i]) * k;
}

/** Polylines of the layer's subpaths (local units). */
function polylines(n: IodNode): { pts: Pt[]; closed: boolean }[] {
  if (n.type === 'LINE')
    return [
      {
        pts: [
          { x: 0, y: 0 },
          { x: n.w, y: 0 },
        ],
        closed: false,
      },
    ];
  const paths = [
    { pts: localPoints(n), closed: n.closed },
    ...n.contours.map((c) => ({
      pts: localPoints({ points: c.points, w: n.w, h: n.h }),
      closed: c.closed,
    })),
  ];
  return paths
    .filter((p) => p.pts.length >= 2)
    .map(({ pts, closed }) => {
      const out: Pt[] = [{ x: pts[0].x, y: pts[0].y }];
      for (let i = 0; i < segmentCount(pts, closed); i++) {
        const c = segment(pts, i);
        const net = Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) + Math.hypot(c[2].x - c[1].x, c[2].y - c[1].y) + Math.hypot(c[3].x - c[2].x, c[3].y - c[2].y);
        const steps = Math.max(1, Math.min(64, Math.ceil(net / 4)));
        for (let s = 1; s <= steps; s++) out.push(cubicAt(c, s / steps));
      }
      return { pts: out, closed };
    });
}

/** Points every `step` along a polyline, with their direction and distance. */
function resample(pts: Pt[], closed: boolean, step: number) {
  const path = closed ? [...pts, pts[0]] : pts;
  const lens = [0];
  for (let i = 1; i < path.length; i++) lens.push(lens[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const total = lens[lens.length - 1];
  if (total <= 0)
    return {
      total,
      at: [] as { x: number; y: number; a: number; s: number }[],
    };
  const count = Math.max(2, Math.min(4000, Math.ceil(total / step) + 1));
  const at: { x: number; y: number; a: number; s: number }[] = [];
  let j = 1;
  for (let k = 0; k < count; k++) {
    const s = closed ? (k / count) * total : (k / (count - 1)) * total;
    while (j < path.length - 1 && lens[j] < s) j++;
    const p = path[j - 1],
      q = path[j];
    const seg = lens[j] - lens[j - 1] || 1;
    const u = Math.min(1, Math.max(0, (s - lens[j - 1]) / seg));
    at.push({ x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u, a: 0, s });
  }
  // Directions from the neighbours (smoother than the raw segments).
  for (let k = 0; k < at.length; k++) {
    const a = at[closed ? (k - 1 + at.length) % at.length : Math.max(0, k - 1)];
    const b = at[closed ? (k + 1) % at.length : Math.min(at.length - 1, k + 1)];
    at[k].a = Math.atan2(b.y - a.y, b.x - a.x);
  }
  return { total, at };
}

/** A deterministic random source per layer, so a brush looks the same on every draw. */
function seeded(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth noise along the stroke (-1..1), from random values every `period` units. */
function noise(rand: () => number, length: number, period: number) {
  const n = Math.max(2, Math.ceil(length / period) + 2);
  const v = Array.from({ length: n }, () => rand() * 2 - 1);
  return (s: number) => {
    const x = s / period;
    const i = Math.min(n - 2, Math.floor(x));
    const k = (1 - Math.cos((x - i) * Math.PI)) / 2;
    return v[i] + (v[i + 1] - v[i]) * k;
  };
}

const f = (v: number) => +v.toFixed(2);
const circle = (x: number, y: number, r: number) => `M${f(x + r)} ${f(y)}A${f(r)} ${f(r)} 0 1 0 ${f(x - r)} ${f(y)}A${f(r)} ${f(r)} 0 1 0 ${f(x + r)} ${f(y)}Z`;

/**
 * The filled outline of a Draw-mode stroke (nonzero fill rule), or '' when
 * there is nothing to draw.
 */
export function strokeOutline(n: IodNode): string {
  const weight = n.strokeWeight;
  if (weight <= 0) return '';
  const rand = seeded(n.id);
  let d = '';
  for (const { pts, closed } of polylines(n)) {
    if (n.brush === 'SCATTER') {
      // Dots along the stroke, spaced by their size, slightly scattered.
      const { total, at } = resample(pts, closed, Math.max(0.5, weight * 0.9));
      if (!total) continue;
      for (const p of at) {
        const w = weight * widthAt(n.strokeWidths, p.s / total);
        if (w <= 0.05) continue;
        const off = (rand() * 2 - 1) * w * 0.45;
        const r = (w / 2) * (0.55 + rand() * 0.45);
        d += circle(p.x - Math.sin(p.a) * off, p.y + Math.cos(p.a) * off, r);
      }
      continue;
    }
    const { total, at } = resample(pts, closed, Math.max(0.5, Math.min(weight / 3, 4)));
    if (!total) continue;
    const left = n.brush === 'ROUGH' ? noise(rand, total, Math.max(2, weight * 0.7)) : null;
    const right = n.brush === 'ROUGH' ? noise(rand, total, Math.max(2, weight * 0.7)) : null;
    const L: Pt[] = [],
      R: Pt[] = [],
      half: number[] = [];
    for (const p of at) {
      let h = (weight / 2) * widthAt(n.strokeWidths, p.s / total);
      // A broad nib held at 45°: thin along one diagonal, full across the other.
      if (n.brush === 'CALLIGRAPHY') h *= 0.12 + 0.88 * Math.abs(Math.sin(p.a - Math.PI / 4));
      const hl = left ? h * (1 + 0.35 * left(p.s)) : h,
        hr = right ? h * (1 + 0.35 * right(p.s)) : h;
      const nx = -Math.sin(p.a),
        ny = Math.cos(p.a);
      L.push({ x: p.x + nx * hl, y: p.y + ny * hl });
      R.push({ x: p.x - nx * hr, y: p.y - ny * hr });
      half.push(h);
    }
    const line = (q: Pt[], move: boolean) => q.map((p, i) => `${i === 0 && move ? 'M' : 'L'}${f(p.x)} ${f(p.y)}`).join('');
    if (closed) {
      // Two rings in opposite directions: the band between them is filled.
      d += line(L, true) + 'Z' + line([...R].reverse(), true) + 'Z';
      continue;
    }
    const round = n.strokeCap === 'ROUND' && n.brush !== 'CALLIGRAPHY';
    const cap = (h: number, to: Pt) => (round && h > 0.05 ? `A${f(h)} ${f(h)} 0 0 1 ${f(to.x)} ${f(to.y)}` : `L${f(to.x)} ${f(to.y)}`);
    d += line(L, true) + cap(half[half.length - 1], R[R.length - 1]) + line([...R].reverse(), false) + cap(half[0], L[0]) + 'Z';
  }
  return d;
}

// Outlines are rebuilt only when what shapes them changes (edits replace these arrays).
type Key = [IodNode['points'], IodNode['contours'], number[], number, number, number, string, string, boolean];
const keyOf = (n: IodNode): Key => [n.points, n.contours, n.strokeWidths, n.w, n.h, n.strokeWeight, n.brush, n.strokeCap, n.closed];
const cache = new Map<string, { key: Key; d: string }>();
export function cachedOutline(n: IodNode): string {
  const key = keyOf(n);
  const hit = cache.get(n.id);
  if (hit && hit.key.every((v, i) => v === key[i])) return hit.d;
  const d = strokeOutline(n);
  if (cache.size > 2000) cache.clear();
  cache.set(n.id, { key, d });
  return d;
}

/**
 * A width profile from pen pressure recorded along a stroke (null when the
 * pressure never changed, as with a mouse).
 */
export function pressureProfile(pts: Pt[], pressures: number[], stops = 24): number[] | null {
  if (pts.length < 2 || pressures.length !== pts.length) return null;
  const lo = Math.min(...pressures),
    hi = Math.max(...pressures);
  if (hi - lo < 0.02) return null;
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = lens[lens.length - 1];
  if (total <= 0) return null;
  const out: number[] = [];
  let j = 1;
  for (let k = 0; k < stops; k++) {
    const s = (k / (stops - 1)) * total;
    while (j < pts.length - 1 && lens[j] < s) j++;
    const u = Math.min(1, Math.max(0, (s - lens[j - 1]) / (lens[j] - lens[j - 1] || 1)));
    const p = pressures[j - 1] + (pressures[j] - pressures[j - 1]) * u;
    // Half pressure (what a mouse reports) is the set weight.
    out.push(+Math.min(MAX_WIDTH_FACTOR, Math.max(0.05, p * 2)).toFixed(3));
  }
  return out;
}
