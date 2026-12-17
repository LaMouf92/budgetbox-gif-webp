const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('api', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setCompression: (value) => ipcRenderer.invoke('settings:compression', value),
  setTheme: (theme) => ipcRenderer.invoke('settings:theme', theme),
  scanDropped: (files) => ipcRenderer.invoke('gifs:scan', files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)),
  pickGifs: (kind) => ipcRenderer.invoke('gifs:pick', kind),
  pickDestination: () => ipcRenderer.invoke('destination:pick'),
  openDestination: () => ipcRenderer.invoke('destination:open'),
  check: (files) => ipcRenderer.invoke('batch:check', files),
  start: (files, replace) => ipcRenderer.invoke('batch:start', files, replace),
  cancel: () => ipcRenderer.invoke('batch:cancel'),
  onUpdate: (listener) => ipcRenderer.on('batch:update', (_event, update) => listener(update))
})
