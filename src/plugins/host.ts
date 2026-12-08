import { shiftRuns } from '../doc/text';
// Runs a plugin. Its code runs in a worker inside a sandboxed iframe: an
// opaque origin with no access to the app, its storage or the network (CSP).
// The plugin reaches the document only through the calls below, which the
// host checks and applies as ordinary editor changes (one undo step per burst).
import { canPlace, isSealed } from '../editor/components';
import { Editor } from '../editor/editor';
import { IodNode, NodeType, Paint, makeNode } from '../doc/types';

export interface PluginDef {
  id: string;
  name: string;
  code: string;
  /** Shipped with IOD (read-only; duplicate to change). */
  builtin?: boolean;
}

/** What the runner tells the page around it. */
export interface RunEvents {
  notify: (text: string) => void;
  /** The plugin asked for (or dropped) its panel. */
  ui: (ui: { html: string; width: number; height: number; title: string } | null) => void;
  end: (error?: string) => void;
}

const CREATABLE: NodeType[] = ['FRAME', 'RECTANGLE', 'ELLIPSE', 'TEXT', 'LINE', 'POLYGON', 'STAR'];
const MAX_CREATED = 5000;
const MAX_TEXT = 100000;

// Sandboxed documents: no network, no plugins, scripts only from the page itself.
const RUNTIME_CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:";
const UI_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";

/** Inside the worker: the `iod` object plugins call. */
const PRELUDE = `
'use strict';
const __pending = new Map();
let __seq = 0;
const __ui = [];
const __call = (method, ...args) => new Promise((resolve, reject) => {
  const id = ++__seq;
  __pending.set(id, { resolve, reject });
  postMessage({ kind: 'call', id, method, args });
});
onmessage = (e) => {
  const m = e.data;
  if (m && m.kind === 'reply') {
    const p = __pending.get(m.id);
    if (!p) return;
    __pending.delete(m.id);
    m.error ? p.reject(new Error(m.error)) : p.resolve(m.result);
  } else if (m && m.kind === 'ui') {
    for (const f of __ui) { try { f(m.data); } catch (err) { postMessage({ kind: 'error', message: String(err && err.message || err) }); } }
  }
};
self.iod = Object.freeze({
  selection: () => __call('selection'),
  page: () => __call('page'),
  node: (id) => __call('node', id),
  create: (type, props, parent) => __call('create', type, props || {}, parent || null),
  update: (id, patch) => __call('update', id, patch || {}),
  remove: (id) => __call('remove', id),
  select: (ids) => __call('select', ids),
  notify: (text) => __call('notify', String(text)),
  ui: Object.freeze({
    show: (html, options) => __call('showUI', String(html), options || {}),
    hide: () => __call('hideUI'),
    post: (data) => postMessage({ kind: 'toUI', data }),
    onMessage: (fn) => { if (typeof fn === 'function') __ui.push(fn); },
  }),
  close: (message) => postMessage({ kind: 'close', message: message == null ? '' : String(message) }),
});
`;

/** The sandboxed page: starts the worker and passes messages both ways. */
function runtimeDoc(): string {
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${RUNTIME_CSP}"><script>
let w = null;
addEventListener('message', (e) => {
  if (e.source !== parent) return;
  const m = e.data;
  if (m && m.kind === 'start') {
    const src = m.prelude + '\\n;(async () => {\\n' + m.code + '\\n})().then(() => postMessage({ kind: "done" }), (err) => postMessage({ kind: "error", message: String(err && err.stack || err) }));';
    w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = (ev) => parent.postMessage(ev.data, '*');
    w.onerror = (ev) => { ev.preventDefault(); parent.postMessage({ kind: 'error', message: ev.message || 'Erro no plugin' }, '*'); };
  } else if (w) w.postMessage(m);
});
parent.postMessage({ kind: 'ready' }, '*');
<\/script>`;
}

/** A plugin's own panel page, with the bridge back to the plugin. */
export function uiDoc(html: string): string {
  const bridge = `<script>
(() => {
  const handlers = [];
  addEventListener('message', (e) => { if (e.source === parent && e.data && e.data.kind === 'ui') handlers.forEach((f) => f(e.data.data)); });
  window.iod = Object.freeze({
    post: (data) => parent.postMessage({ kind: 'fromUI', data }, '*'),
    onMessage: (fn) => { if (typeof fn === 'function') handlers.push(fn); },
  });
})();
<\/script>`;
  const style = `<style>:root{color-scheme:dark}body{margin:0;padding:12px;font:12px Inter,'Segoe UI',system-ui,sans-serif;background:#24262b;color:#e7e9ec}input,select,button,textarea{font:inherit}</style>`;
  return `<meta http-equiv="Content-Security-Policy" content="${UI_CSP}">${style}${bridge}${html}`;
}

// ---- Checking what plugins send ------------------------------------------
class PluginError extends Error {}
const fail = (msg: string): never => {
  throw new PluginError(msg);
};
const HEX = /^#[0-9a-f]{6}$/i;
const finite = (v: unknown, what: string): number => (typeof v === 'number' && Number.isFinite(v) ? v : fail(`${what} precisa ser um número`));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function paints(v: unknown, what: string): Paint[] {
  const list = Array.isArray(v) ? v : [v];
  if (list.length > 20) fail(`${what}: no máximo 20 pinturas`);
  return list.map((p) => {
    if (typeof p === 'string') return HEX.test(p) ? { type: 'SOLID', color: p.toLowerCase(), opacity: 1, visible: true } : fail(`${what}: cor "${p}" inválida (use #rrggbb)`);
    const o = p as { color?: unknown; opacity?: unknown; visible?: unknown };
    if (!o || typeof o !== 'object' || typeof o.color !== 'string' || !HEX.test(o.color)) return fail(`${what}: use {color: "#rrggbb", opacity}`);
    return { type: 'SOLID', color: o.color.toLowerCase(), opacity: o.opacity == null ? 1 : clamp(finite(o.opacity, 'opacity'), 0, 1), visible: o.visible !== false };
  });
}

/** A plugin's property changes, checked and turned into a node patch. */
function patchOf(n: Pick<IodNode, 'type'>, raw: unknown): Partial<IodNode> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('As propriedades precisam ser um objeto');
  const out: Partial<IodNode> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    switch (k) {
      case 'name':
        out.name = typeof v === 'string' ? v.slice(0, 200) : fail('name precisa ser texto');
        break;
      case 'x':
      case 'y':
        out[k] = clamp(finite(v, k), -1e6, 1e6);
        break;
      case 'w':
      case 'h':
        out[k] = clamp(finite(v, k), n.type === 'LINE' && k === 'h' ? 0 : 0.01, 1e5);
        break;
      case 'rotation':
        out.rotation = ((finite(v, k) % 360) + 540) % 360 - 180;
        break;
      case 'opacity':
        out.opacity = clamp(finite(v, k), 0, 1);
        break;
      case 'cornerRadius':
      case 'strokeWeight':
      case 'itemSpacing':
      case 'paddingTop':
      case 'paddingRight':
      case 'paddingBottom':
      case 'paddingLeft':
        out[k] = clamp(finite(v, k), 0, 1e4);
        break;
      case 'visible':
      case 'locked':
        out[k] = typeof v === 'boolean' ? v : fail(`${k} precisa ser true ou false`);
        break;
      case 'fills':
      case 'strokes':
        out[k] = paints(v, k);
        break;
      case 'text':
        if (n.type !== 'TEXT') fail('text só vale para camadas de texto');
        out.text = typeof v === 'string' ? v.slice(0, MAX_TEXT) : fail('text precisa ser texto');
        break;
      case 'fontSize':
        out.fontSize = clamp(finite(v, k), 1, 1000);
        break;
      case 'fontWeight':
        out.fontWeight = Math.round(clamp(finite(v, k), 100, 900) / 100) * 100;
        break;
      case 'textAlign':
        out.textAlign = v === 'LEFT' || v === 'CENTER' || v === 'RIGHT' || v === 'JUSTIFIED' ? v : fail('textAlign: LEFT, CENTER, RIGHT ou JUSTIFIED');
        break;
      case 'layoutMode':
        if (n.type !== 'FRAME') fail('layoutMode só vale para frames');
        out.layoutMode = v === 'NONE' || v === 'HORIZONTAL' || v === 'VERTICAL' || v === 'GRID' ? v : fail('layoutMode: NONE, HORIZONTAL, VERTICAL ou GRID');
        break;
      default:
        fail(`Propriedade desconhecida ou somente leitura: ${k}`);
    }
  }
  return out;
}

/** What a plugin sees of a layer: plain values, no editor internals. */
function view(n: IodNode) {
  const base = {
    id: n.id,
    type: n.type,
    name: n.name,
    parent: n.parent,
    children: [...n.children],
    x: n.x,
    y: n.y,
    w: n.w,
    h: n.h,
    rotation: n.rotation,
    opacity: n.opacity,
    visible: n.visible,
    locked: n.locked,
    fills: n.fills.map((p) => ({ type: p.type, color: p.color, opacity: p.opacity, visible: p.visible })),
    strokes: n.strokes.map((p) => ({ type: p.type, color: p.color, opacity: p.opacity, visible: p.visible })),
    strokeWeight: n.strokeWeight,
    cornerRadius: n.cornerRadius,
    isComponent: n.isComponent,
    isInstance: !!n.componentId,
  };
  if (n.type === 'TEXT') return { ...base, text: n.text, fontFamily: n.fontFamily, fontSize: n.fontSize, fontWeight: n.fontWeight, textAlign: n.textAlign };
  if (n.type === 'FRAME') return { ...base, layoutMode: n.layoutMode, itemSpacing: n.itemSpacing, paddingTop: n.paddingTop, paddingRight: n.paddingRight, paddingBottom: n.paddingBottom, paddingLeft: n.paddingLeft };
  return base;
}

// ---- The run ------------------------------------------------------------
export class PluginRun {
  private frame: HTMLIFrameElement;
  private uiWindow: Window | null = null;
  private created = 0;
  private uiOpen = false;
  private finished = false;
  private readonly undoKey: string;
  private readonly onMessage = (e: MessageEvent) => this.message(e);

  constructor(
    private readonly ed: Editor,
    readonly plugin: PluginDef,
    private readonly events: RunEvents,
  ) {
    this.undoKey = `plugin:${plugin.id}:${Date.now()}`;
    this.frame = document.createElement('iframe');
    this.frame.sandbox.add('allow-scripts');
    this.frame.setAttribute('aria-hidden', 'true');
    this.frame.style.display = 'none';
    this.frame.srcdoc = runtimeDoc();
    window.addEventListener('message', this.onMessage);
    document.body.appendChild(this.frame);
  }

  /** The plugin's panel frame, so its messages are told apart from others. */
  attachUI(win: Window | null) {
    this.uiWindow = win;
  }

  /** Stops the plugin: its worker dies with the sandbox page. */
  stop(error?: string) {
    if (this.finished) return;
    this.finished = true;
    window.removeEventListener('message', this.onMessage);
    this.frame.remove();
    this.uiWindow = null;
    if (this.uiOpen) this.events.ui(null);
    this.events.end(error);
  }

  private send(m: unknown) {
    this.frame.contentWindow?.postMessage(m, '*');
  }

  private message(e: MessageEvent) {
    if (this.finished) return;
    const m = e.data as { kind?: string; [k: string]: unknown };
    if (!m || typeof m !== 'object') return;
    if (e.source === this.uiWindow && this.uiWindow) {
      if (m.kind === 'fromUI') this.send({ kind: 'ui', data: m.data });
      return;
    }
    if (e.source !== this.frame.contentWindow) return;
    switch (m.kind) {
      case 'ready':
        return this.send({ kind: 'start', prelude: PRELUDE, code: this.plugin.code });
      case 'call':
        return this.call(m.id as number, String(m.method), Array.isArray(m.args) ? m.args : []);
      case 'toUI':
        return this.uiWindow?.postMessage({ kind: 'ui', data: m.data }, '*');
      case 'done':
        // Finished its main code: a plugin with a panel keeps running until it closes.
        if (!this.uiOpen) this.stop();
        return;
      case 'close':
        if (m.message) this.events.notify(String(m.message).slice(0, 300));
        return this.stop();
      case 'error':
        return this.stop(String(m.message ?? 'Erro no plugin').slice(0, 2000));
    }
  }

  private call(id: number, method: string, args: unknown[]) {
    try {
      const result = this.run(method, args);
      this.send({ kind: 'reply', id, result });
    } catch (err) {
      if (!(err instanceof PluginError)) console.error(err);
      this.send({ kind: 'reply', id, error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** A layer the plugin may touch: on the page being edited. */
  private target(id: unknown): IodNode {
    const ed = this.ed;
    const n = typeof id === 'string' ? ed.store.get(id) : undefined;
    if (!n || n.type === 'DOCUMENT' || n.type === 'PAGE' || ed.pageOf(n.id) !== ed.pageId) return fail(`Camada não encontrada nesta página: ${String(id)}`);
    return n;
  }

  private edit(fn: () => void) {
    if (this.ed.readOnly || this.ed.devMode) fail('O arquivo não pode ser editado agora (Dev Mode ou versão antiga)');
    this.ed.store.transact(fn, this.undoKey);
  }

  private run(method: string, args: unknown[]): unknown {
    const ed = this.ed;
    const s = ed.store;
    switch (method) {
      case 'selection':
        return ed.selection.map((id) => s.get(id)).filter((n): n is IodNode => !!n).map(view);
      case 'page': {
        const p = ed.page();
        return { id: p.id, name: p.name, children: [...p.children] };
      }
      case 'node':
        return view(this.target(args[0]));
      case 'create': {
        const [type, props, parentArg] = args;
        if (!CREATABLE.includes(type as NodeType)) fail(`Tipo não suportado: ${String(type)} (use ${CREATABLE.join(', ')})`);
        if (this.created >= MAX_CREATED) fail(`Limite de ${MAX_CREATED} camadas criadas por execução`);
        const parentId = parentArg == null ? ed.pageId : this.target(parentArg).id;
        const parent = s.get(parentId)!;
        if (parent.type !== 'PAGE' && parent.type !== 'SECTION' && parent.type !== 'FRAME' && parent.type !== 'GROUP') fail('O pai precisa ser a página, uma seção, um frame ou um grupo');
        if (parent.type !== 'PAGE' && (isSealed(parent) || !canPlace(s, [], parentId))) fail('Não dá para colocar camadas dentro de uma instância');
        const n = makeNode(type as NodeType);
        const patch = patchOf(n, props);
        let id = '';
        this.edit(() => {
          const node = makeNode(type as NodeType, patch);
          if (node.type === 'TEXT' && !('text' in patch)) node.text = 'Texto';
          s.insert(node, parentId);
          if (node.type === 'TEXT') ed.fitText(node.id);
          id = node.id;
        });
        this.created++;
        return id;
      }
      case 'update': {
        const n = this.target(args[0]);
        const patch = patchOf(n, args[1]);
        this.edit(() => {
          // Styled stretches follow the text a plugin changes.
          s.update(n.id, typeof patch.text === 'string' ? { ...patch, runs: shiftRuns(n.runs, n.text, patch.text) } : patch);
          if (n.type === 'TEXT' && ('text' in patch || 'fontSize' in patch || 'fontWeight' in patch)) ed.fitText(n.id);
        });
        return view(s.get(n.id)!);
      }
      case 'remove': {
        const n = this.target(args[0]);
        if (isSealed(s.get(n.parent))) fail('Camadas dentro de uma instância não podem ser removidas');
        this.edit(() => s.remove(n.id));
        ed.select(ed.selection.filter((x) => s.get(x)));
        return true;
      }
      case 'select': {
        const ids = Array.isArray(args[0]) ? args[0] : fail('select espera uma lista de ids');
        ed.select(ids.map((x) => this.target(x).id));
        return true;
      }
      case 'notify':
        this.events.notify(String(args[0]).slice(0, 300));
        return true;
      case 'showUI': {
        const html = String(args[0]);
        if (html.length > 1_000_000) fail('A interface do plugin passa de 1 MB');
        const o = (args[1] ?? {}) as { width?: unknown; height?: unknown; title?: unknown };
        const width = clamp(typeof o.width === 'number' && Number.isFinite(o.width) ? o.width : 280, 160, 800);
        const height = clamp(typeof o.height === 'number' && Number.isFinite(o.height) ? o.height : 320, 80, 800);
        this.uiOpen = true;
        this.events.ui({ html: uiDoc(html), width, height, title: typeof o.title === 'string' ? o.title.slice(0, 80) : this.plugin.name });
        return true;
      }
      case 'hideUI':
        this.uiOpen = false;
        this.uiWindow = null;
        this.events.ui(null);
        return true;
      default:
        return fail(`Função desconhecida: ${method}`);
    }
  }
}
