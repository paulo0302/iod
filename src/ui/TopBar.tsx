import { useEffect, useRef, useState } from 'react';
import { screensOf } from '../editor/prototype';
import { useEditor, useSession } from './hooks';
import { Icon } from './icons';

export type FileCmd = 'new' | 'open' | 'save' | 'saveAs' | 'export' | 'exportPdf' | 'branch' | 'image' | 'home' | 'closeTab' | 'saveVersion' | 'history' | 'plugins' | 'lastPlugin';

function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  return { open, setOpen, ref };
}

export function TopBar(props: { fileName: string; dirty: boolean; renamable: boolean; status: string | null; onRename: (name: string) => void; onCmd: (c: FileCmd) => void }) {
  const { fileName, dirty, renamable, status, onRename, onCmd } = props;
  const ed = useEditor();
  const session = useSession();
  const branch = session?.store.get(session.key)?.branch ?? null;
  const menu = usePopover();
  const zoom = usePopover();
  const [editing, setEditing] = useState(false);
  const item = (label: string, kbd: string, run: () => void, disabled = false) => (
    <button
      role="menuitem"
      disabled={disabled}
      onClick={() => {
        menu.setOpen(false);
        zoom.setOpen(false);
        run();
      }}
    >
      <span>{label}</span>
      <kbd>{kbd}</kbd>
    </button>
  );

  return (
    <header className="topbar">
      <div className="tb-left" ref={menu.ref}>
        <button className="brand" aria-label="Menu principal" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
          <span className="logo">IOD</span>
          <Icon.caret />
        </button>
        {menu.open && (
          <div className="pop down" role="menu">
            {item('Voltar ao início', 'Ctrl ⇧ H', () => onCmd('home'))}
            <hr />
            {item('Novo arquivo', 'Ctrl N', () => onCmd('new'))}
            {item('Abrir…', 'Ctrl O', () => onCmd('open'))}
            <hr />
            {item('Salvar', 'Ctrl S', () => onCmd('save'))}
            {item('Salvar como…', 'Ctrl ⇧ S', () => onCmd('saveAs'))}
            {item('Salvar no histórico de versões…', 'Ctrl Alt S', () => onCmd('saveVersion'))}
            {item('Mostrar histórico de versões', '', () => onCmd('history'))}
            {item(branch ? 'Revisar e mesclar branch…' : 'Branches…', '', () => onCmd('branch'), ed.readOnly)}
            <hr />
            {item('Inserir imagem ou SVG…', 'Ctrl ⇧ K', () => onCmd('image'))}
            {item('Exportar seleção…', 'Ctrl ⇧ E', () => onCmd('export'), !ed.selection.length)}
            {item('Exportar frames para PDF…', '', () => onCmd('exportPdf'))}
            <hr />
            {item('Plugins…', '', () => onCmd('plugins'), ed.readOnly)}
            {item('Executar último plugin', 'Ctrl Alt P', () => onCmd('lastPlugin'), ed.readOnly)}
            <hr />
            {item('Desfazer', 'Ctrl Z', () => ed.store.undo(), !ed.store.canUndo)}
            {item('Refazer', 'Ctrl ⇧ Z', () => ed.store.redo(), !ed.store.canRedo)}
            <hr />
            {item('Fechar arquivo', 'Ctrl W', () => onCmd('closeTab'))}
          </div>
        )}
      </div>
      <div className="tb-title" title={renamable ? 'Clique duas vezes para renomear' : fileName}>
        {editing ? (
          <input
            className="inline-name title-edit"
            autoFocus
            defaultValue={fileName}
            aria-label="Nome do arquivo"
            onFocus={(e) => e.target.select()}
            onBlur={(e) => {
              onRename(e.target.value);
              setEditing(false);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') setEditing(false);
            }}
          />
        ) : (
          <span className="file" onDoubleClick={() => renamable && setEditing(true)}>
            {fileName}
          </span>
        )}
        {dirty && <span className="dirty" aria-label="Alterações não salvas" title="Alterações não salvas" />}
        {branch && (
          <button className="tb-branch" title={`Branch de ${branch.mainName} — revisar e mesclar`} onClick={() => onCmd('branch')}>
            <Icon.branch /> {branch.name}
          </button>
        )}
        <span className="muted"> / {ed.page().name}</span>
        {status && <span className="tb-status">{status}</span>}
      </div>
      <div className="tb-right" ref={zoom.ref}>
        {!ed.readOnly && (
          <button className={'dev-switch' + (ed.devMode ? ' on' : '')} role="switch" aria-checked={ed.devMode} title="Dev Mode (Shift+D)" onClick={() => ed.setDevMode(!ed.devMode)}>
            <Icon.code />
            <span>Dev</span>
          </button>
        )}
        <button
          className="icon-btn present"
          title="Apresentar protótipo (Ctrl Alt Enter)"
          aria-label="Apresentar protótipo"
          disabled={ed.readOnly || !screensOf(ed.store, ed.pageId).length}
          onClick={() => ed.present()}
        >
          <Icon.play />
        </button>
        <button className="zoom" aria-label="Zoom" aria-expanded={zoom.open} onClick={() => zoom.setOpen(!zoom.open)}>
          {Math.round(ed.cam.zoom * 100)}%
          <Icon.caret />
        </button>
        {zoom.open && (
          <div className="pop down right" role="menu">
            {item('Aumentar zoom', 'Ctrl +', () => ed.zoomAt(1.25))}
            {item('Diminuir zoom', 'Ctrl −', () => ed.zoomAt(0.8))}
            <hr />
            {item('Ajustar à tela', '⇧ 1', () => ed.zoomToFit())}
            {item('Zoom na seleção', '⇧ 2', () => ed.zoomToSelection(), !ed.selection.length)}
            {item('Zoom para 50%', '', () => ed.setZoom(0.5))}
            {item('Zoom para 100%', '⇧ 0', () => ed.setZoom(1))}
            {item('Zoom para 200%', '', () => ed.setZoom(2))}
            <hr />
            {item(ed.rulers ? 'Ocultar réguas' : 'Mostrar réguas', '⇧ R', () => ed.toggleRulers())}
            {item(ed.showGrids ? 'Ocultar grades de layout' : 'Mostrar grades de layout', 'Ctrl ⇧ 4', () => ed.toggleGrids())}
          </div>
        )}
      </div>
    </header>
  );
}
