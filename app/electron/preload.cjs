// Pont minimal et typé entre l'interface (isolée) et le processus principal.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bureau', {
  call: (method, ...args) => ipcRenderer.invoke('office', method, args),
  on: (callback) => {
    const handler = (_event, name, payload) => callback(name, payload);
    ipcRenderer.on('office-event', handler);
    return () => ipcRenderer.removeListener('office-event', handler);
  },
});
