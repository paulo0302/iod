// IOD document model: a tree of nodes. DOCUMENT → PAGE → layers.
// Every layer stores its box (x, y, w, h) relative to its parent and a
// rotation in degrees (clockwise) around the box centre.

export type NodeType =
  | 'DOCUMENT'
  | 'PAGE'
  | 'FRAME'
  | 'SECTION'
  | 'SLICE'
  | 'GROUP'
  | 'RECTANGLE'
  | 'ELLIPSE'
  | 'LINE'
  | 'POLYGON'
  | 'STAR'
  | 'VECTOR'
  | 'BOOLEAN'
  | 'TEXT';

/** How a boolean layer combines its children (the first one is the base). */
export type BooleanOp = 'UNION' | 'SUBTRACT' | 'INTERSECT' | 'EXCLUDE';

/** Another closed or open subpath of a VECTOR (normalized like IodNode.points). */
export interface VContour {
  points: VPoint[];
  closed: boolean;
}

export type ShapeTool = 'RECTANGLE' | 'ELLIPSE' | 'LINE' | 'ARROW' | 'POLYGON' | 'STAR';

export type ImageScaleMode = 'FILL' | 'FIT';
export type PaintType = 'SOLID' | 'GRADIENT_LINEAR' | 'GRADIENT_RADIAL' | 'IMAGE';
export const isGradient = (p: Paint) => p.type === 'GRADIENT_LINEAR' || p.type === 'GRADIENT_RADIAL';

export interface ColorStop {
  pos: number; // 0..1 along the gradient
  color: string; // #rrggbb
  opacity: number; // 0..1
}

/**
 * A paint: solid colour, gradient, or image (whose bytes live once in
 * IodDocument.images). Gradient handles are normalized to the node box:
 * linear runs from (x1, y1) to (x2, y2); radial is centred on (x1, y1) and
 * reaches (x2, y2), so it stretches with the box into an ellipse.
 */
export interface Paint {
  type: PaintType;
  color: string; // #rrggbb (SOLID; the swatch shown for the other types)
  opacity: number; // 0..1, multiplies every stop
  visible: boolean;
  imageRef?: string; // IMAGE: key into IodDocument.images
  scaleMode?: ImageScaleMode; // IMAGE
  stops?: ColorStop[]; // GRADIENT_*: sorted by pos, at least two
  handles?: [number, number, number, number]; // GRADIENT_*: x1, y1, x2, y2
}

export type EffectType = 'DROP_SHADOW' | 'INNER_SHADOW' | 'LAYER_BLUR' | 'BACKGROUND_BLUR';
export const isShadow = (e: Effect) => e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW';

/** A shadow or blur. Offsets are in page axes; blur is the CSS blur radius (2σ). */
export interface Effect {
  type: EffectType;
  visible: boolean;
  color: string; // shadows
  opacity: number; // shadows
  x: number;
  y: number;
  blur: number;
  spread: number; // shadows
}

/**
 * One anchor of a vector path with its in/out Bézier handles, stored
 * normalized to the node box (0..1) so resizing the box scales the path.
 * A handle equal to its anchor means a sharp corner on that side.
 */
export interface VPoint {
  x: number;
  y: number;
  ix: number;
  iy: number;
  ox: number;
  oy: number;
}

export type StrokeAlign = 'INSIDE' | 'CENTER' | 'OUTSIDE';
/** How open stroke ends look. */
export type StrokeCap = 'NONE' | 'ROUND' | 'SQUARE';
/** How stroke corners look. */
export type StrokeJoin = 'MITER' | 'BEVEL' | 'ROUND';
export const STROKE_CAPS: StrokeCap[] = ['NONE', 'ROUND', 'SQUARE'];
export const STROKE_JOINS: StrokeJoin[] = ['MITER', 'BEVEL', 'ROUND'];

/**
 * How a layer mixes with what is below it. PASS_THROUGH (the default) lets a
 * group's children blend with the layers below the group; NORMAL keeps them
 * inside it.
 */
export type BlendMode =
  | 'PASS_THROUGH'
  | 'NORMAL'
  | 'DARKEN'
  | 'MULTIPLY'
  | 'COLOR_BURN'
  | 'LIGHTEN'
  | 'SCREEN'
  | 'COLOR_DODGE'
  | 'PLUS_LIGHTER'
  | 'OVERLAY'
  | 'SOFT_LIGHT'
  | 'HARD_LIGHT'
  | 'DIFFERENCE'
  | 'EXCLUSION'
  | 'HUE'
  | 'SATURATION'
  | 'COLOR'
  | 'LUMINOSITY';
/** Blend modes in menu order, with their CSS mix-blend-mode (also the canvas composite operation, except PLUS_LIGHTER). */
export const BLEND_CSS: Record<BlendMode, string> = {
  PASS_THROUGH: 'normal',
  NORMAL: 'normal',
  DARKEN: 'darken',
  MULTIPLY: 'multiply',
  COLOR_BURN: 'color-burn',
  LIGHTEN: 'lighten',
  SCREEN: 'screen',
  COLOR_DODGE: 'color-dodge',
  PLUS_LIGHTER: 'plus-lighter',
  OVERLAY: 'overlay',
  SOFT_LIGHT: 'soft-light',
  HARD_LIGHT: 'hard-light',
  DIFFERENCE: 'difference',
  EXCLUSION: 'exclusion',
  HUE: 'hue',
  SATURATION: 'saturation',
  COLOR: 'color',
  LUMINOSITY: 'luminosity',
};
export const BLEND_MODES = Object.keys(BLEND_CSS) as BlendMode[];

/**
 * A layout grid drawn over a frame while editing: columns, rows, or a square
 * grid. Columns and rows either stretch between the margins (`offset`) or have
 * a fixed `size` placed at the start, centre or end.
 */
export interface LayoutGrid {
  pattern: 'COLUMNS' | 'ROWS' | 'GRID';
  visible: boolean;
  color: string;
  opacity: number;
  /** GRID: the cell size; COLUMNS / ROWS when not stretched: each band's size. */
  size: number;
  count: number;
  gutter: number;
  /** Margin (stretch) or offset from the aligned edge. */
  offset: number;
  align: 'STRETCH' | 'MIN' | 'CENTER' | 'MAX';
}
const GRID_PATTERNS: LayoutGrid['pattern'][] = ['COLUMNS', 'ROWS', 'GRID'];
const GRID_ALIGNS: LayoutGrid['align'][] = ['STRETCH', 'MIN', 'CENTER', 'MAX'];
export const MAX_GRIDS = 20;

export function defaultGrid(pattern: LayoutGrid['pattern']): LayoutGrid {
  return pattern === 'GRID'
    ? { pattern, visible: true, color: '#ff0000', opacity: 0.1, size: 10, count: 5, gutter: 20, offset: 0, align: 'STRETCH' }
    : { pattern, visible: true, color: '#ff0000', opacity: 0.1, size: 64, count: 5, gutter: 20, offset: 0, align: 'STRETCH' };
}

/** Where each column (or row) of a grid lies along a length: start and size. */
export function gridBands(len: number, g: LayoutGrid): { start: number; size: number }[] {
  const count = Math.max(1, g.count);
  const out: { start: number; size: number }[] = [];
  let size = g.size;
  let start = g.offset;
  if (g.align === 'STRETCH') size = (len - 2 * g.offset - g.gutter * (count - 1)) / count;
  else {
    const total = count * g.size + (count - 1) * g.gutter;
    if (g.align === 'MAX') start = len - g.offset - total;
    else if (g.align === 'CENTER') start = (len - total) / 2 + g.offset;
  }
  if (size <= 0) return out;
  for (let i = 0; i < count; i++) out.push({ start: start + i * (size + g.gutter), size });
  return out;
}

function parseGrid(x: unknown): LayoutGrid | null {
  const o = x as LayoutGrid;
  if (!o || typeof o !== 'object' || !GRID_PATTERNS.includes(o.pattern)) return null;
  const d = defaultGrid(o.pattern);
  const len = (v: unknown, def: number, min: number) => Math.min(1e4, Math.max(min, num(v, def)));
  return {
    pattern: o.pattern,
    visible: o.visible !== false,
    color: HEX.test(o.color) ? o.color : d.color,
    opacity: unit(o.opacity, d.opacity),
    size: len(o.size, d.size, 1),
    count: Math.round(len(o.count, d.count, 1)),
    gutter: len(o.gutter, d.gutter, 0),
    offset: len(o.offset, d.offset, -1e4),
    align: GRID_ALIGNS.includes(o.align) ? o.align : 'STRETCH',
  };
}

/** Auto layout (frames): children flow in a row or column. */
export type LayoutMode = 'NONE' | 'HORIZONTAL' | 'VERTICAL';
export type LayoutAlign = 'MIN' | 'CENTER' | 'MAX';
/** How a layer's width or height is decided: as set, from its content, or from its auto layout parent. */
export type Sizing = 'FIXED' | 'HUG' | 'FILL';
/** How a child follows when its (non auto layout) frame is resized. */
export type Constraint = 'MIN' | 'MAX' | 'CENTER' | 'STRETCH' | 'SCALE';
export type TextAlign = 'LEFT' | 'CENTER' | 'RIGHT';
export type TextAutoResize = 'WIDTH_AND_HEIGHT' | 'HEIGHT';

export interface IodNode {
  id: string;
  type: NodeType;
  name: string;
  parent: string | null;
  children: string[];
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  visible: boolean;
  locked: boolean;
  opacity: number;
  fills: Paint[];
  strokes: Paint[];
  strokeWeight: number;
  strokeAlign: StrokeAlign;
  strokeCap: StrokeCap;
  strokeJoin: StrokeJoin;
  /** Dash and gap lengths, repeated along the stroke ([] for a solid stroke). */
  dashPattern: number[];
  /** RECTANGLE / FRAME: top, right, bottom, left stroke weights ([] when every side uses strokeWeight). */
  strokeSides: number[];
  cornerRadius: number;
  clipsContent: boolean;
  effects: Effect[];
  blendMode: BlendMode;
  /** Masks the layers above it in the same parent (and is not drawn itself). */
  isMask: boolean;
  /** FRAME: layout grids shown while editing. */
  layoutGrids: LayoutGrid[];
  // Auto layout (FRAME)
  layoutMode: LayoutMode;
  itemSpacing: number;
  /** Space-between distribution on the main axis (spacing "Auto"). */
  spaceBetween: boolean;
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  primaryAlign: LayoutAlign;
  counterAlign: LayoutAlign;
  // Any layer
  sizingH: Sizing;
  sizingV: Sizing;
  /** Inside an auto layout frame: placed freely, outside the flow. */
  layoutAbsolute: boolean;
  constraintH: Constraint;
  constraintV: Constraint;
  // POLYGON / STAR
  pointCount: number;
  innerRadius: number; // STAR, 0..1
  // LINE
  arrowEnd: boolean;
  // VECTOR
  points: VPoint[];
  closed: boolean;
  /** VECTOR: more subpaths after the first (holes, flattened shapes). */
  contours: VContour[];
  // BOOLEAN
  booleanOp: BooleanOp;
  /** BOOLEAN: the combined outline in local units, kept current by the editor. */
  booleanPath: string;
  // TEXT
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number; // multiple of font size
  textAlign: TextAlign;
  textAutoResize: TextAutoResize;
  // Components (FRAME)
  /** A main component: its instances mirror it. */
  isComponent: boolean;
  /** An instance: the main component it shows ('' when not an instance). */
  componentId: string;
  /** Inside an instance: the layer this one mirrors in the definition above it. */
  sourceId: string;
  /** A component set: a frame holding the variants (main components) of one component. */
  isComponentSet: boolean;
  /** Text and boolean properties of a main component (or of a set, shared by its variants). */
  componentProps: ComponentProp[];
  /** Inside a main component: the text property this text layer shows ('' when none). */
  propText: string;
  /** Inside a main component: the boolean property that shows or hides this layer ('' when none). */
  propVisible: string;
  /** DOCUMENT: the file's local styles. */
  styles: Style[];
  /** Styles a layer follows ('' when none): its fills, strokes, font and effects copy the style's values. */
  fillStyle: string;
  strokeStyle: string;
  textStyle: string;
  effectStyle: string;
  /** DOCUMENT: the file's variable collections. */
  variables: VarCollection[];
  /** Properties that follow a variable: property key (see editor/variables BINDABLE) → variable id. */
  varBindings: Record<string, string>;
  /** Modes this layer (and everything inside it) uses: collection id → mode id. */
  varModes: Record<string, string>;
  /** Prototype: what happens when the viewer interacts with this layer. */
  interactions: Interaction[];
  /** PAGE: prototype flows, each starting at a frame on the page. */
  flows: Flow[];
  /** PAGE: comment threads pinned on the page. */
  comments: CommentThread[];
  /** FRAME on a board, or SECTION: marked ready for development. */
  devReady: boolean;
  /** A note for developers pinned to this layer ('' when none). */
  annotation: string;
  /** PAGE: distances kept between pairs of layers. */
  measures: Measure[];
}

/** A distance kept on the page between two layers (or a layer and what contains it). */
export interface Measure {
  id: string;
  a: string;
  b: string;
}
export const MAX_ANNOTATION = 2000;
export const MAX_MEASURES = 500;

export type TriggerType = 'CLICK' | 'HOVER' | 'PRESS' | 'DELAY';
export type ActionType = 'NAVIGATE' | 'BACK' | 'OVERLAY' | 'CLOSE' | 'SCROLL' | 'URL';
export type TransitionType = 'INSTANT' | 'DISSOLVE' | 'MOVE_IN' | 'MOVE_OUT' | 'PUSH' | 'SLIDE_IN' | 'SLIDE_OUT' | 'SMART';
export type Direction = 'LEFT' | 'RIGHT' | 'UP' | 'DOWN';
export type Easing = 'LINEAR' | 'EASE_IN' | 'EASE_OUT' | 'EASE_IN_OUT';
export type OverlayPosition = 'CENTER' | 'TOP' | 'BOTTOM';
/** One prototype interaction: a trigger on a layer and the action it runs. */
export interface Interaction {
  id: string;
  trigger: TriggerType;
  /** DELAY: milliseconds before the action runs. */
  delay: number;
  action: ActionType;
  /** NAVIGATE / OVERLAY: a frame on the page; SCROLL: a layer in the same screen. */
  dest: string;
  url: string;
  transition: TransitionType;
  direction: Direction;
  /** Milliseconds. */
  duration: number;
  easing: Easing;
  overlayPosition: OverlayPosition;
  /** OVERLAY: a click outside closes it. */
  overlayCloseOutside: boolean;
  /** OVERLAY: dim what is behind it. */
  overlayDim: boolean;
}
export interface Flow {
  id: string;
  name: string;
  /** The frame the flow starts at. */
  start: string;
}
export const TRIGGERS: TriggerType[] = ['CLICK', 'HOVER', 'PRESS', 'DELAY'];
export const ACTIONS: ActionType[] = ['NAVIGATE', 'BACK', 'OVERLAY', 'CLOSE', 'SCROLL', 'URL'];
export const TRANSITIONS: TransitionType[] = ['INSTANT', 'DISSOLVE', 'SMART', 'MOVE_IN', 'MOVE_OUT', 'PUSH', 'SLIDE_IN', 'SLIDE_OUT'];
const DIRECTIONS: Direction[] = ['LEFT', 'RIGHT', 'UP', 'DOWN'];
const EASINGS: Easing[] = ['LINEAR', 'EASE_IN', 'EASE_OUT', 'EASE_IN_OUT'];
const OVERLAY_POSITIONS: OverlayPosition[] = ['CENTER', 'TOP', 'BOTTOM'];

export function makeInteraction(props: Partial<Interaction> = {}): Interaction {
  return {
    id: newId(),
    trigger: 'CLICK',
    delay: 800,
    action: 'NAVIGATE',
    dest: '',
    url: '',
    transition: 'INSTANT',
    direction: 'LEFT',
    duration: 300,
    easing: 'EASE_OUT',
    overlayPosition: 'CENTER',
    overlayCloseOutside: true,
    overlayDim: true,
    ...props,
  };
}

function parseInteraction(x: unknown): Interaction | null {
  const o = x as Interaction;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string') return null;
  const pick = <T,>(v: unknown, list: T[], d: T) => (list.includes(v as T) ? (v as T) : d);
  const ms = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(60000, Math.max(0, v))) : d);
  const url = typeof o.url === 'string' && /^(https?:|mailto:)/i.test(o.url.trim()) ? o.url.trim().slice(0, 2000) : '';
  return {
    id: o.id.slice(0, 64),
    trigger: pick(o.trigger, TRIGGERS, 'CLICK'),
    delay: ms(o.delay, 800),
    action: pick(o.action, ACTIONS, 'NAVIGATE'),
    dest: ref(o.dest),
    url,
    transition: pick(o.transition, TRANSITIONS, 'INSTANT'),
    direction: pick(o.direction, DIRECTIONS, 'LEFT'),
    duration: ms(o.duration, 300),
    easing: pick(o.easing, EASINGS, 'EASE_OUT'),
    overlayPosition: pick(o.overlayPosition, OVERLAY_POSITIONS, 'CENTER'),
    overlayCloseOutside: o.overlayCloseOutside !== false,
    overlayDim: o.overlayDim !== false,
  };
}

function parseFlow(x: unknown): Flow | null {
  const o = x as Flow;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || typeof o.name !== 'string' || typeof o.start !== 'string') return null;
  return { id: o.id.slice(0, 64), name: o.name.slice(0, 100), start: o.start.slice(0, 64) };
}

/** One message in a comment thread. */
export interface CommentMessage {
  id: string;
  author: string;
  text: string;
  /** Epoch milliseconds. */
  at: number;
  /** When the text was last changed, if it was. */
  edited?: number;
}
/**
 * A comment pinned on a page. It follows the layer it was placed on (node, at
 * dx, dy in that layer's own space); x, y on the page is where it was last
 * placed, used when the layer is gone.
 */
export interface CommentThread {
  id: string;
  x: number;
  y: number;
  node: string;
  dx: number;
  dy: number;
  resolved: boolean;
  messages: CommentMessage[];
}
export const MAX_THREADS = 1000;
export const MAX_MESSAGES = 500;
export const MAX_COMMENT = 5000;
export const MAX_AUTHOR = 60;

function parseMessage(x: unknown): CommentMessage | null {
  const o = x as CommentMessage;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || typeof o.text !== 'string' || !o.text.trim()) return null;
  return {
    id: o.id.slice(0, 64),
    author: typeof o.author === 'string' && o.author.trim() ? o.author.slice(0, MAX_AUTHOR) : 'Anônimo',
    text: o.text.slice(0, MAX_COMMENT),
    at: num(o.at, 0),
    ...(typeof o.edited === 'number' && Number.isFinite(o.edited) ? { edited: o.edited } : {}),
  };
}

function parseThread(x: unknown): CommentThread | null {
  const o = x as CommentThread;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || !Array.isArray(o.messages)) return null;
  const messages = o.messages.map(parseMessage).filter((m): m is CommentMessage => !!m).slice(0, MAX_MESSAGES);
  if (!messages.length) return null;
  return {
    id: o.id.slice(0, 64),
    x: num(o.x, 0),
    y: num(o.y, 0),
    node: typeof o.node === 'string' ? o.node.slice(0, 64) : '',
    dx: num(o.dx, 0),
    dy: num(o.dy, 0),
    resolved: o.resolved === true,
    messages,
  };
}

export type VarType = 'COLOR' | 'NUMBER' | 'STRING' | 'BOOLEAN';
/** A variable's value in one mode: a literal, or another variable of the same type. */
export type VarValue = string | number | boolean | { alias: string };
export interface Variable {
  id: string;
  name: string;
  type: VarType;
  /** Mode id → value. */
  values: Record<string, VarValue>;
}
export interface VarMode {
  id: string;
  name: string;
}
/** A group of variables sharing the same modes (e.g. "Tema" with Claro and Escuro). */
export interface VarCollection {
  id: string;
  name: string;
  modes: VarMode[];
  variables: Variable[];
}

/** The font a text style sets. */
export interface TextFont {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
}
export type StyleType = 'PAINT' | 'TEXT' | 'EFFECT';
/** A named, reusable set of paints (for fills or strokes), a font, or effects. "Cores/Primária" groups by the slash. */
export interface Style {
  id: string;
  name: string;
  type: StyleType;
  paints: Paint[];
  font: TextFont;
  effects: Effect[];
}

/** A component property an instance can set: the words of a text layer, or whether layers show. */
export interface ComponentProp {
  id: string;
  name: string;
  type: 'TEXT' | 'BOOLEAN';
}

export interface IodDocument {
  root: string;
  nodes: Record<string, IodNode>;
  /** Image bytes as data: URLs keyed by content hash, shared by every paint that uses them. */
  images: Record<string, string>;
}

export const CONTAINER_TYPES: NodeType[] = ['DOCUMENT', 'PAGE', 'SECTION', 'FRAME', 'GROUP', 'BOOLEAN'];
/**
 * Where screens live: the page, or a section on it (sections organise the
 * page and may nest). Frames directly on a board are a prototype's screens.
 */
export const isBoard = (n: IodNode | undefined | null) => !!n && (n.type === 'PAGE' || n.type === 'SECTION');
/** Groups and booleans: their box follows their children and scales them. */
export const isGroupLike = (n: IodNode | undefined) => !!n && (n.type === 'GROUP' || n.type === 'BOOLEAN');
export const isContainer = (n: IodNode) => CONTAINER_TYPES.includes(n.type);
export const isLayer = (n: IodNode) => n.type !== 'DOCUMENT' && n.type !== 'PAGE';

export const TYPE_LABEL: Record<NodeType, string> = {
  DOCUMENT: 'Documento',
  PAGE: 'Página',
  FRAME: 'Frame',
  SECTION: 'Seção',
  SLICE: 'Fatia',
  GROUP: 'Grupo',
  RECTANGLE: 'Retângulo',
  ELLIPSE: 'Elipse',
  LINE: 'Linha',
  POLYGON: 'Polígono',
  STAR: 'Estrela',
  VECTOR: 'Vetor',
  BOOLEAN: 'Booleana',
  TEXT: 'Texto',
};

/** What a layer is, as the panels name it (components and instances are frames underneath). */
export const kindLabel = (n: IodNode) => (n.isMask ? 'Máscara' : n.isComponent ? 'Componente' : n.isComponentSet ? 'Conjunto de componentes' : n.componentId ? 'Instância' : TYPE_LABEL[n.type]);

export const DEFAULT_FONT = 'Inter';
export const FONT_STACK: Record<string, string> = {
  Inter: "Inter, 'Segoe UI', system-ui, sans-serif",
  'Segoe UI': "'Segoe UI', system-ui, sans-serif",
  Georgia: 'Georgia, serif',
  Consolas: 'Consolas, monospace',
};

let counter = 0;
export function newId(): string {
  counter = (counter + 1) % 1e6;
  return Date.now().toString(36) + '-' + counter.toString(36) + Math.random().toString(36).slice(2, 6);
}

export const solid = (color: string, opacity = 1): Paint => ({ type: 'SOLID', color, opacity, visible: true });

/** A gradient that fades `color` to transparent, top to bottom (linear) or from the centre (radial). */
export const gradient = (type: 'GRADIENT_LINEAR' | 'GRADIENT_RADIAL', color: string, opacity = 1): Paint => ({
  type,
  color,
  opacity,
  visible: true,
  stops: [
    { pos: 0, color, opacity: 1 },
    { pos: 1, color, opacity: 0 },
  ],
  handles: type === 'GRADIENT_LINEAR' ? [0.5, 0, 0.5, 1] : [0.5, 0.5, 1, 0.5],
});

export const defaultEffect = (type: EffectType): Effect => ({
  type,
  visible: true,
  color: '#000000',
  opacity: 0.25,
  x: 0,
  y: type === 'DROP_SHADOW' || type === 'INNER_SHADOW' ? 4 : 0,
  blur: 4,
  spread: 0,
});

/** How far an effect can paint outside the layer box (for export bounds). */
export function effectMargin(effects: Effect[]): number {
  let m = 0;
  for (const e of effects) {
    if (!e.visible || e.type === 'INNER_SHADOW' || e.type === 'BACKGROUND_BLUR') continue;
    m = Math.max(m, e.blur * 1.5 + (e.type === 'DROP_SHADOW' ? Math.max(0, e.spread) + Math.max(Math.abs(e.x), Math.abs(e.y)) : 0));
  }
  return Math.ceil(m);
}

export function makeNode(type: NodeType, props: Partial<IodNode> = {}): IodNode {
  const base: IodNode = {
    id: newId(),
    type,
    name: TYPE_LABEL[type],
    parent: null,
    children: [],
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    rotation: 0,
    visible: true,
    locked: false,
    opacity: 1,
    fills: [],
    strokes: [],
    strokeWeight: 1,
    strokeAlign: 'INSIDE',
    strokeCap: type === 'LINE' ? 'ROUND' : 'NONE',
    strokeJoin: type === 'VECTOR' ? 'ROUND' : 'MITER',
    dashPattern: [],
    strokeSides: [],
    cornerRadius: 0,
    clipsContent: false,
    effects: [],
    blendMode: 'PASS_THROUGH',
    isMask: false,
    layoutGrids: [],
    layoutMode: 'NONE',
    itemSpacing: 10,
    spaceBetween: false,
    paddingTop: 10,
    paddingRight: 10,
    paddingBottom: 10,
    paddingLeft: 10,
    primaryAlign: 'MIN',
    counterAlign: 'MIN',
    sizingH: type === 'TEXT' ? 'HUG' : 'FIXED',
    sizingV: type === 'TEXT' ? 'HUG' : 'FIXED',
    layoutAbsolute: false,
    constraintH: 'MIN',
    constraintV: 'MIN',
    pointCount: type === 'STAR' ? 5 : 3,
    innerRadius: 0.38,
    arrowEnd: false,
    points: [],
    closed: false,
    contours: [],
    booleanOp: 'UNION',
    booleanPath: '',
    text: '',
    fontFamily: DEFAULT_FONT,
    fontSize: 16,
    fontWeight: 400,
    lineHeight: 1.25,
    textAlign: 'LEFT',
    textAutoResize: 'WIDTH_AND_HEIGHT',
    isComponent: false,
    componentId: '',
    sourceId: '',
    isComponentSet: false,
    componentProps: [],
    propText: '',
    propVisible: '',
    styles: [],
    fillStyle: '',
    strokeStyle: '',
    textStyle: '',
    effectStyle: '',
    variables: [],
    varBindings: {},
    varModes: {},
    interactions: [],
    flows: [],
    comments: [],
    devReady: false,
    annotation: '',
    measures: [],
  };
  if (type === 'FRAME') Object.assign(base, { fills: [solid('#ffffff')], clipsContent: true });
  if (type === 'SECTION') Object.assign(base, { fills: [solid('#ffffff')], strokes: [solid('#000000', 0.1)], strokeAlign: 'INSIDE' });
  if (['RECTANGLE', 'ELLIPSE', 'POLYGON', 'STAR'].includes(type)) base.fills = [solid('#d9d9d9')];
  if (type === 'LINE') Object.assign(base, { h: 0, strokes: [solid('#000000')], strokeAlign: 'CENTER' });
  if (type === 'TEXT') base.fills = [solid('#000000')];
  if (type === 'VECTOR') Object.assign(base, { strokes: [solid('#000000')], strokeAlign: 'CENTER' });
  return { ...base, ...props };
}

export function createDocument(): IodDocument {
  const doc = makeNode('DOCUMENT', { name: 'Documento' });
  const page = makeNode('PAGE', { name: 'Página 1', parent: doc.id, fills: [solid('#f2f3f5')] });
  doc.children = [page.id];
  return { root: doc.id, nodes: { [doc.id]: doc, [page.id]: page }, images: {} };
}

const HEX = /^#[0-9a-f]{6}$/i;
const IMAGE_URL = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/;
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const ALIGNS: LayoutAlign[] = ['MIN', 'CENTER', 'MAX'];
const SIZINGS: Sizing[] = ['FIXED', 'HUG', 'FILL'];
const CONSTRAINTS: Constraint[] = ['MIN', 'MAX', 'CENTER', 'STRETCH', 'SCALE'];
const BOOLEAN_OPS: BooleanOp[] = ['UNION', 'SUBTRACT', 'INTERSECT', 'EXCLUDE'];
/** SVG path data: commands and numbers only (it is written into exported SVG). */
const PATH_DATA = /^[MLHVCSQTAZmlhvcsqtaz0-9eE., +-]*$/;
const unit = (v: unknown, d: number) => Math.min(1, Math.max(0, num(v, d)));
const PAINT_TYPES: PaintType[] = ['SOLID', 'GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'IMAGE'];

function parsePaint(x: Paint | null | undefined, images: Record<string, string>): Paint | null {
  if (!x || typeof x !== 'object' || !HEX.test(x.color)) return null;
  const type: PaintType = PAINT_TYPES.includes(x.type) ? x.type : 'SOLID';
  const base: Paint = { type, color: x.color, opacity: unit(x.opacity, 1), visible: x.visible !== false };
  if (type === 'IMAGE') {
    if (typeof x.imageRef !== 'string' || !(x.imageRef in images)) return null;
    return { ...base, imageRef: x.imageRef, scaleMode: x.scaleMode === 'FIT' ? 'FIT' : 'FILL' };
  }
  if (type === 'SOLID') return base;
  const stops = (Array.isArray(x.stops) ? x.stops : [])
    .filter((s) => s && HEX.test(s.color))
    .map((s) => ({ pos: unit(s.pos, 0), color: s.color, opacity: unit(s.opacity, 1) }))
    .sort((a, b) => a.pos - b.pos)
    .slice(0, 32);
  if (stops.length < 2) return null;
  const h = Array.isArray(x.handles) && x.handles.length === 4 ? x.handles.map((v) => Math.min(100, Math.max(-100, num(v, 0)))) : null;
  const handles = (h ?? (type === 'GRADIENT_LINEAR' ? [0.5, 0, 0.5, 1] : [0.5, 0.5, 1, 0.5])) as Paint['handles'];
  return { ...base, stops, handles };
}

const EFFECT_TYPES: EffectType[] = ['DROP_SHADOW', 'INNER_SHADOW', 'LAYER_BLUR', 'BACKGROUND_BLUR'];
function parseEffect(e: Effect | null | undefined): Effect | null {
  if (!e || typeof e !== 'object' || !EFFECT_TYPES.includes(e.type)) return null;
  const lim = (v: unknown) => Math.min(1e4, Math.max(-1e4, num(v, 0)));
  return {
    type: e.type,
    visible: e.visible !== false,
    color: HEX.test(e.color) ? e.color : '#000000',
    opacity: unit(e.opacity, 0.25),
    x: lim(e.x),
    y: lim(e.y),
    blur: Math.min(1000, Math.max(0, num(e.blur, 0))),
    spread: lim(e.spread),
  };
}

/** A dash pattern from untrusted data: up to 8 lengths, [] when nothing would be drawn as dashes. */
export function dashes(v: unknown): number[] {
  const d = Array.isArray(v) ? v.slice(0, 8).map((x) => Math.min(1e4, Math.max(0, num(x, 0)))) : [];
  return d.some((x) => x > 0) ? d : [];
}

const ref = (v: unknown) => (typeof v === 'string' ? v.slice(0, 64) : '');
export const DEFAULT_TEXT_FONT: TextFont = { fontFamily: DEFAULT_FONT, fontSize: 16, fontWeight: 400, lineHeight: 1.25 };

function parseStyle(x: Style | null | undefined, images: Record<string, string>): Style | null {
  if (!x || typeof x !== 'object' || typeof x.id !== 'string' || typeof x.name !== 'string' || !['PAINT', 'TEXT', 'EFFECT'].includes(x.type)) return null;
  const f = (x.font ?? {}) as TextFont;
  return {
    id: x.id.slice(0, 64),
    name: x.name.slice(0, 200),
    type: x.type,
    paints: x.type === 'PAINT' && Array.isArray(x.paints) ? x.paints.map((p) => parsePaint(p, images)).filter((p): p is Paint => !!p) : [],
    font: {
      fontFamily: typeof f.fontFamily === 'string' && f.fontFamily in FONT_STACK ? f.fontFamily : DEFAULT_FONT,
      fontSize: Math.max(1, num(f.fontSize, 16)),
      fontWeight: Math.min(900, Math.max(100, num(f.fontWeight, 400))),
      lineHeight: Math.max(0.5, num(f.lineHeight, 1.25)),
    },
    effects: x.type === 'EFFECT' && Array.isArray(x.effects) ? x.effects.map(parseEffect).filter((e): e is Effect => !!e).slice(0, 20) : [],
  };
}

/** A small string → string map (bindings, modes), from untrusted data. */
function idMap(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, x] of Object.entries(v).slice(0, 100)) if (typeof x === 'string' && k.length <= 64) out[k] = x.slice(0, 64);
  return out;
}

const VAR_TYPES: VarType[] = ['COLOR', 'NUMBER', 'STRING', 'BOOLEAN'];
function parseVarValue(v: unknown, type: VarType): VarValue | null {
  if (v && typeof v === 'object' && typeof (v as { alias: unknown }).alias === 'string') return { alias: (v as { alias: string }).alias.slice(0, 64) };
  if (type === 'COLOR') return typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : null;
  if (type === 'NUMBER') return typeof v === 'number' && Number.isFinite(v) ? Math.min(1e6, Math.max(-1e6, v)) : null;
  if (type === 'STRING') return typeof v === 'string' ? v.slice(0, 10000) : null;
  return typeof v === 'boolean' ? v : null;
}
function parseCollection(c: unknown): VarCollection | null {
  const o = c as VarCollection;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || typeof o.name !== 'string' || !Array.isArray(o.modes)) return null;
  const modes = o.modes.filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string').map((m) => ({ id: m.id.slice(0, 64), name: m.name.slice(0, 100) })).slice(0, 40);
  if (!modes.length) return null;
  const variables = (Array.isArray(o.variables) ? o.variables : [])
    .filter((v) => v && typeof v.id === 'string' && typeof v.name === 'string' && VAR_TYPES.includes(v.type))
    .slice(0, 5000)
    .map((v) => {
      const values: Record<string, VarValue> = {};
      for (const m of modes) {
        const x = parseVarValue(v.values?.[m.id], v.type);
        if (x != null) values[m.id] = x;
      }
      return { id: v.id.slice(0, 64), name: v.name.slice(0, 200), type: v.type, values };
    });
  return { id: o.id.slice(0, 64), name: o.name.slice(0, 100), modes, variables };
}

function parseProp(p: unknown): ComponentProp | null {
  const o = p as ComponentProp;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || typeof o.name !== 'string') return null;
  if (o.type !== 'TEXT' && o.type !== 'BOOLEAN') return null;
  return { id: o.id.slice(0, 64), name: o.name.slice(0, 100), type: o.type };
}

/** Parse an untrusted document (from a file) into a valid IodDocument, or throw. */
export function parseDocument(raw: unknown): IodDocument {
  const data = raw as { format?: string; document?: IodDocument };
  if (!data || data.format !== 'iod' || !data.document) throw new Error('Este arquivo não é um documento IOD.');
  const src = data.document;
  if (typeof src.root !== 'string' || !src.nodes || typeof src.nodes !== 'object') throw new Error('Documento IOD corrompido.');
  const images: Record<string, string> = {};
  if (src.images && typeof src.images === 'object')
    for (const [k, v] of Object.entries(src.images)) if (typeof v === 'string' && IMAGE_URL.test(v)) images[k] = v;
  const nodes: Record<string, IodNode> = {};
  for (const [id, n] of Object.entries(src.nodes)) {
    if (!n || typeof n !== 'object' || !(n.type in TYPE_LABEL)) continue;
    const def = makeNode(n.type, { id });
    const paints = (p: unknown): Paint[] => (Array.isArray(p) ? p.map((x) => parsePaint(x, images)).filter((x): x is Paint => !!x) : def.fills);
    const coord = (v: unknown) => Math.min(1e4, Math.max(-1e4, num(v, 0)));
    const pt = (q: VPoint): VPoint => ({ x: coord(q.x), y: coord(q.y), ix: coord(q.ix ?? q.x), iy: coord(q.iy ?? q.y), ox: coord(q.ox ?? q.x), oy: coord(q.oy ?? q.y) });
    const points: VPoint[] = Array.isArray(n.points) ? n.points.filter((q) => q && typeof q === 'object').map(pt) : [];
    nodes[id] = {
      ...def,
      name: typeof n.name === 'string' ? n.name.slice(0, 200) : def.name,
      parent: typeof n.parent === 'string' ? n.parent : null,
      children: Array.isArray(n.children) ? n.children.filter((c) => typeof c === 'string') : [],
      x: num(n.x, 0),
      y: num(n.y, 0),
      w: Math.max(0, num(n.w, def.w)),
      h: Math.max(0, num(n.h, def.h)),
      rotation: num(n.rotation, 0),
      visible: n.visible !== false,
      locked: !!n.locked,
      opacity: Math.min(1, Math.max(0, num(n.opacity, 1))),
      fills: paints(n.fills),
      strokes: paints(n.strokes),
      strokeWeight: Math.max(0, num(n.strokeWeight, def.strokeWeight)),
      strokeAlign: ['INSIDE', 'CENTER', 'OUTSIDE'].includes(n.strokeAlign) ? n.strokeAlign : def.strokeAlign,
      strokeCap: oneOf(n.strokeCap, STROKE_CAPS, def.strokeCap),
      strokeJoin: oneOf(n.strokeJoin, STROKE_JOINS, def.strokeJoin),
      dashPattern: dashes(n.dashPattern),
      strokeSides:
        (n.type === 'RECTANGLE' || n.type === 'FRAME') && Array.isArray(n.strokeSides) && n.strokeSides.length === 4 ? n.strokeSides.map((v) => Math.min(500, Math.max(0, num(v, 0)))) : [],
      blendMode: oneOf(n.blendMode, BLEND_MODES, 'PASS_THROUGH'),
      isMask: n.type !== 'DOCUMENT' && n.type !== 'PAGE' && n.isMask === true,
      layoutGrids: n.type === 'FRAME' && Array.isArray(n.layoutGrids) ? n.layoutGrids.map(parseGrid).filter((g): g is LayoutGrid => !!g).slice(0, MAX_GRIDS) : [],
      cornerRadius: Math.max(0, num(n.cornerRadius, 0)),
      clipsContent: !!n.clipsContent,
      layoutMode: n.type === 'FRAME' && ['HORIZONTAL', 'VERTICAL'].includes(n.layoutMode) ? n.layoutMode : 'NONE',
      itemSpacing: Math.min(1e4, Math.max(-1e4, num(n.itemSpacing, 10))),
      spaceBetween: !!n.spaceBetween,
      paddingTop: Math.min(1e4, Math.max(0, num(n.paddingTop, 10))),
      paddingRight: Math.min(1e4, Math.max(0, num(n.paddingRight, 10))),
      paddingBottom: Math.min(1e4, Math.max(0, num(n.paddingBottom, 10))),
      paddingLeft: Math.min(1e4, Math.max(0, num(n.paddingLeft, 10))),
      primaryAlign: oneOf(n.primaryAlign, ALIGNS, 'MIN'),
      counterAlign: oneOf(n.counterAlign, ALIGNS, 'MIN'),
      sizingH: oneOf(n.sizingH, SIZINGS, def.sizingH),
      sizingV: oneOf(n.sizingV, SIZINGS, def.sizingV),
      layoutAbsolute: !!n.layoutAbsolute,
      constraintH: oneOf(n.constraintH, CONSTRAINTS, 'MIN'),
      constraintV: oneOf(n.constraintV, CONSTRAINTS, 'MIN'),
      effects: Array.isArray(n.effects) ? n.effects.map(parseEffect).filter((e): e is Effect => !!e).slice(0, 20) : [],
      pointCount: Math.min(60, Math.max(3, Math.round(num(n.pointCount, def.pointCount)))),
      innerRadius: Math.min(1, Math.max(0.01, num(n.innerRadius, def.innerRadius))),
      arrowEnd: !!n.arrowEnd,
      points: n.type === 'VECTOR' ? points : [],
      closed: !!n.closed,
      contours:
        n.type === 'VECTOR' && Array.isArray(n.contours)
          ? n.contours.filter((c) => c && Array.isArray(c.points)).slice(0, 500).map((c) => ({ points: c.points.filter((q) => q && typeof q === 'object').map(pt), closed: !!c.closed }))
          : [],
      booleanOp: oneOf(n.booleanOp, BOOLEAN_OPS, 'UNION'),
      booleanPath: n.type === 'BOOLEAN' && typeof n.booleanPath === 'string' && PATH_DATA.test(n.booleanPath) ? n.booleanPath : '',
      text: typeof n.text === 'string' ? n.text : '',
      fontFamily: typeof n.fontFamily === 'string' && n.fontFamily in FONT_STACK ? n.fontFamily : DEFAULT_FONT,
      fontSize: Math.max(1, num(n.fontSize, 16)),
      fontWeight: Math.min(900, Math.max(100, num(n.fontWeight, 400))),
      lineHeight: Math.max(0.5, num(n.lineHeight, 1.25)),
      textAlign: ['LEFT', 'CENTER', 'RIGHT'].includes(n.textAlign) ? n.textAlign : 'LEFT',
      textAutoResize: n.textAutoResize === 'HEIGHT' ? 'HEIGHT' : 'WIDTH_AND_HEIGHT',
      isComponent: n.type === 'FRAME' && n.isComponent === true,
      componentId: n.type === 'FRAME' && n.isComponent !== true && typeof n.componentId === 'string' ? n.componentId.slice(0, 64) : '',
      sourceId: typeof n.sourceId === 'string' ? n.sourceId.slice(0, 64) : '',
      isComponentSet: n.type === 'FRAME' && n.isComponent !== true && n.isComponentSet === true,
      componentProps: n.type === 'FRAME' && Array.isArray(n.componentProps) ? n.componentProps.map(parseProp).filter((p): p is ComponentProp => !!p).slice(0, 100) : [],
      propText: n.type === 'TEXT' && typeof n.propText === 'string' ? n.propText.slice(0, 64) : '',
      propVisible: typeof n.propVisible === 'string' ? n.propVisible.slice(0, 64) : '',
      styles: n.type === 'DOCUMENT' && Array.isArray(n.styles) ? n.styles.map((x) => parseStyle(x, images)).filter((x): x is Style => !!x).slice(0, 2000) : [],
      fillStyle: ref(n.fillStyle),
      strokeStyle: ref(n.strokeStyle),
      textStyle: n.type === 'TEXT' ? ref(n.textStyle) : '',
      effectStyle: ref(n.effectStyle),
      variables: n.type === 'DOCUMENT' && Array.isArray(n.variables) ? n.variables.map(parseCollection).filter((c): c is VarCollection => !!c).slice(0, 200) : [],
      varBindings: idMap(n.varBindings),
      varModes: idMap(n.varModes),
      interactions: Array.isArray(n.interactions) && !['DOCUMENT', 'PAGE'].includes(n.type) ? n.interactions.map(parseInteraction).filter((x): x is Interaction => !!x).slice(0, 50) : [],
      flows: n.type === 'PAGE' && Array.isArray(n.flows) ? n.flows.map(parseFlow).filter((x): x is Flow => !!x).slice(0, 100) : [],
      devReady: (n.type === 'FRAME' || n.type === 'SECTION') && n.devReady === true,
      annotation: typeof n.annotation === 'string' && n.type !== 'DOCUMENT' && n.type !== 'PAGE' ? n.annotation.slice(0, MAX_ANNOTATION) : '',
      measures:
        n.type === 'PAGE' && Array.isArray(n.measures)
          ? n.measures
              .filter((m) => m && typeof m.id === 'string' && typeof m.a === 'string' && typeof m.b === 'string')
              .map((m) => ({ id: m.id.slice(0, 64), a: m.a.slice(0, 64), b: m.b.slice(0, 64) }))
              .slice(0, MAX_MEASURES)
          : [],
      comments: n.type === 'PAGE' && Array.isArray(n.comments) ? n.comments.map(parseThread).filter((x): x is CommentThread => !!x).slice(0, MAX_THREADS) : [],
    };
  }
  const root = nodes[src.root];
  if (!root || root.type !== 'DOCUMENT') throw new Error('Documento IOD sem raiz.');
  // Keep only children that exist and point back to their parent.
  for (const n of Object.values(nodes)) n.children = n.children.filter((c) => nodes[c] && nodes[c].parent === n.id);
  if (!root.children.some((c) => nodes[c].type === 'PAGE')) throw new Error('Documento IOD sem páginas.');
  return { root: src.root, nodes, images };
}
