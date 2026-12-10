const { contextBridge, ipcRenderer, webUtils } = require('electron')
const bridge = {}
for (const name of ['call', 'doc', 'coach', 'daru'])
  bridge[name] = (action, payload) => ipcRenderer.invoke('moa:' + name, action, payload)
bridge.dropDocuments = (files) =>
  ipcRenderer.invoke('moa:document-drop', 'import', {
    paths: Array.from(files).map((file) => webUtils.getPathForFile(file)),
  })
bridge.subscribe = (callback) => {
  const listener = (_, data) => callback(data)
  ipcRenderer.on('moa:change', listener)
  return () => ipcRenderer.removeListener('moa:change', listener)
}
contextBridge.exposeInMainWorld('moa', bridge)
