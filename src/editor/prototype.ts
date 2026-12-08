// Prototype connections. Each layer can carry interactions (a trigger and the
// actions it runs); actions that go somewhere point at a screen, a frame placed
// directly on the page. Pages list flows, each starting at a screen.
import { worldMatrix } from '../doc/geom';
import { DocStore } from '../doc/store';
import { ActionType, Direction, Easing, Interaction, IodNode, isBoard, Overflow, OverlayPosition, ProtoAction, ScrollBehavior, TransitionType, TriggerType } from '../doc/types';
import { isTopInstance } from './components';
import { setOf } from './variants';

export const TRIGGER_NAME: Record<TriggerType, string> = {
  CLICK: 'Ao clicar',
  DRAG: 'Ao arrastar',
  HOVER: 'Enquanto o mouse está em cima',
  PRESS: 'Enquanto pressiona',
  KEY: 'Tecla',
  MOUSE_ENTER: 'Quando o mouse entra',
  MOUSE_LEAVE: 'Quando o mouse sai',
  MOUSE_DOWN: 'Ao apertar o botão',
  MOUSE_UP: 'Ao soltar o botão',
  DELAY: 'Após atraso',
};
export const ACTION_NAME: Record<ActionType, string> = {
  NAVIGATE: 'Navegar para',
  BACK: 'Voltar',
  SCROLL: 'Rolar até',
  URL: 'Abrir link',
  OVERLAY: 'Abrir sobreposição',
  SWAP_OVERLAY: 'Trocar sobreposição',
  CLOSE: 'Fechar sobreposição',
  CHANGE_TO: 'Mudar para',
  SET_VARIABLE: 'Definir variável',
  SET_MODE: 'Definir modo de variável',
  CONDITIONAL: 'Condição',
};
export const OVERFLOW_NAME: Record<Overflow, string> = { NONE: 'Sem rolagem', VERTICAL: 'Rolagem vertical', HORIZONTAL: 'Rolagem horizontal', BOTH: 'Rolagem nas duas direções' };
export const SCROLL_BEHAVIOR_NAME: Record<ScrollBehavior, string> = { SCROLLS: 'Rola com a tela', FIXED: 'Fixo (não rola)', STICKY: 'Gruda no topo' };
export const TRANSITION_NAME: Record<TransitionType, string> = {
  INSTANT: 'Instantâneo',
  DISSOLVE: 'Dissolver',
  SMART: 'Animação inteligente',
  MOVE_IN: 'Mover para dentro',
  MOVE_OUT: 'Mover para fora',
  PUSH: 'Empurrar',
  SLIDE_IN: 'Deslizar para dentro',
  SLIDE_OUT: 'Deslizar para fora',
};
export const DIRECTION_NAME: Record<Direction, string> = { LEFT: '← Esquerda', RIGHT: '→ Direita', UP: '↑ Para cima', DOWN: '↓ Para baixo' };
export const EASING_NAME: Record<Easing, string> = {
  LINEAR: 'Linear',
  EASE_IN: 'Acelerar',
  EASE_OUT: 'Desacelerar',
  EASE_IN_OUT: 'Acelerar e desacelerar',
  EASE_IN_BACK: 'Recuar e acelerar',
  EASE_OUT_BACK: 'Passar e voltar',
  EASE_IN_OUT_BACK: 'Recuar, passar e voltar',
  GENTLE: 'Mola suave',
  QUICK: 'Mola rápida',
  BOUNCY: 'Mola saltitante',
  SLOW: 'Mola lenta',
  CUSTOM: 'Curva personalizada',
};
export const POSITION_NAME: Record<OverlayPosition, string> = { CENTER: 'Centro', TOP: 'Topo', BOTTOM: 'Base' };

/** Actions that point at a screen, and those that need a destination at all. */
export const toScreen = (a: ActionType) => a === 'NAVIGATE' || a === 'OVERLAY' || a === 'SWAP_OVERLAY';
/** Actions with an animation. */
export const animates = (a: ActionType) => toScreen(a) || a === 'SCROLL' || a === 'BACK' || a === 'CLOSE' || a === 'CHANGE_TO';

/**
 * The component set whose variants a layer can change to: the set of the
 * instance it is in, or of the main component it is part of.
 */
export function variantHost(store: DocStore, id: string): IodNode | null {
  for (let cur = store.get(id); cur; cur = store.get(cur.parent)) {
    if (isTopInstance(cur)) return setOf(store, cur.componentId);
    if (cur.isComponent) return setOf(store, cur.id);
  }
  return null;
}
export const hasDirection = (t: TransitionType) => t !== 'INSTANT' && t !== 'DISSOLVE' && t !== 'SMART';
export const animated = (t: TransitionType) => t !== 'INSTANT';

/** Whether a layer is a screen: a frame directly on the page or in a section. */
export const isScreen = (store: DocStore, n: IodNode | undefined): n is IodNode => !!n && n.type === 'FRAME' && isBoard(store.get(n.parent));

/** Where a screen's top-left corner is on the page (screens in sections are placed relative to them). */
export function screenOrigin(store: DocStore, id: string): { x: number; y: number } {
  const m = worldMatrix(store, id);
  return { x: m[4], y: m[5] };
}

/** The visible screens of a page, sections included, in layer order. */
export function screensOf(store: DocStore, pageId: string): IodNode[] {
  const out: IodNode[] = [];
  const walk = (id: string) => {
    for (const c of store.get(id)?.children ?? []) {
      const n = store.get(c);
      if (!n || !n.visible) continue;
      if (n.type === 'FRAME') out.push(n);
      else if (n.type === 'SECTION') walk(c);
    }
  };
  walk(pageId);
  return out;
}

/** The page a layer is on. */
export function pageOf(store: DocStore, id: string): IodNode | undefined {
  for (let cur = store.get(id); cur; cur = store.get(cur.parent)) if (cur.type === 'PAGE') return cur;
  return undefined;
}

/** The screen a layer belongs to (itself when it is one). */
export function screenOf(store: DocStore, id: string): IodNode | undefined {
  for (let cur = store.get(id); cur; cur = store.get(cur.parent)) {
    const p = store.get(cur.parent);
    if (isBoard(p)) return cur.type === 'FRAME' ? cur : undefined;
  }
  return undefined;
}

/** Whether an action's destination still exists where it can be used (actions without one are always usable). */
export function destValid(store: DocStore, sourceId: string, a: ProtoAction): boolean {
  if (a.action === 'URL') return !!a.url;
  if (a.action === 'BACK' || a.action === 'CLOSE' || a.action === 'CONDITIONAL') return true;
  if (a.action === 'SET_VARIABLE') return !!a.variable && !!a.expr.trim();
  if (a.action === 'SET_MODE') return !!a.collection && !!a.mode;
  const d = store.get(a.dest);
  if (!d) return false;
  if (toScreen(a.action)) return isScreen(store, d) && pageOf(store, d.id)?.id === pageOf(store, sourceId)?.id;
  if (a.action === 'SCROLL') return !!screenOf(store, sourceId) && screenOf(store, a.dest)?.id === screenOf(store, sourceId)?.id && d.id !== screenOf(store, sourceId)?.id;
  if (a.action === 'CHANGE_TO') return d.isComponent && !!setOf(store, d.id) && setOf(store, d.id)?.id === variantHost(store, sourceId)?.id;
  return false;
}

/** Every action of an interaction, conditions' branches included. */
export function allActions(list: ProtoAction[]): ProtoAction[] {
  return list.flatMap((a) => [a, ...allActions(a.then), ...allActions(a.otherwise)]);
}

/** Every connection drawn on a page: layer → screen. */
export function connectionsOn(store: DocStore, pageId: string): { from: string; to: string; act: ProtoAction }[] {
  const out: { from: string; to: string; act: ProtoAction }[] = [];
  const walk = (id: string) => {
    const n = store.get(id);
    if (!n || !n.visible) return;
    for (const it of n.interactions) for (const a of allActions(it.actions)) if (toScreen(a.action) && destValid(store, id, a)) out.push({ from: id, to: a.dest, act: a });
    n.children.forEach(walk);
  };
  store.get(pageId)?.children.forEach(walk);
  return out;
}

/** One-line summary of an action. */
export function describeAction(store: DocStore, sourceId: string, a: ProtoAction): string {
  const act = ACTION_NAME[a.action];
  if (a.action === 'BACK' || a.action === 'CLOSE') return act;
  if (a.action === 'URL') return a.url ? `${act}: ${a.url}` : act;
  if (a.action === 'SET_VARIABLE') return a.variable && a.expr ? `${act}: ${a.expr}` : `${act}…`;
  if (a.action === 'SET_MODE') return act;
  if (a.action === 'CONDITIONAL') return a.cond ? `Se ${a.cond}` : `${act}…`;
  return destValid(store, sourceId, a) ? `${act} ${store.get(a.dest)!.name}` : `${act}…`;
}

/** One-line summary of an interaction, for the list in the panel. */
export function describe(store: DocStore, sourceId: string, it: Interaction): string {
  if (!it.actions.length) return 'Nenhuma ação';
  const first = describeAction(store, sourceId, it.actions[0]);
  return it.actions.length > 1 ? `${first} + ${it.actions.length - 1}` : first;
}
