// The workspace's published libraries, shared by every open file: the list,
// the versions read so far (parsed once per version) and publishing.
import { DocStore } from './doc/store';
import { parseDocument } from './doc/types';
import { LibraryInfo, LibraryPayload, buildLibrary, libraryCounts } from './editor/library';
import { serialize } from './fileio';
import { LibraryMeta, Workspace, workspace } from './workspace';

const FORMAT = 'iod-library';

/** A published version read from the workspace, with a store to draw and walk it. */
export interface LoadedLibrary {
  payload: LibraryPayload;
  store: DocStore;
}

const strs = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max) : []);

/** Read a published library; anything malformed is an error. */
export function parseLibrary(text: string): LibraryPayload {
  const data = JSON.parse(text) as { format?: string; info?: Partial<LibraryInfo>; file?: unknown };
  if (data?.format !== FORMAT || !data.info || !data.file) throw new Error('Biblioteca corrompida.');
  const doc = parseDocument(data.file);
  const i = data.info;
  const root = doc.nodes[doc.root];
  const hashes: Record<string, string> = {};
  if (i.hashes && typeof i.hashes === 'object') for (const [k, v] of Object.entries(i.hashes).slice(0, 20000)) if (typeof v === 'string') hashes[k] = v.slice(0, 40);
  const info: LibraryInfo = {
    key: typeof i.key === 'string' ? i.key : '',
    name: typeof i.name === 'string' ? i.name.slice(0, 200) : 'Biblioteca',
    version: typeof i.version === 'string' ? i.version.slice(0, 64) : '',
    at: typeof i.at === 'number' && Number.isFinite(i.at) ? i.at : 0,
    description: typeof i.description === 'string' ? i.description.slice(0, 2000) : '',
    assets: strs(i.assets, 20000).filter((id) => doc.nodes[id]?.isComponent || doc.nodes[id]?.isComponentSet),
    styles: strs(i.styles, 20000).filter((id) => root.styles.some((s) => s.id === id)),
    collections: strs(i.collections, 2000).filter((id) => root.variables.some((c) => c.id === id)),
    hashes,
  };
  if (!info.key || !info.version) throw new Error('Biblioteca corrompida.');
  return { info, doc };
}

export function serializeLibrary(p: LibraryPayload): string {
  return JSON.stringify({ format: FORMAT, info: p.info, file: JSON.parse(serialize(p.doc)) });
}

class LibraryHub {
  list: LibraryMeta[] = [];
  /** Set when the list could not be read. */
  error: string | null = null;
  private loaded = new Map<string, LoadedLibrary>();
  private reading: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  private version = 0;

  constructor(private ws: Workspace) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((f) => f());
  }

  /** Read the list again (after publishing, or when a file opens). */
  refresh(): Promise<void> {
    this.reading ??= this.ws
      .libraries()
      .then((l) => {
        this.list = l;
        this.error = null;
      })
      .catch((e) => {
        this.error = e instanceof Error ? e.message : String(e);
      })
      .finally(() => {
        this.reading = null;
        this.emit();
      });
    return this.reading;
  }

  private listed = false;
  /** Read the list the first time something needs it. */
  ensure() {
    if (this.listed) return;
    this.listed = true;
    void this.refresh();
  }

  meta(key: string): LibraryMeta | undefined {
    return this.list.find((m) => m.key === key);
  }

  /** The current published version of a library, parsed once per version. */
  async load(key: string): Promise<LoadedLibrary | null> {
    const meta = this.meta(key);
    const have = this.loaded.get(key);
    if (have && meta && have.payload.info.version === meta.version) return have;
    const text = await this.ws.readLibrary(key);
    if (!text) return null;
    const payload = parseLibrary(text);
    const lib = { payload, store: new DocStore(payload.doc) };
    this.loaded.set(key, lib);
    return lib;
  }

  /** Already parsed (for drawing synchronously); call load() first. */
  cached(key: string): LoadedLibrary | undefined {
    const l = this.loaded.get(key);
    const meta = this.meta(key);
    return l && (!meta || l.payload.info.version === meta.version) ? l : undefined;
  }

  async publish(store: DocStore, key: string, name: string, description: string): Promise<LibraryMeta> {
    const payload = buildLibrary(store, key, name, description);
    const meta: LibraryMeta = { key, name, version: payload.info.version, at: payload.info.at, description: payload.info.description, ...libraryCounts(payload) };
    await this.ws.publishLibrary(meta, serializeLibrary(payload));
    this.loaded.set(key, { payload, store: new DocStore(payload.doc) });
    await this.refresh();
    return meta;
  }

  async unpublish(key: string) {
    await this.ws.unpublishLibrary(key);
    this.loaded.delete(key);
    await this.refresh();
  }
}

export const libraries = new LibraryHub(workspace);
