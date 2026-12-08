// Local workspace: recent files, autosaved drafts and version history.
// Desktop: files in the app's data folder, written by the main process.
// Browser (npm run web): IndexedDB. Both satisfy the same interface.

export type DocKind = 'draft' | 'file';

export interface RecentFile {
  /** Stable document key (the document's root id). */
  key: string;
  kind: DocKind;
  name: string;
  /** Desktop files only: where the document is saved. */
  path: string | null;
  /** Small JPEG data URL of the first page. */
  thumb: string | null;
  updatedAt: number;
}

export interface VersionMeta {
  id: string;
  at: number;
  /** Name given by the user; null for automatic versions. */
  label: string | null;
  auto: boolean;
}

export interface Workspace {
  /** Whether documents can live at file paths (desktop) or only as drafts (browser). */
  readonly hasFiles: boolean;
  recents(): Promise<RecentFile[]>;
  touchRecent(r: RecentFile): Promise<void>;
  /** Remove from recents; drafts are deleted with their history. */
  forget(key: string): Promise<void>;
  readDraft(key: string): Promise<string | null>;
  writeDraft(key: string, content: string): Promise<void>;
  /** Read a recent file from its saved path (desktop). */
  openRecentFile(key: string): Promise<{ path: string; name: string; content: string } | null>;
  versions(key: string): Promise<VersionMeta[]>;
  readVersion(key: string, id: string): Promise<string | null>;
  addVersion(key: string, meta: VersionMeta, content: string): Promise<void>;
}

export const MAX_AUTO_VERSIONS = 100;

// ---- Browser implementation (IndexedDB key/value) -------------------------

function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('iod-workspace', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

class BrowserWorkspace implements Workspace {
  readonly hasFiles = false;
  private db = idb();

  private async op<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
    const db = await this.db;
    return new Promise((res, rej) => {
      const tx = db.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => res(req ? req.result : undefined);
      tx.onerror = () => rej(tx.error);
    });
  }
  private get<T>(k: string) {
    return this.op<T>('readonly', (s) => s.get(k) as IDBRequest<T>);
  }
  private put(k: string, v: unknown) {
    return this.op('readwrite', (s) => void s.put(v, k));
  }
  private del(k: string) {
    return this.op('readwrite', (s) => void s.delete(k));
  }

  async recents() {
    return ((await this.get<RecentFile[]>('recents')) ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async touchRecent(r: RecentFile) {
    const list = (await this.recents()).filter((x) => x.key !== r.key);
    await this.put('recents', [r, ...list]);
  }
  async forget(key: string) {
    await this.put('recents', (await this.recents()).filter((x) => x.key !== key));
    for (const v of await this.versions(key)) await this.del(`version:${key}:${v.id}`);
    await this.del(`versions:${key}`);
    await this.del(`draft:${key}`);
  }
  async readDraft(key: string) {
    return (await this.get<string>(`draft:${key}`)) ?? null;
  }
  async writeDraft(key: string, content: string) {
    await this.put(`draft:${key}`, content);
  }
  async openRecentFile() {
    return null;
  }
  async versions(key: string) {
    return (await this.get<VersionMeta[]>(`versions:${key}`)) ?? [];
  }
  async readVersion(key: string, id: string) {
    return (await this.get<string>(`version:${key}:${id}`)) ?? null;
  }
  async addVersion(key: string, meta: VersionMeta, content: string) {
    let list = [meta, ...(await this.versions(key))];
    const autos = list.filter((v) => v.auto);
    for (const old of autos.slice(MAX_AUTO_VERSIONS)) {
      await this.del(`version:${key}:${old.id}`);
      list = list.filter((v) => v.id !== old.id);
    }
    await this.put(`version:${key}:${meta.id}`, content);
    await this.put(`versions:${key}`, list);
  }
}

// ---- Desktop implementation (main process via preload) --------------------

class DesktopWorkspace implements Workspace {
  readonly hasFiles = true;
  constructor(private api: IodWorkspaceApi) {}
  recents = () => this.api.recents();
  touchRecent = (r: RecentFile) => this.api.touchRecent(r);
  forget = (key: string) => this.api.forget(key);
  readDraft = (key: string) => this.api.readDraft(key);
  writeDraft = (key: string, content: string) => this.api.writeDraft(key, content);
  openRecentFile = (key: string) => this.api.openRecentFile(key);
  versions = (key: string) => this.api.versions(key);
  readVersion = (key: string, id: string) => this.api.readVersion(key, id);
  addVersion = (key: string, meta: VersionMeta, content: string) => this.api.addVersion(key, meta, content);
}

export const workspace: Workspace = window.iod ? new DesktopWorkspace(window.iod.ws) : new BrowserWorkspace();
