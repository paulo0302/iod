import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Editor } from '../editor/editor';
import { PluginDef, PluginRun } from '../plugins/host';
import { MAX_CODE, pluginStore } from '../plugins/store';
import { Icon } from './icons';

const TEMPLATE = `// Seu plugin. O objeto iod dá acesso à página aberta.
const sel = await iod.selection();
if (!sel.length) return iod.close('Selecione alguma camada.');
for (const n of sel) await iod.update(n.id, { opacity: 0.5 });
iod.close(sel.length + ' camadas alteradas');
`;

const API_HELP = `iod.selection()          → camadas selecionadas
iod.page()               → { id, name, children }
iod.node(id)             → uma camada
iod.create(tipo, props, paiId?) → id
   tipos: FRAME RECTANGLE ELLIPSE TEXT LINE POLYGON STAR
iod.update(id, props)    → a camada alterada
iod.remove(id)
iod.select([ids])
iod.notify(texto)
iod.ui.show(html, { width, height, title })
iod.ui.post(dados) · iod.ui.onMessage(fn) · iod.ui.hide()
iod.close(mensagem?)

props: name x y w h rotation opacity visible locked
  fills strokes ("#rrggbb" ou [{ color, opacity }])
  cornerRadius strokeWeight text fontSize fontWeight
  textAlign layoutMode itemSpacing paddingTop/Right/Bottom/Left
Na interface: iod.post(dados) e iod.onMessage(fn).
Plugins não têm acesso à internet nem aos arquivos.
Todas as edições de uma execução se desfazem com Ctrl+Z.`;

function pickJsFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.js,text/javascript';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

/** Writing or changing one of the user's plugins. */
function PluginEditor({ initial, onSave, onCancel }: { initial: { id?: string; name: string; code: string }; onSave: (p: { id?: string; name: string; code: string }, run: boolean) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial.name);
  const [code, setCode] = useState(initial.code);
  const [help, setHelp] = useState(false);
  return (
    <div className="modal-backdrop">
      <form
        className="modal plugin-modal code-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Editar plugin"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ id: initial.id, name, code }, false);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onCancel();
        }}
      >
        <h2>{initial.id ? 'Editar plugin' : 'Novo plugin'}</h2>
        <label>
          <span>Nome</span>
          <input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          <span>Código (JavaScript)</span>
          <textarea
            className="plugin-code"
            spellCheck={false}
            value={code}
            maxLength={MAX_CODE}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              // Tab indents instead of leaving the box.
              if (e.key === 'Tab' && !e.shiftKey) {
                e.preventDefault();
                const t = e.currentTarget;
                const a = t.selectionStart;
                setCode(code.slice(0, a) + '  ' + code.slice(t.selectionEnd));
                requestAnimationFrame(() => t.setSelectionRange(a + 2, a + 2));
              }
            }}
          />
        </label>
        <button type="button" className="link-btn" aria-expanded={help} onClick={() => setHelp(!help)}>
          {help ? 'Ocultar referência' : 'Referência da API'}
        </button>
        {help && <pre className="plugin-help">{API_HELP}</pre>}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onCancel}>
            Cancelar
          </button>
          <button type="button" className="btn" disabled={!code.trim()} onClick={() => onSave({ id: initial.id, name, code }, true)}>
            Salvar e executar
          </button>
          <button type="submit" className="btn primary" disabled={!code.trim()}>
            Salvar
          </button>
        </div>
      </form>
    </div>
  );
}

/** The list of plugins: run, write, import, change and remove. */
function PluginManager({ running, onRun, onClose, say }: { running: string | null; onRun: (p: PluginDef) => void; onClose: () => void; say: (m: string) => void }) {
  useSyncExternalStore(pluginStore.subscribe, pluginStore.mine);
  const [editing, setEditing] = useState<{ id?: string; name: string; code: string } | null>(null);
  const all = pluginStore.all();
  const save = (p: { id?: string; name: string; code: string }, run: boolean) => {
    try {
      const def = pluginStore.save(p);
      setEditing(null);
      if (run) onRun(def);
    } catch (err) {
      say(err instanceof Error ? err.message : String(err));
    }
  };
  if (editing) return <PluginEditor initial={editing} onSave={save} onCancel={() => setEditing(null)} />;
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal plugin-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Plugins"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="plugin-head">
          <h2>Plugins</h2>
          <button className="icon-btn" aria-label="Fechar" title="Fechar (Esc)" onClick={onClose}>
            <Icon.close />
          </button>
        </div>
        <ul className="plugin-list">
          {all.map((p) => (
            <li key={p.id}>
              <span className="plugin-name">
                {p.name}
                {p.builtin && <span className="muted"> · incluído</span>}
              </span>
              <button className="btn primary" disabled={!!running} autoFocus={p === all[0]} onClick={() => onRun(p)}>
                {running === p.id ? 'Executando…' : 'Executar'}
              </button>
              {p.builtin ? (
                <button className="btn" title="Criar uma cópia editável" onClick={() => setEditing({ name: `${p.name} (cópia)`, code: p.code })}>
                  Duplicar
                </button>
              ) : (
                <>
                  <button className="btn" onClick={() => setEditing({ id: p.id, name: p.name, code: p.code })}>
                    Editar
                  </button>
                  <button
                    className="icon-btn"
                    title="Excluir plugin"
                    aria-label={`Excluir ${p.name}`}
                    onClick={() => {
                      if (window.confirm(`Excluir o plugin "${p.name}"? Isto não pode ser desfeito.`)) pluginStore.remove(p.id);
                    }}
                  >
                    <Icon.trash />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        <div className="modal-actions">
          <button
            className="btn"
            onClick={async () => {
              const f = await pickJsFile();
              if (!f) return;
              if (f.size > MAX_CODE) return say('O arquivo passa de 1 MB.');
              setEditing({ name: f.name.replace(/\.js$/i, ''), code: await f.text() });
            }}
          >
            Importar .js…
          </button>
          <button className="btn primary" onClick={() => setEditing({ name: 'Meu plugin', code: TEMPLATE })}>
            Novo plugin
          </button>
        </div>
      </div>
    </div>
  );
}

/** Plugins for one open document: the manager, the running plugin and its panel. */
export function usePlugins(editor: Editor, say: (m: string) => void) {
  const [managerOpen, setManagerOpen] = useState(false);
  const [run, setRun] = useState<PluginRun | null>(null);
  const [ui, setUi] = useState<{ html: string; width: number; height: number; title: string } | null>(null);
  const runRef = useRef<PluginRun | null>(null);
  runRef.current = run;

  // Closing the file stops its plugin.
  useEffect(() => () => runRef.current?.stop(), []);

  const start = (p: PluginDef) => {
    if (runRef.current) return say(`O plugin "${runRef.current.plugin.name}" ainda está rodando.`);
    if (editor.devMode) return say('Saia do Dev Mode para executar plugins.');
    pluginStore.setLast(p.id);
    setManagerOpen(false);
    const r = new PluginRun(editor, p, {
      notify: (t) => say(t),
      ui: (u) => setUi(u),
      end: (error) => {
        setRun(null);
        setUi(null);
        if (error) say(`Plugin "${p.name}": ${error.split('\n')[0].replace(/^\w*Error:\s*/, '')}`);
      },
    });
    setRun(r);
  };

  const element = (
    <>
      {managerOpen && <PluginManager running={run?.plugin.id ?? null} onRun={start} onClose={() => setManagerOpen(false)} say={say} />}
      {run && ui && (
        <div className="plugin-panel" role="dialog" aria-label={ui.title} style={{ width: ui.width }}>
          <div className="plugin-panel-head">
            <strong>{ui.title}</strong>
            <button className="icon-btn" title="Fechar plugin" aria-label="Fechar plugin" onClick={() => run.stop()}>
              <Icon.close />
            </button>
          </div>
          <iframe
            title={ui.title}
            sandbox="allow-scripts"
            srcDoc={ui.html}
            style={{ height: ui.height }}
            ref={(f) => {
              // The panel's window is the only other source the run listens to.
              run.attachUI(f?.contentWindow ?? null);
            }}
          />
        </div>
      )}
      {run && !ui && (
        <div className="plugin-running" role="status">
          <span className="plugin-spinner" aria-hidden="true" />
          {run.plugin.name}
          <button className="link-btn" onClick={() => run.stop('interrompido')}>
            Parar
          </button>
        </div>
      )}
    </>
  );

  return {
    element,
    openManager: () => setManagerOpen(true),
    run: start,
    runLast: () => {
      const p = pluginStore.last();
      if (p) start(p);
      else setManagerOpen(true);
    },
  };
}
