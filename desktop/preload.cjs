'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// セキュリティ維持のため、全画面切替などアプリ固有の最小APIだけをレンダラーへ公開する
contextBridge.exposeInMainWorld('arkDesktop', {
  isElectron: true,
  platform: process.platform,
  toggleFullscreen: function () {
    return ipcRenderer.invoke('ark:toggle-fullscreen');
  }
});
