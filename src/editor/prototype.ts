// Prototype connections. Each layer can carry interactions (a trigger and an
// action); actions that go somewhere point at a screen, a frame placed
// directly on the page. Pages list flows, each starting at a screen.
import { DocStore } from '../doc/store';
import { ActionType, Direction, Easing, Interaction, IodNode, OverlayPosition, TransitionType, TriggerType } from '../doc/types';

export const TRIGGER_NAME: Record<TriggerType, string> = { CLICK: 'Ao clicar', HOVER: 'Ao passar o mouse', PRESS: 'Ao pressionar', DELAY: 'Após atraso' };
export const ACTION_NAME: Record<ActionType, string> = {
  NAVIGATE: 'Navegar para',
  BACK: 'Voltar',
  OVERLAY: 'Abrir sobreposição',
  CLOSE: 'Fechar sobreposição',
  SCROLL: 'Rolar até',
  URL: 'Abrir link',
};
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
export const EASING_NAME: Record<Easing, string> = { LINEAR: 'Linear', EASE_IN: 'Acelerar', EASE_OUT: 'Desacelerar', EASE_IN_OUT: 'Acelerar e desacelerar' };
export const POSITION_NAME: Record<OverlayPosition, string> = { CENTER: 'Centro', TOP: 'Topo', BOTTOM: 'Base' };

/** Actions that point at a screen, and those that need a destination at all. */
export const toScreen = (a: ActionType) => a === 'NAVIGATE' || a === 'OVERLAY';
export const hasDirection = (t: TransitionType) => t !== 'INSTANT' && t !== 'DISSOLVE' && t !== 'SMART';
export const animated = (t: TransitionType) => t !== 'INSTANT';

/** Frames placed directly on a page: the screens of a prototype. */
export const screensOf = (store: DocStore, pageId: string): IodNode[] =>
  (store.get(pageId)?.children ?? []).map((c) => store.get(c)!).filter((n) => n && n.type === 'FRAME' && n.visible);

/** The page a layer is on. */
export function pageOf(store: DocStore, id: string): IodNode | undefined {
  for (let cur = store.get(id); cur; cur = store.get(cur.parent)) if (cur.type === 'PAGE') return cur;
  return undefined;
}

/** The screen a layer belongs to (itself when it is one). */
export function screenOf(store: DocStore, id: string): IodNode | undefined {
  for (let cur = store.get(id); cur; cur = store.get(cur.parent)) {
    const p = store.get(cur.parent);
    if (p?.type === 'PAGE') return cur.type === 'FRAME' ? cur : undefined;
  }
  return undefined;
}

/** Whether an interaction's destination still exists where it can be used. */
export function destValid(store: DocStore, sourceId: string, it: Interaction): boolean {
  const d = store.get(it.dest);
  if (!d) return false;
  if (toScreen(it.action)) return d.type === 'FRAME' && d.parent === pageOf(store, sourceId)?.id;
  if (it.action === 'SCROLL') return !!screenOf(store, sourceId) && screenOf(store, it.dest)?.id === screenOf(store, sourceId)?.id && d.id !== screenOf(store, sourceId)?.id;
  return false;
}

/** Every connection drawn on a page: layer → screen. */
export function connectionsOn(store: DocStore, pageId: string): { from: string; to: string; it: Interaction }[] {
  const out: { from: string; to: string; it: Interaction }[] = [];
  const walk = (id: string) => {
    const n = store.get(id);
    if (!n || !n.visible) return;
    for (const it of n.interactions) if (toScreen(it.action) && destValid(store, id, it)) out.push({ from: id, to: it.dest, it });
    n.children.forEach(walk);
  };
  store.get(pageId)?.children.forEach(walk);
  return out;
}

/** One-line summary of an interaction, for the list in the panel. */
export function describe(store: DocStore, sourceId: string, it: Interaction): string {
  const act = ACTION_NAME[it.action];
  if (it.action === 'BACK' || it.action === 'CLOSE') return act;
  if (it.action === 'URL') return it.url ? `${act}: ${it.url}` : act;
  return destValid(store, sourceId, it) ? `${act} ${store.get(it.dest)!.name}` : `${act}…`;
}
