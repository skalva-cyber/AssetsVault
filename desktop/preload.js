// Gives the page one thing: this computer's device key, used to encrypt the family vault kept on the laptop.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('avDesktop', {
  deviceKey: () => ipcRenderer.invoke('av:device-key'),
});
