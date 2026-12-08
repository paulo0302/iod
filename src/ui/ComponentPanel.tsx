import { useEffect, useRef } from 'react';
import { DocStore } from '../doc/store';
import { ComponentProp, IodNode } from '../doc/types';
import { copiedComponents, libraryOfNode } from '../editor/library';
import { isInstance, isMirror, isTopInstance } from '../editor/components';
import { boundLayers, ownerAbove, propOwner, setOf, valuesOf, variantProps } from '../editor/variants';
import { drawNode } from '../render/renderer';
import { Section } from './fields';
import { useEditor } from './hooks';
import { Icon } from './icons';

/** A small picture of a layer, fitted into a square. */
export function Thumb({ id, size = 40, store }: { id: string; size?: number; store?: DocStore }) {
  const ed = useEditor();
  const ref = useRef<HTMLCanvasElement>(null);
  const src = store ?? ed.store;
  const v = src.version;
  useEffect(() => {
    const c = ref.current;
    const n = src.get(id);
    if (!c || !n) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size * dpr;
    c.height = size * dpr;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    const s = Math.min((size - 6) / Math.max(1, n.w), (size - 6) / Math.max(1, n.h)) * dpr;
    // drawNode places the layer at its own x/y: shift that back out, centred.
    ctx.setTransform(s, 0, 0, s, (c.width - n.w * s) / 2 - n.x * s, (c.height - n.h * s) / 2 - n.y * s);
    drawNode(ctx, src, id);
  }, [src, id, size, v]);
  return <canvas ref={ref} className="thumb" style={{ width: size, height: size }} aria-hidden="true" />;
}

/** A text box that commits on Enter or blur, and follows its value while not focused. */
export function TextField({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current) ref.current.value = value;
  }, [value]);
  return (
    <input
      ref={ref}
      className="text-field"
      aria-label={label}
      defaultValue={value}
      onBlur={(e) => e.target.value !== value && onCommit(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          (e.target as HTMLInputElement).value = value;
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

const TYPE_NAME: Record<ComponentProp['type'], string> = { TEXT: 'Texto', BOOLEAN: 'Booleana' };

/** The text and boolean properties defined on a main component or set. */
function PropsSection({ owner }: { owner: IodNode }) {
  const ed = useEditor();
  return (
    <Section
      title="Propriedades"
      action={
        <select className="add-prop" aria-label="Adicionar propriedade" value="" onChange={(e) => e.target.value && ed.addComponentProp(owner.id, e.target.value as ComponentProp['type'])}>
          <option value="">+</option>
          <option value="TEXT">Texto</option>
          <option value="BOOLEAN">Booleana</option>
        </select>
      }
    >
      {!owner.componentProps.length && <span className="muted">Selecione uma camada dentro do componente para ligá-la a uma propriedade.</span>}
      {owner.componentProps.map((p) => (
        <div className="prop-row" key={p.id}>
          <span className="prop-type">{TYPE_NAME[p.type]}</span>
          <TextField value={p.name} label="Nome da propriedade" onCommit={(v) => ed.renameComponentProp(owner.id, p.id, v)} />
          <button className="icon-btn" aria-label={`Remover propriedade ${p.name}`} onClick={() => ed.removeComponentProp(owner.id, p.id)}>
            <Icon.minus />
          </button>
        </div>
      ))}
    </Section>
  );
}

/** For a layer inside a main component: which properties drive its words and its visibility. */
function BindSection({ n }: { n: IodNode }) {
  const ed = useEditor();
  const owner = ownerAbove(ed.store, n.id);
  if (!owner) return null;
  const row = (kind: 'text' | 'visible', type: ComponentProp['type'], label: string, value: string) => (
    <label className="bind-row">
      <span>{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => (e.target.value === '+' ? ed.addComponentProp(owner.id, type, n.id) : ed.bindProp(n.id, kind, e.target.value))}
      >
        <option value="">Nenhuma</option>
        {owner.componentProps
          .filter((p) => p.type === type)
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        <option value="+">Nova propriedade…</option>
      </select>
    </label>
  );
  return (
    <Section title="Propriedade do componente">
      {n.type === 'TEXT' && row('text', 'TEXT', 'Texto', n.propText)}
      {row('visible', 'BOOLEAN', 'Visibilidade', n.propVisible)}
    </Section>
  );
}

/** Instance controls: which component, its variant, and its property values. */
function InstanceSection({ n }: { n: IodNode }) {
  const ed = useEditor();
  const s = ed.store;
  const main = s.get(n.componentId);
  const set = main ? setOf(s, main.id) : null;
  const owner = main ? propOwner(s, main.id) : undefined;
  const lib = main ? libraryOfNode(s, main.id) : undefined;
  // A library instance can swap to the library's components this file has, as well as to the file's own.
  const assets = [...ed.assets(), ...(lib ? copiedComponents(s, lib.id) : [])];
  const current = set?.id ?? n.componentId;
  return (
    <Section title="Instância">
      <select
        aria-label="Componente da instância"
        value={main ? current : ''}
        onChange={(e) => {
          const a = assets.find((x) => x.id === e.target.value);
          if (a && a.id !== current) ed.swapSelection(a.place);
        }}
      >
        {!main && <option value="">Componente principal excluído</option>}
        {assets.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      {set &&
        main &&
        variantProps(s, set.id).map((p) => (
          <label className="bind-row" key={p.name}>
            <span>{p.name}</span>
            <select aria-label={p.name} value={valuesOf(main)[p.name] ?? ''} onChange={(e) => ed.setInstanceVariant(p.name, e.target.value)}>
              {!(p.name in valuesOf(main)) && <option value="">—</option>}
              {p.values.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        ))}
      {owner?.componentProps.map((p) => {
        const bound = boundLayers(s, n.id, p);
        if (!bound.length) return null;
        return p.type === 'TEXT' ? (
          <label className="bind-row" key={p.id}>
            <span>{p.name}</span>
            <TextField value={bound[0].text} label={p.name} onCommit={(v) => ed.setInstanceProp(p, v)} />
          </label>
        ) : (
          <label className="check" key={p.id}>
            <input type="checkbox" checked={bound[0].visible} onChange={(e) => ed.setInstanceProp(p, e.target.checked)} />
            {p.name}
          </label>
        );
      })}
      {lib ? (
        <span className="muted">Componente da biblioteca {lib.name}. Ele muda quando você aceita atualizações da biblioteca.</span>
      ) : (
        <button className="wide" disabled={!main} onClick={() => ed.goToComponent(n.componentId)}>
          Ir para o componente principal
        </button>
      )}
      <div className="btn-row">
        <button className="wide" title="Desfaz todas as substituições desta instância" onClick={() => ed.resetSelection()}>
          Redefinir
        </button>
        <button className="wide" title="Desanexar instância (Ctrl+Alt+B)" onClick={() => ed.detachSelection()}>
          Desanexar
        </button>
      </div>
    </Section>
  );
}

/** Component, set, variant and instance controls in the properties panel. */
export function ComponentSection({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  const s = ed.store;
  if (nodes.length !== 1) {
    if (ed.canCombine())
      return (
        <Section title="Componentes">
          <button className="wide" onClick={() => ed.combineAsVariants()}>
            Combinar como variantes
          </button>
        </Section>
      );
    if (!nodes.every(isTopInstance)) return null;
    return (
      <Section title="Instâncias">
        <div className="btn-row">
          <button className="wide" onClick={() => ed.resetSelection()}>
            Redefinir
          </button>
          <button className="wide" onClick={() => ed.detachSelection()}>
            Desanexar
          </button>
        </div>
      </Section>
    );
  }
  const n = nodes[0];
  const count = (ids: string[]) => {
    const c = Object.values(s.doc.nodes).filter((x) => isInstance(x) && ids.includes(x.componentId)).length;
    return c === 0 ? 'Nenhuma instância' : c === 1 ? '1 instância' : `${c} instâncias`;
  };

  if (n.isComponentSet) {
    const variants = n.children.filter((c) => s.get(c)?.isComponent);
    return (
      <>
        <Section
          title="Propriedades de variante"
          action={
            <button className="icon-btn" title="Adicionar propriedade de variante" aria-label="Adicionar propriedade de variante" onClick={() => ed.addVariantProp(n.id)}>
              <Icon.plus />
            </button>
          }
        >
          {variantProps(s, n.id).map((p) => (
            <div className="prop-row" key={p.name}>
              <TextField value={p.name} label="Nome da propriedade de variante" onCommit={(v) => ed.renameVariantProp(n.id, p.name, v)} />
              <span className="muted prop-values" title={p.values.join(', ')}>
                {p.values.join(', ')}
              </span>
            </div>
          ))}
          <div className="btn-row">
            <button className="wide" onClick={() => ed.addVariant()}>
              Nova variante
            </button>
            <button className="wide" onClick={() => ed.createInstanceBeside(n.id)}>
              Criar instância
            </button>
          </div>
          <span className="muted">
            {variants.length} variantes · {count(variants)}
          </span>
        </Section>
        <PropsSection owner={n} />
      </>
    );
  }

  if (n.isComponent) {
    const set = setOf(s, n.id);
    if (set)
      return (
        <Section title="Variante">
          {variantProps(s, set.id).map((p) => (
            <label className="bind-row" key={p.name}>
              <span>{p.name}</span>
              <TextField value={valuesOf(n)[p.name] ?? ''} label={p.name} onCommit={(v) => ed.setVariantValue(n.id, p.name, v)} />
            </label>
          ))}
          <div className="btn-row">
            <button className="wide" onClick={() => ed.addVariant()}>
              Duplicar variante
            </button>
            <button className="wide" onClick={() => ed.createInstanceBeside(n.id)}>
              Criar instância
            </button>
          </div>
          <span className="muted">{count([n.id])}</span>
        </Section>
      );
    return (
      <>
        <Section title="Componente">
          <div className="btn-row">
            <button className="wide" onClick={() => ed.createInstanceBeside(n.id)}>
              Criar instância
            </button>
            <button className="wide" onClick={() => ed.addVariant()}>
              Nova variante
            </button>
          </div>
          <span className="muted">{count([n.id])}</span>
        </Section>
        <PropsSection owner={n} />
      </>
    );
  }
  if (isTopInstance(n)) return <InstanceSection n={n} />;
  if (isMirror(n))
    return (
      <Section title="Camada de instância">
        <button className="wide" title="Volta esta camada ao que o componente principal mostra" onClick={() => ed.resetSelection()}>
          Redefinir substituições
        </button>
      </Section>
    );
  return <BindSection n={n} />;
}
