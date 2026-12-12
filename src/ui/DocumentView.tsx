import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pt } from '../doc/geom';
import { DocStore } from '../doc/store';
import { Editor } from '../editor/editor';
import { ExportFormat, downloadInBrowser, isPlaceable, isSvgFile, renderToBlob } from '../fileio';
import { readImageFile } from '../render/images';
import { renderToSvg } from '../render/svg';
import { renderToPdf } from '../pdf';
import { DocSession } from '../session';
import { VersionMeta } from '../workspace';
import { ActionsPalette } from './Actions';
import { AnnotationLayer } from './Annotations';
import { CanvasView } from './CanvasView';
import { CommentLayer } from './Comments';
import { EditorContext, SessionContext, useEditor } from './hooks';
import { LeftPanel } from './LeftPanel';
import { PlayerView } from './Player';
import { usePlugins } from './Plugins';
import { PromptDialog } from './PromptDialog';
import { BranchDialog } from './BranchUI';
import { RightPanel } from './RightPanel';
import { fullTime } from './time';
import { Toolbar } from './Toolbar';
import { FileCmd, TopBar } from './TopBar';
import { VersionPanel } from './VersionPanel';
import { fileHost } from '../webfiles';

/** The prototype player, over everything while the live editor presents. */
function PlayerHost() {
  const ed = useEditor();
  return ed.presenting ? <PlayerView key={ed.presenting.key} ed={ed} /> : null;
}

/** Markup that is an SVG document (pasted as text). */
const SVG_TEXT = /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i;

export const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

function pickImageFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml,.svg,video/mp4,video/webm';
    input.multiple = true;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.click();
  });
}

interface Preview {
  meta: VersionMeta;
  editor: Editor;
}

/** The editor for one open document (the active tab). */
export function DocumentView(props: {
  session: DocSession;
  say: (msg: string) => void;
  /** Commands the shell owns (new, open, home, close tab). */
  onShellCmd: (c: FileCmd) => void;
  /** Lets the shell route desktop-menu commands to this view. */
  register: (run: ((c: FileCmd) => void) | null) => void;
}) {
  const { session, say, onShellCmd, register } = props;
  const { store, editor } = session;
  useSyncExternalStore(session.subscribe, session.getVersion);
  if (import.meta.env.DEV) (window as unknown as { iodEditor: Editor; iodSession: DocSession }).iodEditor = editor;
  if (import.meta.env.DEV) (window as unknown as { iodSession: DocSession }).iodSession = session;

  const [historyOpen, setHistoryOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [naming, setNaming] = useState(false);
  const [branching, setBranching] = useState(false);
  const view = preview?.editor ?? editor;
  const viewRef = useRef(view);
  viewRef.current = view;

  editor.say = say;
  const plugins = usePlugins(editor, say);
  const pluginsRef = useRef(plugins);
  pluginsRef.current = plugins;

  const fail = useCallback((err: unknown) => say(err instanceof Error ? err.message : String(err)), [say]);

  const exportIds = async (ids: string[], scale: number, fmt: ExportFormat) => {
    try {
      // A PDF has one page per layer; the other formats draw the layers together.
      const blob =
        fmt === 'pdf' ? await renderToPdf(store, ids) : fmt === 'svg' ? new Blob([await renderToSvg(store, ids)], { type: 'image/svg+xml' }) : await renderToBlob(store, ids, scale, fmt);
      const base = ids.length === 1 ? store.get(ids[0])!.name : session.file.name;
      // Base name without extension: the save dialog appends the format's own.
      const stem = `${base.replace(/[\\/:*?"<>|]/g, '_')}${scale !== 1 && fmt !== 'svg' && fmt !== 'pdf' ? `@${scale}x` : ''}`;
      if (fileHost) {
        const r = await fileHost.exportFile({ data: await blob.arrayBuffer(), suggestedName: stem, ext: fmt });
        if (r) say(`Exportado: ${r.name}`);
      } else {
        downloadInBrowser(`${stem}.${fmt}`, blob);
        say(`Exportado: ${stem}.${fmt}`);
      }
    } catch (err) {
      fail(err);
    }
  };

  const insertFiles = async (files: File[], at?: Pt) => {
    try {
      const stem = (f: File) => f.name.replace(/\.[^.]+$/, '');
      const svgs = files.filter(isSvgFile);
      const pictures = files.filter((f) => !isSvgFile(f));
      const images = await Promise.all(pictures.map(async (f) => ({ ...(await readImageFile(f)), name: stem(f) || 'Imagem' })));
      if (images.length) editor.insertImages(images, at);
      for (const [i, f] of svgs.entries()) insertSvg(await f.text(), stem(f) || 'SVG', at && { x: at.x + i * 20, y: at.y + i * 20 });
    } catch (err) {
      fail(err);
    }
  };

  const insertSvg = (text: string, name: string, at?: Pt) => {
    try {
      const skipped = editor.insertSvg(text, name, at);
      if (skipped.length) say(`SVG importado sem: ${skipped.join(', ')}.`);
    } catch (err) {
      fail(err);
    }
  };

  const closePreview = () => setPreview(null);
  const selectVersion = async (meta: VersionMeta | null) => {
    if (!meta) return closePreview();
    try {
      const doc = await session.loadVersion(meta.id);
      const ve = new Editor(new DocStore(doc));
      ve.readOnly = true;
      ve.cam = { ...editor.cam };
      ve.viewport = { ...editor.viewport };
      ve.cameraReady = true;
      if (ve.store.get(editor.pageId)) ve.pageId = editor.pageId;
      setPreview({ meta, editor: ve });
    } catch (err) {
      fail(err);
    }
  };
  const restorePreview = async () => {
    if (!preview) return;
    try {
      await session.restore(preview.editor.store.doc);
      setPreview(null);
      setHistoryOpen(false);
      say('Versão restaurada. Ctrl+Z desfaz.');
    } catch (err) {
      fail(err);
    }
  };

  const run = useCallback(
    async (cmd: FileCmd) => {
      try {
        if (cmd === 'save' || cmd === 'saveAs') {
          const msg = await session.save(cmd === 'saveAs');
          if (msg) say(msg);
        } else if (cmd === 'export') {
          const ids = editor.topSelection();
          if (!ids.length) return say('Selecione algo para exportar');
          await exportIds(ids, 1, 'png');
        } else if (cmd === 'branch') {
          setBranching(true);
        } else if (cmd === 'exportPdf') {
          const frames = editor.pageFrames();
          if (!frames.length) return say('Esta página não tem frames para exportar.');
          await exportIds(frames, 1, 'pdf');
        } else if (cmd === 'image') {
          const files = await pickImageFiles();
          if (files.length) await insertFiles(files);
        } else if (cmd === 'plugins') pluginsRef.current.openManager();
        else if (cmd === 'lastPlugin') pluginsRef.current.runLast();
        else if (cmd === 'saveVersion') setNaming(true);
        else if (cmd === 'history') {
          setHistoryOpen((o) => !o);
          setPreview(null);
        } else onShellCmd(cmd);
      } catch (err) {
        fail(err);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session, onShellCmd, say],
  );
  const paletteCmd = useCallback((c: FileCmd) => void run(c), [run]);
  const paletteRun = useCallback((p: Parameters<typeof plugins.run>[0]) => pluginsRef.current.run(p), []);
  useEffect(() => {
    register((c) => void run(c));
    return () => register(null);
  }, [register, run]);

  // Paste: images from the system clipboard, otherwise the layers copied in IOD.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isTyping(e.target) || viewRef.current.readOnly) return;
      const files = [...(e.clipboardData?.files ?? [])].filter(isPlaceable);
      const text = e.clipboardData?.getData('text/plain') ?? '';
      e.preventDefault();
      if (files.length) void insertFiles(files);
      else if (SVG_TEXT.test(text)) insertSvg(text, 'SVG');
      else editor.paste();
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  // Keyboard (only the active tab's view is mounted).
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('.modal-backdrop')) return;
      const ed = viewRef.current;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      // Ctrl+V is left to the browser so the paste event (with clipboard images) fires.
      if (mod && k === 'v' && !e.shiftKey) return;
      if (mod && !window.iod) {
        // In Electron the menu owns these accelerators.
        const map: Record<string, FileCmd> = { s: e.altKey ? 'saveVersion' : e.shiftKey ? 'saveAs' : 'save', e: 'export', k: 'image' };
        if (map[k] && ((k !== 'e' && k !== 'k') || e.shiftKey)) {
          e.preventDefault();
          void run(map[k]);
          return;
        }
      }
      if (mod && e.altKey && k === 'p' && !ed.readOnly) {
        e.preventDefault();
        void run('lastPlugin');
        return;
      }
      if (k === 'escape' && ed.readOnly) {
        closePreview();
        return;
      }
      if (e.code === 'Space' && !e.repeat) {
        ed.spaceDown = true;
        ed.emit();
        e.preventDefault();
        return;
      }
      if (e.key === 'Alt') {
        // Alt alone shows distances; kept from the window menu, which Alt would otherwise focus.
        e.preventDefault();
        if (!ed.altDown) {
          ed.altDown = true;
          ed.emit();
        }
        return;
      }
      if (ed.handleKey(e)) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        viewRef.current.spaceDown = false;
        viewRef.current.emit();
      }
      if (e.key === 'Alt') {
        e.preventDefault();
        viewRef.current.altDown = false;
        viewRef.current.emit();
      }
    };
    const blur = () => {
      viewRef.current.spaceDown = false;
      if (viewRef.current.altDown) {
        viewRef.current.altDown = false;
        viewRef.current.emit();
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [run]);

  return (
    <SessionContext.Provider value={session}>
    <EditorContext.Provider value={editor}>
      <div className="app">
        <TopBar
          fileName={session.file.name}
          dirty={session.dirty && session.file.kind === 'file'}
          renamable={session.file.kind === 'draft'}
          status={session.error ?? (session.file.kind === 'draft' ? (session.dirty ? 'Salvando…' : 'Rascunho salvo') : null)}
          onRename={(n) => session.rename(n)}
          onCmd={(c) => void run(c)}
        />
        <EditorContext.Provider value={view}>
          <LeftPanel onHome={() => onShellCmd('home')} onRunPlugin={(p) => pluginsRef.current.run(p)} onManagePlugins={() => pluginsRef.current.openManager()} />
          <main className="stage">
            <CanvasView key={preview?.meta.id ?? 'live'} onDropFiles={(files, at) => !preview && void insertFiles(files, at)} />
            <AnnotationLayer />
            <CommentLayer />
            {plugins.element}
            {preview ? (
              <div className="preview-bar" role="status">
                <span>
                  <strong>{preview.meta.label ?? 'Salvamento automático'}</strong>
                  <span className="muted"> · {fullTime(preview.meta.at)}</span>
                </span>
                <button className="btn primary" onClick={() => void restorePreview()}>
                  Restaurar esta versão
                </button>
                <button className="btn" onClick={closePreview}>
                  Voltar à atual
                </button>
              </div>
            ) : (
              <Toolbar onImage={() => void run('image')} />
            )}
          </main>
        </EditorContext.Provider>
        {historyOpen ? (
          <VersionPanel
            session={session}
            selected={preview?.meta.id ?? null}
            onSelect={(v) => void selectVersion(v)}
            onSaveVersion={() => setNaming(true)}
            onClose={() => {
              setHistoryOpen(false);
              closePreview();
            }}
          />
        ) : (
          <RightPanel onExport={(ids, s, f) => void exportIds(ids, s, f)} />
        )}
      </div>
      {branching && <BranchDialog say={say} onClose={() => setBranching(false)} />}
      {naming && (
        <PromptDialog
          title="Salvar no histórico de versões"
          label="Nome da versão"
          placeholder="Ex.: Proposta aprovada"
          confirm="Salvar"
          onDone={(label) => {
            setNaming(false);
            if (label == null) return;
            session
              .addVersion(label || 'Versão sem nome')
              .then(() => say('Versão salva no histórico'))
              .catch(fail);
          }}
        />
      )}
      <EditorContext.Provider value={view}>
        <ActionsPalette onCmd={paletteCmd} onRunPlugin={paletteRun} />
      </EditorContext.Provider>
      <PlayerHost />
    </EditorContext.Provider>
    </SessionContext.Provider>
  );
}
