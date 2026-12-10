// The actions palette (Ctrl+K): every tool and command, found by typing.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Editor, Tool } from '../editor/editor';
import { PluginDef } from '../plugins/host';
import { pluginStore } from '../plugins/store';
import { BOOLEANS } from './Toolbar';
import { FileCmd } from './TopBar';
import { useEditor } from './hooks';
import { Icon } from './icons';

type Action = { group: string; label: string; key?: string; icon?: () => ReactElement; run: () => void; when?: boolean };

/** Lowercase without accents, so "secao" finds "Seção". */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function actionsFor(ed: Editor, cmd: (c: FileCmd) => void, runPlugin: (p: PluginDef) => void): Action[] {
  const sel = ed.selection.length > 0;
  const edit = !ed.devMode && !ed.readOnly;
  const tool = (t: Tool, label: string, key: string, icon: () => ReactElement, inDev = false): Action => ({
    group: 'Ferramentas',
    label,
    key,
    icon,
    run: () => ed.setTool(t),
    when: inDev ? !ed.readOnly : edit,
  });
  const list: Action[] = [
    tool('MOVE', 'Mover', 'V', Icon.move, true),
    tool('HAND', 'Mão', 'H', Icon.hand, true),
    tool('SCALE', 'Escala', 'K', Icon.scale),
    tool('FRAME', 'Frame', 'F', Icon.frame),
    tool('SECTION', 'Seção', 'Shift+S', Icon.section),
    tool('SLICE', 'Fatia', 'S', Icon.slice),
    tool('RECTANGLE', 'Retângulo', 'R', Icon.rect),
    tool('LINE', 'Linha', 'L', Icon.line),
    tool('ARROW', 'Seta', 'Shift+L', Icon.arrow),
    tool('ELLIPSE', 'Elipse', 'O', Icon.ellipse),
    tool('POLYGON', 'Polígono', '', Icon.polygon),
    tool('STAR', 'Estrela', '', Icon.star),
    tool('PEN', 'Caneta', 'P', Icon.pen),
    tool('PENCIL', 'Lápis', 'Shift+P', Icon.pencil),
    tool('TEXT', 'Texto', 'T', Icon.text),
    tool('COMMENT', 'Comentário', 'C', Icon.comment),
    tool('ANNOTATE', 'Anotação', 'Y', Icon.annotate, true),
    tool('MEASURE', 'Medição', 'Shift+M', Icon.measure, true),
    { group: 'Inserir', label: 'Imagem…', key: 'Ctrl+Shift+K', icon: Icon.image, run: () => cmd('image'), when: edit },
    { group: 'Inserir', label: 'Nova página', icon: Icon.page, run: () => ed.addPage(), when: edit },

    { group: 'Seleção', label: 'Selecionar tudo', key: 'Ctrl+A', run: () => ed.selectAll(), when: edit },
    { group: 'Seleção', label: 'Duplicar', key: 'Ctrl+D', run: () => ed.duplicateSelection(), when: edit && sel },
    { group: 'Seleção', label: 'Copiar', key: 'Ctrl+C', run: () => ed.copy(), when: edit && sel },
    { group: 'Seleção', label: 'Colar', key: 'Ctrl+V', run: () => ed.paste(), when: edit },
    { group: 'Seleção', label: 'Excluir', key: 'Delete', icon: Icon.trash, run: () => ed.deleteSelection(), when: edit && sel },
    { group: 'Seleção', label: 'Agrupar', key: 'Ctrl+G', icon: Icon.group, run: () => ed.wrapSelection('GROUP'), when: edit && sel },
    { group: 'Seleção', label: 'Desagrupar', key: 'Ctrl+Shift+G', run: () => ed.ungroupSelection(), when: edit && sel },
    { group: 'Seleção', label: 'Envolver em frame', key: 'Ctrl+Alt+G', icon: Icon.frame, run: () => ed.wrapSelection('FRAME'), when: edit && sel },
    { group: 'Seleção', label: 'Envolver em seção', icon: Icon.section, run: () => ed.wrapInSection(), when: edit && sel && !ed.hasSection(ed.selection) },
    { group: 'Seleção', label: 'Adicionar auto layout', key: 'Shift+A', run: () => ed.addAutoLayout(), when: edit && sel },
    { group: 'Seleção', label: 'Remover auto layout', key: 'Shift+Alt+A', run: () => ed.removeAutoLayout(), when: edit && sel },
    { group: 'Seleção', label: 'Usar como máscara', key: 'Ctrl+Alt+M', icon: Icon.mask, run: () => ed.toggleMask(), when: edit && sel && !ed.hasSection(ed.selection) },
    { group: 'Seleção', label: 'Criar componente', key: 'Ctrl+Alt+K', icon: Icon.component, run: () => ed.createComponent(), when: edit && ed.canCreateComponent() },
    { group: 'Seleção', label: 'Desanexar instância', key: 'Ctrl+Alt+B', icon: Icon.detach, run: () => ed.detachSelection(), when: edit && sel },
    ...BOOLEANS.map((b) => ({ group: 'Seleção', label: b.label, icon: b.icon, run: () => ed.booleanSelection(b.op), when: edit && ed.topSelection().length > 1 })),
    { group: 'Seleção', label: 'Achatar', key: 'Ctrl+E', icon: Icon.flatten, run: () => ed.flattenSelection(), when: edit && sel },
    { group: 'Seleção', label: 'Trazer para frente', key: 'Ctrl+Shift+]', run: () => ed.reorder('front'), when: edit && sel },
    { group: 'Seleção', label: 'Enviar para trás', key: 'Ctrl+Shift+[', run: () => ed.reorder('back'), when: edit && sel },
    { group: 'Seleção', label: 'Mostrar/ocultar', key: 'Ctrl+Shift+H', icon: Icon.eye, run: () => ed.toggleVisible(), when: edit && sel },
    { group: 'Seleção', label: 'Bloquear/desbloquear', key: 'Ctrl+Shift+L', icon: Icon.lock, run: () => ed.toggleLocked(), when: edit && sel },
    { group: 'Seleção', label: 'Anotar seleção', key: 'Y', icon: Icon.annotate, run: () => ed.editAnnotation(ed.selection[0]), when: !ed.readOnly && ed.selection.length === 1 },

    { group: 'Editar', label: 'Desfazer', key: 'Ctrl+Z', icon: Icon.history, run: () => ed.store.undo(), when: edit },
    { group: 'Editar', label: 'Refazer', key: 'Ctrl+Shift+Z', run: () => ed.store.redo(), when: edit },

    { group: 'Visualizar', label: 'Ajustar à tela', key: 'Shift+1', run: () => ed.zoomToFit() },
    { group: 'Visualizar', label: 'Zoom na seleção', key: 'Shift+2', run: () => ed.zoomToSelection(), when: sel },
    { group: 'Visualizar', label: 'Zoom 100%', key: 'Shift+0', run: () => ed.setZoom(1) },
    { group: 'Visualizar', label: 'Aumentar zoom', key: 'Ctrl++', run: () => ed.zoomAt(1.25) },
    { group: 'Visualizar', label: 'Diminuir zoom', key: 'Ctrl+-', run: () => ed.zoomAt(0.8) },
    { group: 'Visualizar', label: ed.rulers ? 'Ocultar réguas' : 'Mostrar réguas', key: 'Shift+R', run: () => ed.toggleRulers() },
    { group: 'Visualizar', label: ed.showGrids ? 'Ocultar grades de layout' : 'Mostrar grades de layout', key: 'Ctrl+Shift+4', icon: Icon.grid, run: () => ed.toggleGrids() },
    { group: 'Visualizar', label: ed.showComments ? 'Ocultar comentários' : 'Mostrar comentários', key: 'Shift+C', icon: Icon.comment, run: () => ed.toggleComments() },
    { group: 'Visualizar', label: ed.showAnnotations ? 'Ocultar anotações e medições' : 'Mostrar anotações e medições', icon: Icon.annotate, run: () => ed.toggleAnnotations() },

    { group: 'Modo', label: 'Modo Design', icon: Icon.design, run: () => (ed.setDevMode(false), ed.setProtoMode(false)), when: ed.devMode || ed.protoMode },
    { group: 'Modo', label: 'Modo Protótipo', key: 'Shift+E', icon: Icon.proto, run: () => (ed.setDevMode(false), ed.setProtoMode(true)), when: !ed.protoMode || ed.devMode },
    { group: 'Modo', label: ed.devMode ? 'Sair do Dev Mode' : 'Dev Mode', key: 'Shift+D', icon: Icon.code, run: () => ed.setDevMode(!ed.devMode) },
    { group: 'Modo', label: 'Apresentar', key: 'Ctrl+Alt+Enter', icon: Icon.play, run: () => ed.present() },

    { group: 'Arquivo', label: 'Salvar', key: 'Ctrl+S', run: () => cmd('save') },
    { group: 'Arquivo', label: 'Salvar como…', key: 'Ctrl+Shift+S', run: () => cmd('saveAs') },
    { group: 'Arquivo', label: 'Exportar seleção (PNG)', key: 'Ctrl+Shift+E', run: () => cmd('export'), when: sel },
    { group: 'Arquivo', label: 'Exportar frames para PDF…', run: () => cmd('exportPdf') },
    { group: 'Arquivo', label: 'Branches: criar, revisar e mesclar…', icon: Icon.branch, run: () => cmd('branch'), when: !ed.readOnly },
    { group: 'Arquivo', label: 'Importar SVG ou imagem…', key: 'Ctrl+Shift+K', run: () => cmd('image'), when: edit },
    { group: 'Arquivo', label: 'Salvar no histórico de versões', key: 'Ctrl+Alt+S', icon: Icon.history, run: () => cmd('saveVersion') },
    { group: 'Arquivo', label: 'Histórico de versões', icon: Icon.history, run: () => cmd('history') },

    { group: 'Plugins', label: 'Gerenciar plugins…', run: () => cmd('plugins') },
    ...(edit ? pluginStore.all().map((p) => ({ group: 'Plugins', label: p.name, icon: Icon.code, run: () => runPlugin(p) })) : []),
  ];
  return list.filter((a) => a.when !== false);
}

type Props = { onCmd: (c: FileCmd) => void; onRunPlugin: (p: PluginDef) => void };

/** Shows the palette while the editor has it open. */
export function ActionsPalette(props: Props) {
  const ed = useEditor();
  return ed.actionsOpen ? <Palette {...props} /> : null;
}

function Palette({ onCmd, onRunPlugin }: Props) {
  const ed = useEditor();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  // Built once per opening, from the state the palette was opened in.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => actionsFor(ed, onCmd, onRunPlugin), []);
  const words = fold(q).split(/\s+/).filter(Boolean);
  const found = all.filter((a) => words.every((w) => fold(`${a.label} ${a.group}`).includes(w)));
  useEffect(() => setAt(0), [q]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at]);
  const close = () => ed.setActionsOpen(false);
  const go = (a: Action | undefined) => {
    if (!a) return;
    close();
    a.run();
  };
  return (
    <div className="actions-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div
        className="actions-pal"
        role="dialog"
        aria-modal="true"
        aria-label="Ações"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') close();
          else if (e.key === 'ArrowDown') (e.preventDefault(), setAt((i) => Math.min(found.length - 1, i + 1)));
          else if (e.key === 'ArrowUp') (e.preventDefault(), setAt((i) => Math.max(0, i - 1)));
          else if (e.key === 'Enter') (e.preventDefault(), go(found[at]));
        }}
      >
        <div className="actions-search">
          <Icon.search />
          <input
            autoFocus
            value={q}
            placeholder="Buscar ações, ferramentas e plugins…"
            aria-label="Buscar ações"
            aria-controls="actions-list"
            aria-activedescendant={found[at] ? `act-${at}` : undefined}
            onChange={(e) => setQ(e.target.value)}
          />
          <kbd>Esc</kbd>
        </div>
        <ul className="actions-list" id="actions-list" role="listbox" ref={list}>
          {found.map((a, i) => (
            <li key={a.group + a.label} id={`act-${i}`} role="option" aria-selected={i === at} className={i === at ? 'on' : ''} onPointerMove={() => i !== at && setAt(i)} onClick={() => go(a)}>
              <span className="act-icon">{a.icon && <a.icon />}</span>
              <span className="act-label">{a.label}</span>
              <span className="act-group">{a.group}</span>
              <kbd>{a.key ?? ''}</kbd>
            </li>
          ))}
          {!found.length && <li className="act-empty">Nenhuma ação para “{q}”</li>}
        </ul>
      </div>
    </div>
  );
}
