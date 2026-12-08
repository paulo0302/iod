// Libraries: a file publishes its components, styles and variable
// collections; other files use them. Nothing is shared live. Publishing
// stores a snapshot (a small IOD document plus a list of what it offers),
// and a file that uses a library keeps copies of what it took from it:
// components in the library's LIBRARY node (a child of the document, never
// on a page) and styles and collections in the document's lists, marked
// with the library's key. Copies keep the library's ids prefixed with its
// key, so taking the same thing twice finds the copy, and accepting an
// update replaces copies in place while instances keep their overrides.
import { DocStore } from '../doc/store';
import { IodDocument, IodNode, LibraryRef, ProtoAction, Style, VarCollection, VarValue, makeNode, newId } from '../doc/types';
import { swapInstance } from './components';
import { stylesOf } from './styles';
import { setOf, variantsOf } from './variants';
import { collectionsOf } from './variables';

/** What a published version offers, beside the document holding it. */
export interface LibraryInfo {
  key: string;
  name: string;
  version: string;
  at: number;
  description: string;
  /** Components and component sets offered (roots on the first page). */
  assets: string[];
  /** Styles and collections offered; others in the document are only there because offered things use them. */
  styles: string[];
  collections: string[];
  /** A fingerprint per offered thing, to tell what changed between versions. */
  hashes: Record<string, string>;
}

export interface LibraryPayload {
  info: LibraryInfo;
  /** Page 1: the offered components; page 2: what they depend on. Root: the styles and collections. */
  doc: IodDocument;
}

/** Names starting with "." or "_" stay private to the file, as in a design system's helpers. */
export const isPrivate = (name: string) => /^\s*[._]/.test(name);

export type AssetKind = 'component' | 'style' | 'variables';
export interface AssetChange {
  id: string;
  name: string;
  kind: AssetKind;
  change: 'new' | 'changed' | 'removed';
}

// ---- Fingerprints --------------------------------------------------------
function hash(text: string): string {
  let a = 0x811c9dc5,
    b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** A subtree's look and structure; where its root sits on the page doesn't count. */
function subtreeHash(store: DocStore, rootId: string): string {
  const parts: string[] = [];
  const walk = (id: string) => {
    const n = store.get(id);
    if (!n) return;
    const { parent: _p, ...rest } = n;
    parts.push(JSON.stringify(id === rootId ? { ...rest, x: 0, y: 0 } : rest));
    n.children.forEach(walk);
  };
  walk(rootId);
  return hash(parts.join('\n'));
}

// ---- Publishing ----------------------------------------------------------
/** The file's own components and sets that it would publish, page by page. */
export function publishableComponents(store: DocStore): IodNode[] {
  const out: IodNode[] = [];
  const walk = (id: string) => {
    const n = store.get(id);
    if (!n) return;
    if (n.isComponentSet || n.isComponent) {
      if (!isPrivate(n.name)) out.push(n);
      return;
    }
    n.children.forEach(walk);
  };
  for (const p of store.get(store.doc.root)!.children) if (store.get(p)?.type === 'PAGE') walk(p);
  return out;
}

const publishableStyles = (store: DocStore) => stylesOf(store).filter((s) => !s.lib && !isPrivate(s.name));
const publishableCollections = (store: DocStore) => collectionsOf(store).filter((c) => !c.lib && !isPrivate(c.name));

/** Fingerprints of what the file would publish now. */
export function currentHashes(store: DocStore): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of publishableComponents(store)) out[c.id] = subtreeHash(store, c.id);
  for (const s of publishableStyles(store)) out[s.id] = hash(JSON.stringify(s));
  for (const c of publishableCollections(store)) out[c.id] = hash(JSON.stringify(c));
  return out;
}

/** What publishing now would change, compared with the published version (everything is new without one). */
export function changesSince(store: DocStore, published: LibraryPayload | null): AssetChange[] {
  const now = currentHashes(store);
  const before = published?.info.hashes ?? {};
  const out: AssetChange[] = [];
  const add = (id: string, name: string, kind: AssetKind) => {
    if (!(id in before)) out.push({ id, name, kind, change: 'new' });
    else if (before[id] !== now[id]) out.push({ id, name, kind, change: 'changed' });
  };
  publishableComponents(store).forEach((c) => add(c.id, c.name, 'component'));
  publishableStyles(store).forEach((s) => add(s.id, s.name, 'style'));
  publishableCollections(store).forEach((c) => add(c.id, c.name, 'variables'));
  if (published) {
    const pub = new DocStore(published.doc);
    const root = pub.get(published.doc.root)!;
    for (const id of Object.keys(before)) {
      if (id in now) continue;
      const comp = pub.get(id);
      const st = root.styles.find((s) => s.id === id);
      const col = root.variables.find((c) => c.id === id);
      out.push({ id, name: comp?.name ?? st?.name ?? col?.name ?? id, kind: comp ? 'component' : st ? 'style' : 'variables', change: 'removed' });
    }
  }
  return out;
}

/** The root a component is shared by: its set when it is a variant. */
function shareRoot(store: DocStore, compId: string): string {
  return setOf(store, compId)?.id ?? compId;
}

/** Style, variable and collection ids a subtree refers to. */
function refsOf(store: DocStore, rootIds: string[]) {
  const styles = new Set<string>(),
    vars = new Set<string>(),
    cols = new Set<string>(),
    comps = new Set<string>();
  const acts = (list: ProtoAction[]) =>
    list.forEach((a) => {
      if (a.action === 'SET_VARIABLE' && a.variable) vars.add(a.variable);
      if (a.action === 'SET_MODE' && a.collection) cols.add(a.collection);
      acts(a.then);
      acts(a.otherwise);
    });
  const walk = (id: string) => {
    const n = store.get(id);
    if (!n) return;
    for (const s of [n.fillStyle, n.strokeStyle, n.textStyle, n.effectStyle]) if (s) styles.add(s);
    Object.values(n.varBindings).forEach((v) => vars.add(v));
    Object.keys(n.varModes).forEach((c) => cols.add(c));
    n.interactions.forEach((it) => acts(it.actions));
    if (n.componentId) comps.add(n.componentId);
    n.children.forEach(walk);
  };
  rootIds.forEach(walk);
  return { styles, vars, cols, comps };
}

/** Collections holding these variables, following aliases into other collections. */
function collectionsFor(all: VarCollection[], vars: Set<string>, cols: Set<string>): Set<string> {
  const out = new Set(cols);
  const todo = [...vars];
  const seen = new Set<string>();
  while (todo.length) {
    const v = todo.pop()!;
    if (seen.has(v)) continue;
    seen.add(v);
    const col = all.find((c) => c.variables.some((x) => x.id === v));
    if (!col) continue;
    if (!out.has(col.id)) {
      out.add(col.id);
      // A collection comes whole: follow every alias in it.
      for (const x of col.variables) todo.push(x.id);
    }
    for (const x of col.variables) for (const val of Object.values(x.values)) if (typeof val === 'object') todo.push(val.alias);
  }
  return out;
}

/** Components (as shared roots) the roots need, beyond themselves: nested instances, transitively. */
function dependencies(store: DocStore, roots: string[]): string[] {
  const have = new Set(roots);
  const out: string[] = [];
  const todo = [...roots];
  while (todo.length) {
    const id = todo.pop()!;
    for (const c of refsOf(store, [id]).comps) {
      if (!store.get(c)) continue;
      const r = shareRoot(store, c);
      if (have.has(r)) continue;
      have.add(r);
      out.push(r);
      todo.push(r);
    }
  }
  return out;
}

/** The snapshot a file publishes: its public components, styles and collections, and what they need. */
export function buildLibrary(store: DocStore, key: string, name: string, description: string): LibraryPayload {
  const comps = publishableComponents(store).map((c) => c.id);
  const deps = dependencies(store, comps);
  const used = refsOf(store, [...comps, ...deps]);
  const allStyles = stylesOf(store);
  const pubStyles = publishableStyles(store);
  const styleIds = new Set([...pubStyles.map((s) => s.id), ...[...used.styles].filter((id) => allStyles.some((s) => s.id === id))]);
  const allCols = collectionsOf(store);
  const pubCols = publishableCollections(store);
  const colIds = collectionsFor(allCols, used.vars, new Set([...used.cols, ...pubCols.map((c) => c.id)]));

  const nodes: Record<string, IodNode> = {};
  const root = makeNode('DOCUMENT', { name, styles: structuredClone(allStyles.filter((s) => styleIds.has(s.id))), variables: structuredClone(allCols.filter((c) => colIds.has(c.id))) });
  const offered = makeNode('PAGE', { name: 'Componentes', parent: root.id });
  const needed = makeNode('PAGE', { name: 'Dependências', parent: root.id });
  root.children = [offered.id, needed.id];
  Object.assign(nodes, { [root.id]: root, [offered.id]: offered, [needed.id]: needed });
  const copy = (id: string, parent: string) => {
    const n = structuredClone(store.get(id)!);
    n.parent = parent;
    nodes[id] = n;
    n.children = n.children.filter((c) => store.get(c));
    n.children.forEach((c) => copy(c, id));
  };
  for (const id of comps) (copy(id, offered.id), offered.children.push(id));
  for (const id of deps) (copy(id, needed.id), needed.children.push(id));

  const info: LibraryInfo = {
    key,
    name,
    version: newId(),
    at: Date.now(),
    description: description.slice(0, 2000),
    assets: comps,
    styles: pubStyles.map((s) => s.id),
    collections: pubCols.map((c) => c.id),
    hashes: currentHashes(store),
  };
  return { info, doc: { root: root.id, nodes, images: store.doc.images } };
}

/** Counts shown in the list of libraries. */
export function libraryCounts(p: LibraryPayload) {
  const root = p.doc.nodes[p.doc.root];
  const cols = root.variables.filter((c) => p.info.collections.includes(c.id));
  return { components: p.info.assets.length, styles: p.info.styles.length, variables: cols.reduce((k, c) => k + c.variables.length, 0) };
}

// ---- Using a library -----------------------------------------------------
/** A library id as copied into a file. Ids that are already copies (from a library the library uses) keep theirs. */
export const libId = (key: string, id: string) => (!id ? '' : id.includes('~') ? id : `${key}~${id}`);

/** The LIBRARY node of a library in this file, if it uses it. */
export function containerOf(store: DocStore, key: string): IodNode | undefined {
  return store
    .get(store.doc.root)!
    .children.map((c) => store.get(c))
    .find((n) => n?.type === 'LIBRARY' && n.library?.key === key);
}

/** Libraries this file uses. */
export function usedLibraries(store: DocStore): IodNode[] {
  return store
    .get(store.doc.root)!
    .children.map((c) => store.get(c)!)
    .filter((n) => n?.type === 'LIBRARY' && !!n.library);
}

/** The library a component, style or collection copy came from, if any. */
export function libraryOfNode(store: DocStore, id: string): IodNode | undefined {
  for (let cur = store.get(id); cur; cur = store.get(cur.parent)) if (cur.type === 'LIBRARY') return cur;
  return undefined;
}

function acts(list: ProtoAction[], ns: (id: string) => string): ProtoAction[] {
  return list.map((a) => ({ ...a, dest: ns(a.dest), variable: ns(a.variable), collection: ns(a.collection), mode: ns(a.mode), then: acts(a.then, ns), otherwise: acts(a.otherwise, ns) }));
}

/** A library node as a copy in this file: every id it holds (and refers to) prefixed. */
function copyNode(n: IodNode, ns: (id: string) => string): IodNode {
  const c = structuredClone(n);
  return {
    ...c,
    id: ns(c.id),
    parent: c.parent ? ns(c.parent) : null,
    children: c.children.map(ns),
    sourceId: ns(c.sourceId),
    componentId: ns(c.componentId),
    fillStyle: ns(c.fillStyle),
    strokeStyle: ns(c.strokeStyle),
    textStyle: ns(c.textStyle),
    effectStyle: ns(c.effectStyle),
    propText: ns(c.propText),
    propVisible: ns(c.propVisible),
    componentProps: c.componentProps.map((p) => ({ ...p, id: ns(p.id) })),
    varBindings: Object.fromEntries(Object.entries(c.varBindings).map(([k, v]) => [k, ns(v)])),
    varModes: Object.fromEntries(Object.entries(c.varModes).map(([k, v]) => [ns(k), ns(v)])),
    interactions: c.interactions.map((it) => ({ ...it, actions: acts(it.actions, ns) })),
  };
}

function copyStyle(s: Style, key: string): Style {
  return { ...structuredClone(s), id: libId(key, s.id), lib: s.lib || key };
}

function copyCollection(c: VarCollection, key: string): VarCollection {
  const ns = (id: string) => libId(key, id);
  return {
    ...structuredClone(c),
    id: ns(c.id),
    lib: c.lib || key,
    modes: c.modes.map((m) => ({ ...m, id: ns(m.id) })),
    variables: c.variables.map((v) => ({
      ...v,
      id: ns(v.id),
      values: Object.fromEntries(Object.entries(v.values).map(([m, x]): [string, VarValue] => [ns(m), typeof x === 'object' ? { alias: ns(x.alias) } : x])),
    })),
  };
}

/** The LIBRARY node for a library, made when missing. Runs inside a transaction. */
function ensureContainer(store: DocStore, p: LibraryPayload): IodNode {
  const have = containerOf(store, p.info.key);
  if (have) return have;
  const lib: LibraryRef = { key: p.info.key, version: p.info.version, at: p.info.at };
  const n = makeNode('LIBRARY', { name: p.info.name, library: lib, x: 0, y: 0, w: 0, h: 0, fills: [] });
  store.insert(n, store.doc.root);
  return n;
}

/** Copy styles and collections from a library unless the file already has them. Runs inside a transaction. */
function takeStylesAndCollections(store: DocStore, p: LibraryPayload, styleIds: Iterable<string>, colIds: Iterable<string>) {
  const root = p.doc.nodes[p.doc.root];
  const key = p.info.key;
  const styles = stylesOf(store);
  const newStyles = [...new Set(styleIds)]
    .map((id) => root.styles.find((s) => s.id === id))
    .filter((s): s is Style => !!s && !styles.some((x) => x.id === libId(key, s.id)))
    .map((s) => copyStyle(s, key));
  const cols = collectionsOf(store);
  const newCols = [...new Set(colIds)]
    .map((id) => root.variables.find((c) => c.id === id))
    .filter((c): c is VarCollection => !!c && !cols.some((x) => x.id === libId(key, c.id)))
    .map((c) => copyCollection(c, key));
  if (newStyles.length) store.update(store.doc.root, { styles: [...styles, ...newStyles] });
  if (newCols.length) store.update(store.doc.root, { variables: [...collectionsOf(store), ...newCols] });
}

/**
 * Copy library components into the file (with what they need), unless
 * already there. Returns the copies' ids. Runs inside a transaction.
 */
export function takeComponents(store: DocStore, p: LibraryPayload, ids: string[]): string[] {
  const lib = new DocStore(p.doc);
  const key = p.info.key;
  const ns = (id: string) => libId(key, id);
  const container = ensureContainer(store, p);
  const roots = [...new Set(ids.filter((id) => lib.get(id)).map((id) => shareRoot(lib, id)))];
  const all = [...roots, ...dependencies(lib, roots)];
  for (const r of all) {
    if (store.get(ns(r))) continue;
    const nodes: Record<string, IodNode> = {};
    const walk = (id: string) => {
      const n = lib.get(id);
      if (!n) return;
      nodes[ns(id)] = copyNode(n, ns);
      n.children.forEach(walk);
    };
    walk(r);
    for (const [ref, url] of Object.entries(p.doc.images)) store.addImage(ref, url);
    store.insertTree(ns(r), nodes, container.id);
  }
  const used = refsOf(lib, all);
  const libRoot = p.doc.nodes[p.doc.root];
  takeStylesAndCollections(store, p, used.styles, collectionsFor(libRoot.variables, used.vars, used.cols));
  return ids.map(ns);
}

/** Start using a library: its styles and collections join the file's lists; components come when placed. */
export function enableLibrary(store: DocStore, p: LibraryPayload) {
  store.transact(() => enableLibraryIn(store, p));
}

/** How much of the file uses a library's copies: instances on pages, layers following its styles or variables. */
export function usageOf(store: DocStore, key: string): { instances: number; styles: number; variables: number } {
  const c = containerOf(store, key);
  const comps = new Set<string>();
  const walkC = (id: string) => {
    const n = store.get(id);
    if (!n) return;
    if (n.isComponent) comps.add(id);
    n.children.forEach(walkC);
  };
  if (c) walkC(c.id);
  const styles = new Set(stylesOf(store).filter((s) => s.lib === key).map((s) => s.id));
  const cols = collectionsOf(store).filter((x) => x.lib === key);
  const vars = new Set(cols.flatMap((x) => x.variables.map((v) => v.id)));
  const colIds = new Set(cols.map((x) => x.id));
  const out = { instances: 0, styles: 0, variables: 0 };
  for (const p of store.get(store.doc.root)!.children) {
    if (store.get(p)?.type !== 'PAGE') continue;
    const walk = (id: string) => {
      const n = store.get(id);
      if (!n) return;
      if (n.componentId && comps.has(n.componentId) && !n.sourceId) out.instances++;
      if ([n.fillStyle, n.strokeStyle, n.textStyle, n.effectStyle].some((s) => s && styles.has(s))) out.styles++;
      if (Object.values(n.varBindings).some((v) => vars.has(v)) || Object.keys(n.varModes).some((k) => colIds.has(k))) out.variables++;
      n.children.forEach(walk);
    };
    walk(p);
  }
  // The file's own variables may point at the library's.
  for (const col of collectionsOf(store))
    if (!col.lib) for (const v of col.variables) if (Object.values(v.values).some((x) => typeof x === 'object' && vars.has(x.alias))) out.variables++;
  return out;
}

const inUse = (u: { instances: number; styles: number; variables: number }) => u.instances + u.styles + u.variables > 0;

/** Stop using a library. Refused (false) while the file still uses its copies. */
export function disableLibrary(store: DocStore, key: string): boolean {
  if (inUse(usageOf(store, key))) return false;
  store.transact(() => {
    const c = containerOf(store, key);
    if (c) store.remove(c.id);
    store.update(store.doc.root, {
      styles: stylesOf(store).filter((s) => s.lib !== key),
      variables: collectionsOf(store).filter((x) => x.lib !== key),
    });
  });
  return true;
}

/** Whether a newer version of a library the file uses has been published. */
export const hasUpdate = (container: IodNode, publishedVersion: string | undefined) => !!publishedVersion && container.library?.version !== publishedVersion;

/** What accepting an update would change in this file: copies whose library version differs. */
export function pendingUpdates(store: DocStore, p: LibraryPayload): AssetChange[] {
  const key = p.info.key;
  const c = containerOf(store, key);
  if (!c) return [];
  const lib = new DocStore(p.doc);
  const ns = (id: string) => libId(key, id);
  const out: AssetChange[] = [];
  for (const r of c.children) {
    const n = store.get(r)!;
    const src = Object.keys(p.doc.nodes).find((id) => ns(id) === r);
    if (!src) out.push({ id: r, name: n.name, kind: 'component', change: 'removed' });
    else if (subtreeHash(lib, src) !== copyHash(store, r, src, key)) out.push({ id: r, name: n.name, kind: 'component', change: 'changed' });
  }
  const root = p.doc.nodes[p.doc.root];
  for (const s of stylesOf(store).filter((x) => x.lib === key)) {
    const src = root.styles.find((x) => ns(x.id) === s.id);
    if (!src) out.push({ id: s.id, name: s.name, kind: 'style', change: 'removed' });
    else if (JSON.stringify(copyStyle(src, key)) !== JSON.stringify(s)) out.push({ id: s.id, name: s.name, kind: 'style', change: 'changed' });
  }
  for (const s of root.styles) if (p.info.styles.includes(s.id) && !stylesOf(store).some((x) => x.id === ns(s.id))) out.push({ id: ns(s.id), name: s.name, kind: 'style', change: 'new' });
  for (const col of collectionsOf(store).filter((x) => x.lib === key)) {
    const src = root.variables.find((x) => ns(x.id) === col.id);
    if (!src) out.push({ id: col.id, name: col.name, kind: 'variables', change: 'removed' });
    else if (JSON.stringify(copyCollection(src, key)) !== JSON.stringify(col)) out.push({ id: col.id, name: col.name, kind: 'variables', change: 'changed' });
  }
  for (const col of root.variables) if (p.info.collections.includes(col.id) && !collectionsOf(store).some((x) => x.id === ns(col.id))) out.push({ id: ns(col.id), name: col.name, kind: 'variables', change: 'new' });
  return out;
}

/** A copy's fingerprint, as the library node would have it (prefixes taken back off). */
function copyHash(store: DocStore, copyRoot: string, srcRoot: string, key: string): string {
  const back = (id: string) => (id.startsWith(`${key}~`) ? id.slice(key.length + 1) : id);
  const parts: string[] = [];
  const walk = (id: string) => {
    const n = store.get(id);
    if (!n) return;
    const unNs = copyNode(n, back);
    const { parent: _p, ...rest } = unNs;
    parts.push(JSON.stringify(id === copyRoot ? { ...rest, id: srcRoot, x: 0, y: 0 } : rest));
    n.children.forEach(walk);
  };
  walk(copyRoot);
  return hash(parts.join('\n'));
}

/**
 * Accept a library's new version: its copies in this file are replaced (in
 * place, same ids, so instances follow and keep their overrides), new
 * styles and collections join, and ones the library dropped stay while the
 * file still uses them.
 */
export function acceptUpdate(store: DocStore, p: LibraryPayload) {
  const key = p.info.key;
  const lib = new DocStore(p.doc);
  const ns = (id: string) => libId(key, id);
  store.transact(() => {
    const c = ensureContainer(store, p);
    store.update(c.id, { name: p.info.name, library: { key, version: p.info.version, at: p.info.at } });
    const byCopy = new Map(Object.keys(p.doc.nodes).map((id) => [ns(id), id]));
    const replaced: string[] = [];
    for (const r of [...c.children]) {
      const src = byCopy.get(r);
      if (!src || !lib.get(src)) continue;
      const index = store.get(c.id)!.children.indexOf(r);
      store.remove(r);
      const nodes: Record<string, IodNode> = {};
      const walk = (id: string) => {
        const n = lib.get(id);
        if (!n) return;
        nodes[ns(id)] = copyNode(n, ns);
        n.children.forEach(walk);
      };
      walk(src);
      for (const [ref, url] of Object.entries(p.doc.images)) store.addImage(ref, url);
      store.insertTree(r, nodes, c.id, index);
      replaced.push(src);
    }
    // New dependencies of the updated components.
    if (replaced.length) takeComponents(store, p, replaced);
    const root = p.doc.nodes[p.doc.root];
    const fresh = new Map(root.styles.map((s) => [ns(s.id), copyStyle(s, key)]));
    const usedStyles = styleUses(store);
    store.update(store.doc.root, {
      styles: stylesOf(store)
        .map((s) => (s.lib === key && fresh.has(s.id) ? fresh.get(s.id)! : s))
        .filter((s) => s.lib !== key || fresh.has(s.id) || usedStyles.has(s.id)),
    });
    const freshCols = new Map(root.variables.map((x) => [ns(x.id), copyCollection(x, key)]));
    store.update(store.doc.root, {
      variables: collectionsOf(store).map((x) => (x.lib === key && freshCols.has(x.id) ? freshCols.get(x.id)! : x)),
    });
    takeStylesAndCollections(store, p, p.info.styles, collectionsFor(root.variables, new Set(), new Set(p.info.collections)));
  });
}

function styleUses(store: DocStore): Set<string> {
  const out = new Set<string>();
  for (const n of Object.values(store.doc.nodes)) for (const s of [n.fillStyle, n.strokeStyle, n.textStyle, n.effectStyle]) if (s) out.add(s);
  return out;
}

/** What a library offers to place: components, and sets placed by their first variant. */
export function offeredComponents(p: LibraryPayload): { id: string; name: string; place: string }[] {
  const lib = new DocStore(p.doc);
  return p.info.assets
    .map((id) => lib.get(id))
    .filter((n): n is IodNode => !!n)
    .map((n) => ({ id: n.id, name: n.name, place: n.isComponentSet ? (variantsOf(lib, n.id)[0]?.id ?? '') : n.id }))
    .filter((x) => x.place);
}

/** A component's name for matching across libraries: "Set/Variant" for variants. */
function matchName(store: DocStore, compId: string): string {
  const n = store.get(compId)!;
  const set = setOf(store, compId);
  return set ? `${set.name}/${n.name}` : n.name;
}

/**
 * Point everything the file takes from one library at another library's
 * things with the same names: instances swap to the matching components,
 * layers follow the matching styles and variables. Unmatched uses stay.
 * When nothing uses the old library any more, it is dropped.
 */
export function swapLibrary(store: DocStore, fromKey: string, to: LibraryPayload): { components: number; styles: number; variables: number; missing: number } {
  const res = { components: 0, styles: 0, variables: 0, missing: 0 };
  const lib = new DocStore(to.doc);
  const toKey = to.info.key;
  const ns = (id: string) => libId(toKey, id);
  // Names in the new library.
  const compByName = new Map<string, string>();
  const walkLib = (id: string) => {
    const n = lib.get(id);
    if (!n) return;
    if (n.isComponent) compByName.set(matchName(lib, id), id);
    n.children.forEach(walkLib);
  };
  for (const a of to.info.assets) walkLib(a);
  const toRoot = to.doc.nodes[to.doc.root];
  const styleByName = new Map(toRoot.styles.filter((s) => to.info.styles.includes(s.id)).map((s) => [`${s.type}/${s.name}`, s.id]));
  const varByName = new Map<string, { col: string; v: string }>();
  const colByName = new Map<string, VarCollection>();
  for (const col of toRoot.variables.filter((c) => to.info.collections.includes(c.id))) {
    colByName.set(col.name, col);
    for (const v of col.variables) varByName.set(`${col.name}/${v.name}/${v.type}`, { col: col.id, v: v.id });
  }

  store.transact(() => {
    enableLibraryIn(store, to);
    const from = containerOf(store, fromKey);
    const fromComps = new Set<string>();
    const walkC = (id: string) => {
      const n = store.get(id);
      if (!n) return;
      if (n.isComponent) fromComps.add(id);
      n.children.forEach(walkC);
    };
    if (from) walkC(from.id);
    const fromStyles = new Map(stylesOf(store).filter((s) => s.lib === fromKey).map((s) => [s.id, s]));
    const fromCols = collectionsOf(store).filter((c) => c.lib === fromKey);
    const fromVar = new Map<string, string>();
    for (const col of fromCols) for (const v of col.variables) fromVar.set(v.id, `${col.name}/${v.name}/${v.type}`);
    const fromColName = new Map(fromCols.map((c) => [c.id, c]));

    const layers: string[] = [];
    for (const p of store.get(store.doc.root)!.children) {
      if (store.get(p)?.type !== 'PAGE') continue;
      const walk = (id: string) => {
        const n = store.get(id);
        if (!n) return;
        layers.push(id);
        n.children.forEach(walk);
      };
      walk(p);
    }
    for (const id of layers) {
      const n = store.get(id);
      if (!n) continue;
      if (n.componentId && !n.sourceId && fromComps.has(n.componentId)) {
        const match = compByName.get(matchName(store, n.componentId));
        if (match) {
          const [copy] = takeComponents(store, to, [match]);
          swapInstance(store, id, copy);
          res.components++;
        } else res.missing++;
      }
      const cur = store.get(id);
      if (!cur) continue;
      const patch: Partial<IodNode> = {};
      for (const slot of ['fillStyle', 'strokeStyle', 'textStyle', 'effectStyle'] as const) {
        const st = fromStyles.get(cur[slot]);
        if (!st) continue;
        const match = styleByName.get(`${st.type}/${st.name}`);
        if (match) {
          takeStylesAndCollections(store, to, [match], []);
          patch[slot] = ns(match);
          res.styles++;
        } else res.missing++;
      }
      const binds = { ...cur.varBindings };
      let bChanged = false;
      for (const [k, v] of Object.entries(binds)) {
        const name = fromVar.get(v);
        if (!name) continue;
        const match = varByName.get(name);
        if (match) {
          takeStylesAndCollections(store, to, [], collectionsFor(toRoot.variables, new Set([match.v]), new Set()));
          binds[k] = ns(match.v);
          bChanged = true;
          res.variables++;
        } else res.missing++;
      }
      if (bChanged) patch.varBindings = binds;
      const modes: Record<string, string> = {};
      let mChanged = false;
      for (const [k, m] of Object.entries(cur.varModes)) {
        const col = fromColName.get(k);
        const match = col && colByName.get(col.name);
        const modeName = col?.modes.find((x) => x.id === m)?.name;
        const mode = match?.modes.find((x) => x.name === modeName);
        if (col && match && mode) {
          takeStylesAndCollections(store, to, [], [match.id]);
          modes[ns(match.id)] = ns(mode.id);
          mChanged = true;
        } else modes[k] = m;
      }
      if (mChanged) patch.varModes = modes;
      if (Object.keys(patch).length) store.update(id, patch);
    }
    // The file's own variables that alias the old library's.
    store.update(store.doc.root, {
      variables: collectionsOf(store).map((col) =>
        col.lib
          ? col
          : {
              ...col,
              variables: col.variables.map((v) => ({
                ...v,
                values: Object.fromEntries(
                  Object.entries(v.values).map(([m, x]): [string, VarValue] => {
                    if (typeof x !== 'object' || !fromVar.has(x.alias)) return [m, x];
                    const match = varByName.get(fromVar.get(x.alias)!);
                    if (!match) return [m, x];
                    takeStylesAndCollections(store, to, [], collectionsFor(toRoot.variables, new Set([match.v]), new Set()));
                    return [m, { alias: ns(match.v) }];
                  }),
                ),
              })),
            },
      ),
    });
  });
  if (!res.missing) disableLibrary(store, fromKey);
  return res;
}

/** enableLibrary without its own transaction. */
function enableLibraryIn(store: DocStore, p: LibraryPayload) {
  ensureContainer(store, p);
  const root = p.doc.nodes[p.doc.root];
  takeStylesAndCollections(store, p, p.info.styles, collectionsFor(root.variables, new Set(), new Set(p.info.collections)));
}

/** Components copied from a library into this file, as the instance panel offers them (sets by their first variant). */
export function copiedComponents(store: DocStore, containerId: string): { id: string; name: string; place: string }[] {
  return (store.get(containerId)?.children ?? [])
    .map((c) => store.get(c))
    .filter((n): n is IodNode => !!n && (n.isComponent || n.isComponentSet))
    .map((n) => ({ id: n.id, name: n.name, place: n.isComponentSet ? (variantsOf(store, n.id)[0]?.id ?? '') : n.id }))
    .filter((x) => x.place && !isPrivate(x.name));
}

/** The name of a library this file uses, for labels. */
export const libraryName = (store: DocStore, key: string) => containerOf(store, key)?.name ?? 'Biblioteca';
