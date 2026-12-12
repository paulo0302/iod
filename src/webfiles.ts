// Browser files on disk through the File System Access API (Chrome, Edge):
// open a .iod, save it back with Ctrl+S, save as, and export. Each file keeps
// its handle in IndexedDB under a "web:<id>" path, so it reopens from the
// recents list (the browser asks to allow access again after a restart).
// Elsewhere the browser keeps drafts only and downloads copies.

import type { ExportFormat } from './fileio';

export const webFiles = typeof window !== 'undefined' && 'showOpenFilePicker' in window && 'showSaveFilePicker' in window;

/** What the app needs from where files live: the desktop bridge or this. */
export type FileHost = Pick<IodDesktopApi, 'openFile' | 'saveFile' | 'exportFile'>;

const PREFIX = 'web:';
export const isWebPath = (p: string | null | undefined): p is string => !!p && p.startsWith(PREFIX);

const IOD_TYPE: FilePickerType = { description: 'Arquivo IOD', accept: { 'application/json': ['.iod'] } };
const EXPORT_TYPES: Record<ExportFormat, FilePickerType> = {
  png: { description: 'Imagem PNG', accept: { 'image/png': ['.png'] } },
  jpg: { description: 'Imagem JPG', accept: { 'image/jpeg': ['.jpg', '.jpeg'] } },
  webp: { description: 'Imagem WebP', accept: { 'image/webp': ['.webp'] } },
  svg: { description: 'Imagem SVG', accept: { 'image/svg+xml': ['.svg'] } },
  pdf: { description: 'Documento PDF', accept: { 'application/pdf': ['.pdf'] } },
};

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('iod-files', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('handles');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function op<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('handles', mode);
    const req = fn(tx.objectStore('handles'));
    tx.oncomplete = () => res(req ? req.result : undefined);
    tx.onerror = () => rej(tx.error);
  });
}
const getHandle = (path: string) => op<FileSystemFileHandle>('readonly', (s) => s.get(path) as IDBRequest<FileSystemFileHandle>);
/** The path a handle is kept under: the one it already has when the same file was opened before. */
async function keep(h: FileSystemFileHandle): Promise<string> {
  const d = await db();
  const known = await new Promise<string | null>((res, rej) => {
    const req = d.transaction('handles').objectStore('handles').openCursor();
    const seen: Promise<boolean>[] = [];
    const keys: string[] = [];
    req.onsuccess = () => {
      const c = req.result;
      if (c) {
        keys.push(String(c.key));
        seen.push((c.value as FileSystemFileHandle).isSameEntry(h).catch(() => false));
        c.continue();
      } else Promise.all(seen).then((same) => res(keys[same.indexOf(true)] ?? null), rej);
    };
    req.onerror = () => rej(req.error);
  });
  if (known) return known;
  const path = `${PREFIX}${crypto.randomUUID()}`;
  await op('readwrite', (s) => void s.put(h, path));
  return path;
}
/** Drop a file's handle (when it leaves the recents list). */
export async function forgetWebFile(path: string) {
  await op('readwrite', (s) => void s.delete(path));
}

/** Read or write access, asking the user when the browser needs it. */
async function allowed(h: FileSystemFileHandle, mode: 'read' | 'readwrite') {
  if ((await h.queryPermission({ mode })) === 'granted') return true;
  return (await h.requestPermission({ mode })) === 'granted';
}

const cancelled = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

async function write(h: FileSystemFileHandle, data: string | ArrayBuffer) {
  if (!(await allowed(h, 'readwrite'))) throw new Error('O navegador não permitiu gravar no arquivo.');
  const w = await h.createWritable();
  await w.write(data);
  await w.close();
}

async function saveAs(suggestedName: string, type: FilePickerType): Promise<FileSystemFileHandle | null> {
  try {
    return await window.showSaveFilePicker({ suggestedName, types: [type] });
  } catch (err) {
    if (cancelled(err)) return null;
    throw err;
  }
}

/** A file handed over by the browser (the open dialog, or the system opening a .iod with the installed app). */
export async function openHandle(h: FileSystemFileHandle): Promise<{ path: string; name: string; content: string }> {
  const content = await (await h.getFile()).text();
  return { path: await keep(h), name: h.name, content };
}

export const webFileHost: FileHost = {
  async openFile() {
    let h: FileSystemFileHandle;
    try {
      [h] = await window.showOpenFilePicker({ types: [IOD_TYPE], multiple: false });
    } catch (err) {
      if (cancelled(err)) return null;
      throw err;
    }
    return openHandle(h);
  },
  async saveFile({ path, content, suggestedName }) {
    let h = path ? await getHandle(path) : undefined;
    if (!h) {
      h = (await saveAs(`${suggestedName}.iod`, IOD_TYPE)) ?? undefined;
      if (!h) return null;
      path = await keep(h);
    }
    await write(h, content);
    return { path: path!, name: h.name };
  },
  async exportFile({ data, suggestedName, ext }) {
    const h = await saveAs(`${suggestedName}.${ext}`, EXPORT_TYPES[ext]);
    if (!h) return null;
    await write(h, data);
    return { path: '', name: h.name };
  },
};

/** A recent file, read again from its handle; null when it is gone or access was refused. */
export async function readWebFile(path: string): Promise<{ path: string; name: string; content: string } | null> {
  const h = await getHandle(path);
  if (!h || !(await allowed(h, 'read'))) return null;
  try {
    return { path, name: h.name, content: await (await h.getFile()).text() };
  } catch {
    return null;
  }
}

/** Where documents are opened, saved and exported: the desktop app, the browser's file access, or nowhere (drafts and downloads). */
export const fileHost: FileHost | null = typeof window !== 'undefined' && window.iod ? window.iod : webFiles ? webFileHost : null;
