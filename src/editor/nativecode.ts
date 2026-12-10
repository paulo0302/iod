// Dev Mode: a layer as SwiftUI (iOS) or Jetpack Compose (Android) code.
// A starting point for the developer: the layer and what it holds (stacks
// for auto layout, layered boxes otherwise), with sizes, colours, corners,
// borders, shadows and text. Vectors and pictures become named assets to
// export. Values tied to a variable or style name it in a comment.
import { DocStore } from '../doc/store';
import { Effect, IodNode, Paint, isGroupLike } from '../doc/types';
import { isAutoLayout } from './layout';
import { styleById } from './styles';
import { findVar } from './variables';

export type NativeLang = 'swiftui' | 'compose';

/** How much of a subtree is written out. */
const MAX_DEPTH = 6;
const MAX_NODES = 80;

const r2 = (v: number) => Math.round(v * 100) / 100;
const n2 = (v: number) => String(r2(v));
const quote = (s: string) => JSON.stringify(s);
/** An identifier-like asset name from a layer name. */
const assetName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase() || 'asset';

const rgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

function swiftColor(hex: string, opacity: number): string {
  const [r, g, b] = rgb(hex).map((v) => r2(v / 255));
  return `Color(red: ${r}, green: ${g}, blue: ${b}${opacity < 1 ? `, opacity: ${r2(opacity)}` : ''})`;
}
function composeColor(hex: string, opacity: number): string {
  const a = Math.round(Math.max(0, Math.min(1, opacity)) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `Color(0x${a}${hex.slice(1).toUpperCase()})`;
}

const visiblePaints = (list: Paint[]) => list.filter((p) => p.visible);
const shadowsOf = (n: IodNode) => n.effects.filter((e): e is Effect => e.visible && e.type === 'DROP_SHADOW');

/** The variable or style a value comes from, as a short note. */
function noteFor(store: DocStore, n: IodNode, key: string, styleId?: string): string {
  const id = n.varBindings[key];
  const v = id ? findVar(store, id) : null;
  if (v) return v.v.name;
  const st = styleId ? styleById(store, styleId) : undefined;
  return st?.name ?? '';
}

class Writer {
  private count = 0;
  private out: string[] = [];
  constructor(
    private store: DocStore,
    private lang: NativeLang,
  ) {}

  private line(depth: number, s: string) {
    this.out.push('    '.repeat(depth) + s);
  }

  text(id: string): string {
    this.node(id, 0, true);
    if (this.count >= MAX_NODES) this.out.push('// … (camadas restantes omitidas)');
    return this.out.join('\n');
  }

  private color(p: Paint): string {
    return this.lang === 'swiftui' ? swiftColor(p.color, p.opacity) : composeColor(p.color, p.opacity);
  }

  /** A fill as a SwiftUI ShapeStyle / Compose Brush or Color. */
  private fill(n: IodNode, p: Paint): string {
    if (p.type === 'SOLID') return this.color(p);
    if (p.type === 'IMAGE') return '';
    const stops = p.stops ?? [];
    const h = p.handles ?? [0, 0.5, 1, 0.5];
    if (this.lang === 'swiftui') {
      const list = stops.map((s) => `.init(color: ${swiftColor(s.color, s.opacity * p.opacity)}, location: ${r2(s.pos)})`).join(', ');
      if (p.type === 'GRADIENT_LINEAR') return `LinearGradient(stops: [${list}], startPoint: UnitPoint(x: ${r2(h[0])}, y: ${r2(h[1])}), endPoint: UnitPoint(x: ${r2(h[2])}, y: ${r2(h[3])}))`;
      const r = Math.hypot((h[2] - h[0]) * n.w, (h[3] - h[1]) * n.h);
      return `RadialGradient(stops: [${list}], center: UnitPoint(x: ${r2(h[0])}, y: ${r2(h[1])}), startRadius: 0, endRadius: ${n2(r)})`;
    }
    const list = stops.map((s) => `${r2(s.pos)}f to ${composeColor(s.color, s.opacity * p.opacity)}`).join(', ');
    if (p.type === 'GRADIENT_LINEAR') return `Brush.linearGradient(${list}, start = Offset(${n2(h[0] * n.w)}f, ${n2(h[1] * n.h)}f), end = Offset(${n2(h[2] * n.w)}f, ${n2(h[3] * n.h)}f))`;
    const r = Math.hypot((h[2] - h[0]) * n.w, (h[3] - h[1]) * n.h);
    return `Brush.radialGradient(${list}, center = Offset(${n2(h[0] * n.w)}f, ${n2(h[1] * n.h)}f), radius = ${n2(r)}f)`;
  }

  private node(id: string, depth: number, top: boolean) {
    const n = this.store.get(id);
    if (!n || !n.visible || this.count >= MAX_NODES) return;
    if (depth > MAX_DEPTH) return this.line(depth, `// ${n.name}: camadas mais fundas omitidas`);
    this.count++;
    if (this.lang === 'swiftui') this.swift(n, depth, top);
    else this.compose(n, depth, top);
  }

  private kids(n: IodNode): string[] {
    return n.children.filter((c) => this.store.get(c)?.visible);
  }

  // ---- SwiftUI --------------------------------------------------------------------

  private swift(n: IodNode, d: number, top: boolean) {
    const mods: string[] = [];
    const fills = visiblePaints(n.fills);
    const strokes = n.strokeWeight > 0 ? visiblePaints(n.strokes) : [];
    const radius = n.type === 'RECTANGLE' || n.type === 'FRAME' ? n.cornerRadius : 0;
    const shape = n.type === 'ELLIPSE' ? 'Ellipse()' : radius > 0 ? `RoundedRectangle(cornerRadius: ${n2(radius)})` : 'Rectangle()';
    const note = (key: string, styleId?: string) => {
      const t = noteFor(this.store, n, key, styleId);
      return t ? ` // ${t}` : '';
    };
    const frame = () => mods.push(`.frame(width: ${n2(n.w)}, height: ${n2(n.h)})`);
    const place = () => {
      if (!top && !this.inStack(n)) mods.push(`.offset(x: ${n2(n.x)}, y: ${n2(n.y)})`);
    };
    const finish = () => {
      for (const s of strokes) if (s.type === 'SOLID') mods.push(`.overlay(${shape}.stroke(${this.color(s)}, lineWidth: ${n2(n.strokeWeight)}))${note('stroke', n.strokeStyle)}`);
      for (const e of shadowsOf(n)) mods.push(`.shadow(color: ${swiftColor(e.color, e.opacity)}, radius: ${n2(e.blur / 2)}, x: ${n2(e.x)}, y: ${n2(e.y)})`);
      if (n.opacity < 1) mods.push(`.opacity(${r2(n.opacity)})`);
      if (n.rotation) mods.push(`.rotationEffect(.degrees(${n2(-n.rotation)}))`);
      place();
      for (const m of mods) this.line(d + 1, m);
    };

    if (n.type === 'TEXT') {
      this.line(d, `Text(${quote(n.text)})`);
      const weight = n.fontWeight >= 900 ? 'black' : n.fontWeight >= 800 ? 'heavy' : n.fontWeight >= 700 ? 'bold' : n.fontWeight >= 600 ? 'semibold' : n.fontWeight >= 500 ? 'medium' : n.fontWeight >= 400 ? 'regular' : n.fontWeight >= 300 ? 'light' : 'thin';
      mods.push(`.font(.custom(${quote(n.fontFamily)}, size: ${n2(n.fontSize)}).weight(.${weight}))${note('fontSize', n.textStyle)}`);
      if (n.italic) mods.push('.italic()');
      if (n.letterSpacing) mods.push(`.kerning(${n2(n.letterSpacing)})`);
      if (n.lineHeight !== 1.25) mods.push(`.lineSpacing(${n2(Math.max(0, n.lineHeight - 1.2) * n.fontSize)})`);
      if (n.textAlign !== 'LEFT') mods.push(`.multilineTextAlignment(.${n.textAlign === 'CENTER' ? 'center' : n.textAlign === 'RIGHT' ? 'trailing' : 'leading'})`);
      if (fills[0]?.type === 'SOLID') mods.push(`.foregroundStyle(${this.color(fills[0])})${note('fill', n.fillStyle)}`);
      if (n.textAutoResize === 'NONE') frame();
      return finish();
    }
    if (n.type === 'VECTOR' || n.type === 'BOOLEAN' || n.type === 'STAR' || n.type === 'POLYGON' || n.type === 'LINE') {
      this.line(d, `Image(${quote(assetName(n.name))}) // ${n.type === 'LINE' ? 'Linha' : 'Vetor'}: exporte como SVG ou PDF`);
      frame();
      return finish();
    }
    const image = fills.find((p) => p.type === 'IMAGE');
    const kids = isGroupLike(n) || n.type === 'FRAME' || n.type === 'SECTION' ? this.kids(n) : [];
    if (kids.length) {
      const auto = isAutoLayout(n) && n.layoutMode !== 'GRID';
      const horizontal = n.layoutMode === 'HORIZONTAL';
      const align = horizontal ? { MIN: '.top', CENTER: '.center', MAX: '.bottom', BASELINE: '.firstTextBaseline' }[n.counterAlign] : { MIN: '.leading', CENTER: '.center', MAX: '.trailing', BASELINE: '.leading' }[n.counterAlign];
      if (auto) this.line(d, `${horizontal ? 'HStack' : 'VStack'}(alignment: ${align}, spacing: ${n.spaceBetween ? 0 : n2(n.itemSpacing)}) {${note('itemSpacing')}`);
      else this.line(d, 'ZStack(alignment: .topLeading) {');
      kids.forEach((c, i) => {
        if (auto && n.spaceBetween && i > 0) this.line(d + 1, 'Spacer()');
        this.node(c, d + 1, false);
      });
      this.line(d, '}');
      const pad = [n.paddingTop, n.paddingLeft, n.paddingBottom, n.paddingRight];
      if (auto && pad.some((v) => v)) mods.push(pad.every((v) => v === pad[0]) ? `.padding(${n2(pad[0])})` : `.padding(EdgeInsets(top: ${n2(pad[0])}, leading: ${n2(pad[1])}, bottom: ${n2(pad[2])}, trailing: ${n2(pad[3])}))`);
      if (!auto || n.sizingH === 'FIXED' || n.sizingV === 'FIXED') mods.push(n.sizingH === 'FILL' ? '.frame(maxWidth: .infinity)' : `.frame(width: ${n2(n.w)}, height: ${n2(n.h)}, alignment: .topLeading)`);
      for (const f of fills) if (f.type !== 'IMAGE') mods.push(`.background(${this.fill(n, f)}${radius > 0 ? `, in: ${shape}` : ''})${note('fill', n.fillStyle)}`);
      if (n.clipsContent && n.type === 'FRAME') mods.push(`.clipShape(${shape})`);
      return finish();
    }
    if (image) {
      this.line(d, `Image(${quote(assetName(n.name))})`);
      mods.push('.resizable()', image.scaleMode === 'FIT' ? '.scaledToFit()' : '.scaledToFill()');
      frame();
      if (radius > 0 || n.type === 'ELLIPSE') mods.push(`.clipShape(${shape})`);
      return finish();
    }
    if (n.type === 'GROUP') return;
    const f = fills.find((p) => p.type !== 'IMAGE');
    this.line(d, `${shape}${f ? `\n${'    '.repeat(d + 1)}.fill(${this.fill(n, f)})${note('fill', n.fillStyle)}` : ''}`);
    frame();
    finish();
  }

  /** Inside an auto layout parent (placed by the stack, not by offsets). */
  private inStack(n: IodNode): boolean {
    const p = this.store.get(n.parent);
    return !!p && isAutoLayout(p) && p.layoutMode !== 'GRID' && !n.layoutAbsolute;
  }

  // ---- Jetpack Compose ------------------------------------------------------------

  private compose(n: IodNode, d: number, top: boolean) {
    const mod: string[] = [];
    const fills = visiblePaints(n.fills);
    const strokes = n.strokeWeight > 0 ? visiblePaints(n.strokes) : [];
    const radius = n.type === 'RECTANGLE' || n.type === 'FRAME' ? n.cornerRadius : 0;
    const shape = n.type === 'ELLIPSE' ? 'CircleShape' : radius > 0 ? `RoundedCornerShape(${n2(radius)}.dp)` : 'RectangleShape';
    const note = (key: string, styleId?: string) => {
      const t = noteFor(this.store, n, key, styleId);
      return t ? ` /* ${t} */` : '';
    };
    if (!top && !this.inStack(n)) mod.push(`.offset(x = ${n2(n.x)}.dp, y = ${n2(n.y)}.dp)`);
    if (n.rotation) mod.push(`.rotate(${n2(-n.rotation)}f)`);
    if (n.opacity < 1) mod.push(`.alpha(${r2(n.opacity)}f)`);
    for (const e of shadowsOf(n)) mod.push(`.shadow(${n2(e.blur / 2)}.dp, ${shape})`);
    const size = () => mod.push(`.size(width = ${n2(n.w)}.dp, height = ${n2(n.h)}.dp)`);
    const decorate = () => {
      if (n.clipsContent && n.type === 'FRAME' && radius > 0) mod.push(`.clip(${shape})`);
      for (const f of fills)
        if (f.type !== 'IMAGE') {
          const v = this.fill(n, f);
          mod.push(`.background(${f.type === 'SOLID' ? `color = ${v}` : `brush = ${v}`}, shape = ${shape})${note('fill', n.fillStyle)}`);
        }
      for (const s of strokes) if (s.type === 'SOLID') mod.push(`.border(${n2(n.strokeWeight)}.dp, ${this.color(s)}, ${shape})${note('stroke', n.strokeStyle)}`);
    };
    const modifier = (extra: string[] = []) => {
      const all = [...mod, ...extra];
      return all.length ? `Modifier\n${all.map((m) => `${'    '.repeat(d + 2)}${m}`).join('\n')}` : 'Modifier';
    };

    if (n.type === 'TEXT') {
      const args = [quote(n.text)];
      if (fills[0]?.type === 'SOLID') args.push(`color = ${this.color(fills[0])}${note('fill', n.fillStyle)}`);
      args.push(`fontSize = ${n2(n.fontSize)}.sp${note('fontSize', n.textStyle)}`, `fontWeight = FontWeight.W${Math.round(n.fontWeight / 100) * 100}`, `fontFamily = FontFamily(Font(R.font.${assetName(n.fontFamily)}))`);
      if (n.italic) args.push('fontStyle = FontStyle.Italic');
      if (n.letterSpacing) args.push(`letterSpacing = ${n2(n.letterSpacing)}.sp`);
      args.push(`lineHeight = ${n2(n.lineHeight * n.fontSize)}.sp`);
      if (n.textAlign !== 'LEFT') args.push(`textAlign = TextAlign.${n.textAlign === 'CENTER' ? 'Center' : n.textAlign === 'RIGHT' ? 'End' : 'Justify'}`);
      if (n.textAutoResize === 'NONE') size();
      if (mod.length) args.push(`modifier = ${modifier()}`);
      this.line(d, 'Text(');
      for (const a of args) this.line(d + 1, `${a},`);
      this.line(d, ')');
      return;
    }
    if (n.type === 'VECTOR' || n.type === 'BOOLEAN' || n.type === 'STAR' || n.type === 'POLYGON' || n.type === 'LINE') {
      size();
      this.line(d, `Image( // ${n.type === 'LINE' ? 'Linha' : 'Vetor'}: exporte como SVG e importe como Vector Drawable`);
      this.line(d + 1, `painter = painterResource(R.drawable.${assetName(n.name)}),`);
      this.line(d + 1, 'contentDescription = null,');
      this.line(d + 1, `modifier = ${modifier()},`);
      this.line(d, ')');
      return;
    }
    const image = fills.find((p) => p.type === 'IMAGE');
    const kids = isGroupLike(n) || n.type === 'FRAME' || n.type === 'SECTION' ? this.kids(n) : [];
    if (kids.length) {
      const auto = isAutoLayout(n) && n.layoutMode !== 'GRID';
      const horizontal = n.layoutMode === 'HORIZONTAL';
      if (!auto || n.sizingH === 'FIXED' || n.sizingV === 'FIXED') size();
      else if (n.sizingH === 'FILL') mod.push('.fillMaxWidth()');
      decorate();
      const pad = [n.paddingLeft, n.paddingTop, n.paddingRight, n.paddingBottom];
      if (auto && pad.some((v) => v)) mod.push(pad.every((v) => v === pad[0]) ? `.padding(${n2(pad[0])}.dp)` : `.padding(start = ${n2(pad[0])}.dp, top = ${n2(pad[1])}.dp, end = ${n2(pad[2])}.dp, bottom = ${n2(pad[3])}.dp)`);
      if (auto) {
        const main = n.spaceBetween ? 'Arrangement.SpaceBetween' : `Arrangement.spacedBy(${n2(n.itemSpacing)}.dp${n.primaryAlign === 'CENTER' ? ', Alignment.CenterHorizontally' : ''})`;
        const cross = horizontal ? `Alignment.${{ MIN: 'Top', CENTER: 'CenterVertically', MAX: 'Bottom', BASELINE: 'Top' }[n.counterAlign]}` : `Alignment.${{ MIN: 'Start', CENTER: 'CenterHorizontally', MAX: 'End', BASELINE: 'Start' }[n.counterAlign]}`;
        this.line(d, `${horizontal ? 'Row' : 'Column'}(`);
        this.line(d + 1, `modifier = ${modifier()},`);
        this.line(d + 1, `${horizontal ? 'horizontalArrangement' : 'verticalArrangement'} = ${main},${note('itemSpacing')}`);
        this.line(d + 1, `${horizontal ? 'verticalAlignment' : 'horizontalAlignment'} = ${cross},`);
        this.line(d, ') {');
      } else {
        this.line(d, 'Box(');
        this.line(d + 1, `modifier = ${modifier()},`);
        this.line(d, ') {');
      }
      for (const c of kids) this.node(c, d + 1, false);
      this.line(d, '}');
      return;
    }
    if (image) {
      size();
      if (radius > 0 || n.type === 'ELLIPSE') mod.push(`.clip(${shape})`);
      this.line(d, 'Image(');
      this.line(d + 1, `painter = painterResource(R.drawable.${assetName(n.name)}),`);
      this.line(d + 1, 'contentDescription = null,');
      this.line(d + 1, `contentScale = ContentScale.${image.scaleMode === 'FIT' ? 'Fit' : 'Crop'},`);
      this.line(d + 1, `modifier = ${modifier()},`);
      this.line(d, ')');
      return;
    }
    if (n.type === 'GROUP') return;
    size();
    decorate();
    this.line(d, `Box(modifier = ${modifier()})`);
  }
}

/** A layer and what it holds as SwiftUI or Jetpack Compose code. */
export function nativeCode(store: DocStore, id: string, lang: NativeLang): string {
  return new Writer(store, lang).text(id);
}
