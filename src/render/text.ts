// Text layout: lines of styled pieces, wrapped to the layer's width, with lists,
// alignment, paragraph spacing and truncation. Also caret and selection geometry.
import { Pt } from '../doc/geom';
import { baseStyle, caseChar, paragraphs } from '../doc/text';
import { FONT_STACK, IodNode, RunStyle } from '../doc/types';

const ctx = document.createElement('canvas').getContext('2d')!;

/** CSS font-family list for a family name (installed fonts are used by name). */
export const familyCss = (f: string) => FONT_STACK[f] ?? `"${f}", ${FONT_STACK.Inter}`;
export const styleFont = (s: Pick<RunStyle, 'italic' | 'fontWeight' | 'fontSize' | 'fontFamily'>) =>
  `${s.italic ? 'italic ' : ''}${s.fontWeight} ${s.fontSize}px ${familyCss(s.fontFamily)}`;

const widths = new Map<string, number>();
/** Width of a string in a style (letter spacing included), cached. */
export function measure(text: string, s: RunStyle): number {
  if (!text) return 0;
  const key = `${styleFont(s)}|${s.letterSpacing}|${text}`;
  let w = widths.get(key);
  if (w == null) {
    if (widths.size > 50000) widths.clear();
    ctx.font = styleFont(s);
    ctx.letterSpacing = `${s.letterSpacing}px`;
    w = ctx.measureText(text).width;
    widths.set(key, w);
  }
  return w;
}

const metricsCache = new Map<string, { asc: number; desc: number }>();
function metrics(s: RunStyle) {
  const font = styleFont(s);
  let m = metricsCache.get(font);
  if (!m) {
    ctx.font = font;
    ctx.letterSpacing = '0px';
    const t = ctx.measureText('Hgjy');
    m = { asc: t.fontBoundingBoxAscent || s.fontSize * 0.8, desc: t.fontBoundingBoxDescent || s.fontSize * 0.2 };
    if (metricsCache.size > 2000) metricsCache.clear();
    metricsCache.set(font, m);
  }
  return m;
}
/** Forget measurements (after fonts finish loading). */
export function resetTextCache() {
  widths.clear();
  metricsCache.clear();
}

export interface TextSeg {
  /** Characters [start, end) of the layer's text. */
  start: number;
  end: number;
  /** What is drawn (case applied). */
  text: string;
  /** Left edge in the line, after the line's own x. */
  x: number;
  w: number;
  /** Spaces inside, which grow when the line is justified. */
  spaces: number;
  style: RunStyle;
}
export interface TextLine {
  start: number;
  /** Excludes the paragraph's newline. */
  end: number;
  top: number;
  height: number;
  /** From the line's top. */
  baseline: number;
  /** Where the line's first piece starts. */
  x: number;
  /** Without trailing spaces. */
  width: number;
  /** Extra width per space (justified lines). */
  gap: number;
  segs: TextSeg[];
  marker: { text: string; x: number; style: RunStyle } | null;
  /** "…" drawn after a truncated last line. */
  ellipsis: { x: number; style: RunStyle } | null;
}
export interface TextLayout {
  lines: TextLine[];
  width: number;
  /** Height of the text itself. */
  height: number;
  /** Shift down inside a fixed box (vertical alignment). */
  offsetY: number;
  truncated: boolean;
}

/** Lay a text layer out (optionally as if some fields were different). */
export function layoutText(node: IodNode, override?: Partial<IodNode>): TextLayout {
  const n = override ? { ...node, ...override } : node;
  const text = n.text || '';
  // One style object per run, so pieces of the same run merge (and keep kerning).
  const base = baseStyle(n);
  const runStyles = n.runs.map((r) => ({ ...base, ...r.style }));
  const styleAt = (_: IodNode, i: number): RunStyle => {
    let lo = 0,
      hi = n.runs.length - 1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      const r = n.runs[m];
      if (i < r.start) hi = m - 1;
      else if (i >= r.end) lo = m + 1;
      else return runStyles[m];
    }
    return base;
  };
  const fixedW = n.textAutoResize !== 'WIDTH_AND_HEIGHT';
  const lines: TextLine[] = [];
  const paras = paragraphs(text);
  let y = 0,
    number = 0;
  let wordStart = true;
  // The shown character at i, with its case.
  const shown = (i: number, s: RunStyle) => {
    const c = text[i];
    const out = s.textCase === 'ORIGINAL' ? c : caseChar(c, s.textCase, wordStart);
    wordStart = /\s/.test(c);
    return out;
  };
  paras.forEach((para, pi) => {
    // An empty last paragraph has no character: it looks like the one before it, with the layer's own list.
    const ps = para.start < text.length ? styleAt(n, para.start) : { ...styleAt(n, Math.max(0, para.start - 1)), listType: base.listType };
    const list = ps.listType;
    number = list === 'NUMBER' ? number + 1 : 0;
    const indent = list !== 'NONE' ? Math.round(ps.fontSize * 1.6) : 0;
    const maxW = fixedW ? Math.max(1, n.w - indent) : Infinity;
    // Words: non-space characters plus the spaces after them, split where the style changes.
    type Piece = { start: number; end: number; text: string; style: RunStyle; w: number; spaces: number };
    const words: Piece[][] = [];
    let word: Piece[] = [];
    let inSpaces = false;
    wordStart = true;
    for (let i = para.start; i < para.end; i++) {
      const s = styleAt(n, i);
      const space = text[i] === ' ' || text[i] === '\t';
      if (!space && inSpaces) {
        words.push(word);
        word = [];
      }
      inSpaces = space;
      const last = word[word.length - 1];
      const c = shown(i, s);
      if (last && last.style === s) {
        last.end = i + 1;
        last.text += c;
        if (space) last.spaces++;
      } else word.push({ start: i, end: i + 1, text: c, style: s, w: 0, spaces: space ? 1 : 0 });
    }
    if (word.length) words.push(word);
    for (const w of words) for (const p of w) p.w = measure(p.text, p.style);

    let cur: Piece[] = [];
    let curW = 0;
    const flush = (end: number, lastOfPara: boolean) => {
      const segs: TextSeg[] = [];
      let x = 0;
      for (const p of cur) {
        segs.push({ start: p.start, end: p.end, text: p.text, x, w: p.w, spaces: p.spaces, style: p.style });
        x += p.w;
      }
      // Trailing spaces do not count for alignment.
      let width = x;
      const tail = segs[segs.length - 1];
      if (tail) {
        const trimmed = tail.text.replace(/[ \t]+$/, '');
        if (trimmed.length !== tail.text.length) width = tail.x + measure(trimmed, tail.style);
      }
      const styles = segs.length ? segs.map((s) => s.style) : [styleAt(n, Math.max(0, Math.min(text.length - 1, end - (end > para.start ? 1 : 0))))];
      const size = Math.max(...styles.map((s) => s.fontSize));
      const height = size * n.lineHeight;
      let asc = 0,
        desc = 0;
      for (const s of styles) {
        const m = metrics(s);
        asc = Math.max(asc, m.asc);
        desc = Math.max(desc, m.desc);
      }
      const start = segs[0]?.start ?? end;
      lines.push({
        start,
        end,
        top: y,
        height,
        baseline: (height - (asc + desc)) / 2 + asc,
        x: indent,
        width,
        gap: 0,
        segs,
        marker: start === para.start && list !== 'NONE' ? { text: list === 'BULLET' ? '•' : `${number}.`, x: 0, style: ps } : null,
        ellipsis: null,
      });
      // Justify every full line of a paragraph but its last.
      if (n.textAlign === 'JUSTIFIED' && fixedW && !lastOfPara) {
        const line = lines[lines.length - 1];
        const inner = segs.reduce((k, s, i) => k + (i === segs.length - 1 ? s.text.replace(/[ \t]+$/, '').split(/[ \t]/).length - 1 : s.spaces), 0);
        if (inner > 0) {
          line.gap = (maxW - width) / inner;
          let gx = 0;
          for (const s of segs) {
            s.x = gx;
            gx += s.w + s.spaces * line.gap;
          }
          line.width = maxW;
        }
      }
      y += height;
      cur = [];
      curW = 0;
    };
    for (const w of words) {
      const ww = w.reduce((k, p) => k + p.w, 0);
      const tail = w[w.length - 1];
      const bare = ww - (tail.spaces ? measure(tail.text.slice(tail.text.length - tail.spaces), tail.style) : 0);
      if (cur.length && curW + bare > maxW) flush(cur[cur.length - 1].end, false);
      if (!cur.length && bare > maxW) {
        // A word longer than the line: break it between characters.
        for (const p of w) {
          for (let i = 0; i < p.text.length; i++) {
            const c: Piece = { start: p.start + i, end: p.start + i + 1, text: p.text[i], style: p.style, w: measure(p.text[i], p.style), spaces: p.text[i] === ' ' ? 1 : 0 };
            if (cur.length && curW + c.w > maxW && c.text !== ' ') flush(c.start, false);
            const last = cur[cur.length - 1];
            if (last && last.style === c.style) {
              last.end = c.end;
              last.text += c.text;
              last.w = measure(last.text, last.style);
              last.spaces += c.spaces;
            } else cur.push(c);
            curW = cur.reduce((k, x) => k + x.w, 0);
          }
        }
        continue;
      }
      cur.push(...w.map((p) => ({ ...p })));
      curW += ww;
    }
    flush(para.end, true);
    if (pi < paras.length - 1) y += n.paragraphSpacing;
  });

  // Truncation: keep the lines that fit (or the line limit) and end with an ellipsis.
  let truncated = false;
  if (n.textTruncate && lines.length > 1) {
    let keep = lines.length;
    if (n.maxLines > 0) keep = Math.min(keep, n.maxLines);
    if (n.textAutoResize === 'NONE') keep = Math.min(keep, Math.max(1, lines.filter((l) => l.top + l.height <= n.h + 0.5).length));
    if (keep < lines.length) {
      truncated = true;
      lines.length = keep;
    }
  }
  if (n.textTruncate && lines.length) {
    const last = lines[lines.length - 1];
    const overflowsW = fixedW && last.width > n.w - last.x + 0.5;
    if (truncated || overflowsW) {
      truncated = true;
      const st = last.segs[last.segs.length - 1]?.style ?? baseStyle(n);
      const ew = measure('…', st);
      const avail = (fixedW ? n.w : Infinity) - last.x;
      // A truncated line is never justified.
      if (last.gap) {
        let gx = 0;
        for (const sg of last.segs) {
          sg.x = gx;
          gx += sg.w;
        }
        last.gap = 0;
      }
      // Drop characters from the end until the ellipsis fits.
      while (last.segs.length) {
        const s = last.segs[last.segs.length - 1];
        const t = s.text.replace(/[ \t]+$/, '');
        const w = s.x + measure(t, s.style);
        if (w + ew <= avail && t.length === s.text.length) break;
        if (t.length !== s.text.length) {
          s.text = t;
        } else s.text = s.text.slice(0, -1);
        s.end = s.start + s.text.length;
        s.w = measure(s.text, s.style);
        if (!s.text) last.segs.pop();
      }
      last.end = last.segs[last.segs.length - 1]?.end ?? last.start;
      last.width = (last.segs[last.segs.length - 1]?.x ?? 0) + (last.segs[last.segs.length - 1]?.w ?? 0);
      last.gap = 0;
      last.ellipsis = { x: last.width, style: st };
      last.width += ew;
    }
  }

  const contentW = Math.max(1, ...lines.map((l) => l.x + l.width));
  const boxW = fixedW ? n.w : contentW;
  for (const l of lines) {
    const indent = l.x;
    const room = boxW - l.x - l.width;
    if (n.textAlign === 'CENTER') l.x += room / 2;
    else if (n.textAlign === 'RIGHT') l.x += room;
    // The marker sits in the indent, just before the line.
    if (l.marker) l.marker.x = l.x - indent;
  }
  const last = lines[lines.length - 1];
  const height = last ? last.top + last.height : n.fontSize * n.lineHeight;
  const offsetY = n.textAutoResize === 'NONE' ? (n.h - height) * (n.textAlignVertical === 'CENTER' ? 0.5 : n.textAlignVertical === 'BOTTOM' ? 1 : 0) : 0;
  return { lines, width: Math.ceil(fixedW ? n.w : contentW), height, offsetY, truncated };
}

/** Size a text layer should have for its content (a fixed box keeps its own). */
export function textSize(n: IodNode, override?: Partial<IodNode>) {
  const t = override ? { ...n, ...override } : n;
  const l = layoutText(n, override);
  if (t.textAutoResize === 'NONE') return { w: t.w, h: t.h };
  return { w: l.width, h: Math.ceil(l.height) };
}

// ---- Caret and selection --------------------------------------------------

/** The line showing character position i (a position at a wrap goes to the next line). */
function lineOf(L: TextLayout, i: number) {
  for (let k = 0; k < L.lines.length; k++) {
    const l = L.lines[k];
    if (i < l.start) return Math.max(0, k - 1);
    if (i < l.end) return k;
    if (i === l.end && L.lines[k + 1]?.start !== i) return k;
  }
  return L.lines.length - 1;
}

/** x of position i inside a line (line-relative, before the line's own x). */
function xIn(l: TextLine, i: number) {
  for (const s of l.segs) {
    if (i >= s.start && i <= s.end) {
      const part = s.text.slice(0, i - s.start);
      return s.x + measure(part, s.style) + (part.match(/[ \t]/g)?.length ?? 0) * l.gap;
    }
  }
  const t = l.segs[l.segs.length - 1];
  return t ? t.x + t.w + t.spaces * l.gap : 0;
}

/** Caret for position i, in the layer's own coordinates. */
export function caretAt(L: TextLayout, i: number) {
  const l = L.lines[lineOf(L, i)];
  if (!l) return { x: 0, y: L.offsetY, h: 16 };
  return { x: l.x + xIn(l, i), y: l.top + L.offsetY, h: l.height };
}

/** The character position nearest a point in the layer's own coordinates. */
export function indexAt(L: TextLayout, p: Pt): number {
  if (!L.lines.length) return 0;
  const y = p.y - L.offsetY;
  const l = L.lines.find((x) => y < x.top + x.height) ?? L.lines[L.lines.length - 1];
  let best = l.start,
    bestD = Infinity;
  for (let i = l.start; i <= l.end; i++) {
    const d = Math.abs(l.x + xIn(l, i) - p.x);
    if (d < bestD) (best = i), (bestD = d);
  }
  return best;
}

/** Boxes covering the characters [a, b), one per line. */
export function rangeRects(L: TextLayout, a: number, b: number) {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  if (a === b) return out;
  for (const l of L.lines) {
    const s = Math.max(a, l.start),
      e = Math.min(b, l.end);
    const coversNewline = b > l.end && a <= l.end && l.end < Infinity;
    if (s > e || (s === e && !coversNewline)) continue;
    const x1 = l.x + xIn(l, s);
    const x2 = l.x + xIn(l, e) + (coversNewline && e === l.end ? 4 : 0);
    out.push({ x: x1, y: l.top + L.offsetY, w: Math.max(1, x2 - x1), h: l.height });
  }
  return out;
}

/** The word around position i (for double-click). */
export function wordAt(text: string, i: number) {
  const isW = (c: string) => /[\p{L}\p{N}_]/u.test(c);
  let a = i,
    b = i;
  if (!isW(text[i] ?? '') && isW(text[i - 1] ?? '')) a = b = i - 1;
  if (!isW(text[a] ?? '')) return { a: i, b: Math.min(text.length, i + 1) };
  while (a > 0 && isW(text[a - 1])) a--;
  while (b < text.length && isW(text[b])) b++;
  return { a, b };
}
