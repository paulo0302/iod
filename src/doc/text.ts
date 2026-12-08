// Rich text: the stretches of a text layer that set their own character styles.
import { IodNode, MAX_RUNS, RUN_KEYS, RunStyle, TextRun } from './types';

/** A text layer's own character style (what a character shows where no run sets anything). */
export const baseStyle = (n: IodNode): RunStyle => ({
  fontFamily: n.fontFamily,
  fontSize: n.fontSize,
  fontWeight: n.fontWeight,
  italic: n.italic,
  letterSpacing: n.letterSpacing,
  textDecoration: n.textDecoration,
  textCase: n.textCase,
  color: '',
  colorOpacity: 1,
  listType: n.listType,
});

const same = (a: Partial<RunStyle>, b: Partial<RunStyle>) => {
  const ka = Object.keys(a) as (keyof RunStyle)[];
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

/**
 * Runs in order, inside [0, len), without overlaps (an earlier run keeps its characters),
 * without empty styles or values equal to the layer's own, and with equal neighbours merged.
 */
export function cleanRuns(runs: TextRun[], len: number, base?: RunStyle): TextRun[] {
  const sorted = runs
    .map((r) => ({ start: Math.max(0, Math.min(len, r.start)), end: Math.max(0, Math.min(len, r.end)), style: { ...r.style } }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);
  const out: TextRun[] = [];
  let at = 0;
  for (const r of sorted) {
    if (base) for (const k of RUN_KEYS) if (r.style[k] === base[k]) delete r.style[k];
    if (r.style.color === '') delete r.style.colorOpacity;
    const start = Math.max(at, r.start);
    if (r.end <= start || !Object.keys(r.style).length) continue;
    const last = out[out.length - 1];
    if (last && last.end === start && same(last.style, r.style)) last.end = r.end;
    else out.push({ start, end: r.end, style: r.style });
    at = r.end;
  }
  return out.slice(0, MAX_RUNS);
}

/** The run that styles character i, if any. */
export const runAt = (runs: TextRun[], i: number) => runs.find((r) => r.start <= i && i < r.end);

/** The full style of character i (clamped to the text). */
export function styleAt(n: IodNode, i: number): RunStyle {
  const base = baseStyle(n);
  if (!n.runs.length || !n.text.length) return base;
  const r = runAt(n.runs, Math.max(0, Math.min(n.text.length - 1, i)));
  return r ? { ...base, ...r.style } : base;
}

/** Set styles on characters [a, b), keeping the rest of each run. */
export function styleRange(n: IodNode, a: number, b: number, patch: Partial<RunStyle>): TextRun[] {
  const len = n.text.length;
  a = Math.max(0, Math.min(len, a));
  b = Math.max(a, Math.min(len, b));
  if (a === b) return n.runs;
  const out: TextRun[] = [];
  let at = a;
  for (const r of n.runs) {
    if (r.end <= a || r.start >= b) {
      out.push(r);
      continue;
    }
    // Pieces outside the range keep their styles; the piece inside gets the patch.
    if (r.start < a) out.push({ start: r.start, end: a, style: r.style });
    const s = Math.max(r.start, a),
      e = Math.min(r.end, b);
    if (s > at) out.push({ start: at, end: s, style: { ...patch } });
    out.push({ start: s, end: e, style: { ...r.style, ...patch } });
    at = e;
    if (r.end > b) out.push({ start: b, end: r.end, style: r.style });
  }
  if (at < b) out.push({ start: at, end: b, style: { ...patch } });
  return cleanRuns(out, len, baseStyle(n));
}

/** Runs with some keys removed everywhere (the layer's own value now applies to all of it). */
export function dropRunKeys(n: IodNode, keys: (keyof RunStyle)[]): TextRun[] {
  if (!n.runs.length) return n.runs;
  return cleanRuns(
    n.runs.map((r) => {
      const style = { ...r.style };
      for (const k of keys) delete style[k];
      if (keys.includes('color')) delete style.colorOpacity;
      return { ...r, style };
    }),
    n.text.length,
  );
}

/**
 * Move the runs along with an edit from `before` to `after`. Typed text takes the style of
 * the character before it (or of what it replaced), as in other editors.
 */
export function shiftRuns(runs: TextRun[], before: string, after: string): TextRun[] {
  if (!runs.length || before === after) return runs;
  let p = 0;
  const max = Math.min(before.length, after.length);
  while (p < max && before[p] === after[p]) p++;
  let q = 0;
  while (q < max - p && before[before.length - 1 - q] === after[after.length - 1 - q]) q++;
  const removed = before.length - p - q,
    inserted = after.length - p - q,
    cut = p + removed,
    delta = inserted - removed;
  // Positions inside the replaced text collapse to where the edit starts.
  const map = (x: number) => (x <= p ? x : x >= cut ? x + delta : p);
  const out: TextRun[] = [];
  for (const r of runs) {
    let start = map(r.start),
      end = map(r.end);
    if (inserted) {
      // New text is styled like the character before it, or (at the very start) like the one it replaced.
      const inherits = p > 0 ? r.start < p && r.end >= p : r.start <= p && r.end > p;
      if (inherits) {
        start = Math.min(start, p);
        end = Math.max(end, p + inserted);
      } else if (start === p && r.start >= p) start = p + inserted;
    }
    out.push({ start, end, style: r.style });
  }
  return cleanRuns(out, after.length);
}

/** Start and end of each paragraph (the newline belongs to the paragraph it ends). */
export function paragraphs(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let s = 0;
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') (out.push({ start: s, end: i }), (s = i + 1));
  out.push({ start: s, end: text.length });
  return out;
}

/** The paragraphs touched by the characters [a, b) (a caret touches its own). */
export function paragraphSpan(text: string, a: number, b: number) {
  const ps = paragraphs(text);
  const first = ps.findIndex((p) => a <= p.end);
  let last = ps.findIndex((p) => Math.max(a, b - 1) <= p.end);
  if (last < 0) last = ps.length - 1;
  return { start: ps[Math.max(0, first)].start, end: Math.min(text.length, ps[last].end + 1) };
}

/** Apply a text-case setting to one character (keeping the text's length). */
export function caseChar(c: string, mode: RunStyle['textCase'], startsWord: boolean): string {
  const t = mode === 'UPPER' || (mode === 'TITLE' && startsWord) ? c.toUpperCase() : mode === 'LOWER' ? c.toLowerCase() : c;
  return t.length === c.length ? t : c;
}
