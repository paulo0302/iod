// IOD desktop shell: one window, native file dialogs, and the File menu.
// The renderer never gets Node access; it talks to this process only
// through the small API in preload.cjs.
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const workspace = require('./workspace.cjs');

let win = null;
let dirty = false;
// Paths the user picked in a dialog this session; saves without a dialog
// may only write to one of these.
const approvedPaths = new Set();

function send(cmd) {
  win?.webContents.send('menu', cmd);
}

function buildMenu() {
  const template = [
    {
      label: 'Arquivo',
      submenu: [
        { label: 'Início', accelerator: 'CmdOrCtrl+Shift+H', click: () => send('home') },
        { label: 'Novo', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
        { label: 'Abrir…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        { type: 'separator' },
        { label: 'Salvar', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        { label: 'Salvar como…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
        { label: 'Salvar no histórico de versões…', accelerator: 'CmdOrCtrl+Alt+S', click: () => send('saveVersion') },
        { label: 'Histórico de versões', click: () => send('history') },
        { type: 'separator' },
        { label: 'Inserir imagem ou SVG…', accelerator: 'CmdOrCtrl+Shift+K', click: () => send('image') },
        { label: 'Exportar seleção…', accelerator: 'CmdOrCtrl+Shift+E', click: () => send('export') },
        { label: 'Exportar frames para PDF…', click: () => send('exportPdf') },
        { type: 'separator' },
        { label: 'Fechar aba', accelerator: 'CmdOrCtrl+W', click: () => send('closeTab') },
        { role: 'quit', label: 'Sair' },
      ],
    },
    {
      label: 'Exibir',
      submenu: [
        { role: 'reload', label: 'Recarregar' },
        { role: 'toggleDevTools', label: 'Ferramentas de desenvolvedor' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Tela cheia' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#1c1d21',
    title: 'IOD',
    // The window and taskbar icon also when IOD runs from source (electron .), not only installed.
    icon: path.join(__dirname, '..', 'dist', 'icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devUrl = process.env.IOD_DEV_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  // Links never open inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    // Web and mail links only (prototype links and the app's own).
    if (/^(https?:\/\/|mailto:)/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault();
  });

  win.on('close', (e) => {
    if (!dirty) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Sair sem salvar', 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      title: 'IOD',
      message: 'Há alterações não salvas.',
      detail: 'Se sair agora, as alterações desde o último salvamento serão perdidas.',
    });
    if (choice !== 0) e.preventDefault();
  });
  win.on('closed', () => (win = null));
}

ipcMain.on('set-dirty', (_e, value) => {
  dirty = !!value;
});

ipcMain.handle('open-file', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Abrir arquivo IOD',
    filters: [{ name: 'Arquivo IOD', extensions: ['iod'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  approvedPaths.add(p);
  return { path: p, name: path.basename(p), content: await fs.readFile(p, 'utf8') };
});

ipcMain.handle('save-file', async (_e, { path: wanted, content, suggestedName }) => {
  let target = typeof wanted === 'string' && approvedPaths.has(wanted) ? wanted : null;
  if (!target) {
    const r = await dialog.showSaveDialog(win, {
      title: 'Salvar arquivo IOD',
      defaultPath: (suggestedName || 'Sem título') + '.iod',
      filters: [{ name: 'Arquivo IOD', extensions: ['iod'] }],
    });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
    approvedPaths.add(target);
  }
  // Write to a temporary file first so a crash never leaves a half-written file.
  const tmp = target + '.tmp';
  await fs.writeFile(tmp, String(content), 'utf8');
  await fs.rename(tmp, target);
  return { path: target, name: path.basename(target) };
});

ipcMain.handle('export-file', async (_e, { data, suggestedName, ext }) => {
  const safeExt = ['png', 'jpg', 'webp', 'svg', 'pdf'].includes(ext) ? ext : 'png';
  const r = await dialog.showSaveDialog(win, {
    title: 'Exportar',
    defaultPath: (suggestedName || 'export') + '.' + safeExt,
    filters: [{ name: safeExt.toUpperCase(), extensions: [safeExt] }],
  });
  if (r.canceled || !r.filePath) return null;
  await fs.writeFile(r.filePath, Buffer.from(data));
  return { path: r.filePath, name: path.basename(r.filePath) };
});

// PDF export: the renderer sends each page as an SVG it wrote, sized in
// points; a hidden window without scripts prints them, one page per SVG.
const MAX_PDF_PAGES = 1000;
const MAX_PDF_CHARS = 300 * 1024 * 1024;
const MAX_PDF_SIDE = 14400;
ipcMain.handle('render-pdf', async (_e, args) => {
  const pages = Array.isArray(args?.pages) ? args.pages : [];
  if (!pages.length || pages.length > MAX_PDF_PAGES) throw new Error('Número de páginas inválido.');
  let total = 0;
  const side = (v) => (Number.isFinite(v) && v > 0 ? Math.min(MAX_PDF_SIDE, v) : 1);
  const body = pages
    .map((p, i) => {
      const svg = typeof p?.svg === 'string' ? p.svg : '';
      total += svg.length;
      if (!/^<svg[\s>]/.test(svg)) throw new Error('Página inválida.');
      const w = side(p.w).toFixed(3),
        h = side(p.h).toFixed(3);
      // The SVG fills its page: its own size in px becomes the page's in pt.
      const sized = svg.replace(/^<svg/, `<svg style="display:block;width:${w}pt;height:${h}pt"`);
      return { css: `@page p${i} { size: ${w}pt ${h}pt } .p${i} { page: p${i} }`, html: `<div class="pg p${i}">${sized}</div>` };
    });
  if (total > MAX_PDF_CHARS) throw new Error('As páginas passam do limite de 300 MB.');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page { margin: 0 } html, body { margin: 0 } .pg { break-after: page; overflow: hidden } .pg:last-child { break-after: auto } ${body.map((b) => b.css).join(' ')}</style></head><body>${body.map((b) => b.html).join('')}</body></html>`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'iod-pdf-'));
  const file = path.join(dir, 'pages.html');
  const view = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, partition: 'iod-pdf' } });
  try {
    await fs.writeFile(file, html, 'utf8');
    await view.loadFile(file);
    const pdf = await view.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, margins: { marginType: 'none' } });
    return pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength);
  } finally {
    view.destroy();
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

workspace.register(ipcMain, { root: path.join(app.getPath('userData'), 'workspace'), approvedPaths });

// .iod files the system opens with IOD (double click, "Open with"): from the
// command line at start, or from a second launch while IOD is running.
const launchQueue = [];
const takeIodArgs = (argv) => argv.slice(1).filter((a) => !a.startsWith('-') && a.toLowerCase().endsWith('.iod')).map((a) => path.resolve(a));
launchQueue.push(...takeIodArgs(process.argv));

// One IOD at a time: a second launch hands its files to the first.
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();
app.on('second-instance', (_e, argv) => {
  launchQueue.push(...takeIodArgs(argv));
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
  win.webContents.send('launch-files');
});

ipcMain.handle('take-launch-files', async () => {
  const out = [];
  for (const p of launchQueue.splice(0)) {
    try {
      out.push({ path: p, name: path.basename(p), content: await fs.readFile(p, 'utf8') });
      approvedPaths.add(p);
    } catch {
      out.push({ path: p, name: path.basename(p), content: null });
    }
  }
  return out;
});

app.whenReady().then(() => {
  if (!primary) return;
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
