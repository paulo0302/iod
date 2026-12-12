// API exposed by electron/preload.cjs. Absent when running in a plain browser.
interface IodWorkspaceApi {
  recents(): Promise<import('./workspace').RecentFile[]>;
  touchRecent(r: import('./workspace').RecentFile): Promise<void>;
  forget(key: string): Promise<void>;
  readDraft(key: string): Promise<string | null>;
  writeDraft(key: string, content: string): Promise<void>;
  openRecentFile(key: string): Promise<{ path: string; name: string; content: string } | null>;
  versions(key: string): Promise<import('./workspace').VersionMeta[]>;
  readVersion(key: string, id: string): Promise<string | null>;
  addVersion(key: string, meta: import('./workspace').VersionMeta, content: string): Promise<void>;
  libraries(): Promise<import('./workspace').LibraryMeta[]>;
  readLibrary(key: string): Promise<string | null>;
  publishLibrary(meta: import('./workspace').LibraryMeta, content: string): Promise<void>;
  unpublishLibrary(key: string): Promise<void>;
}
interface IodDesktopApi {
  openFile(): Promise<{ path: string; name: string; content: string } | null>;
  saveFile(args: { path: string | null; content: string; suggestedName: string }): Promise<{ path: string; name: string } | null>;
  exportFile(args: { data: ArrayBuffer; suggestedName: string; ext: 'png' | 'jpg' | 'webp' | 'svg' | 'pdf' }): Promise<{ path: string; name: string } | null>;
  /** Print SVG pages (sizes in points) to one vector PDF. */
  renderPdf(args: { pages: { svg: string; w: number; h: number }[] }): Promise<ArrayBuffer>;
  setDirty(value: boolean): void;
  onMenu(cb: (cmd: string) => void): () => void;
  /** Files the system opened with IOD (content null when unreadable). */
  onLaunchFiles(cb: (files: { path: string; name: string; content: string | null }[]) => void): () => void;
  ws: IodWorkspaceApi;
}
interface Window {
  iod?: IodDesktopApi;
  // File System Access API (Chrome, Edge).
  showOpenFilePicker(o?: { types?: FilePickerType[]; multiple?: boolean }): Promise<FileSystemFileHandle[]>;
  showSaveFilePicker(o?: { suggestedName?: string; types?: FilePickerType[] }): Promise<FileSystemFileHandle>;
  /** Installed web app: files the system opens with it. */
  launchQueue?: { setConsumer(cb: (p: { files: readonly FileSystemHandle[] }) => void): void };
}
interface FilePickerType {
  description: string;
  accept: Record<string, string[]>;
}
interface FileSystemHandle {
  queryPermission(o: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
}
