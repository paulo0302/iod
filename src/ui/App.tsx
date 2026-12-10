import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Shell } from '../branches';
import { ShellContext } from './hooks';
import { createDocument } from '../doc/types';
import { deserialize, pickFileInBrowser, serialize } from '../fileio';
import { DocFile, DocSession } from '../session';
import { RecentFile, workspace } from '../workspace';
import { DocumentView, isTyping } from './DocumentView';
import { Home } from './Home';
import { TabBar } from './TabBar';
import { FileCmd } from './TopBar';
import { fileHost, isWebPath, openHandle } from '../webfiles';

const UNTITLED = 'Sem título';
const TABS_KEY = 'iod.openTabs';
const SHELL_CMDS: FileCmd[] = ['new', 'open', 'home', 'closeTab'];

/** Window shell: the home screen and one tab per open document. */
export function App() {
  const [sessions, setSessions] = useState<DocSession[]>([]);
  const [active, setActive] = useState<string>('home');
  const [recents, setRecents] = useState<RecentFile[] | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const activeRef = useRef(active);
  activeRef.current = active;
  const docCmd = useRef<((c: FileCmd) => void) | null>(null);
  const register = useCallback((fn: ((c: FileCmd) => void) | null) => {
    docCmd.current = fn;
  }, []);

  const say = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2800);
  }, []);
  const fail = useCallback((err: unknown) => say(err instanceof Error ? err.message : String(err)), [say]);

  const refreshRecents = useCallback(() => {
    workspace.recents().then(setRecents).catch(fail);
  }, [fail]);
  useEffect(() => {
    if (active === 'home') refreshRecents();
  }, [active, refreshRecents]);

  /** Open a document in a tab, or switch to it when it is already open. */
  const openDoc = useCallback(
    (content: string, file: DocFile, thumb: string | null = null, activate = true): DocSession => {
      const doc = deserialize(content);
      const open = sessionsRef.current.find((s) => s.key === doc.root);
      if (open) {
        if (file.path && open.file.path && open.file.path !== file.path) say('Este documento já está aberto em outra aba (é uma cópia do mesmo arquivo).');
        if (activate) setActive(open.key);
        return open;
      }
      const s = new DocSession(workspace, doc, file, thumb);
      sessionsRef.current = [...sessionsRef.current, s];
      setSessions(sessionsRef.current);
      if (activate) setActive(s.key);
      return s;
    },
    [say],
  );

  const newFile = useCallback(async () => {
    const doc = createDocument();
    const s = new DocSession(workspace, doc, { kind: 'draft', name: UNTITLED, path: null });
    await workspace.writeDraft(s.key, serialize(doc));
    await s.touchRecent();
    sessionsRef.current = [...sessionsRef.current, s];
    setSessions(sessionsRef.current);
    setActive(s.key);
  }, []);

  const openDialog = useCallback(async () => {
    if (fileHost) {
      const f = await fileHost.openFile();
      if (!f) return;
      const s = openDoc(f.content, { kind: 'file', path: f.path, name: f.name.replace(/\.iod$/i, '') });
      await s.touchRecent();
    } else {
      // Browser without file access: an opened file becomes a draft kept in this browser.
      const f = await pickFileInBrowser();
      if (!f) return;
      const s = openDoc(f.content, { kind: 'draft', path: null, name: f.name.replace(/\.iod$/i, '') });
      await workspace.writeDraft(s.key, f.content);
      await s.touchRecent();
    }
  }, [openDoc]);

  // .iod files the system opens with IOD (desktop app, or the installed web app).
  useEffect(() => {
    const open = async (f: { path: string; name: string; content: string }) => {
      try {
        await openDoc(f.content, { kind: 'file', path: f.path, name: f.name.replace(/\.iod$/i, '') }).touchRecent();
      } catch (err) {
        fail(err);
      }
    };
    if (window.iod)
      return window.iod.onLaunchFiles(async (files) => {
        for (const f of files) {
          if (f.content == null) say(`Não foi possível ler ${f.path}`);
          else await open({ ...f, content: f.content });
        }
      });
    window.launchQueue?.setConsumer(async ({ files }) => {
      for (const h of files) if (h.kind === 'file') await open(await openHandle(h as FileSystemFileHandle)).catch(fail);
    });
  }, [openDoc, fail, say]);

  const loadRecent = useCallback(
    async (r: RecentFile, activate = true): Promise<boolean> => {
      if (sessionsRef.current.some((s) => s.key === r.key)) {
        if (activate) setActive(r.key);
        return true;
      }
      if (r.kind === 'draft') {
        const text = await workspace.readDraft(r.key);
        if (text == null) return say(`O rascunho “${r.name}” não foi encontrado.`), false;
        openDoc(text, { kind: 'draft', path: null, name: r.name }, r.thumb, activate);
      } else {
        const f = await workspace.openRecentFile(r.key);
        if (!f) return say(isWebPath(r.path) ? `Não foi possível abrir “${r.name}”: o arquivo mudou de lugar ou o acesso não foi permitido.` : `Arquivo não encontrado: ${r.path ?? r.name}`), false;
        openDoc(f.content, { kind: 'file', path: f.path, name: f.name.replace(/\.iod$/i, '') }, r.thumb, activate);
      }
      return true;
    },
    [openDoc, say],
  );

  const forget = useCallback(
    async (r: RecentFile) => {
      if (sessionsRef.current.some((s) => s.key === r.key)) return say('Feche este arquivo antes de removê-lo.');
      if (r.kind === 'draft' && !confirm(`Excluir o rascunho “${r.name}” e seu histórico de versões? Isso não pode ser desfeito.`)) return;
      await workspace.forget(r.key);
      refreshRecents();
    },
    [refreshRecents, say],
  );

  const closeTab = useCallback(
    async (key: string) => {
      const s = sessionsRef.current.find((x) => x.key === key);
      if (!s) return;
      if (s.dirty && s.file.kind === 'file' && !confirm(`“${s.file.name}” tem alterações não salvas. Fechar mesmo assim?`)) return;
      const i = sessionsRef.current.indexOf(s);
      sessionsRef.current = sessionsRef.current.filter((x) => x !== s);
      setSessions(sessionsRef.current);
      if (activeRef.current === key) setActive(sessionsRef.current[Math.min(i, sessionsRef.current.length - 1)]?.key ?? 'home');
      await s.dispose().catch(fail);
      refreshRecents();
    },
    [fail, refreshRecents],
  );

  const shellCmd = useCallback(
    (c: FileCmd) => {
      const p =
        c === 'new' ? newFile() : c === 'open' ? openDialog() : c === 'closeTab' && activeRef.current !== 'home' ? closeTab(activeRef.current) : c === 'home' ? (setActive('home'), Promise.resolve()) : Promise.resolve();
      p.catch(fail);
    },
    [newFile, openDialog, closeTab, fail],
  );

  // Desktop menu: shell commands here, document commands to the active tab.
  useEffect(
    () =>
      window.iod?.onMenu((c) => {
        const cmd = c as FileCmd;
        if (SHELL_CMDS.includes(cmd)) shellCmd(cmd);
        else if (activeRef.current !== 'home') docCmd.current?.(cmd);
      }),
    [shellCmd],
  );

  // Browser shortcuts the desktop menu would otherwise own.
  useEffect(() => {
    if (window.iod) return;
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target) || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'o') {
        e.preventDefault();
        shellCmd('open');
      } else if (k === 'h' && e.shiftKey) {
        e.preventDefault();
        shellCmd('home');
      } else if (k === 'n' && e.altKey) {
        e.preventDefault();
        shellCmd('new');
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [shellCmd]);

  // Reopen the tabs from the last run.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    (async () => {
      let saved: { keys: string[]; active: string } | null = null;
      try {
        saved = JSON.parse(localStorage.getItem(TABS_KEY) ?? 'null');
      } catch {
        saved = null;
      }
      if (!saved?.keys?.length) return;
      const list = await workspace.recents();
      for (const key of saved.keys) {
        const r = list.find((x) => x.key === key);
        if (r) await loadRecent(r, false).catch(() => false);
      }
      if (sessionsRef.current.some((s) => s.key === saved!.active)) setActive(saved.active);
    })().catch(fail);
  }, [loadRecent, fail]);
  useEffect(() => {
    if (!restored.current) return;
    localStorage.setItem(TABS_KEY, JSON.stringify({ keys: sessions.map((s) => s.key), active }));
  }, [sessions, active]);

  // Window title and the desktop close prompt follow every open document.
  useEffect(() => {
    const update = () => {
      const cur = sessionsRef.current.find((s) => s.key === activeRef.current);
      const unsaved = sessionsRef.current.some((s) => s.dirty);
      window.iod?.setDirty(unsaved);
      document.title = cur ? `${cur.dirty && cur.file.kind === 'file' ? '● ' : ''}${cur.file.name} — IOD` : 'Início — IOD';
    };
    update();
    const offs = sessions.map((s) => s.subscribe(update));
    return () => offs.forEach((o) => o());
  }, [sessions, active]);

  // Browser: write pending drafts before the page goes away; warn for anything else.
  useEffect(() => {
    if (window.iod) return;
    const h = (e: BeforeUnloadEvent) => {
      sessionsRef.current.forEach((s) => void s.flush());
      if (sessionsRef.current.some((s) => s.dirty && s.file.kind === 'file')) e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);

  // Branch workflows reach other files through this.
  const shell = useMemo<Shell>(
    () => ({
      recents: () => workspace.recents(),
      async read(key) {
        const open = sessionsRef.current.find((s) => s.key === key);
        if (open) return { doc: open.store.doc, name: open.file.name };
        const r = (await workspace.recents()).find((x) => x.key === key);
        if (!r) return null;
        const text = r.kind === 'draft' ? await workspace.readDraft(key) : (await workspace.openRecentFile(key))?.content;
        return text == null ? null : { doc: deserialize(text), name: r.name };
      },
      async open(key, activate = true) {
        const r = (await workspace.recents()).find((x) => x.key === key);
        if (!r || !(await loadRecent(r, activate))) return null;
        return sessionsRef.current.find((s) => s.key === key) ?? null;
      },
    }),
    [loadRecent],
  );

  const current = sessions.find((s) => s.key === active);
  return (
    <ShellContext.Provider value={shell}>
    <div className="shell">
      <TabBar sessions={sessions} active={current ? active : 'home'} onSelect={setActive} onClose={(k) => void closeTab(k)} />
      <div className="shell-body">
        {current ? (
          <DocumentView key={current.key} session={current} say={say} onShellCmd={shellCmd} register={register} />
        ) : (
          <Home
            recents={recents}
            hasFiles={workspace.hasFiles}
            onNew={() => shellCmd('new')}
            onOpen={() => shellCmd('open')}
            onOpenRecent={(r) => void loadRecent(r).catch(fail)}
            onForget={(r) => void forget(r).catch(fail)}
          />
        )}
      </div>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
    </ShellContext.Provider>
  );
}
