// Variants and component properties. A component set holds main components
// (its variants); each variant's name lists its property values, as in
// "Tamanho=Grande, Estado=Hover". This module is the one place those names
// are read and written.
import { DocStore } from '../doc/store';
import { ComponentProp, IodNode } from '../doc/types';

export type VariantValues = Record<string, string>;

/** Separators can't appear inside a property name or value. */
export const cleanPart = (s: string) => s.replace(/[=,]/g, ' ').replace(/\s+/g, ' ').trim();

/** "A=1, B=2" → { A: '1', B: '2' }; null when the name doesn't list properties. */
export function parseVariantName(name: string): VariantValues | null {
  const out: VariantValues = {};
  for (const part of name.split(',')) {
    const i = part.indexOf('=');
    if (i < 0) return null;
    const k = part.slice(0, i).trim(),
      v = part.slice(i + 1).trim();
    if (!k) return null;
    out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

export const formatVariantName = (v: VariantValues) =>
  Object.entries(v)
    .map(([k, x]) => `${k}=${x}`)
    .join(', ');

/** The set a main component belongs to, if any. */
export function setOf(store: DocStore, compId: string): IodNode | null {
  const p = store.get(store.get(compId)?.parent);
  return p?.isComponentSet ? p : null;
}

/** The variants (main components) of a set, in layer order. */
export const variantsOf = (store: DocStore, setId: string) =>
  (store.get(setId)?.children ?? []).map((c) => store.get(c)!).filter((n) => n?.isComponent);

/** A variant's values; a name that lists none counts as one unnamed property. */
export const valuesOf = (n: IodNode): VariantValues => parseVariantName(n.name) ?? { Propriedade: n.name };

/** Every variant property of a set with its values, in first-seen order. */
export function variantProps(store: DocStore, setId: string): { name: string; values: string[] }[] {
  const out: { name: string; values: string[] }[] = [];
  for (const v of variantsOf(store, setId))
    for (const [k, x] of Object.entries(valuesOf(v))) {
      let p = out.find((q) => q.name === k);
      if (!p) out.push((p = { name: k, values: [] }));
      if (!p.values.includes(x)) p.values.push(x);
    }
  return out;
}

/**
 * The variant to show when one property changes: the exact combination if it
 * exists, otherwise the variant with that value matching most other values.
 */
export function pickVariant(store: DocStore, setId: string, current: VariantValues, prop: string, value: string): IodNode | null {
  const want = { ...current, [prop]: value };
  let best: IodNode | null = null,
    score = -1;
  for (const v of variantsOf(store, setId)) {
    const vals = valuesOf(v);
    if (vals[prop] !== value) continue;
    const s = Object.entries(want).filter(([k, x]) => vals[k] === x).length;
    if (s > score) (best = v), (score = s);
  }
  return best;
}

/** Where a main component's text and boolean properties are defined: its set, or itself. */
export function propOwner(store: DocStore, compId: string): IodNode | undefined {
  return setOf(store, compId) ?? store.get(compId);
}

/** The main component (or set) a layer inside a main component belongs to. */
export function ownerAbove(store: DocStore, id: string): IodNode | null {
  for (let cur = store.get(id); cur; cur = store.get(cur.parent)) if (cur.isComponent) return propOwner(store, cur.id) ?? null;
  return null;
}

/** Layers in a subtree bound to a property (not looking into nested instances, whose properties are their own). */
export function boundLayers(store: DocStore, rootId: string, prop: ComponentProp): IodNode[] {
  const out: IodNode[] = [];
  const walk = (id: string, top: boolean) => {
    const n = store.get(id);
    if (!n) return;
    if (!top && n.componentId) return;
    if ((prop.type === 'TEXT' && n.propText === prop.id) || (prop.type === 'BOOLEAN' && n.propVisible === prop.id)) out.push(n);
    n.children.forEach((c) => walk(c, false));
  };
  walk(rootId, true);
  return out;
}
