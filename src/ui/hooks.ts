import { createContext, useContext, useSyncExternalStore } from 'react';
import { Editor } from '../editor/editor';

export const EditorContext = createContext<Editor | null>(null);

/** The editor, re-rendering the caller whenever editor or document state changes. */
export function useEditor(): Editor {
  const editor = useContext(EditorContext)!;
  useSyncExternalStore(editor.subscribe, editor.getVersion);
  return editor;
}
