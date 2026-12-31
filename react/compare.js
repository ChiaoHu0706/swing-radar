// 檢查 React 版和網站的評分是否一致：同一批模擬行情交給兩邊計算，每檔的分數、型態與指標都要相同。
// 執行：node react/compare.js。不需要安裝套件，也不會連網路。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = (...p) => fs.readFileSync(path.join(__dirname, ...p), 'utf8');

/* ---------- 兩邊的程式 ---------- */
const site = { App: { model: {} } };
vm.runInNewContext(read('..', 'site', 'model-engine.js'), site);
const engine = site.App.model.engine;

// index.js 是單一檔案，只取前半段不碰畫面與網路的計算
const source = read('src', 'index.js');
const from = source.indexOf('/* ========== 設定');
const to = source.indexOf('/* ========== 資料：axios');
if (from < 0 || to < from) throw new Error('src/index.js 的分段註解改了，找不到計算的部分');
const app = vm.runInNewContext(`(() => {${source.slice(from, to)}; return { openBars, analyse, buildRegimes, poolOf, RULES, INDEXES, SETUP_COLORS }; })()`, { process: { env: {} } });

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
    symbol: `${board}${i}`, name: `模擬 ${i}`, board: i % 5 ? board : `${board}-b`, weight: i % 7 ? random() * 3 : null,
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
  if (bad <= 10) console.log(`FAIL  ${what}：React 版 ${got}，網站 ${want}`);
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

// 模擬行情要涵蓋每一種型態與規則，否則相同也證明不了什麼
for (const name of Object.keys(app.SETUP_COLORS)) if (!want.some((r) => r.setup === name)) expect('模擬行情的型態', `沒有「${name}」`, '有');
hit.forEach((n, i) => { if (!n || n === want.length) expect(`模擬行情的規則 ${i + 1}`, '只有一種結果', '有符合也有不符合'); });

console.log(`${bad ? 'FAIL' : 'ok'}    ${want.length} 檔、${markets.length} 個大盤，${want.filter((r) => r.candidate).length} 檔候選，${bad} 處不同`);
process.exitCode = bad ? 1 : 0;
