// Components and instances. An instance is a real subtree: every layer in it
// mirrors a layer of the definition above it (`sourceId`; the instance root
// itself follows its main component through `componentId`). At the end of
// every transaction syncComponents() carries changes made to main components
// into their instances, skipping properties an instance has overridden.
import { DocStore } from '../doc/store';
import { IodNode, isBoard, newId } from '../doc/types';
import { fitTextIn } from './layout';

/** Never copied from a source: identity, tree links and values each layer derives itself. */
const OWN = new Set<keyof IodNode>(['id', 'parent', 'children', 'sourceId', 'booleanPath', 'isComponent', 'isComponentSet', 'componentProps']);
/** An instance keeps its own placement and name. */
const ROOT_OWN = new Set<keyof IodNode>([...OWN, 'varModes', 'componentId', 'x', 'y', 'rotation', 'name', 'visible', 'locked', 'layoutAbsolute', 'constraintH', 'constraintV']);

const eq = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export const isInstance = (n?: IodNode | null) => !!n && n.componentId !== '';
/** A layer inside an instance: its structure belongs to the definition. */
export const isMirror = (n?: IodNode | null) => !!n && n.sourceId !== '';
/** An instance or a layer inside one: nothing can be added, removed or reordered in it. */
export const isSealed = (n?: IodNode | null) => isInstance(n) || isMirror(n);
/** An instance placed on its own (not one nested inside another instance). */
export const isTopInstance = (n?: IodNode | null) => isInstance(n) && !isMirror(n);

/** The outermost instance holding a layer (the layer itself if it is one), or null. */
export function instanceRoot(store: DocStore, id: string): string | null {
  for (let cur = store.get(id); cur; cur = store.get(cur.parent)) {
    if (isTopInstance(cur)) return cur.id;
    if (!isMirror(cur)) return null;
  }
  return null;
}

/** The layer an instance layer follows: its main component, or the mirrored layer. */
export function sourceOf(store: DocStore, n: IodNode): IodNode | undefined {
  return isMirror(n) ? store.get(n.sourceId) : isInstance(n) ? store.get(n.componentId) : undefined;
}

/** Copy a definition subtree as mirrors of it: new ids, each layer pointing at its source. */
function mirrorTree(store: DocStore, srcId: string, nodes: Record<string, IodNode>, parent: string | null): string {
  const s = store.get(srcId)!;
  const id = newId();
  nodes[id] = { ...structuredClone(s), id, parent, children: [], sourceId: s.id, isComponent: false, isComponentSet: false, componentProps: [] };
  nodes[id].children = s.children.filter((c) => store.get(c)).map((c) => mirrorTree(store, c, nodes, id));
  return id;
}

/** A new instance of a main component, not yet inserted (insert it with store.insertTree). */
export function instanceNodes(store: DocStore, compId: string): { root: string; nodes: Record<string, IodNode> } {
  const nodes: Record<string, IodNode> = {};
  const root = mirrorTree(store, compId, nodes, null);
  // An instance of a variant is named after its set, like the component it stands for.
  const set = store.get(store.get(compId)!.parent);
  Object.assign(nodes[root], { sourceId: '', componentId: compId, isComponent: false, name: set?.isComponentSet ? set.name : nodes[root].name });
  return { root, nodes };
}

/**
 * Re-point a copied subtree whose root was a layer inside an instance: it
 * stands alone now, and any instance nested in it follows its own main
 * component, one definition further down.
 */
export function rebaseCopy(store: DocStore, root: string, nodes: Record<string, IodNode>) {
  for (const n of Object.values(nodes)) n.sourceId = n.id === root ? '' : (store.get(n.sourceId)?.sourceId ?? '');
}

/** Turn an instance into plain layers (nested instances stay instances of their own components). */
export function detachInstance(store: DocStore, id: string) {
  const hop = (pid: string) => {
    for (const c of store.get(pid)!.children) {
      store.update(c, { sourceId: store.get(store.get(c)!.sourceId)?.sourceId ?? '' });
      hop(c);
    }
  };
  hop(id);
  store.update(id, { componentId: '' });
}

/** What an instance keeps when it shows another component (sizes and positions come from the new one). */
const CARRY: (keyof IodNode)[] = ['text', 'visible', 'fills', 'strokes', 'strokeWeight', 'strokeSides', 'dashPattern', 'strokeCap', 'strokeJoin', 'opacity', 'blendMode', 'effects', 'cornerRadius', 'fontFamily', 'fontSize', 'fontWeight', 'textAlign', 'lineHeight', 'italic', 'letterSpacing', 'paragraphSpacing', 'textDecoration', 'textCase', 'listType', 'runs', 'textAlignVertical', 'textTruncate', 'maxLines', 'interactions'];

/** Walk an instance's layers by name path (`Texto#0/Ícone#1`), so two components' layers can be paired. */
function byPath(store: DocStore, id: string, fn: (n: IodNode, path: string) => void, path = '') {
  const n = store.get(id)!;
  fn(n, path);
  const seen: Record<string, number> = {};
  for (const c of n.children) {
    const name = store.get(c)!.name;
    const k = (seen[name] = (seen[name] ?? -1) + 1);
    byPath(store, c, fn, `${path}/${name}#${k}`);
  }
}

/** Show another main component in an instance; overrides carry over to layers with the same names. */
export function swapInstance(store: DocStore, id: string, compId: string) {
  const n = store.get(id)!;
  const kept = new Map<string, Partial<IodNode>>();
  byPath(store, id, (m, path) => {
    const s = sourceOf(store, m);
    if (!s) return;
    const patch: Partial<IodNode> = {};
    for (const k of CARRY) if (!eq(m[k], s[k])) Object.assign(patch, { [k]: structuredClone(m[k]) });
    if (Object.keys(patch).length) kept.set(path, patch);
  });
  const { root, nodes } = instanceNodes(store, compId);
  for (const c of [...n.children]) store.remove(c);
  const r = nodes[root];
  const patch: Partial<IodNode> = { componentId: compId };
  for (const k of Object.keys(r) as (keyof IodNode)[]) if (!ROOT_OWN.has(k)) Object.assign(patch, { [k]: r[k] });
  store.update(id, patch);
  for (const c of r.children) store.insertTree(c, nodes, id);
  byPath(store, id, (m, path) => {
    const patch = kept.get(path);
    if (!patch) return;
    store.update(m.id, patch);
    if (m.type === 'TEXT') fitTextIn(store, m.id);
  });
}

/** Main components above a layer (including itself). */
function hostsOf(store: DocStore, id: string) {
  const hosts = new Set<string>();
  for (let cur = store.get(id); cur; cur = store.get(cur.parent)) if (cur.isComponent) hosts.add(cur.id);
  return hosts;
}

/** Whether a subtree uses one of `hosts` (directly or through the definitions it shows); `top` also flags main components. */
function usesHost(store: DocStore, hosts: Set<string>, ids: string[], top: boolean) {
  const seen = new Set<string>();
  const uses = (id: string, top: boolean): boolean => {
    const n = store.get(id);
    if (!n) return false;
    if (top && n.isComponent) return true;
    if (n.componentId) {
      if (hosts.has(n.componentId)) return true;
      if (!seen.has(n.componentId)) {
        seen.add(n.componentId);
        if (store.get(n.componentId)?.children.some((c) => uses(c, false))) return true;
      }
    }
    return n.children.some((c) => uses(c, top));
  };
  return ids.some((id) => uses(id, top));
}

/**
 * Whether layers may move into `parentId`: never into an instance, never a
 * main component into another component, and never so that a component would
 * end up containing an instance of itself.
 */
export function canPlace(store: DocStore, ids: string[], parentId: string): boolean {
  const p = store.get(parentId);
  if (!p || isSealed(p)) return false;
  // Sections sit only on the page or in other sections.
  if (!isBoard(p) && ids.some((id) => store.get(id)?.type === 'SECTION')) return false;
  // A component set holds only its variants.
  if (p.isComponentSet) return ids.every((id) => store.get(id)?.isComponent);
  const hosts = hostsOf(store, parentId);
  return !hosts.size || !usesHost(store, hosts, ids, true);
}

/** Whether an instance of `compId` may sit in `parentId` (a component can't show itself). */
export function canHostInstance(store: DocStore, compId: string, parentId: string): boolean {
  const hosts = hostsOf(store, parentId);
  if (!hosts.size) return true;
  return !hosts.has(compId) && !usesHost(store, hosts, store.get(compId)?.children ?? [], false);
}

/**
 * Bring one instance layer in line with its source. A property follows the
 * source unless it was overridden when the transaction began, or was changed
 * in this transaction by something other than the sync. `force` resets
 * overrides. Structure always follows: missing layers are added, extra ones
 * removed, order matched.
 */
function syncNode(store: DocStore, id: string, srcId: string, root: boolean, force: boolean, changed: string[]) {
  const n = store.get(id)!,
    s = store.get(srcId)!;
  const skip = root ? ROOT_OWN : OWN;
  const nb = store.before(id),
    sb = store.before(srcId);
  const n0 = nb === undefined ? n : nb,
    s0 = sb === undefined ? s : sb;
  const patch: Partial<IodNode> = {};
  for (const k of Object.keys(s) as (keyof IodNode)[]) {
    if (skip.has(k) || eq(n[k], s[k])) continue;
    if (!force && n0) {
      const overridden = s0 && !eq(n0[k], s0[k]);
      const edited = !eq(n[k], n0[k]) && !store.isSynced(id, k);
      if (overridden || edited) continue;
    }
    Object.assign(patch, { [k]: structuredClone(s[k]) });
  }
  if (Object.keys(patch).length) {
    store.update(id, patch);
    store.markSynced(id, Object.keys(patch));
    // Text that keeps its own words but takes a new font is measured again.
    if (n.type === 'TEXT') {
      fitTextIn(store, id);
      store.markSynced(id, ['w', 'h']);
    }
    changed.push(id);
  }

  const want = s.children.filter((c) => store.get(c));
  const bySrc = new Map<string, string>();
  for (const c of n.children) {
    const src = store.get(c)!.sourceId;
    if (want.includes(src) && !bySrc.has(src)) bySrc.set(src, c);
  }
  for (const c of [...n.children])
    if (bySrc.get(store.get(c)!.sourceId) !== c) {
      store.remove(c);
      changed.push(id);
    }
  want.forEach((sc, i) => {
    let m = bySrc.get(sc);
    if (!m) {
      const nodes: Record<string, IodNode> = {};
      m = mirrorTree(store, sc, nodes, null);
      store.insertTree(m, nodes, id, i);
      changed.push(m);
    } else if (store.get(id)!.children.indexOf(m) !== i) {
      store.reparent(m, id, i);
      changed.push(id);
    }
    syncNode(store, m, sc, false, force, changed);
  });
}

/** Carry changes in main components (touched in this transaction) into their instances. */
export function syncComponents(store: DocStore, touched: string[]) {
  const dirty: string[] = [];
  const mark = (id: string) => {
    for (let cur = store.get(id); cur; cur = store.get(cur.parent)) if (cur.isComponent && !dirty.includes(cur.id)) dirty.push(cur.id);
  };
  touched.forEach(mark);
  if (!dirty.length) return;
  const instances = new Map<string, string[]>();
  for (const n of Object.values(store.doc.nodes)) if (isTopInstance(n)) instances.set(n.componentId, [...(instances.get(n.componentId) ?? []), n.id]);
  // A component whose instances sit in another component makes that one dirty in turn.
  const runs = new Map<string, number>();
  while (dirty.length) {
    const c = dirty.shift()!;
    const k = runs.get(c) ?? 0;
    if (k > 8 || !store.get(c)) continue;
    runs.set(c, k + 1);
    for (const iid of instances.get(c) ?? []) {
      if (!store.get(iid)) continue;
      const changed: string[] = [];
      syncNode(store, iid, c, true, false, changed);
      changed.forEach(mark);
    }
  }
}

/** Put an instance layer (and everything in it) back to what its source shows. */
export function resetOverrides(store: DocStore, id: string) {
  const n = store.get(id);
  const s = n && sourceOf(store, n);
  if (!n || !s) return;
  syncNode(store, id, s.id, !isMirror(n), true, []);
}
