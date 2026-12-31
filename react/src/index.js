// 波段雷達 Swing Radar｜src/index.js
// 安裝與執行的方法在專案根目錄 README.md 的「React 版」
import { StrictMode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider, useDispatch, useSelector } from 'react-redux';
import { combineReducers, configureStore, createAsyncThunk, createSelector, createSlice } from '@reduxjs/toolkit';
import axios from 'axios';
import { Alert, Button, Card, ConfigProvider, Descriptions, Drawer, Empty, Flex, Input, List, Result, Segmented, Select, Skeleton, Statistic, Tabs, Tag, Typography, theme } from 'antd';
import zhTW from 'antd/locale/zh_TW';

/* ========== 設定 ========== */
const PROJECT = process.env.REACT_APP_FIREBASE_PROJECT;
const QUERY_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents:runQuery`;
const HOUR = 36e5;
const DAY = 24 * HOUR;
const STALE = 3 * HOUR;
const CHART_BARS = 120;

const MARKETS = { tw: '台股', us: '美股', crypto: '加密貨幣' };
const DATASETS = { ...MARKETS, ratings: '法人評級', macro: '總經、籌碼與行事曆' };
const INDEXES = {
  dow: { symbol: '^DJI', weight: 'dow', name: '道瓊工業' },
  sp500: { symbol: '^GSPC', weight: 'weight', name: 'S&P 500' },
  ndx: { symbol: '^IXIC', weight: 'ndx', name: '那斯達克 100' },
  sox: { symbol: '^SOX', weight: 'sox', name: '費城半導體' },
};
const DIMENSIONS = { sector: '族群', themes: '題材', group: '集團' };
const SORTS = { score: '分數', chg: '今日漲跌', ret20: '20 日漲跌', rs60: '60 日相對強弱', volr: '量比', weight: '權值' };

const PASS = 70;
const CANDIDATE_SETUPS = ['帶量突破', '拉回月線', '多頭續強'];
const SETUP_COLORS = { 帶量突破: 'volcano', 拉回月線: 'blue', 多頭續強: 'geekblue', 低檔轉強: 'cyan', 過熱: 'gold', 空頭走勢: 'default', 無明確型態: 'default' };
const RULES = [
  ['趨勢', '收盤站上月線（20 日）', 8],
  ['趨勢', '5 日 > 10 日 > 20 日線', 8],
  ['趨勢', '月線在季線（60 日）之上', 8],
  ['趨勢', '月線上揚', 8],
  ['趨勢', '季線上揚', 8],
  ['動能', 'RSI 落在 50 到 70', 10],
  ['動能', 'MACD 柱狀為正', 5],
  ['動能', 'DIF 在零軸之上', 5],
  ['動能', 'K 值在 D 值之上', 5],
  ['量能', '5 日均量大於 20 日均量', 7],
  ['量能', '20 日內上漲量大於下跌量', 8],
  ['相對強弱', '近 20 日贏過基準', 8],
  ['相對強弱', '近 60 日贏過基準', 12],
  ['過熱扣分', '高於月線超過 3 倍 ATR 或 RSI 超過 80', -15],
];

/* ========== 模型：指標與評分 ========== */
const last = (a, back = 0) => a[a.length - 1 - back];
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v || []);
const change = (c, n) => (c.length > n ? 100 * (last(c) / last(c, n) - 1) : null);

const sma = (a, n) => {
  let s = 0;
  return a.map((x, i) => {
    s += x;
    if (i >= n) s -= a[i - n];
    return i >= n - 1 ? s / n : null;
  });
};
const ema = (a, n) => {
  const k = 2 / (n + 1);
  const out = [];
  a.forEach((x, i) => out.push(i ? out[i - 1] + k * (x - out[i - 1]) : x));
  return out;
};

function indicators({ c, h, l, v }) {
  const x = { ma: {}, v5: sma(v, 5), v20: sma(v, 20) };
  for (const n of [5, 10, 20, 60]) x.ma[n] = sma(c, n);
  const e12 = ema(c, 12);
  const e26 = ema(c, 26);
  const dif = c.map((_, i) => e12[i] - e26[i]);
  const dea = ema(dif, 9);
  x.dif = last(dif);
  x.hist = last(dif) - last(dea);

  // RSI 14 與 ATR 14（Wilder）
  let gain = 0;
  let loss = 0;
  let range = 0;
  for (let i = 1; i < c.length; i++) {
    const up = Math.max(c[i] - c[i - 1], 0);
    const down = Math.max(c[i - 1] - c[i], 0);
    const tr = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    if (i <= 14) {
      gain += up / 14;
      loss += down / 14;
      range += tr / 14;
    } else {
      gain = (gain * 13 + up) / 14;
      loss = (loss * 13 + down) / 14;
      range = (range * 13 + tr) / 14;
    }
  }
  x.rsi = gain + loss === 0 ? 50 : (100 * gain) / (gain + loss);
  x.atr = range;

  // KD 9-3-3
  x.k = 50;
  x.d = 50;
  for (let i = 8; i < c.length; i++) {
    const hi = Math.max(...h.slice(i - 8, i + 1));
    const lo = Math.min(...l.slice(i - 8, i + 1));
    x.k = (2 * x.k + (hi === lo ? 50 : (100 * (c[i] - lo)) / (hi - lo))) / 3;
    x.d = (2 * x.d + x.k) / 3;
  }
  return x;
}

// 某日（或之前最近一日）的收盤
const closeAt = (bars, day) => {
  for (let i = bars.d.length - 1; i >= 0; i--) if (bars.d[i] <= day) return bars.c[i];
  return null;
};
const excess = (row, bench, n) => {
  const now = closeAt(bench, last(row.d));
  const then = closeAt(bench, last(row.d, n));
  return now && then ? 100 * (last(row.c) / last(row.c, n) - now / then) : null;
};

function rate(row, bench) {
  const { c, h, l, v } = row;
  const i = c.length - 1;
  if (i < 70) return null;
  const x = indicators(row);
  const { ma, rsi, atr } = x;
  if (!atr) return null;
  const px = c[i];
  let up = 0;
  let down = 0;
  for (let j = i - 19; j <= i; j++) {
    if (c[j] > c[j - 1]) up += v[j];
    else if (c[j] < c[j - 1]) down += v[j];
  }
  const hi20 = Math.max(...h.slice(-20));
  const lo20 = Math.min(...l.slice(-20));
  const prevHigh = Math.max(...h.slice(i - 22, i - 2));
  const volr = x.v20[i] ? x.v5[i] / x.v20[i] : null;
  const rs20 = excess(row, bench, 20);
  const rs60 = excess(row, bench, 60);
  const hot = (px - ma[20][i]) / atr > 3 || rsi > 80;
  const hits = [
    px > ma[20][i],
    ma[5][i] > ma[10][i] && ma[10][i] > ma[20][i],
    ma[20][i] > ma[60][i],
    ma[20][i] > ma[20][i - 5],
    ma[60][i] > ma[60][i - 10],
    rsi >= 50 && rsi <= 70,
    x.hist > 0,
    x.dif > 0,
    x.k > x.d,
    volr >= 1,
    up > down,
    rs20 > 0,
    rs60 > 0,
    hot,
  ];
  const score = Math.max(0, hits.reduce((s, hit, n) => s + (hit ? RULES[n][2] : 0), 0));
  const trend = px > ma[60][i] && hits[2] && hits[4];
  const breakout = [i - 2, i - 1, i].some((j) => c[j] > prevHigh && v[j] >= 1.3 * x.v20[j]);
  let setup = '無明確型態';
  if (hot) setup = '過熱';
  else if (px < ma[20][i] && ma[20][i] < ma[60][i]) setup = '空頭走勢';
  else if (breakout && px > prevHigh && px > ma[20][i]) setup = '帶量突破';
  else if (trend && px >= ma[20][i] && Math.min(...l.slice(-3)) <= ma[20][i] + 0.5 * atr) setup = '拉回月線';
  else if (trend && hits[1]) setup = '多頭續強';
  else if (ma[5][i] > ma[20][i] && ma[5][i - 5] <= ma[20][i - 5] && px > ma[20][i]) setup = '低檔轉強';
  const tail = (a) => a.slice(-CHART_BARS);
  return {
    score, setup, hits, rsi, volr, rs20, rs60, hi20, lo20, k: x.k, d: x.d,
    candidate: score >= PASS && CANDIDATE_SETUPS.includes(setup),
    date: row.d[i], close: px, chg: change(c, 1), ret20: change(c, 20),
    ma20: ma[20][i], ma60: ma[60][i], atrp: (100 * atr) / px, stop: px - 2 * atr, target: px + 4 * atr,
    series: { d: tail(row.d), c: tail(c), ma20: tail(ma[20]), ma60: tail(ma[60]) },
  };
}

const openBars = (rows) => rows.map((r) => ({ ...r, ...Object.fromEntries(['d', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, parse(r[k])])) }));

const analyse = (market, rows) => {
  const bench = rows.find((r) => r.bench);
  if (!bench) return [];
  return rows.filter((r) => r.board !== 'index').flatMap((r) => {
    const rating = rate(r, bench);
    if (!rating) return [];
    const { symbol, name, en = '', abbr = '', board, weight = null, dow = null, ndx = null, sox = null, sub = '', themes = '', group = '' } = r;
    return [{ key: `${market}:${symbol}`, market, symbol, name, en, abbr, board, weight, dow, ndx, sox, sub, themes, group, sector: r.sector || '未分類', ...rating }];
  });
};

// 指數成分股；權值換成占該指數的比重
const poolOf = (stocks, market, index) => {
  const mine = stocks.filter((s) => s.market === market);
  if (market !== 'us' || !index) return mine;
  const field = INDEXES[index].weight;
  return mine.filter((s) => s[field] != null).map((s) => ({ ...s, weight: s[field] }));
};

const regimeOf = (bench, name, pool) => {
  const share = (test) => (pool.length ? (100 * pool.filter(test).length) / pool.length : null);
  return {
    name, date: last(bench.d), close: last(bench.c), chg: change(bench.c, 1),
    on20: last(bench.c) > last(sma(bench.c, 20)), on60: last(bench.c) > last(sma(bench.c, 60)),
    above20: share((s) => s.close > s.ma20), above60: share((s) => s.close > s.ma60),
    picks: pool.filter((s) => s.candidate).length, total: pool.length,
  };
};

const buildRegimes = (sets, stocks) => {
  const out = {};
  for (const market of Object.keys(MARKETS)) {
    const bench = sets[market].find((r) => r.bench);
    if (bench) out[market] = regimeOf(bench, market === 'crypto' ? '比特幣' : bench.name, poolOf(stocks, market));
  }
  for (const [key, { symbol, name }] of Object.entries(INDEXES)) {
    const bench = sets.us.find((r) => r.symbol === symbol);
    if (bench) out[key] = regimeOf(bench, key === 'ndx' ? '那斯達克綜合' : name, poolOf(stocks, 'us', key));
  }
  return out;
};

/* ========== 模型：法人評級 ========== */
const GRADES = ['強力買進', '買進', '持有', '減碼', '賣出'];
const buildRatings = (rows) =>
  Object.fromEntries(rows.map((r) => {
    const votes = [r.strongBuy, r.buy, r.hold, r.sell, r.strongSell].map((v) => v || 0);
    const voters = votes.reduce((s, v) => s + v, 0);
    const avg = voters ? votes.reduce((s, v, i) => s + v * (i + 1), 0) / voters : null;
    return [`${r.market}:${r.symbol}`, {
      adr: r.adr, votes, voters, avg, grade: avg == null ? null : GRADES[Math.min(4, Math.max(0, Math.ceil(avg - 1.5)))],
      target: r.target ?? null, low: r.low ?? null, high: r.high ?? null,
      calls: parse(r.calls).map(([date, firm, grade, , , target]) => ({ date, firm, grade, target })),
    }];
  }));

/* ========== 模型：每日覆盤 ========== */
const GAUGES = [
  ['BTC', 'crypto', '比特幣 BTC'], ['ETH', 'crypto', '以太幣 ETH'], ['^GSPC', 'us', 'S&P 500'], ['^IXIC', 'us', '那斯達克'], ['^SOX', 'us', '費城半導體'], ['^DJI', 'us', '道瓊工業'],
  ['^TWII', 'tw', '加權指數'], ['otc', 'macro', '櫃買指數'], ['^TNX', 'macro', '美國 10 年期公債殖利率'], ['DX-Y.NYB', 'macro', '美元指數 DXY'], ['^VIX', 'macro', 'VIX 恐慌指數'], ['TWD=X', 'macro', '美元兌新台幣'],
];
const COUNTRIES = { USD: '美國', JPY: '日本', CNY: '中國', EUR: '歐元區' };
const EVENTS = {
  'FOMC Rate Decision': 'FOMC 利率決策', 'FOMC Statement': 'FOMC 聲明', 'FOMC Meeting Minutes': 'FOMC 會議紀錄', 'FOMC Press Conference': 'FOMC 記者會',
  'FOMC Economic Projections': 'FOMC 經濟預測', 'Federal Funds Rate': '聯邦基金利率', 'Fed Chair Powell Speaks': 'Fed 主席談話', 'Non-Farm Employment Change': '非農就業人數',
  'ADP Non-Farm Employment Change': 'ADP 就業人數', 'Unemployment Rate': '失業率', 'Unemployment Claims': '初領失業救濟金人數', 'Average Hourly Earnings m/m': '平均時薪月增率',
  'JOLTS Job Openings': 'JOLTS 職缺數', 'Employment Cost Index q/q': '就業成本指數季增率', 'CPI m/m': 'CPI 月增率', 'CPI y/y': 'CPI 年增率', 'Core CPI m/m': '核心 CPI 月增率',
  'PPI m/m': 'PPI 月增率', 'Core PPI m/m': '核心 PPI 月增率', 'Core PCE Price Index m/m': '核心 PCE 物價月增率', 'Prelim GDP q/q': 'GDP 季增率修正值', 'Advance GDP q/q': 'GDP 季增率初值',
  'Final GDP q/q': 'GDP 季增率終值', 'Retail Sales m/m': '零售銷售月增率', 'Core Retail Sales m/m': '核心零售銷售月增率', 'ISM Manufacturing PMI': 'ISM 製造業 PMI',
  'ISM Services PMI': 'ISM 服務業 PMI', 'Flash Manufacturing PMI': '製造業 PMI 初值', 'Flash Services PMI': '服務業 PMI 初值', 'Final Manufacturing PMI': '製造業 PMI 終值',
  'Final Services PMI': '服務業 PMI 終值', 'Chicago PMI': '芝加哥 PMI', 'CB Consumer Confidence': '消費者信心指數', 'Prelim UoM Consumer Sentiment': '密大消費者信心初值',
  'Revised UoM Consumer Sentiment': '密大消費者信心終值', 'Prelim UoM Inflation Expectations': '密大通膨預期初值', 'Durable Goods Orders m/m': '耐久財訂單月增率',
  'Core Durable Goods Orders m/m': '核心耐久財訂單月增率', 'Existing Home Sales': '成屋銷售', 'New Home Sales': '新屋銷售', 'Pending Home Sales m/m': '成屋待完成銷售月增率',
  'Building Permits': '建築許可', 'Empire State Manufacturing Index': '紐約州製造業指數', 'Philly Fed Manufacturing Index': '費城 Fed 製造業指數', 'Crude Oil Inventories': '原油庫存',
  '10-y Bond Auction': '10 年期公債標售', '30-y Bond Auction': '30 年期公債標售', 'BOJ Policy Rate': '日本央行利率決策', 'BOJ Press Conference': '日本央行記者會',
  'Monetary Policy Statement': '貨幣政策聲明', 'Main Refinancing Rate': '歐洲央行利率決策', 'ECB Press Conference': '歐洲央行記者會', 'President Trump Speaks': '川普總統談話',
};

function buildReview(macro, sets, stocks) {
  const find = (symbol) => macro.find((r) => r.symbol === symbol);
  const series = (r, keys) => (r ? parse(r.d).map((date, i) => ({ date, ...Object.fromEntries(keys.map((k) => [k, parse(r[k])[i]])) })) : []);
  const gauges = GAUGES.flatMap(([key, set, name]) => {
    const r = set === 'macro' ? find(key) : sets[set].find((x) => x.symbol === key);
    if (!r) return [];
    const c = parse(r.c);
    const rates = key === '^TNX';
    const move = (n) => (!rates ? change(c, n) : c.length > n ? 100 * (last(c) - last(c, n)) : null);
    const live = set === 'crypto' ? find(key) : null;
    return [{
      key, name, date: last(parse(r.d)), close: last(c), digits: rates || key === 'TWD=X' ? 3 : 2, unit: rates ? '%' : '', moveUnit: rates ? ' 基點' : '%',
      chg: move(1), chg5: move(5), chg20: move(20), live: live?.price ?? null, live24: live?.chg ?? null, liveAt: live?.at ?? null,
    }];
  });

  const cap = find('cap');
  const fear = find('fear');
  const mood = {
    cap: cap?.usd ?? null, capChg: cap?.chg ?? null, btc: cap ? last(parse(cap.btc)) : null, fear: fear ? last(parse(fear.c)) : null,
    fearWeek: fear ? last(parse(fear.c), 7) ?? null : null, funding: find('funding-BTC')?.rate ?? null, at: cap?.at ?? null,
  };

  // 三種資料的公布時間不同，取日期的聯集，缺的留空
  const byDay = (symbol, keys) => new Map(series(find(symbol), keys).map((r) => [r.date, r]));
  const net = byDay('flows', ['foreign', 'trust', 'dealer']);
  const futures = byDay('futures', ['foreign']);
  const turnover = byDay('turnover', ['c']);
  const flows = [...new Set([...net.keys(), ...futures.keys(), ...turnover.keys()])].sort((x, y) => y - x).slice(0, 5)
    .map((date) => ({ foreign: null, trust: null, dealer: null, ...net.get(date), date, futures: futures.get(date)?.foreign ?? null, turnover: turnover.get(date)?.c ?? null }));

  const stockOf = new Map(stocks.map((s) => [s.key, s]));
  const events = macro.flatMap((r) => {
    if (r.kind === 'event') {
      const holiday = r.impact === 'Holiday';
      const place = COUNTRIES[r.country] || r.country;
      return [{ key: r.symbol, at: Date.parse(r.at), high: r.impact === 'High', dateOnly: holiday, title: holiday ? `${place}假日休市` : `${place} ${EVENTS[r.title] || r.title}`, forecast: r.forecast, previous: r.previous }];
    }
    if (r.kind === 'earnings') {
      const at = Date.parse(r.at);
      // 美股盤後公布時台北已是隔天，改用美東日期
      const day = r.market === 'us' ? Math.floor((at - 5 * HOUR) / DAY) * DAY + 15 * HOUR : at;
      const stock = stockOf.get(`${r.market}:${r.code}`);
      return [{ key: r.symbol, at: day, high: (stock?.weight ?? 0) >= 2, dateOnly: true, title: `${stock?.name || r.code} ${r.code} 財報${r.estimate ? '（預估日期）' : ''}`, forecast: '', previous: '' }];
    }
    return [];
  }).sort((a, b) => a.at - b.at);

  const news = macro.filter((r) => r.kind === 'news').map((r) => ({ key: r.symbol, at: Date.parse(r.at), title: r.title, source: r.source, url: /^https:\/\//.test(r.url) ? r.url : null })).sort((a, b) => b.at - a.at);
  return { gauges, mood, flows, events, news };
}

/* ========== 資料：axios 下載與解壓縮 ========== */
const field = (v) => v?.stringValue ?? v?.bytesValue ?? (v?.integerValue == null ? null : Number(v.integerValue));

// 一次查詢取得全部分段，保證是同一個時間點的資料
async function download() {
  if (!PROJECT) throw new Error('還沒有設定專案 ID。請在 react/.env.local 填入 REACT_APP_FIREBASE_PROJECT，再重新啟動');
  const { data } = await axios.post(QUERY_URL, { structuredQuery: { from: [{ collectionId: 'market' }] } }, { timeout: 60000 });
  return data.filter((x) => x.document).map(({ document: { fields: f } }) => ({ market: field(f.market), i: field(f.i), n: field(f.n), sha: field(f.sha), gz: field(f.gz) }));
}

async function unpack(docs, name) {
  const parts = docs.filter((d) => d.market === name).sort((a, b) => a.i - b.i);
  if (!parts.length || parts.length !== parts[0].n || parts.some((p, i) => p.i !== i || p.sha !== parts[0].sha)) throw new Error(`${name} 資料不完整`);
  const blob = new Blob(parts.map((p) => Uint8Array.from(atob(p.gz), (ch) => ch.charCodeAt(0))));
  return (await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).json()).rows;
}

const explain = (e) => {
  if (e.response) return `資料庫回應 ${e.response.status}`;
  if (e.code === 'ECONNABORTED') return '連線逾時';
  return e.code === 'ERR_NETWORK' ? '無法連線到資料庫，請檢查網路' : e.message;
};

/* ========== Redux Toolkit ========== */
const loadRadar = createAsyncThunk('radar/load', async (_, { rejectWithValue }) => {
  try {
    const docs = await download();
    if (!docs.length) throw new Error('資料庫還沒有行情資料');
    const names = Object.keys(DATASETS);
    const results = await Promise.allSettled(names.map((n) => unpack(docs, n)));
    const lost = names.filter((_n, i) => results[i].status === 'rejected');
    if (Object.keys(MARKETS).every((m) => lost.includes(m))) throw new Error('行情資料無法讀取');
    const raw = Object.fromEntries(names.map((n, i) => [n, results[i].value || []]));
    const sets = Object.fromEntries(Object.keys(MARKETS).map((m) => [m, openBars(raw[m])]));
    const stocks = Object.keys(MARKETS).flatMap((m) => analyse(m, sets[m]));
    return { lost, stocks, regimes: buildRegimes(sets, stocks), ratings: buildRatings(raw.ratings), review: buildReview(raw.macro, sets, stocks), loadedAt: Date.now() };
  } catch (e) {
    return rejectWithValue(explain(e));
  }
}, { condition: (_, { getState }) => getState().radar.status !== 'loading' });

const refreshIfStale = () => (dispatch, getState) => {
  const { status, loadedAt } = getState().radar;
  if (status !== 'loading' && Date.now() - loadedAt > STALE) dispatch(loadRadar());
};

const radarSlice = createSlice({
  name: 'radar',
  initialState: { status: 'idle', error: null, loadedAt: 0, lost: [], stocks: [], regimes: {}, ratings: {}, review: null },
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(loadRadar.pending, (state) => { state.status = 'loading'; state.error = null; })
      .addCase(loadRadar.fulfilled, (state, { payload }) => ({ ...state, ...payload, status: 'ready' }))
      .addCase(loadRadar.rejected, (state, { payload, error }) => { state.status = 'failed'; state.error = payload || error.message; });
  },
});

const cleared = { q: '', tag: null, setup: null, only: true, page: 1 };
const uiSlice = createSlice({
  name: 'ui',
  initialState: { market: 'tw', index: '', tab: 'radar', dim: 'sector', sort: 'score', picked: null, open: false, ...cleared },
  reducers: {
    setMarket: (state, { payload }) => { Object.assign(state, cleared, { market: payload, index: '', open: false }); },
    setIndex: (state, { payload }) => { Object.assign(state, { index: payload, tag: null, page: 1 }); },
    setTab: (state, { payload }) => { state.tab = payload; },
    setDim: (state, { payload }) => { state.dim = payload; },
    setPage: (state, { payload }) => { state.page = payload; },
    setFilter: (state, { payload }) => { Object.assign(state, payload, { page: 1 }); },
    showGroup: (state, { payload }) => { Object.assign(state, cleared, { tab: 'radar', tag: payload, only: false }); },
    openStock: (state, { payload }) => { Object.assign(state, { picked: payload, open: true }); },
    closeStock: (state) => { state.open = false; },
  },
});
const { setMarket, setIndex, setTab, setDim, setPage, setFilter, showGroup, openStock, closeStock } = uiSlice.actions;

const store = configureStore({
  reducer: combineReducers({ radar: radarSlice.reducer, ui: uiSlice.reducer }),
  // 資料量大，關掉開發模式的逐項檢查
  middleware: (getDefault) => getDefault({ immutableCheck: false, serializableCheck: false }),
});

const selectUi = (state) => state.ui;
const selectRegimes = (state) => state.radar.regimes;
const selectPool = createSelector([(s) => s.radar.stocks, (s) => s.ui.market, (s) => s.ui.index], poolOf);
const selectGroups = createSelector([selectPool], (pool) => Object.fromEntries(Object.keys(DIMENSIONS).map((dim) => {
  const map = new Map();
  for (const s of pool) for (const name of s[dim].split('、')) if (name) map.set(name, [...(map.get(name) || []), s]);
  return [dim, [...map].map(([name, list]) => ({
    name, n: list.length, picks: list.filter((s) => s.candidate).length, ret20: median(list.map((s) => s.ret20)),
    weight: list.filter((s) => s.board !== 'tpex').reduce((sum, s) => sum + (s.weight || 0), 0),
  })).sort((a, b) => b.ret20 - a.ret20)];
})));
const selectList = createSelector([selectPool, (s) => s.ui.q, (s) => s.ui.tag, (s) => s.ui.setup, (s) => s.ui.only, (s) => s.ui.sort], (pool, q, tag, setup, only, sort) => {
  const word = q.trim().toLowerCase();
  const [dim, name] = tag ? tag.split(/:(.*)/s) : [];
  // 上櫃股的權值是占上櫃市場的比重，不能和上市股一起排
  const rank = (s) => (sort === 'weight' && s.board === 'tpex' ? null : s[sort]) ?? -Infinity;
  return pool
    .filter((s) => (!only || s.candidate) && (!setup || s.setup === setup) && (!tag || s[dim].split('、').includes(name)) && (!word || `${s.symbol} ${s.name} ${s.en} ${s.abbr}`.toLowerCase().includes(word)))
    .sort((a, b) => rank(b) - rank(a) || b.score - a.score || (b.rs60 ?? 0) - (a.rs60 ?? 0));
});
const selectPicked = createSelector([selectPool, (s) => s.ui.picked], (pool, key) => pool.find((s) => s.key === key) || null);

/* ========== 格式 ========== */
const num = (v, digits = 2) => (v == null ? '—' : v.toLocaleString('zh-TW', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
const price = (v) => (v == null ? '—' : v.toLocaleString('zh-TW', Math.abs(v) >= 1 ? { maximumFractionDigits: Math.abs(v) < 10 ? 4 : 2 } : { maximumSignificantDigits: 4 }));
const signed = (v, digits = 2, unit = '%') => {
  if (v == null) return '—';
  const r = Number(v.toFixed(digits));
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${num(Math.abs(r), digits)}${unit}`;
};
const tone = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const day = (d) => (d ? `${String(Math.floor(d / 100) % 100).padStart(2, '0')}/${String(d % 100).padStart(2, '0')}` : '—');
const clock = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateOnly = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit' });
const fearText = (v) => (v == null ? '' : v <= 25 ? '極度恐懼' : v <= 46 ? '恐懼' : v <= 54 ? '中立' : v <= 75 ? '貪婪' : '極度貪婪');

/* ========== 畫面：共用 ========== */
const useMedia = (query) => {
  const media = useMemo(() => window.matchMedia(query), [query]);
  return useSyncExternalStore((notify) => { media.addEventListener('change', notify); return () => media.removeEventListener('change', notify); }, () => media.matches);
};

const Move = ({ value, digits, unit, label }) => <span className={tone(value)}>{label && <span className="sr">{label} </span>}{signed(value, digits, unit)}</span>;
const Setup = ({ name }) => <Tag color={SETUP_COLORS[name]} style={{ color: 'inherit' }}>{name}</Tag>;

const linePath = (values, x, y) => values.reduce((path, v, i) => (v == null ? path : `${path}${path ? 'L' : 'M'}${x(i).toFixed(2)},${y(v).toFixed(2)}`), '');
const scaleOf = (values, count) => {
  const known = values.filter((v) => v != null);
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  const pad = (hi - lo) * 0.05 || Math.abs(hi) * 0.01 || 1;
  return { lo: lo - pad, hi: hi + pad, x: (i) => (100 * i) / Math.max(1, count - 1), y: (v) => (100 * (hi + pad - v)) / (hi - lo + 2 * pad) };
};

function Sparkline({ values }) {
  const { x, y } = scaleOf(values, values.length);
  return (
    <svg className="spark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d={linePath(values, x, y)} />
    </svg>
  );
}

const LINES = [['c', '收盤', '--line-close'], ['ma20', '月線', '--line-ma20'], ['ma60', '季線', '--line-ma60']];
function PriceChart({ series }) {
  const [hover, setHover] = useState(null);
  const count = series.d.length;
  const at = hover ?? count - 1;
  const { lo, hi, x, y } = useMemo(() => scaleOf([...series.c, ...series.ma20, ...series.ma60], series.d.length), [series]);
  const clamp = (i) => Math.min(count - 1, Math.max(0, i));
  const onMove = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(clamp(Math.round(((e.clientX - box.left) / box.width) * (count - 1))));
  };
  const onKey = (e) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: count - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    setHover(clamp(to));
  };
  const values = LINES.map(([k, label]) => `${label} ${price(series[k][at])}`).join('、');
  return (
    <figure className="chart">
      <figcaption>
        <b>{day(series.d[at])}</b>
        {LINES.map(([k, label, color]) => <span key={k}><i style={{ background: `var(${color})` }} />{label} {price(series[k][at])}</span>)}
      </figcaption>
      <div className="chart-body">
        <div className="plot" role="slider" tabIndex={0} aria-label="走勢圖，用左右鍵看每天的數值" aria-valuemin={0} aria-valuemax={count - 1} aria-valuenow={at} aria-valuetext={`${day(series.d[at])}，${values}`}
          onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)} onKeyDown={onKey} onBlur={() => setHover(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {[0, 50, 100].map((g) => <line key={g} className="grid" x1="0" x2="100" y1={g} y2={g} />)}
            {[...LINES].reverse().map(([k, , color]) => <path key={k} d={linePath(series[k], x, y)} style={{ stroke: `var(${color})` }} />)}
          </svg>
          {hover != null && <span className="cursor" style={{ left: `${x(at)}%` }} />}
        </div>
        <div className="axis" aria-hidden="true"><span>{price(hi)}</span><span>{price((hi + lo) / 2)}</span><span>{price(lo)}</span></div>
      </div>
      <Flex justify="space-between" className="muted small chart-dates"><span>{day(series.d[0])}</span><span>{day(last(series.d))}</span></Flex>
    </figure>
  );
}

/* ========== 畫面：頁首與大盤 ========== */
function Header() {
  const dispatch = useDispatch();
  const { market } = useSelector(selectUi);
  const regimes = useSelector(selectRegimes);
  const waiting = useSelector((s) => !s.radar.loadedAt && s.radar.status !== 'failed');
  return (
    <header className="band">
      <div className="wrap">
        <h1>波段雷達</h1>
        <nav className="markets" aria-label="選擇市場">
          {Object.entries(MARKETS).map(([key, label]) => {
            const r = regimes[key];
            return (
              <button key={key} type="button" aria-pressed={market === key} onClick={() => dispatch(setMarket(key))}>
                <span className="small">{label}{r && <span className="wide"> {r.name}</span>}</span>
                <b>{r ? price(r.close) : '—'}</b>
                <span className="small">{r ? <><Move value={r.chg} /> <span className="wide">{day(r.date)}</span></> : waiting ? '載入中' : '沒有資料'}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

function Regime() {
  const dispatch = useDispatch();
  const { market, index } = useSelector(selectUi);
  const r = useSelector(selectRegimes)[index || market];
  const place = r && (r.on20 && r.on60 ? '月線、季線之上' : r.on20 ? '月線上、季線下' : r.on60 ? '月線下、季線上' : '月線、季線之下');
  return (
    <section>
      {market === 'us' && (
        <div className="scroll">
          <Segmented aria-label="美股指數" value={index} onChange={(v) => dispatch(setIndex(v))} options={[{ value: '', label: '全部美股' }, ...Object.entries(INDEXES).map(([value, { name }]) => ({ value, label: name }))]} />
        </div>
      )}
      {r ? (
        <Card size="small" className="regime">
          <Statistic title={`${r.name}　${day(r.date)}`} value={r.close} precision={2} suffix={<span className="small"><Move value={r.chg} /></span>} />
          <Statistic title="大盤位置" value={place} />
          <Statistic title="個股站上月線" value={num(r.above20, 0)} suffix={r.above20 == null ? '' : '%'} />
          <Statistic title="個股站上季線" value={num(r.above60, 0)} suffix={r.above60 == null ? '' : '%'} />
          <Statistic title="波段候選" value={r.picks} suffix={`/ ${r.total} 檔`} />
        </Card>
      ) : <Empty description="這個市場目前沒有資料" />}
    </section>
  );
}

/* ========== 畫面：波段選股 ========== */
// 依其他欄位排序時，把排序的數值寫在名稱下方
const SORT_NOTES = {
  ret20: (s) => <Move value={s.ret20} digits={1} />,
  rs60: (s) => <Move value={s.rs60} digits={1} unit=" 個百分點" />,
  volr: (s) => num(s.volr),
  weight: (s) => (s.weight == null ? '—' : `${s.board === 'tpex' ? '上櫃 ' : ''}${num(s.weight)}%`),
};
function StockRow({ stock: s }) {
  const dispatch = useDispatch();
  const { sort } = useSelector(selectUi);
  return (
    <List.Item className="flat">
      <button type="button" className="row stock" onClick={() => dispatch(openStock(s.key))}>
        <span className="who"><b>{s.name}</b> <span className="muted">{s.symbol}</span><small className="muted">{s.sector}{SORT_NOTES[sort] && <span className={sort === 'ret20' ? 'narrow' : ''}>｜{SORTS[sort]} {SORT_NOTES[sort](s)}</span>}</small></span>
        <Sparkline values={s.series.c.slice(-60)} />
        <span className="end"><span className="sr">收盤 </span><b>{price(s.close)}</b><small><Move label="漲跌" value={s.chg} /></small></span>
        <span className="end wide"><Move label="20 日" value={s.ret20} digits={1} /></span>
        <span className="setup"><Setup name={s.setup} /></span>
        <span className="score"><span className="sr">分數 </span><b>{s.score}</b><i><i style={{ width: `${s.score}%` }} /></i></span>
      </button>
    </List.Item>
  );
}

function Screener() {
  const dispatch = useDispatch();
  const { q, tag, setup, only, sort, page } = useSelector(selectUi);
  const list = useSelector(selectList);
  const groups = useSelector(selectGroups);
  const top = useRef(null);
  const tags = useMemo(() => {
    const count = (g) => (only ? g.picks : g.n);
    return Object.entries(DIMENSIONS).map(([dim, label]) => ({
      label, title: label,
      options: groups[dim].filter((g) => count(g) || `${dim}:${g.name}` === tag).map((g) => ({ value: `${dim}:${g.name}`, label: `${g.name}（${count(g)}）` })),
    })).filter((d) => d.options.length);
  }, [groups, only, tag]);
  const setups = only ? CANDIDATE_SETUPS : Object.keys(SETUP_COLORS);
  const filter = (patch) => dispatch(setFilter(patch));
  const turn = (p) => {
    dispatch(setPage(p));
    top.current?.scrollIntoView({ block: 'start' });
  };
  return (
    <>
      <Flex ref={top} wrap gap={12} className="filters">
        <Segmented aria-label="顯示範圍" value={only} onChange={(v) => filter({ only: v, setup: v && !CANDIDATE_SETUPS.includes(setup) ? null : setup })} options={[{ value: true, label: '只看候選' }, { value: false, label: '全部' }]} />
        <Input allowClear value={q} onChange={(e) => filter({ q: e.target.value, ...(e.target.value.trim() && { only: false }) })} placeholder="代號或名稱" aria-label="搜尋代號或名稱" className="field" />
        <Select allowClear showSearch={{ optionFilterProp: 'label' }} value={tag} onChange={(v) => filter({ tag: v ?? null })} options={tags} placeholder="族群、題材、集團" aria-label="族群、題材、集團" className="field" />
        <Select allowClear value={setup} onChange={(v) => filter({ setup: v ?? null })} options={setups.map((v) => ({ value: v, label: v }))} placeholder="型態" aria-label="型態" className="field" />
        <Select value={sort} onChange={(v) => filter({ sort: v })} options={Object.entries(SORTS).map(([value, label]) => ({ value, label: `依${label}排序` }))} aria-label="排序" className="field" />
      </Flex>
      <Card size="small">
        <List
          dataSource={list} rowKey="key" renderItem={(s) => <StockRow stock={s} />}
          header={<div className="row stock head" aria-hidden="true"><span>名稱</span><span>近 60 日</span><span className="end">收盤／漲跌</span><span className="end wide">20 日</span><span>型態</span><span>分數</span></div>}
          locale={{ emptyText: <Empty description={only ? '目前沒有符合條件的候選，可以切換到「全部」' : '沒有符合條件的個股'} /> }}
          pagination={{ current: page, pageSize: 20, onChange: turn, showSizeChanger: false, hideOnSinglePage: true, showTotal: (t) => `共 ${t} 檔`, align: 'center' }}
        />
      </Card>
    </>
  );
}

/* ========== 畫面：族群強弱 ========== */
function Groups() {
  const dispatch = useDispatch();
  const { dim, market } = useSelector(selectUi);
  const groups = useSelector(selectGroups);
  const dims = Object.entries(DIMENSIONS).filter(([key]) => groups[key].length);
  const shown = groups[dim].length ? dim : 'sector';
  const list = groups[shown];
  const max = Math.max(1, ...list.map((g) => Math.abs(g.ret20)));
  return (
    <>
      <Flex wrap gap={12} align="center" className="filters">
        <Segmented aria-label="分類方式" value={shown} onChange={(v) => dispatch(setDim(v))} options={dims.map(([value, label]) => ({ value, label }))} />
        <span className="muted small">依個股 20 日漲跌幅的中位數排序，點一列看成分股</span>
      </Flex>
      <Card size="small">
        <List
          dataSource={list} rowKey="name"
          header={<div className="row group head" aria-hidden="true"><span>名稱</span><span>強弱</span><span className="end">20 日中位數</span><span className="end">候選／檔數</span><span className="end wide">{market === 'tw' ? '占上市權值' : '權值合計'}</span></div>}
          renderItem={(g) => (
            <List.Item className="flat">
              <button type="button" className="row group" onClick={() => { dispatch(showGroup(`${shown}:${g.name}`)); window.scrollTo(0, 0); }}>
                <b>{g.name}</b>
                <span className="diverge" aria-hidden="true"><i className={tone(g.ret20)} style={{ width: `${(50 * Math.abs(g.ret20)) / max}%` }} /></span>
                <span className="end"><Move label="20 日中位數" value={g.ret20} digits={1} /></span>
                <span className="end"><span className="sr">候選／檔數 </span>{g.picks}／{g.n}</span>
                <span className="end wide"><span className="sr">權值 </span>{g.weight ? `${num(g.weight, g.weight >= 10 ? 1 : 2)}%` : '—'}</span>
              </button>
            </List.Item>
          )}
        />
      </Card>
    </>
  );
}

/* ========== 畫面：每日覆盤 ========== */
function Review() {
  const { gauges, mood, flows, events, news } = useSelector((s) => s.radar.review);
  const now = Date.now();
  const coming = events.filter((e) => e.at > now - 1.5 * DAY);
  return (
    <div className="review">
      <Card size="small" title="三大市場與總經" className="span">
        <List dataSource={gauges} rowKey="key"
          header={<div className="row gauge head" aria-hidden="true"><span>指標</span><span className="end">收盤</span><span className="end">1 日</span><span className="end wide">5 日</span><span className="end">20 日</span></div>}
          renderItem={(g) => (
            <List.Item className="flat">
              <div className="row gauge">
                <span className="who"><b>{g.name}</b> <span className="muted small">{day(g.date)}</span></span>
                <span className="end"><span className="sr">收盤 </span>{num(g.close, g.digits)}{g.unit}</span>
                <span className="end"><Move label="1 日" value={g.chg} digits={g.unit ? 1 : 2} unit={g.moveUnit} /></span>
                <span className="end wide"><Move label="5 日" value={g.chg5} digits={g.unit ? 1 : 2} unit={g.moveUnit} /></span>
                <span className="end"><Move label="20 日" value={g.chg20} digits={g.unit ? 1 : 2} unit={g.moveUnit} /></span>
                {g.live != null && <small className="muted full">{clock.format(Date.parse(g.liveAt))} 價格 {price(g.live)}，24 小時 <Move value={g.live24} /></small>}
              </div>
            </List.Item>
          )} />
      </Card>
      <Card size="small" title={`加密貨幣情緒${mood.at ? `（${clock.format(Date.parse(mood.at))}）` : ''}`} className="span">
        <div className="regime">
          <Statistic title="恐懼與貪婪指數" value={mood.fear ?? '—'} suffix={<span className="small">{fearText(mood.fear)}{mood.fearWeek != null && `，7 日前 ${mood.fearWeek}`}</span>} />
          <Statistic title="總市值" value={mood.cap == null ? '—' : num(mood.cap / 1e12)} suffix={<span className="small">兆美元 <Move value={mood.capChg} /></span>} />
          <Statistic title="比特幣市占率" value={mood.btc ?? '—'} suffix={mood.btc == null ? '' : '%'} />
          <Statistic title="比特幣資金費率（每 8 小時）" value={signed(mood.funding, 4)} />
        </div>
      </Card>
      <Card size="small" title="台股籌碼（億元）" className="span">
        <List dataSource={flows} rowKey="date" locale={{ emptyText: '目前沒有資料' }}
          header={<div className="row flow head" aria-hidden="true"><span>日期</span><span className="end">外資</span><span className="end">投信</span><span className="end">自營商</span><span className="end wide">成交值</span><span className="end">外資期貨（口）</span></div>}
          renderItem={(f) => (
            <List.Item className="flat">
              <div className="row flow">
                <b>{day(f.date)}</b>
                {[['foreign', '外資'], ['trust', '投信'], ['dealer', '自營商']].map(([k, label]) => <span key={k} className="end"><Move label={label} value={f[k]} digits={1} unit="" /></span>)}
                <span className="end wide"><span className="sr">成交值 </span>{num(f.turnover, 0)}</span>
                <span className="end"><Move label="外資期貨（口）" value={f.futures} digits={0} unit="" /></span>
              </div>
            </List.Item>
          )} />
      </Card>
      <Card size="small" title="行事曆（台北時間）">
        <List dataSource={coming} rowKey="key" locale={{ emptyText: '近期沒有事件' }} renderItem={(e) => (
          <List.Item>
            <List.Item.Meta
              title={<>{e.title} {e.high && <Tag color="red">重要</Tag>}</>}
              description={<>{(e.dateOnly ? dateOnly : clock).format(e.at)}{e.forecast && `｜預期 ${e.forecast}`}{e.previous && `｜前值 ${e.previous}`}{e.at < now && !e.dateOnly && '｜已過'}</>}
            />
          </List.Item>
        )} />
      </Card>
      <Card size="small" title="消息">
        <List dataSource={news} rowKey="key" locale={{ emptyText: '目前沒有消息' }} renderItem={(n) => (
          <List.Item>
            <List.Item.Meta title={n.url ? <Typography.Link href={n.url} target="_blank" rel="noopener noreferrer">{n.title}</Typography.Link> : n.title} description={`${clock.format(n.at)}｜${n.source}`} />
          </List.Item>
        )} />
      </Card>
    </div>
  );
}

/* ========== 畫面：個股 ========== */
function Ratings({ stock }) {
  const r = useSelector((s) => s.radar.ratings[stock.key]);
  const lost = useSelector((s) => s.radar.lost.includes('ratings'));
  if (!r) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={stock.market === 'crypto' ? '加密貨幣沒有銀行評級' : lost ? '法人評級的資料暫時無法讀取' : '沒有公開的法人評級'} />;
  const unit = stock.market === 'tw' ? ' 元' : ' 美元';
  return (
    <>
      <Descriptions size="small" column={{ xs: 1, sm: 2 }} items={[
        { key: 'grade', label: '共識', children: r.grade ? `${r.grade}（平均 ${num(r.avg)}，${r.voters} 人）` : '—' },
        { key: 'target', label: '平均目標價', children: r.target == null ? '—' : <>{price(r.target)}{unit}（<Move value={100 * (r.target / stock.close - 1)} digits={1} />）</> },
        { key: 'range', label: '目標價區間', children: r.low == null || r.high == null ? '—' : `${price(r.low)} 到 ${price(r.high)}` },
      ]} />
      {r.calls.length > 0 && (
        <List size="small" dataSource={r.calls} rowKey={(c) => `${c.firm}-${c.date}`} pagination={r.calls.length > 5 && { pageSize: 5, size: 'small', showSizeChanger: false }}
          header={<span className="muted small">各機構最新評級{r.adr && `（評的是美國存託憑證 ${r.adr}，目標價為美元）`}</span>}
          renderItem={(c) => (
            <List.Item extra={c.target == null ? '—' : `${price(c.target)} 美元`}>
              <List.Item.Meta title={c.firm} description={`${Math.floor(c.date / 1e4)}/${day(c.date)}｜${c.grade || '未列評級'}`} />
            </List.Item>
          )} />
      )}
    </>
  );
}

function StockDrawer() {
  const dispatch = useDispatch();
  const { open } = useSelector(selectUi);
  const s = useSelector(selectPicked);
  const off = (v) => <>{price(v)}（<Move value={100 * (v / s.close - 1)} digits={1} />）</>;
  return (
    <Drawer destroyOnHidden open={open && !!s} onClose={() => dispatch(closeStock())} size="min(760px, 100vw)" title={s && `${s.name} ${s.symbol}`} extra={s && <Setup name={s.setup} />}>
      {s && (
        <div className="detail">
          <Flex gap={16} align="baseline" wrap>
            <span className="big">{price(s.close)}</span><Move value={s.chg} /><span className="muted small">{day(s.date)} 收盤｜{[s.sector, s.group].filter(Boolean).join('｜')}</span>
          </Flex>
          <PriceChart key={s.key} series={s.series} />
          <Descriptions title="參考價位與指標" size="small" bordered column={{ xs: 1, sm: 2 }} items={[
            { key: 'stop', label: '停損（2 倍 ATR）', children: off(s.stop) },
            { key: 'target', label: '目標（4 倍 ATR）', children: off(s.target) },
            { key: 'hi20', label: '20 日高', children: off(s.hi20) },
            { key: 'lo20', label: '20 日低', children: off(s.lo20) },
            { key: 'rsi', label: 'RSI 14', children: num(s.rsi, 1) },
            { key: 'kd', label: 'K／D', children: `${num(s.k, 1)}／${num(s.d, 1)}` },
            { key: 'volr', label: '量比（5 日／20 日）', children: num(s.volr) },
            { key: 'atr', label: '平均每日波幅', children: `${num(s.atrp, 1)}%` },
            { key: 'rs20', label: '20 日相對基準', children: <Move value={s.rs20} digits={1} unit=" 個百分點" /> },
            { key: 'rs60', label: '60 日相對基準', children: <Move value={s.rs60} digits={1} unit=" 個百分點" /> },
          ]} />
          <List size="small" header={<Flex justify="space-between"><b>評分明細</b><b>{s.score} 分</b></Flex>} dataSource={RULES} rowKey={([, label]) => label}
            renderItem={([part, label, max], i) => (
              <List.Item extra={<span className={s.hits[i] ? '' : 'muted'}>{s.hits[i] ? signed(max, 0, '') : 0}{max > 0 && <span className="muted"> / {max}</span>}</span>}>
                <span className={s.hits[i] ? '' : 'muted'}><span aria-hidden="true">{s.hits[i] ? '✓' : '–'}</span><span className="sr">{s.hits[i] ? '符合' : '不符合'}</span>　{label} <small className="muted">{part}</small></span>
              </List.Item>
            )} />
          <section><Typography.Title level={5}>法人評級</Typography.Title><Ratings key={s.key} stock={s} /></section>
        </div>
      )}
    </Drawer>
  );
}

/* ========== 畫面：主程式 ========== */
const TABS = [
  { key: 'radar', label: '波段選股', children: <><Regime /><Screener /></> },
  { key: 'groups', label: '族群強弱', children: <><Regime /><Groups /></> },
  { key: 'review', label: '每日覆盤', children: <Review /> },
];

function App() {
  const dispatch = useDispatch();
  const { status, error, lost, loadedAt } = useSelector((s) => s.radar);
  const { tab } = useSelector(selectUi);
  const loading = status === 'loading' || status === 'idle';
  useEffect(() => {
    dispatch(loadRadar());
    const onVisible = () => { if (!document.hidden) dispatch(refreshIfStale()); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [dispatch]);

  const retry = <Button type="primary" loading={loading} onClick={() => dispatch(loadRadar())}>再試一次</Button>;
  return (
    <>
      <Header />
      <main className="wrap">
        {!loadedAt && loading && <Skeleton active paragraph={{ rows: 12 }} className="gap" />}
        {!loadedAt && status === 'failed' && <Result status="warning" title="資料載入失敗" subTitle={error} extra={retry} />}
        {loadedAt > 0 && (
          <>
            {status === 'failed' && <Alert type="error" showIcon className="gap" title={`更新失敗：${error}，目前顯示先前的資料`} action={retry} />}
            {lost.length > 0 && <Alert type="warning" showIcon className="gap" title={`${lost.map((n) => DATASETS[n]).join('、')}的資料暫時無法讀取`} />}
            <Tabs activeKey={tab} onChange={(key) => dispatch(setTab(key))} items={TABS} destroyOnHidden />
            <StockDrawer />
            <footer className="muted small">
              <p>候選是 {PASS} 分以上且型態為{CANDIDATE_SETUPS.join('、')}的標的。名單由固定規則算出，不是投資建議，也不保證有效。</p>
              <Flex gap={12} align="center" wrap><span>{clock.format(loadedAt)} 載入，價格為最近一個交易日的收盤</span><Button size="small" loading={loading} onClick={() => dispatch(loadRadar())}>重新載入</Button></Flex>
            </footer>
          </>
        )}
      </main>
    </>
  );
}

/* ========== 主題與樣式 ========== */
const styles = (t, dark) => `
:root{color-scheme:${dark ? 'dark' : 'light'};--up:${dark ? '#f0696c' : '#c92a31'};--down:${dark ? '#3fbf7c' : '#0a7f3f'};--line-close:${dark ? '#5a9cf0' : '#1c64c4'};--line-ma20:${dark ? '#d9822b' : '#d9730d'};--line-ma60:${dark ? '#a478e8' : '#8a4fd0'};--muted:${t.colorTextSecondary};--line:${t.colorBorderSecondary};--fill:${t.colorFillSecondary};--hover:${t.colorFillQuaternary};--accent:${t.colorPrimary}}
*{box-sizing:border-box}
body{margin:0;background:${t.colorBgLayout};color:${t.colorText};font:${t.fontSize}px/1.5 ${t.fontFamily}}
button{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.up{color:var(--up)}.down{color:var(--down)}.muted{color:var(--muted)}.small,small{font-size:13px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.wrap{max-width:1200px;margin:0 auto;padding-inline:clamp(16px,3vw,32px)}
.gap{margin-top:20px}
.band{background:#0e2238;color:#fff;padding-block:16px;--up:#ff8d8f;--down:#5bd797;--accent:#ffb020}
.band h1{margin:0 0 12px;font-size:22px;line-height:1.3}
.markets{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.markets button{display:grid;text-align:left;padding:10px 14px;border:1px solid #ffffff24;border-radius:10px;background:#ffffff12;color:#fff;cursor:pointer;min-width:0}
.markets button:hover{background:#ffffff1f}
.markets button[aria-pressed=true]{background:#fff;color:#0e2238;--up:#c92a31;--down:#0a7f3f}
.markets button>*{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.markets b{font-size:clamp(16px,2.4vw,22px);line-height:1.4}
.scroll{overflow-x:auto;margin:-4px -4px 8px;padding:4px}
.regime,.regime .ant-card-body{display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:12px 24px}
.ant-card.regime{display:block}
.regime .ant-statistic-content{font-size:20px;line-height:1.4}
.filters{margin-block:16px 12px}
.field{width:190px}
.ant-list .ant-list-item{flex-wrap:nowrap}
.ant-list .ant-list-item.flat{padding:0}
.ant-list .ant-list-empty-text{color:var(--muted)}
.narrow{display:none}
.row{display:grid;align-items:center;gap:4px 16px;width:100%;min-height:56px;padding:8px;text-align:left;border:0;background:none;font-variant-numeric:tabular-nums}
.row>*{min-width:0}
button.row{cursor:pointer;border-radius:8px}
button.row:hover{background:var(--hover)}
.row.head{min-height:0;padding-block:0;color:var(--muted);font-size:13px}
.row .end{text-align:right}
.row small{display:block}
.row .full{grid-column:1/-1}
.row.stock{grid-template-columns:minmax(0,1.6fr) minmax(80px,1fr) 120px 80px 100px 110px}
.row.group{grid-template-columns:minmax(0,1fr) minmax(80px,1.4fr) 110px 90px 90px}
.row.gauge{grid-template-columns:minmax(0,1.8fr) repeat(4,minmax(0,1fr))}
.row.flow{grid-template-columns:64px repeat(5,minmax(0,1fr))}
.who{overflow:hidden;text-overflow:ellipsis}
.spark{display:block;width:100%;height:32px}
.spark path{fill:none;stroke:var(--line-close);stroke-width:1.5;vector-effect:non-scaling-stroke}
.score{display:flex;align-items:center;gap:8px}
.score b{min-width:28px;text-align:right}
.score>i{flex:1;height:6px;border-radius:3px;background:var(--fill);overflow:hidden}
.score>i>i{display:block;height:100%;border-radius:3px;background:var(--accent)}
.diverge{position:relative;height:8px;background:linear-gradient(var(--line),var(--line)) center/1px 100% no-repeat}
.diverge i{position:absolute;top:0;height:100%;border-radius:2px;background:currentColor}
.diverge i.up{left:50%}.diverge i.down{right:50%}
.review{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start}
.review .span{grid-column:1/-1}
.detail{display:grid;gap:24px}
.detail>*{min-width:0}
.detail .ant-list-item{gap:12px}.detail .ant-list-item>span:last-child{white-space:nowrap}
.big{font-size:30px;font-weight:600;line-height:1.2}
.chart{margin:0}
.chart figcaption{display:flex;flex-wrap:wrap;gap:4px 16px;margin-bottom:8px;font-variant-numeric:tabular-nums}
.chart figcaption i{display:inline-block;width:12px;height:3px;margin-right:6px;border-radius:2px;vertical-align:middle}
.chart-body{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px}
.plot{position:relative;height:240px;touch-action:pan-y;cursor:crosshair}
.plot svg{display:block;width:100%;height:100%;overflow:visible}
.plot path{fill:none;stroke-width:2;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.plot .grid{stroke:var(--line);vector-effect:non-scaling-stroke}
.plot .cursor{position:absolute;inset-block:0;width:1px;background:var(--muted);pointer-events:none}
.axis{display:flex;flex-direction:column;justify-content:space-between;margin-block:-9px;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.chart-dates{margin-top:6px}
footer{padding-block:24px 40px}
footer p{margin:0 0 8px}
@media (max-width:960px){.row.stock{grid-template-columns:minmax(0,1fr) 72px 104px 64px 100px 72px;gap:4px 12px}}
@media (max-width:760px){
.wide{display:none}.narrow{display:inline}
.regime,.regime .ant-card-body{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px}
.regime .ant-statistic-content{font-size:17px}
.markets{gap:8px}.markets button{padding:8px 10px}
.field{flex:1 1 calc(50% - 6px);width:auto;min-width:0}
.ant-pagination{--ant-pagination-item-spacing-actual:4px;flex-wrap:wrap;row-gap:8px}
.ant-pagination .ant-pagination-total-text{flex:0 0 100%;margin:0;text-align:center}
.review{grid-template-columns:minmax(0,1fr)}
.row.stock{grid-template-columns:minmax(0,1fr) 112px}
.row.stock .spark,.ant-list-header:has(.row.stock){display:none}
.row.stock .setup{grid-column:1}.row.stock .score{grid-column:2/-1}
.row.group{grid-template-columns:minmax(0,1fr) 88px 72px}
.row.group .diverge,.row.group.head span:nth-child(2){display:none}
.row.gauge{grid-template-columns:minmax(0,1.36fr) minmax(0,1.2fr) minmax(0,.92fr) minmax(0,1fr);gap:4px 8px}
.row.flow{grid-template-columns:44px repeat(3,minmax(0,1fr)) minmax(0,1.15fr);gap:4px}
}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

function Styles({ dark }) {
  const { token } = theme.useToken();
  return <style>{styles(token, dark)}</style>;
}

function Root() {
  const dark = useMedia('(prefers-color-scheme: dark)');
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const config = useMemo(() => ({
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: dark ? '#5a9cf0' : '#1c64c4', colorPrimaryBorder: dark ? '#5a9cf0' : '#1c64c4',
      colorTextTertiary: dark ? 'rgba(255,255,255,0.65)' : 'rgba(0,0,0,0.65)', colorTextPlaceholder: dark ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.6)',
      borderRadius: 8, motion: !still,
      fontFamily: 'system-ui, -apple-system, "Segoe UI", "Noto Sans TC", "Microsoft JhengHei", sans-serif',
    },
  }), [dark, still]);
  return (
    <ConfigProvider locale={zhTW} theme={config}>
      <Styles dark={dark} />
      <App />
    </ConfigProvider>
  );
}

document.title = '波段雷達 Swing Radar';
document.documentElement.lang = 'zh-Hant';
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Provider store={store}>
      <Root />
    </Provider>
  </StrictMode>,
);
