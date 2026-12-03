const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mogeDesktop', {
  isDesktop: true,
  exportPdf: (suggestedName) => ipcRenderer.invoke('export-pdf', suggestedName),
});
