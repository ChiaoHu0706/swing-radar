// 桌面程式給網頁的功能，只有這兩項。有 window.swingRadar 就表示是在桌面程式裡。
// 網頁會跟著網站更新，程式不會：這裡的功能只能增加，不能改名或拿掉；網頁要用之後新增的功能時，得先確認有沒有
const { contextBridge, ipcRenderer } = require('electron');

// 這個視窗載入的是哪一份畫面，寫在回應裡（main.js 的 serve）。趁網頁的程式還沒執行先回報，網頁壞掉也知道是哪一份
const mark = performance.getEntriesByType('navigation')[0]?.serverTiming[0]?.description;
if (mark) ipcRenderer.send('copy', mark);

contextBridge.exposeInMainWorld('swingRadar', {
  // 到瀏覽器登入 Google。key 是用來加密的公鑰。回傳瀏覽器帶回來的密文；沒有完成或又按了一次登入時是 null
  askBrowser: (key) => ipcRenderer.invoke('ask-browser', key),
  // 網站有沒有比這個視窗更新的一版，有變化時用 true 或 false 呼叫 listener。已經下載好了，重新載入畫面就會換上
  onNewer: (listener) => { ipcRenderer.on('newer', (_, newer) => listener(newer)); },
});
