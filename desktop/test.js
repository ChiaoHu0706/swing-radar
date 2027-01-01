// 檢查桌面程式：用 Electron 執行真正的 main.js 與建置好的網頁，網路全部用模擬的（行情、登入元件、帳號裡的清單、網站），不會碰到真的資料庫。
// 執行：GCLOUD_PROJECT=demo-radar bash desktop/build.sh --stage，再到它印出的資料夾執行 node_modules/electron/dist/electron.exe test.js
// 分成幾部分，各開一個程式同時進行：program 是視窗、權限與登入，website 是跟著網站的新版，broken 是遇到打不開的新版，again 是關掉之後再開啟
const electron = require('electron');
const { app, BrowserWindow, screen, session } = electron;
const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const v8 = require('node:v8');
const zlib = require('node:zlib');
const { SITE, POLICY } = require('./site.json');

const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'swing-radar-test-'));
const [part = 'program', home = temporary(), expected, state] = process.argv.slice(2);
app.setPath('userData', home);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); // 同時開的視窗會互相蓋住，被蓋住的會當成在背景，不問現價
fs.writeFileSync(path.join(home, 'window.json'), JSON.stringify({ x: 9000, y: 9000, width: 900, height: 700, maximized: false })); // 上次的螢幕已經不在了
BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive; // 在自己的電腦上執行時，不搶走正在用的視窗
BrowserWindow.prototype.focus = () => {};
const opened = [];
electron.shell.openExternal = async (url) => { opened.push(url); };
const timers = []; // main.js 每隔一段時間要做的事，這裡不等，直接執行
global.setInterval = (work, ms) => { timers.push({ work, ms }); };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let bad = 0;
let done = false;
const stop = (why) => {
  if (done) return;
  done = true;
  console.log(`FAIL  ${why}`);
  app.exit(1);
};
for (const kind of ['uncaughtException', 'unhandledRejection']) process.on(kind, (e) => stop(e?.stack ?? e)); // 不這樣的話，Electron 會跳出對話框，一直等人按
setTimeout(() => stop('太久沒有做完'), { program: 6, website: 5, broken: 5, again: 3 }[part] * 60000); // 分鐘。另外開的先停，才看得到它停在哪裡
const check = (what, ok, more = '') => {
  if (!ok) bad += 1;
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}${ok || more === '' ? '' : `：${JSON.stringify(more)}`}`);
};
const until = async (what, test, ms = 40000) => { // 電腦忙的時候要久一點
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

/* ---------- main.js 用的時鐘 ---------- */
let patience = 30000; // 載入畫面最多等網站多久。正式的是 3 秒，電腦忙的時候可能來不及下載，所以只在檢查這件事時用
const hasty = ['hang', 'busy', 'crash', 'crashes', 'slow', 'note', 'failed', 'close', 'partly', 'old', 'older', 'once', 'twice', 'same'].includes(state); // 30 秒沒有反應才算，這幾項數快一點，大約 8 秒
let looks = 0; // main.js 看畫面時等了幾次
const rests = []; // 畫面當掉以後，各次等多久才重新載入
const watched = async () => { for (let before; before !== looks;) { before = looks; await wait(600); } }; // 等到 main.js 把每個視窗都看完
const clock = require('node:timers/promises');
const { setTimeout: real } = clock;
clock.setTimeout = (ms, ...more) => {
  if (ms === 3000) return real(patience, ...more);
  if (ms === 250) {
    looks += 1;
    return real(hasty ? 60 : 250, ...more);
  }
  rests.push(ms);
  return real(ms, ...more);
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
// 網站一開始和打包的那一份相同。release 發布新版，broken 發布打不開的新版
const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const script = html.match(/src="(\/static\/js\/[^"]+)"/)[1];
const code = fs.readFileSync(path.join(__dirname, 'web', script));
const website = { files: { '/': html, [script]: code }, policy: POLICY, asked: [], down: false, slow: null };
const release = (edition, more = '') => {
  const name = `/static/js/main.${edition}.js`;
  website.files = { '/': html.replace(script, name), [name]: Buffer.concat([Buffer.from(`window.edition = '${edition}';${more}\n`), code]) };
};
const broken = (edition) => release(edition, "throw new Error('broken');"); // 一開始就空白
const late = (edition) => release(edition, "const t = setInterval(() => { if (document.body.innerText.includes('波段候選')) { clearInterval(t); document.getElementById('root').replaceChildren(); } }, 50);"); // 行情進來才變成空白
const database = { down: false, slow: null };
const account = { watch: null, extras: null, token: null }; // 帳號裡的兩份文件：自選股，以及自訂條件與股數
const partOf = (place) => place.split('/').at(-2);
const crashes = []; // 會當掉的畫面，各次載入的時間
const never = new Promise(() => {}); // 永遠不回答。要一直留著，被回收的話請求會失敗，等於有了回答
const strange = [];
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
async function network(request) {
  const { origin, pathname } = new URL(request.url);
  if (request.method === 'OPTIONS') return json({});
  if (origin === 'https://firestore.googleapis.com') {
    if (pathname.endsWith(':runQuery')) {
      if (database.down) return json({}, 500);
      await database.slow;
      while (['slow', 'note'].includes(state) && looks < 90) await wait(20); // 行情很慢才到。數次數，不算時間，電腦忙的時候才不會還沒開始就到了
      return json(documents);
    }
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
    website.asked.push(pathname);
    await website.slow;
    if (website.down) return Response.error();
    let body = website.files[pathname];
    if (!body) return json({}, 404);
    if (state === 'older' && pathname === '/') body += `<!-- ${website.asked.length} -->`; // 有些公司的過濾程式會改網頁，每次都不一樣
    return new Response(body, { headers: { 'Content-Type': pathname === '/' ? 'text/html; charset=utf-8' : 'text/javascript', ...(pathname === '/' && website.policy && { 'Content-Security-Policy': website.policy }) } });
  }
  if (origin === 'https://new.example') return json({});
  strange.push(request.url);
  return json({}, 404);
}

/* ---------- 共用 ---------- */
const errors = [];
app.on('web-contents-created', (_, page) => {
  page.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  if (state === 'crash') page.on('dom-ready', async () => { if (await edition(page)) page.forcefullyCrashRenderer(); }); // 只有安裝檔裡的沒有 edition
  if (state === 'crashes') page.on('dom-ready', () => { if (crashes.push(Date.now()) < 4) page.forcefullyCrashRenderer(); });
  if (['once', 'twice'].includes(state)) page.on('dom-ready', async () => { if (await edition(page) && crashes.push(Date.now()) < (state === 'once' ? 2 : 3)) page.forcefullyCrashRenderer(); });
});
let win;
const firstWindow = async () => {
  win = await until('開啟視窗', () => BrowserWindow.getAllWindows()[0]);
  await until('讀到行情並算出分數', async () => (await text().catch(() => '')).includes('波段候選')); // 畫面當掉的當下讀不到字
};
const run = (code, page = win.webContents) => page.executeJavaScript(`(async () => { const press = (text, all = 'button, a') => { const x = [...document.querySelectorAll(all)].find((e) => e.textContent.replaceAll(' ', '').includes(text.replaceAll(' ', ''))); x?.click(); return !!x; }; ${code} })().catch((e) => { throw new Error(String(e)); })`, true); // 不轉成文字的話，看不到失敗的原因
const text = (page) => run('return document.body.innerText', page);
const PASSED = '這一部分通過'; // 另外開的程式通過時印在最後一行。「全部通過」只有一開始的程式會印
// 另外開一個程式檢查，用自己的資料夾，做完就刪掉。結果縮排列在這裡
const start = async (what, which, expect = '', how = '', kept) => {
  const folder = temporary();
  if (kept) fs.writeFileSync(path.join(folder, 'page'), kept);
  const [error, out] = await new Promise((end) => { execFile(process.execPath, [__filename, which, folder, expect, how], (...got) => end(got)); });
  console.log(out.trim().replace(/^/gm, '      '));
  check(what, !error && out.trim().split(/\r?\n/).pop() === PASSED);
  try { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* 還有人在用，就留著 */ }
};
/* 跟著網站的新版時用的 */
const edition = (page) => run('return window.edition', page).catch(() => null);
const shows = (what, which) => until(what, async () => await edition() === which && (await text()).includes('波段候選'));
const noted = async (page) => (await text(page)).includes('網站有新版');
const quiet = async (page) => { await watched(); return !(await noted(page)); }; // 看完才會提示，所以要等看完，才能說沒有提示
const stored = () => { try { return Object.keys(v8.deserialize(fs.readFileSync(path.join(home, 'page'))).good.parts).join(); } catch { return null; } };
const ask = () => timers[0].work();
const reach = () => run("return Promise.all(['https://new.example/', 'https://example.com/'].map((url) => fetch(url).then((x) => x.status, () => 'blocked')))").then(String); // 安全設定有沒有擋下別的網址
// 重新載入，並等到畫面真的換過
const reload = async () => {
  await run('window.before = true');
  win.webContents.reload();
  await until('重新載入', () => run('return !window.before').catch(() => false));
};

/* ---------- program：視窗、權限與登入 ---------- */
const checkProgram = async () => {
  const rest = Promise.all([start('跟著網站的新版', 'website'), start('遇到打不開的新版', 'broken')]);
  await firstWindow();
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
  check('網頁拿不到電腦的功能', closed.bridge === 'askBrowser,onNewer' && closed.node === 'undefined,undefined,undefined', closed);
  check('只允許寫入剪貼簿', closed.clipboard === 'granted' && closed.asks === 'denied' && closed.place === 'denied', closed);
  if (process.env.CI) { // 在自己的電腦上不動剪貼簿
    const { debugger: tools } = win.webContents;
    tools.attach();
    await tools.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // 沒有焦點的視窗不能寫入，這裡當作有
    await run("await navigator.clipboard.writeText('測試'); return true");
    await until('真的寫得進剪貼簿', async () => (await electron.clipboard.readText()) === '測試'); // Windows 稍後才更新，馬上讀會讀到舊的內容
    tools.detach();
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

  /* 視窗的位置 */
  new BrowserWindow({ show: false }); // 全部關掉的話，程式會跟著結束
  const kept = { x: area.x + 60, y: area.y + 40, width: 820, height: 640 }; // 和一開始放的不同
  win.setBounds(kept);
  win.close();
  await wait(300);
  const place = JSON.parse(fs.readFileSync(path.join(home, 'window.json'), 'utf8'));
  check('記得視窗的大小與位置', Object.keys(kept).every((k) => Math.abs(place[k] - kept[k]) < 3) && place.maximized === false, place);
  await rest;
};

/* ---------- website：跟著網站的新版 ---------- */
const followWebsite = async () => {
  await firstWindow();
  check('每 10 分鐘問一次網站', timers.length === 1 && timers[0].ms === 600000, timers);
  website.asked.length = 0;
  await ask();
  check('沒有新版時只問首頁，不重新下載', website.asked.join() === '/' && await quiet() && await edition() === undefined, website.asked);

  /* 重新載入就換上 */
  const list = JSON.stringify([{ market: 'tw', symbol: '1103', name: '模擬 2', at: 20261231, price: 120, atr: 2, cost: 100 }]);
  await run(`localStorage.setItem('sw-watch', ${JSON.stringify(list)})`);
  const sent = [];
  const { send } = win.webContents;
  win.webContents.send = (...message) => { sent.push(message); return send.apply(win.webContents, message); };
  await watched();
  release('second', "{ const { style } = document.documentElement; style.visibility = 'hidden'; setTimeout(() => { style.visibility = ''; }, 2000); }"); // 前兩秒沒有字，不能當成打不開
  await reload();
  await shows('按 F5 就換上網站的新版', 'second');
  await run("press('自選股', '[role=tab]')");
  await until('自選股還在', async () => (await text()).includes('模擬 2') && await run("return localStorage.getItem('sw-watch')") === list);
  await until('打得開的新版留在電腦上', () => stored() === '/static/js/main.second.js');
  check('已經是新版，不再提示', !sent.some(([, newer]) => newer) && !(await noted()), sent);
  website.policy = POLICY.replace("connect-src 'self'", "connect-src 'self' https://new.example");
  await reload();
  check('只改了安全設定也會跟上，其他網址仍然擋下', await reach() === '200,blocked', await reach());
  website.policy = null;
  await reload();
  check('網站沒有附上安全設定時，用安裝檔裡的', await reach() === 'blocked,blocked', await reach());
  website.policy = POLICY;
  errors.length = 0; // 上面故意連到會被擋下的網址

  /* 開著的時候有新版 */
  await reload();
  await until('重新載入後讀到行情', async () => (await text()).includes('波段候選'));
  const then = looks;
  await until('看到行情，但還沒看完', () => looks > then + 4);
  release('third');
  await ask();
  await until('開著的時候有新版，畫面上會提示', () => noted());
  check('按下去之前還是原來的畫面', await edition() === 'second');
  await run("document.querySelector('.toast [aria-label=關閉提示]').click()");
  await until('提示可以關掉', async () => !(await noted()));
  check('關掉後不會自己又出現', await quiet());
  await ask();
  check('同一版不會再提示一次', await quiet());
  const others = () => BrowserWindow.getAllWindows().filter((w) => w !== win);
  website.asked.length = 0;
  await run("window.open('app://radar/#stock/us/1106')");
  while (!website.asked.length) await wait(2);
  release('fourth'); // 前一個視窗還在開，網站就又有新版
  await run("window.open('app://radar/#stock/us/1107')");
  const [before, after] = await until('再開兩個視窗', () => others().length === 2 && others().sort((a, b) => a.id - b.id));
  await until('後開的直接是最新版', async () => await edition(after.webContents) === 'fourth' && (await text(after.webContents)).includes('模擬 6 1107'));
  await until('先開的是前一版，會提示', async () => await edition(before.webContents) === 'third' && await noted(before.webContents));
  await until('原來的視窗也提示', () => noted());
  check('已經是最新版的不提示', await quiet(after.webContents));
  before.close();
  after.close();
  await run("press('換上新版')").catch(() => {});
  await shows('按「換上新版」就換上', 'fourth');
  check('換上後提示消失', await quiet());
  await until('這一版也留在電腦上', () => stored() === '/static/js/main.fourth.js');
  release('gone');
  await ask();
  await until('又有新版，再提示一次', () => noted());
  release('fourth');
  website.asked.length = 0;
  await ask();
  await until('網站換回原來的那一版，提示就收掉', async () => !(await noted()));
  check('也不用再下載', website.asked.join() === '/', website.asked);
  await reload();
  await shows('畫面也還是那一版', 'fourth');
  check('不再提示', await quiet());

  /* 網站出問題 */
  website.down = true;
  await reload();
  await shows('連不上網站時，用上次的畫面', 'fourth');
  website.down = false;
  const { files } = website;
  website.files = { '/': '<!doctype html><title>Blocked</title><body><h1>Web Page Blocked</h1></body>' };
  await ask();
  check('公司網路的封鎖頁不算新版，不提示', await quiet());
  await reload();
  await shows('也不會換上', 'fourth');
  website.files = files;
  release('half');
  const name = '/static/js/main.half.js';
  const { [name]: later } = website.files;
  delete website.files[name];
  await reload();
  await shows('新版沒有下載完整，就不換', 'fourth');
  check('也不提示', await quiet());
  website.files[name] = later;
  await reload();
  await shows('下載得到以後，同一版照樣換上', 'half');
  release('fifth');
  let finish;
  website.slow = new Promise((r) => { finish = r; });
  patience = 3000;
  const from = Date.now();
  await reload();
  check('網站太慢時，大約等 3 秒', Date.now() - from > 2900 && Date.now() - from < 9000, Date.now() - from);
  await shows('先用上次的畫面', 'half');
  patience = 60000; // 再等一遍的話，就來不及
  await reload();
  await shows('同一次不用再等一遍，還是上次的畫面', 'half');
  patience = 3000;
  check('還沒下載完，不提示', await quiet());
  website.slow = null;
  finish();
  await until('下載好以後才提示', () => noted());
  await run("press('換上新版')").catch(() => {});
  await shows('換上剛下載好的', 'fifth');
  release('between');
  website.slow = new Promise((r) => { win.webContents.once('did-navigate', r); });
  await reload();
  await shows('新版在載入途中才下載好，先顯示上次的畫面', 'fifth');
  website.slow = null;
  await until('這時也會提示', () => noted());
};

/* ---------- broken：遇到打不開的新版 ---------- */
const meetBroken = async () => {
  await firstWindow();
  release('first');
  await reload();
  await shows('換上一版打得開的', 'first');
  const kept = '/static/js/main.first.js';
  await until('留在電腦上', () => stored() === kept);
  check('到這裡畫面沒有錯誤', !errors.length, errors);
  await run("window.open('app://radar/')");
  const other = await until('另外開一個視窗', () => BrowserWindow.getAllWindows().find((w) => w !== win));
  await until('也讀到行情', async () => (await text(other.webContents)).includes('波段候選'));
  await watched(); // 看完的視窗，一有新版就會提示
  broken('blank');
  website.asked.length = 0;
  await reload();
  await until('新版打不開', async () => await edition() === 'blank' && !(await text()).trim());
  await until('這時另一個視窗有提示', () => noted(other.webContents));
  await shows('一直空白，自動退回上一份', 'first');
  check('退回時不再問網站，不會一直重試', website.asked.join() === '/,/static/js/main.blank.js', website.asked);
  await until('另一個視窗的提示也收掉', async () => !(await noted(other.webContents)));
  other.close();
  website.asked.length = 0;
  await reload();
  await shows('打不開的那一版不再試', 'first');
  check('也不再下載、不提示', website.asked.join() === '/' && await quiet(), website.asked);
  late('late');
  await reload();
  await until('新版一開始看得到，行情進來才壞掉', async () => await edition() === 'late' && !(await text()).trim());
  await shows('也會退回上一份', 'first');
  check('壞掉的都沒有留在電腦上', stored() === kept, stored());
  release('last');
  await reload();
  await shows('網站修好後，又會跟上', 'last');
  await until('留在電腦上的是最新的一份', () => stored() === '/static/js/main.last.js');
  errors.length = 0; // 打不開的那幾版留下的

  /* 關掉之後再開啟 */
  const page = fs.readFileSync(path.join(home, 'page'));
  const damaged = Buffer.from(page);
  damaged.fill(0, page.length >> 1, (page.length >> 1) + 4096); // 大小和結構都對，只有中間的程式壞了
  const { home: front, parts } = v8.deserialize(page).good;
  const same = { mark: createHash('sha256').update(POLICY).update(html).digest('hex'), home: { ...front, body: Buffer.from(html) }, parts: { [script]: { ...Object.values(parts)[0], body: Buffer.from("throw new Error('damaged');") } } };
  const cases = [
    ['新版讓畫面沒有反應，也開得起來', 'undefined', 'hang'],
    ['只是很久沒有反應，好了就照常用，有新版也只是提示', 'undefined', 'busy'],
    ['行情很慢才到，新版這時才壞掉，也會退回', 'undefined', 'slow'],
    ['等行情時又有更新的一版，提示不會被當成行情', 'next', 'note'],
    ['行情第一次讀不到，再試一次新版才壞掉，也會退回', 'last', 'failed', page],
    ['網站一直不回答，過了時限還會再問', 'undefined', 'silent'],
    ['視窗一開就關掉，不會把新版當成打不開', 'new', 'close'],
    ['第一次開啟就遇到打不開的新版，仍然開得起來', 'undefined', 'broken'],
    ['新版只有其中一頁打不開，不影響打得開的視窗', 'next', 'partly'],
    ['安裝檔裡的已經打不開，新版在看的時候下載好，就換上', 'new', 'old'],
    ['安裝檔裡的已經打不開，新版更晚才下載好，也會換上', 'new', 'older'],
    ['安裝檔裡的已經打不開，新版也連續當掉兩次，之後會再試', 'new', 'twice'],
    ['新版只當掉一次，重新載入就好，不會退回', 'new', 'once'],
    ['那一份裡面壞了，也換成安裝檔裡的', 'undefined', 'damaged', damaged],
    ['那一份和安裝檔裡的是同一版，裡面壞了也換得過去', 'undefined', 'same', v8.serialize({ version: app.getVersion(), good: same })],
    ['新版和留著的那一份都讓畫面當掉，也開得起來', 'undefined', 'crash', page],
    ['每一份都讓畫面當掉，越等越久才再試，好了就開得起來', 'undefined', 'crashes'],
    ['開啟時網站有更新的版本，直接就是新版', 'new', 'new', page],
    ['連不上網站時，從留在電腦上的那一份開啟', 'last', 'down', page],
    ['那一份只剩一部分，就用安裝檔裡的', 'undefined', 'down', page.subarray(0, page.length - 9)],
    ['換過安裝檔，就從安裝檔裡的開始', 'undefined', 'down', v8.serialize({ ...v8.deserialize(page), version: 'other' })],
  ];
  await Promise.all([1, 2, 3, 4].map(async () => { while (cases.length) { const [what, ...more] = cases.shift(); await start(what, 'again', ...more); } })); // 同時最多四個，電腦才不會太忙
};

/* ---------- again：關掉之後再開啟，這時網站的情況各不相同 ---------- */
const openAgain = async () => {
  if (state === 'down') website.down = true;
  if (state === 'damaged') release('last');
  if (state === 'broken') broken('broken');
  if (['new', 'close', 'old', 'older', 'once', 'twice'].includes(state)) release('new');
  if (state === 'partly') release('new', "if (window.location.hash) throw new Error('partly');");
  if (state === 'hang') release('hang', 'for (;;);');
  if (state === 'crash') release('crash');
  if (['slow', 'note', 'failed'].includes(state)) late(state);
  if (state === 'failed') database.down = true;
  if (state === 'silent') {
    const { timeout } = AbortSignal;
    AbortSignal.timeout = (ms) => timeout.call(AbortSignal, ms / 12); // 時限是一分鐘，這裡等 5 秒
    website.slow = never;
    patience = 3000;
  }
  if (['old', 'older'].includes(state)) {
    let finish;
    website.slow = new Promise((r) => { finish = r; });
    patience = 3000;
    await until('先打開安裝檔裡的', () => looks > (state === 'old' ? 5 : 50)); // 20 次就看完一遍，50 次是看完又再看
    check('一片空白', !(await text(BrowserWindow.getAllWindows()[0].webContents)).trim());
    finish();
  }
  if (state === 'twice') {
    await until('新版當掉兩次，換回安裝檔裡的，一片空白', async () => crashes.length > 1 && !(await text(BrowserWindow.getAllWindows()[0].webContents).catch(() => 'x')).trim());
    const from = looks;
    await until('看過好幾遍都是空白', () => looks > from + 50);
    await ask();
  }
  if (state === 'note') {
    await until('正在等行情', () => looks > 5);
    release('next');
    await ask();
  }
  if (state === 'failed') {
    const [{ webContents: page }] = await until('先打開新版', () => { const all = BrowserWindow.getAllWindows(); return all.length && all; });
    await until('讀不到行情', async () => (await text(page)).includes('資料載入失敗'));
    const from = looks;
    await until('看得夠久了', () => looks > from + 30); // 打得開的畫面，看 20 次就算數
    check('還不算打得開', stored() === '/static/js/main.last.js', stored());
    database.down = false;
    await run("press('再試一次')", page);
  }
  await firstWindow();
  await until('視窗顯示出來', () => win.isVisible());
  if (state === 'close') {
    const closed = new Promise((end) => { app.once('browser-window-created', (_, w) => { w.webContents.ipc.once('copy', () => w.close()); w.once('closed', end); }); });
    await run("window.open('app://radar/')");
    await closed; // 還沒看到字就關掉
    await watched();
    check('新版留在電腦上', stored() === '/static/js/main.new.js', stored());
  }
  if (state === 'partly') {
    await until('新版留在電腦上', () => stored() === '/static/js/main.new.js');
    await run("window.open('app://radar/#stock/us/1106')");
    const [{ webContents: other }] = await until('再開一個視窗', () => { const all = BrowserWindow.getAllWindows().filter((w) => w !== win); return all.length && all; });
    await until('新版的那一頁打不開', async () => await edition(other) === 'new' && !(await text(other)).trim());
    const from = looks;
    await until('看過好幾遍都是空白', () => looks > from + 50);
    check('打得開的視窗不提示，新版也還留著', !(await noted()) && stored() === '/static/js/main.new.js', stored());
    let finish;
    database.slow = new Promise((r) => { finish = r; });
    await reload();
    const then = looks;
    await until('打得開的視窗重新載入，還在等行情時，打不開的又看過一遍', () => looks > then + 60); // 兩個視窗都在看
    finish();
    await shows('打得開的視窗還是新版', 'new');
    release('next');
    await ask();
    await until('網站修好後，打不開的那一頁自動換上', async () => await edition(other) === 'next' && (await text(other)).includes('模擬 5 1106'));
    await until('打得開的視窗只是提示', () => noted());
    check('沒有自己換上', await edition() === 'new', await edition());
    other.close();
    await run("press('換上新版')").catch(() => {});
    await shows('按下去才換上', 'next');
  }
  if (state === 'once') {
    await until('新版留在電腦上', () => stored() === '/static/js/main.new.js');
    win.webContents.forcefullyCrashRenderer();
    await until('打開後不久又當掉一次，重新載入', () => crashes.length === 3);
    await shows('已經確定打得開的，不會因為當掉就退回', 'new');
    check('也還留在電腦上', stored() === '/static/js/main.new.js', stored());
  }
  if (state === 'slow') await shows('行情進來才空白，退回上一份', undefined); // 壞掉之前會先看到字
  if (state === 'note') await shows('行情進來才空白，換成更新的一版', 'next');
  if (state === 'failed') await shows('行情進來才空白，退回留著的那一份', 'last');
  check(`用的是 ${expected}`, String(await edition()) === expected, await edition());
  check('沒有提示', await quiet());
  if (state === 'failed') check('留著的還是那一份', stored() === '/static/js/main.last.js', stored());
  if (['hang', 'slow', 'note', 'failed', 'broken', 'crash'].includes(state)) check('新版下載過，只是不能用', website.asked.includes(`/static/js/main.${state}.js`), website.asked);
  if (state === 'crashes') {
    check('連續當掉三次，越等越久', rests.join() === '0,1000,4000' && crashes[3] - crashes[0] >= 5000, [rests, crashes]);
    const { webContents: page } = win;
    page.forcefullyCrashRenderer();
    await until('打開後不久又當掉，要等更久', () => rests[3] === 9000);
    page.reload();
    await until('等的時候按 F5，馬上就打開', async () => crashes.length === 5 && (await text().catch(() => '')).includes('波段候選'));
    await wait(9500);
    check('等完之後不會再重新載入一次', crashes.length === 5, crashes);
    const { now } = Date;
    Date.now = () => now() + 11 * 60000;
    page.forcefullyCrashRenderer();
    await until('好好用了十分鐘才當掉，馬上重新載入', async () => crashes.length === 6 && (await text().catch(() => '')).includes('波段候選'));
    check('這一次沒有等', rests[4] === 0, rests);
  }
  if (['damaged', 'crash', 'same'].includes(state)) check('壞掉的那一份不再留著', stored() === script, stored());
  if (state === 'same') check('留下的是好的', !fs.readFileSync(path.join(home, 'page')).includes("throw new Error('damaged')"));
  if (['silent', 'busy'].includes(state)) {
    website.slow = null;
    release('new');
    await until('之後又會跟上', async () => { await ask(); return noted(); });
    check('沒有自己換上', await edition() === undefined, await edition());
  }
  if (state === 'older') check('沒有一直重新載入', website.asked.filter((x) => x === '/').length < 4, website.asked);
  if (['hang', 'slow', 'note', 'failed', 'broken', 'crash', 'partly', 'damaged', 'same', 'old', 'older', 'twice'].includes(state)) errors.length = 0; // 打不開的那一版留下的
  if (expected === 'last') {
    check('到這裡畫面沒有錯誤', !errors.length, errors);
    check('安全設定也留著，其他網址仍然擋下', await reach() === 'blocked,blocked', await reach());
    errors.length = 0; // 上面故意連到會被擋下的網址
  }
};

app.whenReady().then(() => {
  session.defaultSession.protocol.handle('https', network);
  return { program: checkProgram, website: followWebsite, broken: meetBroken, again: openAgain }[part]();
}).then(() => {
  check('沒有連到其他網址', !strange.length, strange);
  check('畫面沒有錯誤', !errors.length, errors);
}).catch((e) => check('測試中斷', false, String(e.stack || e))).finally(() => {
  done = true;
  console.log(bad ? `${bad} 項沒有通過` : part === 'program' ? '全部通過' : PASSED);
  app.exit(bad ? 1 : 0);
});
app.on('before-quit', () => stop('程式提早結束')); // 還沒檢查完就結束，也算沒有通過
const packed = { old: "throw new Error('old');", busy: `{ const end = Date.now() + 12000; while (Date.now() < end); }\n${code}` }; // 安裝檔裡的換成這樣：打不開（例如資料的格式改了，舊畫面讀不懂），或是一開始很久沒有反應
if (['old', 'older', 'twice', 'busy'].includes(state)) {
  const { readFileSync } = fs;
  fs.readFileSync = (file, ...more) => (String(file).endsWith(path.basename(script)) ? Buffer.from(packed[state] ?? packed.old) : readFileSync(file, ...more));
}
require('./main.js');
