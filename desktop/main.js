// 波段雷達的 Windows 桌面程式：把網站的畫面（react/ 建置的結果）裝進自己的視窗，行情直接讀網站用的資料庫。
// 這裡只管視窗、選單和 Google 登入的來回；畫面與計算都在 react/src/index.js，和網站是同一份。打包的方法在 README.md 的「Windows 桌面程式」
const { app, BrowserWindow, ipcMain, Menu, nativeTheme, net, protocol, screen, session, shell } = require('electron');
const fs = require('node:fs/promises');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { SITE, POLICY } = require('./site.json'); // 網站的網址與安全設定，打包時由 build.sh 寫入

const HOME = 'app://radar/';
const LINK = 'swing-radar'; // 瀏覽器登入完成後，用 swing-radar://login/… 回到這個程式
const WEB = path.join(__dirname, 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);

/* ---------- 網頁的檔案 ---------- */
async function serve(request) {
  const { host, pathname } = new URL(request.url);
  if (host !== 'radar') return new Response(null, { status: 404 });
  // 登入元件的設定由 Firebase Hosting 提供，不在建置的檔案裡
  if (pathname === '/__/firebase/init.json') return net.fetch(SITE + pathname);
  const file = path.join(WEB, pathname === '/' ? 'index.html' : decodeURIComponent(pathname));
  if (!file.startsWith(WEB + path.sep)) return new Response(null, { status: 404 });
  try {
    return new Response(await fs.readFile(file), { headers: { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Security-Policy': POLICY, 'X-Content-Type-Options': 'nosniff' } });
  } catch {
    return new Response(null, { status: 404 });
  }
}

/* ---------- 視窗 ---------- */
const placeFile = () => path.join(app.getPath('userData'), 'window.json');
// 上次關閉時的位置與大小
const readPlace = () => {
  try {
    const { x, y, width, height, maximized } = JSON.parse(readFileSync(placeFile(), 'utf8'));
    return [x, y, width, height].every(Number.isInteger) ? { x, y, width, height, maximized: !!maximized } : {};
  } catch {
    return {};
  }
};
// 換過螢幕，或第二個視窗往右下錯開時，整個視窗仍要留在畫面裡
const fit = (place) => {
  const { workArea: a } = screen.getDisplayMatching(place);
  const width = Math.min(place.width, a.width);
  const height = Math.min(place.height, a.height);
  return { width, height, x: Math.max(a.x, Math.min(place.x, a.x + a.width - width)), y: Math.max(a.y, Math.min(place.y, a.y + a.height - height)) };
};
const keepPlace = (win) => {
  try {
    mkdirSync(app.getPath('userData'), { recursive: true });
    writeFileSync(placeFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
  } catch { /* 存不下來就用預設的大小 */ }
};
const openOutside = (url) => { if (url.startsWith('https://')) shell.openExternal(url).catch(() => {}); };

function openWindow(url = HOME, from) {
  const { maximized, ...kept } = readPlace();
  const place = { width: 1280, height: 860, ...kept };
  if (from) [place.x, place.y] = from.getPosition().map((v) => v + 32);
  const win = new BrowserWindow({
    ...(place.x == null ? place : fit(place)), minWidth: 480, minHeight: 560,
    show: false, title: '波段雷達 Swing Radar', icon: path.join(__dirname, 'icon.png'), backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#f5f5f5',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  const page = win.webContents;
  win.once('ready-to-show', () => { if (maximized && !from) win.maximize(); win.show(); });
  win.on('close', () => keepPlace(win));
  // 滑鼠側邊的上一頁、下一頁
  win.on('app-command', (_, command) => {
    if (command === 'browser-backward') page.navigationHistory.goBack();
    if (command === 'browser-forward') page.navigationHistory.goForward();
  });
  // 程式裡的連結（例如個股的整頁）另開視窗，其他網站交給瀏覽器
  page.setWindowOpenHandler(({ url: to }) => {
    if (to.startsWith(HOME)) openWindow(to, win);
    else openOutside(to);
    return { action: 'deny' };
  });
  page.on('will-navigate', (e) => {
    if (e.url.startsWith(HOME)) return;
    e.preventDefault();
    openOutside(e.url);
  });
  page.on('context-menu', (_, { isEditable, selectionText, linkURL, editFlags }) => {
    const items = [
      ...(linkURL.startsWith(HOME) ? [{ label: '在新視窗開啟', click: () => openWindow(linkURL, win) }] : []),
      ...(linkURL.startsWith('https://') ? [{ label: '在瀏覽器開啟', click: () => openOutside(linkURL) }] : []),
      ...(isEditable ? [{ role: 'cut', label: '剪下', enabled: editFlags.canCut }] : []),
      ...(isEditable || selectionText ? [{ role: 'copy', label: '複製', enabled: editFlags.canCopy }] : []),
      ...(isEditable ? [{ role: 'paste', label: '貼上', enabled: editFlags.canPaste }, { role: 'selectAll', label: '全選' }] : []),
    ];
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  page.on('render-process-gone', (_, { reason }) => { if (reason !== 'clean-exit' && !win.isDestroyed()) page.reload(); });
  win.loadURL(url);
  return win;
}
// 回到最後用過的視窗，登入時就是按下登入的那一個
let latest = null;
const showWindow = () => {
  const win = (latest?.isDestroyed() === false && latest) || BrowserWindow.getAllWindows()[0] || openWindow();
  if (win.isMinimized()) win.restore();
  win.focus();
};

const go = (step) => (_, win) => win?.webContents.navigationHistory[step]();
const menu = () => Menu.buildFromTemplate([
  { label: '檔案(&F)', submenu: [
    { label: '開新視窗', accelerator: 'Ctrl+N', click: (_, win) => openWindow(HOME, win) },
    { role: 'close', label: '關閉視窗', accelerator: 'Ctrl+W' },
    { type: 'separator' },
    { role: 'quit', label: '結束' },
  ] },
  { label: '編輯(&E)', submenu: [
    { role: 'undo', label: '復原' }, { role: 'redo', label: '重做' }, { type: 'separator' },
    { role: 'cut', label: '剪下' }, { role: 'copy', label: '複製' }, { role: 'paste', label: '貼上' }, { role: 'selectAll', label: '全選' },
  ] },
  { label: '檢視(&V)', submenu: [
    { label: '上一頁', accelerator: 'Alt+Left', click: go('goBack') },
    { label: '下一頁', accelerator: 'Alt+Right', click: go('goForward') },
    { role: 'reload', label: '重新載入', accelerator: 'F5' },
    { type: 'separator' },
    { role: 'zoomIn', label: '放大', accelerator: 'Ctrl+=' }, { role: 'zoomOut', label: '縮小' }, { role: 'resetZoom', label: '實際大小' },
    { type: 'separator' },
    { role: 'togglefullscreen', label: '全螢幕' },
  ] },
  { label: '說明(&H)', submenu: [
    { label: '用瀏覽器開啟網站', click: () => openOutside(`${SITE}/`) },
    { role: 'about', label: '關於波段雷達' },
  ] },
]);

/* ---------- Google 登入：在瀏覽器登入，再回到這裡 ---------- */
// 一次只等一個答案。key 是畫面當場產生的公鑰，瀏覽器用它加密，所以這裡拿到的也是密文
let answer = null;
const settle = (value) => { answer?.(value); answer = null; };
const askBrowser = (event, key) => {
  if (!event.senderFrame?.url.startsWith(HOME) || !/^[\w-]{87}$/.test(key)) return null;
  settle(null);
  return new Promise((done) => {
    answer = done;
    shell.openExternal(`${SITE}/#app-login/${key}`).catch(() => { if (answer === done) settle(null); });
  });
};
const takeLink = (args) => {
  const sealed = args.map((a) => a.match(/^swing-radar:\/\/login\/([\w-]{100,4000})\/?$/)?.[1]).find(Boolean);
  if (sealed) settle(sealed);
};

/* ---------- 開始 ---------- */
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', (_, args) => {
    takeLink(args);
    showWindow();
  });
  app.on('browser-window-focus', (_, win) => { latest = win; });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    app.setAppUserModelId('swing-radar.desktop'); // 和 package.json 的 appId 相同，工作列才會併在同一個圖示
    if (app.isPackaged) app.setAsDefaultProtocolClient(LINK, process.execPath, ['--']);
    protocol.handle('app', serve);
    // 網頁只需要寫入剪貼簿
    const allowed = (permission) => permission === 'clipboard-sanitized-write';
    session.defaultSession.setPermissionRequestHandler((_page, permission, done) => done(allowed(permission)));
    session.defaultSession.setPermissionCheckHandler((_page, permission) => allowed(permission));
    ipcMain.handle('ask-browser', askBrowser);
    Menu.setApplicationMenu(menu());
    openWindow();
  });
} else app.quit();
