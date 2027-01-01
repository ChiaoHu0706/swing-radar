// 外殼的控制：載入資料、畫面狀態。和 Firebase 有關的呼叫都在 backend.js
// backend.js 在啟動時才載入，這樣 Firebase 的檔案載不到時仍能顯示錯誤畫面
let backend;

const $ = (id) => document.getElementById(id), all = (s) => document.querySelectorAll(s);
const root = $('dash-root');
const MARKETS = ['tw', 'us', 'crypto', 'ratings', 'macro'], STALE = 3 * 60 * 60 * 1000;
let loadedAt = 0, turn = 0, started = false;

const show = (state) => {
  $('gate').dataset.state = state;
  all('#gate [data-when]').forEach((n) => { n.hidden = n.dataset.when !== state; });
  $('gate').hidden = state === 'ready'; root.hidden = state !== 'ready';
};
const broken = (e) => { console.error(e); $('error-detail').textContent = String(e?.code || e?.message || e).slice(0, 200); show('error'); };

// 每個市場的資料壓縮後切成幾段。各段要屬於同一份而且到齊，才解開來用
const unpack = async (parts) => {
  parts.sort((a, b) => a.i - b.i);
  if (!parts.length || parts.length !== parts[0].n || parts.some((p, i) => p.i !== i || p.sha !== parts[0].sha)) throw Error('incomplete data');
  const stream = new Blob(parts.map((p) => p.gz)).stream().pipeThrough(new DecompressionStream('gzip'));
  return (await new Response(stream).json()).rows;
};

const load = async () => {
  const mine = ++turn, docs = await backend.market();
  if (!docs.length) return show('empty');
  const rows = await Promise.all(MARKETS.map((m) => unpack(docs.filter((d) => d.market === m)).catch((e) => { console.error(m, e); return null; })));
  if (mine !== turn) return; // 等待時又載入了一次，以新的為準
  if (rows.every((r) => !r)) throw Error('no market could be read');
  // 少一個市場時其他市場照常顯示，並在頁面上方說明
  MARKETS.forEach((m, i) => dash.feed(m, rows[i] || (m === 'ratings' ? null : [])));
  const lost = MARKETS.filter((m, i) => !rows[i]);
  $('lost').hidden = !lost.length;
  all('#lost [data-lost]').forEach((n) => { n.hidden = !lost.includes(n.dataset.lost); });
  loadedAt = Date.now(); show('ready'); dash.start();
};

const enter = async () => {
  show('wait');
  try { await load(); } catch (e) { broken(e); }
};

// 啟動還沒完成就按「再試一次」，只能重新載入整個頁面
all('[data-act=retry]').forEach((b) => b.addEventListener('click', () => (started ? enter() : location.reload())));

// ---------- 啟動 ----------
try {
  // 先確認 d3 已載入；沒有它，頁面的數字與圖表都無法畫
  if (!window.d3) throw Error('d3 did not load');
  ({backend} = await import('./backend.js'));
  const [html, params] = await Promise.all([fetch('page.html').then((r) => { if (!r.ok) throw Error('page.html ' + r.status); return r.text(); }), fetch('params.json').then((r) => r.json())]);
  window.dash = createDash(root, params);
  await mountPage(root, html);
  root.querySelector('.sw-body').prepend($('lost'));
  await backend.start();
  started = true;
  enter();
  App.controller.connect(backend.account); // 自選股跟著 Google 帳號：可登入可不登入，看行情不需要
  // 分頁開著好幾天時，回到這一頁就換成新的資料；失敗時清掉時間，下次回來會再試
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !root.hidden && Date.now() - loadedAt > STALE) { loadedAt = Date.now(); load().catch((e) => { console.error(e); loadedAt = 0; }); } });
} catch (e) { broken(e); }
