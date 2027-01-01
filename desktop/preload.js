// 桌面程式給網頁的唯一一項功能：到瀏覽器登入 Google。有 window.swingRadar 就表示是在桌面程式裡
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('swingRadar', {
  // key 是用來加密的公鑰。回傳瀏覽器帶回來的密文；沒有完成或又按了一次登入時是 null
  askBrowser: (key) => ipcRenderer.invoke('ask-browser', key),
});
