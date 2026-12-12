// Figma → IOD. Reads the open Figma file through the plugin API and builds an
// IOD document (the same JSON an .iod file holds). Layers keep their kind
// where IOD has one; shapes IOD can't describe (arcs, rounded stars, mixed
// corners) come in as vectors from Figma's own outline, so they look the same.
import {
  ComponentProp,
  Effect,
  GridTrack,
  Interaction,
  IodDocument,
  IodNode,
  LayoutGrid,
  NodeType,
  Paint,
  ProtoAction,
  RunStyle,
  Style,
  TextRun,
  VContour,
  VPoint,
  VarCollection,
  VarValue,
  makeAction,
  makeNode,
} from '../../src/doc/types';
import { parsePathData } from '../../src/editor/svgimport';

export type Scope = 'file' | 'page' | 'selection';

export interface Report {
  pages: number;
  layers: number;
  images: number;
  styles: number;
  variables: number;
  components: number;
  /** Kinds of layer that came in as an approximation, with how many. */
  approximated: Record<string, number>;
  /** Kinds of layer or setting that were left out, with how many. */
  skipped: Record<string, number>;
}

export interface ExportResult {
  name: string;
  json: string;
  report: Report;
}

type Progress = (text: string) => void;
// Figma's Transform: [[a, c, e], [b, d, f]] maps (x, y) to (a x + c y + e, b x + d y + f).
type T = [[number, number, number], [number, number, number]];
const ID: T = [
  [1, 0, 0],
  [0, 1, 0],
];
const mul = (p: T, q: T): T => [
  [p[0][0] * q[0][0] + p[0][1] * q[1][0], p[0][0] * q[0][1] + p[0][1] * q[1][1], p[0][0] * q[0][2] + p[0][1] * q[1][2] + p[0][2]],
  [p[1][0] * q[0][0] + p[1][1] * q[1][0], p[1][0] * q[0][1] + p[1][1] * q[1][1], p[1][0] * q[0][2] + p[1][1] * q[1][2] + p[1][2]],
];
function inv(m: T): T {
  const [[a, c, e], [b, d, f]] = m;
  const det = a * d - b * c || 1;
  return [
    [d / det, -c / det, (c * f - d * e) / det],
    [-b / det, a / det, (b * e - a * f) / det],
  ];
}
const apply = (m: T, x: number, y: number) => ({ x: m[0][0] * x + m[0][1] * y + m[0][2], y: m[1][0] * x + m[1][1] * y + m[1][2] });
const round = (v: number, k = 1000) => Math.round(v * k) / k;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const hex = (c: { r: number; g: number; b: number }) => '#' + [c.r, c.g, c.b].map((v) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0')).join('');

/** A property that may be missing in older Figma versions, or throw on some node kinds. */
function get<V = any>(node: any, key: string): V | undefined {
  try {
    const v = node[key];
    return v === figma.mixed ? undefined : v;
  } catch {
    return undefined;
  }
}
const isMixed = (node: any, key: string) => {
  try {
    return node[key] === figma.mixed;
  } catch {
    return false;
  }
};

/** Weight of a font style name ("Semi Bold Italic" → 600). */
export function weightOf(style: string): number {
  const s = style.toLowerCase().replace(/[\s_-]/g, '');
  const table: [string, number][] = [
    ['hairline', 100],
    ['thin', 100],
    ['extralight', 200],
    ['ultralight', 200],
    ['semilight', 300],
    ['light', 300],
    ['medium', 500],
    ['semibold', 600],
    ['demibold', 600],
    ['extrabold', 800],
    ['ultrabold', 800],
    ['bold', 700],
    ['extrablack', 900],
    ['black', 900],
    ['heavy', 900],
  ];
  for (const [k, w] of table) if (s.includes(k)) return w;
  return 400;
}
const isItalic = (style: string) => /italic|oblique/i.test(style);

const BLEND: Record<string, IodNode['blendMode']> = {
  PASS_THROUGH: 'PASS_THROUGH',
  NORMAL: 'NORMAL',
  DARKEN: 'DARKEN',
  MULTIPLY: 'MULTIPLY',
  LINEAR_BURN: 'COLOR_BURN',
  COLOR_BURN: 'COLOR_BURN',
  LIGHTEN: 'LIGHTEN',
  SCREEN: 'SCREEN',
  LINEAR_DODGE: 'PLUS_LIGHTER',
  COLOR_DODGE: 'COLOR_DODGE',
  OVERLAY: 'OVERLAY',
  SOFT_LIGHT: 'SOFT_LIGHT',
  HARD_LIGHT: 'HARD_LIGHT',
  DIFFERENCE: 'DIFFERENCE',
  EXCLUSION: 'EXCLUSION',
  HUE: 'HUE',
  SATURATION: 'SATURATION',
  COLOR: 'COLOR',
  LUMINOSITY: 'LUMINOSITY',
};

const KEY_NAMES: Record<number, string> = { 8: 'Backspace', 9: 'Tab', 13: 'Enter', 27: 'Escape', 32: ' ', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 46: 'Delete' };
const MODIFIERS: Record<number, string> = { 16: 'Shift', 17: 'Ctrl', 18: 'Alt', 91: 'Meta' };

/** The bytes' picture type, for the data URL (IOD keeps PNG, JPEG, GIF and WebP). */
function mimeOf(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

/** SVG path data as IOD subpaths (absolute local units), optionally mirrored across the box width. */
function contoursOf(data: string, flipW: number | null): VContour[] {
  const out: VContour[] = [];
  const fx = (x: number) => (flipW == null ? x : flipW - x);
  for (const s of parsePathData(data)) {
    const pts: VPoint[] = [{ x: fx(s.start.x), y: s.start.y, ix: fx(s.start.x), iy: s.start.y, ox: fx(s.start.x), oy: s.start.y }];
    for (const [c1, c2, e] of s.segs) {
      const prev = pts[pts.length - 1];
      prev.ox = fx(c1.x);
      prev.oy = c1.y;
      pts.push({ x: fx(e.x), y: e.y, ix: fx(c2.x), iy: c2.y, ox: fx(e.x), oy: e.y });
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
    if (pts.length >= 2 || s.closed) out.push({ points: pts, closed: s.closed });
  }
  return out;
}

class Exporter {
  nodes: Record<string, IodNode> = {};
  images: Record<string, string> = {};
  private ids = new Map<string, string>();
  private seq = 0;
  /** Figma node ids that became IOD layers. */
  private exported = new Set<string>();
  private imageHashes = new Set<string>();
  private overlayDests = new Set<string>();
  private styleIds = new Set<string>();
  private varIds = new Set<string>();
  /** Main components (or their sets) instances need, by Figma id. */
  private needed = new Map<string, SceneNode>();
  /** Work that needs every layer converted first (references between layers). */
  private fixups: (() => void)[] = [];
  private count = 0;
  report: Report = { pages: 0, layers: 0, images: 0, styles: 0, variables: 0, components: 0, approximated: {}, skipped: {} };

  constructor(private progress: Progress) {}

  /** A short IOD id for a Figma id (kinds are prefixed: node, style, variable…, since Figma reuses id shapes). */
  id(kind: string, figmaId: string): string {
    const k = kind + ':' + figmaId;
    let v = this.ids.get(k);
    if (!v) this.ids.set(k, (v = 'f' + (++this.seq).toString(36)));
    return v;
  }
  /** The IOD id of an exported layer, or '' when that layer did not come along. */
  ref(figmaId: string | null | undefined): string {
    return figmaId && this.exported.has(figmaId) ? this.id('n', figmaId) : '';
  }
  private note(map: 'approximated' | 'skipped', what: string) {
    this.report[map][what] = (this.report[map][what] ?? 0) + 1;
  }

  // ---- Paints, effects, grids -------------------------------------------------

  paint(p: any): Paint | null {
    const visible = p.visible !== false;
    const opacity = p.opacity ?? 1;
    if (p.type === 'SOLID') return { type: 'SOLID', color: hex(p.color), opacity, visible };
    if (p.type.startsWith('GRADIENT_')) {
      const stops = (p.gradientStops ?? []).map((s: any) => ({ pos: clamp01(s.position), color: hex(s.color), opacity: clamp01(s.color.a ?? 1) }));
      if (stops.length < 2) return null;
      const t = inv(p.gradientTransform ?? ID);
      const radial = p.type !== 'GRADIENT_LINEAR';
      if (p.type === 'GRADIENT_ANGULAR' || p.type === 'GRADIENT_DIAMOND') this.note('approximated', p.type === 'GRADIENT_ANGULAR' ? 'Gradiente angular' : 'Gradiente losango');
      const a = apply(t, radial ? 0.5 : 0, 0.5),
        b = apply(t, 1, 0.5);
      return { type: radial ? 'GRADIENT_RADIAL' : 'GRADIENT_LINEAR', color: stops[0].color, opacity, visible, stops, handles: [round(a.x, 1e4), round(a.y, 1e4), round(b.x, 1e4), round(b.y, 1e4)] };
    }
    if (p.type === 'IMAGE') {
      if (!p.imageHash) return null;
      this.imageHashes.add(p.imageHash);
      const out: Paint = { type: 'IMAGE', color: '#d9d9d9', opacity, visible, imageRef: p.imageHash, scaleMode: p.scaleMode === 'STRETCH' ? 'CROP' : p.scaleMode ?? 'FILL' };
      const rot = Math.round((p.rotation ?? 0) / 90) * 90;
      if (rot % 360) out.imageRotation = ((rot % 360) + 360) % 360;
      if (p.scaleMode === 'TILE' && p.scalingFactor) out.tileScale = p.scalingFactor;
      if ((p.scaleMode === 'CROP' || p.scaleMode === 'STRETCH') && p.imageTransform) {
        // imageTransform maps the box (0..1) into the picture (0..1): the picture spans its inverse.
        const [[a, , e], [, d, f]] = p.imageTransform as T;
        if (Math.abs(a) > 1e-6 && Math.abs(d) > 1e-6) out.crop = [round(-e / a, 1e4), round(-f / d, 1e4), round(1 / a, 1e4), round(1 / d, 1e4)];
      }
      if (p.filters) {
        const k = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows'] as const;
        const f = Object.fromEntries(k.map((x) => [x, p.filters[x] ?? 0])) as any;
        if (k.some((x) => f[x])) out.filters = f;
      }
      return out;
    }
    this.note('skipped', p.type === 'VIDEO' ? 'Preenchimento de vídeo' : `Preenchimento ${p.type}`);
    return null;
  }
  paints(list: any): Paint[] {
    return Array.isArray(list) ? list.map((p) => this.paint(p)).filter((p): p is Paint => !!p) : [];
  }

  effects(list: any): Effect[] {
    const out: Effect[] = [];
    for (const e of Array.isArray(list) ? list : []) {
      const visible = e.visible !== false;
      if (e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW')
        out.push({ type: e.type, visible, color: hex(e.color), opacity: clamp01(e.color.a ?? 1), x: e.offset?.x ?? 0, y: e.offset?.y ?? 0, blur: e.radius ?? 0, spread: e.spread ?? 0 });
      else if (e.type === 'LAYER_BLUR' || e.type === 'BACKGROUND_BLUR') out.push({ type: e.type, visible, color: '#000000', opacity: 1, x: 0, y: 0, blur: e.radius ?? 0, spread: 0 });
      else this.note('skipped', `Efeito ${e.type}`);
    }
    return out;
  }

  grids(list: any, w: number, h: number): LayoutGrid[] {
    const out: LayoutGrid[] = [];
    for (const g of Array.isArray(list) ? list : []) {
      const size = g.sectionSize ?? 10;
      const gutter = g.gutterSize ?? 0;
      let count = g.count ?? 1;
      if (!Number.isFinite(count)) count = Math.max(1, Math.ceil((g.pattern === 'ROWS' ? h : w) / Math.max(1, size + gutter)));
      out.push({
        pattern: g.pattern,
        visible: g.visible !== false,
        color: hex(g.color ?? { r: 1, g: 0, b: 0 }),
        opacity: clamp01(g.color?.a ?? 0.1),
        size,
        count: Math.min(1000, Math.max(1, Math.round(count))),
        gutter,
        offset: g.offset ?? 0,
        align: g.alignment ?? 'STRETCH',
      });
    }
    return out;
  }

  // ---- Layers -------------------------------------------------------------------

  /** Convert a Figma layer (and what it holds) under an IOD parent. `pw` is the parent's Figma world transform. */
  async layer(node: SceneNode, parent: string, pw: T): Promise<string | null> {
    if (++this.count % 250 === 0) {
      this.progress(`Convertendo camadas… ${this.count}`);
      await new Promise((r) => setTimeout(r, 0));
    }
    const fig = node as any;
    const type = node.type;
    const w = Math.max(0, fig.width ?? 0),
      h = Math.max(0, fig.height ?? 0);

    // Placement relative to the parent; a mirrored layer is turned back the right way (IOD has no flips).
    const abs: T = fig.absoluteTransform ?? ID;
    let local = mul(inv(pw), abs);
    let world = abs;
    const flipped = local[0][0] * local[1][1] - local[0][1] * local[1][0] < 0;
    if (flipped) {
      const F: T = [
        [-1, 0, w],
        [0, 1, 0],
      ];
      local = mul(local, F);
      world = mul(abs, F);
    }
    const rotation = round((Math.atan2(local[1][0], local[0][0]) * 180) / Math.PI);
    const c = apply(local, w / 2, h / 2);

    let iodType: NodeType;
    let geometry: { data: string; windingRule?: string }[] | null = null;
    const kids = 'children' in node && type !== 'BOOLEAN_OPERATION' ? true : false;
    switch (type) {
      case 'FRAME':
      case 'COMPONENT':
      case 'COMPONENT_SET':
      case 'INSTANCE':
        iodType = 'FRAME';
        break;
      case 'GROUP':
      case 'SECTION':
      case 'SLICE':
      case 'LINE':
      case 'TEXT':
        iodType = type;
        break;
      case 'RECTANGLE':
        iodType = isMixed(fig, 'cornerRadius') && new Set([fig.topLeftRadius, fig.topRightRadius, fig.bottomRightRadius, fig.bottomLeftRadius]).size > 1 ? 'VECTOR' : 'RECTANGLE';
        if (iodType === 'VECTOR') this.note('approximated', 'Retângulo com cantos diferentes (virou vetor)');
        break;
      case 'ELLIPSE': {
        const arc = fig.arcData;
        const full = !arc || (arc.innerRadius === 0 && Math.abs(arc.endingAngle - arc.startingAngle) >= Math.PI * 2 - 1e-4);
        iodType = full ? 'ELLIPSE' : 'VECTOR';
        if (!full) this.note('approximated', 'Arco de elipse (virou vetor)');
        break;
      }
      case 'POLYGON':
      case 'STAR':
        iodType = (get<number>(fig, 'cornerRadius') ?? 0) > 0 ? 'VECTOR' : type;
        if (iodType === 'VECTOR') this.note('approximated', 'Polígono/estrela arredondado (virou vetor)');
        break;
      case 'VECTOR':
        iodType = 'VECTOR';
        geometry = fig.vectorPaths ?? null;
        break;
      case 'BOOLEAN_OPERATION':
        iodType = 'BOOLEAN';
        break;
      default:
        if (Array.isArray(fig.fillGeometry) && fig.fillGeometry.length) {
          iodType = 'VECTOR';
          this.note('approximated', `${type} (virou vetor)`);
        } else if (kids && (node as ChildrenMixin).children.length) {
          iodType = 'GROUP';
          this.note('approximated', `${type} (virou grupo)`);
        } else {
          this.note('skipped', type);
          return null;
        }
    }
    if (iodType === 'VECTOR' && !geometry) geometry = fig.fillGeometry ?? [];

    const id = this.id('n', node.id);
    this.exported.add(node.id);
    this.report.layers++;
    const n = makeNode(iodType, {
      id,
      parent,
      name: node.name,
      x: round(c.x - w / 2),
      y: round(c.y - h / 2),
      w: round(w),
      h: round(h),
      rotation: Math.abs(rotation) < 1e-3 ? 0 : rotation,
      visible: node.visible,
      locked: get<boolean>(fig, 'locked') ?? false,
      opacity: get<number>(fig, 'opacity') ?? 1,
      blendMode: BLEND[get<string>(fig, 'blendMode') ?? 'PASS_THROUGH'] ?? 'PASS_THROUGH',
      isMask: get<boolean>(fig, 'isMask') ?? false,
      fills: type === 'GROUP' || type === 'SLICE' ? [] : this.paints(get(fig, 'fills')),
      strokes: this.paints(get(fig, 'strokes')),
      effects: this.effects(get(fig, 'effects')),
    });
    if (flipped && iodType !== 'VECTOR' && iodType !== 'GROUP' && iodType !== 'BOOLEAN') this.note('approximated', 'Camada espelhada (perdeu o espelhamento)');
    this.nodes[id] = n;

    this.strokeProps(fig, n);
    this.layoutChild(fig, n);
    this.styleRefs(fig, n);
    this.bindings(fig, n);
    this.misc(fig, n);

    if (iodType === 'FRAME') this.frameProps(fig, n);
    if (iodType === 'SECTION') n.devReady = get<any>(fig, 'devStatus')?.type === 'READY_FOR_DEV';
    if (iodType === 'POLYGON' || iodType === 'STAR') n.pointCount = get<number>(fig, 'pointCount') ?? n.pointCount;
    if (iodType === 'STAR') n.innerRadius = get<number>(fig, 'innerRadius') ?? n.innerRadius;
    if (iodType === 'RECTANGLE' || iodType === 'FRAME') {
      const r = get<number>(fig, 'cornerRadius');
      n.cornerRadius = r ?? Math.max(fig.topLeftRadius ?? 0, fig.topRightRadius ?? 0, fig.bottomRightRadius ?? 0, fig.bottomLeftRadius ?? 0);
      if (r == null && iodType === 'FRAME' && 'topLeftRadius' in fig && new Set([fig.topLeftRadius, fig.topRightRadius, fig.bottomRightRadius, fig.bottomLeftRadius]).size > 1)
        this.note('approximated', 'Frame com cantos diferentes (usa o maior raio)');
    }
    if (iodType === 'TEXT') await this.text(fig, n);
    if (iodType === 'VECTOR' && geometry) this.vector(n, geometry, flipped ? w : null);
    if (iodType === 'LINE') {
      const cap = String(get(fig, 'strokeCap') ?? 'NONE');
      if (cap.startsWith('ARROW') || cap.startsWith('TRIANGLE') || cap === 'CIRCLE_FILLED' || cap === 'DIAMOND_FILLED') {
        n.arrowEnd = true;
        n.strokeCap = 'ROUND';
      }
      n.h = 0;
    }
    if (iodType === 'BOOLEAN') {
      n.booleanOp = (get<string>(fig, 'booleanOperation') ?? 'UNION') as IodNode['booleanOp'];
      n.booleanPath = (fig.fillGeometry ?? []).map((g: any) => g.data).join(' ');
    }

    // Components, instances and what they mirror.
    if (type === 'COMPONENT') {
      n.isComponent = true;
      this.report.components++;
      if (node.parent?.type !== 'COMPONENT_SET') n.componentProps = this.componentProps(fig);
    }
    if (type === 'COMPONENT_SET') {
      n.isComponentSet = true;
      n.componentProps = this.componentProps(fig);
    }
    if (type === 'INSTANCE') {
      const main = await (node as InstanceNode).getMainComponentAsync().catch(() => null);
      if (main) {
        this.need(main);
        const mainId = main.id;
        this.fixups.push(() => (n.componentId = this.ref(mainId)));
      }
    }
    if (node.id.startsWith('I')) {
      // "I<instance>;<layer in its component>…": the layer it mirrors drops the first step.
      const steps = node.id.slice(1).split(';');
      const src = steps.length === 2 ? steps[1] : 'I' + steps.slice(1).join(';');
      this.fixups.push(() => (n.sourceId = this.ref(src)));
    }

    if (kids || type === 'BOOLEAN_OPERATION')
      for (const child of (node as ChildrenMixin).children) {
        const cid = await this.layer(child, id, world);
        if (cid) n.children.push(cid);
      }
    // A line with no length across is a straight stroke: IOD draws that as a line.
    if (iodType === 'VECTOR' && n.points.length === 2 && !n.contours.length && !n.closed && (h < 0.01 || w < 0.01)) this.vectorToLine(n, w, h);
    return id;
  }

  private vector(n: IodNode, paths: { data: string; windingRule?: string }[], flipW: number | null) {
    const subs = paths.flatMap((p) => contoursOf(p.data, flipW));
    const bw = n.w > 1e-6 ? n.w : 0.01,
      bh = n.h > 1e-6 ? n.h : 0.01;
    const norm = (p: VPoint): VPoint => ({ x: p.x / bw, y: p.y / bh, ix: p.ix / bw, iy: p.iy / bh, ox: p.ox / bw, oy: p.oy / bh });
    const all = subs.map((s) => ({ points: s.points.map(norm), closed: s.closed }));
    if (!all.length) return;
    n.points = all[0].points;
    n.closed = all[0].closed;
    n.contours = all.slice(1);
    n.windingRule = paths.some((p) => p.windingRule === 'EVENODD') ? 'EVENODD' : 'NONZERO';
    n.strokeAlign = (n.strokeAlign as string) === 'INSIDE' && !n.closed ? 'CENTER' : n.strokeAlign;
  }

  private vectorToLine(n: IodNode, w: number, h: number) {
    const [a, b] = n.points;
    const ax = a.x * (w || 0.01),
      ay = a.y * (h || 0.01),
      bx = b.x * (w || 0.01),
      by = b.y * (h || 0.01);
    const len = Math.hypot(bx - ax, by - ay);
    const ang = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
    const cx = n.x + w / 2,
      cy = n.y + h / 2;
    Object.assign(n, { type: 'LINE', w: round(len), h: 0, x: round(cx - len / 2), y: round(cy), rotation: round(n.rotation + ang), points: [], closed: false, contours: [], fills: [] });
  }

  private strokeProps(fig: any, n: IodNode) {
    if (isMixed(fig, 'strokeWeight') || ('strokeTopWeight' in fig && (n.type === 'RECTANGLE' || n.type === 'FRAME'))) {
      const sides = [fig.strokeTopWeight ?? 0, fig.strokeRightWeight ?? 0, fig.strokeBottomWeight ?? 0, fig.strokeLeftWeight ?? 0];
      if (new Set(sides).size > 1 && (n.type === 'RECTANGLE' || n.type === 'FRAME')) n.strokeSides = sides;
      n.strokeWeight = Math.max(...sides);
    }
    const sw = get<number>(fig, 'strokeWeight');
    if (sw != null) n.strokeWeight = sw;
    const align = get<string>(fig, 'strokeAlign');
    if (align === 'INSIDE' || align === 'CENTER' || align === 'OUTSIDE') n.strokeAlign = align;
    const cap = get<string>(fig, 'strokeCap');
    if (cap === 'ROUND' || cap === 'SQUARE' || cap === 'NONE') n.strokeCap = cap;
    const join = get<string>(fig, 'strokeJoin');
    if (join === 'MITER' || join === 'BEVEL' || join === 'ROUND') n.strokeJoin = join;
    const dash = get<number[]>(fig, 'dashPattern');
    if (Array.isArray(dash) && dash.some((d) => d > 0)) n.dashPattern = dash.slice(0, 8);
  }

  /** How a layer sits in its frame: constraints, or its auto layout sizing and place. */
  private layoutChild(fig: any, n: IodNode) {
    const cons = get<any>(fig, 'constraints');
    if (cons) {
      n.constraintH = cons.horizontal;
      n.constraintV = cons.vertical;
    }
    const sh = get<string>(fig, 'layoutSizingHorizontal'),
      sv = get<string>(fig, 'layoutSizingVertical');
    if (sh === 'FIXED' || sh === 'HUG' || sh === 'FILL') n.sizingH = sh;
    if (sv === 'FIXED' || sv === 'HUG' || sv === 'FILL') n.sizingV = sv;
    n.layoutAbsolute = get<string>(fig, 'layoutPositioning') === 'ABSOLUTE';
    for (const [k, f] of [
      ['minW', 'minWidth'],
      ['maxW', 'maxWidth'],
      ['minH', 'minHeight'],
      ['maxH', 'maxHeight'],
    ] as const) {
      const v = get<number | null>(fig, f);
      n[k] = typeof v === 'number' ? v : null;
    }
    const row = get<number>(fig, 'gridRowAnchorIndex'),
      col = get<number>(fig, 'gridColumnAnchorIndex');
    if (typeof row === 'number' && row >= 0) n.gridRow = row;
    if (typeof col === 'number' && col >= 0) n.gridCol = col;
    n.gridRowSpan = get<number>(fig, 'gridRowSpan') ?? 1;
    n.gridColSpan = get<number>(fig, 'gridColumnSpan') ?? 1;
    const ah = get<string>(fig, 'gridChildHorizontalAlign'),
      av = get<string>(fig, 'gridChildVerticalAlign');
    if (ah === 'CENTER' || ah === 'MAX') n.gridAlignH = ah;
    if (av === 'CENTER' || av === 'MAX') n.gridAlignV = av;
    const sb = get<string>(fig, 'scrollBehavior');
    n.scrollBehavior = sb === 'FIXED' ? 'FIXED' : sb === 'STICKY_SCROLLS' ? 'STICKY' : 'SCROLLS';
  }

  private frameProps(fig: any, n: IodNode) {
    n.clipsContent = get<boolean>(fig, 'clipsContent') ?? true;
    const ov = get<string>(fig, 'overflowDirection');
    n.overflow = ov === 'HORIZONTAL' || ov === 'VERTICAL' || ov === 'BOTH' ? ov : 'NONE';
    n.layoutGrids = this.grids(get(fig, 'layoutGrids'), n.w, n.h);
    n.devReady = get<any>(fig, 'devStatus')?.type === 'READY_FOR_DEV';
    const mode = get<string>(fig, 'layoutMode') ?? 'NONE';
    n.layoutMode = mode === 'HORIZONTAL' || mode === 'VERTICAL' || mode === 'GRID' ? mode : 'NONE';
    n.paddingTop = get<number>(fig, 'paddingTop') ?? 0;
    n.paddingRight = get<number>(fig, 'paddingRight') ?? 0;
    n.paddingBottom = get<number>(fig, 'paddingBottom') ?? 0;
    n.paddingLeft = get<number>(fig, 'paddingLeft') ?? 0;
    n.itemSpacing = get<number>(fig, 'itemSpacing') ?? 0;
    if (n.layoutMode === 'NONE') return;
    const pa = get<string>(fig, 'primaryAxisAlignItems');
    n.spaceBetween = pa === 'SPACE_BETWEEN';
    n.primaryAlign = pa === 'CENTER' || pa === 'MAX' ? pa : 'MIN';
    const ca = get<string>(fig, 'counterAxisAlignItems');
    n.counterAlign = ca === 'CENTER' || ca === 'MAX' || ca === 'BASELINE' ? ca : 'MIN';
    n.layoutWrap = get<string>(fig, 'layoutWrap') === 'WRAP';
    n.counterSpacing = get<number | null>(fig, 'counterAxisSpacing') ?? 0;
    n.counterSpaceBetween = get<string>(fig, 'counterAxisAlignContent') === 'SPACE_BETWEEN';
    n.strokesIncluded = get<boolean>(fig, 'strokesIncludedInLayout') ?? false;
    n.reverseZ = get<boolean>(fig, 'itemReverseZIndex') ?? false;
    if (n.layoutMode === 'GRID') {
      n.itemSpacing = get<number>(fig, 'gridColumnGap') ?? 0;
      n.counterSpacing = get<number>(fig, 'gridRowGap') ?? 0;
      const tracks = (list: any, count: number): GridTrack[] => {
        const src = Array.isArray(list) ? list : [];
        return Array.from({ length: Math.max(1, count || src.length) }, (_, i) => {
          const t = src[i];
          return t?.type === 'FIXED' ? { size: 'FIXED', value: t.value ?? 100 } : t?.type === 'HUG' ? { size: 'HUG', value: 1 } : { size: 'FLEX', value: t?.value ?? 1 };
        });
      };
      n.gridColumns = tracks(get(fig, 'gridColumnSizes'), get<number>(fig, 'gridColumnCount') ?? 0);
      n.gridRows = tracks(get(fig, 'gridRowSizes'), get<number>(fig, 'gridRowCount') ?? 0);
    }
  }

  private styleRefs(fig: any, n: IodNode) {
    const take = (key: string): string => {
      const v = get<string>(fig, key);
      if (typeof v !== 'string' || !v) return '';
      this.styleIds.add(v);
      return this.id('s', v);
    };
    n.fillStyle = take('fillStyleId');
    n.strokeStyle = take('strokeStyleId');
    n.effectStyle = take('effectStyleId');
    if (n.type === 'TEXT') n.textStyle = take('textStyleId');
  }

  /** Layer properties that follow a variable, and the modes a layer picks. */
  private bindings(fig: any, n: IodNode) {
    const bv = get<any>(fig, 'boundVariables') ?? {};
    const use = (key: string, alias: any) => {
      if (!alias?.id) return;
      this.varIds.add(alias.id);
      n.varBindings[key] = this.id('v', alias.id);
    };
    const paintVar = (list: any) => (Array.isArray(list) ? list.find((p: any) => p?.boundVariables?.color)?.boundVariables.color : undefined);
    use('fill', paintVar(get(fig, 'fills')));
    use('stroke', paintVar(get(fig, 'strokes')));
    for (const k of ['width', 'height', 'itemSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'visible', 'strokeWeight', 'characters'] as const)
      use(k === 'width' ? 'w' : k === 'height' ? 'h' : k === 'characters' ? 'text' : k, bv[k]);
    use('cornerRadius', bv.topLeftRadius);
    if (!bv.strokeWeight) use('strokeWeight', bv.strokeTopWeight);
    if (Array.isArray(bv.fontSize)) use('fontSize', bv.fontSize[0]);
    const modes = get<Record<string, string>>(fig, 'explicitVariableModes') ?? {};
    for (const [col, mode] of Object.entries(modes)) n.varModes[this.id('c', col)] = this.id('m', mode);
  }

  private misc(fig: any, n: IodNode) {
    const notes = get<any[]>(fig, 'annotations');
    if (Array.isArray(notes)) n.annotation = notes.map((a) => a.label ?? a.labelMarkdown ?? '').filter(Boolean).join('\n').slice(0, 2000);
    const refs = get<Record<string, string>>(fig, 'componentPropertyReferences');
    if (refs?.visible) n.propVisible = this.id('p', refs.visible);
    if (refs?.characters && n.type === 'TEXT') n.propText = this.id('p', refs.characters);
    if (refs?.mainComponent) this.note('approximated', 'Propriedade de troca de instância (fica a instância atual)');
    const reactions = get<any[]>(fig, 'reactions');
    if (Array.isArray(reactions) && reactions.length) {
      for (const r of reactions)
        for (const a of r.actions ?? (r.action ? [r.action] : [])) {
          if (a?.type === 'NODE' && (a.navigation === 'OVERLAY' || a.navigation === 'SWAP')) this.overlayDests.add(a.destinationId);
          if (a?.type === 'SET_VARIABLE' && a.variableId) this.varIds.add(a.variableId);
        }
      this.fixups.push(() => (n.interactions = this.interactions(reactions)));
    }
  }

  private componentProps(fig: any): ComponentProp[] {
    const defs = get<Record<string, any>>(fig, 'componentPropertyDefinitions') ?? {};
    const out: ComponentProp[] = [];
    for (const [key, d] of Object.entries(defs)) {
      if (d.type === 'TEXT' || d.type === 'BOOLEAN') out.push({ id: this.id('p', key), name: key.split('#')[0], type: d.type });
      else if (d.type === 'INSTANCE_SWAP') this.note('skipped', 'Propriedade de troca de instância');
    }
    return out;
  }

  private need(main: ComponentNode) {
    const p = main.parent;
    const top = p?.type === 'COMPONENT_SET' ? p : main;
    if (!this.needed.has(top.id)) this.needed.set(top.id, top as SceneNode);
  }

  // ---- Text -------------------------------------------------------------------

  private async text(fig: TextNode, n: IodNode) {
    n.text = fig.characters.replace(/\u2028/g, '\n');
    let segs: any[] = [];
    try {
      segs = fig.getStyledTextSegments(['fontName', 'fontSize', 'fontWeight', 'fills', 'letterSpacing', 'lineHeight', 'textDecoration', 'textCase', 'listOptions'] as any);
    } catch {
      segs = [];
    }
    const lsPx = (ls: any, size: number) => (!ls ? 0 : ls.unit === 'PERCENT' ? (ls.value * size) / 100 : ls.value);
    const lineH = (lh: any, size: number) => (!lh || lh.unit === 'AUTO' ? 1.2 : lh.unit === 'PERCENT' ? lh.value / 100 : lh.value / Math.max(1, size));
    const listOf = (lo: any): RunStyle['listType'] => (lo?.type === 'ORDERED' ? 'NUMBER' : lo?.type === 'UNORDERED' ? 'BULLET' : 'NONE');
    const deco = (d: string): RunStyle['textDecoration'] => (d === 'UNDERLINE' || d === 'STRIKETHROUGH' ? d : 'NONE');
    const tcase = (c: string): RunStyle['textCase'] => (c === 'UPPER' || c === 'LOWER' || c === 'TITLE' ? c : 'ORIGINAL');
    const solidOf = (fills: any) => {
      const vis = Array.isArray(fills) ? fills.filter((f: any) => f.visible !== false) : [];
      return vis.length === 1 && vis[0].type === 'SOLID' ? { color: hex(vis[0].color), opacity: vis[0].opacity ?? 1 } : null;
    };
    const styleOf = (s: any): RunStyle => {
      const solid = solidOf(s.fills);
      return {
        fontFamily: s.fontName.family,
        fontSize: s.fontSize,
        fontWeight: s.fontWeight ?? weightOf(s.fontName.style),
        italic: isItalic(s.fontName.style),
        letterSpacing: round(lsPx(s.letterSpacing, s.fontSize)),
        textDecoration: deco(s.textDecoration),
        textCase: tcase(s.textCase),
        color: solid?.color ?? '',
        colorOpacity: solid?.opacity ?? 1,
        listType: listOf(s.listOptions),
      };
    };
    if (segs.length) {
      const base = styleOf(segs[0]);
      Object.assign(n, {
        fontFamily: base.fontFamily,
        fontSize: base.fontSize,
        fontWeight: base.fontWeight,
        italic: base.italic,
        letterSpacing: base.letterSpacing,
        textDecoration: base.textDecoration,
        textCase: base.textCase,
        listType: base.listType,
        lineHeight: round(lineH(segs[0].lineHeight, base.fontSize)),
        fills: this.paints(segs[0].fills),
      });
      if (new Set(segs.map((s) => JSON.stringify(s.lineHeight))).size > 1) this.note('approximated', 'Texto com várias alturas de linha (usa a primeira)');
      const runs: TextRun[] = [];
      for (const s of segs.slice(1)) {
        const st = styleOf(s);
        const diff: Partial<RunStyle> = {};
        for (const k of Object.keys(st) as (keyof RunStyle)[]) if (st[k] !== base[k] && !(k === 'color' && !st.color)) Object.assign(diff, { [k]: st[k] });
        if (diff.color !== undefined || diff.colorOpacity !== undefined) Object.assign(diff, { color: st.color, colorOpacity: st.colorOpacity });
        if (Object.keys(diff).length) runs.push({ start: s.start, end: s.end, style: diff });
      }
      n.runs = runs;
    }
    const al = get<string>(fig, 'textAlignHorizontal');
    n.textAlign = al === 'CENTER' || al === 'RIGHT' || al === 'JUSTIFIED' ? al : 'LEFT';
    const av = get<string>(fig, 'textAlignVertical');
    n.textAlignVertical = av === 'CENTER' || av === 'BOTTOM' ? av : 'TOP';
    const ar = get<string>(fig, 'textAutoResize');
    n.textAutoResize = ar === 'WIDTH_AND_HEIGHT' || ar === 'HEIGHT' ? ar : 'NONE';
    n.textTruncate = ar === 'TRUNCATE' || get<string>(fig, 'textTruncation') === 'ENDING';
    n.maxLines = get<number | null>(fig, 'maxLines') ?? 0;
    n.paragraphSpacing = get<number>(fig, 'paragraphSpacing') ?? 0;
    // Outside auto layout a text's sizing follows how it resizes.
    if (n.textAutoResize === 'WIDTH_AND_HEIGHT') n.sizingH = n.sizingV = 'HUG';
    else if (n.textAutoResize === 'HEIGHT') {
      if (n.sizingH === 'HUG') n.sizingH = 'FIXED';
      n.sizingV = 'HUG';
    } else {
      if (n.sizingH === 'HUG') n.sizingH = 'FIXED';
      if (n.sizingV === 'HUG') n.sizingV = 'FIXED';
    }
  }

  // ---- Prototype ----------------------------------------------------------------

  private action(a: any): ProtoAction | null {
    if (!a) return null;
    if (a.type === 'BACK') return makeAction({ action: 'BACK' });
    if (a.type === 'CLOSE') return makeAction({ action: 'CLOSE' });
    if (a.type === 'URL') return /^(https?:|mailto:)/i.test(a.url ?? '') ? makeAction({ action: 'URL', url: a.url }) : null;
    if (a.type === 'SET_VARIABLE_MODE') {
      if (!a.variableCollectionId || !a.variableModeId) return null;
      return makeAction({ action: 'SET_MODE', collection: this.id('c', a.variableCollectionId), mode: this.id('m', a.variableModeId) });
    }
    if (a.type === 'SET_VARIABLE') {
      if (!a.variableId) return null;
      this.varIds.add(a.variableId);
      const v = a.variableValue;
      let expr = '';
      if (v?.type === 'VARIABLE_ALIAS' && v.value?.id) expr = `{${this.varNames.get(v.value.id) ?? ''}}`;
      else if (typeof v?.value === 'string') expr = JSON.stringify(v.value);
      else if (typeof v?.value === 'number' || typeof v?.value === 'boolean') expr = String(v.value);
      else {
        this.note('skipped', 'Ação "definir variável" com expressão');
        return null;
      }
      return makeAction({ action: 'SET_VARIABLE', variable: this.id('v', a.variableId), expr });
    }
    if (a.type === 'CONDITIONAL') {
      this.note('skipped', 'Ação condicional');
      return null;
    }
    if (a.type !== 'NODE') return null;
    const dest = this.ref(a.destinationId);
    if (!dest) return null;
    const NAV: Record<string, ProtoAction['action']> = { NAVIGATE: 'NAVIGATE', SWAP: 'SWAP_OVERLAY', OVERLAY: 'OVERLAY', SCROLL_TO: 'SCROLL', CHANGE_TO: 'CHANGE_TO' };
    const TRANS: Record<string, ProtoAction['transition']> = {
      DISSOLVE: 'DISSOLVE',
      SMART_ANIMATE: 'SMART',
      SCROLL_ANIMATE: 'SMART',
      MOVE_IN: 'MOVE_IN',
      MOVE_OUT: 'MOVE_OUT',
      PUSH: 'PUSH',
      SLIDE_IN: 'SLIDE_IN',
      SLIDE_OUT: 'SLIDE_OUT',
    };
    const EASE: Record<string, ProtoAction['easing']> = {
      LINEAR: 'LINEAR',
      EASE_IN: 'EASE_IN',
      EASE_OUT: 'EASE_OUT',
      EASE_IN_AND_OUT: 'EASE_IN_OUT',
      EASE_IN_BACK: 'EASE_IN_BACK',
      EASE_OUT_BACK: 'EASE_OUT_BACK',
      EASE_IN_AND_OUT_BACK: 'EASE_IN_OUT_BACK',
      GENTLE: 'GENTLE',
      QUICK: 'QUICK',
      BOUNCY: 'BOUNCY',
      SLOW: 'SLOW',
      CUSTOM_CUBIC_BEZIER: 'CUSTOM',
      CUSTOM_SPRING: 'GENTLE',
    };
    const t = a.transition;
    const out = makeAction({ action: NAV[a.navigation] ?? 'NAVIGATE', dest });
    if (t) {
      out.transition = TRANS[t.type] ?? 'DISSOLVE';
      if (t.direction) out.direction = t.direction;
      out.duration = Math.round((t.duration ?? 0.3) * 1000);
      out.easing = EASE[t.easing?.type] ?? 'EASE_OUT';
      const bz = t.easing?.easingFunctionCubicBezier;
      if (bz) out.bezier = [bz.x1, bz.y1, bz.x2, bz.y2];
    }
    const o = this.overlays.get(a.destinationId);
    if (o && (out.action === 'OVERLAY' || out.action === 'SWAP_OVERLAY')) Object.assign(out, o);
    return out;
  }

  /** Variable names by Figma id (for "set variable" expressions) and overlay settings of destination frames. */
  varNames = new Map<string, string>();
  overlays = new Map<string, Partial<ProtoAction>>();

  private interactions(reactions: any[]): Interaction[] {
    const out: Interaction[] = [];
    for (const r of reactions) {
      const trig = r.trigger;
      if (!trig) continue;
      const TRIG: Record<string, Interaction['trigger']> = {
        ON_CLICK: 'CLICK',
        ON_HOVER: 'HOVER',
        ON_PRESS: 'PRESS',
        ON_DRAG: 'DRAG',
        AFTER_TIMEOUT: 'DELAY',
        MOUSE_ENTER: 'MOUSE_ENTER',
        MOUSE_LEAVE: 'MOUSE_LEAVE',
        MOUSE_UP: 'MOUSE_UP',
        MOUSE_DOWN: 'MOUSE_DOWN',
        ON_KEY_DOWN: 'KEY',
      };
      const trigger = TRIG[trig.type];
      if (!trigger) {
        this.note('skipped', `Gatilho ${trig.type}`);
        continue;
      }
      const actions = (r.actions ?? (r.action ? [r.action] : [])).map((a: any) => this.action(a)).filter((a: ProtoAction | null): a is ProtoAction => !!a);
      if (!actions.length) continue;
      let key = '';
      if (trigger === 'KEY') {
        const codes: number[] = trig.keyCodes ?? [];
        const mods = codes.filter((c) => MODIFIERS[c]).map((c) => MODIFIERS[c]);
        const main = codes.find((c) => !MODIFIERS[c]);
        const name = main == null ? '' : KEY_NAMES[main] ?? (main >= 48 && main <= 90 ? String.fromCharCode(main) : '');
        if (!name) continue;
        key = [...mods, name].join('+');
      }
      out.push({ id: 'i' + (++this.seq).toString(36), trigger, delay: trigger === 'DELAY' ? Math.round((trig.timeout ?? 0.8) * 1000) : 800, key, actions });
    }
    return out;
  }

  // ---- Document -----------------------------------------------------------------

  async page(page: PageNode, root: string, only?: readonly SceneNode[]): Promise<IodNode> {
    if ((page as any).loadAsync) await (page as any).loadAsync();
    const id = this.id('n', page.id);
    this.exported.add(page.id);
    const p = makeNode('PAGE', { id, parent: root, name: page.name, fills: this.paints(page.backgrounds) });
    if (!p.fills.length) p.fills = [{ type: 'SOLID', color: '#f5f5f5', opacity: 1, visible: true }];
    this.nodes[id] = p;
    this.report.pages++;
    for (const child of only ?? page.children) {
      const cid = await this.layer(child, id, ID);
      if (cid) p.children.push(cid);
    }
    const flows = get<any[]>(page, 'flowStartingPoints') ?? [];
    this.fixups.push(() => {
      p.flows = flows.map((f, i) => ({ id: this.id('flow', `${page.id}:${i}`), name: f.name || `Fluxo ${i + 1}`, start: this.ref(f.nodeId) })).filter((f) => f.start);
    });
    return p;
  }

  /** Main components that instances use but that were not exported (another page, or a library) go on a page of their own. */
  async neededComponents(root: string): Promise<IodNode | null> {
    let page: IodNode | null = null;
    let y = 0;
    for (;;) {
      const missing = [...this.needed.values()].filter((c) => !this.exported.has(c.id));
      if (!missing.length) return page;
      if (!page) {
        const id = this.id('n', 'iod:components');
        page = makeNode('PAGE', { id, parent: root, name: 'Componentes usados', fills: [{ type: 'SOLID', color: '#f5f5f5', opacity: 1, visible: true }] });
        this.nodes[id] = page;
        this.report.pages++;
      }
      for (const c of missing) {
        // Placed one under another, wherever they were in Figma.
        const cid = await this.layer(c, page.id, (c as any).parent?.absoluteTransform ?? ID);
        if (!cid) {
          this.exported.add(c.id);
          continue;
        }
        const n = this.nodes[cid];
        n.x = 0;
        n.y = y;
        n.rotation = 0;
        y += n.h + 100;
        page.children.push(cid);
      }
    }
  }

  async styles(): Promise<Style[]> {
    const local = [...(await figma.getLocalPaintStylesAsync()), ...(await figma.getLocalTextStylesAsync()), ...(await figma.getLocalEffectStylesAsync())];
    const all = new Map<string, BaseStyle>(local.map((s) => [s.id, s]));
    for (const sid of this.styleIds)
      if (!all.has(sid)) {
        const s = await figma.getStyleByIdAsync(sid).catch(() => null);
        if (s) all.set(sid, s);
      }
    const out: Style[] = [];
    for (const s of all.values()) {
      const base = { id: this.id('s', s.id), name: s.name, paints: [] as Paint[], font: { fontFamily: 'Inter', fontSize: 16, fontWeight: 400, lineHeight: 1.25 }, effects: [] as Effect[], lib: '' };
      if (s.type === 'PAINT') out.push({ ...base, type: 'PAINT', paints: this.paints((s as PaintStyle).paints) });
      else if (s.type === 'TEXT') {
        const t = s as TextStyle;
        const lh: any = t.lineHeight;
        out.push({
          ...base,
          type: 'TEXT',
          font: {
            fontFamily: t.fontName.family,
            fontSize: t.fontSize,
            fontWeight: weightOf(t.fontName.style),
            lineHeight: round(!lh || lh.unit === 'AUTO' ? 1.2 : lh.unit === 'PERCENT' ? lh.value / 100 : lh.value / Math.max(1, t.fontSize)),
          },
        });
      } else if (s.type === 'EFFECT') out.push({ ...base, type: 'EFFECT', effects: this.effects((s as EffectStyle).effects) });
      else this.note('skipped', 'Estilo de grade');
    }
    this.report.styles = out.length;
    return out;
  }

  async variables(): Promise<VarCollection[]> {
    const api = (figma as any).variables;
    if (!api) return [];
    const cols = new Map<string, any>();
    for (const c of await api.getLocalVariableCollectionsAsync()) cols.set(c.id, c);
    for (const vid of this.varIds) {
      const v = await api.getVariableByIdAsync(vid).catch(() => null);
      if (v && !cols.has(v.variableCollectionId)) {
        const c = await api.getVariableCollectionByIdAsync(v.variableCollectionId).catch(() => null);
        if (c) cols.set(c.id, c);
      }
    }
    const out: VarCollection[] = [];
    for (const c of cols.values()) {
      const modes = c.modes.map((m: any) => ({ id: this.id('m', m.modeId), name: m.name }));
      const variables = [];
      for (const vid of c.variableIds) {
        const v = await api.getVariableByIdAsync(vid).catch(() => null);
        if (!v) continue;
        this.varNames.set(v.id, v.name);
        const type = v.resolvedType === 'FLOAT' ? 'NUMBER' : v.resolvedType;
        if (!['COLOR', 'NUMBER', 'STRING', 'BOOLEAN'].includes(type)) continue;
        const values: Record<string, VarValue> = {};
        for (const [mode, val] of Object.entries<any>(v.valuesByMode)) {
          const m = this.id('m', mode);
          if (val && typeof val === 'object' && val.type === 'VARIABLE_ALIAS') values[m] = { alias: this.id('v', val.id) };
          else if (type === 'COLOR' && val && typeof val === 'object') values[m] = hex(val);
          else values[m] = val;
        }
        variables.push({ id: this.id('v', v.id), name: v.name, type, values });
        this.report.variables++;
      }
      out.push({ id: this.id('c', c.id), name: c.name, modes, variables, lib: '' });
    }
    return out;
  }

  /** Overlay settings live on the destination frame in Figma, on the action in IOD. */
  private async loadOverlay(destId: string) {
    if (this.overlays.has(destId)) return;
    const d: any = await figma.getNodeByIdAsync(destId).catch(() => null);
    if (!d) return;
    const pos = get<string>(d, 'overlayPositionType');
    this.overlays.set(destId, {
      overlayPosition: pos === 'TOP_CENTER' ? 'TOP' : pos === 'BOTTOM_CENTER' ? 'BOTTOM' : 'CENTER',
      overlayDim: get<any>(d, 'overlayBackground')?.type === 'SOLID_COLOR',
      overlayCloseOutside: get<string>(d, 'overlayBackgroundInteraction') === 'CLOSE_ON_CLICK_OUTSIDE',
    });
  }

  async images_() {
    let i = 0;
    for (const hash of this.imageHashes) {
      this.progress(`Copiando imagens… ${++i}/${this.imageHashes.size}`);
      const img = figma.getImageByHash(hash);
      const bytes = img ? await img.getBytesAsync().catch(() => null) : null;
      const mime = bytes && mimeOf(bytes);
      if (!bytes || !mime) {
        this.note('skipped', 'Imagem em formato não suportado');
        continue;
      }
      this.images[hash] = `data:${mime};base64,${figma.base64Encode(bytes)}`;
      this.report.images++;
    }
  }

  async finish(): Promise<void> {
    // Destination frames' overlay settings, needed by the actions' fixups.
    for (const d of this.overlayDests) await this.loadOverlay(d);
    for (const f of this.fixups) f();
  }
}

/** Build the IOD file for the open Figma file: all pages, the current page, or the selection. */
export async function exportToIod(scope: Scope, progress: Progress = () => {}): Promise<ExportResult> {
  const ex = new Exporter(progress);
  // IOD tells files apart by their root id, so each export gets its own.
  const root = makeNode('DOCUMENT', { id: 'fig-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), name: figma.root.name });
  ex.nodes[root.id] = root;
  progress('Lendo páginas…');
  if (scope === 'file') {
    for (const page of figma.root.children) root.children.push((await ex.page(page, root.id)).id);
  } else if (scope === 'page') {
    root.children.push((await ex.page(figma.currentPage, root.id)).id);
  } else {
    const sel = figma.currentPage.selection;
    if (!sel.length) throw new Error('Selecione pelo menos uma camada.');
    root.children.push((await ex.page(figma.currentPage, root.id, sel)).id);
  }
  progress('Trazendo componentes usados…');
  const comps = await ex.neededComponents(root.id);
  if (comps) root.children.push(comps.id);
  progress('Lendo estilos e variáveis…');
  root.variables = await ex.variables();
  root.styles = await ex.styles();
  await ex.images_();
  progress('Ligando protótipo e instâncias…');
  await ex.finish();
  const doc: IodDocument = { root: root.id, nodes: ex.nodes, images: ex.images };
  const json = JSON.stringify({ format: 'iod', version: 1, savedAt: new Date().toISOString(), source: 'figma', document: doc });
  const base = scope === 'file' ? figma.root.name : `${figma.root.name} — ${figma.currentPage.name}`;
  return { name: base.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Figma', json, report: ex.report };
}
