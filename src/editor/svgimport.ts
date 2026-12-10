// SVG import: turns SVG markup into IOD layers. The browser lays the SVG
// out (styles, classes, inheritance, transforms, viewBox), and we read the
// resolved values back: computed styles and each element's matrix. Geometry
// becomes rectangles and ellipses where the matrix keeps them axis-aligned,
// and vectors otherwise.
import { Rect } from '../doc/geom';
import { ColorStop, IodNode, MAX_RUNS, Paint, RunStyle, StrokeCap, StrokeJoin, TextRun, VPoint, makeNode } from '../doc/types';
import { normalize, pathBounds } from '../doc/vector';

/** Largest SVG accepted, in characters. */
export const MAX_SVG_CHARS = 50 * 1024 * 1024;
const MAX_NODES = 20000;
const MAX_USE_DEPTH = 8;

export interface SvgImport {
  /** A frame the size of the SVG, holding its layers (detached: nodes keyed by id). */
  root: string;
  nodes: Record<string, IodNode>;
  /** Pictures the layers use, by ref. */
  images: Record<string, string>;
  /** What could not be brought in (shown to the user). */
  skipped: string[];
}

type M = [number, number, number, number, number, number];
type P = { x: number; y: number };
interface Sub {
  start: P;
  /** Cubic segments: control 1, control 2, end. */
  segs: [P, P, P][];
  closed: boolean;
}

const apply = (m: M, p: P): P => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const fromDom = (d: DOMMatrix): M => [d.a, d.b, d.c, d.d, d.e, d.f];
const axisAligned = (m: M) => Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && m[0] > 0 && m[3] > 0;
const scaleOf = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;

// ---- Path data ---------------------------------------------------------------

const NUM = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

/** Parse SVG path data into cubic subpaths (lines, quadratics and arcs converted). Stops at the first error, like browsers. */
export function parsePathData(d: string): Sub[] {
  const subs: Sub[] = [];
  let i = 0;
  const ws = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++;
  };
  const num = (): number | null => {
    ws();
    NUM.lastIndex = i;
    const m = NUM.exec(d);
    if (!m) return null;
    i = NUM.lastIndex;
    return parseFloat(m[0]);
  };
  const flag = (): number | null => {
    ws();
    if (d[i] === '0' || d[i] === '1') return +d[i++];
    return null;
  };
  let cur: Sub | null = null;
  let p: P = { x: 0, y: 0 };
  let start: P = { x: 0, y: 0 };
  let lastCubic: P | null = null;
  let lastQuad: P | null = null;
  let cmd = '';
  const sub = () => {
    if (!cur) {
      cur = { start: { ...p }, segs: [], closed: false };
      subs.push(cur);
    }
    return cur;
  };
  const line = (to: P) => {
    sub().segs.push([{ ...p }, { ...to }, { ...to }]);
    p = to;
  };
  while (i < d.length) {
    ws();
    if (i >= d.length) break;
    if (/[a-zA-Z]/.test(d[i])) cmd = d[i++];
    else if (!cmd || cmd === 'z' || cmd === 'Z') break;
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? p.x : 0,
      oy = rel ? p.y : 0;
    const C = cmd.toUpperCase();
    let cubic: P | null = null,
      quad: P | null = null;
    if (C === 'Z') {
      if (cur) {
        (cur as Sub).closed = true;
        p = { ...start };
      }
      cur = null;
      lastCubic = lastQuad = null;
      continue;
    }
    if (C === 'M') {
      const x = num(),
        y = num();
      if (x == null || y == null) break;
      p = { x: ox + x, y: oy + y };
      start = { ...p };
      cur = null;
      sub();
      // Further pairs are implicit line-tos.
      cmd = rel ? 'l' : 'L';
    } else if (C === 'L' || C === 'T') {
      const x = num(),
        y = num();
      if (x == null || y == null) break;
      const to = { x: ox + x, y: oy + y };
      if (C === 'L') line(to);
      else {
        const q: P = lastQuad ? { x: 2 * p.x - lastQuad.x, y: 2 * p.y - lastQuad.y } : { ...p };
        quadTo(q, to);
        quad = q;
      }
    } else if (C === 'H' || C === 'V') {
      const v = num();
      if (v == null) break;
      line(C === 'H' ? { x: (rel ? p.x : 0) + v, y: p.y } : { x: p.x, y: (rel ? p.y : 0) + v });
    } else if (C === 'C' || C === 'S') {
      const vals: number[] = [];
      for (let k = 0; k < (C === 'C' ? 6 : 4); k++) {
        const v = num();
        if (v == null) break;
        vals.push(v);
      }
      if (vals.length < (C === 'C' ? 6 : 4)) break;
      let c1: P, c2: P, to: P;
      if (C === 'C') {
        c1 = { x: ox + vals[0], y: oy + vals[1] };
        c2 = { x: ox + vals[2], y: oy + vals[3] };
        to = { x: ox + vals[4], y: oy + vals[5] };
      } else {
        c1 = lastCubic ? { x: 2 * p.x - lastCubic.x, y: 2 * p.y - lastCubic.y } : { ...p };
        c2 = { x: ox + vals[0], y: oy + vals[1] };
        to = { x: ox + vals[2], y: oy + vals[3] };
      }
      sub().segs.push([c1, c2, to]);
      p = to;
      cubic = c2;
    } else if (C === 'Q') {
      const a = num(),
        b = num(),
        x = num(),
        y = num();
      if (a == null || b == null || x == null || y == null) break;
      const q = { x: ox + a, y: oy + b };
      quadTo(q, { x: ox + x, y: oy + y });
      quad = q;
    } else if (C === 'A') {
      const rx = num(),
        ry = num(),
        rot = num(),
        large = flag(),
        sweep = flag(),
        x = num(),
        y = num();
      if (rx == null || ry == null || rot == null || large == null || sweep == null || x == null || y == null) break;
      const to = { x: ox + x, y: oy + y };
      for (const s of arcToCubics(p, to, Math.abs(rx), Math.abs(ry), rot, !!large, !!sweep)) sub().segs.push(s);
      p = to;
    } else break;
    lastCubic = cubic;
    lastQuad = quad;
  }
  return subs.filter((s) => s.segs.length || s.closed);

  function quadTo(q: P, to: P) {
    sub().segs.push([
      { x: p.x + (2 / 3) * (q.x - p.x), y: p.y + (2 / 3) * (q.y - p.y) },
      { x: to.x + (2 / 3) * (q.x - to.x), y: to.y + (2 / 3) * (q.y - to.y) },
      to,
    ]);
    p = to;
  }
}

/** An elliptical arc as cubic segments (SVG implementation notes, F.6). */
function arcToCubics(p0: P, p1: P, rx: number, ry: number, rotDeg: number, large: boolean, sweep: boolean): [P, P, P][] {
  if ((p0.x === p1.x && p0.y === p1.y) || rx === 0 || ry === 0) return [[{ ...p0 }, { ...p1 }, { ...p1 }]];
  const phi = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(phi),
    sin = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2,
    dy = (p0.y - p1.y) / 2;
  const x1 = cos * dx + sin * dy,
    y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cx1 = (k * rx * y1) / ry,
    cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (p0.x + p1.x) / 2,
    cy = sin * cx1 + cos * cy1 + (p0.y + p1.y) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  else if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const step = dt / n;
  const alpha = (4 / 3) * Math.tan(step / 4);
  const pt = (t: number): P => ({ x: cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, y: cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos });
  const der = (t: number): P => ({ x: -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, y: -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos });
  const out: [P, P, P][] = [];
  for (let s = 0; s < n; s++) {
    const a = t1 + s * step,
      b = a + step;
    const pa = pt(a),
      pb = s === n - 1 ? { ...p1 } : pt(b);
    const da = der(a),
      db = der(b);
    out.push([
      { x: pa.x + alpha * da.x, y: pa.y + alpha * da.y },
      { x: pb.x - alpha * db.x, y: pb.y - alpha * db.y },
      pb,
    ]);
  }
  return out;
}

/** A subpath as IOD anchors (absolute units), merging a closing anchor that repeats the first. */
function anchors(s: Sub): { points: VPoint[]; closed: boolean } {
  const pts: VPoint[] = [{ x: s.start.x, y: s.start.y, ix: s.start.x, iy: s.start.y, ox: s.start.x, oy: s.start.y }];
  for (const [c1, c2, e] of s.segs) {
    const prev = pts[pts.length - 1];
    prev.ox = c1.x;
    prev.oy = c1.y;
    pts.push({ x: e.x, y: e.y, ix: c2.x, iy: c2.y, ox: e.x, oy: e.y });
  }
  if (s.closed && pts.length > 2) {
    const a = pts[0],
      z = pts[pts.length - 1];
    if (Math.abs(a.x - z.x) < 1e-6 && Math.abs(a.y - z.y) < 1e-6) {
      a.ix = z.ix;
      a.iy = z.iy;
      pts.pop();
    }
  }
  return { points: pts, closed: s.closed };
}

// ---- Styles -------------------------------------------------------------------

const hex2 = (v: number) =>
  Math.round(Math.max(0, Math.min(255, v)))
    .toString(16)
    .padStart(2, '0');

/** A computed CSS colour as #rrggbb plus alpha, or null for none/unknown. */
function parseColor(css: string): { color: string; alpha: number } | null {
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(css.trim());
  if (!m) return null;
  const a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return { color: `#${hex2(+m[1])}${hex2(+m[2])}${hex2(+m[3])}`, alpha: a };
}

const num = (v: string | null | undefined, d = 0) => {
  const x = parseFloat(v ?? '');
  return Number.isFinite(x) ? x : d;
};
const frac = (v: string | null, d: number) => (v == null || v === '' ? d : v.trim().endsWith('%') ? parseFloat(v) / 100 : num(v, d));

const CAPS: Record<string, StrokeCap> = { butt: 'NONE', round: 'ROUND', square: 'SQUARE' };
const JOINS: Record<string, StrokeJoin> = { miter: 'MITER', 'miter-clip': 'MITER', arcs: 'MITER', round: 'ROUND', bevel: 'BEVEL' };

// ---- Import -------------------------------------------------------------------

const SKIP = new Set(['defs', 'clippath', 'mask', 'symbol', 'lineargradient', 'radialgradient', 'pattern', 'style', 'title', 'desc', 'metadata', 'marker', 'filter', 'script', 'foreignobject']);
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const SKIPPED_NAMES: Record<string, string> = {
  clip: 'recortes (clip-path)',
  mask: 'máscaras',
  filter: 'filtros',
  pattern: 'preenchimentos com padrão',
  marker: 'marcadores',
  foreign: 'conteúdo HTML (foreignObject)',
  image: 'imagens externas',
  text: 'texto em caminho',
};

/** Remove what could run code or reach the network before the browser sees it. */
function sanitize(svg: SVGSVGElement) {
  for (const el of [...svg.querySelectorAll('script, foreignObject, iframe, object, embed, audio, video')]) el.remove();
  for (const el of [svg, ...svg.querySelectorAll('*')]) {
    for (const a of [...el.attributes]) {
      const name = a.name.toLowerCase();
      if (name.startsWith('on')) el.removeAttribute(a.name);
      else if ((name === 'href' || name === 'xlink:href') && !/^\s*(#|data:image\/(png|jpeg|gif|webp);)/i.test(a.value)) el.removeAttribute(a.name);
      else if (/url\(\s*['"]?\s*(?!#)/i.test(a.value)) el.setAttribute(a.name, a.value.replace(/url\(\s*['"]?\s*(?!#)[^)]*\)/gi, 'none'));
    }
  }
  for (const s of [...svg.querySelectorAll('style')]) s.textContent = (s.textContent ?? '').replace(/@import[^;]*;?/gi, '').replace(/url\(\s*['"]?\s*(?!#)[^)]*\)/gi, 'none');
}

/** Replace each <use> with a group holding a copy of what it points at, so it lays out like everything else. */
function expandUses(svg: SVGSVGElement) {
  for (let depth = 0; depth < MAX_USE_DEPTH; depth++) {
    const uses = [...svg.querySelectorAll('use')];
    if (!uses.length) return;
    for (const u of uses) {
      const ref = (u.getAttribute('href') ?? u.getAttribute('xlink:href') ?? '').trim();
      const target = ref.startsWith('#') ? svg.querySelector(`[id="${CSS.escape(ref.slice(1))}"]`) : null;
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      for (const a of [...u.attributes]) if (!['href', 'xlink:href', 'x', 'y', 'width', 'height', 'id'].includes(a.name)) g.setAttribute(a.name, a.value);
      const tx = num(u.getAttribute('x')),
        ty = num(u.getAttribute('y'));
      const t = u.getAttribute('transform') ?? '';
      g.setAttribute('transform', `${t} translate(${tx} ${ty})`);
      if (target && !target.contains(u)) {
        const copy = target.cloneNode(true) as Element;
        copy.removeAttribute('id');
        for (const el of copy.querySelectorAll('[id]')) el.removeAttribute('id');
        if (copy.tagName.toLowerCase() === 'symbol') {
          // A symbol draws like a group.
          const sg = document.createElementNS('http://www.w3.org/2000/svg', 'g');
          for (const a of [...copy.attributes]) if (!['viewBox', 'preserveAspectRatio', 'width', 'height'].includes(a.name)) sg.setAttribute(a.name, a.value);
          while (copy.firstChild) sg.appendChild(copy.firstChild);
          g.appendChild(sg);
        } else g.appendChild(copy);
      }
      u.replaceWith(g);
    }
  }
  for (const u of [...svg.querySelectorAll('use')]) u.remove();
}

/** The SVG's own size: width/height when absolute, else the viewBox's, else 300×150. */
function rootSize(svg: SVGSVGElement): { w: number; h: number } {
  const vb = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
  const abs = (v: string | null) => (v && /^\s*[\d.]+(px)?\s*$/.test(v) ? parseFloat(v) : null);
  let w = abs(svg.getAttribute('width')),
    h = abs(svg.getAttribute('height'));
  if (w == null && h == null) {
    w = hasVb ? vb[2] : 300;
    h = hasVb ? vb[3] : 150;
  } else if (w == null) w = hasVb ? (h! * vb[2]) / vb[3] : 300;
  else if (h == null) h = hasVb ? (w * vb[3]) / vb[2] : 150;
  return { w: Math.max(1, Math.min(100000, w)), h: Math.max(1, Math.min(100000, h!)) };
}

/** Read SVG markup into layers. Throws with a readable message when it is not an SVG. */
export function importSvg(text: string, name: string): SvgImport {
  if (text.length > MAX_SVG_CHARS) throw new Error('O SVG passa de 50 MB.');
  const parsed = new DOMParser().parseFromString(text, 'image/svg+xml');
  const src = parsed.documentElement;
  if (parsed.querySelector('parsererror') || src.tagName.toLowerCase() !== 'svg') throw new Error('Este arquivo não é um SVG válido.');
  const svg = document.importNode(src, true) as unknown as SVGSVGElement;
  sanitize(svg);
  expandUses(svg);
  const size = rootSize(svg);
  svg.setAttribute('width', String(size.w));
  svg.setAttribute('height', String(size.h));
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;z-index:-1';
  host.appendChild(svg);
  document.body.appendChild(host);
  try {
    return build(svg, size, name);
  } finally {
    host.remove();
  }
}

function build(svg: SVGSVGElement, size: { w: number; h: number }, name: string): SvgImport {
  const nodes: Record<string, IodNode> = {};
  const images: Record<string, string> = {};
  const skipped = new Set<string>();
  let count = 0;
  const box = svg.getBoundingClientRect();
  // From an element's user space to the SVG's own pixels.
  const toRoot: M = [1, 0, 0, 1, -box.left, -box.top];
  const ctm = (el: SVGGraphicsElement): M | null => {
    const s = el.getScreenCTM();
    return s ? mul(toRoot, fromDom(s)) : null;
  };

  const frame = makeNode('FRAME', { name: name.slice(0, 200) || 'SVG', w: size.w, h: size.h, fills: [], clipsContent: true });
  nodes[frame.id] = frame;

  const add = (parent: IodNode, n: IodNode) => {
    nodes[n.id] = n;
    n.parent = parent.id;
    parent.children.push(n.id);
    count++;
  };

  const gradient = (ref: string, el: SVGGraphicsElement, m: M, n: IodNode, opacity: number): Paint | null => {
    let g = svg.querySelector(`[id="${CSS.escape(ref)}"]`);
    if (!g) return null;
    const tag = g.tagName.toLowerCase();
    if (tag === 'pattern') {
      skipped.add('pattern');
      return null;
    }
    if (tag !== 'lineargradient' && tag !== 'radialgradient') return null;
    // Attributes and stops may come from gradients it refers to.
    const chain: Element[] = [];
    for (let k = 0; g && k < 10 && !chain.includes(g); k++) {
      chain.push(g);
      const h: string | null = g.getAttribute('href') ?? g.getAttribute('xlink:href');
      g = h?.startsWith('#') ? svg.querySelector(`[id="${CSS.escape(h.slice(1))}"]`) : null;
    }
    const attr = (a: string) => chain.find((c) => c.hasAttribute(a))?.getAttribute(a) ?? null;
    const stopsEl = chain.find((c) => c.querySelector('stop'));
    const stops: ColorStop[] = [...(stopsEl?.querySelectorAll('stop') ?? [])].map((s) => {
      const cs = getComputedStyle(s);
      const c = parseColor(cs.stopColor) ?? { color: '#000000', alpha: 1 };
      return { pos: Math.max(0, Math.min(1, frac(s.getAttribute('offset'), 0))), color: c.color, opacity: c.alpha * num(cs.stopOpacity, 1) };
    });
    for (let k = 1; k < stops.length; k++) stops[k].pos = Math.max(stops[k].pos, stops[k - 1].pos);
    if (!stops.length) return null;
    if (stops.length === 1) stops.push({ ...stops[0], pos: 1 });
    const radial = tag === 'radialgradient';
    const user = attr('gradientUnits') === 'userSpaceOnUse';
    let bb: DOMRect;
    try {
      bb = el.getBBox();
    } catch {
      return null;
    }
    const at = (fx: number, fy: number): P => (user ? { x: fx, y: fy } : { x: bb.x + fx * bb.width, y: bb.y + fy * bb.height });
    const len = (v: string | null, d: number, axis: number) => (user && v?.trim().endsWith('%') ? (parseFloat(v) / 100) * axis : frac(v, d));
    const gt = gradTransform(attr('gradientTransform'));
    const toBox = (q: P): [number, number] => {
      const w = apply(m, apply(gt, q));
      return [n.w > 0 ? (w.x - n.x) / n.w : 0, n.h > 0 ? (w.y - n.y) / n.h : 0];
    };
    let handles: [number, number, number, number];
    if (radial) {
      const cx = len(attr('cx'), 0.5, size.w),
        cy = len(attr('cy'), 0.5, size.h),
        r = len(attr('r'), 0.5, Math.hypot(size.w, size.h) / Math.SQRT2);
      const c = at(cx, cy);
      const e = user ? { x: cx + r, y: cy } : { x: bb.x + (cx + r) * bb.width, y: bb.y + cy * bb.height };
      handles = [...toBox(c), ...toBox(e)];
    } else {
      const a = at(len(attr('x1'), 0, size.w), len(attr('y1'), 0, size.h));
      const b = at(len(attr('x2'), 1, size.w), len(attr('y2'), 0, size.h));
      handles = [...toBox(a), ...toBox(b)];
    }
    return { type: radial ? 'GRADIENT_RADIAL' : 'GRADIENT_LINEAR', color: stops[0].color, opacity, visible: true, stops, handles };
  };

  const paintOf = (value: string, alpha: number, el: SVGGraphicsElement, m: M, n: IodNode): Paint | null => {
    if (!value || value === 'none') return null;
    const u = /url\(\s*["']?#([^"')]+)["']?\s*\)\s*(.*)$/.exec(value);
    if (u) return gradient(u[1], el, m, n, alpha) ?? (u[2] ? paintOf(u[2], alpha, el, m, n) : null);
    const c = parseColor(value);
    if (!c || c.alpha * alpha <= 0) return null;
    return { type: 'SOLID', color: c.color, opacity: Math.min(1, c.alpha * alpha), visible: true };
  };

  /** Fills, strokes and opacity from computed style (geometry already set on n). */
  const style = (el: SVGGraphicsElement, cs: CSSStyleDeclaration, m: M, n: IodNode, canFill: boolean) => {
    const fill = canFill ? paintOf(cs.fill, num(cs.fillOpacity, 1), el, m, n) : null;
    n.fills = fill ? [fill] : [];
    const stroke = paintOf(cs.stroke, num(cs.strokeOpacity, 1), el, m, n);
    const sw = num(cs.strokeWidth, 1) * scaleOf(m);
    if (stroke && sw > 0) {
      n.strokes = [stroke];
      n.strokeWeight = +sw.toFixed(3);
      n.strokeAlign = 'CENTER';
      n.strokeCap = CAPS[cs.strokeLinecap] ?? 'NONE';
      n.strokeJoin = JOINS[cs.strokeLinejoin] ?? 'MITER';
      const dash = cs.strokeDasharray && cs.strokeDasharray !== 'none' ? cs.strokeDasharray.split(/[\s,]+/).map((v) => num(v) * scaleOf(m)) : [];
      n.dashPattern = dash.some((v) => v > 0) ? (dash.length % 2 ? [...dash, ...dash] : dash).slice(0, 20) : [];
    } else n.strokes = [];
    n.opacity = Math.max(0, Math.min(1, num(cs.opacity, 1)));
    if (cs.clipPath && cs.clipPath !== 'none') skipped.add('clip');
    if (cs.mask && cs.mask !== 'none') skipped.add('mask');
    if (cs.filter && cs.filter !== 'none') skipped.add('filter');
    if ([cs.markerStart, cs.markerMid, cs.markerEnd].some((v) => v && v !== 'none')) skipped.add('marker');
  };

  const shapeData = (el: SVGGraphicsElement, tag: string): string => {
    const a = (k: string) => num(el.getAttribute(k));
    switch (tag) {
      case 'path':
        return el.getAttribute('d') ?? '';
      case 'rect': {
        const x = a('x'),
          y = a('y'),
          w = a('width'),
          h = a('height');
        if (w <= 0 || h <= 0) return '';
        let rx = el.hasAttribute('rx') ? a('rx') : el.hasAttribute('ry') ? a('ry') : 0;
        let ry = el.hasAttribute('ry') ? a('ry') : rx;
        rx = Math.min(Math.max(0, rx), w / 2);
        ry = Math.min(Math.max(0, ry), h / 2);
        if (!rx || !ry) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
        return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;
      }
      case 'circle':
      case 'ellipse': {
        const cx = a('cx'),
          cy = a('cy');
        const rx = tag === 'circle' ? a('r') : a('rx'),
          ry = tag === 'circle' ? a('r') : el.hasAttribute('ry') ? a('ry') : rx;
        if (rx <= 0 || ry <= 0) return '';
        return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
      }
      case 'line':
        return `M${a('x1')} ${a('y1')}L${a('x2')} ${a('y2')}`;
      case 'polyline':
      case 'polygon': {
        const v = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
        if (v.length < 4) return '';
        let d = `M${v[0]} ${v[1]}`;
        for (let k = 2; k + 1 < v.length; k += 2) d += `L${v[k]} ${v[k + 1]}`;
        return tag === 'polygon' ? d + 'Z' : d;
      }
    }
    return '';
  };

  const shape = (el: SVGGraphicsElement, tag: string, parent: IodNode, cs: CSSStyleDeclaration) => {
    const m = ctm(el);
    if (!m) return;
    const d = shapeData(el, tag);
    if (!d) return;
    const label = el.id || el.getAttribute('inkscape:label') || '';
    let n: IodNode;
    // Axis-aligned rectangles and ellipses stay editable as such.
    if ((tag === 'rect' || tag === 'circle' || tag === 'ellipse') && axisAligned(m)) {
      const a = (k: string) => num(el.getAttribute(k));
      let r: Rect;
      if (tag === 'rect') r = { x: a('x'), y: a('y'), w: a('width'), h: a('height') };
      else {
        const rx = tag === 'circle' ? a('r') : a('rx'),
          ry = tag === 'circle' ? a('r') : el.hasAttribute('ry') ? a('ry') : rx;
        r = { x: a('cx') - rx, y: a('cy') - ry, w: rx * 2, h: ry * 2 };
      }
      const p = apply(m, { x: r.x, y: r.y });
      const rx = tag === 'rect' ? (el.hasAttribute('rx') ? a('rx') : a('ry')) : 0;
      const ry = tag === 'rect' ? (el.hasAttribute('ry') ? a('ry') : rx) : 0;
      if (tag === 'rect' && Math.abs(rx * m[0] - ry * m[3]) > 0.01) return vector();
      n = makeNode(tag === 'rect' ? 'RECTANGLE' : 'ELLIPSE', {
        name: label || (tag === 'rect' ? 'Retângulo' : 'Elipse'),
        x: p.x,
        y: p.y,
        w: Math.max(0.01, r.w * m[0]),
        h: Math.max(0.01, r.h * m[3]),
        cornerRadius: tag === 'rect' ? Math.max(0, Math.min(rx * m[0], (r.w * m[0]) / 2, (r.h * m[3]) / 2)) : 0,
      });
      style(el, cs, m, n, true);
      add(parent, n);
      return;
    }
    vector();

    function vector() {
      const subs = parsePathData(d).map((s) => ({
        start: apply(m!, s.start),
        segs: s.segs.map(([a, b, c]) => [apply(m!, a), apply(m!, b), apply(m!, c)] as [P, P, P]),
        closed: s.closed,
      }));
      if (!subs.length) return;
      const contours = subs.map(anchors).slice(0, 500);
      let b: Rect | null = null;
      for (const c of contours) {
        const cb = pathBounds(c.points, c.closed);
        b = b ? union(b, cb) : cb;
      }
      if (!b) return;
      const box = { x: b.x, y: b.y, w: Math.max(0.01, b.w), h: Math.max(0.01, b.h) };
      const open = tag === 'line' || tag === 'polyline';
      n = makeNode('VECTOR', {
        name: label || (tag === 'line' ? 'Linha' : tag === 'rect' ? 'Retângulo' : tag === 'circle' || tag === 'ellipse' ? 'Elipse' : tag === 'polygon' ? 'Polígono' : 'Vetor'),
        x: box.x,
        y: box.y,
        w: box.w,
        h: box.h,
        points: normalize(contours[0].points, box),
        closed: contours[0].closed,
        contours: contours.slice(1).map((c) => ({ points: normalize(c.points, box), closed: c.closed })),
        windingRule: cs.fillRule === 'evenodd' ? 'EVENODD' : 'NONZERO',
      });
      style(el, cs, m!, n, !open);
      if (!n.fills.length && !n.strokes.length) return;
      add(parent, n);
    }
  };

  const textNode = (el: SVGTextElement, parent: IodNode, cs: CSSStyleDeclaration) => {
    if (el.querySelector('textPath')) skipped.add('text');
    // Lines: runs of text whose boxes start at the same height.
    type Piece = { t: string; cs: CSSStyleDeclaration };
    const lines: { top: number; pieces: Piece[] }[] = [];
    const walk = (node: Node, pcs: CSSStyleDeclaration) => {
      for (const c of node.childNodes) {
        if (c.nodeType === Node.TEXT_NODE) {
          const t = (c.textContent ?? '').replace(/\s+/g, ' ');
          if (!t.trim() && !lines.length) continue;
          const range = document.createRange();
          range.selectNodeContents(c);
          const top = Math.round(range.getBoundingClientRect().top);
          const last = lines[lines.length - 1];
          if (last && Math.abs(last.top - top) < 2) last.pieces.push({ t, cs: pcs });
          else lines.push({ top, pieces: [{ t, cs: pcs }] });
        } else if (c.nodeType === Node.ELEMENT_NODE && ['tspan', 'a', 'textpath'].includes((c as Element).tagName.toLowerCase())) {
          const ccs = getComputedStyle(c as Element);
          if (ccs.display !== 'none') walk(c, ccs);
        }
      }
    };
    walk(el, cs);
    // Trim each line's ends, keeping every piece's style with its characters.
    const kept: Piece[][] = lines.map((l) => {
      const ps = l.pieces.map((p) => ({ ...p }));
      while (ps.length && !(ps[0].t = ps[0].t.replace(/^ +/, ''))) ps.shift();
      while (ps.length && !(ps[ps.length - 1].t = ps[ps.length - 1].t.replace(/ +$/, ''))) ps.pop();
      return ps;
    });
    while (kept.length && !kept[0].length) kept.shift();
    while (kept.length && !kept[kept.length - 1].length) kept.pop();
    const text = kept.map((l) => l.map((p) => p.t).join('')).join('\n');
    if (!text) return;
    const m = ctm(el);
    if (!m) return;
    const r = el.getBoundingClientRect();
    const k = scaleOf(m);
    const size = Math.max(1, num(cs.fontSize, 16));
    const family = (cs.fontFamily.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '');
    const n = makeNode('TEXT', {
      name: text.slice(0, 40).replace(/\n/g, ' '),
      text,
      x: r.left - box.left,
      y: r.top - box.top,
      w: Math.max(1, r.width),
      h: Math.max(1, r.height),
      fontSize: +(size * k).toFixed(2),
      fontWeight: Math.min(900, Math.max(100, num(cs.fontWeight, 400))),
      italic: cs.fontStyle === 'italic' || cs.fontStyle.startsWith('oblique'),
      textAutoResize: 'WIDTH_AND_HEIGHT',
      textAlign: cs.textAnchor === 'middle' ? 'CENTER' : cs.textAnchor === 'end' ? 'RIGHT' : 'LEFT',
      letterSpacing: cs.letterSpacing === 'normal' ? 0 : num(cs.letterSpacing),
    });
    if (family) n.fontFamily = family;
    // Stretches styled differently from the text element (tspans).
    let at = 0;
    const runs: TextRun[] = [];
    kept.forEach((l, li) => {
      for (const p of l) {
        if (p.cs !== cs && p.t) {
          const st: Partial<RunStyle> = {};
          const w = Math.min(900, Math.max(100, num(p.cs.fontWeight, 400)));
          if (w !== n.fontWeight) st.fontWeight = w;
          const it = p.cs.fontStyle === 'italic' || p.cs.fontStyle.startsWith('oblique');
          if (it !== n.italic) st.italic = it;
          const fs = +(Math.max(1, num(p.cs.fontSize, 16)) * k).toFixed(2);
          if (fs !== n.fontSize) st.fontSize = fs;
          const fam = (p.cs.fontFamily.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '');
          if (fam && fam !== n.fontFamily) st.fontFamily = fam;
          if (p.cs.fill !== cs.fill) {
            const c = parseColor(p.cs.fill);
            if (c) Object.assign(st, { color: c.color, colorOpacity: c.alpha * num(p.cs.fillOpacity, 1) });
          }
          if (p.cs.textDecorationLine.includes('underline')) st.textDecoration = 'UNDERLINE';
          else if (p.cs.textDecorationLine.includes('line-through')) st.textDecoration = 'STRIKETHROUGH';
          if (Object.keys(st).length) runs.push({ start: at, end: at + p.t.length, style: st });
        }
        at += p.t.length;
      }
      if (li < kept.length - 1) at += 1;
    });
    n.runs = runs.slice(0, MAX_RUNS);
    if (lines.length > 1) n.lineHeight = Math.max(0.5, +((lines[lines.length - 1].top - lines[0].top) / (lines.length - 1) / Math.max(1, n.fontSize)).toFixed(3));
    style(el, cs, m, n, true);
    if (!n.fills.length && !n.strokes.length) return;
    add(parent, n);
  };

  const image = (el: SVGImageElement, parent: IodNode, cs: CSSStyleDeclaration) => {
    const href = el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '';
    if (!/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/.test(href)) {
      skipped.add('image');
      return;
    }
    const m = ctm(el);
    if (!m) return;
    const w = num(el.getAttribute('width')),
      h = num(el.getAttribute('height'));
    if (w <= 0 || h <= 0) return;
    const ref = `svg${hashOf(href)}`;
    // Stored as files keep pictures: base64 without line breaks.
    images[ref] = href.replace(/\s+/g, '');
    const par = el.getAttribute('preserveAspectRatio') ?? '';
    const fill: Paint = { type: 'IMAGE', color: '#d9d9d9', opacity: 1, visible: true, imageRef: ref, scaleMode: par.includes('none') ? 'FILL' : par.includes('slice') ? 'FILL' : 'FIT' };
    const p = apply(m, { x: num(el.getAttribute('x')), y: num(el.getAttribute('y')) });
    const n = makeNode('RECTANGLE', { name: el.id || 'Imagem', x: p.x, y: p.y, w: Math.max(0.01, w * scaleOf(m)), h: Math.max(0.01, h * scaleOf(m)), fills: [fill] });
    if (!axisAligned(m)) {
      // Rotated or skewed: keep the box at its centre, turned by the matrix's angle.
      const c = apply(m, { x: num(el.getAttribute('x')) + w / 2, y: num(el.getAttribute('y')) + h / 2 });
      n.rotation = -(Math.atan2(m[1], m[0]) * 180) / Math.PI;
      n.x = c.x - n.w / 2;
      n.y = c.y - n.h / 2;
      skipped.add('rotated');
    }
    n.opacity = Math.max(0, Math.min(1, num(cs.opacity, 1)));
    add(parent, n);
  };

  const walk = (el: Element, parent: IodNode) => {
    for (const c of el.children) {
      if (count >= MAX_NODES) {
        skipped.add('limit');
        return;
      }
      const tag = c.tagName.toLowerCase();
      if (SKIP.has(tag)) {
        if (tag === 'foreignobject') skipped.add('foreign');
        continue;
      }
      const cs = getComputedStyle(c);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') continue;
      const g = c as SVGGraphicsElement;
      if (tag === 'g' || tag === 'a' || tag === 'svg' || tag === 'switch') {
        const grp = makeNode('GROUP', { name: c.id || c.getAttribute('inkscape:label') || 'Grupo', fills: [], opacity: Math.max(0, Math.min(1, num(cs.opacity, 1))) });
        grp.parent = parent.id;
        nodes[grp.id] = grp;
        walk(c, grp);
        if (cs.clipPath && cs.clipPath !== 'none') skipped.add('clip');
        if (cs.mask && cs.mask !== 'none') skipped.add('mask');
        if (cs.filter && cs.filter !== 'none') skipped.add('filter');
        if (!grp.children.length) {
          delete nodes[grp.id];
          continue;
        }
        // A group of one adds nothing but its opacity.
        if (grp.children.length === 1 && grp.opacity === 1 && !c.id) {
          const only = nodes[grp.children[0]];
          delete nodes[grp.id];
          only.parent = parent.id;
          parent.children.push(only.id);
          continue;
        }
        parent.children.push(grp.id);
        count++;
      } else if (SHAPES.has(tag)) shape(g, tag, parent, cs);
      else if (tag === 'text') textNode(c as SVGTextElement, parent, cs);
      else if (tag === 'image') image(c as SVGImageElement, parent, cs);
    }
  };
  walk(svg, frame);

  // Layers were placed in the frame's units. A group takes its children's box (deepest first), then children move into their parent's units.
  const fit = (id: string): Rect | null => {
    let b: Rect | null = null;
    for (const c of nodes[id].children) {
      const cb = nodes[c].type === 'GROUP' ? fit(c) : boxOf(nodes[c]);
      if (cb) b = b ? union(b, cb) : cb;
    }
    const g = nodes[id];
    if (b) Object.assign(g, { x: b.x, y: b.y, w: Math.max(0.01, b.w), h: Math.max(0.01, b.h) });
    return b;
  };
  const relativize = (id: string, ox: number, oy: number) => {
    for (const c of nodes[id].children) {
      const n = nodes[c];
      const ax = n.x,
        ay = n.y;
      n.x = ax - ox;
      n.y = ay - oy;
      if (n.type === 'GROUP') relativize(c, ax, ay);
    }
  };
  for (const c of frame.children) if (nodes[c].type === 'GROUP') fit(c);
  relativize(frame.id, 0, 0);

  const reasons = [...skipped].map((k) => SKIPPED_NAMES[k] ?? (k === 'limit' ? `camadas além de ${MAX_NODES}` : k === 'rotated' ? 'inclinação de imagens' : k)).filter(Boolean);
  return { root: frame.id, nodes, images, skipped: reasons };
}

function boxOf(n: IodNode): Rect {
  if (!n.rotation) return { x: n.x, y: n.y, w: n.w, h: n.h };
  const a = (-n.rotation * Math.PI) / 180;
  const cx = n.x + n.w / 2,
    cy = n.y + n.h / 2;
  const hw = (Math.abs(Math.cos(a)) * n.w + Math.abs(Math.sin(a)) * n.h) / 2;
  const hh = (Math.abs(Math.sin(a)) * n.w + Math.abs(Math.cos(a)) * n.h) / 2;
  return { x: cx - hw, y: cy - hh, w: hw * 2, h: hh * 2 };
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function gradTransform(t: string | null): M {
  if (!t) return [1, 0, 0, 1, 0, 0];
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('transform', t);
  const list = g.transform.baseVal.consolidate();
  return list ? fromDom(DOMMatrix.fromMatrix(list.matrix)) : [1, 0, 0, 1, 0, 0];
}

/** A short stable key for embedded picture data. */
function hashOf(s: string): string {
  let h1 = 0x811c9dc5,
    h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0') + s.length.toString(16);
}
