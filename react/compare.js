// 檢查 Firebase 版（react/）和 Claude 版（site/）的計算是否一致：同一批模擬資料交給兩邊，每檔的分數、型態與指標，自選股、處置股與現價，今天的變化、除權息與財報日、個股籌碼、部位試算、候選成績與帳號同步的規則，以及覆盤 prompt 的全文，都要相同。
// 只有 Firebase 版才有的（回測、自訂條件、全部台股等）和另外一種算法比。
// 執行：node react/compare.js。不需要安裝套件，也不會連網路。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = (...p) => fs.readFileSync(path.join(__dirname, ...p), 'utf8');

/* ---------- 兩邊的程式 ---------- */
const calcs = {};
const group = (list, by) => list.reduce((map, x) => map.set(by(x), [...(map.get(by(x)) || []), x]), new Map());
const median = (list, of) => {
  const a = list.map(of).sort((x, y) => x - y);
  return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2;
};
const max = (list, of) => (list.length ? Math.max(...list.map(of)) : undefined);
const mean = (list, of) => (list.length ? list.reduce((sum, x) => sum + of(x), 0) / list.length : undefined);
let market = 'tw';
const site = { App: { model: {}, i18n: { L: (zh) => zh } }, dash: { calc: (id, spec) => { calcs[id] = spec; }, params: () => ({ market }) }, d3: { group, median, max, mean } }; // 只補計算用得到的四個 d3 函式
for (const file of ['model-engine.js', 'model-watch.js', 'model-review.js', 'model-stock.js']) vm.runInNewContext(read('..', 'site', file), site);
const { engine, watch, review, stock } = site.App.model;

// index.js 是單一檔案，只取前半段不碰畫面與網路的計算
const source = read('src', 'index.js');
const from = source.indexOf('/* ========== 設定');
const to = source.indexOf('/* ========== 資料：axios');
if (from < 0 || to < from) throw new Error('src/index.js 的分段註解改了，找不到計算的部分');
const app = vm.runInNewContext(`(() => {${source.slice(from, to)}; return { openBars, analyse, buildRegimes, poolOf, buildDisposal, taipeiDay, readWatch, entryOf, costOf, closesOf, follow, quotesOf, quoteUrl, buildReview, composeBrief, slotAt, readManual, buildChanges, buildDates, datesOf, dividendGap, buildChips, buildPast, pastChips, weekNets, chipsOf, chipSummary, positionSize, buildTracks, trackSummary, watchNews, settleSeen, readSeen, applyOp, readOps, diffWatch, mergeWatch, mapRows, buildMap, heatOf, SLOTS, EVENTS, RULES, INDEXES, SETUP_COLORS, WATCH_MAX, HOLDS, rate, candlesOf, weeklyOf, chartOf, signOf, SIGNS, findStocks, dateTicks, historyOf, backtest, exitOf, exitsOf, exitTest, rotationOf, groupsIn, WEEKS, themesOf, sectorMoves, rankGroups, tagsOf, peersOf, findGroups, holdingsOf, readExtras, applyExtra, readExtraOps, diffExtras, mergeExtras, sharesOf, SHARES_MAX, CONDITIONS, EXAMPLES, readRules, readScreens, newRule, putScreen, rulesFor, ruleText, meets, moreOf, buildBasics, quarterText, monthText, buildWide, detailOf, basicsOf, THIN, quotaText }; })()`, { process: { env: {} } });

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
  crypto: stocks(60, 'coin').map((r, i) => (i === 1 ? { ...r, symbol: 'BTC', bench: true } : i === 2 ? { ...r, symbol: 'ETH' } : r)),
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

/* ---------- 今天的變化 ---------- */
const pick = (list) => list[Math.floor(random() * list.length)];
const need = (what, seen, all) => { for (const x of all) if (!seen.has(x)) expect(`模擬的${what}`, `沒有「${x}」`, '有'); };
const moved = new Map(app.buildChanges(opened, got).map((x) => [x.key, x]));
const theirMoves = stock.changes(sets, want);
expect('變化的檔數', moved.size, theirMoves.length);
for (const w of theirMoves) for (const k of ['kind', 'date', 'before', 'score', 'was', 'setup', 'wasSetup']) expect(`變化 ${w.symbol} ${k}`, moved.get(`${w.market}:${w.symbol}`)?.[k], w[k]);
need('變化', new Set(theirMoves.map((w) => w.kind)), ['in', 'out', 'setup']);

/* ---------- 除權息與財報日、個股籌碼 ---------- */
const table = (kind, place, keys, rows) => ({ symbol: `${kind}-${place}`, kind, market: place, ...Object.fromEntries(keys.map((k, i) => [k, json(rows.map((r) => r[i]))])) });
const closes = app.closesOf(opened);
const some40 = (place) => got.filter((r) => r.market === place).slice(0, 40);
const payout = (place) => some40(place).flatMap((r) => Array.from({ length: Math.floor(random() * 4) }, () => {
  const before = pick(closes[r.key].c);
  return [r.symbol, pick(days.slice(90)), pick(['息', '權', '權息']), random() < 0.7 ? Number((before * random() * 0.08).toFixed(2)) : null, random() < 0.5 ? Number((before * (0.9 + random() * 0.12)).toFixed(2)) : null];
}));
const dated = [
  ...['tw', 'us'].map((m) => table('dividend', m, ['code', 'day', 'type', 'cash', 'ref'], payout(m))),
  ...['tw', 'us'].map((m) => table('results', m, ['code', 'day', 'estimate'], some40(m).map((r) => [r.symbol, pick(days.slice(150)), random() < 0.5]))),
];
const [dividends, results] = ['dividends', 'results'].map((id) => calcs[id].fn(dated));
const book = app.buildDates(dated);
const kinds = new Set();
for (const now of [Date.UTC(2026, 6, 1, 3), Date.UTC(2026, 7, 20, 18), Date.UTC(2026, 8, 17, 12)]) {
  for (const r of want.filter((x) => x.market !== 'crypto')) {
    const a = app.datesOf(mine.get(`${r.market}:${r.symbol}`), book, now);
    const b = stock.dates(r, dividends, results, now);
    const flat = (x, left) => (x ? [x.day, x.type, x.cash, x.ref, !!x.estimate, left].join() : null);
    expect(`除權息 ${r.symbol}`, flat(a.next, a.next?.left), flat(b.next, b.nextIn));
    expect(`財報 ${r.symbol}`, flat(a.result, a.result?.left), flat(b.result, b.resultIn));
    expect(`除過的 ${r.symbol}`, a.past.map((x) => flat(x)).join('｜'), b.past.map((x) => flat(x)).join('｜'));
    a.past.forEach((x, i) => {
      const [g, w] = [app.dividendGap(closes[`${r.market}:${r.symbol}`], x), stock.gap(closes[`${r.market}:${r.symbol}`], b.past[i])];
      kinds.add(!w ? '沒有日線' : w.size == null ? '不能算' : '有落差');
      expect(`除息的落差 ${r.symbol}`, g?.size, w?.size);
      expect(`除息後的天數 ${r.symbol}`, g?.bars, w?.bars);
    });
  }
}
need('除息落差', kinds, ['不能算', '有落差']);

const daily = (count, late) => days.slice(-count - late, late ? -late : undefined);
const lotsOf = (count, scale) => Array.from({ length: count }, () => Math.round((random() - 0.45) * scale));
const chips = some40('tw').flatMap(({ symbol }, i) => [
  ...(i % 9 === 8 ? [] : [{ symbol: `chip-${symbol}`, kind: 'chip', code: symbol, d: daily(14, 0), foreign: lotsOf(14, 9000).map((v) => (i % 6 ? v : -Math.abs(v) - 1)), trust: i % 5 ? lotsOf(14, 900) : Array(14).fill(0), dealer: lotsOf(14, 500) }]),
  ...(i % 4 === 3 ? [] : [{ symbol: `margin-${symbol}`, kind: 'margin', code: symbol, d: daily(i % 7 ? 14 : 1, i % 2), long: lotsOf(i % 7 ? 14 : 1, 100).map((v) => 3000 + v), short: lotsOf(i % 7 ? 14 : 1, 100).map((v) => 60 + v) }]),
]);
const held = app.buildChips(chips);
for (const r of want.filter((x) => x.market === 'tw').slice(0, 60)) {
  const [a, b] = [app.chipsOf(held[r.symbol], closes[`tw:${r.symbol}`]), calcs.chips.fn(chips, sets.tw, [r])];
  const order = ['date', 'foreign', 'trust', 'dealer', 'total', 'long', 'short', 'volume', 'chg'];
  expect(`籌碼天數 ${r.symbol}`, a.length, b.length);
  b.forEach((w, i) => { for (const k of order) expect(`籌碼 ${r.symbol} ${w.date} ${k}`, a[i]?.[k], w[k]); });
  const [s, [w]] = [app.chipSummary(a), calcs.chipsum.fn(b)];
  if (!w) continue;
  for (const [k, other = k] of [['days'], ['date'], ['long'], ['short'], ['longChg'], ['shortChg'], ['span'], ['ratio'], ['marginDate', 'margin']]) expect(`籌碼重點 ${r.symbol} ${k}`, s[k], k === 'span' && w.long == null ? s[k] : w[other]);
  for (const k of ['foreign', 'trust', 'dealer', 'total']) for (const [x, tail] of [['lots', ''], ['share', 'p'], ['streak', 'n']]) expect(`籌碼重點 ${r.symbol} ${k} ${x}`, s[k][x], w[k + tail]);
}

/* ---------- 部位試算與候選成績 ---------- */
const sizes = new Set();
for (const place of ['tw', 'us', 'crypto']) {
  for (const risk of [null, 0, 1, 300, 10000, 1234567.8]) {
    for (const [entry, stop, goal] of [[100, 95, 110], [0.000123, 0.0001, 0.0002], [585, 562.5, 630], [50, 50, 60], [50, 60, 70], [95000, 90000, 94000], [10, null, 12], [3, 2.9, null]]) {
      const ask = { risk, entry, stop, goal, market: place };
      const [a, b] = [app.positionSize(ask), stock.size(ask)];
      sizes.add(b.state);
      for (const [k, other = k] of [['state'], ['each'], ['cost'], ['loss'], ['gain'], ['ratio'], ['count', 'n']]) expect(`試算 ${json(ask)} ${k}`, a[k], b[other]);
    }
  }
}
need('試算結果', sizes, ['ok', 'blank', 'above', 'small']);

expect('結算的天數', app.HOLDS.join(), stock.HOLDS.join());
const record = (place, count) => {
  const age = (i) => count - 1 - i;
  const col = (h, of) => Array.from({ length: count }, (_, i) => (age(i) >= h ? of(i) : null));
  return { symbol: `track-${place}`, kind: 'track', market: place, d: days.slice(-count), n: Array.from({ length: count }, (_, i) => 20 + (i % 9)), ...Object.fromEntries(app.HOLDS.flatMap((h) => [[`a${h}`, col(h, () => (random() - 0.5) * 9)], [`b${h}`, col(h, () => (random() - 0.5) * 6)], [`w${h}`, col(h, (i) => i % 20)], [`k${h}`, col(h, (i) => 20 + (i % 9)).map((v) => v ?? 0)]])) };
};
const tracked = [record('tw', 30), record('us', 7), record('crypto', 1)];
for (market of ['tw', 'us', 'crypto']) {
  const [a, b] = [app.buildTracks(tracked)[market], calcs.trackdays.fn(tracked)];
  b.forEach((w, i) => { for (const k of Object.keys(w)) expect(`名單 ${market} ${w.date} ${k}`, a[i]?.[k === 'date' ? 'd' : k], w[k]); });
  calcs.tracked.fn(b).forEach((w, i) => { for (const k of ['hold', 'lists', 'names', 'avg', 'index', 'edge', 'win', 'better']) expect(`成績 ${market} ${w.hold} ${k}`, app.trackSummary(a)[i][k], w[k]); });
}
expect('沒有紀錄', json(app.buildTracks([])), '{}');

/* ---------- 規則回測 ---------- */
const tests = engine.test(sets);
for (const place of ['tw', 'us', 'crypto']) {
  const bench = closes[`${place}:${{ tw: '^TWII', us: '^GSPC', crypto: 'BTC' }[place]}`];
  const own = got.filter((s) => s.market === place);
  const history = app.historyOf(own, closes, bench);
  for (const r of app.backtest(history, (s) => s.candidate)) {
    const w = tests.find((x) => x.market === place && x.hold === r.hold);
    for (const [k, other = k] of [['dates'], ['count', 'n'], ['avg'], ['pool'], ['edge'], ['err'], ['win'], ['better']]) expect(`回測 ${place} ${r.hold} ${k}`, r[k], w?.[other]);
  }
  // 過去某一天的評分只能用到那天為止的日線，和把之後的日線刪掉再算相同
  for (const s of own.slice(0, 12)) {
    const bars = closes[s.key];
    for (const i of [70, 101, bars.d.length - 2]) {
      const cut = Object.fromEntries(Object.entries(bars).map(([k, a]) => [k, a.slice(0, i + 1)]));
      expect(`過去的評分 ${s.key} ${i}`, json(app.rate(bars, bench, i)), json(app.rate(cut, bench)));
    }
  }
  expect(`全部符合時沒有差距 ${place}`, app.backtest(history, () => true).every((r) => Math.abs(r.edge) < 1e-9), true);
  expect(`沒有符合的 ${place}`, app.backtest(history, () => false).map((r) => `${r.verdict}${r.dates}`).join(), 'few0,few0,few0');
  // 停損與目標：逐日往後看，和直接找第一個碰到的日子比
  const exits = app.exitsOf(history, closes, 20);
  const everyone = exits.flatMap((x) => x.list);
  expect(`出場 天數不夠的不算 ${place}`, everyone.every((x) => (x.exit == null) === (x.i + 20 >= closes[x.key].c.length)), true);
  let wrong = 0;
  for (const { key, i, then, exit } of everyone.filter((x) => x.exit)) {
    const { o, h, l, c } = closes[key];
    const ahead = Array.from({ length: 20 }, (_, n) => i + 1 + n);
    const down = ahead.findIndex((j) => l[j] <= then.stop);
    const up = ahead.findIndex((j) => h[j] >= then.target);
    let want = ['none', 20, c[i + 20]];
    if (down >= 0 && (up < 0 || down < up || (down === up && o[i + 1 + up] < then.target))) want = ['stop', down + 1, Math.min(then.stop, o[i + 1 + down])];
    else if (up >= 0) want = ['goal', up + 1, Math.max(then.target, o[i + 1 + up])];
    if (exit.how !== want[0] || exit.days !== want[1] || Math.abs(exit.gain - 100 * (want[2] / then.close - 1)) > 1e-9) wrong += 1;
  }
  expect(`出場 逐日核對 ${place}`, wrong, 0);
  const ends = app.exitTest(exits, (s) => s.candidate, 20);
  expect(`出場 比例合計 ${place}`, Math.abs(ends.stop + ends.none + ends.goal - 100) < 1e-9 && ends.days >= 1 && ends.days <= 20, true);
  expect(`出場 全部符合時沒有差距 ${place}`, Math.abs(app.exitTest(exits, () => true, 20).edge) < 1e-9, true);
  expect(`出場 沒有符合的 ${place}`, json(app.exitTest(exits, () => false, 20)), json({ hold: 20, dates: 0, count: 0, spans: 0, verdict: 'few' }));
  // 大盤條件：那天的收盤和季線比，強弱兩邊的天數加起來是全部
  const ma = (i) => bench.c.slice(i - 59, i + 1).reduce((a, b) => a + b, 0) / 60;
  expect(`大盤強弱 ${place}`, history.map((x) => x.strong).join(), history.map((x) => bench.c[bench.d.indexOf(x.date)] > ma(bench.d.indexOf(x.date))).join());
  const both = [true, false].map((strong) => app.backtest(history.filter((x) => x.strong === strong), (s) => s.candidate)[0]);
  expect(`大盤強弱 檔次合計 ${place}`, both[0].count + both[1].count, app.backtest(history, (s) => s.candidate)[0].count);
}
const ladder = { o: [100, 100, 80, 100, 130], h: [100, 105, 85, 125, 130], l: [100, 95, 78, 85, 129], c: [100, 100, 82, 110, 130] };
const plan = { close: 100, stop: 90, target: 120 };
// 買進那天之後依序是 ladder 的第幾根
const ends = (...picks) => {
  const r = app.exitOf(Object.fromEntries(Object.entries(ladder).map(([k, a]) => [k, [100, ...picks.map((i) => a[i])]])), 0, plan, picks.length);
  return `${r.how} ${r.days} ${r.gain.toFixed(6)}`;
};
expect('出場 跳空跌破用開盤價', ends(1, 2), 'stop 2 -20.000000');
expect('出場 同一天都碰到算停損', ends(3), 'stop 1 -10.000000');
expect('出場 跳空漲過用開盤價', ends(4), 'goal 1 30.000000');
expect('出場 都沒碰到用最後一天收盤', ends(1, 1), 'none 2 0.000000');

/* ---------- 類股：強弱、同一類的個股與搜尋 ---------- */
expect('題材 不重複列產業', [['晶片、AI、量子', '晶片'], ['晶片', '晶片'], ['', ''], [null, null], ['散熱、5G', '']].map(([themes, sub]) => app.themesOf(themes, sub)).join('｜'), 'AI、量子｜｜｜｜散熱、5G');
for (const place of ['tw', 'us', 'crypto']) {
  const pool = got.filter((s) => s.market === place);
  const date = Math.max(...pool.map((s) => s.date));
  for (const dim of ['sector', 'themes']) {
    const groups = app.groupsIn(pool, dim).map(([name, list]) => ({ name, list, n: list.length }));
    for (const period of ['chg', 'ret20', 'rs60']) {
      const known = (list) => list.filter((s) => s[period] != null && (period !== 'chg' || s.date === date));
      const ranked = app.rankGroups(groups, period, date);
      const label = `${place} ${dim} ${period}`;
      expect(`排行 每一類都有 ${label}`, ranked.map((r) => r.name).sort().join(), groups.filter((g) => known(g.list).length).map((g) => g.name).sort().join());
      expect(`排行 由強到弱 ${label}`, ranked.every((r, i) => !i || ranked[i - 1].value >= r.value), true);
      for (const r of ranked) {
        const list = known(pool.filter((s) => s[dim].split('、').includes(r.name)));
        expect(`排行 數字 ${label} ${r.name}`, [r.value, r.best[period], r.worst[period], r.n].join(), [median(list, (s) => s[period]), Math.max(...list.map((s) => s[period])), Math.min(...list.map((s) => s[period])), r.list.length].join());
      }
    }
  }
  // 每日覆盤的最強與最弱題材，和排行的「當日」是同一個數字
  const moves = app.sectorMoves(pool, 'themes');
  const day1 = app.rankGroups(app.groupsIn(pool, 'themes').map(([name, list]) => ({ name, list, n: list.length })), 'chg', date);
  expect(`題材 當日 ${place}`, moves.list.map((g) => `${g.name} ${g.chg}`).sort().join(), day1.filter((g) => g.list.filter((s) => s.date === date && s.chg != null).length >= 3).map((g) => `${g.name} ${g.value}`).sort().join());
}
const kin = (symbol, value, more) => ({ key: `tw:${symbol}`, market: 'tw', symbol, value, sector: '電子', sub: '半導體', themes: '', group: '', ...more });
const clan = [kin('a', 5, { themes: '散熱、5G', group: '甲' }), kin('b', 9, { themes: '5G' }), kin('c', 7, { themes: '散熱、5G', group: '甲' }), kin('d', 8, { themes: '散熱、5G' }), kin('e', 1, { themes: '散熱', group: '甲' }), kin('f', 3, { themes: '5G', group: '甲' }), { ...kin('g', 99, { themes: '散熱' }), key: 'us:g', market: 'us' }];
const family = app.peersOf(clan[0], clan);
expect('同類 分組', family.groups.map((g) => `${g.tag} ${g.list.map((x) => x.symbol).join('')}`).join('｜'), 'sector:電子 bdcfe｜sub:半導體 bdcfe｜themes:散熱 dce｜themes:5G bdcf｜group:甲 cfe');
expect('同類 預設', [family.nearest.tag, app.peersOf(clan[1], clan).nearest.tag, app.peersOf(clan[6], clan).nearest].join(), 'themes:散熱,themes:5G,');
expect('同類 同集團與同一國的不當預設', [clan[5], { ...clan[0], themes: '七巨頭、5G' }].map((s) => app.peersOf(s, [...clan, ...['h', 'i', 'j'].map((x) => kin(x, 1, { themes: '七巨頭' }))]).nearest.tag).join(), 'themes:5G,themes:5G');
expect('同類 都不到 3 檔', app.peersOf(clan[4], clan.slice(3, 5)).nearest.tag, 'sector:電子');
expect('同類 說不出是哪一類的不算', app.peersOf(kin('x', 1, { sector: '其他', sub: '其他' }), [kin('y', 1, { sector: '其他', sub: '其他' })]).groups.length, 0);
expect('標籤 同名的只列一次', json(app.tagsOf({ sector: '航運', sub: '航運', themes: '散裝航運、航運', group: '長榮' })), json([['sector', ['航運']], ['themes', ['散裝航運']], ['group', ['長榮']]]));
const named = [['tw', '散熱', 18], ['us', '資料中心電力與散熱', 27], ['tw', '散熱模組', 2], ['crypto', 'AI', 13], ['tw', 'AI 伺服器組裝', 14], ['us', 'AI 晶片', 13]].map(([place, name, n]) => ({ market: place, dim: 'themes', name, n }));
expect('搜尋類股', ['散熱', ' ai ', '晶片', '', '沒有'].map((word) => app.findGroups(named, word, 'us').map((g) => g.name).join('/')).join('｜'), '散熱/散熱模組/資料中心電力與散熱｜AI/AI 晶片/AI 伺服器組裝｜AI 晶片｜｜');

/* ---------- 族群輪動 ---------- */
for (const place of ['tw', 'us', 'crypto']) {
  const { d } = closes[`${place}:${{ tw: '^TWII', us: '^GSPC', crypto: 'BTC' }[place]}`];
  const pool = got.filter((s) => s.market === place);
  const step = place === 'crypto' ? 7 : 5;
  const { ends, rows } = app.rotationOf(pool, closes, d, 'sector', place);
  expect(`輪動 日期 ${place}`, ends.join(), Array.from({ length: app.WEEKS }, (_, k) => d.at(-1 - step * (app.WEEKS - 1 - k))).join());
  const on = (s, date) => { const b = closes[s.key]; const i = b.d.findLastIndex((x) => x <= date); return i < 0 ? null : b.c[i]; };
  const middle = (list, from, to) => median(list.filter((s) => on(s, from) && on(s, to)), (s) => 100 * (on(s, to) / on(s, from) - 1));
  const from = (k) => d.at(-1 - step * (app.WEEKS - k));
  for (const r of rows) {
    const list = pool.filter((s) => s.sector === r.name);
    expect(`輪動 檔數 ${place} ${r.name}`, r.n >= 3 && r.n === list.length, true);
    expect(`輪動 每週 ${place} ${r.name}`, r.weeks.map((v) => v.toFixed(6)).join(), r.weeks.map((_, k) => (middle(list, from(k), from(k + 1)) - middle(pool, from(k), from(k + 1))).toFixed(6)).join());
    expect(`輪動 近 4 週 ${place} ${r.name}`, [r.before, r.now].map((v) => v.toFixed(6)).join(), [middle(list, from(0), from(4)), middle(list, from(4), from(8))].map((v) => v.toFixed(6)).join());
    expect(`輪動 名次 ${place} ${r.name}`, [r.was, r.rank, r.turn].join(), [1 + rows.filter((x) => x.before > r.before).length, 1 + rows.filter((x) => x.now > r.now).length, r.was - r.rank].join());
  }
  expect(`輪動 升降合計 ${place}`, rows.reduce((total, r) => total + r.turn, 0), 0);
}
expect('輪動 資料不夠長', json(app.rotationOf([], {}, days.slice(0, 30), 'sector', 'tw')), json({ ends: [], rows: [] }));

/* ---------- 自訂條件 ---------- */
const nothing = { chips: {}, closes, disposal: { listed: null, stocks: {} }, dates: app.buildDates([]), basics: {} };
const loaded = { ...nothing, chips: held, disposal: { listed: days.at(-1), stocks: { [want.find((w) => w.market === 'tw').symbol]: { active: true } } }, dates: book };
const passing = (rules, place, source) => got.filter((s) => s.market === place && app.meets(s, app.rulesFor(app.readRules(rules), place), app.moreOf(s, source))).map((s) => s.symbol).join();
const plain = (place, test) => want.filter((w) => w.market === place).filter(test).map((w) => w.symbol).sort().join();
const sorted = (text) => text.split(',').sort().join();
const near = { gap20: (w) => 100 * (w.close / w.ma20 - 1), gap60: (w) => 100 * (w.close / w.ma60 - 1), high: (w) => 100 * (w.close / w.hi20 - 1) };
for (const place of ['tw', 'us', 'crypto']) {
  for (const key of ['score', 'rsi', 'volr', 'chg', 'ret20', 'rs20', 'rs60', 'atrp', 'gap20', 'gap60', 'high']) {
    const of = near[key] || ((w) => w[key]);
    const values = want.filter((w) => w.market === place).map(of).filter((v) => v != null).sort((a, b) => a - b);
    const [min, max] = [values[Math.floor(values.length * 0.3)], values[Math.floor(values.length * 0.8)]];
    expect(`條件 ${place} ${key}`, sorted(passing([{ key, min, max }], place, nothing)), plain(place, (w) => of(w) != null && of(w) >= min && of(w) <= max));
    expect(`條件 ${place} ${key} 只有上限`, sorted(passing([{ key, max }], place, nothing)), plain(place, (w) => of(w) != null && of(w) <= max));
  }
  expect(`條件 ${place} 候選`, sorted(passing([{ key: 'candidate' }], place, nothing)), plain(place, (w) => w.candidate));
  expect(`條件 ${place} 型態`, sorted(passing([{ key: 'setup', list: ['過熱', '空頭走勢', '沒有這種'] }], place, nothing)), plain(place, (w) => ['過熱', '空頭走勢'].includes(w.setup)));
  expect(`條件 ${place} 沒填範圍`, sorted(passing([{ key: 'rsi' }, { key: 'setup' }], place, nothing)), plain(place, () => true));
}
const chipOf = (w) => calcs.chipsum.fn(calcs.chips.fn(chips, sets.tw, [w]))[0];
market = 'tw';
const spans = new Set();
for (const [key, size, of] of [['foreign', 2, (c) => c.foreignn], ['trust', 2, (c) => c.trustn], ['share', 0.1, (c) => c.totalp]]) {
  for (const [min, max] of [[size, null], [null, -size]]) {
    const list = plain('tw', (w) => { const c = chipOf(w); const v = c && of(c); return v != null && (min == null || v >= min) && (max == null || v <= max); });
    spans.add(list ? '有符合' : `${key} 沒有符合`);
    expect(`條件 籌碼 ${key} ${min} ${max}`, sorted(passing([{ key, min, max }], 'tw', loaded)), list);
  }
}
expect('籌碼條件要有符合的', [...spans].join(), '有符合');
expect('不是處置股', passing([{ key: 'free' }], 'tw', loaded).split(',').length, want.filter((w) => w.market === 'tw').length - 1);
expect('沒有載入就不算符合', [passing([{ key: 'free' }], 'tw', nothing), passing([{ key: 'foreign', min: 1 }], 'tw', nothing), passing([{ key: 'quiet', min: 1 }], 'us', nothing)].join(), ',,');
expect('這個市場沒有的條件不套用', sorted(passing([{ key: 'free' }, { key: 'foreign', min: 3 }], 'us', nothing)), plain('us', () => true));
const broken = [null, 3, { key: 'nope' }, { key: 'rsi', min: '50', max: 70 }, { key: 'rsi', min: 1 }, { key: 'constructor' }, { key: 'setup', list: ['過熱', 5, '沒有'] }];
expect('壞掉的條件', json(app.readRules(broken)), json([{ key: 'rsi', min: null, max: 70, list: [] }, { key: 'setup', min: null, max: null, list: ['過熱'] }]));
expect('壞掉的存檔', [null, '', '{', '{}', '[1,null,{"name":"x"},{"name":" ","rules":[{"key":"free"}]}]'].map((t) => app.readScreens(t).length).join(), '0,0,0,0,0');
const kept = app.EXAMPLES.reduce((list, x) => app.putScreen(list, x.name, app.readRules(x.rules)), []);
expect('存檔讀回來相同', json(app.readScreens(json(kept))), json(kept));
expect('同名蓋過去', json(app.putScreen(kept, kept[1].name, [app.newRule('score')]).map((x) => x.rules.length)), json([3, 1, 2]));
expect('條件的文字', kept[0].rules.map(app.ruleText).concat(app.ruleText({ key: 'high', min: -2, max: null, list: [] })).join('｜'), 'RSI 14 50 到 70｜外資連買至少 3 天｜不是處置股｜離 20 日高點至少 −2%');

/* ---------- 基本面 ---------- */
const basics = app.buildBasics([
  { kind: 'revenue', code: 'tw0', d: [202512, 202601, 202611, 202612, 202701], v: [1000, 800, 1100, 2000, 1000], ytd: [null, null, 5, 6.5, 25] },
  { kind: 'revenue', code: 'tw1', d: '[202511,202610,202611]', v: '[0,400,500]', ytd: '[null,null,null]' },
  { kind: 'eps', code: 'tw0', d: [20253, 20262, 20263], v: [5, 4, 6.5], margin: [10, null, 12.5] },
  { kind: 'eps', code: 'tw1', d: [20261], v: [-1.2], margin: [null] },
  { kind: 'holders', code: 'tw0', d: [20261224, 20261231], big: [60, 61.5], top: [50, 49], n: [1000, 990] },
  { kind: 'holders', code: 'tw1', d: [20261231], big: [40], top: [30], n: [500] },
  { kind: 'value', market: 'tw', day: 20261231, code: ['tw0', 'tw2'], pe: [15.5, null], yield: [3.2, 0], pb: [1.8, 0.7] },
]);
expect('基本面 營收', json(basics.tw0.sales), json({ month: 202701, amount: 1e6, yoy: 25, mom: -50, ytd: 25 }));
expect('基本面 去年沒有營收', json(basics.tw1.sales), json({ month: 202611, amount: 5e5, yoy: null, mom: 25, ytd: null }));
expect('基本面 每股盈餘', json([basics.tw0.report, basics.tw1.report]), json([{ quarter: 20263, eps: 6.5, was: 5, margin: 12.5 }, { quarter: 20261, eps: -1.2, was: null, margin: null }]));
expect('基本面 大戶', json([basics.tw0.held, basics.tw1.held]), json([{ day: 20261231, before: 20261224, big: 61.5, bigChg: 1.5, top: 49, topChg: -1, people: 990, peopleChg: -10 }, { day: 20261231, before: null, big: 40, bigChg: null, top: 30, topChg: null, people: 500, peopleChg: null }]));
expect('基本面 本益比', json([basics.tw0, basics.tw1, basics.tw2].map((b) => [b.pe, b.yield, b.pb, b.valued])), json([[15.5, 3.2, 1.8, 20261231], [null, null, null, null], [null, 0, 0.7, 20261231]]));
expect('基本面 沒有資料', json(app.buildBasics([])), '{}');
expect('季別與月份', [20261, 20262, 20263, 20264].map(app.quarterText).concat(app.monthText(202611)).join(), '2026 年第一季,2026 年上半年,2026 年前三季,2026 年全年,2026 年 11 月');
const rich = { ...nothing, basics };
expect('基本面條件', [[{ key: 'pe', max: 20 }], [{ key: 'yoy', min: 10 }, { key: 'margin', min: 12 }], [{ key: 'eps', max: 0 }], [{ key: 'yield', max: 0 }], [{ key: 'big', min: 40 }], [{ key: 'ytd', min: 30 }]].map((rules) => passing(rules, 'tw', rich).split(',').sort().join('+')).join(), 'tw0,tw0,tw1,tw2,tw0+tw1,');

/* ---------- K 線圖 ---------- */
const lastOf = (ma) => Object.entries(ma).map(([n, line]) => `${n} ${line.at(-1)?.toFixed(6)}`).join('、');
const averagesOn = (c, lengths) => lastOf(Object.fromEntries(lengths.map((n) => [n, [c.slice(-n).reduce((a, b) => a + b, 0) / n]])));
for (const s of got.filter((x) => x.market === 'tw').slice(0, 20)) {
  const k = app.candlesOf(closes[s.key], 60);
  expect(`K 線 ${s.key}`, [k.d.length, k.d.at(-1), k.c.at(-1)].join(), [Math.min(60, closes[s.key].d.length), s.date, s.close].join());
  // 5、10、20、60 日線和 Claude 版的線圖相同，最左邊那一根也有值
  const old = want.find((w) => w.market === 'tw' && w.symbol === s.symbol);
  expect(`均線 ${s.key}`, lastOf(k.ma), lastOf({ 5: [old.ma5], 10: [old.ma10], 20: [old.ma20], 60: [old.ma60] }));
  expect(`均線最左邊 ${s.key}`, Object.values(k.ma).map((line) => line.length === k.d.length && line[0] != null).join(), 'true,true,true,true');
  expect(`K 線漲跌 ${s.key}`, k.chg.at(-1), s.chg);
  // 指標副圖最後一天要和評分用的數值相同，資料不夠的前幾根是空的
  const panes = Object.fromEntries(Object.keys(app.SIGNS).map((key) => [key, app.signOf(closes[s.key], key, 60)]));
  expect(`指標 ${s.key}`, [panes.rsi.lines[0], ...panes.kd.lines].map((x) => x.values.at(-1)).join(), [s.rsi, s.k, s.d].join());
  expect(`指標 MACD ${s.key}`, [panes.macd.columns.at(-1) > 0, panes.macd.lines[0].values.at(-1) > 0].join(), [s.hits[6], s.hits[7]].join());
  const whole = app.signOf(closes[s.key], 'macd', 1e4);
  expect(`指標暖機 ${s.key}`, [whole.columns.length, whole.columns.findIndex((v) => v != null), whole.lo <= 0 && whole.hi >= 0].join(), [closes[s.key].d.length, 33, true].join());
  // 週線：每週一組，和逐日相加的結果比
  const weekly = app.chartOf(closes[s.key], 'week', 'tw');
  const byWeek = new Map();
  closes[s.key].d.forEach((d, i) => {
    const date = new Date(`${String(d).replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    byWeek.set(date.toISOString().slice(0, 10), [...(byWeek.get(date.toISOString().slice(0, 10)) || []), i]);
  });
  const bar = closes[s.key];
  const wanted = [...byWeek.values()].map((list) => [bar.d[list[0]], bar.d[list.at(-1)], bar.o[list[0]], Math.max(...list.map((i) => bar.h[i])), Math.min(...list.map((i) => bar.l[i])), bar.c[list.at(-1)], list.reduce((sum, i) => sum + bar.v[i], 0)].join());
  expect(`週線 ${s.key}`, weekly.d.map((_, i) => [weekly.from[i], weekly.d[i], weekly.o[i], weekly.h[i], weekly.l[i], weekly.c[i], weekly.v[i]].join()).join('|'), wanted.join('|'));
  expect(`週線均線 ${s.key}`, lastOf(weekly.ma), averagesOn(weekly.c, [5, 10, 20]));
}
expect('日期刻度', app.dateTicks(days.slice(-20)).map((t) => t.i).join(), '4,9,14,19');
expect('月份刻度', app.dateTicks(days).map((t) => t.text).join(), '3 月,5 月,7 月,9 月');

/* ---------- 一年份的籌碼 ---------- */
// 籌碼是編的：每天都不同，答案另外照定義從原始數字算
const yearBars = closes['tw:tw1'];
const yearDays = yearBars.d.slice(-120);
const made = (k) => yearDays.map((_, i) => Math.round(900 * Math.sin(i * k) + 300 * Math.sin(i / 3)));
const madeLots = { foreign: made(1.7), trust: made(0.4), dealer: made(2.9), long: made(0.05).map((v) => 5000 + v), short: made(0.9).map((v) => 800 + v) };
const yearRow = (code, kind, keys, from = madeLots) => ({ symbol: `${kind}-${code}`, kind, code, ...Object.fromEntries(keys.map((k) => [k, from[k]])) });
const yearRows = (from) => [{ symbol: 'days-chip', kind: 'days', d: yearDays }, { symbol: 'days-margin', kind: 'days', d: yearDays }, yearRow('tw1', 'chip', ['foreign', 'trust', 'dealer'], from), yearRow('tw1', 'margin', ['long', 'short'], from)];
const year = app.buildPast(yearRows());
expect('籌碼紀錄 日期', json([year.days, year.stocks['tw1'].margin.d]), json([yearDays, yearDays]));
const askYear = app.pastChips(year, closes);
const offset = yearBars.d.length - yearDays.length;
for (const j of [7, 21, 60, 119]) {
  // 第 j 天只能用到 j − 1 天為止的 20 天
  const cutDays = (a) => a.slice(Math.max(0, j - 20), j);
  const want = app.chipSummary(app.chipsOf({ chip: { d: cutDays(yearDays), foreign: cutDays(madeLots.foreign), trust: cutDays(madeLots.trust), dealer: cutDays(madeLots.dealer) }, margin: { d: cutDays(yearDays), long: cutDays(madeLots.long), short: cutDays(madeLots.short) } }, yearBars));
  const got = askYear({ key: 'tw:tw1', i: offset + j });
  expect('籌碼紀錄 只到前一天', json(got), json(want));
  let streak = 0;
  for (let n = j - 1; n >= Math.max(0, j - 20) && Math.sign(madeLots.foreign[n]) === Math.sign(madeLots.foreign[j - 1]); n--) streak += Math.sign(madeLots.foreign[n]);
  expect('籌碼紀錄 連買天數', got.foreign.streak, streak);
  expect('籌碼紀錄 融資增減', got.longChg, madeLots.long[j - 1] - madeLots.long[j - 1 - 5]);
}
expect('籌碼紀錄 天數不夠或沒有紀錄', [askYear({ key: 'tw:tw1', i: offset + 5 }), askYear({ key: 'tw:tw1', i: 100 }), askYear({ key: 'tw:tw2', i: offset + 60 })].join(), ',,');
const holed = { ...madeLots, foreign: madeLots.foreign.map((v, i) => (i === 59 ? null : v)) };
expect('籌碼紀錄 前一天是空的', app.pastChips(app.buildPast(yearRows(holed)), closes)({ key: 'tw:tw1', i: offset + 60 }), null);
const weeks = app.chartOf(yearBars, 'week', 'tw');
const yearList = app.chipsOf(year.stocks['tw1'], yearBars);
app.weekNets(weeks, yearList).forEach((w, i) => {
  const inWeek = yearDays.flatMap((d, j) => (d >= weeks.from[i] && d <= weeks.d[i] ? [madeLots.foreign[j] + madeLots.trust[j] + madeLots.dealer[j]] : []));
  expect('籌碼紀錄 一週合計', w?.total ?? null, inWeek.length && weeks.from[i] >= yearDays[0] ? inWeek.reduce((a, b) => a + b, 0) : null);
});
const halfWeek = weeks.d.findIndex((d, i) => weeks.from[i] < yearDays[3] && d >= yearDays[3]);
const lateYear = yearList.filter((r) => r.date >= yearDays[3]);
expect('籌碼紀錄 半週不算', [app.weekNets(weeks, lateYear)[halfWeek], app.weekNets(weeks, lateYear)[halfWeek + 1] != null].join(), ',true');

/* ---------- 持股總覽 ---------- */
const holding = (key, now, chg, cost, stop, state = 'hold') => ({ key, market: key.split(':')[0], now, chg, cost, stop, state });
const own = [holding('tw:a', 110, 10, 100, 90), holding('tw:b', 50, -50, 80, 60, 'stop'), holding('tw:c', 20, 0, null, 15), holding('us:d', 10, 25, 8, 6), holding('us:gone', null, null, 5, 4, 'gone'), holding('crypto:moved', 9, 1, 5, 4, 'moved'), holding('tw:none', 1, 1, 1, 1)];
const pile = { 'tw:a': 10, 'tw:b': 2, 'tw:c': 5, 'us:d': 4, 'us:gone': 1, 'crypto:moved': 1 };
const part = (r) => r && [r.market ?? '', r.count, r.value, r.day, r.cost, r.gain, r.atStop, r.drop].map((v) => (typeof v === 'number' ? Number(v.toFixed(6)) : v)).join('/');
const overview = app.holdingsOf(own, pile, 30);
// 台股：市值 1100+100+100，最新一天 +100 −100 0，損益 +100 −60，停損時 −100 與（已跌破，用現價）−60，從現在再少 200
expect('持股 分市場', overview.rows.map(part).join('|'), 'tw/3/1300/0/1160/40/-160/-200|us/1/40/8/32/8/-8/-16');
expect('持股 合計換成台幣', part(overview.total), '/4/2500/240/2120/280/-400/-680');
expect('持股 沒算進去的', [overview.held, overview.lost, overview.free, overview.total.unit].join(), '6,2,1,元');
expect('持股 沒有匯率', app.holdingsOf(own, pile, undefined).total, null);
expect('持股 只有一種幣別', [app.holdingsOf(own, { 'us:d': 4 }, undefined).total.unit, part(app.holdingsOf(own, { 'us:d': 4 }).total)].join(), '美元,us/1/40/8/32/8/-8/-16');
expect('持股 都沒填成本', part(app.holdingsOf(own, { 'tw:c': 5 }).total), 'tw/1/100/0/0///');
expect('持股 沒填股數', json(app.holdingsOf(own, {}, 30)), json({ rows: [], total: null, held: 0, lost: 0, free: 0 }));

/* ---------- 自訂條件與股數的同步 ---------- */
const set = (name, min = 50) => ({ name, rules: [{ key: 'rsi', min, max: null, list: [] }] });
const bag = (names, shares = {}) => ({ screens: names.map((x) => (typeof x === 'string' ? set(x) : x)), shares });
expect('條件與股數 讀取', json(app.readExtras(JSON.stringify({ screens: [set('甲'), { name: '', rules: [] }], shares: { 'tw:2330': 1000, 'jp:1': 5, 'us:A': -1, 'us:B': '3', 'crypto:BTC': 0.5 }, other: 1 }))), json(bag(['甲'], { 'tw:2330': 1000, 'crypto:BTC': 0.5 })));
expect('條件與股數 壞掉的內容', [null, '', '[]', '{"screens":3,"shares":"x"}', 'x{'].map((t) => json(app.readExtras(t))).join(), Array(5).fill(json(bag([]))).join());
expect('股數 上限', Object.keys(app.sharesOf(Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`tw:${i}a`, 1])))).length, app.SHARES_MAX);
const steps = [{ type: 'screen', ...set('乙') }, { type: 'shares', key: 'tw:1', n: 3 }, { type: 'screen', ...set('甲', 60) }, { type: 'unscreen', name: '沒有' }, { type: 'shares', key: 'us:X', n: null }];
expect('條件與股數 逐項套用', json(steps.reduce(app.applyExtra, bag(['甲'], { 'us:X': 1 }))), json(bag([set('甲', 60), '乙'], { 'tw:1': 3 })));
expect('條件與股數 存下的修改', json(app.readExtraOps(JSON.parse(JSON.stringify([...steps, { type: 'shares' }, { type: 'screen', name: '空的', rules: [] }, { type: 'cost', key: 'tw:1' }, null])))), json(steps.map((x) => ({ type: x.type, id: undefined, ...x }))));
for (const [a, b] of [[bag(['甲', '乙'], { 'tw:1': 1, 'tw:2': 2 }), bag([set('乙', 70), '丙'], { 'tw:2': 5, 'tw:3': 3 })], [bag([]), bag(['甲'], { 'us:A': 1 })], [bag(['甲'], { 'us:A': 1 }), bag([])], [bag(['甲'], { 'us:A': 1 }), bag(['甲'], { 'us:A': 1 })]]) {
  const sorted = (x) => json({ screens: [...x.screens].sort((p, q) => (p.name < q.name ? -1 : 1)), shares: Object.entries(x.shares).sort() });
  expect('條件與股數 差異套回去', sorted(app.diffExtras(a, b).reduce(app.applyExtra, a)), sorted(b));
}
expect('條件與股數 沒有差異', app.diffExtras(bag(['甲'], { 'us:A': 1 }), bag(['甲'], { 'us:A': 1 })).length, 0);
const joined = app.mergeExtras(bag(['甲', '乙'], { 'tw:1': 1 }), bag(['甲', set('乙', 70), '丙'], { 'tw:1': 9, 'tw:2': 2 }));
expect('條件與股數 併進帳號', json([joined.all, joined.added, joined.left]), json([bag(['甲', '乙', set('乙 2', 70), '丙'], { 'tw:1': 1, 'tw:2': 2 }), 2, bag([])]));
expect('條件與股數 名稱很長時', app.mergeExtras(bag(['一'.repeat(20)]), bag([set('一'.repeat(20), 70)])).all.screens.map((x) => x.name.length <= 20).join(), 'true,true');
const many = app.mergeExtras(bag(Array.from({ length: 19 }, (_, i) => `a${i}`)), bag(['b1', 'b2', 'b3']));
expect('條件與股數 放不下的留著', [many.all.screens.length, many.added, many.left.screens.map((x) => x.name).join('+')].join(), '20,1,b2+b3');

/* ---------- 三個市場一起找個股 ---------- */
const shelf = [['tw', '2330', '台積電', 'TSMC', ''], ['tw', '2303', '聯電', 'UMC', ''], ['tw', '1233', '天仁', '', ''], ['us', 'TSM', 'Taiwan Semiconductor Manufacturing', '', ''], ['us', 'NVDA', 'NVIDIA', '', ''], ['us', 'C', 'Citigroup', '', ''], ['us', 'CAT', 'Caterpillar', '', ''], ['crypto', 'ETH', 'Ethereum', '', ''], ['crypto', 'ETC', 'Ethereum Classic', '', '']]
  .map(([market, symbol, name, en, abbr]) => ({ key: `${market}:${symbol}`, market, symbol, name, en, abbr, score: 50, weight: 1 }));
const found = (word, at = 'tw', most) => app.findStocks(shelf, word, at, most).map((s) => s.symbol).join();
expect('找個股 空白', found('  '), '');
expect('找個股 第一個', ['c', 'eth', '2330', 'nvidia', '輝達', '以太', '台積'].map((w) => found(w).split(',')[0]).join(), 'C,ETH,2330,NVDA,NVDA,ETH,2330');
expect('找個股 開頭相同的在前面', found('23'), '2330,2303,1233');
expect('找個股 兩個市場都有', found('台積'), '2330,TSM');
expect('找個股 目前的市場優先', [found('台積', 'us'), found('T', 'us').split(',')[0]].join('|'), 'TSM,2330|TSM');
expect('找個股 上限與找不到', [found('e', 'tw', 2).split(',').length, found('zzz')].join('|'), '2|');

/* ---------- 自選股的變化提示與帳號同步 ---------- */
// 兩邊的代號寫法不同：site/ 是 tw|2330，這裡是 tw:2330
const colon = (v) => JSON.parse(json(v).replace(/(tw|us|crypto)\|/g, '$1:'));
const rowsOf = (text) => [app.follow(app.readWatch(text), got, closes, {}), watch.follow(watch.parse(text), want, theirs, new Map())];
const [seenA, seenB] = rowsOf(stored);
const today = days[245];
const banned = [app.buildDisposal([list], today).stocks, watch.disposals([list], today)];
const told = new Set();
for (let round = 0; round < 40; round++) {
  // 上次看過的樣子：有的相同、有的不同、有的沒看過
  const before = Object.fromEntries(Object.entries(watch.settle(seenB, {}, banned[1], true)).filter(() => random() < 0.9).map(([k, v]) => [k, { ...v, day: pick(days.slice(200)), ...(random() < 0.3 && { state: pick(['hold', 'stop', 'goal', 'gone']) }), ...(random() < 0.3 && { setup: pick(Object.keys(app.SETUP_COLORS)) }), ...(random() < 0.5 && { ban: !v.ban }) }]));
  for (const [mineBans, theirBans] of [banned, [null, null]]) {
    const brief = (x) => json([x.symbol, x.since, x.what]);
    const news = watch.news(seenB, before, theirBans);
    news.forEach((w) => w.what.forEach((x) => told.add(x.what)));
    expect('變化提示', app.watchNews(seenA, colon(before), mineBans).map(brief).join(), news.map(brief).join());
    for (const all of [false, true]) expect('記下看過的樣子', json(app.settleSeen(seenA, colon(before), mineBans, all)), json(colon(watch.settle(seenB, before, theirBans, all))));
  }
}
need('變化提示', told, ['stop', 'goal', 'setup', 'ban']);
for (const text of [null, '', '{', '[]', '5', '{"a":null,"b":{"state":"hold"},"tw:1":{"state":"hold","setup":"過熱","day":1}}']) expect(`看過的紀錄 ${text}`, json(app.readSeen(text)), json(watch.parseSeen(text)));

const people = Array.from({ length: 110 }, (_, i) => ({ market: pick(['tw', 'us']), symbol: `W${i}`, name: `清單 ${i}`, en: '', day: 20260101, close: 10, atr: 1, cost: null }));
const handful = (n) => people.filter(() => random() < n).map((w) => ({ ...w, cost: random() < 0.4 ? Math.ceil(random() * 50) : null })).slice(0, app.WATCH_MAX);
const keyed = (w) => `${w.market}|${w.symbol}`;
const randomOp = () => {
  const entry = pick(people);
  return pick([{ type: 'put', key: keyed(entry), entry }, { type: 'put', key: keyed(entry), entry, at: Math.floor(random() * 12) }, { type: 'drop', key: keyed(entry) }, { type: 'cost', key: keyed(entry), cost: random() < 0.3 ? null : 12.5 }]);
};
for (let round = 0; round < 60; round++) {
  const [one, two] = [handful(random()), handful(random())];
  const ops = Array.from({ length: 12 }, randomOp);
  const after = [colon(ops).reduce(app.applyOp, one), ops.reduce(watch.apply, one)];
  expect('套用修改', json(after[0]), json(after[1]));
  expect('讀取還沒送出的修改', json(app.readOps(colon([...ops, null, { type: 'x' }, { type: 'drop' }, { type: 'put', entry: 5 }]))), json(colon(watch.parseOps([...ops, null, { type: 'x' }, { type: 'drop' }, { type: 'put', entry: 5 }]))));
  expect('兩份清單的差別', json(app.diffWatch(one, two)), json(colon(watch.diff(one, two))));
  expect('併進帳號', json(app.mergeWatch(one, two)), json(watch.merge(one, two)));
  // 兩台裝置從同一份清單各改一次，不論誰先送到，兩邊的修改都要留著
  const [a, b] = [app.diffWatch(one, one.slice(1)), [{ type: 'cost', key: one[1] && keyed(one[1]).replace('|', ':'), cost: 77 }]];
  const order = [[...a, ...b], [...b, ...a]].map((x) => json(x.reduce(app.applyOp, one)));
  expect('誰先送到都一樣', order[0], order[1]);
  if (one.length > 1) expect('兩邊的修改都在', [one.length - 1, 77].join(), [JSON.parse(order[0]).length, JSON.parse(order[0])[0].cost].join());
}

/* ---------- 覆盤 prompt ---------- */
const NOW = Date.UTC(2026, 8, 17, 21, 20); // 最後一根模擬日線的當天，台北已是隔天清晨
const ago = (hours) => new Date(NOW - hours * 36e5).toISOString();
const track = (count, keys, level, swing) => ({ d: json(days.slice(-count)), ...Object.fromEntries(keys.map((k) => [k, json(Array.from({ length: count }, () => Number((level + (random() - 0.5) * swing).toFixed(2))))])) });
const macro = [
  ...['^TNX', 'DX-Y.NYB', '^VIX', 'TWD=X', 'otc'].map((symbol) => ({ symbol, kind: 'series', ...bars(130, 0) })),
  { symbol: 'turnover', kind: 'days', ...track(40, ['c'], 9000, 4000) },
  { symbol: 'flows', kind: 'days', ...track(40, ['foreign', 'trust', 'dealer', 'total'], 0, 900) },
  { symbol: 'futures', kind: 'days', ...track(40, ['foreign', 'trust', 'dealer'], -2000, 60000) },
  { symbol: 'flows-otc', kind: 'days', ...track(12, ['foreign', 'trust', 'dealer', 'total'], 0, 90) },
  ...['BTC', 'ETH'].map((symbol) => ({ symbol, kind: 'coin', price: 100 + random() * 9e4, chg: (random() - 0.5) * 9, at: ago(1) })),
  { symbol: 'cap', kind: 'cap', usd: 3.21e12, chg: -1.234, at: ago(1), ...track(9, ['btc', 'eth'], 40, 20) },
  { symbol: 'fear', kind: 'fear', ...track(12, ['c'], 50, 80) },
  { symbol: 'funding-BTC', kind: 'funding', rate: 0.0123, oi: 2.345e10, n: 3, at: ago(2) }, { symbol: 'funding-ETH', kind: 'funding', rate: -0.0045, oi: 9e9, at: ago(3) },
  ...Array.from({ length: 9 }, (_, i) => ({ symbol: `sector-${i}`, kind: 'sector', name: `類別 ${i}`, chg: (random() - 0.5) * 12, at: ago(4) })),
  ...[['CPI m/m', 'USD', 'High', 30], ['Unheard Of Survey', 'USD', 'Medium', 3], ['BOJ Policy Rate', 'JPY', 'High', -20], ['Bank Holiday', 'CNY', 'Holiday', -30], ['Bank Holiday', 'USD', 'Holiday', 5], ['Main Refinancing Rate', 'EUR', 'High', -90], ['Old News', 'USD', 'High', 60], ['Retail Sales m/m', 'GBP', 'High', -47]]
    .map(([title, country, impact, hours], i) => ({ symbol: `event-${i}`, kind: 'event', part: 'calendar', title, country, impact, at: ago(hours), forecast: i % 2 && impact !== 'Holiday' ? '0.3%' : '', previous: i % 3 && impact !== 'Holiday' ? '0.2%' : '' })),
  { symbol: 'fomc', kind: 'event', part: 'fomc', title: 'FOMC Rate Decision', country: 'USD', impact: 'High', at: ago(-24 * 40), forecast: '', previous: '' },
  ...[['us', 'us1', -23], ['us', 'us2', -28], ['us', 'us3', -31.2], ['us', 'us4', 20], ['tw', 'tw1', -50], ['tw', 'gone', 10]].map(([market, code, hours], i) => ({ symbol: `earn-${code}`, kind: 'earnings', market, code, at: ago(hours), estimate: i % 2 === 1 })),
  ...['macro', 'trade'].flatMap((topic) => Array.from({ length: 4 }, (_, i) => ({ symbol: `news-${topic}-${i}`, kind: 'news', topic, at: ago(2 + i * 7), title: `${topic} 的標題 ${i}`, url: 'https://example.com/', source: '來源' }))),
];
// 同一份行情只評分一次
const rated = new Map();
const ratedBy = (from) => {
  if (!rated.has(from)) {
    const ready = Object.fromEntries(Object.entries(from).map(([m, list]) => [m, app.openBars(list)]));
    rated.set(from, { ready, stocks: Object.entries(ready).flatMap(([m, list]) => app.analyse(m, list)), all: engine.screen(from) });
  }
  return rated.get(from);
};
// 和 view-review.js 的 composePrompt 相同的組法
const briefOf = (from, rows, form, now) => {
  const known = { ...from, macro: rows, all: ratedBy(from).all };
  const calc = (id) => (known[id] ||= calcs[id].fn(...calcs[id].inputs.map(calc)));
  const data = Object.fromEntries(['cross', 'mood', 'flows', 'flowsOtc', 'leaders', 'heavy', 'news', 'corr'].map((id) => [id, calc(id)]));
  return review.brief(form, { ...data, calendar: review.calendar(rows, known.all, now), known: review.known(rows), futuresNote: review.futuresNote(rows, data.flows), newest: review.newest(known.all) }, now);
};
let briefs = 0;
const lines = new Set();
const brief = (what, { from = sets, rows = macro, form = { slot: 'morning', etf: '', liq: '' }, now = NOW } = {}) => {
  const { ready, stocks } = ratedBy(from);
  const a = app.composeBrief(app.buildReview(rows, ready, stocks), form, now).split('\n');
  const b = briefOf(from, rows, form, now).split('\n');
  briefs += 1;
  expect(`prompt（${what}）的行數`, a.length, b.length);
  b.forEach((line, i) => { lines.add(line); expect(`prompt（${what}）第 ${i + 1} 行`, a[i], line); });
  return a;
};
const without = (test) => macro.filter((r) => !test(r));
const edited = (symbol, change) => macro.map((r) => (r.symbol === symbol ? { ...r, ...change } : r));
const newest = (symbol, key, values) => edited(symbol, { [key]: json([...JSON.parse(macro.find((r) => r.symbol === symbol)[key]).slice(0, -values.length), ...values]) });
brief('完整資料');
for (const slot of Object.keys(app.SLOTS)) brief(`時段 ${slot}`, { form: { slot, etf: '淨流入 1.2 億', liq: '24 小時 2.5 億' } });
brief('沒有總經資料', { rows: [] });
for (const symbol of new Set(macro.map((r) => r.symbol))) brief(`少了 ${symbol}`, { rows: without((r) => r.symbol === symbol) });
const titles = [...new Set([...Object.keys(app.EVENTS), ...Object.keys(review.EVENTS)])];
brief('每一種事件的名稱', { rows: titles.map((title, i) => ({ symbol: `name-${i}`, kind: 'event', part: 'calendar', title, country: 'USD', impact: 'High', at: ago(-1 - i / 60), forecast: '', previous: '' })) });
for (const kind of ['event', 'earnings', 'news', 'sector']) brief(`少了 ${kind}`, { rows: without((r) => r.kind === kind) });
for (const m of Object.keys(sets)) brief(`少了 ${m}`, { from: { ...sets, [m]: [] } });
for (const pair of [[-9, -5], [-5, -9], [5, 9], [9, 5], [-5, 5], [5, -5], [5, 5], [-5, 5000], [0, 7], [7, 0]]) brief(`期貨 ${pair}`, { rows: newest('futures', 'foreign', pair) });
brief('期貨晚四天公布', { rows: edited('futures', { d: json(days.slice(-44, -4)) }) });
brief('少一家交易所', { rows: edited('funding-BTC', { n: 2 }) });
brief('買賣超持平', { rows: newest('flows', 'foreign', [0]) });
brief('成交值晚一天公布', { rows: edited('turnover', { d: json(days.slice(-41, -1)) }) });
brief('市占率逐日上升', { rows: edited('cap', { btc: json([50, 51, 53, 56, 60, 65, 71, 78, 86]) }) });
brief('市占率與恐懼指數只有一天', { rows: macro.map((r) => (r.kind === 'cap' ? { ...r, ...track(1, ['btc', 'eth'], 40, 9) } : r.kind === 'fear' ? { ...r, ...track(1, ['c'], 40, 9) } : r)) });
// 太小的族群與「其他」不列入強弱，上櫃股不列入權值股；加密貨幣的日線比美股少一天
brief('族群與上櫃', { from: { ...sets, tw: sets.tw.slice(0, 80).map((r, i) => ({ ...r, sector: i < 3 ? '兩檔的族群' : i % 6 ? `族群 ${i % 6}` : '其他', ...(i % 10 === 5 && { board: 'tpex', weight: 50 + i }) })) } });
const jump = (r) => ({ ...r, c: json(JSON.parse(r.c).map((v, i, a) => (i === a.length - 1 ? v * 1.5 : v))) });
brief('加密貨幣少一天', { from: { ...sets, us: sets.us.map((r) => (r.symbol === '^IXIC' ? jump(r) : r)), crypto: sets.crypto.map((r) => ({ ...r, ...Object.fromEntries(['d', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, json(JSON.parse(r[k]).slice(0, -1))])) })) } });
brief('月初看上個月底的交割', { now: Date.UTC(2027, 4, 1, 6) });
// 一年之中每 35 小時看一次，涵蓋每個月的結算日與跨年
const few = { tw: sets.tw.slice(0, 3), us: [], crypto: [] };
for (let now = Date.UTC(2026, 11, 28); now < Date.UTC(2027, 11, 20); now += 35 * 36e5) brief(new Date(now).toISOString(), { now, from: few, rows: macro.filter((r) => r.symbol === 'fomc') });
for (let h = 0; h < 24; h++) expect(`${h} 點的時段`, app.slotAt(NOW + h * 36e5), review.slotNow(NOW + h * 36e5));
for (const [part, text] of Object.entries({ 指數: '標普 500（S&P 500）：', 結算: '期權交割（Deribit）', 翻多: '由空翻多', 翻空: '由多翻空', 縮小: '單縮小', 擴大: '單擴大', 沒變: '沒有變化', 持平: '持平', 均值: '20 日均值', 缺行事曆: '經濟數據：缺', 停牌: '%（', 少一家: '這次只有 2 家', 自填: '手動填入）' })) if (![...lines].some((x) => x.includes(text))) expect(`模擬 prompt 的「${part}」`, '沒有出現', '有');

// 兩邊一起錯的話，比對看不出來，所以行事曆的規則另外直接檢查
const agenda = (rows, now, title) => {
  const text = brief(`行事曆 ${title}`, { rows, now }).join('\n');
  const [past, soon, later] = ['過去 36 小時：**', '未來 48 小時：**', '更後面（'].map((x) => text.indexOf(x));
  return { past: text.slice(past, soon), soon: text.slice(soon, later), later: text.slice(later, text.indexOf('**5. ')) };
};
const says = (what, text, want) => expect(`${what}：「${want}」`, text.includes(want) ? '有' : `沒有：${text}`, '有');
const at = (y, m, d, h, min = 0) => Date.UTC(y, m - 1, d, h, min);
const row = (kind, time, more) => ({ symbol: `${kind}-${time}`, kind, at: new Date(time).toISOString(), forecast: '', previous: '', ...more });
const claims = row('event', at(2026, 12, 31, 13, 30), { part: 'calendar', country: 'USD', impact: 'Low', title: 'Unemployment Claims', forecast: '188K', previous: '181K' });
const fomc = row('event', at(2027, 1, 27, 19), { symbol: 'fomc', part: 'fomc', country: 'USD', impact: 'High', title: 'FOMC Rate Decision' });
const lost = agenda([fomc], at(2027, 1, 1, 0), '只剩 FOMC');
for (const part of ['past', 'soon', 'later']) says('行事曆沒抓到', lost[part], '經濟數據：缺');
says('行事曆是上一週的', agenda([claims, fomc], at(2027, 1, 4, 12, 30), '上一週').soon, '經濟數據：缺');
says('行事曆涵蓋到星期六', agenda([claims, fomc], at(2027, 1, 1, 4), '星期五').soon, '行事曆上沒有重要事件');
says('兩天內就換週', agenda([claims, fomc], at(2027, 1, 2, 0), '星期六').soon, '行事曆只到 01/03 13:00');
says('已公布的數據', agenda([claims], at(2026, 12, 31, 14), '剛公布').past, '12/31 21:30｜美國 初領失業救濟金人數，預期 188K，前值 181K，公布結果：缺，請查證');
const earnings = [row('earnings', at(2027, 1, 6, 21, 20), { market: 'us', code: 'NVDA' })];
says('盤後才公布的財報', agenda(earnings, at(2027, 1, 6, 15, 30), '財報前').soon, '01/06（美東）｜NVDA NVDA 財報');
says('公布後的財報', agenda(earnings, at(2027, 1, 6, 22), '財報後').past, '01/06（美東）｜NVDA NVDA 財報，公布結果');
const closed = [row('event', at(2027, 1, 1, 13), { part: 'calendar', country: 'USD', impact: 'Holiday', title: 'Bank Holiday' })];
says('美股還沒過完的假日', agenda(closed, at(2027, 1, 1, 13, 30), '假日當天').soon, '01/01（美東）｜美國銀行假日');
const over = agenda([fomc], at(2027, 1, 29, 11), '開完會 40 小時');
expect('開完的 FOMC 不再列出', over.past.includes('FOMC 利率決策'), false);
says('不知道下一次 FOMC', over.later, '下一次 FOMC 日期：缺');
expect('知道下一次 FOMC', lost.later.includes('下一次 FOMC 日期：缺'), false);
const justOver = agenda([fomc], at(2027, 1, 28, 12), '開完會 17 小時');
says('剛開完的 FOMC', justOver.past, '01/28 03:00｜美國 FOMC 利率決策');
says('剛開完、還不知道下一次', justOver.later, '下一次 FOMC 日期：缺');
says('沒有財報', lost.later, '大型公司財報：近 10 天沒有列出');
// 期貨這次沒有抓到：寫出原因，有舊數字時也寫是哪一天之後要查
const futuresLine = (what, refused, rows) => brief(`期貨${what}`, { rows: [...rows, { symbol: 'futures-note', kind: 'note', refused }] }).find((x) => x.includes('外資臺股期貨未平倉'));
const noFutures = without((r) => r.symbol === 'futures');
says('期貨來源拒絕連線', futuresLine('來源拒絕連線', true, macro), '；期貨資料來源目前拒絕連線，請自行查證 09/17 之後的數字');
says('期貨來源拒絕連線，舊數字也過期了', futuresLine('來源拒絕連線，沒有舊數字', true, noFutures), '（缺）：缺；期貨資料來源目前拒絕連線，請自行查證');
says('期貨因為別的原因沒有抓到', futuresLine('沒有抓到', false, noFutures), '（缺）：缺；期貨資料這次沒有抓到，請自行查證');
expect('期貨抓得到時不寫說明', brief('期貨正常').some((x) => /期貨資料(來源|這次)/.test(x)), false);
says('台指期結算當天早上', agenda([], at(2027, 1, 20, 1), '結算日').soon, '01/20｜台指期與選擇權月結算（推算日');

// 只有 Firebase 版會清掉隔天的自填內容，這裡直接檢查結果
const manual = (text) => json(app.readManual(text, 20270101));
const empty = json({ day: 20270101, etf: '', liq: '' });
expect('當天自填的內容', manual(json({ day: 20270101, etf: ' a b ', liq: 'x'.repeat(99) })), json({ day: 20270101, etf: ' a b ', liq: 'x'.repeat(80) }));
for (const text of [null, '', '{', 'null', '5', '[]', json({ day: 20261231, etf: '1' }), json({ day: 20270101, etf: 5, liq: null })]) expect(`自填的內容 ${text}`, manual(text), empty);

// 權值占比圖：每一檔剛好出現一次，面積照權值分，方塊不重疊也不超出去，寫上去的字都放得下
const wide = (text, size) => [...text].reduce((all, ch) => all + (ch > '\u2e80' ? 1 : 0.6), 0) * size; // 約略的字寬
for (const key of Object.keys(sets)) {
  const pool = app.poolOf(app.analyse(key, app.openBars(sets[key])), key, '');
  const rows = app.mapRows([...pool, { ...pool[0], key: 'otc', board: 'tpex', weight: 90 }, { ...pool[0], key: 'none', weight: null }]);
  expect(`${key} 權值圖不含上櫃與沒有權值的個股`, rows.some((s) => ['otc', 'none'].includes(s.key)), false);
  const all = rows.reduce((total, s) => total + s.weight, 0);
  for (const [width, height] of [[1120, 580], [930, 490], [286, 684], [60, 60]]) {
    const what = `${key} 權值圖 ${width}×${height}`;
    const groups = app.buildMap(rows, { width, height, wide });
    const tiles = groups.flatMap((g) => g.tiles);
    expect(`${what} 每檔出現一次`, tiles.flatMap((t) => t.more || [t.stock]).map((s) => s.key).sort().join(), rows.map((s) => s.key).sort().join());
    expect(`${what} 族群名稱`, groups.every((g) => g.tiles.every((t) => (t.more || [t.stock]).every((s) => g.names.includes(s.sector)))), true);
    const crosses = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (const boxes of [groups, tiles].map((list) => list.map((x) => x.box))) {
      expect(`${what} 不重疊`, boxes.some((a, i) => boxes.slice(0, i).some((b) => crosses(a, b))), false);
      expect(`${what} 不超出去`, boxes.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= width && b.y + b.h <= height), true);
    }
    expect(`${what} 認得出是哪一檔`, groups.every((g) => g.tiles.length === 1 || g.tiles.every((t) => t.more || t.words.length)), true);
    if (width > 900) expect(`${what} 面積照權值`, groups.every((g) => Math.abs(((g.box.w + 6) * (g.box.h + 6)) / ((width + 6) * (height + 6)) - g.weight / all) < 0.01), true);
    expect(`${what} 字放得下`, tiles.every((t) => t.words.every((line) => line.size >= 11.5 && line.text.split('\n').every((x) => wide(x, line.size) <= t.box.w - 5.99)) && t.words.reduce((high, line) => high + line.size * 1.3 * line.text.split('\n').length, 0) <= Math.max(17, t.box.h)), true);
  }
}
expect('漲跌的顏色', [[0.04, 'tw'], [-0.05, 'tw'], [1, 'tw'], [-3, 'tw'], [2, 'us'], [2.9, 'crypto'], [null, 'us']].map(([v, m]) => app.heatOf(v, m)).join(), 'z,d1,u2,d3,u3,u1,z');

/* ---------- 全部台股 ---------- */
// 每 3 檔留 1 檔當熱門股，其餘照 daily/wide.ps1 的格式做成一張表，讀回來要和整份日線都下載時相同
const island = got.filter((s) => s.market === 'tw');
const [inside, outside] = [island.filter((_, i) => i % 3 === 0), island.filter((_, i) => i % 3)];
const abroad = got.filter((s) => s.market !== 'tw');
const fileOf = new Map(opened.tw.map((r) => [r.symbol, r]));
const taiex = opened.tw.find((r) => r.bench);
const scale = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
const sketch = (list) => { const [lo, hi] = [Math.min(...list), Math.max(...list)]; return list.map((v) => scale[hi > lo ? Math.round((63 * (v - lo)) / (hi - lo)) : 32]).join(''); };
const setups = Object.keys(app.SETUP_COLORS);
const firms = island.slice(0, 60);
const maybe = (i, n, v) => (i % n ? v : null);
const books = app.buildBasics([
  ...firms.flatMap(({ symbol }, i) => [
    { kind: 'revenue', code: symbol, d: [202511, 202610, 202611], v: [maybe(i, 7, 1000), 900, 700 + random() * 900], ytd: [null, null, maybe(i, 4, (random() - 0.4) * 50)] },
    { kind: 'eps', code: symbol, d: [20263], v: [(random() - 0.3) * 9], margin: [maybe(i, 5, random() * 40)] },
    { kind: 'holders', code: symbol, d: [20261231], big: [30 + random() * 60], top: [30], n: [500] },
  ]),
  { kind: 'value', market: 'tw', day: 20261231, code: firms.map((s) => s.symbol), pe: firms.map((_, i) => maybe(i, 6, 5 + random() * 40)), yield: firms.map(() => random() * 8), pb: firms.map(() => 0.5 + random() * 4) },
]);
const full = { chips: held, closes, disposal: { listed: days.at(-1), stocks: { [outside[0].symbol]: { active: true } } }, basics: books, dates: app.buildDates(dated, [{ kind: 'dividend', market: 'tw', code: ['tw1'], day: [days.at(-1)], type: ['息'], cash: [1], ref: [null] }]) };
const figures = new Map(island.map((s) => [s.key, app.moreOf(s, full)]));
const column = (of) => island.map((s) => of(s, figures.get(s.key), fileOf.get(s.symbol)) ?? null);
const turned = (s, _, row) => {
  const was = app.rate(row, taiex, row.c.length - 2);
  return was && (was.candidate !== s.candidate || (s.candidate && was.setup !== s.setup)) ? was : null;
};
const sheet = {
  symbol: 'stocks', kind: 'stocks', market: 'tw', setups,
  ...Object.fromEntries(['name', 'abbr', 'board', 'sub', 'themes', 'group', 'date', 'close', 'weight', 'score', 'rsi', 'k', 'volr', 'rs20', 'rs60', 'hi20', 'lo20', 'ma20', 'ma60', 'chg', 'ret20', 'value'].map((k) => [k, column((s) => s[k])])),
  code: column((s) => s.symbol), sector: column((s) => (s.sector === '未分類' ? '' : s.sector)), spark: column((s) => sketch(s.spark)), setup: column((s) => setups.indexOf(s.setup)),
  hits: column((s) => s.hits.reduce((sum, yes, i) => sum + (yes ? 2 ** i : 0), 0)), kd: column((s) => s.d), atr: column((s) => (s.atrp * s.close) / 100),
  was: column((...x) => turned(...x)?.score), wasSetup: column((...x) => { const was = turned(...x); return was && setups.indexOf(was.setup); }),
  foreign: column((_, { chip }) => chip?.foreign.streak), trust: column((_, { chip }) => chip?.trust.streak), share: column((_, { chip }) => chip?.total.share),
  loan: column((s, { chip }) => app.CONDITIONS.loan.of(s, { chip })),
  ...Object.fromEntries(['pe', 'pb', 'yield', 'yoy', 'ytd', 'eps', 'margin', 'big'].map((k) => [k, column((s, more) => app.CONDITIONS[k].of(s, more))])),
};
const tally = (day) => ({ symbol: 'counts', kind: 'counts', day, before: days.at(-2), listed: 205, rated: 200, waiting: 3, young: 1, stopped: 1 });
const nation = app.buildWide([sheet, tally(days.at(-1))], opened.tw, inside);
const everyone = [...abroad, ...inside, ...nation.stocks];
expect('全部台股 檔數', nation.stocks.length, outside.length);
for (const s of nation.stocks) {
  const old = mine.get(s.key);
  for (const k of new Set([...Object.keys(old), ...Object.keys(s)])) if (!['spark', 'wide', 'more', 'en'].includes(k)) expect(`全部台股 ${s.symbol} ${k}`, Array.isArray(s[k]) ? s[k].join() : s[k], Array.isArray(old[k]) ? old[k].join() : old[k]);
  const [lo, hi] = [Math.min(...old.spark), Math.max(...old.spark)];
  expect(`全部台股 ${s.symbol} 小走勢圖`, s.spark.length === old.spark.length && s.spark.every((v, i) => hi === lo || Math.abs(v / 63 - (old.spark[i] - lo) / (hi - lo)) < 0.009), true);
}
// 大盤概況：全部台股和熱門股分開算，美股與加密貨幣不受影響
const [split, before3] = [app.buildRegimes(opened, everyone), app.buildRegimes(opened, [...abroad, ...inside])];
expect('大盤概況 全部台股', json(split.all), json(regimes.tw));
expect('大盤概況 其他', json({ ...split, all: undefined }), json(before3));
expect('只看熱門股', [app.poolOf(everyone, 'tw', '', true), app.poolOf(everyone, 'tw', ''), app.poolOf(everyone, 'us', '', true)].map((x) => x.length).join(), [inside.length, island.length, abroad.filter((s) => s.market === 'us').length].join());
// 今天的變化：兩邊合起來要和全部一起算相同，沒有跟上最新一天時不列
const turns = (rows) => rows.map((x) => json(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))).sort().join();
expect('全部台股 今天的變化', turns([...app.buildChanges({ tw: opened.tw }, inside), ...nation.changes]), turns(app.buildChanges({ tw: opened.tw }, island)));
expect('全部台股 變化的種類', ['in', 'out', 'setup'].every((kind) => nation.changes.some((x) => x.kind === kind)), true);
expect('全部台股 停在前一天', app.buildWide([sheet, tally(days.at(-2))], opened.tw, inside).changes.length, 0);
expect('沒有全部台股的資料', [app.buildWide([], opened.tw, inside), app.buildWide([sheet], opened.tw, inside), app.buildWide([sheet, tally(days.at(-1))], [], inside)].map((x) => [x.stocks.length, x.counts].join()).join('|'), '0,|0,|0,');
// 美股與加密貨幣的做法相同，表裡沒有只有台股才有的欄位。成交值是 20 天的平均，單位是萬美元：美股的成交量是股數，加密貨幣的已經是千美元
const OTHERS = {
  us: { whole: 'stocks', columns: [], isHot: (s, i) => i % 5 === 0 || ['dow', 'ndx', 'sox'].some((k) => s[k] != null), worth: (v, c) => (c * v) / 1e4 },
  crypto: { whole: 'coins', columns: ['abbr', 'group'], isHot: (_, i) => i % 3 === 0, worth: (v) => v / 10 },
};
for (const [place, { whole, columns, isHot, worth }] of Object.entries(OTHERS)) {
  const all = got.filter((s) => s.market === place);
  const [near, far] = [all.filter(isHot), all.filter((s, i) => !isHot(s, i))];
  const rows = new Map(opened[place].map((r) => [r.symbol, r]));
  const bench = opened[place].find((r) => r.bench);
  const column = (of) => all.map((s) => of(s) ?? null);
  const turned = (s) => { const row = rows.get(s.symbol); const was = app.rate(row, bench, row.c.length - 2); return was && (was.candidate !== s.candidate || (s.candidate && was.setup !== s.setup)) ? was : null; };
  const table = {
    kind: 'stocks', market: place, setups,
    ...Object.fromEntries(['name', 'board', 'sub', 'themes', ...columns, 'date', 'close', 'weight', 'score', 'rsi', 'k', 'volr', 'rs20', 'rs60', 'hi20', 'lo20', 'ma20', 'ma60', 'chg', 'ret20', 'value'].map((k) => [k, column((s) => s[k])])),
    code: column((s) => s.symbol), sector: column((s) => (s.sector === '未分類' ? '' : s.sector)), spark: column((s) => sketch(s.spark)), setup: column((s) => setups.indexOf(s.setup)),
    hits: column((s) => s.hits.reduce((sum, yes, i) => sum + (yes ? 2 ** i : 0), 0)), kd: column((s) => s.d), atr: column((s) => (s.atrp * s.close) / 100),
    was: column((s) => turned(s)?.score), wasSetup: column((s) => { const was = turned(s); return was && setups.indexOf(was.setup); }),
  };
  const made = app.buildWide([table, { ...tally(bench.d.at(-1)), before: bench.d.at(-2) }], opened[place], near, place);
  expect(`${place} 全部 檔數`, [made.stocks.length, far.length > 20].join(), [far.length, true].join());
  for (const s of made.stocks) {
    const old = mine.get(s.key);
    for (const k of Object.keys(old)) if (!['spark', 'en'].includes(k)) expect(`${place} 全部 ${s.symbol} ${k}`, Array.isArray(s[k]) ? s[k].join() : s[k], Array.isArray(old[k]) ? old[k].join() : old[k]);
  }
  for (const s of all) { const { c, v } = rows.get(s.symbol); expect(`${place} 成交值 ${s.symbol}`, s.value, v.slice(-20).reduce((sum, x, i) => sum + worth(x, c.slice(-20)[i]), 0) / 20); }
  expect(`${place} 全部 今天的變化`, turns([...app.buildChanges({ [place]: opened[place] }, near), ...made.changes]), turns(app.buildChanges({ [place]: opened[place] }, all)));
  // 大盤概況：全部、只有熱門的，以及美股的四個指數。指數不分熱門，選了就是全部的成分股
  const mix = [...got.filter((s) => s.market !== place), ...near, ...made.stocks];
  const [after, hotOnly] = [app.buildRegimes(opened, mix), app.buildRegimes(opened, [...got.filter((s) => s.market !== place), ...near])];
  expect(`大盤概況 ${place} 全部`, json(after[whole]), json(regimes[place]));
  expect(`大盤概況 ${place} 熱門`, json([after[place], after.all ?? null]), json([hotOnly[place], null]));
  for (const key of Object.keys(app.INDEXES)) {
    expect(`大盤概況 ${place} ${key}`, json(after[key]), json(regimes[key]));
    const names = (list) => list.map((s) => `${s.symbol} ${s.weight}`).sort().join();
    expect(`${key} 的全部成分股`, [true, false].map((only) => names(app.poolOf(mix, 'us', key, only))).join('|'), Array(2).fill(names(app.poolOf(got, 'us', key))).join('|'));
  }
  // 籌碼與基本面只有台股有。除權息與財報日，美股連熱門以外的都有，而且和熱門的算法相同
  const soon = app.taipeiDay(Date.now() + 5 * 86400000);
  const [first, second] = made.stocks;
  const book = { ...full, dates: app.buildDates([], [
    { kind: 'dividend', market: place, code: [first.symbol], day: [soon], type: ['息'], cash: [1], ref: [null] }, { kind: 'results', market: place, code: [second.symbol], day: [app.taipeiDay(Date.now() + 9 * 86400000)], estimate: [1] },
  ]) };
  const figure = (key, s) => app.CONDITIONS[key].of(s, app.moreOf(s, book)) ?? null;
  expect(`${place} 成交值條件`, ['value', 'dollars'].map((k) => [app.CONDITIONS[k].markets.includes(place), figure(k, first) === first.value]).join(), 'false,true,true,true');
  expect(`${place} 沒有籌碼與基本面`, Object.keys(app.CONDITIONS).filter((k) => app.CONDITIONS[k].now && k !== 'quiet').every((k) => made.stocks.every((s) => figure(k, s) == null)), true);
  expect(`${place} 離除權息或財報幾天`, [first, second, made.stocks[2], near[0]].map((s) => figure('quiet', s)).join(), [...[first, second].map((s) => { const { next, result } = app.datesOf(s, book.dates); return (next || result).left; }), Infinity, ''].join());
}
// 自訂條件：籌碼與基本面用表裡的數字，每一項都要和一檔一檔算的相同
const figure = (key, s) => app.CONDITIONS[key].of(s, app.moreOf(s, full)) ?? null;
for (const key of Object.keys(app.CONDITIONS).filter((k) => k !== 'quiet')) {
  for (const s of nation.stocks) expect(`全部台股 ${s.symbol} 條件 ${key}`, figure(key, s), figure(key, mine.get(s.key)));
  expect(`全部台股 條件 ${key} 要有不同的數字`, new Set(nation.stocks.map((s) => figure(key, s))).size > 1, true);
}
expect('全部台股 沒有財報日', [...new Set(nation.stocks.map((s) => figure('quiet', s)))].join(), '');
// 成交值：近 20 日每天的收盤乘張數，單位是萬元
for (const s of island.slice(0, 30)) { const r = fileOf.get(s.symbol); expect(`成交值 ${s.symbol}`, s.value, r.c.slice(-20).reduce((sum, c, i) => sum + c * 1000 * r.v.slice(-20)[i], 0) / 20 / 1e4); }
// 一檔的明細：和整份下載的相同，比清單新的日子先不用
const lumps = { foreign: lotsOf(20, 900), trust: lotsOf(20, 90), dealer: lotsOf(20, 50) };
const fileFor = (symbol) => { const r = fileOf.get(symbol); return { symbol, got: days.at(-1), ...Object.fromEntries(['d', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, r[k]])), chip: { d: days.slice(-20), ...lumps }, margin: { d: days.slice(-20), long: lumps.foreign.map(Math.abs), short: lumps.trust.map(Math.abs) }, eps: { d: [20261], v: [-1.2], margin: [null] }, value: { d: [20261231], pe: [null], yield: [0], pb: [0.7] } }; };
const [whole3, short3] = [days.at(-1), days.at(-2)].map((day) => app.detailOf(fileFor('tw2'), day));
expect('明細 日線', json(whole3.bars), json(closes['tw:tw2']));
expect('明細 籌碼', json(whole3.chips), json(fileFor('tw2')).replace(/.*"chip":/, '{"chip":').replace(/,"eps".*/, '}'));
expect('明細 基本面', json(whole3.basics), json(app.basicsOf({ eps: { d: [20261], v: [-1.2], margin: [null] }, value: { day: 20261231, pe: null, yield: 0, pb: 0.7 } })));
expect('明細 少一天', [short3.bars.d.at(-1), short3.bars.c.length, short3.chips.chip.foreign.length, short3.chips.margin.short.length].join(), [days.at(-2), closes['tw:tw2'].c.length - 1, 19, 19].join());
expect('明細 只有日線', json(app.detailOf(Object.fromEntries(['d', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, fileOf.get('tw2')[k]])), days.at(-1))), json({ bars: closes['tw:tw2'], chips: {}, basics: null }));
// 自選股：日線還沒下載時不知道有沒有分割，這段時間不提示，也不把樣子記下來
const mark = nation.stocks.filter((s) => fileOf.get(s.symbol).d.includes(days.at(-9))).slice(0, 12);
const pinned = mark.map((s, i) => ({ market: 'tw', symbol: s.symbol, name: s.name, en: '', day: days.at(-9), close: closes[s.key].c[closes[s.key].d.indexOf(days.at(-9))] * (i % 3 ? 1 : 2), atr: (s.atrp * s.close) / 100, cost: i % 2 ? s.close * 1.5 : null }));
const [later, sooner] = [closes, {}].map((known) => app.follow(pinned, everyone, known, {}));
const last3 = Object.fromEntries(later.map((w) => [w.key, { day: days.at(-9), state: 'hold', setup: '沒有這種', ban: false }]));
expect('自選股 日線到了', json(later.map(({ stock: _, ...w }) => w)), json(app.follow(pinned, got, closes, {}).map(({ stock: _, ...w }) => w)));
expect('自選股 換算過的', later.map((w) => w.state === 'moved').join(), pinned.map((_, i) => i % 3 === 0).join());
expect('自選股 日線沒到', [sooner.every((w) => w.unsure), later.some((w) => w.unsure), app.watchNews(sooner, last3, {}).length, app.watchNews(later, last3, {}).length].join(), [true, false, 0, pinned.length].join());
expect('自選股 先不記', json(app.settleSeen(sooner, last3, {}, true)), json(last3));
// 除權息：兩份都有的個股用 macro 的，只有全部台股那一份有的也找得到
const pay = (code, day) => ({ kind: 'dividend', market: 'tw', code, day, type: code.map(() => '息'), cash: code.map(() => 1), ref: code.map(() => null) });
const both = app.buildDates([pay(['a', 'a'], [20260101, 20260201])], [pay(['a', 'b'], [20250101, 20260301])]);
expect('除權息 合併', json([both.dividends.markets, both.dividends.stocks['tw:a'].map((x) => x.day), both.dividends.stocks['tw:b'].map((x) => x.day), both.results.markets]), json([['tw', 'wide'], [20260101, 20260201], [20260301], []]));
expect('除權息 補上金額', json(app.buildDates([{ ...pay(['a', 'a'], [20260301, 20260302]), cash: [null, null] }], [pay(['a', 'a'], [20260301, 20260401])]).dividends.stocks['tw:a'].map((x) => [x.day, x.cash])), json([[20260301, 1], [20260302, null]]));

// 免費額度用完的提示：恢復時間和手算的比。左邊是世界標準時間，台北加 8 小時；2027 年的美國夏令時間是 3/14 到 11/7
for (const [at, back] of [
  ['2027-01-02T07:09Z', '下午 4'], ['2027-01-02T07:59Z', '下午 4'], ['2027-01-02T08:00Z', '明天下午 4'], ['2027-01-02T15:59Z', '明天下午 4'], ['2027-01-02T16:00Z', '下午 4'],
  ['2027-07-01T06:59Z', '下午 3'], ['2027-07-01T07:00Z', '明天下午 3'],
  ['2027-03-14T07:30Z', '下午 4'], ['2027-03-14T08:30Z', '明天下午 3'], ['2027-11-07T06:30Z', '下午 3'], ['2027-11-07T07:30Z', '明天下午 4'],
]) expect(`額度恢復 ${at}`, app.quotaText(Date.parse(at)), `今天的免費額度用完了，通常${back} 點左右恢復`);

// 模擬行情要涵蓋每一種型態與規則，否則相同也證明不了什麼
for (const name of Object.keys(app.SETUP_COLORS)) if (!want.some((r) => r.setup === name)) expect('模擬行情的型態', `沒有「${name}」`, '有');
hit.forEach((n, i) => { if (!n || n === want.length) expect(`模擬行情的規則 ${i + 1}`, '只有一種結果', '有符合也有不符合'); });

console.log(`${bad ? 'FAIL' : 'ok'}    ${want.length} 檔、${markets.length} 個大盤，${want.filter((r) => r.candidate).length} 檔候選，${entries.length} 檔自選股，${briefs} 份 prompt，${bad} 處不同`);
process.exitCode = bad ? 1 : 0;
