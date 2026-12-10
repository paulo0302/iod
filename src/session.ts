// One open document: its store and editor, where it is saved, autosave of
// drafts, the home-screen entry (name and thumbnail) and version history.
import { DocStore } from './doc/store';
import { IodDocument, newId } from './doc/types';
import { Editor } from './editor/editor';
import { deserialize, downloadInBrowser, renderThumbnail, serialize } from './fileio';
import { fileHost } from './webfiles';
import { DocKind, VersionMeta, Workspace } from './workspace';

export interface DocFile {
  kind: DocKind;
  name: string;
  /** Saved files only: a desktop path, or "web:<id>" for a browser file handle. */
  path: string | null;
}

const AUTOSAVE_MS = 800;
const AUTO_VERSION_EVERY_MS = 10 * 60 * 1000;
const THUMB_EVERY_MS = 4000;

export class DocSession {
  readonly key: string;
  readonly store: DocStore;
  readonly editor: Editor;
  file: DocFile;
  private ws: Workspace;
  private timer = 0;
  private lastThumbAt = 0;
  private thumb: string | null = null;
  private lastVersionAt: number | null = null;
  private writing: Promise<void> = Promise.resolve();
  private version = 0;
  private listeners = new Set<() => void>();
  private offStore: () => void;
  /** Last background write failure, shown to the user. */
  error: string | null = null;

  constructor(ws: Workspace, doc: IodDocument, file: DocFile, thumb: string | null = null) {
    this.ws = ws;
    this.key = doc.root;
    this.store = new DocStore(doc);
    this.editor = new Editor(this.store);
    this.file = file;
    this.thumb = thumb;
    this.offStore = this.store.subscribe(() => {
      if (this.file.kind === 'draft' && this.store.dirty) this.scheduleAutosave();
      this.emit();
    });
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

  /** Unsaved changes: for drafts only until the next autosave. */
  get dirty() {
    return this.store.dirty;
  }

  private scheduleAutosave() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), AUTOSAVE_MS);
  }

  /** Write a draft now (no-op for saved files, which save on Ctrl+S). */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.file.kind !== 'draft' || !this.store.dirty) return this.writing;
    const content = serialize(this.store.doc);
    const version = this.store.version;
    this.writing = this.writing
      .then(() => this.ws.writeDraft(this.key, content))
      .then(async () => {
        // Edits made while writing keep the document dirty for the next autosave.
        if (this.store.version === version) this.store.markSaved();
        this.error = null;
        await this.afterWrite(content);
      })
      .catch((err) => {
        this.error = `Falha ao salvar automaticamente: ${err instanceof Error ? err.message : err}`;
        this.emit();
      });
    return this.writing;
  }

  /** Save (Ctrl+S) or save as. Returns a message for the user, or null when cancelled. */
  async save(asNew: boolean): Promise<string | null> {
    this.editor.finishTextEdit();
    if (!fileHost) {
      // Browser without file access: drafts are already kept; "save as" downloads a copy.
      await this.flush();
      if (!asNew) return 'Salvo automaticamente neste navegador';
      downloadInBrowser(`${this.file.name}.iod`, new Blob([serialize(this.store.doc)], { type: 'application/json' }));
      return 'Cópia baixada';
    }
    const content = serialize(this.store.doc);
    const r = await fileHost.saveFile({ path: asNew ? null : this.file.path, content, suggestedName: this.file.name });
    if (!r) return null;
    clearTimeout(this.timer);
    this.file = { kind: 'file', path: r.path, name: r.name.replace(/\.iod$/i, '') };
    this.store.markSaved();
    await this.afterWrite(content, true);
    return `Salvo: ${r.name}`;
  }

  /** Drafts can be renamed freely; a saved file is named by its file. */
  rename(name: string) {
    const v = name.trim().slice(0, 200);
    if (!v || this.file.kind !== 'draft' || v === this.file.name) return;
    this.file = { ...this.file, name: v };
    void this.touchRecent();
    this.emit();
  }

  private async afterWrite(content: string, force = false) {
    if (force || Date.now() - this.lastThumbAt > THUMB_EVERY_MS) {
      this.lastThumbAt = Date.now();
      this.thumb = await renderThumbnail(this.store).catch(() => this.thumb);
    }
    await this.touchRecent();
    if (this.lastVersionAt == null) {
      const list = await this.ws.versions(this.key);
      this.lastVersionAt = list[0]?.at ?? 0;
    }
    if (Date.now() - this.lastVersionAt > AUTO_VERSION_EVERY_MS) await this.addVersion(null, content);
    this.emit();
  }

  touchRecent() {
    const branchOf = this.store.get(this.key)?.branch?.main ?? null;
    return this.ws.touchRecent({ key: this.key, kind: this.file.kind, name: this.file.name, path: this.file.path, thumb: this.thumb, updatedAt: Date.now(), branchOf });
  }

  // ---- Version history ----------------------------------------------------
  versions(): Promise<VersionMeta[]> {
    return this.ws.versions(this.key);
  }
  async addVersion(label: string | null, content = serialize(this.store.doc)) {
    const at = Date.now();
    await this.ws.addVersion(this.key, { id: newId(), at, label, auto: label == null }, content);
    this.lastVersionAt = at;
    this.emit();
  }
  async loadVersion(id: string): Promise<IodDocument> {
    const text = await this.ws.readVersion(this.key, id);
    if (text == null) throw new Error('Esta versão não foi encontrada.');
    return deserialize(text);
  }
  /** Bring back an earlier state: the current one is kept as a version first, and the restore can be undone. */
  async restore(doc: IodDocument) {
    this.editor.finishTextEdit();
    await this.addVersion('Antes de restaurar');
    this.store.transact(() => this.store.replaceContent(doc));
    this.editor.select([]);
  }

  /** Flush pending work and stop listening (closing the tab). */
  async dispose() {
    await this.flush();
    this.lastThumbAt = Date.now();
    this.thumb = await renderThumbnail(this.store).catch(() => this.thumb);
    if (this.file.kind === 'draft' || !this.store.dirty) await this.touchRecent().catch(() => {});
    this.offStore();
    this.listeners.clear();
  }
}
