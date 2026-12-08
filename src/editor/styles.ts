// Local styles. A layer that follows a style keeps its id (fillStyle,
// strokeStyle, textStyle, effectStyle) and a copy of the style's values, so
// rendering and export read the layer as usual. syncStyles() keeps the two in
// step at the end of every transaction: a style edit reaches every layer that
// uses it, and a layer edited by hand leaves its style.
import { DocStore } from '../doc/store';
import { IodNode, Style, StyleType, TextFont } from '../doc/types';
import { fitTextIn } from './layout';

export type StyleSlot = 'fill' | 'stroke' | 'text' | 'effect';
export const SLOTS: StyleSlot[] = ['fill', 'stroke', 'text', 'effect'];
export const SLOT_KEY = { fill: 'fillStyle', stroke: 'strokeStyle', text: 'textStyle', effect: 'effectStyle' } as const;
export const SLOT_TYPE: Record<StyleSlot, StyleType> = { fill: 'PAINT', stroke: 'PAINT', text: 'TEXT', effect: 'EFFECT' };
export const FONT_KEYS = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight'] as const;

const eq = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export const fontOf = (n: IodNode): TextFont => ({ fontFamily: n.fontFamily, fontSize: n.fontSize, fontWeight: n.fontWeight, lineHeight: n.lineHeight });

/** The layer properties a style sets in one slot. */
export function styleValues(st: Style, slot: StyleSlot): Partial<IodNode> {
  if (slot === 'fill') return { fills: structuredClone(st.paints) };
  if (slot === 'stroke') return { strokes: structuredClone(st.paints) };
  if (slot === 'text') return { ...st.font };
  return { effects: structuredClone(st.effects) };
}

export const stylesOf = (store: DocStore) => store.get(store.doc.root)!.styles;
export const styleById = (store: DocStore, id: string) => (id ? stylesOf(store).find((s) => s.id === id) : undefined);

/** Whether a slot applies to a layer (text styles only to text). */
export const slotApplies = (n: IodNode, slot: StyleSlot) => slot !== 'text' || n.type === 'TEXT';

export function syncStyles(store: DocStore, touched: string[]) {
  const root = store.doc.root;
  const byId = new Map(stylesOf(store).map((s) => [s.id, s]));
  // When the styles changed, every layer follows; otherwise only touched layers are checked.
  const all = touched.includes(root);
  for (const id of all ? Object.keys(store.doc.nodes) : touched) {
    const n = store.get(id);
    if (!n) continue;
    for (const slot of SLOTS) {
      const key = SLOT_KEY[slot];
      const sid = n[key];
      if (!sid) continue;
      const st = byId.get(sid);
      if (!st || st.type !== SLOT_TYPE[slot] || !slotApplies(n, slot)) {
        store.update(id, { [key]: '' });
        continue;
      }
      const vals = styleValues(st, slot);
      if ((Object.keys(vals) as (keyof IodNode)[]).every((k) => eq(n[k], vals[k]))) continue;
      if (all) {
        store.update(id, vals);
        store.markSynced(id, Object.keys(vals));
        if (slot === 'text') fitTextIn(store, id);
      } else store.update(id, { [key]: '' }); // edited by hand: it no longer follows the style
    }
  }
}
