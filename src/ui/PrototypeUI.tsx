import { ACTIONS, Direction, Easing, Interaction, IodNode, OverlayPosition, TRANSITIONS, TRIGGERS } from '../doc/types';
import {
  ACTION_NAME,
  DIRECTION_NAME,
  EASING_NAME,
  POSITION_NAME,
  TRANSITION_NAME,
  TRIGGER_NAME,
  animated,
  describe,
  hasDirection,
  screenOf,
  screensOf,
  toScreen,
} from '../editor/prototype';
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

/** One interaction: its trigger, action, destination and animation. */
function InteractionCard({ n, it }: { n: IodNode; it: Interaction }) {
  const ed = useEditor();
  const s = ed.store;
  const set = (patch: Partial<Interaction>, key?: string) => ed.updateInteraction(n.id, it.id, patch, key);
  const own = screenOf(s, n.id);
  const screens = screensOf(s, ed.pageId).filter((x) => x.id !== own?.id);
  const scrollTargets: IodNode[] = [];
  const walk = (id: string, depth: number) => {
    const x = s.get(id);
    if (!x) return;
    if (depth > 0) scrollTargets.push(x);
    if (depth < 3) x.children.forEach((c) => walk(c, depth + 1));
  };
  if (own) walk(own.id, 0);
  return (
    <div className="ia-card">
      <div className="ia-head">
        <span className="ia-sum" title={describe(s, n.id, it)}>
          {TRIGGER_NAME[it.trigger]} · {describe(s, n.id, it)}
        </span>
        <button className="icon-btn" title="Remover interação" aria-label="Remover interação" onClick={() => ed.removeInteraction(n.id, it.id)}>
          <Icon.minus />
        </button>
      </div>
      <Row label="Gatilho">
        <select aria-label="Gatilho" value={it.trigger} onChange={(e) => set({ trigger: e.target.value as Interaction['trigger'] })}>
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
      <Row label="Ação">
        <select aria-label="Ação" value={it.action} onChange={(e) => set({ action: e.target.value as Interaction['action'], dest: '' })}>
          {ACTIONS.map((a) => (
            <option key={a} value={a}>
              {ACTION_NAME[a]}
            </option>
          ))}
        </select>
      </Row>
      {toScreen(it.action) && (
        <Row label="Destino">
          <select aria-label="Destino" value={screens.some((x) => x.id === it.dest) ? it.dest : ''} onChange={(e) => set({ dest: e.target.value })}>
            <option value="">Nenhum</option>
            {screens.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Row>
      )}
      {it.action === 'SCROLL' && (
        <Row label="Até">
          <select aria-label="Rolar até" value={scrollTargets.some((x) => x.id === it.dest) ? it.dest : ''} onChange={(e) => set({ dest: e.target.value })}>
            <option value="">Nenhuma camada</option>
            {scrollTargets.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Row>
      )}
      {it.action === 'URL' && (
        <Row label="Link">
          <TextField value={it.url} label="Endereço do link" onCommit={(v) => set({ url: cleanUrl(v) })} />
        </Row>
      )}
      {it.action === 'OVERLAY' && (
        <>
          <Row label="Posição">
            <select aria-label="Posição da sobreposição" value={it.overlayPosition} onChange={(e) => set({ overlayPosition: e.target.value as OverlayPosition })}>
              {(Object.keys(POSITION_NAME) as OverlayPosition[]).map((p) => (
                <option key={p} value={p}>
                  {POSITION_NAME[p]}
                </option>
              ))}
            </select>
          </Row>
          <label className="check">
            <input type="checkbox" checked={it.overlayCloseOutside} onChange={(e) => set({ overlayCloseOutside: e.target.checked })} />
            Fechar ao clicar fora
          </label>
          <label className="check">
            <input type="checkbox" checked={it.overlayDim} onChange={(e) => set({ overlayDim: e.target.checked })} />
            Escurecer o fundo
          </label>
        </>
      )}
      {(toScreen(it.action) || it.action === 'SCROLL' || it.action === 'BACK' || it.action === 'CLOSE') && (
        <Row label="Animação">
          <select aria-label="Animação" value={it.transition} onChange={(e) => set({ transition: e.target.value as Interaction['transition'] })}>
            {TRANSITIONS.filter((t) => toScreen(it.action) || t === 'INSTANT' || t === 'DISSOLVE' || (it.action === 'SCROLL' && t === 'SMART')).map((t) => (
              <option key={t} value={t}>
                {TRANSITION_NAME[t]}
              </option>
            ))}
          </select>
        </Row>
      )}
      {toScreen(it.action) && hasDirection(it.transition) && (
        <Row label="Direção">
          <select aria-label="Direção" value={it.direction} onChange={(e) => set({ direction: e.target.value as Direction })}>
            {(Object.keys(DIRECTION_NAME) as Direction[]).map((d) => (
              <option key={d} value={d}>
                {DIRECTION_NAME[d]}
              </option>
            ))}
          </select>
        </Row>
      )}
      {animated(it.transition) && it.action !== 'URL' && (
        <>
          <Row label="Curva">
            <select aria-label="Curva da animação" value={it.easing} onChange={(e) => set({ easing: e.target.value as Easing })}>
              {(Object.keys(EASING_NAME) as Easing[]).map((x) => (
                <option key={x} value={x}>
                  {EASING_NAME[x]}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Duração (ms)">
            <NumField value={it.duration} label="Duração em milissegundos" onCommit={(v) => set({ duration: Math.round(Math.min(10000, Math.max(0, v))) })} />
          </Row>
        </>
      )}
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
    </>
  );
}
