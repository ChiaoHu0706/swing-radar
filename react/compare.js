// 檢查 Firebase 版（react/）和 Claude 版（site/）的計算是否一致：同一批模擬資料交給兩邊，每檔的分數、型態與指標，以及自選股、處置股與現價都要相同。
// 執行：node react/compare.js。不需要安裝套件，也不會連網路。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = (...p) => fs.readFileSync(path.join(__dirname, ...p), 'utf8');

/* ---------- 兩邊的程式 ---------- */
const site = { App: { model: {}, i18n: { L: (zh) => zh } }, dash: { calc() {} } };
for (const file of ['model-engine.js', 'model-watch.js']) vm.runInNewContext(read('..', 'site', file), site);
const { engine, watch } = site.App.model;

// index.js 是單一檔案，只取前半段不碰畫面與網路的計算
const source = read('src', 'index.js');
const from = source.indexOf('/* ========== 設定');
const to = source.indexOf('/* ========== 資料：axios');
if (from < 0 || to < from) throw new Error('src/index.js 的分段註解改了，找不到計算的部分');
const app = vm.runInNewContext(`(() => {${source.slice(from, to)}; return { openBars, analyse, buildRegimes, poolOf, buildDisposal, taipeiDay, readWatch, entryOf, costOf, closesOf, follow, quotesOf, quoteUrl, RULES, INDEXES, SETUP_COLORS, WATCH_MAX }; })()`, { process: { env: {} } });

/* ---------- 模擬行情（固定亂數，每次都相同） ---------- */
let seed = 20270101;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const days = Array.from({ length: 260 }, (_, i) => Number(new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10).replaceAll('-', '')));

function bars(count, skip, still) {
  const r = { d: [], o: [], h: [], l: [], c: [], v: [] };
  const wild = 0.004 + random() * 0.03;
  let px = 5 + random() * 500;
  let drift = 0;
  days.slice(-count).forEach((d, i) => {
    if (i % 25 === 0) drift = (random() - 0.48) * wild;
    if (random() < skip) return;
    const open = px;
    if (!still) px *= 1 + drift + (random() - 0.5) * wild * 2;
    const reach = still ? 0 : px * wild * random();
    const round = (x) => Number(x.toFixed(4));
    r.d.push(d);
    r.o.push(round(open));
    r.h.push(round(Math.max(open, px) + reach));
    r.l.push(round(Math.min(open, px) - reach));
    r.c.push(round(px));
    r.v.push(Math.round(1e6 * (0.4 + random()) * (random() < 0.08 ? 3 : 1)));
  });
  return Object.fromEntries(Object.entries(r).map(([k, a]) => [k, JSON.stringify(a)]));
}

const index = (symbol, name, bench) => ({ symbol, name, board: 'index', ...(bench && { bench: true }), ...bars(260, 0) });
const stocks = (count, board, extra = () => ({})) =>
  Array.from({ length: count }, (_, i) => ({
    symbol: `${board}${i}`, name: `模擬 ${i}`, en: i % 2 ? `Mock ${i}` : '', board: i % 5 ? board : `${board}-b`, weight: i % 7 ? random() * 3 : null,
    ...(i % 9 && { sector: `族群 ${i % 6}`, themes: i % 2 ? '題材 A、題材 B' : '' }), ...extra(i),
    // 混入停牌缺日、上市太短與價格不動的個股
    ...bars(i % 11 === 10 ? 50 + (i % 40) : 260, i % 4 ? 0 : 0.05, i % 37 === 36),
  }));
const some = (i, n) => (i % n ? undefined : random() * 9);
const sets = {
  tw: [index('^TWII', '加權指數', true), ...stocks(200, 'tw')],
  us: [index('^GSPC', 'S&P 500', true), index('^DJI', '道瓊工業'), index('^IXIC', '那斯達克'), index('^SOX', '費城半導體'), ...stocks(200, 'us', (i) => ({ dow: some(i, 6), ndx: some(i, 3), sox: some(i, 8) }))],
  crypto: stocks(60, 'coin').map((r, i) => (i === 1 ? { ...r, bench: true } : r)),
};

/* ---------- 比對 ---------- */
let bad = 0;
const same = (x, y) => (typeof x === 'number' && typeof y === 'number' ? Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(y)) : (x ?? null) === (y ?? null));
const expect = (what, got, want) => {
  if (same(got, want)) return;
  bad += 1;
  if (bad <= 10) console.log(`FAIL  ${what}：Firebase 版 ${got}，Claude 版 ${want}`);
};

const want = engine.screen(sets);
const opened = Object.fromEntries(Object.entries(sets).map(([m, rows]) => [m, app.openBars(rows)]));
const got = Object.entries(opened).flatMap(([m, rows]) => app.analyse(m, rows));
const mine = new Map(got.map((r) => [r.key, r]));
const hit = app.RULES.map(() => 0);
expect('檔數', got.length, want.length);
for (const w of want) {
  const g = mine.get(`${w.market}:${w.symbol}`);
  if (!g) {
    expect(w.symbol, '沒有算出來', '有');
    continue;
  }
  for (const k of ['score', 'setup', 'candidate', 'date', 'close', 'chg', 'ret20', 'ma20', 'ma60', 'rsi', 'k', 'volr', 'rs20', 'rs60', 'atrp', 'stop', 'target', 'hi20', 'lo20', 'weight', 'dow', 'ndx', 'sox', 'sector', 'themes', 'group']) expect(`${w.symbol} ${k}`, g[k], w[k]);
  const rows = engine.open(sets[w.market]);
  const row = rows.find((r) => r.symbol === w.symbol);
  expect(`${w.symbol} d`, g.d, engine.ind(row).dd.at(-1));
  engine.rate(row, engine.benchOf(rows), row.c.length - 1).rules.forEach(([part, label, points, ok], i) => {
    expect(`${w.symbol} 規則 ${i + 1}`, [...app.RULES[i], !!g.hits[i]].join('｜'), [part, label, points, !!ok].join('｜'));
    hit[i] += ok ? 1 : 0;
  });
}

const regimes = app.buildRegimes(opened, got);
const markets = [...engine.regime(sets, want).map((r) => [r.market, r]), ...engine.indexes(sets.us, want).map((r) => [r.index, r])];
for (const [key, w] of markets) for (const k of ['date', 'close', 'chg', 'on20', 'on60', 'above20', 'above60', 'picks', 'total']) expect(`大盤 ${key} ${k}`, regimes[key]?.[k], w[k]);
expect('大盤清單', [...Object.keys(sets), ...Object.keys(app.INDEXES)].sort().join('、'), markets.map(([key]) => key).sort().join('、'));
for (const key of Object.keys(app.INDEXES)) {
  const list = (rows) => rows.map((r) => `${r.symbol} ${r.weight}`).sort().join('、');
  expect(`${key} 的成分股與權值`, list(app.poolOf(got, 'us', key)), list(engine.pool(want, { market: 'us', index: key })));
}

/* ---------- 自選股、處置股與現價 ---------- */
const json = (v) => JSON.stringify(v);
expect('自選股的上限', app.WATCH_MAX, watch.MAX);
for (const now of [Date.UTC(2026, 11, 31, 15, 59), Date.UTC(2026, 11, 31, 16, 0)]) expect('台北日期', app.taipeiDay(now), watch.today(now));

const names = got.filter((r) => r.market === 'tw').map((r) => r.symbol);
const periods = Array.from({ length: 60 }, (_, i) => {
  const from = days[200 + Math.floor(random() * 40)];
  return [names[i % 40], from, days[days.indexOf(from) + 1 + Math.floor(random() * 15)], i % 3 ? 5 * (i % 5) : 0];
});
const list = { kind: 'disposal', got: 20270101, ...Object.fromEntries(['code', 'from', 'to', 'every'].map((k, i) => [k, json(periods.map((p) => p[i]))])) };
const phases = new Set();
for (const today of [days[205], days[225], days[245], days[259]]) {
  const mine = app.buildDisposal([{ kind: 'news' }, list], today);
  const theirs = watch.disposals([{ kind: 'news' }, list], today);
  expect(`處置股檔數 ${today}`, Object.keys(mine.stocks).length, theirs.length);
  for (const w of theirs) {
    phases.add(w.active);
    expect(`處置 ${w.symbol} ${today}`, json({ ...mine.stocks[w.symbol], listed: mine.listed }), json({ active: w.active, from: w.from, to: w.to, every: w.every, listed: w.listed }));
  }
}
expect('沒有處置名單', app.buildDisposal([], days[0]).listed, watch.listedOn([]));

for (const text of ['', ' ', '12', '1,234.5', '１２', '0', '-3', '.5', '5.', '1e3', 'abc', '999999999', '1000000000', '1 000', '12，345', '1.2.3']) expect(`成本「${text}」`, String(app.costOf(text)), String(watch.cost(text)));

const ticker = [...got.filter((r) => r.market === 'crypto').slice(0, 40).map((r, i) => ({ symbol: `${r.symbol}USDT`, lastPrice: String(r.close * (0.7 + (i % 7) / 10)), openPrice: String(r.close) })), { symbol: 'ETHBTC', lastPrice: '1', openPrice: '1' }, { symbol: 'ZEROUSDT', lastPrice: '0', openPrice: '1' }];
const prices = app.quotesOf(ticker);
const quotes = watch.quotes(ticker);
expect('現價', json(Object.entries(prices)), json([...quotes]));

// 每三檔改一次加入時的價格與成本，讓每一種位置都出現；再混入已經不在股票池裡的與看不懂的內容
const entries = want.filter((_, i) => i % 5 === 0).map((r, i) => {
  expect(`加入 ${r.symbol}`, json(app.entryOf(mine.get(`${r.market}:${r.symbol}`))), json(watch.entry(r)));
  const w = { ...watch.entry(r), day: r.date };
  if (i % 4 === 1) w.cost = Number((r.close * (0.6 + random())).toFixed(2));
  if (i % 9 === 2) w.close *= 2;
  if (i % 9 === 3) w.day = days[0];
  return w;
});
const stored = json([...entries, entries[0], { market: 'tw', symbol: 'gone', name: '下市', day: 20260101, close: 10, atr: 1 }, null, 5, { market: 'jp', symbol: '1' }, { market: ['tw'], symbol: '1' }, { market: 'us', symbol: 'x'.repeat(21) }, { market: 'us', symbol: 'odd', close: -1, atr: '3', cost: null }]);
for (const text of [stored, null, '', '{', '{}', '[]', json(Array.from({ length: 130 }, (_, i) => ({ market: 'us', symbol: `S${i}` })))]) expect('讀取自選股', json(app.readWatch(text)), json(watch.parse(text)));

const theirs = Object.fromEntries(Object.entries(sets).map(([m, rows]) => [m, engine.open(rows)]));
const states = new Set();
for (const live of [true, false]) {
  const a = app.follow(app.readWatch(stored), got, app.closesOf(opened), live ? prices : {});
  const b = watch.follow(watch.parse(stored), want, theirs, live ? quotes : new Map());
  expect('自選股檔數', a.length, b.length);
  b.forEach((w, i) => {
    states.add(w.state);
    for (const [k, other = k] of [['symbol'], ['now'], ['live'], ['date'], ['chg'], ['gain'], ['stop'], ['goal'], ['stopOff', 'stopp'], ['goalOff', 'goalp'], ['state']]) expect(`自選股 ${w.symbol} ${k}`, a[i][k], w[other]);
  });
}
for (const r of [...got.filter((_, i) => i % 20 === 0), { market: 'tw', symbol: '6488', board: 'tpex' }, { market: 'us', symbol: 'BRK-B', board: 'us' }]) expect(`報價連結 ${r.symbol}`, app.quoteUrl(r), watch.quoteUrl(r));
for (const state of ['hold', 'stop', 'goal', 'moved', 'gone']) if (!states.has(state)) expect('模擬自選股的位置', `沒有「${state}」`, '有');
if (phases.size < 2) expect('模擬處置股', '只有一種', '處置中與即將處置都有');

// 模擬行情要涵蓋每一種型態與規則，否則相同也證明不了什麼
for (const name of Object.keys(app.SETUP_COLORS)) if (!want.some((r) => r.setup === name)) expect('模擬行情的型態', `沒有「${name}」`, '有');
hit.forEach((n, i) => { if (!n || n === want.length) expect(`模擬行情的規則 ${i + 1}`, '只有一種結果', '有符合也有不符合'); });

console.log(`${bad ? 'FAIL' : 'ok'}    ${want.length} 檔、${markets.length} 個大盤，${want.filter((r) => r.candidate).length} 檔候選，${entries.length} 檔自選股，${bad} 處不同`);
process.exitCode = bad ? 1 : 0;
