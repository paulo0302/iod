// The plugins written or imported on this computer (shared by every file).
import { newId } from '../doc/types';
import { BUILTIN_PLUGINS } from './builtin';
import { PluginDef } from './host';

const KEY = 'iod.plugins';
const LAST = 'iod.plugins.last';
export const MAX_CODE = 1_000_000;
const MAX_PLUGINS = 200;

let cache: PluginDef[] | null = null;
const listeners = new Set<() => void>();

function parse(raw: string | null): PluginDef[] {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown;
    if (!Array.isArray(list)) return [];
    return list
      .filter((p): p is PluginDef => !!p && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.code === 'string')
      .map((p) => ({ id: p.id.slice(0, 64), name: p.name.slice(0, 80), code: p.code.slice(0, MAX_CODE) }))
      .slice(0, MAX_PLUGINS);
  } catch {
    return [];
  }
}

function read(): PluginDef[] {
  if (!cache) {
    try {
      cache = parse(localStorage.getItem(KEY));
    } catch {
      cache = [];
    }
  }
  return cache;
}

function write(list: PluginDef[]) {
  cache = list;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    throw new Error('Não foi possível guardar os plugins (espaço do navegador cheio?).');
  }
  listeners.forEach((f) => f());
}

export const pluginStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
  /** The user's plugins (a stable array until something changes). */
  mine: (): PluginDef[] => read(),
  all: (): PluginDef[] => [...BUILTIN_PLUGINS, ...read()],
  get: (id: string) => BUILTIN_PLUGINS.find((p) => p.id === id) ?? read().find((p) => p.id === id),
  /** Adds or replaces a plugin of the user's; returns it. */
  save(p: { id?: string; name: string; code: string }): PluginDef {
    const name = p.name.trim().slice(0, 80) || 'Plugin sem nome';
    if (p.code.length > MAX_CODE) throw new Error('O código passa de 1 MB.');
    const list = read();
    if (p.id && list.some((x) => x.id === p.id)) {
      const def = { id: p.id, name, code: p.code };
      write(list.map((x) => (x.id === p.id ? def : x)));
      return def;
    }
    if (list.length >= MAX_PLUGINS) throw new Error(`No máximo ${MAX_PLUGINS} plugins.`);
    const def = { id: newId(), name, code: p.code };
    write([...list, def]);
    return def;
  },
  remove(id: string) {
    write(read().filter((p) => p.id !== id));
  },
  last(): PluginDef | undefined {
    try {
      const id = localStorage.getItem(LAST);
      return id ? pluginStore.get(id) : undefined;
    } catch {
      return undefined;
    }
  },
  setLast(id: string) {
    try {
      localStorage.setItem(LAST, id);
    } catch {
      // Not remembered: "run last plugin" just won't find it.
    }
  },
};
