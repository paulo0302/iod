// IOD desktop shell: one window, native file dialogs, and the File menu.
// The renderer never gets Node access; it talks to this process only
// through the small API in preload.cjs.
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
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
        { label: 'Inserir imagem…', accelerator: 'CmdOrCtrl+Shift+K', click: () => send('image') },
        { label: 'Exportar seleção…', accelerator: 'CmdOrCtrl+Shift+E', click: () => send('export') },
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
  const safeExt = ['png', 'jpg', 'svg'].includes(ext) ? ext : 'png';
  const r = await dialog.showSaveDialog(win, {
    title: 'Exportar',
    defaultPath: (suggestedName || 'export') + '.' + safeExt,
    filters: [{ name: safeExt.toUpperCase(), extensions: [safeExt] }],
  });
  if (r.canceled || !r.filePath) return null;
  await fs.writeFile(r.filePath, Buffer.from(data));
  return { path: r.filePath, name: path.basename(r.filePath) };
});

workspace.register(ipcMain, { root: path.join(app.getPath('userData'), 'workspace'), approvedPaths });

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
