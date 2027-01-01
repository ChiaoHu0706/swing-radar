// 檢查桌面程式：用 Electron 執行真正的 main.js 與建置好的網頁，網路全部用模擬的（行情、登入元件、帳號裡的清單、網站），不會碰到真的資料庫。
// 執行：GCLOUD_PROJECT=demo-radar bash desktop/build.sh --stage，再到它印出的資料夾執行 node_modules/electron/dist/electron.exe test.js
const electron = require('electron');
const { app, BrowserWindow, screen, session } = electron;
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { SITE, POLICY } = require('./site.json');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'swing-radar-test-'));
app.setPath('userData', home);
fs.writeFileSync(path.join(home, 'window.json'), JSON.stringify({ x: 9000, y: 9000, width: 900, height: 700, maximized: false })); // 上次的螢幕已經不在了
const opened = [];
electron.shell.openExternal = async (url) => { opened.push(url); };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let bad = 0;
let done = false;
const check = (what, ok, more = '') => {
  if (!ok) bad += 1;
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}${ok || more === '' ? '' : `：${JSON.stringify(more)}`}`);
};
const until = async (what, test, ms = 15000) => {
  const end = Date.now() + ms;
  let got;
  while (Date.now() < end) {
    got = await test();
    if (got) break;
    await wait(50);
  }
  check(what, !!got, got ?? '沒有等到');
  return got;
};

/* ---------- 模擬的網路 ---------- */
const days = Array.from({ length: 200 }, (_, i) => Number(new Date(Date.UTC(2026, 5, 15 + i)).toISOString().slice(0, 10).replaceAll('-', '')));
const row = (symbol, name, i, more) => {
  const c = days.map((_, n) => Number((100 + i * 10 + n * (0.1 + i * 0.05) + Math.sin(n / 5 + i) * 3).toFixed(2)));
  return { symbol, name, board: 'twse', weight: 1 + i, sector: `族群 ${i % 3}`, sub: '', themes: '', group: '', ...more, d: days, o: c, h: c.map((v) => v + 1), l: c.map((v) => v - 1), c, v: c.map((v) => Math.round(v * 1000)) };
};
const market = (bench) => [row(bench, '大盤', 0, { board: 'index', bench: true }), ...Array.from({ length: 12 }, (_, i) => row(String(1101 + i), `模擬 ${i}`, i))];
const SETS = { tw: market('^TWII'), us: market('^GSPC'), crypto: [row('BTC', 'Bitcoin', 0, { board: 'crypto', bench: true }), row('ETH', 'Ethereum', 1, { board: 'crypto' })], ratings: [], macro: [] };
const documents = Object.entries(SETS).map(([name, rows]) => ({ document: { fields: { market: { stringValue: name }, i: { integerValue: '0' }, n: { integerValue: '1' }, sha: { stringValue: 'x' }, gz: { bytesValue: zlib.gzipSync(JSON.stringify({ rows })).toString('base64') } } } }));
const SDK = `
let tell = () => {};
const auth = { currentUser: null };
export const initializeApp = (config) => config;
export const [browserLocalPersistence, browserSessionPersistence, inMemoryPersistence, browserPopupRedirectResolver] = [{}, {}, {}, {}];
export const initializeAuth = (app, { persistence }) => (app.projectId ? persistence === inMemoryPersistence ? { memory: true } : auth : null);
export class GoogleAuthProvider { setCustomParameters() {} static credentialFromResult(x) { return x; } static credential(id, accessToken) { return { id, accessToken }; } }
export const onAuthStateChanged = (_, onUser) => { tell = onUser; setTimeout(() => onUser(auth.currentUser)); return () => {}; };
export const signInWithPopup = async (by) => { if (!by.memory) throw Object.assign(new Error('popup'), { code: 'auth/popup-blocked' }); return { accessToken: 'ya29.test_token-1' }; };
export const signInWithCredential = async (_, { id, accessToken }) => { if (globalThis.slow) await new Promise((r) => { globalThis.finish = r; }); if (id !== null || accessToken !== 'ya29.test_token-1') throw Object.assign(new Error('token'), { code: 'auth/wrong-token' }); auth.currentUser = { uid: 'u1', email: 'someone@example.com', getIdToken: async () => 'id-token' }; tell(auth.currentUser); };
export const signOut = async () => { auth.currentUser = null; tell(null); };
export const deleteUser = signOut;`;
const account = { watch: null, extras: null, token: null }; // 帳號裡的兩份文件：自選股，以及自訂條件與股數
const partOf = (place) => place.split('/').at(-2);
const strange = [];
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
async function network(request) {
  const { origin, pathname } = new URL(request.url);
  if (request.method === 'OPTIONS') return json({});
  if (origin === 'https://firestore.googleapis.com') {
    if (pathname.endsWith(':runQuery')) return json(documents);
    account.token = request.headers.get('authorization');
    if (pathname.endsWith(':commit')) {
      const { name, fields } = JSON.parse(await request.text()).writes[0].update;
      account[partOf(name)] = fields.list.stringValue;
      return json({});
    }
    const kept = account[partOf(pathname)];
    return kept == null ? json({ error: { status: 'NOT_FOUND' } }, 404) : json({ fields: { list: { stringValue: kept } }, updateTime: 't' });
  }
  if (origin === 'https://www.gstatic.com') return new Response(SDK, { headers: { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' } });
  if (origin === 'https://data-api.binance.vision') return json([{ symbol: 'BTCUSDT', openPrice: '100', lastPrice: '110', closeTime: Date.now() }]);
  if (origin === SITE) {
    if (pathname === '/__/firebase/init.json') return json({ projectId: 'demo' });
    const file = path.join(__dirname, 'web', pathname === '/' ? 'index.html' : pathname);
    return new Response(fs.readFileSync(file), { headers: { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8', 'Content-Security-Policy': POLICY } });
  }
  strange.push(request.url);
  return json({}, 404);
}

/* ---------- 檢查 ---------- */
const errors = [];
app.on('web-contents-created', (_, page) => page.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); }));
app.whenReady().then(async () => {
  session.defaultSession.protocol.handle('https', network);
  const win = await until('開啟視窗', () => BrowserWindow.getAllWindows()[0]);
  const run = (code, page = win.webContents) => page.executeJavaScript(`(async () => { const press = (text, all = 'button, a') => { const x = [...document.querySelectorAll(all)].find((e) => e.textContent.replaceAll(' ', '').includes(text.replaceAll(' ', ''))); x?.click(); return !!x; }; ${code} })()`, true);
  const text = (page) => run('return document.body.innerText', page);
  await until('讀到行情並算出分數', async () => (await text()).includes('波段候選'));
  const inside = (w) => { const b = w.getBounds(); const { workArea: a } = screen.getDisplayMatching(b); return b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width + 1 && b.y + b.height <= a.y + a.height + 1; };
  check('換過螢幕，視窗仍在畫面裡', inside(win) && Math.abs(win.getBounds().width - 900) < 3, win.getBounds());
  check('視窗標題', win.getTitle() === '波段雷達 Swing Radar', win.getTitle());
  await until('視窗顯示出來', () => win.isVisible());
  await until('加密貨幣現價', () => run("const x = document.querySelectorAll('.markets button')[2].innerText; return x.includes('110') && x.includes('現價')"));
  for (const tab of ['自選股', '族群權值', '每日覆盤', '成績與回測', '波段選股']) {
    await run(`press('${tab}', '[role=tab]')`);
    await wait(200);
    check(`「${tab}」打得開`, await run(`return document.querySelector('[role=tab][aria-selected=true]').textContent.includes('${tab}') && document.querySelector('[role=tabpanel]').innerText.length > 30`));
  }

  /* 整頁、上一頁與另開視窗 */
  await run(`press('加權指數') || press('台股', '.markets button'); [...document.querySelectorAll('[role=switch], .ant-segmented-item, button')].find((x) => x.textContent === '全部個股')?.click()`);
  await run("window.location.hash = '#stock/tw/1105'");
  await until('個股整頁', async () => (await text()).includes('模擬 4 1105'));
  win.webContents.navigationHistory.goBack();
  await until('上一頁回到清單', async () => !(await text()).includes('模擬 4 1105') && (await text()).includes('波段候選'));
  const area = screen.getPrimaryDisplay().workArea;
  win.setBounds({ x: area.x + area.width - 900, y: area.y + area.height - 700, width: 900, height: 700 });
  await run("window.open('app://radar/#stock/us/1106')");
  const second = await until('程式裡的連結另開視窗', () => BrowserWindow.getAllWindows().find((w) => w !== win));
  await until('新視窗是那一檔的整頁', async () => (await text(second.webContents)).includes('模擬 5 1106'));
  check('第二個視窗也在畫面裡', inside(second), second.getBounds());
  second.close();
  await run("window.open('https://example.com/a', '_blank', 'noopener'); window.open('http://example.com/b'); window.open('file:///C:/Windows/win.ini'); window.location.href = 'https://example.com/c'");
  await until('其他網站交給瀏覽器', () => opened.length === 2);
  await run("window.location.href = 'file:///C:/Windows/win.ini'").catch(() => {});
  await wait(300);
  check('只交出 https 的網址，程式停在原來的畫面', opened.join() === 'https://example.com/a,https://example.com/c' && win.webContents.getURL().startsWith('app://radar/'), [opened, win.webContents.getURL()]);
  check('沒有多開視窗', BrowserWindow.getAllWindows().length === 1);

  /* 權限 */
  const closed = await run(`
    const status = async (url) => (await fetch(url).catch(() => ({ status: 'blocked' }))).status;
    return { files: await Promise.all(['/../main.js', '/%2e%2e/main.js', '/..%5cmain.js', '/%2e%2e%2fsite.json', '/none.js'].map(status)), other: await status('https://example.com/'), host: await status('app://other/index.html'),
      bridge: Object.keys(window.swingRadar).join(), node: [typeof require, typeof process, typeof module].join(), script: (() => { try { return new Function('return 1')(); } catch { return 'blocked'; } })(),
      clipboard: (await navigator.permissions.query({ name: 'clipboard-write' })).state, asks: await Notification.requestPermission(), place: (await navigator.permissions.query({ name: 'geolocation' })).state }`);
  check('讀不到網頁以外的檔案', closed.files.every((x) => x === 404 || x === 'blocked'), closed.files);
  check('安全設定和網站相同，擋下其他網址與動態程式', closed.other === 'blocked' && closed.host === 'blocked' && closed.script === 'blocked', closed);
  check('網頁拿不到電腦的功能', closed.bridge === 'askBrowser' && closed.node === 'undefined,undefined,undefined', closed);
  check('只允許寫入剪貼簿', closed.clipboard === 'granted' && closed.asks === 'denied' && closed.place === 'denied', closed);
  if (process.env.CI) { // 在自己的電腦上不動剪貼簿
    await run("await navigator.clipboard.writeText('測試'); return true");
    await until('真的寫得進剪貼簿', async () => (await electron.clipboard.readText()) === '測試'); // Windows 稍後才更新，馬上讀會讀到舊的內容
  }
  errors.length = 0; // 上面故意做了會被擋下的事

  /* Google 登入 */
  await run("localStorage.setItem('sw-watch', JSON.stringify([{ market: 'tw', symbol: '1103', name: '模擬 2', at: 20261231, price: 120, atr: 2, cost: null }])); localStorage.setItem('sw-shares', JSON.stringify({ 'tw:1103': 3000 })); window.location.reload()").catch(() => {});
  await wait(500);
  await until('重新載入後還在', async () => (await text()).includes('波段候選'));
  await run("press('自選股', '[role=tab]')");
  await until('可以按登入', () => run("const x = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('用 Google 登入同步')); return !!x && !x.classList.contains('ant-btn-loading')"));
  opened.length = 0;
  await run("press('用 Google 登入同步')");
  await until('打開瀏覽器的登入頁', () => opened[0]?.startsWith(`${SITE}/#app-login/`));
  await until('可以重新打開登入頁', async () => (await text()).includes('重新打開登入頁') && (await text()).includes('已經在瀏覽器打開登入頁'));
  await run("press('重新打開登入頁')");
  await until('再打開一次，兩個分頁都能用', () => opened[1] === opened[0]);
  await wait(300);
  check('前一次取消後，仍在等最後一次', (await text()).includes('重新打開登入頁') && !(await text()).includes('沒有成功'));
  const signInAt = async (url) => {
    const browser = new BrowserWindow({ show: false });
    let link = null;
    browser.webContents.on('will-navigate', (e) => { e.preventDefault(); link = e.url; });
    await browser.loadURL(url);
    await until('登入頁準備好了', () => run("const x = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('用 Google 登入')); return !!x && !x.classList.contains('ant-btn-loading')", browser.webContents));
    check('登入頁不載入行情，也不動網站的自選股', !(await text(browser.webContents)).includes('波段候選') && (await run('return localStorage.length', browser.webContents)) === 0);
    await run("press('用 Google 登入')", browser.webContents);
    await until('登入後回到程式', () => link);
    check('也可以自己按「回到波段雷達」', await run(`return [...document.querySelectorAll('a')].some((a) => a.href === ${JSON.stringify(link)})`, browser.webContents));
    browser.destroy();
    return link;
  };
  const used = opened[1].split('/').pop();
  const link = await signInAt(opened[1]);
  check('帶回來的是密文', /^swing-radar:\/\/login\/[\w-]{100,}$/.test(link) && !link.includes('ya29') && !Buffer.from(link.split('/').pop(), 'base64url').toString('latin1').includes('ya29'), link);
  const arrive = (url) => app.emit('second-instance', {}, ['SwingRadar.exe', '--', url]);
  arrive('swing-radar://login/short');
  arrive('swing-radar://other/' + 'A'.repeat(200));
  await wait(200);
  check('看不懂的連結不理會', (await text()).includes('重新打開登入頁'));
  arrive(link);
  await until('登入完成', async () => (await text()).includes('someone@example.com'));
  await until('裝置上的自選股併進帳號', () => account.watch?.includes('1103') && account.token === 'Bearer id-token');
  await until('股數也併進帳號', () => JSON.parse(account.extras ?? '{}').shares?.['tw:1103'] === 3000 && !account.watch.includes('3000'));
  arrive(link);
  await wait(200);
  check('同一個連結不能用第二次', (await text()).includes('someone@example.com'));

  /* 被竄改的密文 */
  await run("press('登出')");
  await until('登出', async () => (await text()).includes('已登出'));
  opened.length = 0;
  await run("press('用 Google 登入同步')");
  await until('再登入一次', () => opened.length === 1);
  arrive(link);
  check('每次登入換一組金鑰', !opened[0].endsWith(used));
  await until('之前的登入頁不能再用', async () => (await text()).includes('那是之前打開的登入頁'));
  check('沒有登入', !(await text()).includes('someone@example.com'));

  /* 登入快完成時又按了一次 */
  opened.length = 0;
  await run("press('用 Google 登入同步')");
  await until('失敗後可以再登入', () => opened.length === 1);
  const last = await signInAt(opened[0]);
  await run('window.slow = true');
  arrive(last);
  await until('正在完成登入', () => run('return !!window.finish'));
  await run("press('重新打開登入頁')");
  await run('window.finish()');
  await until('仍然登入成功', async () => (await text()).includes('someone@example.com'));
  await run("press('登出')");
  await until('登出後不會停在等待登入', async () => (await text()).includes('用 Google 登入同步') && !(await text()).includes('重新打開登入頁'), 3000);
  check('沒有連到其他網址', !strange.length, strange);
  check('畫面沒有錯誤', !errors.length, errors);

  /* 視窗的位置 */
  new BrowserWindow({ show: false }); // 全部關掉的話，程式會跟著結束
  const kept = { x: area.x + 60, y: area.y + 40, width: 820, height: 640 }; // 和一開始放的不同
  win.setBounds(kept);
  win.close();
  await wait(300);
  const place = JSON.parse(fs.readFileSync(path.join(home, 'window.json'), 'utf8'));
  check('記得視窗的大小與位置', Object.keys(kept).every((k) => Math.abs(place[k] - kept[k]) < 3) && place.maximized === false, place);
}).catch((e) => check('測試中斷', false, String(e.stack || e))).finally(() => {
  done = true;
  console.log(bad ? `${bad} 項沒有通過` : '全部通過');
  app.exit(bad ? 1 : 0);
});
// 還沒檢查完程式就結束，也算沒有通過
app.on('before-quit', () => {
  if (done) return;
  console.log('FAIL  程式提早結束');
  app.exit(1);
});
require('./main.js');
