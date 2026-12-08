// Variables. A layer property bound to a variable keeps the resolved value
// as its own, so rendering and export read the layer as usual. The value
// depends on the mode in effect: the nearest layer above (or the page) that
// picks a mode for the variable's collection, else the collection's first
// mode. syncVariables() re-resolves bound properties at the end of every
// transaction; a bound property edited by hand leaves its variable.
import { DocStore } from '../doc/store';
import { IodNode, VarCollection, VarType, VarValue, Variable, isGroupLike, solid } from '../doc/types';
import { applyConstraints, fitTextIn, isAutoLayout } from './layout';

/** A layer property a variable can drive. `scale` converts the variable's number to the property's units. */
export interface Bindable {
  key: string;
  label: string;
  type: VarType;
  applies: (n: IodNode) => boolean;
  scale?: number;
}

const notGroup = (n: IodNode) => !isGroupLike(n);
const boxed = (n: IodNode) => notGroup(n) && n.type !== 'TEXT';
export const BINDABLE: Bindable[] = [
  { key: 'fill', label: 'Cor do preenchimento', type: 'COLOR', applies: (n) => notGroup(n) && n.type !== 'LINE' },
  { key: 'stroke', label: 'Cor do contorno', type: 'COLOR', applies: notGroup },
  { key: 'w', label: 'Largura', type: 'NUMBER', applies: boxed },
  { key: 'h', label: 'Altura', type: 'NUMBER', applies: (n) => boxed(n) && n.type !== 'LINE' },
  { key: 'cornerRadius', label: 'Raio dos cantos', type: 'NUMBER', applies: (n) => n.type === 'RECTANGLE' || n.type === 'FRAME' },
  { key: 'opacity', label: 'Opacidade (%)', type: 'NUMBER', applies: () => true, scale: 0.01 },
  { key: 'strokeWeight', label: 'Espessura do contorno', type: 'NUMBER', applies: notGroup },
  { key: 'itemSpacing', label: 'Espaço entre itens', type: 'NUMBER', applies: isAutoLayout },
  { key: 'paddingTop', label: 'Margem superior', type: 'NUMBER', applies: isAutoLayout },
  { key: 'paddingRight', label: 'Margem direita', type: 'NUMBER', applies: isAutoLayout },
  { key: 'paddingBottom', label: 'Margem inferior', type: 'NUMBER', applies: isAutoLayout },
  { key: 'paddingLeft', label: 'Margem esquerda', type: 'NUMBER', applies: isAutoLayout },
  { key: 'fontSize', label: 'Tamanho da fonte', type: 'NUMBER', applies: (n) => n.type === 'TEXT' },
  { key: 'text', label: 'Texto', type: 'STRING', applies: (n) => n.type === 'TEXT' },
  { key: 'visible', label: 'Visível', type: 'BOOLEAN', applies: () => true },
];
export const bindable = (key: string) => BINDABLE.find((b) => b.key === key);

/** The layer property a binding writes. */
export const propOf = (b: Bindable): keyof IodNode => (b.key === 'fill' ? 'fills' : b.key === 'stroke' ? 'strokes' : (b.key as keyof IodNode));

const eq = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b || JSON.stringify(a) === JSON.stringify(b));

export const collectionsOf = (store: DocStore): VarCollection[] => store.get(store.doc.root)!.variables;

export function findVar(store: DocStore, id: string): { col: VarCollection; v: Variable } | null {
  for (const col of collectionsOf(store)) {
    const v = col.variables.find((x) => x.id === id);
    if (v) return { col, v };
  }
  return null;
}

/** The mode of a collection in effect at a layer. */
export function modeFor(store: DocStore, col: VarCollection, nodeId: string): string {
  for (let cur = store.get(nodeId); cur; cur = store.get(cur.parent)) {
    const m = cur.varModes[col.id];
    if (m && col.modes.some((x) => x.id === m)) return m;
  }
  return col.modes[0].id;
}

/** A variable's value at a layer, following aliases (each in its own collection's mode). */
export function resolveVar(store: DocStore, varId: string, nodeId: string, depth = 0): string | number | boolean | undefined {
  const f = findVar(store, varId);
  if (!f || depth > 10) return undefined;
  const v = f.v.values[modeFor(store, f.col, nodeId)] ?? f.v.values[f.col.modes[0].id];
  if (v != null && typeof v === 'object') return resolveVar(store, v.alias, nodeId, depth + 1);
  return v;
}

/** What a resolved value makes of a layer property. */
function patchFor(n: IodNode, b: Bindable, v: VarValue): Partial<IodNode> | null {
  if (b.type === 'COLOR') {
    if (typeof v !== 'string') return null;
    const list = b.key === 'fill' ? n.fills : n.strokes;
    const first = list[0]?.type === 'SOLID' ? { ...list[0], color: v } : solid(v);
    return { [propOf(b)]: [first, ...list.slice(1)] };
  }
  if (b.type === 'NUMBER') {
    if (typeof v !== 'number') return null;
    let x = v * (b.scale ?? 1);
    if (b.key === 'w' || b.key === 'h' || b.key === 'fontSize') x = Math.max(1, x);
    else if (b.key === 'opacity') x = Math.min(1, Math.max(0, x));
    else if (b.key !== 'itemSpacing') x = Math.max(0, x);
    return { [b.key]: x };
  }
  if (b.type === 'STRING') return typeof v === 'string' ? { text: v } : null;
  return typeof v === 'boolean' ? { visible: v } : null;
}

function unbind(store: DocStore, id: string, key: string) {
  const rest = { ...store.get(id)!.varBindings };
  delete rest[key];
  store.update(id, { varBindings: rest });
}

/** Re-resolve bound properties: all of them when the variables changed, else in the touched subtrees (modes cascade). */
export function syncVariables(store: DocStore, touched: string[]) {
  const ids = new Set<string>();
  if (touched.includes(store.doc.root)) Object.keys(store.doc.nodes).forEach((id) => ids.add(id));
  else {
    const walk = (id: string) => {
      if (ids.has(id)) return;
      const n = store.get(id);
      if (!n) return;
      ids.add(id);
      n.children.forEach(walk);
    };
    touched.forEach(walk);
  }
  for (const id of ids) {
    const n = store.get(id);
    if (!n || !Object.keys(n.varBindings).length) continue;
    for (const [key, varId] of Object.entries(n.varBindings)) {
      const b = bindable(key);
      const f = findVar(store, varId);
      if (!b || !f || f.v.type !== b.type || !b.applies(n)) {
        unbind(store, id, key);
        continue;
      }
      const val = resolveVar(store, varId, id);
      if (val === undefined) continue;
      const cur = store.get(id)!;
      const patch = patchFor(cur, b, val);
      if (!patch || (Object.keys(patch) as (keyof IodNode)[]).every((k) => eq(cur[k], patch[k]))) continue;
      // A property changed by hand in this transaction leaves its variable (unless it was just bound).
      const prop = propOf(b);
      const nb = store.before(id);
      const fresh = !nb || nb.varBindings[key] !== varId;
      if (!fresh && !eq(nb[prop], cur[prop]) && !store.isSynced(id, prop)) {
        unbind(store, id, key);
        continue;
      }
      const w0 = cur.w,
        h0 = cur.h;
      store.update(id, patch);
      store.markSynced(id, Object.keys(patch));
      if (cur.type === 'TEXT' && (key === 'fontSize' || key === 'text')) fitTextIn(store, id);
      if ((key === 'w' || key === 'h') && cur.type === 'FRAME') applyConstraints(store, id, w0, h0);
    }
  }
}
