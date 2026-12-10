// Local workspace storage for the IOD renderer: recent files, autosaved
// drafts, version history and published libraries, all under the app's
// data folder.
// The renderer names documents only by key; it never chooses where these
// files live, and it can read a user file only if that path was picked in
// a dialog or is already one of its recent files.
const path = require('node:path');
const fs = require('node:fs/promises');

const KEY = /^[A-Za-z0-9-]{1,80}$/;
const THUMB = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const MAX_AUTO_VERSIONS = 100;
const MAX_THUMB = 400_000;
/** A published library is a whole document; same bound as a file the app writes. */
const MAX_LIBRARY = 200_000_000;

function register(ipcMain, { root, approvedPaths }) {
  const dirs = { drafts: path.join(root, 'drafts'), history: path.join(root, 'history'), libraries: path.join(root, 'libraries') };
  const librariesFile = path.join(dirs.libraries, 'index.json');
  const recentsFile = path.join(root, 'recents.json');
  const ready = Promise.all(Object.values(dirs).map((d) => fs.mkdir(d, { recursive: true })));

  // One write at a time per target, each written to a temp file then renamed.
  const queues = new Map();
  function writeAtomic(file, data) {
    const prev = queues.get(file) ?? Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(async () => {
        const tmp = `${file}.${process.pid}.tmp`;
        await fs.writeFile(tmp, data, 'utf8');
        await fs.rename(tmp, file);
      });
    queues.set(file, next);
    next.finally(() => queues.get(file) === next && queues.delete(file));
    return next;
  }
  async function readJson(file, fallback) {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return fallback;
      throw err;
    }
  }
  async function readText(file) {
    try {
      return await fs.readFile(file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }
  const key = (k) => {
    if (typeof k !== 'string' || !KEY.test(k)) throw new Error('Chave de documento inválida.');
    return k;
  };
  const historyDir = (k) => path.join(dirs.history, key(k));

  async function recents() {
    await ready;
    const list = await readJson(recentsFile, []);
    return Array.isArray(list) ? list.sort((a, b) => b.updatedAt - a.updatedAt) : [];
  }

  function sanitizeRecent(r, existing) {
    const kind = r?.kind === 'file' ? 'file' : 'draft';
    let p = null;
    if (kind === 'file') {
      // A file path is accepted only if the user picked it, or it was already recorded for this key.
      if (typeof r.path !== 'string' || !r.path.toLowerCase().endsWith('.iod')) throw new Error('Caminho inválido.');
      if (!approvedPaths.has(r.path) && existing?.path !== r.path) throw new Error('Caminho não autorizado.');
      p = r.path;
    }
    return {
      key: key(r.key),
      kind,
      name: typeof r.name === 'string' && r.name.trim() ? r.name.slice(0, 200) : 'Sem título',
      path: p,
      thumb: typeof r.thumb === 'string' && r.thumb.length <= MAX_THUMB && THUMB.test(r.thumb) ? r.thumb : (existing?.thumb ?? null),
      updatedAt: Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
      branchOf: typeof r.branchOf === 'string' && KEY.test(r.branchOf) ? r.branchOf : null,
    };
  }

  ipcMain.handle('ws:recents', () => recents());

  ipcMain.handle('ws:touch-recent', async (_e, r) => {
    const list = await recents();
    const existing = list.find((x) => x.key === r?.key);
    const entry = sanitizeRecent(r, existing);
    await writeAtomic(recentsFile, JSON.stringify([entry, ...list.filter((x) => x.key !== entry.key)]));
  });

  ipcMain.handle('ws:forget', async (_e, k) => {
    const list = await recents();
    const entry = list.find((x) => x.key === key(k));
    await writeAtomic(recentsFile, JSON.stringify(list.filter((x) => x.key !== k)));
    // A draft exists only here, so forgetting it deletes it; saved files keep their history.
    if (!entry || entry.kind === 'draft') {
      await fs.rm(path.join(dirs.drafts, `${k}.iod`), { force: true });
      await fs.rm(historyDir(k), { recursive: true, force: true });
    }
  });

  ipcMain.handle('ws:read-draft', async (_e, k) => {
    await ready;
    return readText(path.join(dirs.drafts, `${key(k)}.iod`));
  });
  ipcMain.handle('ws:write-draft', async (_e, k, content) => {
    await ready;
    await writeAtomic(path.join(dirs.drafts, `${key(k)}.iod`), String(content));
  });

  ipcMain.handle('ws:open-recent', async (_e, k) => {
    const entry = (await recents()).find((x) => x.key === key(k));
    if (!entry || entry.kind !== 'file' || !entry.path) return null;
    const content = await readText(entry.path);
    if (content == null) return null;
    approvedPaths.add(entry.path);
    return { path: entry.path, name: path.basename(entry.path), content };
  });

  ipcMain.handle('ws:versions', async (_e, k) => {
    await ready;
    const list = await readJson(path.join(historyDir(k), 'index.json'), []);
    return Array.isArray(list) ? list : [];
  });
  ipcMain.handle('ws:read-version', async (_e, k, id) => readText(path.join(historyDir(k), `${key(id)}.iod`)));
  ipcMain.handle('ws:add-version', async (_e, k, meta, content) => {
    const dir = historyDir(k);
    await fs.mkdir(dir, { recursive: true });
    const m = {
      id: key(meta?.id),
      at: Number.isFinite(meta?.at) ? meta.at : Date.now(),
      label: typeof meta?.label === 'string' && meta.label.trim() ? meta.label.slice(0, 120) : null,
      auto: !!meta?.auto,
    };
    await writeAtomic(path.join(dir, `${m.id}.iod`), String(content));
    const indexFile = path.join(dir, 'index.json');
    let list = [m, ...(await readJson(indexFile, [])).filter((v) => v.id !== m.id)];
    for (const old of list.filter((v) => v.auto).slice(MAX_AUTO_VERSIONS)) {
      await fs.rm(path.join(dir, `${old.id}.iod`), { force: true });
      list = list.filter((v) => v.id !== old.id);
    }
    await writeAtomic(indexFile, JSON.stringify(list));
  });

  async function libraries() {
    await ready;
    const list = await readJson(librariesFile, []);
    return Array.isArray(list) ? list.sort((a, b) => String(a.name).localeCompare(String(b.name))) : [];
  }
  const count = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

  ipcMain.handle('ws:libraries', () => libraries());
  ipcMain.handle('ws:read-library', async (_e, k) => {
    await ready;
    return readText(path.join(dirs.libraries, `${key(k)}.iodlib`));
  });
  ipcMain.handle('ws:publish-library', async (_e, meta, content) => {
    const text = String(content);
    if (text.length > MAX_LIBRARY) throw new Error('Biblioteca grande demais.');
    const m = {
      key: key(meta?.key),
      name: typeof meta?.name === 'string' && meta.name.trim() ? meta.name.slice(0, 200) : 'Sem título',
      version: key(meta?.version),
      at: Number.isFinite(meta?.at) ? meta.at : Date.now(),
      description: typeof meta?.description === 'string' ? meta.description.slice(0, 2000) : '',
      components: count(meta?.components),
      styles: count(meta?.styles),
      variables: count(meta?.variables),
    };
    await writeAtomic(path.join(dirs.libraries, `${m.key}.iodlib`), text);
    const list = await libraries();
    await writeAtomic(librariesFile, JSON.stringify([m, ...list.filter((x) => x.key !== m.key)]));
  });
  ipcMain.handle('ws:unpublish-library', async (_e, k) => {
    const list = await libraries();
    await writeAtomic(librariesFile, JSON.stringify(list.filter((x) => x.key !== key(k))));
    await fs.rm(path.join(dirs.libraries, `${k}.iodlib`), { force: true });
  });
}

module.exports = { register };
