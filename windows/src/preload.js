'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Whitelist IPC sempit untuk renderer. Tidak ada akses Node di renderer.
contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('get-state'),
  selectAccount: (accountId) => ipcRenderer.invoke('select-account', accountId),
  openAccount: (accountId) => ipcRenderer.invoke('open-account', accountId),
  saveProxy: (accountId, line, protocol) => ipcRenderer.invoke('save-proxy', accountId, line, protocol),
  removeProxy: (accountId) => ipcRenderer.invoke('remove-proxy', accountId),
  testProxy: (accountId) => ipcRenderer.invoke('test-proxy', accountId),
  addAccount: (name, color) => ipcRenderer.invoke('add-account', name, color),
  editNickname: (accountId, name) => ipcRenderer.invoke('edit-nickname', accountId, name),
  deleteAccount: (accountId) => ipcRenderer.invoke('delete-account', accountId),
  resetBudget: () => ipcRenderer.invoke('reset-budget'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  nav: (action) => ipcRenderer.invoke('nav', action),
  navigate: (url) => ipcRenderer.invoke('navigate', url),
  sendContentBounds: (bounds) => ipcRenderer.send('content-bounds', bounds),
  setViewVisible: (visible) => ipcRenderer.send('view-visible', visible),
  onState: (callback) => {
    ipcRenderer.on('state', (event, state) => callback(state));
  },
});
