// Branches: a copy of a file to explore changes in, merged back later.
//
// A branch is its own document (its own key and history) whose nodes keep
// the main file's ids. Its DOCUMENT records the main file and a base: the
// main file as it was when the two last met, kept in the branch's history.
// Comparing each side with the base tells who changed what; a merge takes
// each layer from the side that changed it, and asks when both did.
import { BranchRef, IodDocument, IodNode, TYPE_LABEL, newId } from '../doc/types';

/** Root fields compared one by one (styles, variables, flows…); the rest of the root is structure. */
const ROOT_SKIP = new Set<keyof IodNode>(['id', 'parent', 'children', 'branch', 'name']);
const NODE_SKIP = new Set<keyof IodNode>(['children']);

const clone = <T>(v: T): T => structuredClone(v);

/** A document with another root id (nodes keep theirs): how main and branch are compared. */
export function withRoot(doc: IodDocument, root: string): IodDocument {
  if (doc.root === root) return doc;
  const nodes: Record<string, IodNode> = {};
  for (const [id, n] of Object.entries(doc.nodes)) {
    if (id === doc.root) nodes[root] = { ...n, id: root };
    else nodes[id] = n.parent === doc.root ? { ...n, parent: root } : n;
  }
  return { root, nodes, images: doc.images };
}

/** A new branch of a document: same layers under a new key, pointing at the main file. */
export function makeBranch(main: IodDocument, mainName: string, name: string): { doc: IodDocument; ref: BranchRef } {
  const root = newId();
  const doc = clone(withRoot(main, root));
  const ref: BranchRef = { main: main.root, mainName: mainName.slice(0, 200), name: name.trim().slice(0, 200) || 'Branch', base: `base-${newId()}`, at: Date.now() };
  doc.nodes[root].branch = ref;
  return { doc, ref };
}

const key = (n: IodNode | undefined, root: boolean): string | undefined => {
  if (!n) return undefined;
  const skip = root ? ROOT_SKIP : NODE_SKIP;
  const o: Record<string, unknown> = {};
  for (const k of Object.keys(n).sort()) if (!skip.has(k as keyof IodNode)) o[k] = (n as unknown as Record<string, unknown>)[k];
  return JSON.stringify(o);
};
const rootField = (n: IodNode | undefined, f: string) => JSON.stringify(n ? (n as unknown as Record<string, unknown>)[f] : undefined);

// ---- What changed ------------------------------------------------------------------

export type ChangeKind = 'added' | 'changed' | 'removed';

/** A change, reported on the layer at the top of a page that holds it (or the page itself). */
export interface Change {
  page: string;
  pageName: string;
  /** The top layer (or page) id. */
  id: string;
  name: string;
  type: string;
  kind: ChangeKind;
}

/** File-wide settings that changed (styles, variables, prototype…), by label. */
const ROOT_LABEL: Record<string, string> = { styles: 'Estilos', variables: 'Variáveis', flows: 'Fluxos de protótipo' };

/** Where a node sits: its page and the top layer holding it. */
function placeOf(doc: IodDocument, id: string): { page: IodNode; top: IodNode } | null {
  let cur = doc.nodes[id];
  let top = cur;
  while (cur && cur.parent) {
    const p = doc.nodes[cur.parent];
    if (!p) return null;
    if (p.type === 'PAGE') return { page: p, top: cur };
    if (p.type === 'DOCUMENT') return cur.type === 'PAGE' ? { page: cur, top: cur } : null;
    top = p;
    cur = p;
  }
  return cur?.type === 'PAGE' ? { page: cur, top } : null;
}

/** Layers changed from `base` to `doc` (same root), one entry per top layer, plus file-wide fields. */
export function changes(base: IodDocument, doc: IodDocument): { layers: Change[]; file: string[] } {
  const out = new Map<string, Change>();
  const ids = new Set([...Object.keys(base.nodes), ...Object.keys(doc.nodes)]);
  ids.delete(doc.root);
  for (const id of ids) {
    const b = base.nodes[id],
      d = doc.nodes[id];
    // A reorder inside a layer counts; a page's list of layers changes with them, which are reported on their own.
    const moved = b && d && d.type !== 'PAGE' && JSON.stringify(b.children) !== JSON.stringify(d.children);
    if (key(b, false) === key(d, false) && !moved) continue;
    const at = placeOf(d ? doc : base, id);
    if (!at || at.top.type === 'LIBRARY') continue;
    const kind: ChangeKind = at.top.id === id ? (!b ? 'added' : !d ? 'removed' : 'changed') : 'changed';
    const prev = out.get(at.top.id);
    if (prev && prev.kind !== 'changed') continue;
    // A top layer added or removed is reported as such; changes inside it are part of that.
    if (!prev || kind !== 'changed') out.set(at.top.id, { page: at.page.id, pageName: at.page.name, id: at.top.id, name: at.top.name, type: TYPE_LABEL[at.top.type], kind });
  }
  const file: string[] = [];
  const rb = base.nodes[base.root],
    rd = doc.nodes[doc.root];
  for (const f of Object.keys(rd ?? {})) if (!ROOT_SKIP.has(f as keyof IodNode) && rootField(rb, f) !== rootField(rd, f)) file.push(ROOT_LABEL[f] ?? 'Configurações do arquivo');
  if (JSON.stringify(rb?.children) !== JSON.stringify(rd?.children)) file.push('Ordem das páginas');
  return { layers: [...out.values()], file: [...new Set(file)] };
}

// ---- Merge ---------------------------------------------------------------------------

/** A layer (or file-wide field) both sides changed differently. */
export interface Conflict {
  /** Node id, or `root:<field>` for a file-wide field. */
  id: string;
  label: string;
  page: string;
}

/** Which side wins a conflict: the incoming changes, or what is already there. */
export type Side = 'incoming' | 'current';

/** Both sides changed the same things differently. */
export function conflicts(base: IodDocument, current: IodDocument, incoming: IodDocument): Conflict[] {
  const out: Conflict[] = [];
  const ids = new Set([...Object.keys(base.nodes), ...Object.keys(current.nodes), ...Object.keys(incoming.nodes)]);
  ids.delete(base.root);
  for (const id of ids) {
    const b = key(base.nodes[id], false),
      c = key(current.nodes[id], false),
      i = key(incoming.nodes[id], false);
    if (c === i || b === c || b === i) continue;
    const n = incoming.nodes[id] ?? current.nodes[id] ?? base.nodes[id];
    if (n.type === 'LIBRARY') continue;
    const at = placeOf(incoming.nodes[id] ? incoming : current.nodes[id] ? current : base, id);
    out.push({ id, label: `${TYPE_LABEL[n.type]} “${n.name}”`, page: at?.page.name ?? '' });
  }
  const rb = base.nodes[base.root],
    rc = current.nodes[current.root],
    ri = incoming.nodes[incoming.root];
  const fields = new Set([...Object.keys(rc), ...Object.keys(ri)]);
  for (const f of fields) {
    if (ROOT_SKIP.has(f as keyof IodNode)) continue;
    const b = rootField(rb, f),
      c = rootField(rc, f),
      i = rootField(ri, f);
    if (c !== i && b !== c && b !== i) out.push({ id: `root:${f}`, label: ROOT_LABEL[f] ?? 'Configurações do arquivo', page: '' });
  }
  return out;
}

/**
 * Three-way merge of documents sharing a root id: each layer comes from the
 * side that changed it since `base`; where both did, `choose` decides
 * (default: incoming). Layers whose container no longer exists are dropped.
 */
export function merge(base: IodDocument, current: IodDocument, incoming: IodDocument, choose: (id: string) => Side = () => 'incoming'): IodDocument {
  const root = current.root;
  const pick = <T>(id: string, b: string | undefined, c: string | undefined, i: string | undefined, cv: T, iv: T): T => {
    if (c === i || b === i) return cv;
    if (b === c) return iv;
    return choose(id) === 'incoming' ? iv : cv;
  };
  const nodes: Record<string, IodNode> = {};
  const ids = new Set([...Object.keys(base.nodes), ...Object.keys(current.nodes), ...Object.keys(incoming.nodes)]);
  ids.delete(root);
  for (const id of ids) {
    const n = pick(id, key(base.nodes[id], false), key(current.nodes[id], false), key(incoming.nodes[id], false), current.nodes[id], incoming.nodes[id]);
    if (n) nodes[id] = clone(n);
  }
  // The root: structure from current; each file-wide field from the side that changed it.
  const rb = base.nodes[root],
    rc = current.nodes[root],
    ri = incoming.nodes[root];
  const r = clone(rc);
  for (const f of new Set([...Object.keys(rc), ...Object.keys(ri)])) {
    if (ROOT_SKIP.has(f as keyof IodNode)) continue;
    const v = pick(`root:${f}`, rootField(rb, f), rootField(rc, f), rootField(ri, f), (rc as unknown as Record<string, unknown>)[f], (ri as unknown as Record<string, unknown>)[f]);
    (r as unknown as Record<string, unknown>)[f] = clone(v);
  }
  nodes[root] = r;

  // Drop layers whose chain does not reach the root (their container was removed).
  const reaches = new Map<string, boolean>();
  const ok = (id: string, depth = 0): boolean => {
    if (id === root) return true;
    if (reaches.has(id)) return reaches.get(id)!;
    const n = nodes[id];
    const v = !!n && !!n.parent && depth < 1000 && !!nodes[n.parent] && ok(n.parent, depth + 1);
    reaches.set(id, v);
    return v;
  };
  for (const id of Object.keys(nodes)) if (!ok(id)) delete nodes[id];

  // Children: the order of the side that reordered (else current), then whatever moved in, after its neighbour on the incoming side.
  const childrenOf = new Map<string, string[]>();
  for (const [id, n] of Object.entries(nodes)) if (n.parent) (childrenOf.get(n.parent) ?? childrenOf.set(n.parent, []).get(n.parent)!).push(id);
  for (const [pid, p] of Object.entries(nodes)) {
    const members = new Set(childrenOf.get(pid) ?? []);
    const b = base.nodes[pid]?.children,
      c = current.nodes[pid]?.children,
      i = incoming.nodes[pid]?.children;
    const order = (JSON.stringify(b) === JSON.stringify(c) && i ? i : (c ?? i ?? [])).filter((id) => members.has(id));
    const placed = new Set(order);
    const from = i ?? c ?? [];
    for (const id of from) {
      if (!members.has(id) || placed.has(id)) continue;
      const k = from.indexOf(id);
      let at = order.length;
      for (let j = k - 1; j >= 0; j--) {
        const q = order.indexOf(from[j]);
        if (q >= 0) {
          at = q + 1;
          break;
        }
      }
      if (k === 0) at = 0;
      order.splice(at, 0, id);
      placed.add(id);
    }
    for (const id of members) if (!placed.has(id)) order.push(id);
    p.children = order;
  }
  if (!nodes[root].children.some((id) => nodes[id]?.type === 'PAGE')) {
    // Never leave a file without pages.
    const page = Object.values(current.nodes).find((n) => n.type === 'PAGE' && n.parent === root);
    if (page) {
      nodes[page.id] = { ...clone(page), children: [] };
      nodes[root].children = [page.id];
    }
  }
  // Pictures any kept paint may use.
  const images = { ...current.images, ...incoming.images };
  return { root, nodes, images };
}
