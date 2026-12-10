// Branch workflows across files: create a branch of the open file, compare
// it with its main file, merge it in, or bring the main file's changes over.
// Files are reached through the window shell (the open tabs and the
// workspace), so a main file open in a tab is read and changed live.
import { BranchRef, IodDocument, newId } from './doc/types';
import { Change, Conflict, Side, changes, conflicts, makeBranch, merge, withRoot } from './editor/branch';
import { deserialize, serialize } from './fileio';
import { DocSession } from './session';
import { RecentFile, Workspace } from './workspace';

/** What branch workflows need from the window: reading and opening files by key. */
export interface Shell {
  /** A file's document as it stands: the open tab's live state, else what is saved. */
  read(key: string): Promise<{ doc: IodDocument; name: string } | null>;
  /** Open a file by key (or switch to its tab). */
  open(key: string, activate?: boolean): Promise<DocSession | null>;
  recents(): Promise<RecentFile[]>;
}

export const branchOf = (s: DocSession): BranchRef | null => s.store.get(s.key)?.branch ?? null;

/** Make a branch of an open file and open it in a new tab. Returns its key. */
export async function createBranch(ws: Workspace, shell: Shell, main: DocSession, name: string): Promise<string> {
  if (branchOf(main)) throw new Error('Este arquivo já é um branch. Crie branches a partir do arquivo principal.');
  main.editor.finishTextEdit();
  await main.flush();
  const doc = main.store.doc;
  const { doc: copy, ref } = makeBranch(doc, main.file.name, name);
  // The base is the main file as it is now, kept in the branch's history.
  await ws.addVersion(copy.root, { id: ref.base, at: Date.now(), label: 'Início do branch', auto: false }, serialize(doc));
  await ws.writeDraft(copy.root, serialize(copy));
  await ws.touchRecent({ key: copy.root, kind: 'draft', name: `${main.file.name} / ${ref.name}`, path: null, thumb: null, updatedAt: Date.now(), branchOf: doc.root });
  await shell.open(copy.root, true);
  return copy.root;
}

/** The branches of a file, newest first. */
export async function branchesOf(shell: Shell, key: string): Promise<RecentFile[]> {
  return (await shell.recents()).filter((r) => r.branchOf === key).sort((a, b) => b.updatedAt - a.updatedAt);
}

export interface Review {
  ref: BranchRef;
  mainName: string;
  /** In the main file's terms (its root id). */
  base: IodDocument;
  main: IodDocument;
  branch: IodDocument;
  /** What the branch changed, and what the main file changed, since the base. */
  ours: { layers: Change[]; file: string[] };
  theirs: { layers: Change[]; file: string[] };
  conflicts: Conflict[];
}

/** Compare a branch with its base and its main file. */
export async function review(ws: Workspace, shell: Shell, branch: DocSession): Promise<Review> {
  const ref = branchOf(branch);
  if (!ref) throw new Error('Este arquivo não é um branch.');
  branch.editor.finishTextEdit();
  const main = await shell.read(ref.main);
  if (!main) throw new Error(`O arquivo principal “${ref.mainName}” não foi encontrado. Abra-o uma vez para o IOD encontrá-lo de novo.`);
  const text = await ws.readVersion(branch.key, ref.base);
  if (text == null) throw new Error('A versão de base deste branch não foi encontrada no histórico.');
  const base = withRoot(deserialize(text), main.doc.root);
  const mine = withRoot(branch.store.doc, main.doc.root);
  return {
    ref,
    mainName: main.name,
    base,
    main: main.doc,
    branch: mine,
    ours: changes(base, mine),
    theirs: changes(base, main.doc),
    conflicts: conflicts(base, main.doc, mine),
  };
}

/** Which side's version a conflict keeps. */
export type Keep = (id: string) => 'branch' | 'main';

/** Replace the branch's content with `doc` (main file's terms) and record `base` as the new common base. */
async function rebase(ws: Workspace, branch: DocSession, doc: IodDocument, base: IodDocument, label: string) {
  const ref = branchOf(branch)!;
  const id = `base-${newId()}`;
  await ws.addVersion(branch.key, { id, at: Date.now(), label, auto: false }, serialize(base));
  const mine = withRoot(structuredClone(doc), branch.key);
  mine.nodes[branch.key] = { ...mine.nodes[branch.key], branch: { ...ref, base: id } };
  branch.editor.select([]);
  branch.store.transact(() => branch.store.replaceContent(mine));
}

/**
 * Merge the branch into its main file, which opens in its tab; the merge is
 * one undo step there. The branch then matches the result.
 */
export async function mergeIntoMain(ws: Workspace, shell: Shell, branch: DocSession, r: Review, keep: Keep): Promise<DocSession> {
  const main = await shell.open(r.ref.main, true);
  if (!main) throw new Error(`Não foi possível abrir “${r.mainName}”.`);
  main.editor.finishTextEdit();
  // Against the main file as it is now (it may have changed since the review).
  const result = merge(r.base, main.store.doc, r.branch, (id): Side => (keep(id) === 'branch' ? 'incoming' : 'current'));
  main.editor.select([]);
  main.store.transact(() => main.store.replaceContent(result));
  await rebase(ws, branch, result, result, `Mesclado em ${r.mainName}`);
  return main;
}

/** Bring the main file's changes into the branch (one undo step); the main file as it is becomes the new base. */
export async function updateFromMain(ws: Workspace, branch: DocSession, r: Review, keep: Keep) {
  const result = merge(r.base, r.branch, r.main, (id): Side => (keep(id) === 'main' ? 'incoming' : 'current'));
  await rebase(ws, branch, result, r.main, `Atualizado com ${r.mainName}`);
}
