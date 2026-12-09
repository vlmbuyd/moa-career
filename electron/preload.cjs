const { contextBridge, ipcRenderer } = require('electron')
const bridge = {}
for (const name of ['call', 'doc', 'coach', 'daru'])
  bridge[name] = (action, payload) => ipcRenderer.invoke('moa:' + name, action, payload)
bridge.subscribe = (callback) => {
  const listener = (_, data) => callback(data)
  ipcRenderer.on('moa:change', listener)
  return () => ipcRenderer.removeListener('moa:change', listener)
}
contextBridge.exposeInMainWorld('moa', bridge)
