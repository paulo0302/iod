import { ACTIONS, ActionType, Direction, EASINGS, Easing, Interaction, IodNode, MAX_ACTIONS, MAX_EXPR, MAX_NESTING, OVERFLOWS, Overflow, OverlayPosition, ProtoAction, SCROLL_BEHAVIORS, ScrollBehavior, TRANSITIONS, TRIGGERS, TransitionType, TriggerType, makeAction } from '../doc/types';
import {
  ACTION_NAME,
  DIRECTION_NAME,
  EASING_NAME,
  POSITION_NAME,
  TRANSITION_NAME,
  OVERFLOW_NAME,
  SCROLL_BEHAVIOR_NAME,
  TRIGGER_NAME,
  animated,
  describe,
  hasDirection,
  screenOf,
  screensOf,
  toScreen,
  variantHost,
} from '../editor/prototype';
import { parseExpr } from '../editor/expr';
import { durationOf, isSpring, keyName } from '../editor/player';
import { collectionsOf } from '../editor/variables';
import { TextField } from './ComponentPanel';
import { Section } from './fields';
import { useEditor } from './hooks';
import { Icon } from './icons';
import { NumField } from './VariablesUI';

/** Design / Protótipo switch at the top of the right panel. */
export function PanelTabs() {
  const ed = useEditor();
  return (
    <div className="rp-tabs" role="tablist" aria-label="Modo do painel">
      <button role="tab" aria-selected={!ed.protoMode} className={ed.protoMode ? '' : 'on'} onClick={() => ed.setProtoMode(false)}>
        Design
      </button>
      <button role="tab" aria-selected={ed.protoMode} className={ed.protoMode ? 'on' : ''} title="Protótipo (Shift+E)" onClick={() => ed.setProtoMode(true)}>
        Protótipo
      </button>
    </div>
  );
}

/** Links typed without a scheme open over https; anything else that isn't a web or mail link is refused. */
function cleanUrl(v: string): string {
  const t = v.trim();
  if (!t) return '';
  if (/^(https?:|mailto:)/i.test(t)) return t;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return '';
  return 'https://' + t;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="bind-row">
      <span>{label}</span>
      {children}
    </label>
  );
}

/** Variables of the file, by collection, for "set variable". */
function VarSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const ed = useEditor();
  const cols = collectionsOf(ed.store);
  return (
    <select aria-label="Variável" value={cols.some((c) => c.variables.some((v) => v.id === value)) ? value : ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">Nenhuma</option>
      {cols.map((c) => (
        <optgroup key={c.id} label={c.name}>
          {c.variables.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** A typed expression, with what is wrong with it underneath. */
function ExprField({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const p = value.trim() ? parseExpr(value) : null;
  return (
    <span className="ia-expr">
      <TextField value={value} label={label} onCommit={(v) => onCommit(v.slice(0, MAX_EXPR))} />
      {p && !p.ok && <span className="ia-error">{p.error}</span>}
    </span>
  );
}

/** Transitions an action can use. */
function transitionsFor(a: ProtoAction): TransitionType[] {
  if (toScreen(a.action)) return TRANSITIONS;
  if (a.action === 'CHANGE_TO') return ['INSTANT', 'DISSOLVE', 'SMART'];
  if (a.action === 'SCROLL') return ['INSTANT', 'SMART'];
  if (a.action === 'BACK' || a.action === 'CLOSE') return ['INSTANT', 'DISSOLVE'];
  return [];
}

/** One action of an interaction: its type, target and animation. */
function ActionEditor({ n, a, index, count, depth, onChange, onRemove, onMove }: { n: IodNode; a: ProtoAction; index: number; count: number; depth: number; onChange: (a: ProtoAction, key?: string) => void; onRemove: () => void; onMove: (d: -1 | 1) => void }) {
  const ed = useEditor();
  const s = ed.store;
  const set = (patch: Partial<ProtoAction>, key?: string) => onChange({ ...a, ...patch }, key);
  const own = screenOf(s, n.id);
  const screens = screensOf(s, ed.pageId).filter((x) => x.id !== own?.id);
  const scrollTargets: IodNode[] = [];
  const walk = (id: string, d: number) => {
    const x = s.get(id);
    if (!x) return;
    if (d > 0) scrollTargets.push(x);
    if (d < 4) x.children.forEach((c) => walk(c, d + 1));
  };
  if (own) walk(own.id, 0);
  const host = variantHost(s, n.id);
  const variants = (host?.children ?? []).map((c) => s.get(c)).filter((x): x is IodNode => !!x?.isComponent);
  const cols = collectionsOf(s);
  const col = cols.find((c) => c.id === a.collection);
  const trans = transitionsFor(a);
  const spring = isSpring(a.easing);
  return (
    <div className="ia-action">
      <div className="ia-head">
        <span className="ia-num">Ação {index + 1}</span>
        {count > 1 && (
          <>
            <button className="icon-btn" title="Mover para cima" aria-label="Mover ação para cima" disabled={index === 0} onClick={() => onMove(-1)}>
              ↑
            </button>
            <button className="icon-btn" title="Mover para baixo" aria-label="Mover ação para baixo" disabled={index === count - 1} onClick={() => onMove(1)}>
              ↓
            </button>
          </>
        )}
        <button className="icon-btn" title="Remover ação" aria-label="Remover ação" onClick={onRemove}>
          <Icon.minus />
        </button>
      </div>
      <select aria-label="Ação" value={a.action} onChange={(e) => onChange(makeAction({ action: e.target.value as ActionType }))}>
        {ACTIONS.filter((x) => x !== 'CONDITIONAL' || depth < MAX_NESTING - 1).map((x) => (
          <option key={x} value={x}>
            {ACTION_NAME[x]}
          </option>
        ))}
      </select>
      {toScreen(a.action) && (
        <Row label="Destino">
          <select aria-label="Destino" value={screens.some((x) => x.id === a.dest) ? a.dest : ''} onChange={(e) => set({ dest: e.target.value })}>
            <option value="">Nenhum</option>
            {screens.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Row>
      )}
      {a.action === 'SCROLL' && (
        <Row label="Até">
          <select aria-label="Rolar até" value={scrollTargets.some((x) => x.id === a.dest) ? a.dest : ''} onChange={(e) => set({ dest: e.target.value })}>
            <option value="">Nenhuma camada</option>
            {scrollTargets.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Row>
      )}
      {a.action === 'URL' && (
        <Row label="Link">
          <TextField value={a.url} label="Endereço do link" onCommit={(v) => set({ url: cleanUrl(v) })} />
        </Row>
      )}
      {a.action === 'CHANGE_TO' &&
        (host ? (
          <Row label="Variante">
            <select aria-label="Variante" value={variants.some((x) => x.id === a.dest) ? a.dest : ''} onChange={(e) => set({ dest: e.target.value })}>
              <option value="">Nenhuma</option>
              {variants.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </Row>
        ) : (
          <span className="muted">Funciona em instâncias de um componente com variantes.</span>
        ))}
      {a.action === 'SET_VARIABLE' &&
        (cols.some((c) => c.variables.length) ? (
          <>
            <Row label="Variável">
              <VarSelect value={a.variable} onChange={(v) => set({ variable: v })} />
            </Row>
            <Row label="Valor">
              <ExprField value={a.expr} label="Novo valor (expressão)" onCommit={(v) => set({ expr: v })} />
            </Row>
            <span className="muted">Ex.: {'{Contador} + 1'}, "texto", !{'{Aberto}'}</span>
          </>
        ) : (
          <span className="muted">Crie variáveis no painel Variáveis para usá-las aqui.</span>
        ))}
      {a.action === 'SET_MODE' &&
        (cols.length ? (
          <>
            <Row label="Coleção">
              <select aria-label="Coleção" value={col ? col.id : ''} onChange={(e) => set({ collection: e.target.value, mode: '' })}>
                <option value="">Nenhuma</option>
                {cols.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Row>
            {col && (
              <Row label="Modo">
                <select aria-label="Modo" value={col.modes.some((m) => m.id === a.mode) ? a.mode : ''} onChange={(e) => set({ mode: e.target.value })}>
                  <option value="">Nenhum</option>
                  {col.modes.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </Row>
            )}
          </>
        ) : (
          <span className="muted">Crie uma coleção de variáveis com modos para usar aqui.</span>
        ))}
      {a.action === 'CONDITIONAL' && (
        <>
          <Row label="Se">
            <ExprField value={a.cond} label="Condição" onCommit={(v) => set({ cond: v })} />
          </Row>
          <div className="ia-branch">
            <span className="ia-branch-title">Então</span>
            <ActionList n={n} list={a.then} depth={depth + 1} onChange={(l, key) => set({ then: l }, key)} />
          </div>
          <div className="ia-branch">
            <span className="ia-branch-title">Senão</span>
            <ActionList n={n} list={a.otherwise} depth={depth + 1} onChange={(l, key) => set({ otherwise: l }, key)} />
          </div>
        </>
      )}
      {(a.action === 'OVERLAY' || a.action === 'SWAP_OVERLAY') && (
        <>
          <Row label="Posição">
            <select aria-label="Posição da sobreposição" value={a.overlayPosition} onChange={(e) => set({ overlayPosition: e.target.value as OverlayPosition })}>
              {(Object.keys(POSITION_NAME) as OverlayPosition[]).map((p) => (
                <option key={p} value={p}>
                  {POSITION_NAME[p]}
                </option>
              ))}
            </select>
          </Row>
          <label className="check">
            <input type="checkbox" checked={a.overlayCloseOutside} onChange={(e) => set({ overlayCloseOutside: e.target.checked })} />
            Fechar ao clicar fora
          </label>
          <label className="check">
            <input type="checkbox" checked={a.overlayDim} onChange={(e) => set({ overlayDim: e.target.checked })} />
            Escurecer o fundo
          </label>
        </>
      )}
      {trans.length > 0 && (
        <Row label="Animação">
          <select aria-label="Animação" value={trans.includes(a.transition) ? a.transition : 'INSTANT'} onChange={(e) => set({ transition: e.target.value as TransitionType })}>
            {trans.map((t) => (
              <option key={t} value={t}>
                {TRANSITION_NAME[t]}
              </option>
            ))}
          </select>
        </Row>
      )}
      {toScreen(a.action) && hasDirection(a.transition) && (
        <Row label="Direção">
          <select aria-label="Direção" value={a.direction} onChange={(e) => set({ direction: e.target.value as Direction })}>
            {(Object.keys(DIRECTION_NAME) as Direction[]).map((d) => (
              <option key={d} value={d}>
                {DIRECTION_NAME[d]}
              </option>
            ))}
          </select>
        </Row>
      )}
      {trans.length > 0 && animated(a.transition) && (
        <>
          <Row label="Curva">
            <select aria-label="Curva da animação" value={a.easing} onChange={(e) => set({ easing: e.target.value as Easing })}>
              {EASINGS.map((x) => (
                <option key={x} value={x}>
                  {EASING_NAME[x]}
                </option>
              ))}
            </select>
          </Row>
          {a.easing === 'CUSTOM' && (
            <div className="ia-bezier" aria-label="Pontos de controle da curva">
              {a.bezier.map((v, i) => (
                <NumField
                  key={i}
                  value={v}
                  label={['x1', 'y1', 'x2', 'y2'][i]}
                  onCommit={(x) => {
                    const b = [...a.bezier] as ProtoAction['bezier'];
                    b[i] = i % 2 === 0 ? Math.min(1, Math.max(0, x)) : Math.min(5, Math.max(-5, x));
                    set({ bezier: b });
                  }}
                />
              ))}
            </div>
          )}
          {spring ? (
            <span className="muted">Mola: dura cerca de {durationOf(a)} ms.</span>
          ) : (
            <Row label="Duração (ms)">
              <NumField value={a.duration} label="Duração em milissegundos" onCommit={(v) => set({ duration: Math.round(Math.min(10000, Math.max(0, v))) })} />
            </Row>
          )}
        </>
      )}
    </div>
  );
}

/** Actions run in order; conditions hold lists of their own. */
function ActionList({ n, list, depth, onChange }: { n: IodNode; list: ProtoAction[]; depth: number; onChange: (list: ProtoAction[], key?: string) => void }) {
  return (
    <>
      {list.map((a, i) => (
        <ActionEditor
          key={i}
          n={n}
          a={a}
          index={i}
          count={list.length}
          depth={depth}
          onChange={(x, key) => onChange(list.map((y, k) => (k === i ? x : y)), key)}
          onRemove={() => onChange(list.filter((_, k) => k !== i))}
          onMove={(d) => {
            const next = [...list];
            [next[i], next[i + d]] = [next[i + d], next[i]];
            onChange(next);
          }}
        />
      ))}
      {list.length < MAX_ACTIONS && (
        <button className="link-btn ia-add" onClick={() => onChange([...list, makeAction()])}>
          + Ação
        </button>
      )}
    </>
  );
}

/** Captures the key for a "key" trigger: press it while the field has focus. */
function KeyField({ value, onChange }: { value: string; onChange: (k: string) => void }) {
  return (
    <input
      className="ia-key"
      aria-label="Tecla do gatilho"
      readOnly
      value={value || ''}
      placeholder="Pressione uma tecla"
      onKeyDown={(e) => {
        if (e.key === 'Tab') return;
        e.preventDefault();
        e.stopPropagation();
        const k = keyName(e);
        if (k === 'Control' || k === 'Meta' || k === 'Alt' || k === 'Shift') return;
        onChange(k);
      }}
    />
  );
}

/** One interaction: its trigger and the actions it runs. */
function InteractionCard({ n, it }: { n: IodNode; it: Interaction }) {
  const ed = useEditor();
  const s = ed.store;
  const set = (patch: Partial<Pick<Interaction, 'trigger' | 'delay' | 'key'>>, key?: string) => ed.updateInteraction(n.id, it.id, patch, key);
  return (
    <div className="ia-card">
      <div className="ia-head">
        <span className="ia-sum" title={describe(s, n.id, it)}>
          {TRIGGER_NAME[it.trigger]}
          {it.trigger === 'KEY' && it.key ? ` ${it.key}` : ''} · {describe(s, n.id, it)}
        </span>
        <button className="icon-btn" title="Remover interação" aria-label="Remover interação" onClick={() => ed.removeInteraction(n.id, it.id)}>
          <Icon.minus />
        </button>
      </div>
      <Row label="Gatilho">
        <select aria-label="Gatilho" value={it.trigger} onChange={(e) => set({ trigger: e.target.value as TriggerType })}>
          {TRIGGERS.map((t) => (
            <option key={t} value={t}>
              {TRIGGER_NAME[t]}
            </option>
          ))}
        </select>
      </Row>
      {it.trigger === 'DELAY' && (
        <Row label="Atraso (ms)">
          <NumField value={it.delay} label="Atraso em milissegundos" onCommit={(v) => set({ delay: Math.round(Math.min(60000, Math.max(0, v))) })} />
        </Row>
      )}
      {it.trigger === 'KEY' && (
        <Row label="Tecla">
          <KeyField value={it.key} onChange={(k) => set({ key: k })} />
        </Row>
      )}
      {(it.trigger === 'HOVER' || it.trigger === 'PRESS') && <span className="muted">Trocas de variante e sobreposições se desfazem ao terminar.</span>}
      <ActionList n={n} list={it.actions} depth={0} onChange={(list, key) => ed.setActions(n.id, it.id, list, key)} />
    </div>
  );
}

/** Flows of the current page, or the ones starting at one screen. */
function FlowList({ screenId }: { screenId?: string }) {
  const ed = useEditor();
  const flows = ed.flows().filter((f) => !screenId || f.start === screenId);
  return (
    <>
      {flows.map((f) => (
        <div className="prop-row" key={f.id}>
          <button className="icon-btn flow-play" title="Apresentar este fluxo" aria-label={`Apresentar ${f.name}`} onClick={() => ed.present(f.id)}>
            <Icon.play />
          </button>
          <TextField value={f.name} label="Nome do fluxo" onCommit={(v) => ed.renameFlow(f.id, v)} />
          {!screenId && (
            <button className="link-btn" title="Selecionar a tela inicial" onClick={() => ed.select([f.start])}>
              {ed.store.get(f.start)?.name}
            </button>
          )}
          <button className="icon-btn" title="Remover fluxo" aria-label={`Remover fluxo ${f.name}`} onClick={() => ed.removeFlow(f.id)}>
            <Icon.minus />
          </button>
        </div>
      ))}
    </>
  );
}

/** The right panel's prototype tab. */
export function PrototypePanel({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  if (!nodes.length)
    return (
      <>
        <Section title="Fluxos">
          <FlowList />
          {!ed.flows().length && <span className="muted">Selecione um frame da página e adicione um ponto de partida, ou ligue uma camada a outra tela.</span>}
        </Section>
        <Section title="Como ligar telas">
          <span className="muted">Selecione uma camada dentro de um frame e arraste a bolinha que aparece à direita dela até outro frame.</span>
        </Section>
      </>
    );
  if (nodes.length > 1)
    return (
      <Section title="Interações">
        <span className="muted">Selecione uma única camada para editar as interações.</span>
      </Section>
    );
  const n = nodes[0];
  const screen = screenOf(ed.store, n.id);
  const isScreen = screen?.id === n.id;
  const parent = ed.store.get(n.parent);
  // Frames inside a screen can scroll their contents; layers in a screen or a scrolling frame can stay put.
  const canOverflow = !!screen && !isScreen && n.type === 'FRAME';
  const canStay = !!screen && !isScreen && !!parent && (parent.id === screen.id || (parent.type === 'FRAME' && parent.overflow !== 'NONE'));
  return (
    <>
      {isScreen && (
        <Section
          title="Ponto de partida"
          action={
            <button className="icon-btn" title="Adicionar ponto de partida" aria-label="Adicionar ponto de partida" onClick={() => ed.addFlow(n.id)}>
              <Icon.plus />
            </button>
          }
        >
          <FlowList screenId={n.id} />
          {!ed.flows().some((f) => f.start === n.id) && <span className="muted">Nenhum fluxo começa nesta tela.</span>}
        </Section>
      )}
      <Section
        title="Interações"
        action={
          screen ? (
            <button className="icon-btn" title="Adicionar interação" aria-label="Adicionar interação" onClick={() => ed.addInteraction(n.id)}>
              <Icon.plus />
            </button>
          ) : undefined
        }
      >
        {!screen && <span className="muted">Coloque a camada dentro de um frame da página para criar interações.</span>}
        {screen && !n.interactions.length && <span className="muted">Use + ou arraste a bolinha à direita da camada até outra tela.</span>}
        {n.interactions.map((it) => (
          <InteractionCard key={it.id} n={n} it={it} />
        ))}
      </Section>
      {(canOverflow || canStay) && (
        <Section title="Rolagem">
          {canOverflow && (
            <Row label="Conteúdo">
              <select aria-label="Rolagem do conteúdo" value={n.overflow} onChange={(e) => ed.updateSelection(() => ({ overflow: e.target.value as Overflow }))}>
                {OVERFLOWS.map((o) => (
                  <option key={o} value={o}>
                    {OVERFLOW_NAME[o]}
                  </option>
                ))}
              </select>
            </Row>
          )}
          {canOverflow && n.overflow !== 'NONE' && !n.clipsContent && <span className="muted">Ative "Cortar conteúdo" para esconder o que passa da borda.</span>}
          {canStay && (
            <Row label="Ao rolar">
              <select aria-label="Comportamento ao rolar" value={n.scrollBehavior} onChange={(e) => ed.updateSelection(() => ({ scrollBehavior: e.target.value as ScrollBehavior }))}>
                {SCROLL_BEHAVIORS.map((b) => (
                  <option key={b} value={b}>
                    {SCROLL_BEHAVIOR_NAME[b]}
                  </option>
                ))}
              </select>
            </Row>
          )}
        </Section>
      )}
    </>
  );
}
