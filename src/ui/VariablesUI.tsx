import { useEffect, useRef, useState } from 'react';
import { IodNode, VarCollection, VarType, VarValue, Variable } from '../doc/types';
import { BINDABLE, findVar, modeFor, resolveVar } from '../editor/variables';
import { libraryName } from '../editor/library';
import { TextField } from './ComponentPanel';
import { HexInput, Section } from './fields';
import { useEditor } from './hooks';
import { Icon } from './icons';

export const VAR_TYPE_NAME: Record<VarType, string> = { COLOR: 'Cor', NUMBER: 'Número', STRING: 'Texto', BOOLEAN: 'Booleano' };
const TYPES: VarType[] = ['COLOR', 'NUMBER', 'STRING', 'BOOLEAN'];

/** A number box that commits on Enter or blur. */
export function NumField({ value, label, onCommit }: { value: number; label: string; onCommit: (v: number) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current) ref.current.value = String(value);
  }, [value]);
  return (
    <input
      ref={ref}
      className="text-field"
      aria-label={label}
      defaultValue={String(value)}
      inputMode="decimal"
      onBlur={(e) => {
        const v = parseFloat(e.target.value.replace(',', '.'));
        if (Number.isFinite(v) && v !== value) onCommit(v);
        else e.target.value = String(value);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/** A small mark showing a variable's value (a colour swatch, or its type's initial). */
export function VarChip({ value, type }: { value: unknown; type: VarType }) {
  if (type === 'COLOR' && typeof value === 'string') return <span className="var-chip swatch" style={{ background: value }} />;
  return <span className="var-chip">{type === 'NUMBER' ? '#' : type === 'STRING' ? 'T' : type === 'BOOLEAN' ? '◐' : ''}</span>;
}

/** One variable's value in one mode: a literal editor, or the variable it points to. */
function ValueCell({ col, v, modeId }: { col: VarCollection; v: Variable; modeId: string }) {
  const ed = useEditor();
  const val = v.values[modeId];
  const alias = val != null && typeof val === 'object' ? val.alias : '';
  const set = (x: VarValue, key?: string) => ed.setVarValue(v.id, modeId, x, key);
  const targets = ed
    .variables()
    .flatMap((c) => c.variables.map((x) => ({ x, c })))
    .filter(({ x }) => x.type === v.type && x.id !== v.id && !ed.aliasReaches(x.id, v.id));
  const mode = col.modes.find((m) => m.id === modeId)?.name ?? '';
  const literal = (): VarValue => (v.type === 'COLOR' ? '#d9d9d9' : v.type === 'NUMBER' ? 0 : v.type === 'STRING' ? '' : true);
  let editor = null;
  if (!alias) {
    if (v.type === 'COLOR') {
      const c = typeof val === 'string' ? val : '#d9d9d9';
      editor = (
        <div className="paint">
          <input type="color" value={c} aria-label={`${v.name} em ${mode}`} onChange={(e) => set(e.target.value, `var-${v.id}-${modeId}`)} />
          <HexInput value={c} onCommit={(x) => set(x)} />
        </div>
      );
    } else if (v.type === 'NUMBER') editor = <NumField value={typeof val === 'number' ? val : 0} label={`${v.name} em ${mode}`} onCommit={(x) => set(x)} />;
    else if (v.type === 'STRING') editor = <TextField value={typeof val === 'string' ? val : ''} label={`${v.name} em ${mode}`} onCommit={(x) => set(x)} />;
    else
      editor = (
        <label className="check">
          <input type="checkbox" aria-label={`${v.name} em ${mode}`} checked={val === true} onChange={(e) => set(e.target.checked)} />
          {val === true ? 'Verdadeiro' : 'Falso'}
        </label>
      );
  }
  return (
    <td className="var-cell">
      <div className="var-cell-in">
        {editor}
        <select
          className={alias ? 'var-alias on' : 'var-alias'}
          aria-label={`Apontar ${v.name} em ${mode} para outra variável`}
          title={alias ? 'Aponta para outra variável' : 'Apontar para outra variável'}
          value={alias}
          onChange={(e) => set(e.target.value ? { alias: e.target.value } : literal())}
        >
          <option value="">{alias ? 'Valor próprio' : '↪'}</option>
          {targets.map(({ x, c }) => (
            <option key={x.id} value={x.id}>
              {c.id === col.id ? x.name : `${c.name} / ${x.name}`}
            </option>
          ))}
        </select>
      </div>
    </td>
  );
}

/** The variables window: collections on the left, a table of variables by mode on the right. */
export function VariablesDialog({ onClose }: { onClose: () => void }) {
  const ed = useEditor();
  // Library collections change only in their library.
  const cols = ed.variables().filter((c) => !c.lib);
  const [colId, setColId] = useState(cols[0]?.id ?? '');
  const col = cols.find((c) => c.id === colId) ?? cols[0];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !(e.target as HTMLElement).closest('input,select') && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal var-modal" role="dialog" aria-modal="true" aria-label="Variáveis locais">
        <header className="var-head">
          <h2>Variáveis locais</h2>
          <button className="icon-btn" aria-label="Fechar" onClick={onClose}>
            <Icon.close />
          </button>
        </header>
        <div className="var-body">
          <nav className="var-cols" aria-label="Coleções">
            <div className="rp-head">
              <span>Coleções</span>
              <button className="icon-btn" title="Nova coleção" aria-label="Nova coleção" onClick={() => setColId(ed.addCollection())}>
                <Icon.plus />
              </button>
            </div>
            {cols.map((c) => (
              <button key={c.id} className={c.id === col?.id ? 'var-col on' : 'var-col'} onClick={() => setColId(c.id)}>
                {c.name}
                <span className="muted">{c.variables.length}</span>
              </button>
            ))}
            {!cols.length && <span className="muted">Crie uma coleção para guardar variáveis.</span>}
          </nav>
          {col ? (
            <section className="var-main">
              <div className="var-toolbar">
                <TextField value={col.name} label="Nome da coleção" onCommit={(v) => ed.renameCollection(col.id, v)} />
                <button className="wide" onClick={() => ed.addMode(col.id)}>
                  Novo modo
                </button>
                <button className="icon-btn" title="Excluir coleção" aria-label="Excluir coleção" onClick={() => ed.deleteCollection(col.id)}>
                  <Icon.trash />
                </button>
              </div>
              <div className="var-table-wrap">
                <table className="var-table">
                  <thead>
                    <tr>
                      <th>Nome</th>
                      {col.modes.map((m) => (
                        <th key={m.id}>
                          <div className="var-cell-in">
                            <TextField value={m.name} label="Nome do modo" onCommit={(v) => ed.renameMode(col.id, m.id, v)} />
                            {col.modes.length > 1 && (
                              <button className="icon-btn" title="Excluir modo" aria-label={`Excluir modo ${m.name}`} onClick={() => ed.deleteMode(col.id, m.id)}>
                                <Icon.minus />
                              </button>
                            )}
                          </div>
                        </th>
                      ))}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {col.variables.map((v) => (
                      <tr key={v.id}>
                        <td className="var-name">
                          <div className="var-cell-in">
                            <VarChip type={v.type} value={resolveVar(ed.store, v.id, ed.pageId)} />
                            <TextField value={v.name} label="Nome da variável" onCommit={(x) => ed.renameVariable(v.id, x)} />
                          </div>
                        </td>
                        {col.modes.map((m) => (
                          <ValueCell key={m.id} col={col} v={v} modeId={m.id} />
                        ))}
                        <td>
                          <button className="icon-btn" title="Excluir variável" aria-label={`Excluir variável ${v.name}`} onClick={() => ed.deleteVariable(v.id)}>
                            <Icon.trash />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!col.variables.length && <p className="muted">Nenhuma variável nesta coleção.</p>}
              </div>
              <div className="var-toolbar">
                <select className="wide" aria-label="Criar variável" value="" onChange={(e) => e.target.value && ed.addVariable(col.id, e.target.value as VarType)}>
                  <option value="">+ Criar variável</option>
                  {TYPES.map((t) => (
                    <option key={t} value={t}>
                      {VAR_TYPE_NAME[t]}
                    </option>
                  ))}
                </select>
              </div>
            </section>
          ) : (
            <section className="var-main var-empty">
              <button className="wide" onClick={() => setColId(ed.addCollection())}>
                Criar coleção
              </button>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/** A button that opens the variables window. */
export function OpenVariables({ label = 'Abrir variáveis' }: { label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="wide full" onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && <VariablesDialog onClose={() => setOpen(false)} />}
    </>
  );
}

/** Mode pickers for the selection (or the page): one per collection with more than one mode. */
function ModeRows({ target }: { target: IodNode }) {
  const ed = useEditor();
  const cols = ed.variables().filter((c) => c.modes.length > 1);
  if (!cols.length) return null;
  return (
    <>
      {cols.map((c) => {
        const own = target.varModes[c.id] ?? '';
        const inherited = c.modes.find((m) => m.id === modeFor(ed.store, c, target.parent ?? target.id))?.name;
        return (
          <label className="bind-row" key={c.id}>
            <span title={`Modo de ${c.name}`}>{c.name}</span>
            <select aria-label={`Modo de ${c.name}`} value={c.modes.some((m) => m.id === own) ? own : ''} onChange={(e) => ed.setMode(c.id, e.target.value)}>
              <option value="">Automático ({target.parent ? inherited : c.modes[0].name})</option>
              {c.modes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        );
      })}
    </>
  );
}

/** When nothing is selected: the page's modes and a way into the variables window. */
export function LocalVariables() {
  const ed = useEditor();
  const cols = ed.variables().filter((c) => !c.lib);
  const count = cols.reduce((a, c) => a + c.variables.length, 0);
  return (
    <Section title="Variáveis locais">
      <span className="muted">{count ? `${count} ${count === 1 ? 'variável' : 'variáveis'} em ${cols.length} ${cols.length === 1 ? 'coleção' : 'coleções'}` : 'Nenhuma variável ainda.'}</span>
      <ModeRows target={ed.page()} />
      <OpenVariables />
    </Section>
  );
}

/** For a selection: properties bound to variables, binding new ones, and modes. */
export function VariablesSection({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const keys = ed.bindableKeys();
  const all = ed.variables().flatMap((c) => c.variables.map((v) => ({ v, c })));
  if (!all.length && !ed.variables().length) return null;
  const bound = keys.filter((b) => nodes.some((n) => n.varBindings[b.key]));
  const free = keys.filter((b) => !bound.includes(b) && all.some(({ v }) => v.type === b.type));
  const one = nodes.length === 1 ? nodes[0] : null;
  return (
    <Section
      title="Variáveis"
      action={
        free.length ? (
          <select
            className="add-prop"
            aria-label="Ligar uma propriedade a uma variável"
            value=""
            onChange={(e) => {
              const b = BINDABLE.find((x) => x.key === e.target.value);
              const first = b && all.find(({ v }) => v.type === b.type);
              if (b && first) ed.bindVariable(b.key, first.v.id);
            }}
          >
            <option value="">+</option>
            {free.map((b) => (
              <option key={b.key} value={b.key}>
                {b.label}
              </option>
            ))}
          </select>
        ) : undefined
      }
    >
      {bound.map((b) => {
        const ids = new Set(nodes.map((n) => n.varBindings[b.key] ?? ''));
        const id = ids.size === 1 ? [...ids][0] : '';
        const f = id ? findVar(ed.store, id) : null;
        return (
          <div className="bind-row var-bind" key={b.key}>
            <span title={b.label}>{b.label}</span>
            {f && <VarChip type={f.v.type} value={resolveVar(ed.store, id, nodes[0].id)} />}
            <select aria-label={`Variável de ${b.label}`} value={id} onChange={(e) => e.target.value && ed.bindVariable(b.key, e.target.value)}>
              {!id && <option value="">Misto</option>}
              {ed.variables().map((c) => {
                const vs = c.variables.filter((v) => v.type === b.type);
                return vs.length ? (
                  <optgroup key={c.id} label={c.lib ? `${c.name} · ${libraryName(ed.store, c.lib)}` : c.name}>
                    {vs.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </optgroup>
                ) : null;
              })}
            </select>
            <button className="icon-btn" title="Desligar da variável (mantém o valor)" aria-label={`Desligar ${b.label} da variável`} onClick={() => ed.unbindVariable(b.key)}>
              <Icon.detach />
            </button>
          </div>
        );
      })}
      {!bound.length && <span className="muted">{all.length ? 'Use + para ligar uma propriedade a uma variável.' : 'Crie variáveis para ligá-las às camadas.'}</span>}
      {one && <ModeRows target={one} />}
      <OpenVariables label="Editar variáveis" />
    </Section>
  );
}
