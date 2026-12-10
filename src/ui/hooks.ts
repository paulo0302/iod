import { createContext, useContext, useSyncExternalStore } from 'react';
import { Editor } from '../editor/editor';
import { libraries } from '../libraries';
import { DocSession } from '../session';
import type { Shell } from '../branches';

export const EditorContext = createContext<Editor | null>(null);
/** The open file (its key and name), for what works across files: libraries. */
export const SessionContext = createContext<DocSession | null>(null);

/** The window: reading and opening other files (branches). */
export const ShellContext = createContext<Shell | null>(null);
export function useShell(): Shell | null {
  return useContext(ShellContext);
}

export function useSession(): DocSession | null {
  return useContext(SessionContext);
}

/** The workspace's published libraries, re-rendering the caller when the list changes. */
export function useLibraries() {
  useSyncExternalStore(libraries.subscribe, libraries.getVersion);
  return libraries;
}

/** The editor, re-rendering the caller whenever editor or document state changes. */
export function useEditor(): Editor {
  const editor = useContext(EditorContext)!;
  useSyncExternalStore(editor.subscribe, editor.getVersion);
  return editor;
}
