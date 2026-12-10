// The only bridge between the IOD renderer and the desktop shell.
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('iod', {
  openFile: call('open-file'),
  saveFile: call('save-file'),
  exportFile: call('export-file'),
  renderPdf: call('render-pdf'),
  setDirty: (value) => ipcRenderer.send('set-dirty', !!value),
  /** Files the system opened with IOD: those waiting now, then each later batch. */
  onLaunchFiles: (cb) => {
    const take = () => ipcRenderer.invoke('take-launch-files').then((files) => files.length && cb(files));
    ipcRenderer.on('launch-files', take);
    take();
    return () => ipcRenderer.off('launch-files', take);
  },
  onMenu: (cb) => {
    const handler = (_e, cmd) => cb(cmd);
    ipcRenderer.on('menu', handler);
    return () => ipcRenderer.off('menu', handler);
  },
  ws: {
    recents: call('ws:recents'),
    touchRecent: call('ws:touch-recent'),
    forget: call('ws:forget'),
    readDraft: call('ws:read-draft'),
    writeDraft: call('ws:write-draft'),
    openRecentFile: call('ws:open-recent'),
    versions: call('ws:versions'),
    readVersion: call('ws:read-version'),
    addVersion: call('ws:add-version'),
    libraries: call('ws:libraries'),
    readLibrary: call('ws:read-library'),
    publishLibrary: call('ws:publish-library'),
    unpublishLibrary: call('ws:unpublish-library'),
  },
});
