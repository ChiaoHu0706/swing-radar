// 波段雷達的 Windows 桌面程式：在自己的視窗裡顯示網站的最新畫面，行情直接讀網站用的資料庫。
// 這裡只管視窗、選單、換上網站的新版，和 Google 登入的來回；畫面與計算都在 react/src/index.js，和網站是同一份。打包的方法在 README.md 的「打包桌面程式」
const { app, BrowserWindow, ipcMain, Menu, nativeTheme, net, protocol, screen, session, shell } = require('electron');
const { createHash } = require('node:crypto');
const { mkdirSync, readFileSync, renameSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { deserialize, serialize } = require('node:v8');
const { SITE, POLICY } = require('./site.json'); // 網站的網址，以及打包當時的安全設定，由 build.sh 寫入

const HOME = 'app://radar/';
const LINK = 'swing-radar'; // 瀏覽器登入完成後，用 swing-radar://login/… 回到這個程式
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);

/* ---------- 網頁：跟著網站的最新版 ---------- */
// 每次載入畫面都先問網站，有新版就下載來換上。連不上或等太久時用手上的那一份，最初是安裝檔裡的。
// 一份是首頁加上它一開始要載入的程式與樣式，全部拿到才算數，新的首頁才不會配到舊的程式
const PATIENCE = 3000; // 每問一次，載入畫面最多等它多久
const EVERY = 10 * 60 * 1000; // 開著的時候多久問一次
let good; // 確定打得開的一份
let fresh = null; // 剛下載，還不確定打不打得開的一份
let refused = null; // 打不開的是哪一版，這次開著的時候不再試
let back = false; // 剛退回上一份：接下來那次載入不問網站，才不會又換成打不開的
const files = {}; // 交給過視窗的程式與樣式。檔名跟著內容變，不會互相蓋掉
const shows = new WeakMap(); // 每個視窗顯示的是哪一份、看到什麼，以及確定打得開了沒有（check）
const newest = () => fresh ?? good;

const fromPack = (name) => ({ type: TYPES[path.extname(name)], policy: POLICY, body: readFileSync(path.join(__dirname, 'web', name)) });
const fromSite = async (name) => {
  const res = await net.fetch(SITE + name, { cache: 'no-cache', redirect: 'error', signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`${name} ${res.status}`);
  return { type: res.headers.get('content-type'), policy: res.headers.get('content-security-policy') ?? POLICY, body: Buffer.from(await res.arrayBuffer()) };
};
const markOf = ({ policy, body }) => createHash('sha256').update(policy).update(body).digest('hex'); // 由首頁的內容算出來，用來認出是哪一版
const gather = async (home, get) => {
  const names = [...home.body.toString().matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css))"/g)].map(([, name]) => name);
  const parts = await Promise.all(names.map(async (name) => [name, await get(name)]));
  return { mark: markOf(home), home, parts: Object.fromEntries(parts) };
};
let pack = null; // 安裝檔裡的那一份，只讀一次
const packed = () => { pack ??= gather(fromPack('/index.html'), fromPack); return pack; };

// 打得開的那一份存在電腦上，下次連不上網站時用。換過安裝檔就不再用它，從安裝檔裡的開始
const keptFile = () => path.join(app.getPath('userData'), 'page');
const readKept = () => {
  try {
    const kept = deserialize(readFileSync(keptFile()));
    return kept.version === app.getVersion() ? kept.good : null;
  } catch {
    return null;
  }
};
const keep = () => {
  try {
    writeFileSync(`${keptFile()}.new`, serialize({ version: app.getVersion(), good }), { flush: true });
    renameSync(`${keptFile()}.new`, keptFile()); // 寫完才換上，中途斷電也不會只剩一半
  } catch { /* 存不下來，下次開啟再下載 */ }
};

// 手上最新的一份換了，就告訴每個視窗它顯示的是不是舊的。還沒看完或正要重新載入的不用，看完會自己比對
const tell = () => {
  for (const { webContents: page } of BrowserWindow.getAllWindows()) {
    const mine = shows.get(page);
    if (mine?.done && !page.isWaitingForResponse()) page.send('newer', mine.mark !== newest().mark);
  }
};
async function ask() {
  const home = await fromSite('/');
  if (!home.body.includes('id="root"')) return; // 公司網路的封鎖頁或登入頁，會代替網站回答
  const mark = markOf(home);
  if ([newest().mark, refused].includes(mark)) return;
  fresh = mark === good.mark ? null : await gather(home, fromSite); // 網站換回原來的那一版時，不用再下載
  tell();
}
let asking = null; // 一次只問一個
const renew = () => {
  asking ??= { answer: ask().catch(() => {}).finally(() => { asking = null; }), enough: wait(PATIENCE) };
  return Promise.race([asking.answer, asking.enough]);
};

const reply = ({ type, policy, body }, more) => new Response(body, { headers: { 'Content-Type': type, 'Content-Security-Policy': policy, 'X-Content-Type-Options': 'nosniff', ...more } });
async function serve(request) {
  const { host, pathname } = new URL(request.url);
  if (host !== 'radar') return new Response(null, { status: 404 });
  if (files[pathname]) return reply(files[pathname]);
  if (pathname !== '/') return net.fetch(SITE + pathname, { redirect: 'error' }); // 其他的由網站提供，例如登入元件的設定
  if (!back) await renew();
  back = false;
  const { home, parts, mark } = newest();
  Object.assign(files, parts); // 接著又有新版的話，這個視窗仍然載入得完
  return reply(home, { 'Server-Timing': `copy;desc=${mark}` });
}

// 打不開的那一份不再用：退回上一份，再不行就用安裝檔裡的。不換的時候是 false
const giveUp = async (mark) => {
  const last = await packed();
  if (mark === newest().mark) { // 不是的話，已經有別的一份可以換
    const fine = (its) => its?.mark === mark && (its.seen === 2 || (its.seen === 1 && !its.done));
    if (BrowserWindow.getAllWindows().some((win) => fine(shows.get(win.webContents)))) return false; // 別的視窗看得到行情，就不是這一份的問題。還在等行情的，等它看完再說
    if (fresh) [refused, fresh] = [mark, null];
    else if (good !== last) { good = last; keep(); } // 比的是哪一份，不是哪一版：同一版也可能只有留著的那一份壞了
    else {
      refused = null; // 每一份都打不開，剛才不行的那一版，下次問網站時再試一次
      return false;
    }
    tell();
  }
  back = true;
  return true;
};

// 看一次畫面：0 是一片空白，1 是有字但還沒有行情，2 是行情也出來了，這時才有頁尾。30 秒都不回答是 null
const LOOK = "['#root', '#root footer'].filter((place) => document.querySelector(place)?.innerText.trim()).length";
const look = async (page) => {
  let seen = null;
  page.mainFrame.executeJavaScript(LOOK).catch(() => {}).then((answer) => { seen = answer; });
  for (let i = 0; i < 120 && seen === null; i += 1) await wait(250); // 一格一格數，電腦睡著的時間才不會算進去
  return seen;
};
// 視窗一開始載入，就從 Server-Timing 讀出自己是哪一份，回報到這裡（preload.js）。
// 同一個樣子連續看到 20 次才算數，大約 5 秒，行情進來才壞掉的也看得到。還在等行情的話，最多看 120 次。
// 算的是看了幾次，不是過了多久：電腦很忙時每看一次也會跟著變慢，不會把慢當成打不開
async function check(page, mark) {
  const mine = { mark, seen: 1 }; // 還沒看就當作在等行情
  shows.set(page, mine);
  for (let times = 0; !mine.done;) {
    const now = await look(page);
    if (page.isDestroyed() || shows.get(page) !== mine) return; // 視窗關了、當掉了，或又重新載入
    times = now === mine.seen ? times + 1 : 1;
    mine.seen = now;
    if (now !== null && times < (now === 1 ? 120 : 20)) continue;
    if (now) mine.done = Date.now();
    else if (await giveUp(mark)) {
      shows.delete(page);
      if (now === null) page.forcefullyCrashRenderer(); // 沒有反應時重新載入也沒用，先結束它，再由 render-process-gone 重新載入
      else page.reloadIgnoringCache(); // 壞掉的那一份，檔名可能和要換上的相同
      return;
    } else times = 0; // 不換就繼續看：它可能自己好起來，網站也可能有新版
  }
  if (mark === fresh?.mark) { // 留下來給下次用
    good = fresh;
    fresh = null;
    keep();
  }
  page.send('newer', mark !== newest().mark);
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
  page.ipc.on('copy', (_, mark) => check(page, mark));
  let crashes = 0; // 連續當掉幾次了
  page.on('render-process-gone', async (_, { reason }) => {
    if (reason === 'clean-exit') return;
    const mine = shows.get(page);
    shows.delete(page);
    if (mine?.done && Date.now() - mine.done > EVERY) crashes = 0; // 已經好好用了一陣子，從頭算起
    else if (mine && !mine.done && crashes) await giveUp(mine.mark); // 還沒看完就當掉。第一次可能是電腦的問題，連續第二次就不再用這一份
    await wait(1000 * crashes ** 2); // 有些電腦上每次都會當掉。等 1 秒、4 秒、9 秒，越來越久，才不會一直下載資料，把免費額度用完
    crashes += 1;
    if (!page.isDestroyed() && (page.isCrashed() || !shows.has(page))) page.reload(); // 等的時候按了 F5，已經打開的就不用
  });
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
  app.whenReady().then(async () => {
    app.setAppUserModelId('swing-radar.desktop'); // 和 package.json 的 appId 相同，工作列才會併在同一個圖示
    if (app.isPackaged) app.setAsDefaultProtocolClient(LINK, process.execPath, ['--']);
    good = readKept() ?? await packed();
    protocol.handle('app', serve);
    // 網頁只需要寫入剪貼簿
    const allowed = (permission) => permission === 'clipboard-sanitized-write';
    session.defaultSession.setPermissionRequestHandler((_page, permission, done) => done(allowed(permission)));
    session.defaultSession.setPermissionCheckHandler((_page, permission) => allowed(permission));
    ipcMain.handle('ask-browser', askBrowser);
    Menu.setApplicationMenu(menu());
    renew(); // 開視窗的同時就先問，少等一點
    openWindow();
    setInterval(renew, EVERY);
  });
} else app.quit();
