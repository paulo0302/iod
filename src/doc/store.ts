import { IodDocument, IodNode } from './types';

/** One node's state before and after a transaction (null = absent). */
interface Change {
  id: string;
  before: IodNode | null;
  after: IodNode | null;
}
interface Entry {
  changes: Change[];
  mergeKey?: string;
  at: number;
}

const clone = (n: IodNode | undefined | null): IodNode | null => (n ? structuredClone(n) : null);
const same = (a: IodNode | null, b: IodNode | null) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Owns the document. All edits go through transactions, which record the
 * before/after state of every touched node; undo and redo replay those.
 * Nested transact() calls (e.g. during a drag held open with begin/end)
 * join the outer transaction, so one gesture is one undo step.
 */
export class DocStore {
  doc: IodDocument;
  version = 0;
  dirty = false;
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private tx: Map<string, IodNode | null> | null = null;
  private depth = 0;
  private pendingMerge?: string;
  private listeners = new Set<() => void>();
  /**
   * Runs at the end of every transaction (nested ones too, so a drag stays
   * laid out) with the nodes touched so far; its edits join the transaction.
   */
  normalize: ((touched: string[]) => void) | null = null;
  private normalizing = false;

  constructor(doc: IodDocument) {
    this.doc = doc;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((f) => f());
  }

  get(id: string | null | undefined): IodNode | undefined {
    return id ? this.doc.nodes[id] : undefined;
  }
  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  /** Replace the whole document (open / new). Clears history. */
  load(doc: IodDocument) {
    this.doc = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.emit();
  }
  markSaved() {
    this.dirty = false;
    this.emit();
  }

  /**
   * Register image bytes under their content hash. Images are immutable and
   * only referenced by paints, so this is not an undo step: undoing the paint
   * that uses an image leaves the image unused, and save drops unused images.
   */
  addImage(ref: string, dataUrl: string) {
    if (this.doc.images[ref]) return;
    this.doc.images[ref] = dataUrl;
  }

  begin(mergeKey?: string) {
    if (this.depth++ === 0) {
      this.tx = new Map();
      this.serial++;
      this.synced.clear();
      this.pendingMerge = mergeKey;
    }
  }
  end() {
    if (this.normalize && this.tx && !this.normalizing) {
      this.normalizing = true;
      try {
        this.normalize([...this.tx.keys()]);
      } finally {
        this.normalizing = false;
      }
    }
    if (--this.depth > 0) return this.emit();
    const tx = this.tx!;
    this.tx = null;
    const changes: Change[] = [];
    for (const [id, before] of tx) {
      const after = clone(this.doc.nodes[id]);
      if (!same(before, after)) changes.push({ id, before, after });
    }
    if (changes.length) {
      const last = this.undoStack.at(-1);
      const now = Date.now();
      if (this.pendingMerge && last && last.mergeKey === this.pendingMerge && now - last.at < 1500) {
        // Merge: keep the oldest "before" for each node, take the newest "after".
        for (const c of changes) {
          const prev = last.changes.find((p) => p.id === c.id);
          if (prev) prev.after = c.after;
          else last.changes.push(c);
        }
        last.at = now;
      } else {
        this.undoStack.push({ changes, mergeKey: this.pendingMerge, at: now });
        if (this.undoStack.length > 500) this.undoStack.shift();
      }
      this.redoStack = [];
      this.dirty = true;
    }
    this.emit();
  }
  transact(fn: () => void, mergeKey?: string) {
    this.begin(mergeKey);
    try {
      fn();
    } finally {
      this.end();
    }
  }

  /** A node's state when the open transaction began: undefined if it is untouched (or no transaction is open), null if it was created. */
  before(id: string): IodNode | null | undefined {
    return this.tx?.has(id) ? this.tx.get(id)! : undefined;
  }
  /** Ids touched by the open transaction so far. */
  touchedIds(): string[] {
    return this.tx ? [...this.tx.keys()] : [];
  }
  /** Increases with every outermost transaction. */
  serial = 0;
  /** "id:key" pairs a sync step wrote in the open transaction (so they aren't taken for the user's edits). */
  private synced = new Set<string>();
  markSynced(id: string, keys: Iterable<string>) {
    for (const k of keys) this.synced.add(id + ':' + k);
  }
  isSynced(id: string, key: string) {
    return this.synced.has(id + ':' + key);
  }

  private touch(id: string) {
    if (!this.tx) throw new Error('Edits must run inside a transaction');
    if (!this.tx.has(id)) this.tx.set(id, clone(this.doc.nodes[id]));
  }

  update(id: string, patch: Partial<IodNode>) {
    const n = this.doc.nodes[id];
    if (!n) return;
    this.touch(id);
    Object.assign(n, patch);
  }

  insert(node: IodNode, parentId: string, index?: number) {
    const p = this.doc.nodes[parentId];
    if (!p) throw new Error('Parent not found');
    this.touch(node.id);
    this.touch(parentId);
    node.parent = parentId;
    this.doc.nodes[node.id] = node;
    p.children = [...p.children];
    if (index == null || index < 0 || index > p.children.length) p.children.push(node.id);
    else p.children.splice(index, 0, node.id);
  }

  /** Insert a detached subtree (nodes keyed by id, linked by children) so every node is recorded for undo. */
  insertTree(id: string, nodes: Record<string, IodNode>, parentId: string, index?: number) {
    const n = nodes[id];
    const kids = [...n.children];
    n.children = [];
    this.insert(n, parentId, index);
    for (const c of kids) this.insertTree(c, nodes, id);
  }

  remove(id: string) {
    const n = this.doc.nodes[id];
    if (!n) return;
    for (const c of [...n.children]) this.remove(c);
    this.touch(id);
    if (n.parent && this.doc.nodes[n.parent]) {
      this.touch(n.parent);
      const p = this.doc.nodes[n.parent];
      p.children = p.children.filter((c) => c !== id);
    }
    delete this.doc.nodes[id];
  }

  /** Move a node under another parent at an index (keeps its local x/y). */
  reparent(id: string, parentId: string, index?: number) {
    const n = this.doc.nodes[id];
    const np = this.doc.nodes[parentId];
    if (!n || !np || this.isAncestor(id, parentId)) return;
    this.touch(id);
    if (n.parent) {
      this.touch(n.parent);
      const op = this.doc.nodes[n.parent];
      op.children = op.children.filter((c) => c !== id);
    }
    this.touch(parentId);
    np.children = [...np.children];
    if (index == null || index < 0 || index > np.children.length) np.children.push(id);
    else np.children.splice(index, 0, id);
    n.parent = parentId;
  }

  /**
   * Replace every node with another state of the same document (e.g. a
   * version from history). Runs inside a transaction, so it is one undo step.
   */
  replaceContent(next: IodDocument) {
    if (next.root !== this.doc.root) throw new Error('A versão pertence a outro documento.');
    for (const [k, v] of Object.entries(next.images)) this.addImage(k, v);
    const ids = new Set([...Object.keys(this.doc.nodes), ...Object.keys(next.nodes)]);
    for (const id of ids) {
      this.touch(id);
      if (next.nodes[id]) this.doc.nodes[id] = clone(next.nodes[id])!;
      else delete this.doc.nodes[id];
    }
  }

  /** True if `a` is `b` or one of b's ancestors. */
  isAncestor(a: string, b: string): boolean {
    let cur: string | null = b;
    while (cur) {
      if (cur === a) return true;
      cur = this.doc.nodes[cur]?.parent ?? null;
    }
    return false;
  }

  undo() {
    const e = this.undoStack.pop();
    if (!e) return;
    for (const c of [...e.changes].reverse()) this.apply(c.id, c.before);
    this.redoStack.push(e);
    this.dirty = true;
    this.emit();
  }
  redo() {
    const e = this.redoStack.pop();
    if (!e) return;
    for (const c of e.changes) this.apply(c.id, c.after);
    this.undoStack.push(e);
    this.dirty = true;
    this.emit();
  }
  private apply(id: string, state: IodNode | null) {
    if (state) this.doc.nodes[id] = structuredClone(state);
    else delete this.doc.nodes[id];
  }
}
