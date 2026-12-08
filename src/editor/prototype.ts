// Prototype connections. Each layer can carry interactions (a trigger and an
// action); actions that go somewhere point at a screen, a frame placed
// directly on the page. Pages list flows, each starting at a screen.
import { worldMatrix } from '../doc/geom';
import { DocStore } from '../doc/store';
import { ActionType, Direction, Easing, Interaction, IodNode, isBoard, OverlayPosition, TransitionType, TriggerType } from '../doc/types';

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

/** Whether an interaction's destination still exists where it can be used. */
export function destValid(store: DocStore, sourceId: string, it: Interaction): boolean {
  const d = store.get(it.dest);
  if (!d) return false;
  if (toScreen(it.action)) return isScreen(store, d) && pageOf(store, d.id)?.id === pageOf(store, sourceId)?.id;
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
