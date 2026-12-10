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
  | 'TEXT'
  | 'LIBRARY';

/** How a boolean layer combines its children (the first one is the base). */
export type BooleanOp = 'UNION' | 'SUBTRACT' | 'INTERSECT' | 'EXCLUDE';

/** Another closed or open subpath of a VECTOR (normalized like IodNode.points). */
export interface VContour {
  points: VPoint[];
  closed: boolean;
}

/** How a VECTOR's overlapping subpaths fill: NONZERO fills where they wind the same way; EVENODD leaves alternate regions (holes) empty. */
export type WindingRule = 'NONZERO' | 'EVENODD';
export const WINDING_RULES: readonly WindingRule[] = ['NONZERO', 'EVENODD'];
/** The canvas fill rule of a layer's outline. */
export const fillRuleOf = (n: Pick<IodNode, 'type' | 'windingRule'>): CanvasFillRule => (n.type === 'VECTOR' && n.windingRule === 'EVENODD' ? 'evenodd' : 'nonzero');

export type ShapeTool = 'RECTANGLE' | 'ELLIPSE' | 'LINE' | 'ARROW' | 'POLYGON' | 'STAR';

/** Cover the box, fit inside it, a free crop, or repeat. */
export type ImageScaleMode = 'FILL' | 'FIT' | 'CROP' | 'TILE';
export const SCALE_MODES: readonly ImageScaleMode[] = ['FILL', 'FIT', 'CROP', 'TILE'];
/** Image adjustments, each from -1 to 1 (0 = unchanged). */
export interface ImageFilters {
  exposure: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
  highlights: number;
  shadows: number;
}
export const FILTER_KEYS = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows'] as const satisfies readonly (keyof ImageFilters)[];
export const noFilters = (): ImageFilters => ({ exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0 });
export const hasFilters = (f: ImageFilters | undefined) => !!f && FILTER_KEYS.some((k) => f[k] !== 0);
/** A video's bytes are kept like an image's; this tells them apart. */
export const isVideoUrl = (url: string | undefined) => !!url && url.startsWith('data:video/');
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
  /** IMAGE: quarter turns of the picture (0, 90, 180, 270). */
  imageRotation?: number;
  /** IMAGE (CROP): where the whole picture sits, as fractions of the box: x, y, width, height. */
  crop?: [number, number, number, number];
  /** IMAGE (TILE): size of one tile as a fraction of the picture's own size. */
  tileScale?: number;
  /** IMAGE: adjustments. */
  filters?: ImageFilters;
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
/** Draw-mode brush of a vector or line stroke. */
export type BrushType = 'NONE' | 'ROUGH' | 'CALLIGRAPHY' | 'SCATTER';
export const BRUSHES: BrushType[] = ['NONE', 'ROUGH', 'CALLIGRAPHY', 'SCATTER'];
/** Most width-profile stops kept on a stroke. */
export const MAX_WIDTH_STOPS = 64;
/** Width-profile multipliers are kept between 0 and this. */
export const MAX_WIDTH_FACTOR = 3;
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

/** Auto layout (frames): children flow in a row or column, or sit in grid cells. */
export type LayoutMode = 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID';
export type LayoutAlign = 'MIN' | 'CENTER' | 'MAX';
/** Across a row: also by the first text baseline. */
export type CounterAlign = LayoutAlign | 'BASELINE';
/** A grid row or column: a share of the free space, a set size, or the size of its content. */
export interface GridTrack {
  size: 'FLEX' | 'FIXED' | 'HUG';
  /** FLEX: weight (like CSS fr); FIXED: size in px; HUG: unused. */
  value: number;
}
export const MAX_GRID_TRACKS = 50;
export const flexTrack = (): GridTrack => ({ size: 'FLEX', value: 1 });
/** How a layer's width or height is decided: as set, from its content, or from its auto layout parent. */
export type Sizing = 'FIXED' | 'HUG' | 'FILL';
/** How a child follows when its (non auto layout) frame is resized. */
export type Constraint = 'MIN' | 'MAX' | 'CENTER' | 'STRETCH' | 'SCALE';
export type TextAlign = 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED';
/** Width and height follow the text, only the height does, or the box is fixed. */
export type TextAutoResize = 'WIDTH_AND_HEIGHT' | 'HEIGHT' | 'NONE';
export type TextAlignV = 'TOP' | 'CENTER' | 'BOTTOM';
export type TextCase = 'ORIGINAL' | 'UPPER' | 'LOWER' | 'TITLE';
export type TextDecoration = 'NONE' | 'UNDERLINE' | 'STRIKETHROUGH';
export type ListType = 'NONE' | 'BULLET' | 'NUMBER';
export const TEXT_ALIGNS: readonly TextAlign[] = ['LEFT', 'CENTER', 'RIGHT', 'JUSTIFIED'];
export const TEXT_ALIGNS_V: readonly TextAlignV[] = ['TOP', 'CENTER', 'BOTTOM'];
export const TEXT_CASES: readonly TextCase[] = ['ORIGINAL', 'UPPER', 'LOWER', 'TITLE'];
export const TEXT_DECORATIONS: readonly TextDecoration[] = ['NONE', 'UNDERLINE', 'STRIKETHROUGH'];
export const LIST_TYPES: readonly ListType[] = ['NONE', 'BULLET', 'NUMBER'];

/** Character styles a stretch of text can set over its layer's own. */
export interface RunStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  letterSpacing: number;
  textDecoration: TextDecoration;
  textCase: TextCase;
  /** Solid colour of the stretch ('' = the layer's fills). */
  color: string;
  colorOpacity: number;
  /** Paragraph list; read from the paragraph's first character. */
  listType: ListType;
}
export const RUN_KEYS = ['fontFamily', 'fontSize', 'fontWeight', 'italic', 'letterSpacing', 'textDecoration', 'textCase', 'color', 'colorOpacity', 'listType'] as const satisfies readonly (keyof RunStyle)[];
/** A stretch [start, end) of a text layer's characters with its own styles. */
export interface TextRun {
  start: number;
  end: number;
  style: Partial<RunStyle>;
}
export const MAX_RUNS = 5000;
export const MAX_FONT_NAME = 100;
/** A font family name as stored: no characters that could break out of CSS. */
export const cleanFamily = (f: string) => f.replace(/["'\\;{}<>]/g, '').trim().slice(0, MAX_FONT_NAME);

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
  /** FRAME, while presenting: its content scrolls inside it in these directions. */
  overflow: Overflow;
  /** Child of a screen, while presenting: scrolls with it, stays put, or sticks to the top once reached. */
  scrollBehavior: ScrollBehavior;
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
  counterAlign: CounterAlign;
  /** HORIZONTAL: items that don't fit move to a new line. */
  layoutWrap: boolean;
  /** Space between wrapped lines, or between grid rows. */
  counterSpacing: number;
  /** Wrapped lines spread over the height ("Auto" spacing between lines). */
  counterSpaceBetween: boolean;
  /** Padding also leaves room for the frame's stroke, and children's strokes take space. */
  strokesIncluded: boolean;
  /** The first item is drawn on top (later items go under it). */
  reverseZ: boolean;
  /** GRID: columns and rows. */
  gridColumns: GridTrack[];
  gridRows: GridTrack[];
  // Any layer
  /** Limits on width and height inside auto layout (null: none). */
  minW: number | null;
  maxW: number | null;
  minH: number | null;
  maxH: number | null;
  /** Inside a grid: its cell (null: placed automatically), how many cells it spans and its place in them. */
  gridRow: number | null;
  gridCol: number | null;
  gridRowSpan: number;
  gridColSpan: number;
  gridAlignH: LayoutAlign;
  gridAlignV: LayoutAlign;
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
  /** VECTOR / LINE: Draw-mode brush ('NONE': a plain stroke). */
  brush: BrushType;
  /** VECTOR / LINE: stroke width multipliers evenly spaced along the stroke ([] = uniform). */
  strokeWidths: number[];
  // VECTOR
  points: VPoint[];
  closed: boolean;
  /** VECTOR: more subpaths after the first (holes, flattened shapes). */
  contours: VContour[];
  /** VECTOR: how overlapping subpaths fill. */
  windingRule: WindingRule;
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
  textAlignVertical: TextAlignV;
  italic: boolean;
  /** Extra space between characters, in px. */
  letterSpacing: number;
  /** Extra space after each paragraph, in px. */
  paragraphSpacing: number;
  textDecoration: TextDecoration;
  textCase: TextCase;
  listType: ListType;
  /** End the visible text with "…" when it does not fit (fixed box or line limit). */
  textTruncate: boolean;
  /** Most lines shown when truncating (0 = as many as fit). */
  maxLines: number;
  /** Stretches with their own character styles. */
  runs: TextRun[];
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
  /** LIBRARY: which published library this container holds copies from, and which version. */
  library: LibraryRef | null;
  /** DOCUMENT: set when this file is a branch of another. */
  branch: BranchRef | null;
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

export type TriggerType = 'CLICK' | 'DRAG' | 'HOVER' | 'PRESS' | 'KEY' | 'MOUSE_ENTER' | 'MOUSE_LEAVE' | 'MOUSE_DOWN' | 'MOUSE_UP' | 'DELAY';
export type ActionType = 'NAVIGATE' | 'BACK' | 'OVERLAY' | 'SWAP_OVERLAY' | 'CLOSE' | 'SCROLL' | 'URL' | 'CHANGE_TO' | 'SET_VARIABLE' | 'SET_MODE' | 'CONDITIONAL';
export type TransitionType = 'INSTANT' | 'DISSOLVE' | 'MOVE_IN' | 'MOVE_OUT' | 'PUSH' | 'SLIDE_IN' | 'SLIDE_OUT' | 'SMART';
export type Direction = 'LEFT' | 'RIGHT' | 'UP' | 'DOWN';
export type Easing =
  | 'LINEAR'
  | 'EASE_IN'
  | 'EASE_OUT'
  | 'EASE_IN_OUT'
  | 'EASE_IN_BACK'
  | 'EASE_OUT_BACK'
  | 'EASE_IN_OUT_BACK'
  | 'GENTLE'
  | 'QUICK'
  | 'BOUNCY'
  | 'SLOW'
  | 'CUSTOM';
export type OverlayPosition = 'CENTER' | 'TOP' | 'BOTTOM';
export type Overflow = 'NONE' | 'VERTICAL' | 'HORIZONTAL' | 'BOTH';
export type ScrollBehavior = 'SCROLLS' | 'FIXED' | 'STICKY';
export const OVERFLOWS: Overflow[] = ['NONE', 'VERTICAL', 'HORIZONTAL', 'BOTH'];
export const SCROLL_BEHAVIORS: ScrollBehavior[] = ['SCROLLS', 'FIXED', 'STICKY'];
/** One step an interaction runs. */
export interface ProtoAction {
  action: ActionType;
  /** NAVIGATE / OVERLAY / SWAP_OVERLAY: a frame on the page; SCROLL: a layer in the same screen; CHANGE_TO: a variant. */
  dest: string;
  url: string;
  transition: TransitionType;
  direction: Direction;
  /** Milliseconds. */
  duration: number;
  easing: Easing;
  /** CUSTOM easing: cubic Bézier control points x1, y1, x2, y2. */
  bezier: [number, number, number, number];
  overlayPosition: OverlayPosition;
  /** OVERLAY: a click outside closes it. */
  overlayCloseOutside: boolean;
  /** OVERLAY: dim what is behind it. */
  overlayDim: boolean;
  /** SET_VARIABLE: the variable and the expression for its new value. */
  variable: string;
  expr: string;
  /** SET_MODE: a collection and the mode it switches to. */
  collection: string;
  mode: string;
  /** CONDITIONAL: the condition and the actions for when it holds and when it doesn't. */
  cond: string;
  then: ProtoAction[];
  otherwise: ProtoAction[];
}
/** One prototype interaction: a trigger on a layer and the actions it runs, in order. */
export interface Interaction {
  id: string;
  trigger: TriggerType;
  /** DELAY: milliseconds before the actions run. */
  delay: number;
  /** KEY: the key, with modifiers (e.g. "ArrowRight", "Ctrl+K", " " for space). */
  key: string;
  actions: ProtoAction[];
}
export interface Flow {
  id: string;
  name: string;
  /** The frame the flow starts at. */
  start: string;
}
export const TRIGGERS: TriggerType[] = ['CLICK', 'DRAG', 'HOVER', 'PRESS', 'KEY', 'MOUSE_ENTER', 'MOUSE_LEAVE', 'MOUSE_DOWN', 'MOUSE_UP', 'DELAY'];
export const ACTIONS: ActionType[] = ['NAVIGATE', 'BACK', 'SCROLL', 'URL', 'OVERLAY', 'SWAP_OVERLAY', 'CLOSE', 'CHANGE_TO', 'SET_VARIABLE', 'SET_MODE', 'CONDITIONAL'];
export const TRANSITIONS: TransitionType[] = ['INSTANT', 'DISSOLVE', 'SMART', 'MOVE_IN', 'MOVE_OUT', 'PUSH', 'SLIDE_IN', 'SLIDE_OUT'];
export const EASINGS: Easing[] = ['LINEAR', 'EASE_IN', 'EASE_OUT', 'EASE_IN_OUT', 'EASE_IN_BACK', 'EASE_OUT_BACK', 'EASE_IN_OUT_BACK', 'GENTLE', 'QUICK', 'BOUNCY', 'SLOW', 'CUSTOM'];
const DIRECTIONS: Direction[] = ['LEFT', 'RIGHT', 'UP', 'DOWN'];
const OVERLAY_POSITIONS: OverlayPosition[] = ['CENTER', 'TOP', 'BOTTOM'];
/** Actions per interaction, and how many levels of actions conditions may nest (the top list counts). */
export const MAX_ACTIONS = 20;
export const MAX_NESTING = 3;
export const MAX_EXPR = 500;

export function makeAction(props: Partial<ProtoAction> = {}): ProtoAction {
  return {
    action: 'NAVIGATE',
    dest: '',
    url: '',
    transition: 'INSTANT',
    direction: 'LEFT',
    duration: 300,
    easing: 'EASE_OUT',
    bezier: [0.25, 0.1, 0.25, 1],
    overlayPosition: 'CENTER',
    overlayCloseOutside: true,
    overlayDim: true,
    variable: '',
    expr: '',
    collection: '',
    mode: '',
    cond: '',
    then: [],
    otherwise: [],
    ...props,
  };
}

/** A new interaction (clicking) with one action built from `props`. */
export function makeInteraction(props: Partial<ProtoAction> = {}, trigger: TriggerType = 'CLICK'): Interaction {
  return { id: newId(), trigger, delay: 800, key: '', actions: [makeAction(props)] };
}

function parseAction(x: unknown, depth: number): ProtoAction | null {
  const o = x as ProtoAction;
  if (!o || typeof o !== 'object') return null;
  const pick = <T,>(v: unknown, list: T[], d: T) => (list.includes(v as T) ? (v as T) : d);
  const ms = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(60000, Math.max(0, v))) : d);
  const url = typeof o.url === 'string' && /^(https?:|mailto:)/i.test(o.url.trim()) ? o.url.trim().slice(0, 2000) : '';
  const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, MAX_EXPR) : '');
  const list = (v: unknown) => (depth < MAX_NESTING - 1 && Array.isArray(v) ? v.slice(0, MAX_ACTIONS).map((a) => parseAction(a, depth + 1)).filter((a): a is ProtoAction => !!a) : []);
  const bz = Array.isArray(o.bezier) && o.bezier.length === 4 && o.bezier.every((v) => typeof v === 'number' && Number.isFinite(v)) ? o.bezier : null;
  return {
    action: pick(o.action, ACTIONS, 'NAVIGATE'),
    dest: ref(o.dest),
    url,
    transition: pick(o.transition, TRANSITIONS, 'INSTANT'),
    direction: pick(o.direction, DIRECTIONS, 'LEFT'),
    duration: ms(o.duration, 300),
    easing: pick(o.easing, EASINGS, 'EASE_OUT'),
    // x values stay in 0..1 so the curve is a function of time.
    bezier: bz ? [Math.min(1, Math.max(0, bz[0])), Math.min(5, Math.max(-5, bz[1])), Math.min(1, Math.max(0, bz[2])), Math.min(5, Math.max(-5, bz[3]))] : [0.25, 0.1, 0.25, 1],
    overlayPosition: pick(o.overlayPosition, OVERLAY_POSITIONS, 'CENTER'),
    overlayCloseOutside: o.overlayCloseOutside !== false,
    overlayDim: o.overlayDim !== false,
    variable: ref(o.variable),
    expr: text(o.expr),
    collection: ref(o.collection),
    mode: ref(o.mode),
    cond: text(o.cond),
    then: list(o.then),
    otherwise: list(o.otherwise),
  };
}

function parseInteraction(x: unknown): Interaction | null {
  const o = x as Interaction & Partial<ProtoAction>;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string') return null;
  // Files from before several actions per interaction keep the action on the interaction itself.
  const actions = Array.isArray(o.actions) ? o.actions.slice(0, MAX_ACTIONS).map((a) => parseAction(a, 0)).filter((a): a is ProtoAction => !!a) : [parseAction(o, 0)!];
  return {
    id: o.id.slice(0, 64),
    trigger: TRIGGERS.includes(o.trigger) ? o.trigger : 'CLICK',
    delay: typeof o.delay === 'number' && Number.isFinite(o.delay) ? Math.round(Math.min(60000, Math.max(0, o.delay))) : 800,
    key: typeof o.key === 'string' ? o.key.slice(0, 40) : '',
    actions,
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
  /** Key of the library it was copied from ('' for the file's own). */
  lib: string;
}

/**
 * A library a file uses. Its LIBRARY node (a child of the document, never on
 * a page) holds copies of the library's components that the file uses; its
 * styles and variable collections are copied into the document's lists.
 * Copies keep the library's ids, prefixed with the library's key.
 */
/**
 * DOCUMENT of a branch: the main file it came from and the version (in the
 * branch's own history) holding the main file as it was when they last met,
 * the common base for comparing and merging.
 */
export interface BranchRef {
  /** The main file's key. */
  main: string;
  mainName: string;
  /** The branch's own name. */
  name: string;
  /** Version id, in this branch's history, of the common base. */
  base: string;
  /** When the branch was created (ms). */
  at: number;
}

export interface LibraryRef {
  /** The library's key: the key of the file that publishes it. */
  key: string;
  /** The published version the copies come from. */
  version: string;
  /** When that version was published (ms). */
  at: number;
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
  /** Key of the library it was copied from ('' for the file's own). */
  lib: string;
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

export const CONTAINER_TYPES: NodeType[] = ['DOCUMENT', 'PAGE', 'SECTION', 'FRAME', 'GROUP', 'BOOLEAN', 'LIBRARY'];
/**
 * Where screens live: the page, or a section on it (sections organise the
 * page and may nest). Frames directly on a board are a prototype's screens.
 */
export const isBoard = (n: IodNode | undefined | null) => !!n && (n.type === 'PAGE' || n.type === 'SECTION');
/** Groups and booleans: their box follows their children and scales them. */
export const isGroupLike = (n: IodNode | undefined) => !!n && (n.type === 'GROUP' || n.type === 'BOOLEAN');
export const isContainer = (n: IodNode) => CONTAINER_TYPES.includes(n.type);
export const isLayer = (n: IodNode) => n.type !== 'DOCUMENT' && n.type !== 'PAGE' && n.type !== 'LIBRARY';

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
  LIBRARY: 'Biblioteca',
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

/** Children in drawing order (last on top); auto layout frames can stack the first on top. */
export const paintOrder = (n: IodNode): string[] => (n.reverseZ && n.type === 'FRAME' && n.layoutMode !== 'NONE' ? [...n.children].reverse() : n.children);

/** How far a layer's stroke reaches outside its box (brushes and width profiles included). */
export function strokeMargin(n: IodNode): number {
  if (!n.strokes.some((s) => s.visible) || n.type === 'TEXT' || n.type === 'GROUP') return 0;
  const weight = n.strokeSides.length === 4 ? Math.max(...n.strokeSides) : n.strokeWeight;
  if (weight <= 0) return 0;
  const open = n.type === 'LINE' || (n.type === 'VECTOR' && !n.closed);
  if (n.type === 'VECTOR' || n.type === 'LINE') {
    const widest = n.strokeWidths.length >= 2 ? Math.max(...n.strokeWidths) : 1;
    const brush = n.brush === 'ROUGH' ? 1.35 : n.brush === 'SCATTER' ? 2 : 1;
    const arrow = n.type === 'LINE' && n.arrowEnd ? Math.max(8, weight * 4) * 0.6 : 0;
    return Math.ceil(Math.max(arrow, (weight / 2) * widest * brush));
  }
  return Math.ceil(open || n.strokeAlign === 'CENTER' ? weight / 2 : n.strokeAlign === 'OUTSIDE' ? weight : 0);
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
    overflow: 'NONE',
    scrollBehavior: 'SCROLLS',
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
    layoutWrap: false,
    counterSpacing: 10,
    counterSpaceBetween: false,
    strokesIncluded: false,
    reverseZ: false,
    gridColumns: [],
    gridRows: [],
    minW: null,
    maxW: null,
    minH: null,
    maxH: null,
    gridRow: null,
    gridCol: null,
    gridRowSpan: 1,
    gridColSpan: 1,
    gridAlignH: 'MIN',
    gridAlignV: 'MIN',
    sizingH: type === 'TEXT' ? 'HUG' : 'FIXED',
    sizingV: type === 'TEXT' ? 'HUG' : 'FIXED',
    layoutAbsolute: false,
    constraintH: 'MIN',
    constraintV: 'MIN',
    pointCount: type === 'STAR' ? 5 : 3,
    innerRadius: 0.38,
    arrowEnd: false,
    brush: 'NONE',
    strokeWidths: [],
    points: [],
    closed: false,
    contours: [],
    windingRule: 'NONZERO',
    booleanOp: 'UNION',
    booleanPath: '',
    text: '',
    fontFamily: DEFAULT_FONT,
    fontSize: 16,
    fontWeight: 400,
    lineHeight: 1.25,
    textAlign: 'LEFT',
    textAutoResize: 'WIDTH_AND_HEIGHT',
    textAlignVertical: 'TOP',
    italic: false,
    letterSpacing: 0,
    paragraphSpacing: 0,
    textDecoration: 'NONE',
    textCase: 'ORIGINAL',
    listType: 'NONE',
    textTruncate: false,
    maxLines: 0,
    runs: [],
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
    library: null,
    branch: null,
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
const IMAGE_URL = /^data:(image\/(png|jpeg|gif|webp)|video\/(mp4|webm));base64,[A-Za-z0-9+/=]+$/;
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

/** Text runs from a file: in range, in order, without overlaps, each style value checked. */
function parseRuns(raw: unknown[], len: number): TextRun[] {
  const out: TextRun[] = [];
  let at = 0;
  for (const r of raw.slice(0, MAX_RUNS) as Partial<TextRun>[]) {
    if (!r || typeof r !== 'object' || !r.style || typeof r.style !== 'object') continue;
    const start = Math.max(at, Math.round(num(r.start, -1)));
    const end = Math.min(len, Math.round(num(r.end, -1)));
    if (!(start >= 0 && end > start)) continue;
    const s = r.style as Record<string, unknown>;
    const style: Partial<RunStyle> = {};
    if (typeof s.fontFamily === 'string' && cleanFamily(s.fontFamily)) style.fontFamily = cleanFamily(s.fontFamily);
    if (typeof s.fontSize === 'number' && Number.isFinite(s.fontSize)) style.fontSize = Math.min(5000, Math.max(1, s.fontSize));
    if (typeof s.fontWeight === 'number' && Number.isFinite(s.fontWeight)) style.fontWeight = Math.min(900, Math.max(100, Math.round(s.fontWeight / 100) * 100));
    if (typeof s.italic === 'boolean') style.italic = s.italic;
    if (typeof s.letterSpacing === 'number' && Number.isFinite(s.letterSpacing)) style.letterSpacing = Math.min(1000, Math.max(-1000, s.letterSpacing));
    if (TEXT_DECORATIONS.includes(s.textDecoration as TextDecoration)) style.textDecoration = s.textDecoration as TextDecoration;
    if (TEXT_CASES.includes(s.textCase as TextCase)) style.textCase = s.textCase as TextCase;
    if (typeof s.color === 'string' && HEX.test(s.color)) style.color = s.color.toLowerCase();
    if (typeof s.colorOpacity === 'number' && Number.isFinite(s.colorOpacity)) style.colorOpacity = Math.min(1, Math.max(0, s.colorOpacity));
    if (LIST_TYPES.includes(s.listType as ListType)) style.listType = s.listType as ListType;
    if (!Object.keys(style).length) continue;
    out.push({ start, end, style });
    at = end;
  }
  return out;
}
const ALIGNS: LayoutAlign[] = ['MIN', 'CENTER', 'MAX'];
const COUNTER_ALIGNS: CounterAlign[] = ['MIN', 'CENTER', 'MAX', 'BASELINE'];
const TRACK_SIZES: GridTrack['size'][] = ['FLEX', 'FIXED', 'HUG'];
function parseTracks(v: unknown): GridTrack[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, MAX_GRID_TRACKS)
    .filter((t): t is GridTrack => !!t && typeof t === 'object')
    .map((t) => ({ size: oneOf(t.size, TRACK_SIZES, 'FLEX'), value: Math.min(1e4, Math.max(0, num(t.value, 1))) }));
}
const limit = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(1e5, v) : null);
const cell = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < MAX_GRID_TRACKS ? v : null);
const span = (v: unknown) => Math.min(MAX_GRID_TRACKS, Math.max(1, Math.round(num(v, 1))));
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
    const p: Paint = { ...base, imageRef: x.imageRef, scaleMode: oneOf(x.scaleMode, SCALE_MODES, 'FILL') };
    const rot = Math.round(num(x.imageRotation, 0) / 90) * 90;
    if (rot % 360) p.imageRotation = ((rot % 360) + 360) % 360;
    if (Array.isArray(x.crop) && x.crop.length === 4 && x.crop.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      const [cx, cy, cw, ch] = x.crop.map((v) => Math.min(1000, Math.max(-1000, v)));
      if (cw > 0.001 && ch > 0.001) p.crop = [cx, cy, cw, ch];
    }
    if (typeof x.tileScale === 'number' && Number.isFinite(x.tileScale)) p.tileScale = Math.min(100, Math.max(0.01, x.tileScale));
    if (x.filters && typeof x.filters === 'object') {
      const fl = noFilters();
      for (const k of FILTER_KEYS) fl[k] = Math.min(1, Math.max(-1, num((x.filters as unknown as Record<string, unknown>)[k], 0)));
      if (hasFilters(fl)) p.filters = fl;
    }
    return p;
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
      fontFamily: typeof f.fontFamily === 'string' && cleanFamily(f.fontFamily) ? cleanFamily(f.fontFamily) : DEFAULT_FONT,
      fontSize: Math.max(1, num(f.fontSize, 16)),
      fontWeight: Math.min(900, Math.max(100, num(f.fontWeight, 400))),
      lineHeight: Math.max(0.5, num(f.lineHeight, 1.25)),
    },
    effects: x.type === 'EFFECT' && Array.isArray(x.effects) ? x.effects.map(parseEffect).filter((e): e is Effect => !!e).slice(0, 20) : [],
    lib: ref(x.lib),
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
  return { id: o.id.slice(0, 64), name: o.name.slice(0, 100), modes, variables, lib: ref(o.lib) };
}

function parseBranchRef(x: unknown): BranchRef | null {
  const o = x as BranchRef;
  if (!o || typeof o !== 'object' || typeof o.main !== 'string' || !o.main || typeof o.base !== 'string' || !o.base) return null;
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  return { main: o.main.slice(0, 80), mainName: str(o.mainName, 200), name: str(o.name, 200) || 'Branch', base: o.base.slice(0, 80), at: typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : 0 };
}

function parseLibraryRef(x: unknown): LibraryRef | null {
  const o = x as LibraryRef;
  if (!o || typeof o !== 'object' || typeof o.key !== 'string' || !o.key) return null;
  return { key: o.key.slice(0, 80), version: ref(o.version), at: typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : 0 };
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
      overflow: n.type === 'FRAME' ? oneOf(n.overflow, OVERFLOWS, 'NONE') : 'NONE',
      scrollBehavior: oneOf(n.scrollBehavior, SCROLL_BEHAVIORS, 'SCROLLS'),
      layoutMode: n.type === 'FRAME' && ['HORIZONTAL', 'VERTICAL', 'GRID'].includes(n.layoutMode) ? n.layoutMode : 'NONE',
      layoutWrap: !!n.layoutWrap,
      counterSpacing: Math.min(1e4, Math.max(-1e4, num(n.counterSpacing, 10))),
      counterSpaceBetween: !!n.counterSpaceBetween,
      strokesIncluded: !!n.strokesIncluded,
      reverseZ: !!n.reverseZ,
      gridColumns: n.type === 'FRAME' ? parseTracks(n.gridColumns) : [],
      gridRows: n.type === 'FRAME' ? parseTracks(n.gridRows) : [],
      minW: limit(n.minW),
      maxW: limit(n.maxW),
      minH: limit(n.minH),
      maxH: limit(n.maxH),
      gridRow: cell(n.gridRow),
      gridCol: cell(n.gridCol),
      gridRowSpan: span(n.gridRowSpan),
      gridColSpan: span(n.gridColSpan),
      gridAlignH: oneOf(n.gridAlignH, ALIGNS, 'MIN'),
      gridAlignV: oneOf(n.gridAlignV, ALIGNS, 'MIN'),
      itemSpacing: Math.min(1e4, Math.max(-1e4, num(n.itemSpacing, 10))),
      spaceBetween: !!n.spaceBetween,
      paddingTop: Math.min(1e4, Math.max(0, num(n.paddingTop, 10))),
      paddingRight: Math.min(1e4, Math.max(0, num(n.paddingRight, 10))),
      paddingBottom: Math.min(1e4, Math.max(0, num(n.paddingBottom, 10))),
      paddingLeft: Math.min(1e4, Math.max(0, num(n.paddingLeft, 10))),
      primaryAlign: oneOf(n.primaryAlign, ALIGNS, 'MIN'),
      counterAlign: oneOf(n.counterAlign, COUNTER_ALIGNS, 'MIN'),
      sizingH: oneOf(n.sizingH, SIZINGS, def.sizingH),
      sizingV: oneOf(n.sizingV, SIZINGS, def.sizingV),
      layoutAbsolute: !!n.layoutAbsolute,
      constraintH: oneOf(n.constraintH, CONSTRAINTS, 'MIN'),
      constraintV: oneOf(n.constraintV, CONSTRAINTS, 'MIN'),
      effects: Array.isArray(n.effects) ? n.effects.map(parseEffect).filter((e): e is Effect => !!e).slice(0, 20) : [],
      pointCount: Math.min(60, Math.max(3, Math.round(num(n.pointCount, def.pointCount)))),
      innerRadius: Math.min(1, Math.max(0.01, num(n.innerRadius, def.innerRadius))),
      arrowEnd: !!n.arrowEnd,
      brush: oneOf(n.brush, BRUSHES, 'NONE'),
      strokeWidths: Array.isArray(n.strokeWidths) && n.strokeWidths.length >= 2 ? n.strokeWidths.slice(0, MAX_WIDTH_STOPS).map((v) => Math.min(MAX_WIDTH_FACTOR, Math.max(0, num(v, 1)))) : [],
      points: n.type === 'VECTOR' ? points : [],
      closed: !!n.closed,
      contours:
        n.type === 'VECTOR' && Array.isArray(n.contours)
          ? n.contours.filter((c) => c && Array.isArray(c.points)).slice(0, 500).map((c) => ({ points: c.points.filter((q) => q && typeof q === 'object').map(pt), closed: !!c.closed }))
          : [],
      windingRule: oneOf(n.windingRule, WINDING_RULES, 'NONZERO'),
      booleanOp: oneOf(n.booleanOp, BOOLEAN_OPS, 'UNION'),
      booleanPath: n.type === 'BOOLEAN' && typeof n.booleanPath === 'string' && PATH_DATA.test(n.booleanPath) ? n.booleanPath : '',
      text: typeof n.text === 'string' ? n.text : '',
      fontFamily: typeof n.fontFamily === 'string' && cleanFamily(n.fontFamily) ? cleanFamily(n.fontFamily) : DEFAULT_FONT,
      fontSize: Math.max(1, num(n.fontSize, 16)),
      fontWeight: Math.min(900, Math.max(100, num(n.fontWeight, 400))),
      lineHeight: Math.max(0.5, num(n.lineHeight, 1.25)),
      textAlign: oneOf(n.textAlign, TEXT_ALIGNS, 'LEFT'),
      textAutoResize: n.textAutoResize === 'HEIGHT' || n.textAutoResize === 'NONE' ? n.textAutoResize : 'WIDTH_AND_HEIGHT',
      textAlignVertical: oneOf(n.textAlignVertical, TEXT_ALIGNS_V, 'TOP'),
      italic: n.italic === true,
      letterSpacing: Math.min(1000, Math.max(-1000, num(n.letterSpacing, 0))),
      paragraphSpacing: Math.min(10000, Math.max(0, num(n.paragraphSpacing, 0))),
      textDecoration: oneOf(n.textDecoration, TEXT_DECORATIONS, 'NONE'),
      textCase: oneOf(n.textCase, TEXT_CASES, 'ORIGINAL'),
      listType: oneOf(n.listType, LIST_TYPES, 'NONE'),
      textTruncate: n.textTruncate === true,
      maxLines: Math.min(10000, Math.max(0, Math.round(num(n.maxLines, 0)))),
      runs: n.type === 'TEXT' && Array.isArray(n.runs) ? parseRuns(n.runs, typeof n.text === 'string' ? n.text.length : 0) : [],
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
      library: n.type === 'LIBRARY' ? parseLibraryRef(n.library) : null,
      branch: n.type === 'DOCUMENT' ? parseBranchRef(n.branch) : null,
    };
  }
  const root = nodes[src.root];
  if (!root || root.type !== 'DOCUMENT') throw new Error('Documento IOD sem raiz.');
  // Keep only children that exist and point back to their parent.
  for (const n of Object.values(nodes)) n.children = n.children.filter((c) => nodes[c] && nodes[c].parent === n.id);
  if (!root.children.some((c) => nodes[c].type === 'PAGE')) throw new Error('Documento IOD sem páginas.');
  return { root: src.root, nodes, images };
}
