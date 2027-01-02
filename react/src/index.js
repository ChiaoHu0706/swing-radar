// 波段雷達 Swing Radar｜src/index.js
// 安裝與執行的方法在專案根目錄 README.md 的「Firebase 版的介面（React）」
import { Fragment, StrictMode, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider, useDispatch, useSelector } from 'react-redux';
import { combineReducers, configureStore, createAsyncThunk, createSelector, createSlice } from '@reduxjs/toolkit';
import axios from 'axios';
import { Alert, Button, Card, ConfigProvider, Descriptions, Drawer, Empty, Flex, Input, InputNumber, List, Modal, Result, Segmented, Select, Skeleton, Statistic, Switch, Tabs, Tag, Typography, theme } from 'antd';
import zhTW from 'antd/locale/zh_TW';

/* ========== 設定 ========== */
const TITLE = '波段雷達 Swing Radar';
const VERSION = '2.15.3';
const PROJECT = process.env.REACT_APP_FIREBASE_PROJECT;
const DOCUMENTS = `projects/${PROJECT}/databases/(default)/documents`;
const DATABASE_URL = `https://firestore.googleapis.com/v1/${DOCUMENTS}`;
const LIVE_URL = 'https://data-api.binance.vision/api/v3/ticker/24hr?type=MINI&symbols=';
const LIVE_EVERY = 15000;
const LIVE_FRESH = 90000; // 超過這個時間沒有更新就不當成現價
const WATCH_KEY = 'sw-watch'; // 名稱與格式和 2.0.0 以前的介面相同，已經加入的自選股可以沿用
const WATCH_MAX = 100;
const MINE_KEY = 'sw-watch-mine'; // 帳號清單的副本，開頁面時先顯示
const WAIT_KEY = 'sw-watch-pending'; // 還沒送到帳號的修改
const SEEN_KEY = 'sw-seen'; // 自選股每一檔上次看過的樣子
const BRIEF_KEY = 'sw-review';
const SCREENS_KEY = 'sw-screens'; // 存起來的自訂條件
const SHARES_KEY = 'sw-shares'; // 每一檔的股數
const EXTRAS_KEY = 'sw-extras-mine'; // 帳號裡的自訂條件與股數的副本
const EXTRAS_WAIT_KEY = 'sw-extras-pending'; // 還沒送到帳號的自訂條件與股數
const VIEW_KEY = 'sw-view'; // 畫面的偏好，例如滑鼠特效要不要開
const HOUR = 36e5;
const DAY = 24 * HOUR;
const STALE = 3 * HOUR;
const SPARK_BARS = 60; // 清單裡的小走勢圖畫幾根
const WARM_UP = 70; // 評分前至少要有幾根日線，季線才算得出來
const NEAR = 7; // 幾天內的除權息與財報要提醒
const HOLDS = [5, 10, 20]; // 候選成績在幾個交易日後結算，和 daily/stocks.ps1 相同

const MARKETS = { tw: '台股', us: '美股', crypto: '加密貨幣' };
const UNITS = { tw: '元', us: '美元', crypto: '美元' };
const DATASETS = { ...MARKETS, ratings: '法人評級', macro: '總經、籌碼、處置股與行事曆', wide: '熱門股以外的台股', uswide: '熱門股以外的美股', coins: '熱門幣以外的加密貨幣' };
const WIDE = { tw: 'wide', us: 'uswide', crypto: 'coins' }; // 每個市場分「全部」和「熱門」，這是熱門以外的那一份資料。那些個股的日線點開才下載
const WHOLE = { tw: 'all', us: 'stocks', crypto: 'coins' }; // 全部的大盤概況叫什麼
const HOT = { tw: '熱門股', us: '熱門股', crypto: '熱門幣' };
const INDEXES = {
  dow: { symbol: '^DJI', weight: 'dow', name: '道瓊工業' },
  sp500: { symbol: '^GSPC', weight: 'weight', name: 'S&P 500' },
  ndx: { symbol: '^IXIC', weight: 'ndx', name: '那斯達克 100' },
  sox: { symbol: '^SOX', weight: 'sox', name: '費城半導體' },
};
const DIMENSIONS = { sector: '族群', sub: '產業', themes: '題材', group: '集團' };
const CREW = 3; // 排強弱時，少於 3 檔的類股不列，否則一檔大漲就會排到最前面
const PERIODS = { chg: '當日', ret20: '20 日', rs60: '60 日強弱' }; // 類股的強弱可以看哪幾種期間
const SORTS = { score: '分數', chg: '今日漲跌', ret20: '20 日漲跌', rs60: '60 日相對強弱', volr: '量比', value: '成交值', weight: '權值' };
const THIN = { tw: 500, us: 200, crypto: 100 }; // 平均一天的成交值不到幾萬元（美股與加密貨幣是美元），就標「量少」
const CALM = 0.8; // 平均每日波幅不到幾 %，就標「波動小」。美股多半是已經宣布被收購的公司，價格貼著收購價，分數卻可能很高

const PASS = 70;
const STOP = 2; // 停損與目標各是幾倍 ATR
const GOAL = 4;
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
const fullDay = (d) => `${Math.floor(d / 1e4)}/${day(d)}`;
const dayTime = (d) => Date.UTC(Math.floor(d / 1e4), (Math.floor(d / 100) % 100) - 1, d % 100);
// 台北時間，例如 2027/01/01 04:24
const stamp = (t) => (Number.isFinite(t) ? new Date(t + 8 * HOUR).toISOString().slice(0, 16).replace('T', ' ').replaceAll('-', '/') : '');
const clock = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const timeOnly = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
// 每天的免費額度在美國太平洋時間午夜左右重新計算，換成台北時間是下午 4 點，美國夏令時間是 3 點
const pacificHour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' });
const quotaText = (now) => {
  let back = (Math.floor(now / HOUR) + 1) * HOUR;
  while (Number(pacificHour.format(back)) !== 0) back += HOUR;
  const [today, then] = [now, back].map((t) => stamp(t).slice(0, 10));
  return `今天的免費額度用完了，通常${today === then ? '' : '明天'}下午 ${new Date(back + 8 * HOUR).getUTCHours() - 12} 點左右恢復`;
};
const netSide = (v) => (v >= 0 ? '多' : '空');
const netLots = (v) => `淨${netSide(v)}單 ${num(Math.abs(v), 0)} 口`;
// 淨空單縮小和淨多單增加的正負號相同，寫成文字才不會看反
const netTurn = (v, chg) => {
  const was = v - chg;
  if (v * was < 0) return v > 0 ? '由空翻多' : '由多翻空';
  if (Math.abs(v) === Math.abs(was)) return '沒有變化';
  return `淨${netSide(v)}單${Math.abs(v) < Math.abs(was) ? '縮小' : '擴大'} ${num(Math.abs(chg), 0)} 口`;
};
const fearText = (v) => (v == null ? '' : v <= 25 ? '極度恐懼' : v <= 46 ? '恐懼' : v <= 54 ? '中立' : v <= 75 ? '貪婪' : '極度貪婪');

/* ========== 模型：指標與評分 ========== */
const last = (a, back = 0) => a[a.length - 1 - back];
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const meanOf = (a, n) => (a.length >= n ? mean(a.slice(-n)) : null);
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

// 每一根日線當天的指標。同一檔只算一次，回測要問很多天
const measured = new WeakMap();
function indicators(row) {
  if (measured.has(row)) return measured.get(row);
  const { c, h, l, v } = row;
  const x = { ma: {}, v5: sma(v, 5), v20: sma(v, 20), rsi: [50], atr: [0], k: [], d: [] };
  for (const n of [5, 10, 20, 60]) x.ma[n] = sma(c, n);
  const e12 = ema(c, 12);
  const e26 = ema(c, 26);
  const dif = c.map((_, i) => e12[i] - e26[i]);
  const dea = ema(dif, 9);
  x.dif = dif;
  x.hist = dif.map((v0, i) => v0 - dea[i]);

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
    x.rsi.push(gain + loss === 0 ? 50 : (100 * gain) / (gain + loss));
    x.atr.push(range);
  }

  // KD 9-3-3
  let k = 50;
  let d = 50;
  for (let i = 0; i < c.length; i++) {
    if (i >= 8) {
      const hi = Math.max(...h.slice(i - 8, i + 1));
      const lo = Math.min(...l.slice(i - 8, i + 1));
      k = (2 * k + (hi === lo ? 50 : (100 * (c[i] - lo)) / (hi - lo))) / 3;
      d = (2 * d + k) / 3;
    }
    x.k.push(k);
    x.d.push(d);
  }
  measured.set(row, x);
  return x;
}

// 某日（或之前最近一日）的收盤
const closeAt = ({ d, c }, day) => {
  let from = 0;
  let to = d.length;
  while (from < to) {
    const mid = (from + to) >> 1;
    if (d[mid] <= day) from = mid + 1;
    else to = mid;
  }
  return from ? c[from - 1] : null;
};
const excess = ({ d, c }, bench, i, n) => {
  const now = closeAt(bench, d[i]);
  const then = closeAt(bench, d[i - n]);
  return now && then ? 100 * (c[i] / c[i - n] - now / then) : null;
};

const isCandidate = (score, setup) => score >= PASS && CANDIDATE_SETUPS.includes(setup);
// 第 i 根日線當天收盤後的評分，只用得到那天為止的資料。沒有指定就是最新一根
function rate(row, bench, i = row.c.length - 1) {
  const { c, h, l, v } = row;
  if (i < WARM_UP) return null;
  const x = indicators(row);
  const { ma } = x;
  const rsi = x.rsi[i];
  const atr = x.atr[i];
  if (!atr) return null;
  const px = c[i];
  let up = 0;
  let down = 0;
  let worth = 0;
  for (let j = i - 19; j <= i; j++) {
    worth += c[j] * v[j];
    if (c[j] > c[j - 1]) up += v[j];
    else if (c[j] < c[j - 1]) down += v[j];
  }
  const hi20 = Math.max(...h.slice(i - 19, i + 1));
  const lo20 = Math.min(...l.slice(i - 19, i + 1));
  const prevHigh = Math.max(...h.slice(i - 22, i - 2));
  const volr = x.v20[i] ? x.v5[i] / x.v20[i] : null;
  const rs20 = excess(row, bench, i, 20);
  const rs60 = excess(row, bench, i, 60);
  const hot = (px - ma[20][i]) / atr > 3 || rsi > 80;
  const hits = [
    px > ma[20][i],
    ma[5][i] > ma[10][i] && ma[10][i] > ma[20][i],
    ma[20][i] > ma[60][i],
    ma[20][i] > ma[20][i - 5],
    ma[60][i] > ma[60][i - 10],
    rsi >= 50 && rsi <= 70,
    x.hist[i] > 0,
    x.dif[i] > 0,
    x.k[i] > x.d[i],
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
  else if (trend && px >= ma[20][i] && Math.min(...l.slice(i - 2, i + 1)) <= ma[20][i] + 0.5 * atr) setup = '拉回月線';
  else if (trend && hits[1]) setup = '多頭續強';
  else if (ma[5][i] > ma[20][i] && ma[5][i - 5] <= ma[20][i - 5] && px > ma[20][i]) setup = '低檔轉強';
  return {
    score, setup, hits, rsi, volr, rs20, rs60, hi20, lo20, k: x.k[i], d: x.d[i],
    candidate: isCandidate(score, setup),
    date: row.d[i], close: px, chg: 100 * (px / c[i - 1] - 1), ret20: 100 * (px / c[i - 20] - 1),
    ma20: ma[20][i], ma60: ma[60][i], atrp: (100 * atr) / px, stop: px - STOP * atr, target: px + GOAL * atr,
    value: worth / 200, // 近 20 日平均一天的成交值。台股的成交量是張，所以單位是萬元
  };
}

// 美股的題材欄第一個是產業（傳統版要用）。產業另外有一欄，這裡拿掉才不會出現兩次
const themesOf = (themes, sub) => (themes || '').split('、').filter((name) => name && name !== sub).join('、');

const openBars = (rows) => rows.map((r) => ({ ...r, ...Object.fromEntries(['d', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, parse(r[k])])) }));

const analyse = (market, rows) => {
  const bench = rows.find((r) => r.bench);
  if (!bench) return [];
  return rows.filter((r) => r.board !== 'index').flatMap((r) => {
    const rating = rate(r, bench);
    if (!rating) return [];
    if (market === 'us') rating.value /= 1000; // 成交量是股，換成萬美元
    if (market === 'crypto') rating.value = mean(r.v.slice(-20)) / 10; // 成交量已經是千美元，換成萬美元
    const { symbol, name, en = '', abbr = '', board, weight = null, dow = null, ndx = null, sox = null, sub = '', themes = '', group = '' } = r;
    return [{ key: `${market}:${symbol}`, market, symbol, name, en, abbr, board, weight, dow, ndx, sox, sub, themes: themesOf(themes, sub), group, sector: r.sector || '未分類', spark: r.c.slice(-SPARK_BARS), ...rating }];
  });
};

// 一個市場的個股。hot 是只看熱門的；美股可以只看一個指數的全部成分股，權值換成占該指數的比重
const poolOf = (stocks, market, index, hot) => {
  const one = market === 'us' && index;
  const mine = stocks.filter((s) => s.market === market && (one || !(hot && s.wide)));
  if (!one) return mine;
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
    if (bench) out[market] = regimeOf(bench, market === 'crypto' ? '比特幣' : bench.name, poolOf(stocks, market, '', true));
    if (bench && stocks.some((s) => s.wide && s.market === market)) out[WHOLE[market]] = regimeOf(bench, out[market].name, poolOf(stocks, market)); // 連熱門以外的一起算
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
  ['^TWII', 'tw', '加權指數'], ['otc', 'macro', '櫃買指數', 'tw'], ['^TNX', 'macro', '美國 10 年期公債殖利率'], ['DX-Y.NYB', 'macro', '美元指數 DXY'], ['^VIX', 'macro', 'VIX 恐慌指數'], ['TWD=X', 'macro', '美元兌新台幣'],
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

// 最強與最弱的族群，最多各三個
const endsOf = (list) => {
  const sorted = [...list].sort((a, b) => b.chg - a.chg);
  const n = Math.min(3, sorted.length >> 1);
  return { up: sorted.slice(0, n), down: sorted.slice(sorted.length - n) };
};
const VAGUE = ['其他', '未分類']; // 不是同一類，不拿來比強弱
const sectorMoves = (stocks, dim = 'sector') => {
  const date = stocks.length ? Math.max(...stocks.map((s) => s.date)) : null;
  const map = new Map();
  for (const s of stocks) if (s.date === date && s.chg != null) for (const name of s[dim].split('、')) if (name) map.set(name, [...(map.get(name) || []), s.chg]);
  return { date, list: [...map].filter(([name, list]) => list.length >= 3 && !VAGUE.includes(name)).map(([name, list]) => ({ name, chg: median(list) })) };
};

const correlation = (x, y) => {
  const a = mean(x);
  const b = mean(y);
  const sum = (f) => x.reduce((s, _, i) => s + f(x[i] - a, y[i] - b), 0);
  const spread = sum((p) => p * p) * sum((_, q) => q * q);
  return spread ? sum((p, q) => p * q) / Math.sqrt(spread) : null;
};
// 近 30 個交易日漲跌的相關係數。台股收盤早於美股與比特幣，所以台股當天對照的是它們前一天為止的漲跌
function buildLinks(sets) {
  const [tw, ndx, btc] = [['tw', '^TWII'], ['us', '^IXIC'], ['crypto', 'BTC']].map(([market, symbol]) => sets[market].find((r) => r.symbol === symbol));
  if (!tw || !ndx || !btc) return {};
  const moves = (bars, days) => {
    const c = days.map((d) => closeAt(bars, d));
    return c.slice(1).map((v, i) => v / c[i] - 1);
  };
  const us = ndx.d.slice(-31).filter((d) => d <= last(btc.d));
  const local = tw.d.slice(-31);
  const eve = local.map((d) => d - 1);
  return { usTo: last(us), twTo: last(local), btcNdx: correlation(moves(btc, us), moves(ndx, us)), ndxTw: correlation(moves(ndx, eve), moves(tw, local)), btcTw: correlation(moves(btc, eve), moves(tw, local)) };
}

// 只知道日期的事件：on 是畫面上的日期，at 是那天結束的時間（美股收盤或台北午夜），過了才算過去。
// 美股盤後公布時台北已是隔天，所以美國的事件用美東日期。夏令時間差一小時，不影響日期
const allDay = (t, us) => {
  const on = Math.floor((t + (us ? -5 : 8) * HOUR) / DAY) * DAY;
  return { on, us, at: on + (us ? 21 : 16) * HOUR };
};
// 經濟數據的行事曆一次只有一週（美東的星期日到星期六），抓不到時會沿用舊的。用最後一個事件推算它涵蓋到什麼時候，完全沒有就是 null
const knownUntil = (macro) => {
  const times = macro.filter((r) => r.part === 'calendar').map((r) => Date.parse(r.at));
  if (!times.length) return null;
  const { on } = allDay(Math.max(...times), true);
  return on + (7 - new Date(on).getUTCDay()) * DAY + 5 * HOUR;
};

function buildReview(macro, sets, stocks) {
  const find = (symbol) => macro.find((r) => r.symbol === symbol);
  const series = (r, keys) => (r ? parse(r.d).map((date, i) => ({ date, ...Object.fromEntries(keys.map((k) => [k, parse(r[k])[i]])) })) : []);
  const gauges = GAUGES.flatMap(([key, set, name, group = set]) => {
    const r = set === 'macro' ? find(key) : sets[set].find((x) => x.symbol === key);
    if (!r) return [];
    const c = parse(r.c);
    const rates = key === '^TNX';
    const move = (n) => (!rates ? change(c, n) : c.length > n ? 100 * (last(c) - last(c, n)) : null);
    const live = set === 'crypto' ? find(key) : null;
    return [{
      key, name, group, trend: c.slice(-30), date: last(parse(r.d)), close: last(c), digits: rates || key === 'TWD=X' ? 3 : 2, unit: rates ? '%' : '', moveUnit: rates ? ' 基點' : '%',
      chg: move(1), chg5: move(5), chg20: move(20), live: live?.price ?? null, live24: live?.chg ?? null, liveAt: live?.at ?? null,
      ma20: meanOf(c, 20), ma60: meanOf(c, 60), hi20: Math.max(...parse(r.h).slice(-20)), lo20: Math.min(...parse(r.l).slice(-20)),
    }];
  });

  const cap = find('cap');
  const fear = find('fear');
  const shares = series(cap, ['btc', 'eth']);
  const fears = series(fear, ['c']);
  const mood = {
    cap: cap?.usd ?? null, capChg: cap?.chg ?? null, at: cap?.at ?? null, btc: last(shares)?.btc ?? null, eth: last(shares)?.eth ?? null,
    btcMove: shares.length > 1 ? last(shares).btc - shares[0].btc : null, btcSince: shares[0]?.date ?? null,
    fear: last(fears)?.c ?? null, fearDate: last(fears)?.date ?? null, fearPrev: last(fears, 1)?.c ?? null, fearWeek: last(fears, 7)?.c ?? null,
    funding: find('funding-BTC')?.rate ?? null, fundingEth: find('funding-ETH')?.rate ?? null, oi: find('funding-BTC')?.oi ?? null, exchanges: find('funding-BTC')?.n ?? null, fundingAt: (find('funding-BTC') || find('funding-ETH'))?.at ?? null,
  };

  // 三種資料的公布時間不同，取日期的聯集，缺的留空
  const byDay = (symbol, keys) => new Map(series(find(symbol), keys).map((r) => [r.date, r]));
  const net = byDay('flows', ['foreign', 'trust', 'dealer', 'total']);
  const futures = byDay('futures', ['foreign']);
  const turnover = byDay('turnover', ['c']);
  const flows = [...new Set([...net.keys(), ...futures.keys(), ...turnover.keys()])].sort((x, y) => y - x).slice(0, 6)
    .map((date) => ({ foreign: null, trust: null, dealer: null, total: null, ...net.get(date), date, futures: futures.get(date)?.foreign ?? null, turnover: turnover.get(date)?.c ?? null }))
    .map((f, i, list) => ({ ...f, futuresChg: f.futures == null || list[i + 1]?.futures == null ? null : f.futures - list[i + 1].futures })).slice(0, 5);
  // 期貨這次沒有抓到時的說明。daily/macro.ps1 只在抓不到時留這一列，來源恢復後就消失
  const lost = find('futures-note');
  const held = flows.find((f) => f.futures != null);
  const futuresNote = lost ? `${lost.refused ? '期貨資料來源目前拒絕連線' : '期貨資料這次沒有抓到'}，請自行查證${held ? ` ${day(held.date)} 之後的數字` : ''}` : '';
  const turnover20 = meanOf([...turnover.values()].map((r) => r.c), 20);
  const otc = last(series(find('flows-otc'), ['foreign', 'trust', 'dealer'])) ?? null;

  const perMarket = (of) => Object.fromEntries(Object.keys(MARKETS).map((m) => [m, of(m, stocks.filter((s) => s.market === m))]));
  // 加密貨幣用 CoinGecko 各類別 24 小時的市值變動，台股與美股用各族群個股當日漲跌的中位數
  const coins = macro.filter((r) => r.kind === 'sector');
  const leaders = perMarket((m, mine) => {
    const { date, list } = m === 'crypto' ? { date: coins[0]?.at ?? null, list: coins } : sectorMoves(mine);
    return { date, ...endsOf(list) };
  });
  const topics = perMarket((_, mine) => endsOf(sectorMoves(mine, 'themes').list));
  const heavy = perMarket((_, mine) => mine.filter((s) => s.weight != null && s.board !== 'tpex').sort((x, y) => y.weight - x.weight).slice(0, 8).map(({ name, symbol, chg, date }) => ({ name, symbol, chg, date })));

  const stockOf = new Map(stocks.map((s) => [s.key, s]));
  const events = macro.flatMap((r) => {
    if (r.kind === 'event') {
      const place = COUNTRIES[r.country] || r.country;
      const at = Date.parse(r.at);
      if (r.impact === 'Holiday') return [{ key: r.symbol, ...allDay(at, r.country === 'USD'), title: `${place}銀行假日（股市多半休市）`, type: 'holiday' }];
      return [{ key: r.symbol, at, high: r.impact === 'High', title: `${place} ${EVENTS[r.title] || r.title}`, forecast: r.forecast, previous: r.previous, type: 'data', result: !!(r.forecast || r.previous) }];
    }
    if (r.kind === 'earnings') {
      const at = Date.parse(r.at);
      const stock = stockOf.get(`${r.market}:${r.code}`);
      return [{ key: r.symbol, ...allDay(at, r.market === 'us'), at, high: (stock?.weight ?? 0) >= 2, title: `${stock?.name || r.code} ${r.code} ${r.market === 'tw' ? '法說會／財報' : '財報'}${r.estimate ? '（預估日期）' : ''}`, type: 'earnings', who: `${stock?.name || r.code} ${r.code}`, estimate: !!r.estimate, result: true }];
    }
    return [];
  }).sort((a, b) => a.at - b.at);

  const news = macro.filter((r) => r.kind === 'news').map((r) => ({ key: r.symbol, topic: r.topic, at: Date.parse(r.at), title: r.title, source: r.source, url: /^https:\/\//.test(r.url) ? r.url : null })).sort((a, b) => b.at - a.at);
  return { gauges, mood, flows, futuresNote, turnover20, otc, leaders, topics, heavy, links: buildLinks(sets), events, known: knownUntil(macro), news };
}

// 每月固定的結算日。guess 是依規則推算的日期，遇假日會提前或順延
function expiries(now) {
  const weekday = (t) => new Date(t).getUTCDay();
  const third = (y, m, w) => Date.UTC(y, m, 15 + ((w - weekday(Date.UTC(y, m, 15)) + 7) % 7));
  const final = (y, m, w) => Date.UTC(y, m + 1, 0) - ((weekday(Date.UTC(y, m + 1, 0)) - w + 7) % 7) * DAY;
  const t = new Date(now);
  return [-1, 0, 1].flatMap((k) => {
    const y = t.getUTCFullYear();
    const m = t.getUTCMonth() + k;
    const quarter = (m + 1) % 3 === 0;
    return [
      { key: `tw-${m}`, at: third(y, m, 3) + 5.5 * HOUR, on: third(y, m, 3), guess: true, title: '台指期與選擇權月結算' },
      { key: `us-${m}`, at: third(y, m, 5) + 21 * HOUR, on: third(y, m, 5), us: true, guess: true, title: quarter ? '美股季度期權到期（四巫日）' : '美股月期權到期' },
      { key: `btc-${m}`, at: final(y, m, 5) + 8 * HOUR, title: quarter ? '比特幣季度期權交割（Deribit）' : '比特幣月期權交割（Deribit）' },
    ];
  });
}
// 過去 36 小時到未來 10 天的事件，下一次 FOMC 不論多遠都列出
const agendaAt = (events, now) => [...events, ...expiries(now)].filter((e) => e.at > now - 1.5 * DAY && (e.at < now + 10 * DAY || e.key === 'fomc')).sort((a, b) => a.at - b.at)
  .map((e) => ({ type: 'expiry', ...e, when: e.at < now ? 'past' : e.at < now + 2 * DAY ? 'soon' : 'later' }));
const whenOf = (e) => (e.on == null ? stamp(e.at).slice(5) : `${stamp(e.on).slice(5, 10)}${e.us ? '（美東）' : ''}`);

/* ========== 模型：覆盤 prompt ========== */
const SLOTS = { morning: '早報', close: '台股收盤後', open: '美股開盤前' };
const slotAt = (now) => {
  const h = new Date(now + 8 * HOUR).getUTCHours();
  if (h >= 13 && h < 19) return 'close';
  return h >= 19 && h < 23 ? 'open' : 'morning';
};

// 自己填的兩項是當天的數字，隔天就不再使用。瀏覽器裡存的可能是壞掉的內容，看不懂的略過
const readManual = (text, today) => {
  let kept = null;
  try { kept = JSON.parse(text); } catch { /* 當成空的 */ }
  const [etf, liq] = ['etf', 'liq'].map((k) => (kept?.day === today && typeof kept[k] === 'string' ? kept[k].slice(0, 80) : ''));
  return { day: today, etf, liq };
};

// 每個數字都附日期，抓不到的寫「缺」。內容和 site/model-review.js 的 brief 相同，改的時候兩邊一起改
function composeBrief(review, { slot, etf, liq }, now) {
  const { mood, flows, futuresNote, turnover20, otc, leaders, heavy, links } = review;
  const lack = '缺（本站沒有可靠的自動來源，請先上網查證；查不到就註明資料缺漏，不要推測）';
  const typed = (text) => (text.trim() ? `${text.trim()}（${stamp(now).slice(0, 10)} 手動填入）` : lack);
  const val = (v, digits) => (v == null ? '缺' : num(v, digits));
  const move = (v, digits, unit) => (v == null ? '缺' : signed(v, digits, unit));

  // 指數、總經與 BTC、ETH
  const gaugeOf = (key) => review.gauges.find((g) => g.key === key);
  const spot = (g) => `月線 ${val(g.ma20, g.digits)}、季線 ${val(g.ma60, g.digits)}、近 20 日區間 ${val(g.lo20, g.digits)}–${val(g.hi20, g.digits)}`;
  const index = (key, label) => {
    const g = gaugeOf(key);
    return g ? `${label}：${num(g.close, g.digits)} / ${move(g.chg)}（${fullDay(g.date)} 收盤；5 日 ${move(g.chg5)}、20 日 ${move(g.chg20)}；${spot(g)}）` : `${label}：缺`;
  };
  const gauge = (key, label) => {
    const g = gaugeOf(key);
    if (!g) return `${label}：缺`;
    const by = (v) => (g.unit ? move(v, 1, ' 個基點') : move(v));
    return `${label}：${num(g.close, g.digits)}${g.unit}（${fullDay(g.date)}；1 日 ${by(g.chg)}、5 日 ${by(g.chg5)}、20 日 ${by(g.chg20)}）`;
  };
  const coin = (key) => {
    const g = gaugeOf(key);
    if (!g) return `${key} 缺`;
    const now = g.live == null ? '' : `${num(g.live)} 美元 / 24H ${move(g.live24)}（${stamp(Date.parse(g.liveAt))}）；`;
    return `${key} ${now}日線 ${num(g.close)} / ${move(g.chg)}（${fullDay(g.date)} 收盤；5 日 ${move(g.chg5)}、20 日 ${move(g.chg20)}；${spot(g)}）`;
  };
  const ends = (market) => {
    const list = (side) => leaders[market][side].map((r) => `${r.name} ${move(r.chg, 1)}`).join('、') || '缺';
    return `相對強勢：${list('up')}；相對弱勢：${list('down')}`;
  };
  const at = (time) => (time ? stamp(Date.parse(time)) : '日期不明');
  const session = (market) => (leaders[market].date ? fullDay(leaders[market].date) : '日期不明');
  // 停牌的個股日期會比較舊，另外標出來
  const big = (market) => heavy[market].map((r) => `${market === 'tw' ? `${r.name} ` : ''}${r.symbol} ${move(r.chg)}${r.date === leaders[market].date ? '' : `（${day(r.date)}）`}`).join('、') || '缺';

  // 台股籌碼。三種資料的公布時間不同，各取最新的一天
  const net = flows.find((f) => f.total != null);
  const held = flows.find((f) => f.futures != null);
  const traded = flows.find((f) => f.turnover != null);
  const bought = (v) => (v == null ? '缺' : v === 0 ? '持平' : `${v > 0 ? '買超' : '賣超'} ${num(Math.abs(v), 1)} 億`);
  const lots = (v) => (v == null ? '缺' : netLots(v));
  const turned = (v, chg) => `，前一日${lots(v - chg)}，${netTurn(v, chg)}`;

  // 行事曆依現在的時間重算，頁面開著幾小時也不會把過去的事件寫成即將發生
  const events = agendaAt(review.events, now);
  const agenda = (when, none) => {
    const lines = events.filter((e) => e.when === when)
      .map((e) => `  * ${whenOf(e)}｜${e.title}${e.guess ? '（推算日，遇假日會調整）' : ''}${e.forecast ? `，預期 ${e.forecast}` : ''}${e.previous ? `，前值 ${e.previous}` : ''}${when === 'past' && e.result ? '，公布結果：缺，請查證' : ''}`);
    if (!review.known || review.known < now) lines.push('  * 經濟數據：缺，請自行查證');
    else if (when === 'soon' && review.known < now + 2 * DAY) lines.push(`  * 經濟數據：行事曆只到 ${stamp(review.known).slice(5)}，之後的請自行查證`);
    if (when === 'later' && !events.some((e) => e.key === 'fomc' && e.when !== 'past')) lines.push('  * 下一次 FOMC 日期：缺，請自行查證');
    if (when === 'later' && !events.some((e) => e.type === 'earnings')) lines.push('  * 大型公司財報：近 10 天沒有列出，請自行確認');
    return lines.join('\n') || `  * ${none}`;
  };
  const upTo = (d) => (d ? `（到 ${fullDay(d)}）` : '');
  const headlines = (topic) => review.news.filter((n) => n.topic === topic).map((n) => `  * ${stamp(n.at).slice(5)}｜${n.title}（${n.source}）`).join('\n') || '  * 缺，請自行查證近 24 小時的重要消息';

  return `# 角色與任務

請你扮演一位擁有 20 年跨市場實戰經驗、精通宏觀流動性與資產配置的頂級首席分析師。請根據我提供的最新盤勢資訊，撰寫一篇具深度與統整力的「全球跨市場每日覆盤（加密貨幣／美股／台股）」，幫我釐清三大市場的連動邏輯與資金情緒，並提供具體的配置與風控建議。

# 輸入資訊

**目前時段：** ${SLOTS[slot]}（請依時段切換覆盤重點）
**產生時間：** ${stamp(now)}（台北時間）
**時區說明：** 有幾點幾分的都是台北時間。收盤日期是各市場當地的交易日：美股與美國指標是美東日期；加密貨幣以 UTC 計，日線在台北時間隔天 08:00 收盤。
**資料說明：** 數字由程式從公開來源抓取，每項附日期。日期落後或標示「缺」的項目，請先查證再引用，不要自行編造數字。

**1. 加密貨幣（24H 風險情緒與流動性風向球）：**
* **核心指標：**
  * ${coin('BTC')}
  * ${coin('ETH')}
  * 總市值與市佔率（${at(mood.at)}）：總市值 ${mood.cap == null ? '缺' : `${num(mood.cap / 1e12)} 兆美元（24H ${move(mood.capChg)}）`}；比特幣市佔率（BTC.D）${mood.btc == null ? '缺' : `${num(mood.btc)}%${mood.btcMove == null ? '' : `（自 ${fullDay(mood.btcSince)} 變動 ${move(mood.btcMove, 2, ' 個百分點')}）`}`}；以太幣市佔率 ${mood.eth == null ? '缺' : `${num(mood.eth)}%`}
* **市場情緒與籌碼：**
  * 恐懼與貪婪指數：${mood.fear == null ? '缺' : `${mood.fear}（${fullDay(mood.fearDate)}；前一日 ${mood.fearPrev ?? '缺'}、一週前 ${mood.fearWeek ?? '缺'}；0 極度恐懼，100 極度貪婪）`}
  * 比特幣現貨 ETF 淨流入/流出：${typed(etf)}
  * 全網爆倉量：${typed(liq)}
  * 永續合約資金費率（${at(mood.fundingAt)}；每 8 小時，Binance、OKX、Bybit 以未平倉量加權${mood.exchanges < 3 && mood.exchanges ? `，這次只有 ${mood.exchanges} 家有資料，不能和前幾天比` : ''}）：BTC ${move(mood.funding, 4)}、ETH ${move(mood.fundingEth, 4)}；BTC 未平倉合計 ${mood.oi == null ? '缺' : `${num(mood.oi / 1e8, 1)} 億美元`}
* **強勢 / 弱勢板塊（24H 市值變動，${at(leaders.crypto.date)}）：** ${ends('crypto')}

**2. 美股（全球資產定價錨點）：**
* **四大指數：**
  * ${index('^GSPC', '標普 500（S&P 500）')}
  * ${index('^IXIC', '那斯達克（NASDAQ）')}
  * ${index('^SOX', '費城半導體（SOX）')}（與台股高度連動）
  * ${index('^DJI', '道瓊工業（DJI）')}
* **總經與關鍵指標：**
  * ${gauge('^TNX', '10 年期美債殖利率')}
  * ${gauge('DX-Y.NYB', '美元指數（DXY）')}
  * ${gauge('^VIX', 'VIX 恐慌指數')}
* **關鍵權值（${session('us')} 收盤）：** ${big('us')}
* **領漲領跌族群（${session('us')} 漲跌中位數）：** ${ends('us')}

**3. 台股（亞股科技供應鏈與外資籌碼）：**
* **大盤與櫃買：**
  * ${index('^TWII', '加權指數')}
  * 上市成交值：${traded ? `${num(traded.turnover, 0)} 億（${fullDay(traded.date)}${turnover20 ? `；20 日均值 ${num(turnover20, 0)} 億` : ''}）` : '缺'}
  * ${index('otc', '櫃買指數（OTC）')}
* **三大法人與匯率：**
  * 上市（${net ? fullDay(net.date) : '缺'}）：外資 ${bought(net?.foreign)}；投信 ${bought(net?.trust)}；自營商 ${bought(net?.dealer)}；合計 ${bought(net?.total)}
  * 近幾日外資：${flows.filter((f) => f.foreign != null).map((f) => `${day(f.date)} ${bought(f.foreign)}`).join('、') || '缺'}
  * 上櫃（${otc ? fullDay(otc.date) : '缺'}）：外資 ${bought(otc?.foreign)}；投信 ${bought(otc?.trust)}；自營商 ${bought(otc?.dealer)}
  * 外資臺股期貨未平倉（${held ? fullDay(held.date) : '缺'}）：${lots(held?.futures)}${held?.futuresChg == null ? '' : turned(held.futures, held.futuresChg)}${futuresNote && `；${futuresNote}`}
  * ${gauge('TWD=X', '美元兌新台幣')}，數字上升代表新台幣貶值
* **關鍵權值（${session('tw')} 收盤）：** ${big('tw')}
* **領漲 / 領跌族群（${session('tw')} 漲跌中位數）：** ${ends('tw')}

**4. 跨市場重要新聞 / 總經事件：**
* **[宏觀 / 央行]：**
${headlines('macro')}
* **[產業 / 監管]：**
${headlines('trade')}
* **過去 36 小時：**
${agenda('past', '沒有列入行事曆的事件')}
* **未來 48 小時：**
${agenda('soon', '行事曆上沒有重要事件')}
* **更後面（經濟數據行事曆只涵蓋本週，下週的數據請自行查證）：**
${agenda('later', '行事曆上沒有重要事件')}

**5. 近 30 個交易日相關係數（日漲跌幅）：** BTC 與那斯達克 ${val(links.btcNdx)}${upTo(links.usTo)}；那斯達克與隔日台股加權 ${val(links.ndxTw)}${upTo(links.twTo)}；BTC 與隔日台股加權 ${val(links.btcTw)}${upTo(links.twTo)}

---

# 輸出要求與結構

### 1. 標題
提煉出今日「三大市場最核心的共同主線」或「最大背離現象」，簡潔有力。
* 範例：「美債殖利率飆升引爆去槓桿！加密貨幣領跌、費半破線，台股外資期現貨同步警戒」
* 範例：「流動性回溫共振！BTC 領先突圍、美股科技續強，台股內外資齊買迎補漲？」

### 2. 跨市場核心觀點（摘要）
用 3～5 句話總結今日全球資金處於 **Risk-On（風險偏好升溫）** 還是 **Risk-Off（避險降溫）** 狀態，點出三大市場是否呈現「同步共振」還是「脫鉤背離」。

### 3. 三大市場盤面快評
* **加密貨幣：** 解讀 BTC 與 ETH 的強弱、關鍵支撐壓力位，並結合 **BTC.D（市佔率）與 ETF 資金流**，判斷資金是在比特幣避險，還是外溢到山寨幣（Altcoins）。
* **美股：** 結合 **DXY 美元指數、10 年期美債殖利率與 VIX**，剖析美股四大指數（特別是費半對科技股的指引）的技術面結構與板塊輪動。
* **台股：** 分析加權與櫃買指數強弱、**三大法人（外資現貨＋期貨）與新台幣匯率**的籌碼意圖，點出關鍵支撐壓力與主流族群動向。

### 4. 跨市場連動與背離深度解析
* **傳導鏈追蹤：** 分析「總經消息 / 流動性變化 → 加密貨幣（最敏感）→ 美股科技/費半 → 台股電子/外資」的連鎖反應。
* **異常訊號捕捉：** 明確指出三大市場中是否有**「領先轉強」或「領先轉弱」的背離訊號**（例如：美股創高但 BTC 領先滯漲、或費半大漲但台股外資反向調節）。

### 5. 資產配置與操作策略
* **水位與風險控管：** 根據整體風險情緒，給出跨市場的防禦與進攻節奏建議（如降低槓桿、拉高現金比重，或分批逢回承接）。
* **各市場關注重點（不推薦單一標的）：** 分別點出加密貨幣、美股、台股接下來 1～3 個交易日適合留意的**板塊/族群方向**與**關鍵防守價位**。
* **近期關鍵事件預警：** 列出未來 24～48 小時最可能牽動三大市場波動的核心變數（如即將公布的經濟數據、重磅財報、期權交割日等）。

---

# 風格與語氣

* **宏觀視角、邏輯緊湊：** 避免把三個市場當成三篇獨立新聞來寫，務必強調「資金互通、彼此驗證」的跨市場思維。
* **高可讀性排版：** 善用條列式與**粗體標示關鍵數字與多空轉折**，並於適合處標註視覺化建議（如：\`[建議插入圖表：BTC、那斯達克與台股加權近 30 日相關性對照圖]\`）。
* **結尾互動：** 文末提出 1 個跨市場討論問題，引導讀者留言交流（例如：「你覺得這次加密貨幣的回調是美股的先行指標，還是獨立洗盤？」）。
`;
}

/* ========== 模型：處置股 ========== */
const taipeiDay = (now = Date.now()) => Number(new Date(now + 8 * HOUR).toISOString().slice(0, 10).replaceAll('-', ''));
const daysBetween = (a, b) => (dayTime(b) - dayTime(a)) / DAY;

// 同一檔可能連續被處置好幾次：正在處置的合成一段，沒有的話列最近一次即將開始的。listed 是名單的日期，沒抓到時是 null
function buildDisposal(macro, today) {
  const r = macro.find((x) => x.kind === 'disposal');
  if (!r) return { listed: null, stocks: {} };
  const [from, to, every] = [r.from, r.to, r.every].map(parse);
  const found = {};
  parse(r.code).forEach((symbol, i) => {
    if (to[i] >= today) (found[symbol] ||= []).push({ from: from[i], to: to[i], every: every[i] || 0 });
  });
  const stocks = Object.fromEntries(Object.entries(found).map(([symbol, list]) => {
    const now = list.filter((x) => x.from <= today);
    const use = now.length ? now : [list.reduce((a, b) => (b.from < a.from ? b : a))];
    return [symbol, { active: now.length > 0, from: Math.min(...use.map((x) => x.from)), to: Math.max(...use.map((x) => x.to)), every: Math.max(...use.map((x) => x.every)) }];
  }));
  return { listed: r.got ?? null, stocks };
}

/* ========== 模型：自選股與現價 ========== */
const idOf = ({ market, symbol }) => `${market}:${symbol}`;
const positive = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

// 瀏覽器裡存的可能是舊版或壞掉的內容，看不懂的略過
function readWatch(text) {
  let list = null;
  try { list = JSON.parse(text || '[]'); } catch { /* 當成空的 */ }
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter((w) => {
    if (!w || !Object.keys(MARKETS).includes(w.market) || typeof w.symbol !== 'string' || !w.symbol || w.symbol.length > 20 || seen.has(idOf(w))) return false;
    return seen.add(idOf(w));
  }).slice(0, WATCH_MAX).map((w) => ({
    market: w.market, symbol: w.symbol, name: String(w.name || w.symbol).slice(0, 80), en: String(w.en || '').slice(0, 80),
    day: positive(w.day), close: positive(w.close), atr: positive(w.atr), cost: positive(w.cost),
  }));
}

// 記下加入那天的收盤與 ATR：停損與目標要固定，不能跟著股價往下移
const entryOf = (s) => ({ market: s.market, symbol: s.symbol, name: s.name, en: s.en || '', day: s.date, close: s.close, atr: (s.close * s.atrp) / 100, cost: null });

// 美股與加密貨幣的名稱是英文，常用的中文名稱列在這裡，搜尋才找得到
const NICKNAMES = {
  us: {
    AAPL: '蘋果', MSFT: '微軟', NVDA: '輝達', AMZN: '亞馬遜', AVGO: '博通', GOOGL: '谷歌', GOOG: '谷歌', META: '臉書', TSLA: '特斯拉', 'BRK-B': '波克夏', LLY: '禮來', JPM: '摩根大通', MU: '美光', AMD: '超微', XOM: '埃克森美孚',
    JNJ: '嬌生', WMT: '沃爾瑪', MA: '萬事達', CSCO: '思科', COST: '好市多', CVX: '雪佛龍', PG: '寶僑', KO: '可口可樂', GE: '奇異', MRK: '默克', HD: '家得寶', UNH: '聯合健康', BAC: '美國銀行', INTC: '英特爾', CAT: '開拓重工', TXN: '德州儀器',
    AMGN: '安進', NFLX: '網飛', WFC: '富國銀行', DIS: '迪士尼', GS: '高盛', AMAT: '應用材料', ORCL: '甲骨文', LRCX: '科林研發', VZ: '威訊', MCD: '麥當勞', MS: '摩根士丹利', ABT: '亞培', PEP: '百事可樂', C: '花旗', KLAC: '科磊', QCOM: '高通',
    BLK: '貝萊德', AXP: '美國運通', PFE: '輝瑞', STX: '希捷', MRVL: '邁威爾', WDC: '威騰', LMT: '洛克希德馬丁', BA: '波音', CRM: '賽富時', SBUX: '星巴克', UBER: '優步', DELL: '戴爾', SNDK: '晟碟', SKHY: 'SK 海力士', NKE: '耐吉', HON: '漢威',
    ADI: '亞德諾', ADBE: '奧多比', ARM: '安謀', ASML: '艾司摩爾', GM: '通用汽車', HLT: '希爾頓', MAR: '萬豪', MRNA: '莫德納', NXPI: '恩智浦', PDD: '拼多多', SNPS: '新思科技', CDNS: '益華電腦', TER: '泰瑞達', MCHP: '微芯', ON: '安森美', GFS: '格羅方德', TSM: '台積電 ADR',
    F: '福特', TM: '豐田', HMC: '本田', RACE: '法拉利', NIO: '蔚來', LI: '理想汽車', XPEV: '小鵬汽車', HOG: '哈雷', SONY: '索尼', SAP: '思愛普', NOK: '諾基亞', ERIC: '愛立信', HPQ: '惠普', HPE: '慧與', LOGI: '羅技', GLW: '康寧', SMCI: '美超微', PHG: '飛利浦',
    UMC: '聯電 ADR', ASX: '日月光 ADR', CHT: '中華電信 ADR', HIMX: '奇景光電', SIMO: '慧榮', AMKR: '艾克爾', STM: '意法半導體', JBL: '捷普', FLEX: '偉創力', CLS: '天弘', TEL: '泰科電子', APH: '安費諾', ACN: '埃森哲', RBLX: '機器磚塊', DUOL: '多鄰國', MSTR: '微策略',
    BABA: '阿里巴巴', JD: '京東', BIDU: '百度', NTES: '網易', TCOM: '攜程', BILI: '嗶哩嗶哩', TME: '騰訊音樂', YUMC: '百勝中國', CPNG: '酷澎', SE: '冬海', MELI: '美客多', ABNB: '愛彼迎', BKNG: '繽客', EXPE: '智遊網', LYFT: '來福車', T: '美國電話電報', CMCSA: '康卡斯特', VOD: '沃達豐',
    V: '威士', SCHW: '嘉信理財', COF: '第一資本', USB: '美國合眾銀行', STT: '道富', BX: '黑石', HOOD: '羅賓漢', IBKR: '盈透證券', NDAQ: '那斯達克', ICE: '洲際交易所', CME: '芝商所', SPGI: '標普全球', MCO: '穆迪', MET: '大都會人壽', PRU: '保德信', AIG: '美國國際集團', AFL: '美國家庭人壽', CB: '安達', MFC: '宏利', SLF: '永明',
    HSBC: '匯豐', UBS: '瑞銀', DB: '德意志銀行', BCS: '巴克萊', MUFG: '三菱日聯', SMFG: '三井住友', MFG: '瑞穗', NMR: '野村', ABBV: '艾伯維', BMY: '必治妥施貴寶', GILD: '吉利德', REGN: '再生元', VRTX: '福泰製藥', BIIB: '百健', TMO: '賽默飛世爾', DHR: '丹納赫', MDT: '美敦力', ISRG: '直覺手術', BSX: '波士頓科學', SYK: '史賽克',
    NVO: '諾和諾德', AZN: '阿斯特捷利康', NVS: '諾華', SNY: '賽諾菲', GSK: '葛蘭素史克', TAK: '武田', TEVA: '梯瓦', GEHC: '奇異醫療', GEV: '奇異維諾瓦', RTX: '雷神', NOC: '諾斯洛普格魯曼', GD: '通用動力', DE: '迪爾', FDX: '聯邦快遞', UPS: '優比速', UNP: '聯合太平洋', EMR: '艾默生', ETN: '伊頓', OTIS: '奧的斯', JCI: '江森自控', CARR: '開利', CMI: '康明斯', RKLB: '火箭實驗室',
    DAL: '達美航空', UAL: '聯合航空', AAL: '美國航空', LUV: '西南航空', CCL: '嘉年華', RCL: '皇家加勒比', MGM: '美高梅', LVS: '金沙', WYNN: '永利', H: '凱悅', YUM: '百勝餐飲', DPZ: '達美樂', CMG: '奇波雷', WEN: '溫蒂漢堡', MAT: '美泰兒', HAS: '孩之寶', WHR: '惠而浦', TGT: '目標百貨', LOW: '勞氏', M: '梅西百貨', BBY: '百思買', GAP: '蓋璞', UAA: '安德瑪',
    CL: '高露潔', KMB: '金百利克拉克', EL: '雅詩蘭黛', KHC: '卡夫亨氏', MDLZ: '億滋', GIS: '通用磨坊', HSY: '好時', UL: '聯合利華', BUD: '百威英博', DEO: '帝亞吉歐', PM: '菲利普莫里斯', MO: '奧馳亞', COP: '康菲', OXY: '西方石油', SLB: '斯倫貝謝', HAL: '哈里伯頓', BP: '英國石油', SHEL: '殼牌', TTE: '道達爾', FSLR: '第一太陽能',
    LIN: '林德', DOW: '陶氏', DD: '杜邦', SHW: '宣偉', NUE: '紐柯', AA: '美國鋁業', FCX: '自由港', NEM: '紐蒙特', B: '巴里克', RIO: '力拓', BHP: '必和必拓', VALE: '淡水河谷',
  },
  crypto: { BTC: '比特幣', ETH: '以太幣', BNB: '幣安幣', XRP: '瑞波幣', SOL: '索拉納', TRX: '波場', DOGE: '狗狗幣', ADA: '艾達幣', LTC: '萊特幣', AVAX: '雪崩', SHIB: '柴犬幣', DOT: '波卡', BCH: '比特幣現金', XLM: '恆星幣' },
};
const nickname = (s) => NICKNAMES[s.market]?.[s.symbol] || '';
// 依代號、名稱、英文名稱與簡稱找個股，三個市場一起找。代號完全相同的在最前面，再來是開頭相同的，一樣的話目前所在的市場優先
function findStocks(stocks, text, market, most = 12) {
  const word = text.trim().toLowerCase();
  if (!word) return [];
  const rank = (s) => {
    const names = [s.symbol, s.name, s.abbr, s.en, nickname(s)].map((x) => x.toLowerCase());
    if (names[0] === word) return 0;
    if (names.some((x) => x.startsWith(word))) return 1;
    return names.some((x) => x.includes(word)) ? 2 : 3;
  };
  return stocks.map((s) => ({ s, rank: rank(s) })).filter((x) => x.rank < 3)
    .sort((a, b) => a.rank - b.rank || (b.s.market === market) - (a.s.market === market)).slice(0, most).map((x) => x.s);
}

// 空白是清除（null），看不懂是 undefined
const costOf = (text) => {
  const v = text.trim().replace(/[,，\s]/g, '');
  if (v === '') return null;
  return /^\d*\.?\d+$|^\d+\.$/.test(v) && Number(v) > 0 && Number(v) < 1e9 ? Number(v) : undefined;
};

// 個股比較：每個期間是幾根日線，加密貨幣每天都有交易，所以另外算
const SPANS = { month: ['1 個月', 20, 30], quarter: ['3 個月', 60, 90], half: ['半年', 120, 180], year: ['1 年', 240, 365] };
const RIVALS = 3; // 一次最多和幾檔比
const BENCHES = { tw: { symbol: '^TWII', name: '加權指數' }, us: { symbol: '^GSPC', name: 'S&P 500' } };
const WEEKLY = 'week'; // K 線圖另外可以選週線
const spanBars = (span, market) => SPANS[span][market === 'crypto' ? 2 : 1];
// 把一檔的收盤對到指定的日期。那天沒有交易就沿用前一天，還沒有資料是 null
const closesOn = (dates, { d, c }) => {
  let at = 0;
  let held = null;
  return dates.map((date) => {
    for (; at < d.length && d[at] <= date; at += 1) held = c[at] ?? held;
    return held;
  });
};
// 每一檔從同一天的 0% 開始的漲跌幅，日期以第一檔為準。late 是資料最晚開始、讓起點往後移的那一檔
const versusOf = (bars, count) => {
  const dates = bars[0].d.slice(-1 - count);
  const closes = bars.map((b) => closesOn(dates, b));
  const starts = closes.map((c) => c.findIndex((v) => v != null));
  const from = Math.max(...starts);
  const late = from > 0 ? starts.indexOf(from) : dates.length <= count ? 0 : null;
  return { d: dates.slice(from), lines: closes.map((c) => c.slice(from).map((v) => 100 * (v / c[from] - 1))), late };
};
const gainOver = (dates, bars, count) => {
  if (dates.length <= count) return null;
  const [from, to] = closesOn([dates[dates.length - 1 - count], last(dates)], bars);
  return from == null ? null : 100 * (to / from - 1);
};
const closesOf = (sets) => Object.fromEntries(Object.entries(sets).flatMap(([market, rows]) => rows.map(({ symbol, d, o, h, l, c, v }) => [idOf({ market, symbol }), { d, o, h, l, c, v }])));

// 把日線合成週線，每週從星期一開始算。from 是那週第一個交易日，d 是最後一個
const weeks = new WeakMap();
function weeklyOf(bars) {
  if (weeks.has(bars)) return weeks.get(bars);
  const w = { from: [], d: [], o: [], h: [], l: [], c: [], v: [] };
  let week = null;
  bars.d.forEach((d, i) => {
    const at = Math.floor((dayTime(d) / DAY + 3) / 7); // 1970/01/01 是星期四
    if (at !== week) Object.entries({ from: d, d, o: bars.o[i], h: bars.h[i], l: bars.l[i], c: bars.c[i], v: 0 }).forEach(([key, v]) => w[key].push(v));
    week = at;
    const n = w.d.length - 1;
    w.d[n] = d;
    w.h[n] = Math.max(w.h[n], bars.h[i]);
    w.l[n] = Math.min(w.l[n], bars.l[i]);
    w.c[n] = bars.c[i];
    w.v[n] += bars.v[i];
  });
  weeks.set(bars, w);
  return w;
}
// K 線圖的均線是幾天，週線是幾週。20 天是月線，60 天是季線。日線合成的週線只有 80 根左右，所以不畫 60 週
const AVERAGES = [5, 10, 20, 60];
const averagesIn = (span) => (span === WEEKLY ? [5, 10, 20] : AVERAGES);
// K 線圖要畫的最後幾根。均線用全部的資料算，所以最左邊那幾根也有值
function candlesOf(bars, count, lengths = AVERAGES) {
  const cut = (a) => a.slice(-count);
  const { d, o, h, l, c, v } = bars;
  return { d: cut(d), o: cut(o), h: cut(h), l: cut(l), c: cut(c), v: cut(v), ma: Object.fromEntries(lengths.map((n) => [n, cut(sma(c, n))])), chg: cut(c.map((x, i) => (i ? 100 * (x / c[i - 1] - 1) : null))) };
}
// 依期間用日線或週線，週線用全部的資料
const chartOf = (bars, span, market) => (span === WEEKLY ? { ...candlesOf(weeklyOf(bars), Infinity, averagesIn(span)), from: weeklyOf(bars).from } : candlesOf(bars, spanBars(span, market)));
// K 線圖下面可以加的指標。前 warm 根的資料還不夠，所以不畫。marks 是參考線，沒有 range 的就依數值決定上下限
const SIGNS = {
  rsi: { name: 'RSI', title: 'RSI 14', warm: 14, range: [0, 100], marks: [70, 30], lines: (x) => [['', x.rsi]] },
  kd: { name: 'KD', title: 'KD 9-3-3', warm: 8, range: [0, 100], marks: [80, 20], lines: (x) => [['K', x.k], ['D', x.d]] },
  macd: { name: 'MACD', title: 'MACD', warm: 33, marks: [0], lines: (x) => [['DIF', x.dif], ['訊號', x.dif.map((v, i) => v - x.hist[i])]], columns: (x) => x.hist },
};
function signOf(bars, key, count) {
  const { title, warm, range, marks, lines, columns } = SIGNS[key];
  const x = indicators(bars);
  const cut = (a) => a.map((v, i) => (i < warm ? null : v)).slice(-count);
  const drawn = lines(x).map(([name, values]) => ({ name, values: cut(values) }));
  const bulk = columns ? cut(columns(x)) : null;
  const known = [...drawn.flatMap((line) => line.values), ...(bulk || []), ...marks].filter((v) => v != null);
  const [lo, hi] = range || [Math.min(...known), Math.max(...known)];
  return { key, title, marks, lines: drawn, columns: bulk, lo, hi: hi > lo ? hi : lo + 1 };
}
// 時間軸：期間短的每 5 天標一次日期，長的標月份，一月改標年份
function dateTicks(days) {
  const count = days.length;
  if (count <= 45) return days.flatMap((d, i) => ((count - 1 - i) % 5 === 0 ? [{ i, text: day(d) }] : []));
  const monthOf = (d) => Math.floor(d / 100);
  const months = days.flatMap((d, i) => (i && monthOf(d) !== monthOf(days[i - 1]) ? [{ i, month: monthOf(d) % 100, year: Math.floor(d / 1e4) }] : []));
  const step = Math.ceil(months.length / 6);
  return months.filter((x) => (x.month - 1) % step === 0).map(({ i, month, year }) => ({ i, text: month === 1 ? String(year) : `${month} 月` }));
}

// 每一檔現在的位置。有現價就用現價（只有加密貨幣），否則用最新收盤。unsure 是日線還沒下載，不知道加入後有沒有分割
function follow(list, stocks, closes, prices) {
  const rated = new Map(stocks.map((s) => [s.key, s]));
  return list.map((w) => {
    const key = idOf(w);
    const stock = rated.get(key) || null;
    const quote = w.market === 'crypto' ? prices[w.symbol] : null;
    const now = quote?.price ?? stock?.close ?? null;
    const base = w.cost ?? w.close;
    // 分割或減資後，整段日線會換算，加入時記下的價格就不能再比
    const bars = closes[key];
    const then = w.day && bars ? bars.c[bars.d.indexOf(w.day)] : null;
    const moved = !!then && !!w.close && Math.abs(then / w.close - 1) > 0.02;
    const valid = now != null && !moved;
    const line = (n) => {
      const v = base && w.atr ? base + n * w.atr : 0;
      return valid && v > 0 ? v : null;
    };
    const stop = line(-STOP);
    const goal = line(GOAL);
    const off = (v) => (v == null ? null : 100 * (v / now - 1));
    let state = 'hold';
    if (now == null) state = 'gone';
    else if (moved) state = 'moved';
    else if (stop != null && now <= stop) state = 'stop';
    else if (goal != null && now >= goal) state = 'goal';
    return {
      ...w, key, stock, now, state, stop, goal, unsure: !!stock?.wide && !!w.day && !bars, live: !!quote, date: stock?.date ?? null, chg: quote ? quote.chg : stock?.chg ?? null,
      gain: valid && w.cost ? 100 * (now / w.cost - 1) : null, stopOff: off(stop), goalOff: off(goal),
    };
  });
}

// 漲跌是和 24 小時前比，不是和昨天收盤比
const quotesOf = (list) => Object.fromEntries(list.flatMap((q) => {
  const now = Number(q.lastPrice);
  const open = Number(q.openPrice);
  return String(q.symbol).endsWith('USDT') && now > 0 && open > 0 ? [[q.symbol.slice(0, -4), { price: now, chg: 100 * (now / open - 1) }]] : [];
}));

// 台股與美股的盤中報價不能在這裡轉載，所以連到 Yahoo
const quoteUrl = (s) => {
  if (s.market === 'tw') return `https://tw.stock.yahoo.com/quote/${encodeURIComponent(s.symbol)}.${s.board === 'tpex' ? 'TWO' : 'TW'}`;
  return s.market === 'us' ? `https://finance.yahoo.com/quote/${encodeURIComponent(s.symbol)}` : '';
};

/* ========== 模型：自選股上次看過之後的變化 ========== */
// seen 是上次看過時每一檔的樣子，bans 是處置名單，沒有載入時是 null，沿用上次記下的。一律用收盤比，現價來回跳動不會一直提示
const banOf = (w, bans) => (w.market === 'tw' && bans?.[w.symbol]?.active ? bans[w.symbol] : null);
const shotOf = (w, ban) => ({ day: w.date, state: w.state, setup: w.stock.setup, ban: !!ban });
function watchNews(rows, seen, bans) {
  return rows.flatMap((w) => {
    const was = seen[w.key];
    if (!was || !w.stock || w.unsure) return [];
    const ban = banOf(w, bans);
    const now = shotOf(w, ban);
    const what = [];
    if (now.state !== was.state && ['stop', 'goal'].includes(now.state)) what.push({ what: now.state });
    if (now.setup !== was.setup) what.push({ what: 'setup', from: was.setup, to: now.setup });
    if (now.ban && !was.ban) what.push({ what: 'ban', to: ban.to });
    return what.length ? [{ ...w, since: was.day, what }] : [];
  });
}
// 沒有變化的（和第一次看到的）直接記成現在的樣子，有變化的留到使用者按「知道了」（all）。讀不到資料的保留原樣，移除的不再記
function settleSeen(rows, seen, bans, all) {
  const open = new Set(all ? [] : watchNews(rows, seen, bans).map((w) => w.key));
  return Object.fromEntries(rows.flatMap((w) => {
    const now = w.stock && !w.unsure && !open.has(w.key) ? shotOf(w, bans ? banOf(w, bans) : seen[w.key]?.ban) : seen[w.key];
    return now ? [[w.key, now]] : [];
  }));
}
function readSeen(text) {
  let map = null;
  try { map = JSON.parse(text); } catch { /* 當成空的 */ }
  return map && typeof map === 'object' && !Array.isArray(map) ? Object.fromEntries(Object.entries(map).filter(([, v]) => typeof v?.state === 'string' && typeof v.setup === 'string')) : {};
}

/* ========== 模型：自選股的同步 ========== */
// 每個動作只描述改了什麼，套在帳號裡最新的清單上，兩台裝置同時開著也不會互相蓋掉
function applyOp(list, op) {
  const at = list.findIndex((w) => idOf(w) === op.key);
  if (op.type === 'drop') return at < 0 ? list : list.filter((_, i) => i !== at);
  if (op.type === 'cost') return at < 0 ? list : list.map((w, i) => (i === at ? { ...w, cost: op.cost } : w));
  if (at >= 0 || list.length >= WATCH_MAX) return list;
  const to = Math.min(op.at ?? list.length, list.length);
  return [...list.slice(0, to), op.entry, ...list.slice(to)];
}
function readOps(list) {
  return (Array.isArray(list) ? list : []).flatMap((op) => {
    if (op?.type === 'put') return readWatch(JSON.stringify([op.entry])).map((entry) => ({ type: 'put', id: op.id, key: idOf(entry), entry, at: Number.isInteger(op.at) && op.at >= 0 ? op.at : undefined }));
    if (typeof op?.key !== 'string') return [];
    if (op.type === 'drop') return [{ type: 'drop', id: op.id, key: op.key }];
    return op.type === 'cost' ? [{ type: 'cost', id: op.id, key: op.key, cost: positive(op.cost) }] : [];
  });
}
// 兩份清單之間差了哪些動作
function diffWatch(from, to) {
  const [a, b] = [from, to].map((list) => new Map(list.map((w) => [idOf(w), w])));
  return [
    ...[...a.keys()].filter((key) => !b.has(key)).map((key) => ({ type: 'drop', key })),
    ...[...b].filter(([key]) => !a.has(key)).map(([key, entry]) => ({ type: 'put', key, entry })),
    ...[...b].filter(([key, w]) => a.has(key) && a.get(key).cost !== w.cost).map(([key, { cost }]) => ({ type: 'cost', key, cost })),
  ];
}
// 登入時把這台裝置的清單併進帳號：同一檔以帳號裡的為準，超過上限的留在裝置上
function mergeWatch(mine, local) {
  const has = new Set(mine.map(idOf));
  const extra = local.filter((w) => !has.has(idOf(w)));
  const room = Math.max(0, WATCH_MAX - mine.length);
  return { list: [...mine, ...extra.slice(0, room)], added: Math.min(extra.length, room), left: extra.slice(room) };
}

/* ========== 模型：自訂條件與股數的同步 ========== */
// 帳號裡的另一份資料 {screens, shares}。不和自選股放在一起，因為舊版的頁面寫回清單時，會把它不認得的內容洗掉
const SHARES_MAX = 2 * WATCH_MAX;
const sharesOf = (raw) => Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {}).filter(([key, n]) => /^(tw|us|crypto):.{1,20}$/.test(key) && positive(n)).slice(0, SHARES_MAX));
function readExtras(text) {
  let x = null;
  try { x = JSON.parse(text); } catch { /* 當成空的 */ }
  return { screens: readScreens(JSON.stringify(x?.screens ?? [])), shares: sharesOf(x?.shares) };
}
function applyExtra({ screens, shares }, op) {
  if (op.type === 'shares') {
    const { [op.key]: old, ...rest } = shares;
    return { screens, shares: op.n ? { ...rest, [op.key]: op.n } : rest };
  }
  if (op.type === 'unscreen') return { screens: screens.filter((x) => x.name !== op.name), shares };
  return { screens: putScreen(screens, op.name, op.rules).slice(0, SCREEN_MAX), shares };
}
function readExtraOps(list) {
  return (Array.isArray(list) ? list : []).flatMap((op) => {
    if (op?.type === 'shares') return typeof op.key === 'string' ? [{ type: 'shares', id: op.id, key: op.key, n: positive(op.n) }] : [];
    if (op?.type === 'unscreen') return typeof op.name === 'string' ? [{ type: 'unscreen', id: op.id, name: op.name }] : [];
    return op?.type === 'screen' ? readScreens(JSON.stringify([op])).map((x) => ({ type: 'screen', id: op.id, ...x })) : [];
  });
}
function diffExtras(from, to) {
  const was = new Map(from.screens.map((x) => [x.name, JSON.stringify(x.rules)]));
  return [
    ...from.screens.filter((x) => !to.screens.some((y) => y.name === x.name)).map(({ name }) => ({ type: 'unscreen', name })),
    ...to.screens.filter((x) => was.get(x.name) !== JSON.stringify(x.rules)).map((x) => ({ type: 'screen', ...x })),
    ...[...new Set([...Object.keys(from.shares), ...Object.keys(to.shares)])].filter((key) => from.shares[key] !== to.shares[key]).map((key) => ({ type: 'shares', key, n: to.shares[key] ?? null })),
  ];
}
// 登入時把這台裝置的併進帳號。股數以帳號裡的為準；名稱相同但內容不同的條件兩份都留，名稱後面加數字。放不下的留在裝置上
function mergeExtras(mine, local) {
  const screens = [...mine.screens];
  const taken = (name) => screens.some((y) => y.name === name);
  const left = [];
  let added = 0;
  for (const x of local.screens) {
    const text = JSON.stringify(x.rules);
    if (screens.some((y) => y.name === x.name && JSON.stringify(y.rules) === text)) continue;
    let { name } = x;
    for (let n = 2; taken(name); n++) name = `${x.name.slice(0, NAME_MAX - 3)} ${n}`;
    if (screens.length >= SCREEN_MAX) left.push(x);
    else { screens.push({ name, rules: x.rules }); added += 1; }
  }
  return { all: { screens, shares: sharesOf({ ...mine.shares, ...Object.fromEntries(Object.entries(local.shares).filter(([key]) => !mine.shares[key])) }) }, left: { screens: left, shares: {} }, added };
}

/* ========== 模型：持股總覽 ========== */
// 填了股數的自選股合起來，list 是 follow() 算好的。幣別不同要有美元兌台幣的匯率才能加總，沒有的話 total 是 null
// atStop 是全部碰到停損時的損益，已經跌破的用現在的價格算；drop 是和現在比會再少多少。沒填成本的只算市值與最新一天
function holdingsOf(list, shares, rate) {
  const held = list.filter((w) => shares[w.key]).map((w) => ({ ...w, n: shares[w.key] }));
  const sound = held.filter((w) => w.now != null && w.state !== 'moved');
  const addUp = (rows, toTwd) => {
    const of = (w) => w.n * (toTwd && w.market !== 'tw' ? rate : 1);
    const own = rows.filter((w) => w.cost && w.stop != null);
    const floor = (w) => Math.min(w.stop, w.now);
    return {
      count: rows.length, value: sum(rows.map((w) => of(w) * w.now)), day: sum(rows.map((w) => of(w) * (w.now - w.now / (1 + (w.chg || 0) / 100)))),
      cost: sum(own.map((w) => of(w) * w.cost)), gain: own.length ? sum(own.map((w) => of(w) * (w.now - w.cost))) : null,
      atStop: own.length ? sum(own.map((w) => of(w) * (floor(w) - w.cost))) : null, drop: own.length ? sum(own.map((w) => of(w) * (floor(w) - w.now))) : null,
    };
  };
  const rows = Object.keys(MARKETS).map((market) => [market, sound.filter((w) => w.market === market)]).filter(([, mine]) => mine.length).map(([market, mine]) => ({ market, ...addUp(mine) }));
  let total = null;
  if (rows.length === 1) total = { ...rows[0], unit: UNITS[rows[0].market] };
  else if (rows.length && rate) total = { ...addUp(sound, true), unit: '元' };
  return { rows, total, held: held.length, lost: held.length - sound.length, free: sound.filter((w) => !w.cost || w.stop == null).length };
}

/* ========== 模型：今天的變化 ========== */
// 用同一套規則算出前一根日線當時的分數，和最新一根比。最新一天沒有成交的個股不比
const byScore = (a, b) => Math.max(b.score, b.was) - Math.max(a.score, a.was);
const turnOf = (now, was) => (now.candidate !== was.candidate ? (now.candidate ? 'in' : 'out') : now.candidate && now.setup !== was.setup ? 'setup' : null);
function buildChanges(sets, stocks) {
  return Object.entries(sets).flatMap(([market, rows]) => {
    const bench = rows.find((r) => r.bench);
    if (!bench || bench.d.length < 2) return [];
    const bars = new Map(rows.map((r) => [r.symbol, r]));
    return stocks.filter((s) => s.market === market && s.date === last(bench.d)).flatMap((s) => {
      const row = bars.get(s.symbol);
      const was = rate(row, bench, row.c.length - 2);
      const kind = was && turnOf(s, was);
      return kind ? [{ key: s.key, kind, date: s.date, before: last(row.d, 1), score: s.score, was: was.score, setup: s.setup, wasSetup: was.setup }] : [];
    });
  }).sort(byScore);
}

/* ========== 模型：熱門以外的個股 ========== */
// 台股的日線整份下載的只有成交值與市值最大的約 200 檔（熱門股）。全部的普通股與存託憑證在 wide：一欄是一個項目的表，分數由 daily/wide.ps1 用同一套規則先算好。
// 日線、籌碼與基本面一檔一份（bars/），用到才下載。這裡把熱門股以外的轉成和 analyse 相同的樣子，wide 表示明細要另外下載，more 是自訂條件用得到的籌碼與基本面
// 美股（uswide，市值 10 億美元以上的公司）與加密貨幣（coins）的做法相同，表裡沒有籌碼與基本面
const SPARK_LETTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
const SPARK_AT = Object.fromEntries([...SPARK_LETTERS].map((letter, i) => [letter, i]));
function buildWide(rows, main, hot, market = 'tw') {
  const [table, counts] = ['stocks', 'counts'].map((kind) => rows.find((r) => r.kind === kind));
  const bench = main.find((r) => r.bench);
  if (!table || !counts || !bench) return { stocks: [], changes: [], counts: null };
  const known = new Set(hot.filter((s) => s.market === market).map((s) => s.symbol));
  const fresh = counts.day === last(bench.d); // 這份沒有跟上最新一天時，不能和熱門股的變化放在一起
  const stocks = [];
  const changes = [];
  table.code.forEach((symbol, i) => {
    if (known.has(symbol)) return;
    const of = (key) => table[key]?.[i] ?? null;
    const [score, setup, close, atr, date, loan] = [of('score'), table.setups[of('setup')], of('close'), of('atr'), of('date'), of('loan')];
    const s = {
      key: idOf({ market, symbol }), market, symbol, name: of('name'), en: '', abbr: of('abbr') || '', board: of('board'), weight: of('weight'), dow: null, ndx: null, sox: null,
      sub: of('sub') || '', themes: themesOf(of('themes'), of('sub')), group: of('group') || '', sector: of('sector') || '未分類', spark: Array.from(of('spark'), (letter) => SPARK_AT[letter]), value: of('value'),
      score, setup, hits: RULES.map((_, n) => Math.floor(of('hits') / 2 ** n) % 2 === 1), rsi: of('rsi'), volr: of('volr'), rs20: of('rs20'), rs60: of('rs60'), hi20: of('hi20'), lo20: of('lo20'), k: of('k'), d: of('kd'),
      candidate: isCandidate(score, setup), date, close, chg: of('chg'), ret20: of('ret20'), ma20: of('ma20'), ma60: of('ma60'), atrp: (100 * atr) / close, stop: close - STOP * atr, target: close + GOAL * atr,
      wide: true,
      more: market !== 'tw' ? { chip: null, basics: null } : {
        // 融資表裡只有增減的百分比，當成 5 天前是 100 張，和熱門股就能用同一條算式
        chip: { foreign: { streak: of('foreign') }, trust: { streak: of('trust') }, total: { share: of('share') }, long: loan == null ? null : 100 + loan, longChg: loan },
        basics: { pe: of('pe'), pb: of('pb'), yield: of('yield'), sales: { yoy: of('yoy'), ytd: of('ytd') }, report: { eps: of('eps'), margin: of('margin') }, held: { big: of('big') } },
      },
    };
    stocks.push(s);
    // was 與 wasSetup 只有和前一天不同的才有
    if (!fresh || of('was') == null) return;
    const was = { score: of('was'), setup: table.setups[of('wasSetup')] };
    const kind = turnOf(s, { ...was, candidate: isCandidate(was.score, was.setup) });
    if (kind) changes.push({ key: s.key, kind, date, before: counts.before, score, was: was.score, setup, wasSetup: was.setup });
  });
  return { stocks, changes, counts };
}
// 一檔的明細，整理成和熱門股相同的樣子。明細比清單早一點更新，所以比清單新的日子先不用
function detailOf({ d, o, h, l, c, v, chip, margin, revenue, eps, holders, value }, day) {
  const upTo = (r) => {
    const n = r.d.filter((x) => x <= day).length;
    return Object.fromEntries(Object.entries(r).map(([key, list]) => [key, list.slice(0, n)]));
  };
  return {
    bars: upTo({ d, o, h, l, c, v }), chips: { chip: chip && upTo(chip), margin: margin && upTo(margin) },
    basics: revenue || eps || holders || value ? basicsOf({ revenue, eps, holders, value: value && { day: value.d[0], pe: value.pe[0], yield: value.yield[0], pb: value.pb[0] } }) : null,
  };
}

/* ========== 模型：除權息與財報日 ========== */
// 依個股整理。markets 是這次有載入的市場，整份沒有載入時不能說成「沒有公布」。熱門以外的記成那一份的名稱（WIDE），台股的那一份只有除權息。兩份都有的個股用 macro 的
const datesIn = (s) => (s.wide ? WIDE[s.market] : s.market);
function buildDates(macro, wide = []) {
  const collect = (kind, fields) => {
    const read = (rows) => {
      const stocks = {};
      for (const r of rows.filter((x) => x.kind === kind)) {
        const columns = fields.map((k) => [k, parse(r[k])]);
        parse(r.code).forEach((symbol, i) => { (stocks[idOf({ market: r.market, symbol })] ||= []).push(Object.fromEntries(columns.map(([k, list]) => [k, list[i] ?? null]))); });
      }
      return stocks;
    };
    const markets = (rows, of) => rows.filter((r) => r.kind === kind).map(of);
    const [more, main] = [read(wide), read(macro)];
    // 美股快到的除息日，macro 沒有金額，另一份有就補上
    if (kind === 'dividend') for (const [key, list] of Object.entries(main)) for (const x of list) x.cash ??= more[key]?.find((y) => y.day === x.day)?.cash ?? null;
    return { markets: [...markets(macro, (r) => r.market), ...markets(wide, (r) => WIDE[r.market])], stocks: { ...more, ...main } };
  };
  return { dividends: collect('dividend', ['day', 'type', 'cash', 'ref']), results: collect('results', ['day', 'estimate']) };
}
const todayIn = (market, now = Date.now()) => taipeiDay(market === 'us' ? now - 13 * HOUR : now); // 美股的日期以紐約為準
// next 是還沒到的除權息，past 是已經除過的（新的在前），result 是下一次財報，left 是還有幾天
function datesOf(stock, { dividends, results }, now) {
  const today = todayIn(stock.market, now);
  const list = dividends.stocks[idOf(stock)] || [];
  const first = (days) => {
    const found = days.filter((x) => x.day >= today).sort((a, b) => a.day - b.day)[0];
    return found ? { ...found, left: daysBetween(today, found.day) } : null;
  };
  return { next: first(list), result: first(results.stocks[idOf(stock)] || []), past: list.filter((x) => x.day < today).sort((a, b) => b.day - a.day) };
}
// 除權息那天開盤前，參考價比前一天收盤低多少（%），以及到現在過了幾個交易日。行情已還原配股，所以剩下的就是現金股利的部分
function dividendGap(bars, { day: on, ref, cash }) {
  const i = bars.d.findIndex((d) => d >= on);
  if (i < 1) return null;
  const before = bars.c[i - 1];
  let size = null;
  if (ref) size = 100 * (1 - ref / before);
  else if (cash) size = (100 * cash) / before;
  return { size: size != null && size > -5 && size < 50 ? Math.max(0, size) : null, bars: bars.d.length - i };
}

/* ========== 模型：個股籌碼（台股） ========== */
const CHIP_DAYS = 5;
const sum = (a) => a.reduce((s, v) => s + (v || 0), 0);
// 買賣超與融資融券分開公布，各存一列
function buildChips(macro) {
  const out = {};
  for (const r of macro) if (r.kind === 'chip' || r.kind === 'margin') (out[r.code] ||= {})[r.kind] = r;
  return out;
}
// 每天一列，新的在前，單位是張
function chipsOf({ chip, margin } = {}, bars) {
  const byDay = (r, k) => new Map(r ? parse(r.d).map((d, i) => [d, parse(r[k])[i]]) : []);
  const columns = { foreign: byDay(chip, 'foreign'), trust: byDay(chip, 'trust'), dealer: byDay(chip, 'dealer'), long: byDay(margin, 'long'), short: byDay(margin, 'short') };
  return [...new Set([...columns.foreign.keys(), ...columns.long.keys()])].sort((a, b) => b - a).map((date) => {
    const r = Object.fromEntries(Object.entries(columns).map(([k, map]) => [k, map.get(date) ?? null]));
    const i = bars.d.lastIndexOf(date);
    return { date, ...r, total: r.foreign == null ? null : r.foreign + r.trust + r.dealer, volume: i < 0 ? null : bars.v[i], chg: i > 0 ? 100 * (bars.c[i] / bars.c[i - 1] - 1) : null };
  });
}
// 連續幾天買超（正）或賣超（負）
const streakOf = (rows, k) => {
  const side = Math.sign(rows[0]?.[k] ?? 0);
  if (!side) return 0;
  const n = rows.findIndex((r) => Math.sign(r[k] ?? 0) !== side);
  return side * (n < 0 ? rows.length : n);
};
function chipSummary(rows) {
  const net = rows.filter((r) => r.foreign != null);
  const recent = net.slice(0, CHIP_DAYS);
  const volume = sum(recent.map((r) => r.volume));
  const held = rows.filter((r) => r.long != null);
  const span = Math.min(CHIP_DAYS, held.length - 1);
  const moved = (k) => (span > 0 ? held[0][k] - held[span][k] : null);
  const side = (k) => {
    const lots = recent.length ? sum(recent.map((r) => r[k])) : null;
    return { lots, share: lots != null && volume ? (100 * lots) / volume : null, streak: streakOf(net, k) };
  };
  return {
    days: recent.length, date: net[0]?.date ?? null, foreign: side('foreign'), trust: side('trust'), dealer: side('dealer'), total: side('total'),
    marginDate: held[0]?.date ?? null, span, long: held[0]?.long ?? null, longChg: moved('long'), short: held[0]?.short ?? null, shortChg: moved('short'), ratio: held[0]?.long ? (100 * held[0].short) / held[0].long : null,
  };
}

// 一年份的籌碼另外放在 history/，用到才下載。整理成和 buildChips 相同的樣子，stocks 裡的 null 是那天沒有紀錄
function buildPast(rows) {
  const days = Object.fromEntries(rows.filter((r) => r.kind === 'days').map((r) => [r.symbol.slice(5), parse(r.d)]));
  const stocks = {};
  for (const r of rows) if (days[r.kind]) (stocks[r.code] ||= {})[r.kind] = { ...r, d: days[r.kind] };
  return { stocks, days: days.chip || [] };
}
// 回測用：第 i 天收盤時已經知道的籌碼。法人與融資在收盤後才公布，所以只到前一個交易日，往前看的天數和平常篩選時相同
const CHIP_KEPT = 20;
function pastChips({ stocks }, closes) {
  const rows = {};
  const known = new Map();
  return ({ key, i }) => {
    const id = `${key} ${i}`;
    if (!known.has(id)) {
      const held = stocks[key.split(':')[1]];
      rows[key] ||= held ? chipsOf(held, closes[key]) : [];
      const from = rows[key].findIndex((r) => r.date === closes[key].d[i - 1]);
      const seen = from < 0 || rows[key][from].total == null ? [] : rows[key].slice(from, from + CHIP_KEPT);
      known.set(id, seen.length > CHIP_DAYS ? chipSummary(seen) : null);
    }
    return known.get(id);
  };
}
// 週線的買賣超是那幾天加起來。紀錄從一週的中間開始時，那一週不算，只加到幾天的數字會讓人誤會
const weekNets = ({ d, from }, rows) => {
  const known = rows.filter((r) => r.total != null);
  const first = Math.min(...known.map((r) => r.date));
  return d.map((to, i) => {
    const mine = from[i] < first ? [] : known.filter((r) => r.date >= from[i] && r.date <= to);
    return mine.length ? Object.fromEntries(['foreign', 'trust', 'dealer', 'total'].map((k) => [k, sum(mine.map((r) => r[k]))])) : null;
  });
};

/* ========== 模型：基本面（台股） ========== */
// 依個股整理成重點。月營收、每股盈餘與大戶持股每檔一列，日期舊的在前；本益比是全部個股放在一列
function buildBasics(macro) {
  const rows = {};
  for (const r of macro) if (['revenue', 'eps', 'holders'].includes(r.kind)) (rows[r.code] ||= {})[r.kind] = r;
  const value = macro.find((r) => r.kind === 'value');
  const columns = value && Object.fromEntries(['code', 'pe', 'yield', 'pb'].map((k) => [k, parse(value[k])]));
  columns?.code.forEach((code, i) => { (rows[code] ||= {}).value = { day: value.day, pe: columns.pe[i], yield: columns.yield[i], pb: columns.pb[i] }; });
  return Object.fromEntries(Object.entries(rows).map(([code, r]) => [code, basicsOf(r)]));
}
function basicsOf({ revenue, eps, holders, value }) {
  const at = (r, k, i) => parse(r[k])[i] ?? null;
  const out = { pe: value?.pe ?? null, yield: value?.yield ?? null, pb: value?.pb ?? null, valued: value?.day ?? null, sales: null, report: null, held: null };
  if (revenue) {
    const d = parse(revenue.d);
    const v = new Map(d.map((month, i) => [month, at(revenue, 'v', i)]));
    const month = last(d);
    const before = month % 100 === 1 ? month - 89 : month - 1;
    const grow = (then) => (v.get(then) > 0 ? 100 * (v.get(month) / v.get(then) - 1) : null);
    out.sales = { month, amount: v.get(month) * 1000, yoy: grow(month - 100), mom: grow(before), ytd: at(revenue, 'ytd', d.length - 1) };
  }
  if (eps) {
    const d = parse(eps.d);
    const i = d.length - 1;
    const then = d.indexOf(d[i] - 10); // 去年同一季累計
    out.report = { quarter: d[i], eps: at(eps, 'v', i), was: then < 0 ? null : at(eps, 'v', then), margin: at(eps, 'margin', i) };
  }
  if (holders) {
    const d = parse(holders.d);
    const i = d.length - 1;
    const moved = (k) => (i > 0 ? at(holders, k, i) - at(holders, k, i - 1) : null);
    out.held = { day: d[i], before: d[i - 1] ?? null, big: at(holders, 'big', i), bigChg: moved('big'), top: at(holders, 'top', i), topChg: moved('top'), people: at(holders, 'n', i), peopleChg: moved('n') };
  }
  return out;
}
// 每股盈餘從年初累計到那一季，例如 20263 是 2026 年前三季
const quarterText = (q) => `${Math.floor(q / 10)} 年${['第一季', '上半年', '前三季', '全年'][(q % 10) - 1]}`;
const monthText = (m) => `${Math.floor(m / 100)} 年 ${m % 100} 月`;

/* ========== 模型：部位試算 ========== */
// 願意虧的金額 ÷ 每股從進場到停損的距離。台股與美股是整數股，加密貨幣留四位有效數字，都往下取
function positionSize({ risk, entry, stop, goal, market }) {
  if (!(risk > 0) || !(entry > 0) || !(stop > 0)) return { state: 'blank' };
  if (stop >= entry) return { state: 'above' };
  const each = entry - stop;
  const raw = (risk / each) * (1 + 1e-12);
  const step = market === 'crypto' ? 10 ** (Math.floor(Math.log10(raw)) - 3) : 1;
  const count = Math.floor(raw / step) * step;
  if (!(count > 0)) return { state: 'small', each };
  return { state: 'ok', count, each, cost: count * entry, loss: count * each, gain: goal > entry ? count * (goal - entry) : null, ratio: goal > entry ? (goal - entry) / each : null };
}

/* ========== 模型：候選成績 ========== */
// 每天記下的名單，新的在前。a 是候選股平均漲跌，b 是同期大盤，w 是上漲檔數，k 是算得出來的檔數
function buildTracks(macro) {
  const keys = ['d', 'n', ...HOLDS.flatMap((h) => ['a', 'b', 'w', 'k'].map((k) => k + h))];
  return Object.fromEntries(macro.filter((r) => r.kind === 'track').map((r) => {
    const columns = keys.map((k) => [k, parse(r[k])]);
    return [r.market, parse(r.d).map((_, i) => Object.fromEntries(columns.map(([k, list]) => [k, list[i] ?? null]))).reverse()];
  }));
}
const trackSummary = (days) => HOLDS.map((hold) => {
  const done = days.filter((r) => r[`a${hold}`] != null && r[`b${hold}`] != null).map((r) => ({ avg: r[`a${hold}`], index: r[`b${hold}`], up: r[`w${hold}`], count: r[`k${hold}`] }));
  if (!done.length) return { hold, lists: 0, names: 0, avg: null, index: null, edge: null, win: null, better: null };
  const names = sum(done.map((r) => r.count));
  const avg = mean(done.map((r) => r.avg));
  const index = mean(done.map((r) => r.index));
  return { hold, lists: done.length, names, avg, index, edge: avg - index, win: names ? (100 * sum(done.map((r) => r.up))) / names : null, better: (100 * done.filter((r) => r.avg > r.index).length) / done.length };
});

/* ========== 模型：自訂條件 ========== */
// of 從評分取出數值（flag 是有沒有符合，options 是幾選幾），more 是評分以外的資料。now 表示要用到 more；其中只有標 past 的有過去的資料，可以回測；markets 是有這項資料的市場；start 是加入時先填的範圍
const CONDITIONS = {
  score: { group: '評分', label: '分數', unit: ' 分', start: [PASS, null], of: (s) => s.score },
  candidate: { group: '評分', label: '是候選股', flag: true, of: (s) => s.candidate },
  setup: { group: '評分', label: '型態', options: Object.keys(SETUP_COLORS), of: (s) => s.setup },
  gap20: { group: '均線與價格', label: '離月線', unit: '%', start: [0, 5], hint: '負數是在月線之下', of: (s) => 100 * (s.close / s.ma20 - 1) },
  gap60: { group: '均線與價格', label: '離季線', unit: '%', start: [0, null], hint: '負數是在季線之下', of: (s) => 100 * (s.close / s.ma60 - 1) },
  stack: { group: '均線與價格', label: '5 日 > 10 日 > 20 日線', flag: true, of: (s) => s.hits[1] },
  rising: { group: '均線與價格', label: '季線上揚', flag: true, of: (s) => s.hits[4] },
  high: { group: '均線與價格', label: '離 20 日高點', unit: '%', start: [-3, null], hint: '−3 是比高點低 3%', of: (s) => 100 * (s.close / s.hi20 - 1) },
  rsi: { group: '動能與量能', label: 'RSI 14', unit: '', start: [50, 70], of: (s) => s.rsi },
  macd: { group: '動能與量能', label: 'MACD 柱狀為正', flag: true, of: (s) => s.hits[6] },
  kd: { group: '動能與量能', label: 'K 值在 D 值之上', flag: true, of: (s) => s.hits[8] },
  volr: { group: '動能與量能', label: '量比', unit: ' 倍', start: [1.3, null], hint: '5 日均量是 20 日均量的幾倍', of: (s) => s.volr },
  value: { group: '動能與量能', label: '平均每天成交值', unit: ' 萬元', start: [1000, null], hint: '近 20 日，1 億元是 10000', markets: ['tw'], of: (s) => s.value },
  dollars: { group: '動能與量能', label: '平均每天成交值', unit: ' 萬美元', start: [500, null], hint: '近 20 日，1 億美元是 10000', markets: ['us', 'crypto'], of: (s) => s.value },
  bought: { group: '動能與量能', label: '20 日內上漲量大於下跌量', flag: true, of: (s) => s.hits[10] },
  chg: { group: '漲跌與強弱', label: '今日漲跌', unit: '%', start: [0, null], of: (s) => s.chg },
  ret20: { group: '漲跌與強弱', label: '20 日漲跌', unit: '%', start: [0, null], of: (s) => s.ret20 },
  rs20: { group: '漲跌與強弱', label: '20 日相對強弱', unit: ' 個百分點', start: [0, null], hint: '和大盤的漲跌幅相減', of: (s) => s.rs20 },
  rs60: { group: '漲跌與強弱', label: '60 日相對強弱', unit: ' 個百分點', start: [0, null], hint: '和大盤的漲跌幅相減', of: (s) => s.rs60 },
  atrp: { group: '漲跌與強弱', label: '平均每日波幅', unit: '%', start: [null, 5], of: (s) => s.atrp },
  foreign: { group: '籌碼', label: '外資連買', unit: ' 天', start: [3, null], hint: '負數是連賣', now: true, past: true, markets: ['tw'], of: (_, more) => more.chip?.foreign.streak },
  trust: { group: '籌碼', label: '投信連買', unit: ' 天', start: [3, null], hint: '負數是連賣', now: true, past: true, markets: ['tw'], of: (_, more) => more.chip?.trust.streak },
  share: { group: '籌碼', label: '法人 5 日買超占成交量', unit: '%', start: [5, null], hint: '負數是賣超', now: true, past: true, markets: ['tw'], of: (_, more) => more.chip?.total.share },
  loan: { group: '籌碼', label: '融資 5 日增減', unit: '%', start: [null, 0], now: true, past: true, markets: ['tw'], of: (_, more) => (more.chip?.longChg == null || more.chip.long === more.chip.longChg ? null : (100 * more.chip.longChg) / (more.chip.long - more.chip.longChg)) },
  free: { group: '避開事件', label: '不是處置股', flag: true, now: true, markets: ['tw'], of: (_, more) => more.free },
  pe: { group: '基本面', label: '本益比', unit: ' 倍', start: [null, 20], hint: '虧損的公司沒有本益比', now: true, markets: ['tw'], of: (_, more) => more.basics?.pe },
  pb: { group: '基本面', label: '股價淨值比', unit: ' 倍', start: [null, 2], now: true, markets: ['tw'], of: (_, more) => more.basics?.pb },
  yield: { group: '基本面', label: '殖利率', unit: '%', start: [3, null], now: true, markets: ['tw'], of: (_, more) => more.basics?.yield },
  yoy: { group: '基本面', label: '月營收年增率', unit: '%', start: [10, null], hint: '和去年同月比', now: true, markets: ['tw'], of: (_, more) => more.basics?.sales?.yoy },
  ytd: { group: '基本面', label: '累計營收年增率', unit: '%', start: [10, null], hint: '年初到現在，和去年同期比', now: true, markets: ['tw'], of: (_, more) => more.basics?.sales?.ytd },
  eps: { group: '基本面', label: '今年累計每股盈餘', unit: ' 元', start: [1, null], now: true, markets: ['tw'], of: (_, more) => more.basics?.report?.eps },
  margin: { group: '基本面', label: '營業利益率', unit: '%', start: [10, null], hint: '金融股沒有這項', now: true, markets: ['tw'], of: (_, more) => more.basics?.report?.margin },
  big: { group: '基本面', label: '大戶持股', unit: '%', start: [50, null], hint: '持有超過 400 張的帳戶合計', now: true, markets: ['tw'], of: (_, more) => more.basics?.held?.big },
  quiet: { group: '避開事件', label: '離除權息或財報', unit: ' 天', start: [5, null], now: true, markets: ['tw', 'us'], of: (_, more) => more.quiet },
};
const RULE_MAX = 12;
const SCREEN_MAX = 20;
const NAME_MAX = 20;
const EXAMPLES = [
  { name: '外資連買、動能適中', rules: [{ key: 'rsi', min: 50, max: 70 }, { key: 'foreign', min: 3 }, { key: 'free' }] },
  { name: '多頭回到月線附近', rules: [{ key: 'gap20', min: 0, max: 3 }, { key: 'rising' }, { key: 'rs60', min: 0 }] },
  { name: '帶量接近高點', rules: [{ key: 'volr', min: 1.3 }, { key: 'high', min: -2 }] },
];
const limitOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
// 整理成固定的格式，不認得的條件略過，同一個條件只留第一個
const readRules = (list) => (Array.isArray(list) ? list : [])
  .filter((r, i, all) => Object.hasOwn(CONDITIONS, r?.key) && all.findIndex((x) => x?.key === r.key) === i).slice(0, RULE_MAX)
  .map(({ key, min, max, list: names }) => ({ key, min: limitOf(min), max: limitOf(max), list: (Array.isArray(names) ? names : []).filter((x) => CONDITIONS[key].options?.includes(x)) }));
function readScreens(text) {
  let list = [];
  try { list = JSON.parse(text); } catch { /* 內容壞掉就當成沒有存過 */ }
  return (Array.isArray(list) ? list : []).map((x) => ({ name: typeof x?.name === 'string' ? x.name.trim().slice(0, NAME_MAX) : '', rules: readRules(x?.rules) }))
    .filter((x, i, all) => x.name && x.rules.length && all.findIndex((y) => y.name === x.name) === i).slice(0, SCREEN_MAX);
}
const newRule = (key) => { const [min, max] = CONDITIONS[key].start || [null, null]; return { key, min, max, list: [] }; };
// 名稱相同就蓋過去
const putScreen = (list, name, rules) => (list.some((x) => x.name === name) ? list.map((x) => (x.name === name ? { name, rules } : x)) : [...list, { name, rules }]);

// 還沒填範圍的條件不算數，這個市場沒有的資料也不套用
const isBlank = ({ key, min, max, list }) => !CONDITIONS[key].flag && (CONDITIONS[key].options ? !list.length : min == null && max == null);
const suits = ({ key }, market) => !CONDITIONS[key].markets || CONDITIONS[key].markets.includes(market);
const rulesFor = (rules, market) => rules.filter((r) => !isBlank(r) && suits(r, market));
const ruleText = ({ key, min, max, list }) => {
  const { label, unit, flag, options } = CONDITIONS[key];
  if (flag) return label;
  if (options) return `${label}是${list.join('或')}`;
  const text = (v) => String(v).replace('-', '−');
  if (min != null && max != null) return `${label} ${text(min)} 到 ${text(max)}${unit}`;
  return `${label}${min != null ? '至少' : '最多'} ${text(min ?? max)}${unit}`;
};
// 沒有資料的個股算不符合
const meets = (s, rules, more) => rules.every(({ key, min, max, list }) => {
  const { flag, options, of } = CONDITIONS[key];
  const v = of(s, more);
  if (flag) return v === true;
  if (options) return list.includes(v);
  return v != null && (min == null || v >= min) && (max == null || v <= max);
});
// 評分以外、只有現在這一天的資料。沒有載入的是 null
function moreOf(s, { chips, closes, disposal, dates, basics }) {
  const held = s.market === 'tw' ? chips[s.symbol] : null;
  const known = ['dividends', 'results'].every((k) => dates[k].markets.includes(datesIn(s)));
  const { next, result } = known ? datesOf(s, dates) : {};
  return {
    ...(s.wide ? s.more : { chip: held ? chipSummary(chipsOf(held, closes[s.key])) : null, basics: s.market === 'tw' ? basics[s.symbol] : null }),
    free: s.market !== 'tw' || disposal.listed == null ? null : !disposal.stocks[s.symbol],
    quiet: known ? Math.min(next?.left ?? Infinity, result?.left ?? Infinity) : null,
  };
}

/* ========== 模型：規則回測 ========== */
// 每 5 個交易日取樣一次：那天收盤後每一檔的評分，以及之後 5、10、20 個交易日的漲跌。strong 是那天大盤收在季線之上
const SAMPLE = 5;
function historyOf(stocks, closes, bench) {
  const days = [];
  const ma60 = sma(bench.c, 60);
  for (let j = bench.d.length - 1 - SAMPLE; j >= WARM_UP; j -= SAMPLE) days.push({ date: bench.d[j], strong: bench.c[j] > ma60[j], list: [] });
  for (const s of stocks) {
    const bars = closes[s.key];
    const at = new Map(bars.d.map((d, i) => [d, i]));
    for (const { date, list } of days) {
      const i = at.get(date);
      const then = i == null ? null : rate(bars, bench, i);
      if (then) list.push({ key: s.key, i, then, after: HOLDS.map((n) => (i + n < bars.c.length ? 100 * (bars.c[i + n] / bars.c[i] - 1) : null)) });
    }
  }
  return days;
}
const pickedOn = (history, match) => history.map(({ list }) => list.filter((x) => match(x.then, x)));
// 每個取樣日先算符合的平均與同一天全部的平均，再對日期平均，符合很多檔的日子才不會主導結果。err 是 95% 的誤差範圍
// of 是每一檔的漲跌，還沒有結果的是 null。hold 是最多持有幾個交易日
function against(history, picked, of, hold) {
  const days = history.flatMap(({ list }, i) => {
    const own = picked[i].map(of).filter((v) => v != null);
    return own.length ? [{ count: own.length, up: own.filter((v) => v > 0).length, avg: mean(own), pool: mean(list.map(of).filter((v) => v != null)) }] : [];
  });
  const count = sum(days.map((x) => x.count));
  const dates = days.length;
  const spans = (dates * SAMPLE) / hold; // 持有的期間互相重疊，實際上只有這麼多段獨立的資料
  if (dates < 3) return { hold, dates, count, spans, verdict: 'few' };
  const gaps = days.map((x) => x.avg - x.pool);
  const edge = mean(gaps);
  const err = (1.96 * Math.sqrt(sum(gaps.map((g) => (g - edge) ** 2)) / (dates - 1))) / Math.sqrt(Math.max(2, spans));
  const sure = edge > 0 ? 'better' : 'worse';
  return {
    hold, dates, count, spans, edge, err, avg: mean(days.map((x) => x.avg)), pool: mean(days.map((x) => x.pool)),
    win: (100 * sum(days.map((x) => x.up))) / count, better: (100 * gaps.filter((g) => g > 0).length) / dates,
    verdict: spans < 5 ? 'few' : Math.abs(edge) > err ? sure : 'even',
  };
}
function backtest(history, match) {
  const picked = pickedOn(history, match);
  return HOLDS.map((hold, k) => against(history, picked, (x) => x.after[k], hold));
}

// 停損與目標：用第 i 天的收盤買進，之後先碰到哪一個。最多等 limit 個交易日，都沒碰到就用那天的收盤結算
// 開盤就跳過停損或目標的用開盤價。同一天兩個都碰到時，日線看不出先後，當成先碰到停損
const WAITS = [10, 20, 40];
function exitOf(bars, i, { close, stop, target }, limit) {
  for (let j = i + 1; j <= i + limit; j++) {
    const out = (how, px) => ({ how, days: j - i, gain: 100 * (px / close - 1) });
    if (bars.o[j] <= stop) return out('stop', bars.o[j]);
    if (bars.o[j] >= target) return out('goal', bars.o[j]);
    if (bars.l[j] <= stop) return out('stop', stop);
    if (bars.h[j] >= target) return out('goal', target);
  }
  return { how: 'none', days: limit, gain: 100 * (bars.c[i + limit] / close - 1) };
}
// 之後的天數還不夠的不算，只算已經有結果的會偏向很快就碰到的
const exitsOf = (history, closes, limit) => history.map((x) => ({ ...x, list: x.list.map((s) => ({ ...s, exit: s.i + limit < closes[s.key].c.length ? exitOf(closes[s.key], s.i, s.then, limit) : null })) }));
function exitTest(exits, match, limit) {
  const picked = pickedOn(exits, match);
  const own = picked.flat().flatMap((x) => (x.exit ? [x.exit] : []));
  const share = (how) => (100 * own.filter((x) => x.how === how).length) / own.length;
  return { ...against(exits, picked, (x) => x.exit?.gain, limit), ...(own.length && { stop: share('stop'), none: share('none'), goal: share('goal'), days: mean(own.map((x) => x.days)) }) };
}

/* ========== 模型：類股 ========== */
// 依族群、產業、題材或集團分組。題材與集團可能有好幾個，用頓號分開
const groupsIn = (pool, dim) => {
  const map = new Map();
  for (const s of pool) for (const name of s[dim].split('、')) if (name) map.set(name, [...(map.get(name) || []), s]);
  return [...map];
};
// 每一類的強弱是個股漲跌的中位數，由強到弱排，best 與 worst 是裡面漲最多與跌最多的一檔。「當日」只算日期是最新一天的，停牌的不算
function rankGroups(groups, period, date) {
  return groups.flatMap((g) => {
    const known = g.list.filter((s) => s[period] != null && (period !== 'chg' || s.date === date)).sort((a, b) => b[period] - a[period]);
    return known.length ? [{ ...g, value: median(known.map((s) => s[period])), best: known[0], worst: last(known) }] : [];
  }).sort((a, b) => b.value - a.value || b.n - a.n);
}
// 一檔屬於哪些類股：[[分類方式, [名稱]]]。產業和族群同名的只列一次
const tagsOf = (s) => Object.keys(DIMENSIONS).map((dim) => [dim, s[dim].split('、').filter((name) => name && (dim === 'sector' || name !== s.sector))]).filter(([, names]) => names.length);
// 同一類的其他個股，成交值大的在前面。預設看檔數最少的那一類，通常最接近，但要有 CREW 檔可以看。同集團、同一國的做的事不一定一樣，不當預設
const LOOSE = ['七巨頭', '中概股', '台灣 ADR', '日本 ADR', '韓國 ADR'];
function peersOf(s, stocks) {
  const mine = stocks.filter((x) => x.market === s.market && x.key !== s.key).sort((a, b) => b.value - a.value);
  const groups = tagsOf(s).flatMap(([dim, names]) => names.map((name) => ({ dim, name, tag: `${dim}:${name}`, list: mine.filter((x) => x[dim].split('、').includes(name)) })))
    .filter((g) => g.list.length && !VAGUE.includes(g.name));
  const close = groups.filter((g) => g.dim !== 'group' && !LOOSE.includes(g.name) && g.list.length >= CREW);
  return { groups, nearest: (close.length ? close : groups).reduce((a, b) => (a && a.list.length <= b.list.length ? a : b), null) };
}
// 用名稱找類股，三個市場一起找。名稱相同的在前面，再來是開頭相同的，一樣的話目前的市場優先，檔數多的優先
function findGroups(groups, text, market, most = 6) {
  const word = text.trim().toLowerCase();
  if (!word) return [];
  const rank = ({ name }) => { const at = name.toLowerCase().indexOf(word); return at < 0 ? 3 : name.length === word.length ? 0 : at ? 2 : 1; };
  return groups.map((g) => ({ g, rank: rank(g) })).filter((x) => x.rank < 3)
    .sort((a, b) => a.rank - b.rank || (b.g.market === market) - (a.g.market === market) || b.g.n - a.g.n).slice(0, most).map((x) => x.g);
}

/* ========== 模型：族群輪動 ========== */
// 最近 8 週，每週各族群的漲跌中位數減掉全部個股的中位數，還有近 4 週的強弱名次和再前 4 週比升降幾名
// 一週是 5 個交易日，加密貨幣是 7 天，從最新一天往回數。dates 是那個市場的交易日
const WEEKS = 8;
function rotationOf(pool, closes, dates, dim, market) {
  const step = market === 'crypto' ? 7 : 5;
  const marks = Array.from({ length: WEEKS + 1 }, (_, k) => dates[dates.length - 1 - step * (WEEKS - k)]);
  if (marks[0] == null) return { ends: [], rows: [] };
  const at = new Map(pool.map((s) => [s.key, closesOn(marks, closes[s.key])]));
  const middle = (list, from, to) => {
    const gains = list.map((s) => at.get(s.key)).flatMap((c) => (c[from] && c[to] ? [100 * (c[to] / c[from] - 1)] : []));
    return gains.length ? median(gains) : null;
  };
  const ends = marks.slice(1);
  const whole = ends.map((_, k) => middle(pool, k, k + 1));
  const rows = groupsIn(pool, dim).filter(([, list]) => list.length >= CREW).map(([name, list]) => ({
    name, n: list.length, before: middle(list, 0, WEEKS / 2), now: middle(list, WEEKS / 2, WEEKS),
    weeks: ends.map((_, k) => { const v = middle(list, k, k + 1); return v == null ? null : v - whole[k]; }),
  })).filter((r) => r.before != null && r.now != null);
  const ranks = (key) => new Map([...rows].sort((a, b) => b[key] - a[key]).map((r, i) => [r.name, i + 1]));
  const [was, rank] = [ranks('before'), ranks('now')];
  return { ends, rows: rows.map((r) => ({ ...r, was: was.get(r.name), rank: rank.get(r.name), turn: was.get(r.name) - rank.get(r.name) })).sort((a, b) => b.turn - a.turn || a.rank - b.rank) };
}

/* ========== 模型：權值占比圖 ========== */
// 外層是族群、裡層是個股，面積都是權值。字寫不下的個股合成「另外幾檔」，名稱寫不下的族群合成「其他族群」
const HEAT = { tw: [1, 3], us: [1, 2], crypto: [3, 8] }; // 漲跌多少換一級顏色，依市場平常的波動決定
const MAP_HEAD = 22; // 族群名稱那一列的高度
const MAP_TILE = 1800; // 個股與族群至少要多大才單獨畫，單位是平方像素
const MAP_GROUP = 7600;
const PHI = (1 + Math.sqrt(5)) / 2;
const heatOf = (chg, market) => {
  const v = Math.abs(chg);
  if (!(v >= 0.05)) return 'z';
  const [a, b] = HEAT[market];
  return `${chg > 0 ? 'u' : 'd'}${v >= b ? 3 : v >= a ? 2 : 1}`;
};
const shareText = (v) => `${num(v, v >= 10 ? 1 : 2)}%`;
const weigh = (list) => list.reduce((all, x) => all + x.weight, 0);
const heavy = (list) => [...list].sort((a, b) => b.weight - a.weight);

// 依面積把方框切成一塊一塊，盡量不要太扁或太長（squarified treemap）
const squarify = (list, { x, y, w, h }) => {
  const out = [];
  let rest = weigh(list);
  for (let i = 0; i < list.length;) {
    const lean = Math.max(w / h, h / w) / (rest * PHI);
    let [sumNow, most, least, worst, n] = [0, 0, Infinity, Infinity, i];
    for (; n < list.length; n++) {
      const v = list[n].weight;
      const edge = (sumNow + v) ** 2 * lean;
      const next = Math.max(Math.max(most, v) / edge, edge / Math.min(least, v));
      if (next > worst) break;
      [sumNow, most, least, worst] = [sumNow + v, Math.max(most, v), Math.min(least, v), next];
    }
    const part = n === list.length ? 1 : sumNow / rest;
    const across = w < h; // 剩下的地方比較高，就切下橫的一排
    let at = 0;
    for (const { weight } of list.slice(i, n)) {
      const f = weight / sumNow;
      out.push(across ? { x: x + at * w, y, w: f * w, h: part * h } : { x, y: y + at * h, w: part * w, h: f * h });
      at += f;
    }
    [x, y, w, h] = across ? [x, y + part * h, w, h - part * h] : [x + part * w, y, w - part * w, h];
    rest -= sumNow;
    i = n;
  }
  return out;
};
// 字是橫的，所以也試比較寬的方塊：把高度放大 k 倍排好再縮回來
const wider = (k) => (list, box) => squarify(list, { ...box, h: box.h * k }).map((q) => ({ ...q, y: box.y + (q.y - box.y) / k, h: q.h / k }));
// 一檔獨大時，上下疊能避免細長的直條
const stacked = (list, { x, y, w, h }) => {
  const all = weigh(list);
  let at = 0;
  return list.map(({ weight }) => {
    const q = { x, y: y + at * h, w, h: (weight / all) * h };
    at += weight / all;
    return q;
  });
};
const MAP_WAYS = [...[1, 1.4, 1.8, 2.4, 3.2].map(wider), stacked];
// 每一塊之間留 gap，邊界對齊像素
const cut = (way, list, { x, y, w, h }, gap) => way(list, { x: x - gap / 2, y: y - gap / 2, w: w + gap, h: h + gap }).map((q) => {
  const [left, top] = [q.x + gap / 2, q.y + gap / 2].map(Math.round);
  return { x: left, y: top, w: Math.max(0, Math.round(q.x + q.w - gap / 2) - left), h: Math.max(0, Math.round(q.y + q.h - gap / 2) - top) };
});

// 方塊裡的字。名稱放不下就拆成兩行，再放不下改用代號，太扁的寫成一行。名稱和漲跌都要放得下，否則回傳 null（final 是最後一次，至少寫名稱）。
// wide(文字, 字級) 是文字的寬度
const mapWords = (tile, { w, h }, wide, final) => {
  const { stock: s, more, weight } = tile;
  const room = w - 6;
  const big = Math.max(13, Math.min(34, Math.sqrt(w * h) / 7));
  const half = s && Math.ceil(s.name.length / 2);
  const names = more ? [[`另外 ${more.length} 檔`], [`+${more.length}`]]
    : s.market !== 'tw' ? [[s.symbol]]
      : [[s.name], ...(/^[\u4e00-\u9fff]{4,}$/.test(s.name) ? [[s.name.slice(0, half), s.name.slice(half)]] : []), [s.symbol]];
  for (const lines of names) {
    const size = Math.min(big, room / Math.max(...lines.map((text) => wide(text, 1))));
    const small = Math.max(11.5, Math.min(18, size * 0.62));
    const out = [{ text: lines.join('\n'), size, name: true }];
    let left = h - 6 - size * 1.3 * lines.length;
    const put = (text) => {
      if (left < small * 1.3 || wide(text, small) > room) return false;
      left -= small * 1.3;
      return out.push({ text, size: small }) > 0;
    };
    if (size >= 11.5 && left >= 0) {
      if (more) {
        put(shareText(weight));
        return out;
      }
      if (put(signed(s.chg, 1))) {
        if (h > 74) put(`占 ${shareText(weight)}`);
        return out;
      }
    }
  }
  const flat = names.map((lines) => `${lines.join('')} ${more ? shareText(weight) : signed(s.chg, 1)}`).find((text) => wide(text, 11.5) <= room);
  if (flat && h >= 17) return [{ text: flat, size: Math.min(13, room / wide(flat, 1)), name: true }];
  const [code] = last(names);
  return final && h >= 17 && wide(code, 11.5) <= room ? [{ text: code, size: 11.5, name: true }] : null;
};

// 上櫃股的權值是占上櫃市場的比重，不能和上市股畫在一起
const mapRows = (pool) => pool.filter((s) => s.board !== 'tpex' && s.weight > 0);
function buildMap(rows, { width, height, wide }) {
  const per = (width * height) / weigh(rows);
  const sectors = new Map();
  for (const s of rows) sectors.set(s.sector, [...(sectors.get(s.sector) || []), s]);
  const all = [...sectors].map(([name, list]) => ({ names: [name], list: heavy(list), weight: weigh(list) }));
  const roomy = (g) => g.names[0] !== '未分類' && g.weight * per >= MAP_GROUP;
  const tail = all.filter((g) => !roomy(g));
  const groups = tail.length > 1
    ? [...heavy(all.filter(roomy)), { names: tail.map((g) => g.names[0]), list: heavy(tail.flatMap((g) => g.list)), weight: weigh(tail) }]
    : heavy(all);
  const boxes = cut(MAP_WAYS[0], groups, { x: 0, y: 0, w: width, h: height }, 6);
  const enough = width < 520 ? MAP_TILE * 0.65 : MAP_TILE;
  return groups.map(({ names, list, weight }, i) => {
    const box = boxes[i];
    const inner = { x: box.x, y: box.y + MAP_HEAD, w: box.w, h: Math.max(0, box.h - MAP_HEAD) };
    // 先依面積決定畫幾檔，只剩一檔的話不用合併。字還是放不下，就從最小的開始併掉再排一次。最大的那一檔連代號都寫不下，就整個族群合成一塊，才不會有認不出來的方塊
    let keep = list.filter((s) => s.weight * per >= enough).length;
    if (list.length - keep === 1) keep += 1;
    for (;;) {
      const more = list.slice(keep);
      const tiles = [...list.slice(0, keep).map((stock) => ({ stock, weight: stock.weight })), ...(more.length ? [{ more, weight: weigh(more) }] : [])];
      const ways = MAP_WAYS.map((way) => cut(way, tiles, inner, 2));
      const fits = (spots) => spots.every((spot, k) => mapWords(tiles[k], spot, wide));
      const spots = ways.find(fits) || ways[0];
      const least = keep === 1;
      if (!keep || list.length === 1 || tiles.every((tile, k) => tile.more || mapWords(tile, spots[k], wide, least))) {
        return { names, title: names.length > 1 ? '其他族群' : names[0], weight, box, tiles: tiles.map((tile, k) => ({ ...tile, box: spots[k], words: mapWords(tile, spots[k], wide, true) || [] })) };
      }
      keep -= 1;
    }
  });
}

/* ========== 資料：axios 下載與解壓縮 ========== */
const field = (v) => v?.stringValue ?? v?.bytesValue ?? (v?.integerValue == null ? null : Number(v.integerValue));

// 一次查詢取得全部分段，保證是同一個時間點的資料。行情在 market/，用到才下載的籌碼紀錄在 history/
async function download(place = 'market') {
  if (!PROJECT) throw new Error('還沒有設定專案 ID。請在 react/.env.local 填入 REACT_APP_FIREBASE_PROJECT，再重新啟動');
  const { data } = await axios.post(`${DATABASE_URL}:runQuery`, { structuredQuery: { from: [{ collectionId: place }] } }, { timeout: 60000 });
  return data.filter((x) => x.document).map(({ document: { fields: f } }) => ({ market: field(f.market), i: field(f.i), n: field(f.n), sha: field(f.sha), gz: field(f.gz) }));
}
const gunzip = async (parts) => new Response(new Blob(parts.map((gz) => Uint8Array.from(atob(gz), (ch) => ch.charCodeAt(0)))).stream().pipeThrough(new DecompressionStream('gzip'))).json();

async function unpack(docs, name) {
  const parts = docs.filter((d) => d.market === name).sort((a, b) => a.i - b.i);
  if (!parts.length || parts.length !== parts[0].n || parts.some((p, i) => p.i !== i || p.sha !== parts[0].sha)) throw new Error(`${name} 資料不完整`);
  return (await gunzip(parts.map((p) => p.gz))).rows;
}

// 熱門以外的個股，明細一檔一份，用名稱指定要哪幾檔。還沒有的不在結果裡
const fileOf = (key) => { const [market, symbol] = key.split(':'); return market === 'tw' ? symbol : `${market}-${symbol}`; };
async function downloadStocks(names) {
  if (!PROJECT) throw new Error('還沒有設定專案 ID');
  const { data } = await axios.post(`${DATABASE_URL}:batchGet`, { documents: names.map((name) => `${DOCUMENTS}/bars/${name}`) }, { timeout: 30000 });
  return Object.fromEntries(await Promise.all(data.filter((x) => x.found).map(async ({ found }) => [found.name.split('/').pop(), await gunzip([field(found.fields.gz)])])));
}

const explain = (e) => {
  if (e.response?.status === 429) return quotaText(Date.now()); // 也可能是每個月的傳輸量用完，資料庫的回答相同，分不出來
  if (e.response) return `資料庫回應 ${e.response.status}`;
  if (e.code === 'ECONNABORTED') return '連線逾時';
  return e.code === 'ERR_NETWORK' ? '無法連線到資料庫，請檢查網路' : e.message;
};

/* ========== 資料：加密貨幣現價 ========== */
const delisted = new Set();
const askPrices = async (coins, signal) => (await axios.get(LIVE_URL + encodeURIComponent(JSON.stringify(coins.map((s) => `${s}USDT`))), { timeout: 10000, signal })).data;

// 只要一種幣下市，整批都會被退回，而且瀏覽器看不到原因。對半拆開找出是哪一種，之後不再問它。
// 認定下市以前再問一次比特幣：連比特幣都沒回答就是連不上，不能怪那種幣
const askHalves = async (coins, signal) => {
  try {
    return await askPrices(coins, signal);
  } catch (e) {
    if (e.code === 'ECONNABORTED' || signal.aborted) throw e;
    if (coins.length === 1) {
      await askPrices(['BTC'], signal);
      delisted.add(coins[0]);
      return [];
    }
    const half = coins.length >> 1;
    return [...await askHalves(coins.slice(0, half), signal), ...await askHalves(coins.slice(half), signal)];
  }
};
const latestPrices = async (coins, signal) => {
  try {
    return await askPrices(coins, signal);
  } catch (e) {
    if (coins.length === 1 || signal.aborted) throw e;
    return [...await askPrices(['BTC'], signal), ...await askHalves(coins.filter((s) => s !== 'BTC'), signal)];
  }
};

/* ========== 資料：桌面程式的 Google 登入 ========== */
// Google 不讓程式內嵌的視窗登入，所以桌面程式（desktop/）請系統的瀏覽器打開網站的 #app-login/<公鑰>，登入後把 Google 給的通行碼帶回程式。
// 通行碼用程式當場產生的公鑰加密（ECDH、HKDF、AES-GCM），中途被別的程式攔到也讀不出來
const DESKTOP = window.swingRadar ?? null; // 由 desktop/preload.js 提供，網站上是 null
// 登入頁只在 Windows 開放，因為桌面程式只有 Windows 版。手機上的其他 App 可以搶用 swing-radar:// 這種連結，不能讓它們藉這一頁拿到通行碼
const LOGIN_KEY = DESKTOP || !/Windows NT/.test(navigator.userAgent) ? null : window.location.hash.match(/^#app-login\/([\w-]{87})$/)?.[1];
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const KEY_SIZE = 65;
const IV_SIZE = 12;
const toText = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const toBytes = (text) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (ch) => ch.charCodeAt(0));
const newKeys = () => crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
const publicOf = async ({ publicKey }) => new Uint8Array(await crypto.subtle.exportKey('raw', publicKey));
// 兩邊各用自己的私鑰和對方的公鑰，算出同一把鑰匙。info 是程式的公鑰接瀏覽器的公鑰
const secretOf = async ({ privateKey }, theirs, info) => {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, CURVE, false, []) }, privateKey, 256);
  const base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
};
const seal = async (text, keyText) => {
  const theirs = toBytes(keyText);
  const keys = await newKeys();
  const mine = await publicOf(keys);
  const iv = crypto.getRandomValues(new Uint8Array(IV_SIZE));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await secretOf(keys, theirs, new Uint8Array([...theirs, ...mine])), new TextEncoder().encode(text));
  return toText([...mine, ...iv, ...new Uint8Array(sealed)]);
};
const unseal = async (sealedText, keys) => {
  const bytes = toBytes(sealedText);
  const theirs = bytes.slice(0, KEY_SIZE);
  const key = await secretOf(keys, theirs, new Uint8Array([...await publicOf(keys), ...theirs]));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(KEY_SIZE, KEY_SIZE + IV_SIZE) }, key, bytes.slice(KEY_SIZE + IV_SIZE)));
};
// 桌面程式這一邊：打開瀏覽器，等它帶著通行碼回來。登入成功以前都用同一組金鑰，在哪一個登入分頁完成都可以
let loginKeys = null;
const askBrowser = async () => {
  loginKeys ??= newKeys();
  const keys = await loginKeys;
  const sealed = await DESKTOP.askBrowser(toText(await publicOf(keys)));
  if (!sealed) throw Object.assign(new Error('cancelled'), { code: 'auth/user-cancelled' });
  const token = await unseal(sealed, keys).catch(() => { throw Object.assign(new Error('mismatch'), { code: 'login-mismatch' }); });
  loginKeys = null;
  return token;
};

/* ========== 資料：Google 帳號與帳號裡的自選股 ========== */
// 登入元件由 Google 提供，要登入時才載入，看行情用不到。每個帳號有兩份資料：watch/<uid> 是自選股，extras/<uid> 是自訂條件與股數
// 內容都是 {list: JSON 文字, at: 時間}，誰能讀寫由 google/firestore.rules 決定
let sdk = null;
let auth = null;
let stopListening = null;
const GONE = new Error('gone');
const mineUrl = (part) => `${DATABASE_URL}/${part}/${auth.currentUser.uid}`;
const withToken = async () => ({ timeout: 15000, headers: { Authorization: `Bearer ${await auth.currentUser.getIdToken()}` } });
const readMineOnline = async (part) => {
  try {
    const { data } = await axios.get(mineUrl(part), await withToken());
    return { list: field(data.fields?.list), version: data.updateTime };
  } catch (e) {
    if (e.response?.status === 404) return { list: null, version: null };
    throw e;
  }
};
// 讀取之後被別的裝置改過時，資料庫會回這幾種錯誤
const OUTDATED = ['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'ABORTED', 'NOT_FOUND'];
const loadSdk = async () => {
  const [{ data: config }, { initializeApp }, loaded] = await Promise.all([
    axios.get('/__/firebase/init.json', { timeout: 15000 }),
    import(/* webpackIgnore: true */ 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
    import(/* webpackIgnore: true */ 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js'),
  ]);
  sdk = loaded;
  return initializeApp(config);
};
const askGoogle = (by) => {
  const google = new sdk.GoogleAuthProvider();
  google.setCustomParameters({ prompt: 'select_account' });
  return sdk.signInWithPopup(by, google);
};
const cloud = {
  // onUser 在一開始、登入和登出時各叫一次，值是 {id, mail} 或 null
  async open(onUser) {
    if (!auth) {
      const firebase = await loadSdk();
      // localStorage 排第一：13.5 版在較慢的手機上用 IndexedDB 會逾時（firebase-js-sdk #10826、#10837）
      auth = sdk.initializeAuth(firebase, { persistence: [sdk.browserLocalPersistence, sdk.browserSessionPersistence], popupRedirectResolver: sdk.browserPopupRedirectResolver });
    }
    stopListening?.();
    stopListening = sdk.onAuthStateChanged(auth, (user) => onUser(user ? { id: user.uid, mail: user.email || '' } : null));
  },
  signIn: async () => (DESKTOP ? sdk.signInWithCredential(auth, sdk.GoogleAuthProvider.credential(null, await askBrowser())) : askGoogle(auth)),
  signOut: () => sdk.signOut(auth),
  // 還沒有資料時是 null
  load: async (part) => (await readMineOnline(part)).list,
  // 讀最新的、交給 edit 改、寫回去，中間有別的裝置寫入就整個重來
  async change(part, edit, tries = 5) {
    const { list: now, version } = await readMineOnline(part);
    const list = edit(now);
    const write = {
      update: { name: `${DOCUMENTS}/${part}/${auth.currentUser.uid}`, fields: { list: { stringValue: list } } },
      updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: version ? { updateTime: version } : { exists: false },
    };
    try {
      await axios.post(`${DATABASE_URL}:commit`, { writes: [write] }, await withToken());
      return list;
    } catch (e) {
      if (tries > 1 && OUTDATED.includes(e.response?.data?.error?.status)) return cloud.change(part, edit, tries - 1);
      throw e;
    }
  },
  // 刪掉自訂條件與股數。資料庫還沒開放這一份的話，就沒有存過
  forget: async () => axios.delete(mineUrl('extras'), await withToken()).catch((e) => { if (codeOf(e) !== 'permission-denied') throw e; }),
  // 刪掉兩份資料，也刪登入紀錄（信箱）。Google 只讓剛登入不久的人刪登入紀錄，不行時改成登出，回傳 false
  async leave() {
    await cloud.forget();
    await axios.delete(mineUrl('watch'), await withToken());
    try {
      await sdk.deleteUser(auth.currentUser);
      return true;
    } catch {
      await sdk.signOut(auth);
      return false;
    }
  },
};
const codeOf = (e) => {
  const status = e.response?.status;
  if (status === 401 || status === 403) return 'permission-denied';
  if (status === 429) return 'resource-exhausted';
  if (e.isAxiosError && (!status || status >= 500)) return 'unavailable';
  return String(e.code || e.message || 'unknown').slice(0, 80);
};

/* ========== Redux Toolkit ========== */
const loadRadar = createAsyncThunk('radar/load', async (_, { rejectWithValue }) => {
  try {
    const docs = await download();
    if (!docs.length) throw new Error('資料庫還沒有行情資料');
    const names = Object.keys(DATASETS);
    const results = await Promise.allSettled(names.map((n) => unpack(docs, n)));
    const lost = names.filter((n, i) => results[i].status === 'rejected' && (!Object.values(WIDE).includes(n) || docs.some((d) => d.market === n))); // 全部的那一份還沒有時，和以前一樣只有熱門的
    if (Object.keys(MARKETS).every((m) => lost.includes(m))) throw new Error('行情資料無法讀取');
    const raw = Object.fromEntries(names.map((n, i) => [n, results[i].value || []]));
    const sets = Object.fromEntries(Object.keys(MARKETS).map((m) => [m, openBars(raw[m])]));
    const hot = Object.keys(MARKETS).flatMap((m) => analyse(m, sets[m]));
    const wide = Object.entries(WIDE).map(([m, n]) => ({ market: m, ...buildWide(raw[n], sets[m], hot, m) }));
    const stocks = [...hot, ...wide.flatMap((x) => x.stocks)];
    const benches = Object.fromEntries(Object.entries(sets).flatMap(([market, rows]) => rows.filter((r) => r.bench).map(({ symbol }) => [market, idOf({ market, symbol })])));
    return { lost, stocks, benches, wide: Object.fromEntries(wide.map((x) => [x.market, x.counts])), regimes: buildRegimes(sets, stocks), ratings: buildRatings(raw.ratings), review: buildReview(raw.macro, sets, hot), closes: closesOf(sets), disposal: buildDisposal(raw.macro, taipeiDay()), changes: [...buildChanges(sets, hot), ...wide.flatMap((x) => x.changes)].sort(byScore), dates: buildDates(raw.macro, [...raw.wide, ...raw.uswide]), chips: buildChips(raw.macro), basics: buildBasics(raw.macro), tracks: buildTracks(raw.macro), loadedAt: Date.now() };
  } catch (e) {
    return rejectWithValue(explain(e));
  }
}, { condition: (_, { getState }) => getState().radar.status !== 'loading' });

// 一年份的籌碼，有人要看更早的日子或回測籌碼條件時才下載
const loadPast = createAsyncThunk('past/load', async (_, { rejectWithValue }) => {
  try {
    const docs = await download('history');
    if (!docs.length) throw new Error('還沒有籌碼紀錄，下一次每日更新後會出現');
    return buildPast(await unpack(docs, 'history'));
  } catch (e) {
    return rejectWithValue(explain(e));
  }
}, { condition: (_, { getState }) => !['loading', 'ready'].includes(getState().past.status) });
const pastSlice = createSlice({
  name: 'past',
  initialState: { status: 'idle', error: '', stocks: {}, days: [] },
  reducers: {},
  extraReducers: (builder) => builder
    .addCase(loadPast.pending, (state) => ({ ...state, status: 'loading', error: '' }))
    .addCase(loadPast.fulfilled, (state, { payload }) => ({ ...state, status: 'ready', ...payload }))
    .addCase(loadPast.rejected, (state, { payload }) => ({ ...state, status: 'failed', error: payload })),
});

// 熱門以外的明細。status 是 loading、ready、failed、none（還沒有這一檔），或 old：清單重新載入過，舊的先留著顯示，換成新的為止
const loadStocks = createAsyncThunk('deep/load', async (keys, { getState, rejectWithValue }) => {
  try {
    const files = await downloadStocks(keys.map(fileOf));
    const { wide } = getState().radar;
    return Object.fromEntries(keys.map((key) => { const file = files[fileOf(key)]; return [key, file ? { status: 'ready', ...detailOf(file, wide[key.split(':')[0]]?.day ?? Infinity) } : { status: 'none' }]; }));
  } catch (e) {
    return rejectWithValue(explain(e));
  }
});
const deepSlice = createSlice({
  name: 'deep',
  initialState: {},
  reducers: {},
  extraReducers: (builder) => {
    const mark = (state, keys, patch) => { for (const key of keys) state[key] = { ...state[key], ...patch }; };
    builder
      .addCase(loadStocks.pending, (state, { meta }) => { mark(state, meta.arg, { status: 'loading' }); })
      .addCase(loadStocks.fulfilled, (state, { payload }) => { Object.assign(state, payload); })
      .addCase(loadStocks.rejected, (state, { meta, payload }) => { mark(state, meta.arg, { status: 'failed', error: payload }); })
      .addCase(loadRadar.fulfilled, (state) => { mark(state, Object.keys(state), { status: 'old' }); });
  },
});
// 還沒有的才下載，一次最多 20 檔。上次失敗的，換到別檔或換頁時會再試一次
const wantStocks = (keys) => (dispatch, getState) => {
  const { deep } = getState();
  const list = keys.filter((key) => key && !['loading', 'ready', 'none'].includes(deep[key]?.status));
  for (let i = 0; i < list.length; i += LIST_ROWS) dispatch(loadStocks(list.slice(i, i + LIST_ROWS)));
};

const refreshIfStale = () => (dispatch, getState) => {
  const { status, loadedAt } = getState().radar;
  if (status !== 'loading' && Date.now() - loadedAt > STALE) dispatch(loadRadar());
};

const radarSlice = createSlice({
  name: 'radar',
  initialState: { status: 'idle', error: null, loadedAt: 0, lost: [], stocks: [], benches: {}, wide: {}, regimes: {}, ratings: {}, review: null, closes: {}, disposal: { listed: null, stocks: {} }, changes: [], dates: buildDates([]), chips: {}, basics: {}, tracks: {} },
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(loadRadar.pending, (state) => { state.status = 'loading'; state.error = null; })
      .addCase(loadRadar.fulfilled, (state, { payload }) => ({ ...state, ...payload, status: 'ready' }))
      .addCase(loadRadar.rejected, (state, { payload, error }) => { state.status = 'failed'; state.error = payload || error.message; });
  },
});

const cleared = { q: '', tag: null, setup: null, only: true, page: 1 };
// 個股的整頁有自己的網址，例如 #stock/tw/2330，所以能用瀏覽器的上一頁返回，也能另開分頁或存成書籤
// 比較的對象也寫在網址，例如 #stock/tw/2330?vs=2454&index=1。vs 依顏色的位置排，中間移除的留空
const pageLink = ({ market, symbol }) => `#stock/${market}/${encodeURIComponent(symbol)}`;
const ALONE = { slots: Array(RIVALS).fill(null), bench: false };
const noRules = { rules: [], screen: '' }; // 沒有套用自訂條件。screen 是這組條件存檔的名稱
const pageOf = () => {
  const [, market, symbol, query] = window.location.hash.match(/^#stock\/(tw|us|crypto)\/([^?]+)(?:\?(.*))?$/) || [];
  if (!market) return null;
  try {
    const picked = idOf({ market, symbol: decodeURIComponent(symbol) });
    const asked = new URLSearchParams(query);
    const keys = (asked.get('vs') || '').split(',').map((x) => (x ? idOf({ market, symbol: x }) : null));
    return { picked, versus: { slots: ALONE.slots.map((_, i) => (keys[i] && keys[i] !== picked && keys.indexOf(keys[i]) === i ? keys[i] : null)), bench: asked.has('index') && market in BENCHES } };
  } catch {
    return null;
  }
};

// picked 是選到的個股，open 是右側預覽，full 是整頁，versus 是整頁裡比較的對象，span 是比較的期間
const uiSlice = createSlice({
  name: 'ui',
  initialState: () => {
    const page = pageOf();
    return { market: page ? page.picked.split(':')[0] : 'tw', index: '', tab: 'radar', dim: 'sector', period: 'ret20', sort: 'score', jump: false, picked: null, versus: ALONE, ...page, span: 'quarter', open: false, full: page != null, risk: { tw: '', us: '', crypto: '' }, editing: false, proof: false, guide: { open: false }, ...noRules, ...cleared };
  },
  reducers: {
    setMarket: (state, { payload }) => { Object.assign(state, cleared, { market: payload, index: '', open: false, only: !state.rules.length }); },
    showPage: (state, { payload }) => { Object.assign(state, payload ? { ...payload, open: false, full: true } : { full: false }); },
    setVersus: (state, { payload }) => { state.versus = payload; },
    setSpan: (state, { payload }) => { state.span = payload; },
    setIndex: (state, { payload }) => { Object.assign(state, { index: payload, tag: null, page: 1 }); },
    setTab: (state, { payload }) => { state.tab = payload; },
    setDim: (state, { payload }) => { state.dim = payload; },
    setPeriod: (state, { payload }) => { state.period = payload; },
    setPage: (state, { payload }) => { state.page = payload; },
    setFilter: (state, { payload }) => { Object.assign(state, payload, { page: 1 }); },
    // 到波段選股看一類個股。payload 是 { tag, sort }，jump 讓畫面直接停在清單
    showGroup: (state, { payload }) => { Object.assign(state, cleared, noRules, { tab: 'radar', only: false, jump: true }, payload); },
    // 開始用自訂條件時改成從全部個股裡找，想只看候選可以再切回來
    setRules: (state, { payload }) => {
      if (!state.rules.length && payload.rules.length) Object.assign(state, { only: false, setup: null });
      Object.assign(state, payload, { page: 1 });
    },
    setEditing: (state, { payload }) => { state.editing = payload; },
    // 候選成績分頁裡，看每天的紀錄（false）或規則回測（true）
    setProof: (state, { payload }) => { state.proof = payload; },
    landed: (state) => { state.jump = false; },
    openStock: (state, { payload }) => { Object.assign(state, { picked: payload, open: true }); },
    closeStock: (state) => { state.open = false; },
    // 型態說明。setup 是從哪個型態打開的，market 是要看哪個市場的過去成績
    openGuide: (state, { payload }) => { state.guide = { open: true, market: state.market, setup: null, ...payload }; },
    closeGuide: (state) => { state.guide.open = false; },
    setRisk: (state, { payload }) => { Object.assign(state.risk, payload); },
  },
  extraReducers: (builder) => {
    // 打開中的個股在新資料裡不見了，就關掉明細
    builder.addCase(loadRadar.fulfilled, (state, { payload }) => { if (!payload.stocks.some((s) => s.key === state.picked)) state.open = false; });
  },
});
const { setMarket, showPage, setVersus, setSpan, setIndex, setTab, setDim, setPeriod, setPage, setFilter, showGroup, setRules, setEditing, setProof, landed, openStock, closeStock, openGuide, closeGuide, setRisk } = uiSlice.actions;
let listTop = 0; // 打開整頁之前，清單捲到哪裡
// 離開整頁。用新增一筆瀏覽紀錄的方式，直接用網址打開整頁時也不會跳出這個網站
const leavePage = () => (dispatch) => {
  if (pageOf()) window.history.pushState(null, '', window.location.pathname + window.location.search);
  dispatch(showPage(null));
};
// 換比較的對象。網址跟著改，但不新增瀏覽紀錄，按一次上一頁就能回清單
const compareWith = (stock, versus) => (dispatch) => {
  const vs = versus.slots.map((key) => (key ? encodeURIComponent(key.slice(stock.market.length + 1)) : '')).join(',').replace(/,+$/, '');
  const query = [vs && `vs=${vs}`, versus.bench && 'index=1'].filter(Boolean).join('&');
  window.history.replaceState(null, '', pageLink(stock) + (query && `?${query}`));
  dispatch(setVersus(versus));
};
const switchMarket = (market) => (dispatch) => {
  listTop = 0;
  dispatch(leavePage());
  dispatch(setMarket(market));
};
// 到「規則回測」，沒有指定就看目前的市場
const showTests = (market) => (dispatch, getState) => {
  listTop = 0;
  dispatch(market && market !== getState().ui.market ? switchMarket(market) : leavePage());
  [closeStock(), closeGuide(), setTab('track'), setProof(true)].forEach(dispatch);
  window.scrollTo(0, 0);
};
// 從個股的標籤、搜尋或每日覆盤，到波段選股看一類的全部個股
const showPeers = (market, tag) => (dispatch, getState) => {
  dispatch(market === getState().ui.market ? leavePage() : switchMarket(market));
  [closeStock(), setIndex(''), showGroup({ tag })].forEach(dispatch);
};
// 從搜尋打開一檔：正在看整頁就換成那一檔的整頁，否則用右側預覽
const lookUp = (stock) => (dispatch, getState) => {
  if (getState().ui.full) window.location.hash = pageLink(stock);
  else dispatch(openStock(stock.key));
};
// 換到上一檔或下一檔。整頁時和比較一樣不新增瀏覽紀錄，按一次上一頁就能回清單。下面的清單跟著換頁，關掉後看得到剛才那一檔
const stepTo = (stock) => (dispatch, getState) => {
  const at = selectList(getState()).findIndex((s) => s.key === stock.key);
  if (at >= 0) dispatch(setPage(Math.floor(at / LIST_ROWS) + 1));
  if (!getState().ui.full) {
    dispatch(openStock(stock.key));
    return;
  }
  window.history.replaceState(null, '', pageLink(stock));
  dispatch(showPage(pageOf()));
};

const liveSlice = createSlice({
  name: 'live',
  initialState: { prices: {}, asked: [], at: 0, failed: false },
  reducers: {
    pricesLoaded: (_, { payload }) => ({ ...payload, failed: false }),
    pricesFailed: (state) => { state.failed = true; },
    pricesExpired: (state) => { state.prices = {}; state.asked = []; },
  },
});
const { pricesLoaded, pricesFailed, pricesExpired } = liveSlice.actions;

// 開始定時取得現價，回傳停止用的函式。頁面在背景時不問，連不上時越等越久，最多 5 分鐘問一次
const followPrices = (coins) => (dispatch, getState) => {
  const stop = new AbortController();
  let timer = 0;
  let misses = 0;
  let asking = false;
  const tick = async () => {
    clearTimeout(timer);
    if (asking || document.hidden) return;
    asking = true;
    if (Date.now() - getState().live.at > LIVE_FRESH) dispatch(pricesExpired());
    try {
      const prices = quotesOf(await latestPrices(coins.filter((s) => !delisted.has(s)), stop.signal));
      if (!Object.keys(prices).length) throw new Error('沒有現價');
      dispatch(pricesLoaded({ prices, asked: coins, at: Date.now() }));
      misses = 0;
    } catch {
      if (stop.signal.aborted) return;
      dispatch(pricesFailed());
      misses += 1;
    }
    asking = false;
    if (!stop.signal.aborted && !document.hidden) timer = setTimeout(tick, Math.min(300000, LIVE_EVERY * 2 ** misses));
  };
  const onVisible = () => { if (!document.hidden) tick(); };
  document.addEventListener('visibilitychange', onVisible);
  tick();
  return () => {
    stop.abort();
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
};

// 沒有登入時，自選股只存在這個瀏覽器，不會上傳
const UNSAVED = '這個瀏覽器不讓網頁存資料，關掉頁面後自選股會消失';
const memory = {}; // 不讓存的話，只留在這一頁
const readStored = (key) => {
  try { return localStorage.getItem(key); } catch { return memory[key] ?? null; }
};
// 回傳有沒有真的存下來。text 是 null 時刪除
const writeStored = (key, text) => {
  memory[key] = text;
  try {
    if (text == null) localStorage.removeItem(key);
    else localStorage.setItem(key, text);
    return localStorage.getItem(key) === text;
  } catch {
    return false;
  }
};
const readJson = (key) => {
  try { return JSON.parse(readStored(key)); } catch { return null; }
};
const readOwn = () => readWatch(readStored(WATCH_KEY));
const keepOwn = (list) => writeStored(WATCH_KEY, list.length ? JSON.stringify(list) : null);
const readMine = () => {
  const mine = readJson(MINE_KEY);
  return typeof mine?.id === 'string' ? { user: { id: mine.id, mail: String(mine.mail || '') }, list: readWatch(JSON.stringify(mine.list)) } : null;
};
const keepMine = (user, list) => writeStored(MINE_KEY, JSON.stringify({ ...user, list }));
const readWaiting = (id) => {
  const waiting = readJson(WAIT_KEY);
  return waiting?.id === id ? readOps(waiting.ops) : [];
};
// 自訂條件與股數也是這樣放：沒有登入時各自一份，登入後另外留帳號的副本和還沒送出的修改
const readOwnExtras = () => ({ screens: readScreens(readStored(SCREENS_KEY)), shares: sharesOf(readJson(SHARES_KEY)) });
const keepOwnExtras = ({ screens, shares }) => [writeStored(SCREENS_KEY, screens.length ? JSON.stringify(screens) : null), writeStored(SHARES_KEY, Object.keys(shares).length ? JSON.stringify(shares) : null)].every(Boolean);
const readMineExtras = () => {
  const mine = readJson(EXTRAS_KEY);
  return typeof mine?.id === 'string' ? { id: mine.id, all: readExtras(JSON.stringify(mine)) } : null;
};
const keepMineExtras = (id, { screens, shares }) => writeStored(EXTRAS_KEY, JSON.stringify({ id, screens, shares }));
const readExtraWaiting = (id) => {
  const waiting = readJson(EXTRAS_WAIT_KEY);
  return waiting?.id === id ? readExtraOps(waiting.ops) : [];
};
const countWaiting = (id) => readWaiting(id).length + readExtraWaiting(id).length;

// 上次有登入就先顯示帳號清單的副本，連上後再換成最新的
const watchSlice = createSlice({
  name: 'watch',
  initialState: () => ({ list: readMine()?.list ?? readOwn(), saved: true, note: null, undo: null }),
  reducers: {
    // 每次修改都會換掉上一次的提示
    setWatch: (state, { payload }) => ({ ...state, note: null, undo: null, ...payload }),
  },
  extraReducers: (builder) => {
    const clear = (state) => { Object.assign(state, { note: null, undo: null }); };
    builder.addCase(setTab, clear).addCase(setMarket, clear);
  },
});
const { setWatch } = watchSlice.actions;

// 上次看過的樣子，每台裝置各自記
const seenSlice = createSlice({
  name: 'seen',
  initialState: () => readSeen(readStored(SEEN_KEY)),
  reducers: {
    setSeen: (_, { payload }) => payload,
    forgetSeen: (state, { payload }) => { delete state[payload]; },
  },
});
const { setSeen, forgetSeen } = seenSlice.actions;

// 存起來的自訂條件與每一檔的股數。by 是跟著哪個帳號，null 是只留在這個瀏覽器；kept 是有沒有真的存下來
const extrasSlice = createSlice({
  name: 'extras',
  initialState: () => {
    const mine = readMineExtras();
    return { ...(mine?.all ?? readOwnExtras()), by: mine?.id ?? null, kept: true };
  },
  reducers: {
    setExtras: (state, { payload }) => ({ ...state, ...payload }),
  },
});
const { setExtras } = extrasSlice.actions;

// user 是登入的帳號；joining 是第一次登入，清單還沒併進去；wait 是幾項修改還沒送出；left 是放不進帳號的檔數；note 是登出或停止同步之後的說明；extra 是自訂條件與股數為什麼沒有同步
const SIGNED_OUT = { user: null, joining: false, busy: false, error: '', note: '', wait: 0, left: 0, sure: false, leaving: false, extra: '' };
const accountSlice = createSlice({
  name: 'account',
  initialState: () => {
    const user = readMine()?.user ?? null;
    return { ...SIGNED_OUT, ready: false, loading: false, signing: false, user, wait: user ? countWaiting(user.id) : 0 };
  },
  reducers: {
    setAccount: (state, { payload }) => { Object.assign(state, payload); },
  },
});
const { setAccount } = accountSlice.actions;

const keepWaiting = (id, ops, key = WAIT_KEY) => (dispatch) => {
  writeStored(key, ops.length ? JSON.stringify({ id, ops }) : null);
  dispatch(setAccount({ wait: countWaiting(id) }));
};
const numbered = (ops) => ops.map((op) => ({ ...op, id: `${Date.now()}-${Math.random()}` }));
const queueOps = (id, ops) => keepWaiting(id, [...readWaiting(id), ...numbered(ops)]);
const forgetWaiting = (id) => (dispatch) => { dispatch(keepWaiting(id, [])); dispatch(keepWaiting(id, [], EXTRAS_WAIT_KEY)); };
const isSynced = ({ account: { user, joining } }) => !!user && !joining;

// 第一次登入：把這台裝置的清單併進帳號。併進去的就不再留在裝置上，免得登出後又出現、下次登入又加回來
const joinAccount = (user) => async (dispatch, getState) => {
  const local = readOwn();
  let merged = null;
  const text = await cloud.change('watch', (now) => {
    merged = mergeWatch(readWatch(now), local);
    return JSON.stringify(readWaiting(user.id).reduce(applyOp, merged.list));
  });
  if (getState().account.user?.id !== user.id) return;
  // 等待時又改的，接著送。同一個瀏覽器的另一頁先併好時，這台裝置的清單是被它搬走，不是刪掉
  const since = readMine()?.user.id === user.id ? [] : diffWatch(local, readOwn());
  const list = since.reduce(applyOp, readWatch(text));
  keepMine(user, list); // 先留副本再清掉原來的，另一頁才分得出來
  keepOwn(merged.left);
  dispatch(setAccount({ joining: false, left: merged.left.length }));
  dispatch(keepWaiting(user.id, []));
  dispatch(setWatch({ list, note: merged.added ? `已把這台裝置上的 ${merged.added} 檔加進帳號` : null }));
  if (since.length) {
    dispatch(queueOps(user.id, since));
    dispatch(sendWatch());
  }
};
// 之後：送的是動作，由帳號裡最新的清單套上去。帳號裡的資料不見了，表示在別的裝置按了停止同步
const updateAccount = (user) => async (dispatch, getState) => {
  const ops = readWaiting(user.id);
  const sent = new Set(ops.map((op) => op.id));
  const text = !ops.length ? await cloud.load('watch') : await cloud.change('watch', (now) => {
    if (now == null) throw GONE;
    return JSON.stringify(ops.reduce(applyOp, readWatch(now)));
  });
  if (text == null) throw GONE;
  const { account, watch } = getState();
  if (account.user?.id !== user.id) return;
  const rest = readWaiting(user.id).filter((op) => !sent.has(op.id));
  const list = rest.reduce(applyOp, readWatch(text));
  dispatch(keepWaiting(user.id, rest));
  if (JSON.stringify(list) === JSON.stringify(watch.list)) return;
  keepMine(user, list);
  dispatch(setWatch({ list, note: watch.note, undo: watch.undo }));
};
// 自訂條件與股數：第一次先併進帳號，之後送的也是動作。帳號裡沒有時，用這台裝置的副本放回去
const syncExtras = (user) => async (dispatch, getState) => {
  const mine = readMineExtras();
  const joined = mine?.id === user.id;
  const local = readOwnExtras();
  const ops = readExtraWaiting(user.id);
  const sent = new Set(ops.map((op) => op.id));
  let merged = null;
  const edit = (text) => {
    if (joined) merged = { all: text == null ? mine.all : readExtras(text), added: 0 };
    else merged = mergeExtras(readExtras(text), local);
    return ops.reduce(applyExtra, merged.all);
  };
  const now = await cloud.load('extras');
  let all = edit(now);
  if (JSON.stringify(all) !== JSON.stringify(readExtras(now))) all = readExtras(await cloud.change('extras', (text) => JSON.stringify(edit(text))));
  if (getState().account.user?.id !== user.id) return;
  const since = joined || readMineExtras()?.id === user.id ? [] : numbered(diffExtras(local, readOwnExtras())); // 和 joinAccount 相同
  const rest = [...readExtraWaiting(user.id).filter((op) => !sent.has(op.id)), ...since];
  const next = rest.reduce(applyExtra, all);
  keepMineExtras(user.id, next);
  if (!joined) keepOwnExtras(merged.left);
  dispatch(keepWaiting(user.id, rest, EXTRAS_WAIT_KEY));
  dispatch(setExtras({ ...next, by: user.id }));
  const { note } = getState().watch;
  const added = merged.added && (note ? `自訂條件 ${merged.added} 組也加進去了` : `已把這台裝置上的 ${merged.added} 組自訂條件加進帳號`);
  const left = merged.left?.screens.length && `有 ${merged.left.screens.length} 組自訂條件放不下，登出後還在這台裝置`;
  if (added || left) dispatch(setWatch({ note: [note, added, left].filter(Boolean).join('，') }));
  if (since.length) dispatch(sendWatch());
};
let checkedAt = 0;
const syncOnce = () => async (dispatch, getState) => {
  const { user, ready, joining } = getState().account;
  if (!user || !ready) return;
  dispatch(setAccount({ busy: true }));
  try {
    await dispatch(joining ? joinAccount(user) : updateAccount(user));
    checkedAt = Date.now();
    dispatch(setAccount({ error: '', sure: false }));
    // 這一份沒有成功不影響自選股
    const extra = await dispatch(syncExtras(user)).then(() => '', codeOf);
    if (getState().account.user?.id === user.id) dispatch(setAccount({ extra }));
  } catch (e) {
    if (e === GONE) {
      keepOwn(getState().watch.list);
      keepOwnExtras(getState().extras);
      [MINE_KEY, EXTRAS_KEY].forEach((key) => writeStored(key, null));
      dispatch(forgetWaiting(user.id));
      dispatch(setAccount({ note: 'left' }));
      await cloud.forget().catch(() => {}); // 在舊版的頁面或桌面程式按的話，只刪了自選股
      await cloud.signOut().catch(() => {});
    } else dispatch(setAccount({ error: codeOf(e) }));
  }
  dispatch(setAccount({ busy: false }));
};
// 一次只送一份，後面的排隊
let sending = Promise.resolve();
const sendWatch = () => (dispatch) => {
  sending = sending.then(() => dispatch(syncOnce()));
  return sending;
};

// 每次修改只描述改了什麼。已經和帳號同步時，先改畫面與副本，再送到帳號
const changeWatch = (op, more) => (dispatch, getState) => {
  const state = getState();
  const { user } = state.account;
  const list = applyOp(state.watch.list, op);
  if (op.type === 'cost') dispatch(forgetSeen(op.key)); // 自己改成本造成的「跌破停損」不用提示
  if (!isSynced(state)) {
    const saved = keepOwn(list);
    dispatch(setWatch({ list, saved, note: saved ? null : UNSAVED, ...more }));
    return;
  }
  keepMine(user, list);
  dispatch(setWatch({ list, ...more }));
  dispatch(queueOps(user.id, [op]));
  dispatch(sendWatch());
};
// 自訂條件與股數的修改也只描述改了什麼
const changeExtras = (op) => (dispatch, getState) => {
  const { by, screens, shares } = getState().extras;
  const next = applyExtra({ screens, shares }, op);
  if (!by) {
    dispatch(setExtras({ ...next, kept: keepOwnExtras(next) }));
    return;
  }
  keepMineExtras(by, next);
  dispatch(setExtras(next));
  dispatch(keepWaiting(by, [...readExtraWaiting(by), ...numbered([op])], EXTRAS_WAIT_KEY));
  dispatch(sendWatch());
};
const toggleWatch = (item) => (dispatch, getState) => {
  const { watch: { list }, extras: { shares } } = getState();
  const key = idOf(item);
  const at = list.findIndex((w) => idOf(w) === key);
  if (at < 0 && list.length >= WATCH_MAX) {
    dispatch(setWatch({ note: `自選股最多 ${WATCH_MAX} 檔，請先移除一些` }));
    return;
  }
  if (shares[key]) dispatch(changeExtras({ type: 'shares', key, n: null })); // 股數跟著這一檔走，重新加入時從頭填
  if (at >= 0) dispatch(changeWatch({ type: 'drop', key }, { note: `已從自選股移除 ${list[at].name}`, undo: { type: 'put', key, entry: list[at], at, n: shares[key] } }));
  else dispatch(changeWatch({ type: 'put', key, entry: entryOf(item) }));
};
const undoWatch = () => (dispatch, getState) => {
  const { undo } = getState().watch;
  if (!undo) return;
  dispatch(changeWatch(undo));
  if (undo.n) dispatch(changeExtras({ type: 'shares', key: undo.key, n: undo.n }));
};
const setCost = (key, text) => (dispatch) => {
  const cost = costOf(text);
  if (cost === undefined) dispatch(setWatch({ note: '成本請填大於 0 的數字' }));
  else dispatch(changeWatch({ type: 'cost', key, cost }));
};
const setShares = (key, text) => (dispatch) => {
  const n = costOf(text);
  if (n === undefined) dispatch(setWatch({ note: '股數請填大於 0 的數字' }));
  else dispatch(changeExtras({ type: 'shares', key, n }));
};

const onUser = (user) => (dispatch, getState) => {
  const kept = readMine();
  const extras = readMineExtras();
  const { account } = getState();
  if (user) {
    if (account.ready && account.user?.id === user.id) return;
    const known = kept?.user.id === user.id;
    dispatch(setAccount({ ...SIGNED_OUT, ready: true, signing: false, user, joining: !known, wait: countWaiting(user.id) }));
    if (kept && !known) {
      writeStored(MINE_KEY, null);
      dispatch(setWatch({ list: readOwn() }));
    }
    if (extras && extras.id !== user.id) {
      writeStored(EXTRAS_KEY, null);
      dispatch(setExtras({ ...readOwnExtras(), by: null }));
    }
    dispatch(sendWatch());
    return;
  }
  // 按了登出時副本已經先清掉。副本還在，表示登入失效了，清單先留在這台裝置
  if (kept) {
    writeStored(MINE_KEY, null);
    keepOwn(mergeWatch(kept.list, readOwn()).list);
  }
  if (extras) {
    writeStored(EXTRAS_KEY, null);
    keepOwnExtras(mergeExtras(extras.all, readOwnExtras()).all);
  }
  dispatch(setAccount({ ...SIGNED_OUT, ready: true, note: kept ? 'old' : account.note }));
  if (kept || account.user) dispatch(setWatch({ list: readOwn() }));
  if (extras || account.user) dispatch(setExtras({ ...readOwnExtras(), by: null }));
};
const followStorage = () => (dispatch, getState) => {
  const mine = readMine();
  const { account } = getState();
  // 另一頁剛登入，而這一頁還沒載入登入元件：和重新整理之後相同，先用帳號清單的副本，再連上帳號
  if (mine && !account.user && !account.ready) {
    dispatch(setAccount({ user: mine.user, wait: countWaiting(mine.user.id) }));
    dispatch(openAccount());
  }
  const state = getState();
  dispatch(setWatch({ list: isSynced(state) && mine?.user.id === state.account.user.id ? mine.list : readOwn() }));
};
const followExtras = () => (dispatch, getState) => {
  const mine = readMineExtras();
  const synced = !!mine && mine.id === getState().account.user?.id;
  dispatch(setExtras(synced ? { ...mine.all, by: mine.id } : { ...readOwnExtras(), by: null }));
};
// 登入過或打開自選股分頁時才載入登入元件。彈出視窗要在按下的當下開，所以要先載入好
const openAccount = () => async (dispatch, getState) => {
  const { ready, loading } = getState().account;
  if (ready || loading) return;
  dispatch(setAccount({ loading: true, error: '' }));
  try {
    await cloud.open((user) => dispatch(onUser(user)));
  } catch (e) {
    dispatch(setAccount({ error: codeOf(e) }));
  }
  dispatch(setAccount({ loading: false }));
};
const retryAccount = () => (dispatch, getState) => dispatch(getState().account.ready ? sendWatch() : openAccount());
// 回到頁面或重新連上網路時，看看別的裝置有沒有改過
const refreshAccount = () => (dispatch, getState) => {
  const { user } = getState().account;
  if (user && !document.hidden && (Date.now() - checkedAt > 60000 || countWaiting(user.id))) dispatch(retryAccount());
};
const CANCELLED = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'];
let attempt = 0;
const signIn = () => async (dispatch, getState) => {
  if (!getState().account.ready) {
    dispatch(openAccount());
    return;
  }
  dispatch(setAccount({ signing: true, error: '', note: '' }));
  // 桌面程式不知道瀏覽器的分頁是不是關掉了，所以等待時可以再按一次，只有最後一次算數
  attempt += 1;
  const mine = attempt;
  let error = '';
  try {
    await cloud.signIn();
  } catch (e) {
    if (!CANCELLED.includes(e.code)) error = codeOf(e);
  }
  if (mine === attempt) dispatch(setAccount({ signing: false, error }));
};
// 還有修改沒送出時先試著送。送不出去就說明，再按一次才放棄
const signOut = () => async (dispatch, getState) => {
  const { user, sure } = getState().account;
  if (!user) return;
  if (countWaiting(user.id) && !sure) {
    await dispatch(sendWatch());
    if (countWaiting(user.id)) {
      dispatch(setAccount({ sure: true }));
      return;
    }
  }
  const copies = [MINE_KEY, EXTRAS_KEY];
  const kept = copies.map(readStored);
  copies.forEach((key) => writeStored(key, null));
  dispatch(setAccount({ note: 'out' }));
  try {
    await cloud.signOut();
    dispatch(forgetWaiting(user.id));
  } catch (e) {
    copies.forEach((key, i) => writeStored(key, kept[i]));
    dispatch(setAccount({ note: '', error: codeOf(e) }));
  }
};
// 停止同步：清單移回這台裝置，刪掉帳號裡的資料
const leaveAccount = () => async (dispatch, getState) => {
  const { user } = getState().account;
  dispatch(setAccount({ busy: true, leaving: false }));
  await sending;
  const keys = [WATCH_KEY, MINE_KEY, SCREENS_KEY, SHARES_KEY, EXTRAS_KEY];
  const before = keys.map(readStored);
  keepOwn(getState().watch.list);
  keepOwnExtras(getState().extras);
  [MINE_KEY, EXTRAS_KEY].forEach((key) => writeStored(key, null));
  dispatch(setAccount({ note: 'left' }));
  try {
    const all = await cloud.leave();
    dispatch(forgetWaiting(user.id));
    if (!all) dispatch(setAccount({ note: 'kept' }));
  } catch (e) {
    keys.forEach((key, i) => writeStored(key, before[i]));
    dispatch(setAccount({ busy: false, note: '', error: codeOf(e) }));
  }
};

// slot 是當天自己選的時段，沒有選就依現在的時間決定
const briefSlice = createSlice({
  name: 'brief',
  initialState: () => ({ slot: null, slotDay: null, ...readManual(readStored(BRIEF_KEY), taipeiDay()) }),
  reducers: {
    setBrief: (state, { payload }) => { Object.assign(state, payload); },
  },
});
const { setBrief } = briefSlice.actions;
const fillManual = (change) => (dispatch, getState) => {
  const today = taipeiDay();
  const { day: kept, etf, liq } = getState().brief;
  const manual = { day: today, etf: '', liq: '', ...(kept === today && { etf, liq }), ...change };
  writeStored(BRIEF_KEY, JSON.stringify(manual));
  dispatch(setBrief(manual));
};


// 畫面的偏好，每台裝置各自記。light 是滑鼠特效，wall 是用圖牆看波段選股的清單，hot、hotUs 與 hotCoins 是三個市場只看熱門的，signs 是 K 線圖下面加了哪些指標，averages 是 K 線圖畫哪幾條均線
const viewSlice = createSlice({
  name: 'view',
  initialState: () => {
    const kept = readJson(VIEW_KEY);
    return {
      light: kept?.light !== false, wall: kept?.wall === true, hot: kept?.hot === true, hotUs: kept?.hotUs === true, hotCoins: kept?.hotCoins === true, signs: Object.keys(SIGNS).filter((key) => [].concat(kept?.signs).includes(key)),
      averages: AVERAGES.filter((n) => !Array.isArray(kept?.averages) || kept.averages.includes(n)),
    };
  },
  reducers: {
    setView: (state, { payload }) => { Object.assign(state, payload); },
  },
});
const { setView } = viewSlice.actions;
const keepView = (patch) => (dispatch, getState) => {
  dispatch(setView(patch));
  writeStored(VIEW_KEY, JSON.stringify(getState().view));
};
const HOT_KEYS = { tw: 'hot', us: 'hotUs', crypto: 'hotCoins' };
const keepHot = (hot) => (dispatch, getState) => { dispatch(keepView({ [HOT_KEYS[getState().ui.market]]: hot })); dispatch(setPage(1)); };

const store = configureStore({
  reducer: combineReducers({ radar: radarSlice.reducer, live: liveSlice.reducer, watch: watchSlice.reducer, seen: seenSlice.reducer, account: accountSlice.reducer, brief: briefSlice.reducer, extras: extrasSlice.reducer, past: pastSlice.reducer, deep: deepSlice.reducer, view: viewSlice.reducer, ui: uiSlice.reducer }),
  // 資料量大，關掉開發模式的逐項檢查
  middleware: (getDefault) => getDefault({ immutableCheck: false, serializableCheck: false }),
});

const selectUi = (state) => state.ui;
const selectRegimes = (state) => state.radar.regimes;
// 目前看的範圍的大盤概況：每個市場可以只看熱門的，美股還可以只看一個指數
const selectHot = ({ ui: { market }, view }) => view[HOT_KEYS[market]] === true;
const selectRegime = (state) => { const { ui: { market, index }, radar: { regimes } } = state; return index ? regimes[index] : (!selectHot(state) && regimes[WHOLE[market]]) || regimes[market]; };
const selectPool = createSelector([(s) => s.radar.stocks, (s) => s.ui.market, (s) => s.ui.index, selectHot], poolOf);
// 這個市場有沒有熱門以外的。有的話，回測、輪動與每天的紀錄只算熱門的，要註明
const hasMore = (state, market) => state.radar.regimes[WHOLE[market]] != null;
// 一檔的日線與籌碼。熱門股以外的還沒下載時是 undefined
const barsOf = (state, key) => state.radar.closes[key] ?? state.deep[key]?.bars;
const heldOf = (state, s) => (s.wide ? state.deep[s.key]?.chips : state.radar.chips[s.symbol]);
const selectCloses = createSelector([(s) => s.radar.closes, (s) => s.deep], (closes, deep) => ({ ...closes, ...Object.fromEntries(Object.entries(deep).flatMap(([key, { bars }]) => (bars && !closes[key] ? [[key, bars]] : []))) }));
const selectGroups = createSelector([selectPool], (pool) => Object.fromEntries(Object.keys(DIMENSIONS).map((dim) => [dim, groupsIn(pool, dim).map(([name, list]) => ({
  name, list, n: list.length, picks: list.filter((s) => s.candidate).length, ret20: median(list.map((s) => s.ret20)),
  weight: list.filter((s) => s.board !== 'tpex').reduce((sum, s) => sum + (s.weight || 0), 0),
})).sort((a, b) => b.ret20 - a.ret20)])));
// 三個市場的每一類，給搜尋用。幾種分類裡同名的，只留檔數最多的那一種
const selectEveryGroup = createSelector([(s) => s.radar.stocks], (stocks) => Object.keys(MARKETS).flatMap((market) => {
  const mine = stocks.filter((s) => s.market === market);
  const found = new Map();
  for (const dim of Object.keys(DIMENSIONS)) for (const [name, { length: n }] of groupsIn(mine, dim)) if (!VAGUE.includes(name) && !(found.get(name)?.n >= n)) found.set(name, { market, dim, name, n });
  return [...found.values()];
}));
const selectRotation = createSelector([selectPool, (s) => s.radar.closes, (s) => s.radar.benches, (s) => s.ui.market], (pool, closes, benches, market) => {
  const known = {};
  return (dim) => (known[dim] ||= rotationOf(pool.filter((s) => !s.wide), closes, closes[benches[market]]?.d || [], dim, market));
});
// 自訂條件要用的籌碼、處置與日期，用到的那一檔才整理
const selectMore = createSelector([(s) => s.radar.chips, (s) => s.radar.closes, (s) => s.radar.disposal, (s) => s.radar.dates, (s) => s.radar.basics], (chips, closes, disposal, dates, basics) => {
  const known = new Map();
  return (s) => {
    if (!known.has(s.key)) known.set(s.key, moreOf(s, { chips, closes, disposal, dates, basics }));
    return known.get(s.key);
  };
});
const selectNoBasics = createSelector([(s) => s.radar.basics], (basics) => !Object.keys(basics).length);
const selectRules = createSelector([(s) => s.ui.rules, (s) => s.ui.market], rulesFor);
const passes = (s, rules, more) => meets(s, rules, rules.some(({ key }) => CONDITIONS[key].now) ? more(s) : null);
// 回測用的過去資料，每個市場第一次用到時才算。只有熱門的有全部的日線
const selectHistories = createSelector([(s) => s.radar.stocks, (s) => s.radar.closes, (s) => s.radar.benches], (stocks, closes, benches) => {
  const known = {};
  return (market) => {
    const mine = known[market] ? [] : poolOf(stocks, market, '', true);
    known[market] ||= mine.length ? historyOf(mine, closes, closes[benches[market]]) : [];
    return known[market];
  };
});
const selectTests = createSelector([selectRules, selectMore, (s) => s.ui.q, (s) => s.ui.tag, (s) => s.ui.setup, (s) => s.ui.only], (rules, more, q, tag, setup, only) => {
  const word = q.trim().toLowerCase();
  // 權值占比圖的「其他族群」是好幾類一起看，中間用 | 隔開
  const [dim, names] = tag ? tag.split(/:(.*)/s) : [];
  const wanted = names?.split('|');
  return {
    only: (s) => !only || s.candidate,
    setup: (s) => !setup || s.setup === setup,
    tag: (s) => !tag || s[dim].split('、').some((name) => wanted.includes(name)),
    word: (s) => !word || `${s.symbol} ${s.name} ${s.en} ${s.abbr} ${nickname(s)}`.toLowerCase().includes(word),
    rules: (s) => passes(s, rules, more),
  };
});
// skip 是不套用的那一項。選單裡每個選項的檔數，要先套用其他的篩選才數得對
const matching = (skip) => createSelector([selectPool, selectTests], (pool, tests) => pool.filter((s) => Object.entries(tests).every(([key, test]) => key === skip || test(s))));
const selectAnySetup = matching('setup');
const selectAnyTag = matching('tag');
const LIST_ROWS = 20; // 一頁幾檔
const inOrder = (list, sort) => {
  // 上櫃股的權值是占上櫃市場的比重，不能和上市股一起排
  const rank = (s) => (sort === 'weight' && s.board === 'tpex' ? null : s[sort]) ?? -Infinity;
  return [...list].sort((a, b) => rank(b) - rank(a) || b.score - a.score || (b.rs60 ?? 0) - (a.rs60 ?? 0));
};
const selectList = createSelector([matching(), (s) => s.ui.sort], inOrder);
const tally = (list, namesOf) => {
  const counts = new Map();
  for (const s of list) for (const name of namesOf(s)) counts.set(name, (counts.get(name) || 0) + 1);
  return counts;
};
// 自選股可以打開其他市場的個股，所以從全部標的裡找
const selectPicked = createSelector([(s) => s.radar.stocks, (s) => s.ui.picked], (stocks, key) => stocks.find((s) => s.key === key) || null);
const selectWatched = createSelector([(s) => s.watch.list], (list) => new Set(list.map(idOf)));
// 上一檔、下一檔的順序和打開它的那一頁相同：自選股的順序、族群權值的權值大小，或波段選股目前的清單。打開的那檔不在裡面時（例如從搜尋打開），改用同一個市場的全部個股，依分數排
const selectQueue = createSelector([selectPicked, selectPool, selectList, (s) => s.ui.tab, (s) => s.ui.only, (s) => s.watch.list, (s) => s.radar.stocks], (picked, pool, list, tab, only, watched, stocks) => {
  if (!picked) return null;
  const from = (label, all) => {
    const at = all.findIndex((s) => s.key === picked.key);
    return at < 0 ? null : { label, list: all, at };
  };
  const known = new Map(stocks.map((s) => [s.key, s]));
  const mine = () => Object.keys(MARKETS).flatMap((market) => watched.filter((w) => w.market === market).flatMap((w) => known.get(idOf(w)) ?? []));
  return (tab === 'watch' && from('自選股', mine())) || (tab === 'groups' && from('依權值', inOrder(pool, 'weight'))) || from(only ? '候選' : '清單', list)
    || from(`${MARKETS[picked.market]}全部`, inOrder(stocks.filter((s) => s.market === picked.market), 'score'));
});
const selectFollowed = createSelector([(s) => s.watch.list, (s) => s.radar.stocks, selectCloses, (s) => s.live.prices], follow);
// 只看收盤，不看現價
const selectSettled = createSelector([(s) => s.watch.list, (s) => s.radar.stocks, selectCloses], (list, stocks, closes) => follow(list, stocks, closes, {}));
const selectBans = (s) => (s.radar.disposal.listed == null ? null : s.radar.disposal.stocks);
const NEWS_ORDER = ['stop', 'ban', 'goal', 'setup'];
const selectNews = createSelector([selectSettled, (s) => s.seen, selectBans], (rows, seen, bans) => {
  const rank = (w) => Math.min(...w.what.map((x) => NEWS_ORDER.indexOf(x.what)));
  return watchNews(rows, seen, bans).sort((a, b) => rank(a) - rank(b));
});
// 現在要用到明細的個股，只有熱門股以外的要另外下載：打開中的、比較的對象、上一檔與下一檔、圖牆的這一頁，還有自選股（要用日線看加入後有沒有分割）
const selectWide = createSelector([(s) => s.radar.stocks], (stocks) => new Set(stocks.filter((s) => s.wide).map((s) => s.key)));
const selectWanted = createSelector([selectWide, selectUi, (s) => s.view.wall, (s) => s.watch.list, selectQueue, selectList], (wide, { tab, page, open, full, picked, versus }, wall, watched, queue, list) => {
  const near = [-1, 1].map((step) => queue?.list[queue.at + step]?.key);
  const opened = open || full ? [picked, ...(full ? versus.slots : []), ...near] : [];
  const tiles = wall && tab === 'radar' && !full ? list.slice((page - 1) * LIST_ROWS, page * LIST_ROWS).map((s) => s.key) : [];
  return [...new Set([...opened, ...tiles, ...watched.map(idOf)])].filter((key) => wide.has(key)).join(',');
});
// 沒有變化的先記下來，all 是按了「知道了」
const keepSeen = (all) => (dispatch, getState) => {
  const state = getState();
  const seen = settleSeen(selectSettled(state), state.seen, selectBans(state), all);
  if (JSON.stringify(seen) === JSON.stringify(state.seen)) return;
  writeStored(SEEN_KEY, JSON.stringify(seen));
  dispatch(setSeen(seen));
};
// 今天的變化裡，目前所選市場或指數的部分
const selectChanges = createSelector([(s) => s.radar.changes, selectPool], (changes, pool) => {
  const mine = new Map(pool.map((s) => [s.key, s]));
  return changes.filter((x) => mine.has(x.key)).map((x) => ({ ...x, stock: mine.get(x.key) }));
});
// 頁首的近 60 日，天數和清單相同
const selectTrends = createSelector([(s) => s.radar.closes, (s) => s.radar.benches], (closes, benches) =>
  Object.fromEntries(Object.entries(benches).map(([market, key]) => [market, { line: closes[key].c.slice(-SPARK_BARS - 1), chg: change(closes[key].c, SPARK_BARS) }])));
// 畫面用得到現價的幣：頁首的比特幣、加密貨幣清單、自選股與打開中的個股
const selectCoins = createSelector([(s) => s.radar.stocks, selectPool, (s) => s.watch.list, (s) => (s.ui.open || s.ui.full ? s.ui.picked : null)], (stocks, pool, list, picked) =>
  [...new Set(['BTC', ...[...pool, ...list, ...stocks.filter((s) => s.key === picked)].filter((s) => s.market === 'crypto').map((s) => s.symbol)])].join(','));

/* ========== 畫面：共用 ========== */
const useMedia = (query) => {
  const media = useMemo(() => window.matchMedia(query), [query]);
  return useSyncExternalStore((notify) => { media.addEventListener('change', notify); return () => media.removeEventListener('change', notify); }, () => media.matches);
};

const STILL = '(prefers-reduced-motion: reduce)'; // 系統設定成減少動態效果

// 線條圖示，顏色跟著旁邊的文字。意思都寫在文字裡，所以不唸出來
const ICONS = {
  search: 'M7 12.2A5.2 5.2 0 1 0 7 1.8a5.2 5.2 0 0 0 0 10.4ZM10.8 10.8 14 14',
  tune: 'M2 4.5h6.2M11.8 4.5H14M2 11.5h2.2M7.8 11.5H14M11.8 4.5a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0ZM7.8 11.5a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0Z',
  down: 'm3.5 6 4.5 4.5L12.5 6',
  back: 'M10 3.5 5.5 8l4.5 4.5',
  next: 'M6 3.5 10.5 8 6 12.5',
  close: 'm4.5 4.5 7 7M11.5 4.5l-7 7',
  plus: 'M8 3v10M3 8h10',
  check: 'm3 8.5 3.4 3.5L13 4.6',
  copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
  out: 'M9.5 2.5h4v4M13.5 2.5 8 8M11.5 9.3v4.2h-9v-9h4.2',
  expand: 'M9.5 2.5h4v4M13.5 2.5 9.3 6.7M6.5 13.5h-4v-4M2.5 13.5l4.2-4.2',
  list: 'M2.5 3.5h11v10h-11zM2.5 6.6h11M5.5 2v2.8M10.5 2v2.8M5.5 9.1h5M5.5 11.2h3',
  rewind: 'M2.6 2.8v3.4H6M2.8 6.2A5.6 5.6 0 1 1 2.5 9.2M8 5.2v3.1l2.1 1.3',
  rows: 'M2.5 4h11M2.5 8h11M2.5 12h11',
  grid: 'M2.5 2.5H7V7H2.5zM9 2.5h4.5V7H9zM2.5 9H7v4.5H2.5zM9 9h4.5v4.5H9z',
  help: 'M8 13.8A5.8 5.8 0 1 0 8 2.2a5.8 5.8 0 0 0 0 11.6ZM6.3 6.4a1.7 1.7 0 1 1 2.5 1.5c-.5.3-.8.6-.8 1.2M8 11.2v.1',
};
const Icon = ({ name }) => <svg className={`icon i-${name}`} viewBox="0 0 16 16" aria-hidden="true"><path d={ICONS[name]} /></svg>;
const Move = ({ value, digits, unit, label }) => <span className={tone(value)}>{label && <span className="sr">{label} </span>}{signed(value, digits, unit)}</span>;
const Setup = ({ name }) => <Tag color={SETUP_COLORS[name]} style={{ color: 'inherit' }}>{name}</Tag>;
// 個股標題旁的型態，按了看這個型態怎麼判斷
function SetupAsk({ stock: s }) {
  const dispatch = useDispatch();
  return <button type="button" className="ask" title="看這個型態怎麼判斷" onClick={() => dispatch(openGuide({ setup: s.setup, market: s.market }))}><Setup name={s.setup} /><Icon name="help" /></button>;
}

// 收盤和均線的相對位置
const placeOf = (on20, on60) => {
  if (on20) return on60 ? '月線、季線之上' : '月線上、季線下';
  return on60 ? '月線下、季線上' : '月線、季線之下';
};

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

// 走勢圖上指到哪一天。滑鼠、觸控和左右鍵都可以，離開後回到最新一天。K 棒各占一格（cells），折線則從最左邊畫到最右邊
function useCursor(count, cells = false) {
  const [hover, setHover] = useState(null);
  const clamp = (i) => Math.min(count - 1, Math.max(0, i));
  const at = clamp(hover ?? count - 1);
  const onMove = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const part = (e.clientX - box.left) / box.width;
    setHover(clamp(cells ? Math.floor(part * count) : Math.round(part * (count - 1))));
  };
  const onKey = (e) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: count - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    setHover(clamp(to));
  };
  return { at, active: hover != null, events: { onPointerMove: onMove, onPointerDown: onMove, onPointerLeave: () => setHover(null), onKeyDown: onKey, onBlur: () => setHover(null) } };
}

/* ========== 畫面：K 線圖 ========== */
const averageName = (n, span) => (span === WEEKLY ? `${n} 週線` : { 20: '月線', 60: '季線' }[n] || `${n} 日線`);
const averageColor = (n) => `var(--line-ma${n})`;
const averagePaths = (k, lengths, x, y) => lengths.map((n) => ({ n, d: linePath(k.ma[n], x, y) })).reverse(); // 天數少的最後畫，疊在最上面
const Averages = ({ lines }) => lines.map(({ n, d }) => <path key={n} className="average" d={d} style={{ stroke: averageColor(n) }} />);
const SIGN_COLORS = ['--line-close', '--line-ma20'];
const signText = (pane, v) => (v == null ? '—' : v.toLocaleString('zh-TW', pane.columns ? { maximumSignificantDigits: 4 } : { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace('-', '−'));
const VOLUMES = { tw: ['張', 1], us: ['股', 1], crypto: ['美元', 1000] }; // 單位，以及資料裡的 1 是多少
const CHIP_SPANS = ['month', 'quarter']; // 還沒下載一年份的紀錄時，法人買賣超只有近 20 天，期間再長就擠成一小段
const shorten = new Intl.NumberFormat('zh-TW', { notation: 'compact', maximumFractionDigits: 1 });
const compact = (v) => (Math.abs(v) < 1e4 ? num(v, 0) : shorten.format(v)).replace('-', '−');
const cellPath = (x, w, from, to) => `M${(x - w / 2).toFixed(2)},${from.toFixed(2)}h${w.toFixed(2)}V${to.toFixed(2)}h${(-w).toFixed(2)}z`;
// K 棒與成交量，漲的和跌的各一組路徑。每根占一格，x 是那一格的中間，w 是 K 棒的寬度，most 是最大的成交量
function candlePaths(k, y) {
  const count = k.d.length;
  const x = (i) => (100 * (i + 0.5)) / count;
  const w = 66 / count;
  const most = Math.max(...k.v) || 1;
  const sides = { up: { wick: '', body: '', volume: '' }, down: { wick: '', body: '', volume: '' } };
  k.d.forEach((_, i) => {
    const side = sides[k.c[i] >= k.o[i] ? 'up' : 'down'];
    const top = y(Math.max(k.o[i], k.c[i]));
    side.wick += `M${x(i).toFixed(2)},${y(k.h[i]).toFixed(2)}V${y(k.l[i]).toFixed(2)}`;
    side.body += cellPath(x(i), w, top, Math.max(top + 0.4, y(Math.min(k.o[i], k.c[i]))));
    side.volume += cellPath(x(i), w, 100 - (100 * k.v[i]) / most, 100);
  });
  return { x, w, most, sides };
}
const Candles = ({ sides }) => Object.entries(sides).map(([side, d]) => <g key={side} className={side}><path className="wick" d={d.wick} /><path className="cell" d={d.body} /></g>);
const Volumes = ({ sides }) => <Canvas>{Object.entries(sides).map(([side, d]) => <path key={side} className={`cell soft ${side}`} d={d.volume} />)}</Canvas>;
const Canvas = ({ children }) => <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{children}</svg>;
// weekly 是多一個週線可以選。個股比較沒有週線，選了週線的話比較一年
const SpanPicker = ({ label, weekly }) => {
  const dispatch = useDispatch();
  const { span } = useSelector(selectUi);
  const options = Object.entries(SPANS).map(([value, [text]]) => ({ value, label: text }));
  return <Segmented aria-label={label} value={span === WEEKLY && !weekly ? 'year' : span} onChange={(v) => dispatch(setSpan(v))} options={weekly ? [...options, { value: WEEKLY, label: '週 K' }] : options} />;
};
const flipped = (all, on, key) => all.filter((x) => on.includes(x) !== (x === key));
// 均線的圖例，也是開關：顏色、名稱，以及指到那天的數值
function AveragePicker({ span, ma, at }) {
  const dispatch = useDispatch();
  const shown = useSelector((s) => s.view.averages);
  return (
    <div className="k-lines" role="group" aria-label="K 線圖上的均線">
      {averagesIn(span).map((n) => {
        const on = shown.includes(n);
        return <button key={n} type="button" className="pill" aria-pressed={on} title={`${n} ${span === WEEKLY ? '週' : '日'}均線，按一下${on ? '收起' : '畫出來'}`} onClick={() => dispatch(keepView({ averages: flipped(AVERAGES, shown, n) }))}><i style={{ background: averageColor(n) }} /><span>{averageName(n, span)}</span> <b>{price(ma[n][at])}</b></button>;
      })}
    </div>
  );
}
// 要在 K 線圖下面加哪些指標，可以一起開
function SignPicker() {
  const dispatch = useDispatch();
  const signs = useSelector((s) => s.view.signs);
  const flip = (key) => dispatch(keepView({ signs: flipped(Object.keys(SIGNS), signs, key) }));
  return <div className="k-signs" role="group" aria-label="K 線圖下面加上指標">{Object.entries(SIGNS).map(([key, { name }]) => <button key={key} type="button" className="pill" aria-pressed={signs.includes(key)} title={signs.includes(key) ? `收起 ${name}` : `在下面加上 ${name}`} onClick={() => flip(key)}>{name}</button>)}</div>;
}
// 一格指標。柱是正的紅、負的綠，線的名稱與指到那天的數值由標題顯示
function SignPlot({ pane, x, w }) {
  const y = (v) => (100 * (pane.hi - v)) / (pane.hi - pane.lo);
  const columns = { up: '', down: '' };
  (pane.columns || []).forEach((v, i) => { if (v) columns[v > 0 ? 'up' : 'down'] += cellPath(x(i), w, y(v), y(0)); });
  return (
    <div className="plot">
      <Canvas>
        {pane.marks.map((v) => <line key={v} className={v ? 'grid mark' : 'grid zero'} x1="0" x2="100" y1={y(v)} y2={y(v)} />)}
        {Object.entries(columns).map(([side, d]) => d && <path key={side} className={`cell soft ${side}`} d={d} />)}
        {pane.lines.map((line, i) => <path key={line.name} d={linePath(line.values, x, y)} style={{ stroke: `var(${SIGN_COLORS[i]})` }} />).reverse()}
      </Canvas>
    </div>
  );
}

// 熱門股以外的日線、籌碼與基本面，打開才下載。還沒到的時候說明在下載，失敗了可以再試
function Waiting({ stock: s, what }) {
  const dispatch = useDispatch();
  const { status, error } = useSelector((x) => x.deep[s.key]) || {};
  if (status === 'none') return <p className="muted small">還沒有這一檔的{what}，下一次每日更新後會出現。</p>;
  if (status === 'failed') return <p className="muted small" role="status">{what}沒有下載成功：{error}。<button type="button" className="link" onClick={() => dispatch(loadStocks([s.key]))}>再試一次</button></p>;
  return <p className="muted small" role="status">{what}下載中…</p>;
}

// 一年份的籌碼要另外下載，約半 MB
function MoreChips({ shown }) {
  const dispatch = useDispatch();
  const { status, error } = useSelector((s) => s.past);
  if (status === 'ready') return null; // 紀錄裡沒有這一檔
  return (
    <p className="muted small" role="status">
      {status === 'failed' ? `${error}。` : shown ? '法人買賣超目前只有最近 20 天。' : '這個期間的法人買賣超要另外下載，才會畫在下面。'}
      {status === 'loading' ? '下載中…' : <button type="button" className="link" onClick={() => dispatch(loadPast())}>{status === 'failed' ? '再試一次' : '載入一年的紀錄'}</button>}
    </p>
  );
}

// 主圖是 K 棒、均線與停損目標，下面是成交量，台股再加法人買賣超，最後是自己加的指標。單位不同，所以各畫一格，時間對齊
function CandleChart({ stock, extra }) {
  const bars = useSelector((x) => barsOf(x, stock.key));
  return bars ? <CandleFigure stock={stock} bars={bars} extra={extra} /> : <div className="k-wait"><Waiting stock={stock} what="日線" /></div>;
}
function CandleFigure({ stock: s, bars, extra }) {
  const { span } = useSelector(selectUi);
  const { signs, averages } = useSelector((x) => x.view);
  const weekly = span === WEEKLY;
  const held = useSelector((x) => (s.market === 'tw' ? heldOf(x, s) : undefined));
  const past = useSelector((x) => (s.market === 'tw' ? x.past.stocks[s.symbol] : undefined));
  const dates = useDates(s);
  const k = useMemo(() => chartOf(bars, span, s.market), [bars, span, s.market]);
  const nets = useMemo(() => {
    if (!held?.chip || (!past?.chip && !CHIP_SPANS.includes(span))) return null;
    const rows = new Map([...(past ? chipsOf(past, bars) : []), ...chipsOf(held, bars)].map((r) => [r.date, r]));
    const list = weekly ? weekNets(k, [...rows.values()]) : k.d.map((d) => (rows.get(d)?.total == null ? null : rows.get(d)));
    return list.some(Boolean) ? list : null;
  }, [held, past, bars, k, span, weekly]);
  const count = k.d.length;
  const { at, active, events } = useCursor(count, true);
  const x = (i) => (100 * (i + 0.5)) / count;
  const panes = useMemo(() => signs.map((key) => signOf(weekly ? weeklyOf(bars) : bars, key, count)), [signs, weekly, bars, count]);
  const levels = useMemo(() => [['目標參考', s.target], ['停損參考', s.stop]].filter(([, v]) => v > 0), [s]);
  const art = useMemo(() => {
    const drawn = averagesIn(span).filter((n) => averages.includes(n)); // 收起來的均線不影響圖的上下限
    const { lo, hi, y } = scaleOf([...k.h, ...k.l, ...drawn.flatMap((n) => k.ma[n]), ...levels.map(([, v]) => v)], count);
    const { x: mid, w, most, sides } = candlePaths(k, y);
    const totals = (nets || []).map((r) => r?.total ?? 0);
    const net = { hi: Math.max(0, ...totals), lo: Math.min(0, ...totals), up: '', down: '' };
    const level = (v) => (100 * (net.hi - v)) / (net.hi - net.lo || 1);
    totals.forEach((v, i) => { if (v) net[v > 0 ? 'up' : 'down'] += cellPath(mid(i), w, level(v), level(0)); });
    return { y, w, most, sides, net: { ...net, zero: level(0) }, ticks: ticksOf(lo, hi, 7), lines: averagePaths(k, drawn, mid, y), times: dateTicks(k.d) };
  }, [k, nets, levels, count, span, averages]);
  const [unit, scale] = VOLUMES[s.market];
  const volume = (v) => (s.market === 'tw' ? num(v, 0) : compact(v * scale));
  const net = nets?.[at];
  const gaps = (dates?.past || []).map((p) => ({ ...p, i: k.d.findIndex((d) => d >= p.day) })).filter((p) => p.i > 0);
  const facts = [
    ['開盤', price(k.o[at])], ['最高', price(k.h[at])], ['最低', price(k.l[at])], [`成交量（${unit}）`, volume(k.v[at])],
    ...(nets ? [['外資', 'foreign'], ['投信', 'trust'], ['自營商', 'dealer']].map(([label, key]) => [label, net ? <Move value={net[key]} digits={0} unit="" /> : '—']) : []),
  ];
  const spoken = `${weekly ? `${fullDay(k.from[at])} 到 ${day(k.d[at])} 這週` : fullDay(k.d[at])}，開 ${price(k.o[at])}、高 ${price(k.h[at])}、低 ${price(k.l[at])}、收 ${price(k.c[at])}，成交量 ${volume(k.v[at])} ${unit}${net ? `，法人 ${signed(net.total, 0, ' 張')}` : ''}${panes.map((p) => `，${p.title}${p.lines.map((line) => ` ${line.name} ${signText(p, line.values[at])}`).join('')}`).join('')}`;
  const texts = [...art.ticks.map(price), compact(art.most * scale), ...(nets ? [art.net.hi, art.net.lo].map(compact) : [])];
  const known = nets ? nets.filter(Boolean).length : 0;
  return (
    <figure className="chart candles">
      <div className="k-top">
        <SpanPicker label="K 線圖的期間" weekly />
        <div className="k-now"><b>{fullDay(k.d[at])}</b><span>收盤 <b>{price(k.c[at])}</b></span><span>{weekly && '一週 '}<Move value={k.chg[at]} /></span></div>
        <SignPicker />
        {extra}
      </div>
      <figcaption>
        {facts.map(([label, value]) => <span key={label}><small>{label}</small>{value}</span>)}
      </figcaption>
      <AveragePicker span={span} ma={k.ma} at={at} />
      <div className="k-body" style={{ '--rows': (nets ? 2 : 1) + panes.length }}>
        <div className="k-plots" role="slider" tabIndex={0} aria-label={`K 線圖，用左右鍵看每${weekly ? '週' : '天'}的數值`} aria-valuemin={0} aria-valuemax={count - 1} aria-valuenow={at} aria-valuetext={spoken} {...events}>
          <div className="plot">
            <Canvas>
              {art.ticks.map((v) => <line key={v} className="grid" x1="0" x2="100" y1={art.y(v)} y2={art.y(v)} />)}
              <Candles sides={art.sides} />
              <Averages lines={art.lines} />
              {levels.map(([label, v]) => <line key={label} className="level" x1="0" x2="100" y1={art.y(v)} y2={art.y(v)} />)}
            </Canvas>
            {levels.map(([label, v]) => <span key={label} className="k-level" style={{ top: `${art.y(v)}%` }}>{label} {price(v)}</span>)}
            {gaps.map((p) => <span key={p.day} className="k-gap" style={{ left: `${x(p.i)}%` }} title={`${fullDay(p.day)} ${dividendName(p)}${cashOf(p, s.market)}`}>{p.type || '息'}</span>)}
          </div>
          <small>成交量（{unit}）</small>
          <div className="plot"><Volumes sides={art.sides} /></div>
          {nets && (
            <>
              <small>三大法人買賣超（張{known < count && `，只有最近 ${known} ${weekly ? '週' : '天'}`}）</small>
              <div className="plot"><Canvas><line className="grid zero" x1="0" x2="100" y1={art.net.zero} y2={art.net.zero} /><path className="cell up" d={art.net.up} /><path className="cell down" d={art.net.down} /></Canvas></div>
            </>
          )}
          {panes.map((p) => (
            <Fragment key={p.key}>
              <small>{p.title}{p.lines.map((line, i) => <span key={line.name}><i style={{ background: `var(${SIGN_COLORS[i]})` }} />{line.name} {signText(p, line.values[at])}</span>)}{p.columns && <span>柱狀 {signText(p, p.columns[at])}</span>}</small>
              <SignPlot pane={p} x={x} w={art.w} />
            </Fragment>
          ))}
          {active && <span className="cursor" style={{ left: `${x(at)}%` }} />}
        </div>
        <div className="k-axes" aria-hidden="true">
          <div>{art.ticks.map((v) => <span key={v} style={{ top: `${art.y(v)}%` }}>{price(v)}</span>)}<b>{texts.reduce((a, b) => (b.length > a.length ? b : a))}</b></div>
          <i /><div><span style={{ top: 0 }}>{compact(art.most * scale)}</span></div>
          {nets && <><i /><div>{[art.net.hi, art.net.lo].map((v) => v !== 0 && <span key={v} style={{ top: v > 0 ? 0 : '100%' }}>{compact(v)}</span>)}</div></>}
          {panes.map((p) => <Fragment key={p.key}><i /><div>{p.marks.map((v) => <span key={v} style={{ top: `${(100 * (p.hi - v)) / (p.hi - p.lo)}%` }}>{v}</span>)}</div></Fragment>)}
        </div>
        <div className="k-times" aria-hidden="true">{art.times.filter(({ i }) => x(i) > 3).map(({ i, text }) => <span key={i} style={{ left: `${x(i)}%` }}>{text}</span>)}</div>
      </div>
      {held?.chip && !past && known < count && (s.wide ? <p className="muted small">熱門股以外的法人買賣超只有最近 20 天{nets ? '' : '，期間選 3 個月以內會畫在下面'}。</p> : <MoreChips shown={nets != null} />)}
    </figure>
  );
}

/* ========== 畫面：個股比較 ========== */
// 顏色跟著位置走，移除其中一檔時其他的不會變色
const VS_COLORS = ['var(--vs-1)', 'var(--vs-2)', 'var(--vs-3)', 'var(--vs-4)'];
const shortName = (x) => (x.index || x.market === 'tw' ? x.name : x.symbol);
const ticksOf = (lo, hi, count = 5) => {
  const rough = (hi - lo) / count;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = unit * [1, 2, 5, 10].find((m) => m * unit >= rough);
  const first = Math.ceil(lo / step);
  return Array.from({ length: Math.floor(hi / step) - first + 1 }, (_, i) => (first + i) * step);
};
// 線尾的名稱太近時往上下推開，單位是圖高的百分比
const spreadOut = (tops, gap) => {
  const order = tops.map((top, i) => ({ top, i })).sort((a, b) => a.top - b.top);
  order.forEach((x, k) => { if (k) x.top = Math.max(x.top, order[k - 1].top + gap); });
  order.reduceRight((limit, x) => { x.top = Math.min(x.top, limit); return x.top - gap; }, 100);
  return order.sort((a, b) => a.i - b.i).map((x) => x.top);
};

function VersusChart({ items, span, onRemove }) {
  const market = items[0].market;
  const { d, lines, late } = useMemo(() => versusOf(items.map((x) => x.bars), spanBars(span, market)), [items, span, market]);
  const { at, active, events } = useCursor(d.length);
  const { lo, hi, x, y } = useMemo(() => scaleOf(lines.flat(), d.length), [lines, d]);
  const ticks = ticksOf(lo, hi);
  const digits = hi - lo < 4 ? 1 : 0;
  const tails = spreadOut(lines.map((line) => y(last(line))), 6.5);
  const values = items.map((item, i) => `${shortName(item)} ${signed(lines[i][at], 1)}`).join('、');
  return (
    <figure className="chart">
      <figcaption>
        <b>{day(d[0])} 到 {day(d[at])}</b>
        {items.map((item, i) => (
          <span key={item.key} className="vs-name"><i className={item.index ? 'dashed' : ''} style={{ color: item.color }} />{shortName(item)} <Move value={lines[i][at]} digits={1} />
            {i > 0 && <button type="button" aria-label={`不要比較 ${item.name}`} title={`不要比較 ${item.name}`} onClick={() => onRemove(item)}><Icon name="close" /></button>}</span>
        ))}
      </figcaption>
      <div className="vs-body">
        <div className="vs-axis" aria-hidden="true">{ticks.map((v) => <span key={v} style={{ top: `${y(v)}%` }}>{v ? signed(v, digits) : '0%'}</span>)}</div>
        <div className="plot" role="slider" tabIndex={0} aria-label="漲跌幅比較圖，用左右鍵看每天的數值" aria-valuemin={0} aria-valuemax={d.length - 1} aria-valuenow={at} aria-valuetext={`${day(d[at])}，${values}`} {...events}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {ticks.map((v) => <line key={v} className={v ? 'grid' : 'grid zero'} x1="0" x2="100" y1={y(v)} y2={y(v)} />)}
            {items.map((item, i) => <path key={item.key} className={item.index ? 'dashed' : ''} d={linePath(lines[i], x, y)} style={{ stroke: item.color }} />).reverse()}
          </svg>
          {active && <span className="cursor" style={{ left: `${x(at)}%` }} />}
        </div>
        <div className="vs-tails" aria-hidden="true">{items.map((item, i) => <span key={item.key} style={{ top: `${tails[i]}%` }}><i style={{ background: item.color }} /><span>{shortName(item)}</span></span>)}</div>
      </div>
      <Flex justify="space-between" className="muted small vs-dates"><span>{fullDay(d[0])}</span><span>{fullDay(last(d))}</span></Flex>
      {late != null && <p className="muted small">{items[late].name}的資料從 {fullDay(d[0])} 才開始，所以從這天比起。</p>}
    </figure>
  );
}

function VersusTable({ items, span }) {
  const { market, bars } = items[0];
  const rows = [
    ['收盤', (x) => price(last(x.bars.c))],
    ...Object.entries(SPANS).map(([key, [label]]) => [label, (x) => { const v = gainOver(bars.d, x.bars, spanBars(key, market)); return v == null ? '—' : <Move value={v} digits={1} />; }, key === span]),
    ['分數', (x) => (x.stock ? <b>{x.stock.score}</b> : '—')],
    ['型態', (x) => (x.stock ? <Setup name={x.stock.setup} /> : '—')],
    ['RSI 14', (x) => (x.stock ? num(x.stock.rsi, 1) : '—')],
    ['平均每日波幅', (x) => (x.stock ? `${num(x.stock.atrp, 1)}%` : '—')],
  ];
  return (
    <div className="vs-table">
      <table>
        <thead><tr><td />{items.map((x, i) => <th key={x.key} scope="col"><i className={x.index ? 'dashed' : ''} style={{ color: x.color }} />{i > 0 && x.stock ? <a href={pageLink(x)} title={`看 ${x.name} 的整頁`}>{shortName(x)}</a> : shortName(x)}{!x.index && <small className="muted">{x.market === 'tw' ? x.symbol : x.name}</small>}</th>)}</tr></thead>
        <tbody>{rows.map(([label, cell, on]) => <tr key={label} className={on ? 'on' : ''}><th scope="row">{label}</th>{items.map((x) => <td key={x.key}>{cell(x)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

// 整頁的走勢圖。沒有比較時是股價與均線，加入對象後換成漲跌幅
function PageChart({ stock: s }) {
  const dispatch = useDispatch();
  const { versus, span } = useSelector(selectUi);
  const stocks = useSelector((x) => x.radar.stocks);
  const closes = useSelector(selectCloses);
  const [adding, setAdding] = useState(false);
  const bench = BENCHES[s.market];
  const slots = useMemo(() => versus.slots.map((key) => (key && stocks.some((x) => x.key === key) ? key : null)), [versus, stocks]);
  const items = useMemo(() => {
    const rivals = slots.map((key, i) => key && { ...stocks.find((x) => x.key === key), color: VS_COLORS[i + 1] });
    const index = versus.bench && bench && { key: idOf({ market: s.market, symbol: bench.symbol }), market: s.market, symbol: bench.symbol, name: bench.name, index: true, color: 'var(--muted)' };
    return [{ ...s, color: VS_COLORS[0] }, ...rivals, index].filter((x) => x && closes[x.key]?.d.length)
      .map((x) => ({ key: x.key, market: x.market, symbol: x.symbol, name: x.name, color: x.color, index: x.index, stock: x.index ? null : x, bars: closes[x.key] }));
  }, [s, slots, versus.bench, bench, stocks, closes]);
  // 最接近的那一類排最前面，再來是同族群，通常就是想比的對象
  const options = useMemo(() => {
    const { nearest } = peersOf(s, stocks);
    const near = (nearest?.list || []).filter((x) => !slots.includes(x.key));
    const rest = stocks.filter((x) => x.market === s.market && x.key !== s.key && !slots.includes(x.key) && !near.includes(x));
    const group = (label, list) => ({ label, options: list.map((x) => ({ value: x.key, label: `${x.name} ${x.symbol}`, words: `${x.symbol} ${x.name} ${x.en} ${x.abbr}` })) });
    return [group(nearest?.name, near), group(s.sector, rest.filter((x) => x.sector === s.sector)), group('其他', rest.filter((x) => x.sector !== s.sector))].filter((g) => g.options.length);
  }, [s, slots, stocks]);
  const change = (next) => dispatch(compareWith(s, { slots, bench: versus.bench, ...next }));
  const add = (key) => { const free = slots.indexOf(null); change({ slots: slots.map((x, i) => (i === free ? key : x)) }); };
  const remove = (item) => change(item.index ? { bench: false } : { slots: slots.map((x) => (x === item.key ? null : x)) });
  const stop = () => { setAdding(false); change(ALONE); };
  const late = slots.filter((key) => key && !closes[key]).map((key) => stocks.find((x) => x.key === key)); // 對象的日線還在下載
  const comparing = closes[s.key] != null && items.length > 1;
  const period = span === WEEKLY ? 'year' : span;
  if (!comparing && !adding && !late.length) return <CandleChart stock={s} extra={<Button icon={<Icon name="plus" />} onClick={() => setAdding(true)}>比較</Button>} />;
  return (
    <>
      <Flex wrap gap={12} align="center">
        {!slots.includes(null) && <span className="muted small">最多比 {RIVALS + 1} 檔</span>}
        {slots.includes(null) && <Select autoFocus={adding && !comparing} defaultOpen={adding && !comparing} value={null} onChange={add} options={options} showSearch={{ optionFilterProp: 'words' }} prefix={<Icon name="plus" />} placeholder="輸入代號或名稱" aria-label="加入比較的個股" notFoundContent="找不到，只能和同一個市場的個股比" className="field" />}
        {bench && <Button aria-pressed={versus.bench} type={versus.bench ? 'primary' : 'default'} ghost={versus.bench} icon={<Icon name={versus.bench ? 'check' : 'plus'} />} onClick={() => change({ bench: !versus.bench })}>{bench.name}</Button>}
        {comparing && <SpanPicker label="比較的期間" />}
        <Button type="text" className="vs-stop" onClick={stop}>{comparing ? '結束比較' : '取消'}</Button>
      </Flex>
      {late.map((x) => <Waiting key={x.key} stock={x} what={`${x.name}的日線`} />)}
      {comparing ? (
        <>
          <VersusChart items={items} span={period} onRemove={remove} />
          <VersusTable items={items} span={period} />
          <p className="muted small">每一檔都從同一天的收盤當成 0% 開始，用每日收盤價計算。{s.market !== 'crypto' && '股價沒有把配發的現金股利加回去，配息多的股票比較長的期間會顯得弱一點。'}</p>
        </>
      ) : <CandleChart stock={s} />}
    </>
  );
}

/* ========== 畫面：自選股、處置股與現價的小元件 ========== */
function Star({ item }) {
  const dispatch = useDispatch();
  const on = useSelector(selectWatched).has(idOf(item));
  return <button type="button" className="star" aria-pressed={on} aria-label={`自選股 ${item.name}`} title={on ? '從自選股移除' : '加入自選股'} onClick={() => dispatch(toggleWatch(item))}>{on ? '★' : '☆'}</button>;
}

// 一句提示，旁邊可以放一個按鈕，看完可以關掉
const Note = ({ text, onClose, children }) => (
  <Flex align="center" gap={4} className="note">
    <span>{text}</span>
    {children}
    <Button type="text" size="small" aria-label="關閉提示" icon={<Icon name="close" />} onClick={onClose} />
  </Flex>
);

function WatchNote() {
  const dispatch = useDispatch();
  const { note, undo } = useSelector((s) => s.watch);
  const back = useRef(null);
  // 在自選股分頁移除一列後，原本的焦點跟著那一列消失，改放在「復原」
  useEffect(() => { if (undo && document.activeElement === document.body) back.current?.focus(); }, [undo]);
  return (
    <div role="status">
      {note && <Note text={note} onClose={() => dispatch(setWatch())}>{undo && <Button ref={back} type="link" size="small" onClick={() => dispatch(undoWatch())}>復原</Button>}</Note>}
    </div>
  );
}

const useBan = (stock) => useSelector((s) => (stock.market === 'tw' ? s.radar.disposal.stocks[stock.symbol] : null));
const banName = (ban) => (ban.active ? '處置中' : '即將處置');
const banDays = (ban) => `${day(ban.from)} 到 ${day(ban.to)}`;
function BanTag({ stock }) {
  const ban = useBan(stock);
  return ban ? <Tag color="orange" style={{ color: 'inherit' }} title={banDays(ban)}>{banName(ban)}</Tag> : null;
}
function BanNotice({ stock }) {
  const ban = useBan(stock);
  const listed = useSelector((s) => s.radar.disposal.listed);
  if (stock.market !== 'tw') return null;
  if (ban) return <Alert type="warning" showIcon title={`${banName(ban)}：${banDays(ban)}`} description={`處置期間${ban.every ? `約每 ${ban.every} 分鐘撮合一次，` : ''}下單可能要預收款券，進出會比平常慢。名單日期 ${day(listed)}。`} />;
  if (listed == null) return <p className="muted small">處置股名單沒有載入，進場前請自行到證交所或櫃買中心確認。</p>;
  if (daysBetween(listed, taipeiDay()) > 1) return <p className="muted small">處置股名單停在 {day(listed)}，可能漏掉之後公布的。</p>;
  return null;
}

// 一週內的除權息與財報，以及成交值或波動很小的個股，也標在名稱旁邊
const DIVIDENDS = { 息: '除息', 權: '除權', 權息: '除權息' };
const dividendName = (x) => DIVIDENDS[x.type] || '除息';
const useDates = (stock) => {
  const dates = useSelector((s) => s.radar.dates);
  return stock.market === 'crypto' ? null : datesOf(stock, dates);
};
// 成交值，單位是萬元，美股與加密貨幣是萬美元
const worthText = (v, market) => (v == null ? '—' : market === 'tw' ? hundredMillion(v * 1e4) : compact(v * 1e4).replace(/([萬億兆]?)$/, ' $1美元'));
const calmText = (s) => `平均每天只波動 ${num(s.atrp, 1)}%，停損與目標都離收盤很近，分數高也沒有多少空間。${s.market === 'us' ? '美股常見於已經宣布被收購的公司，價格會貼著收購價。' : ''}`;
// now 是這一檔現在的數字，自選股可能沒有
function Flags({ stock, now = stock }) {
  const dates = useDates(stock);
  const { next, result } = dates || {};
  return (
    <>
      <BanTag stock={stock} />
      {next?.left <= NEAR && <Tag color="blue" style={{ color: 'inherit' }} title="除權息日">{dividendName(next)} {day(next.day)}</Tag>}
      {result?.left <= NEAR && <Tag color="blue" style={{ color: 'inherit' }} title={result.estimate ? '預估日期' : '財報或法說會'}>財報 {day(result.day)}</Tag>}
      {now?.value < THIN[stock.market] && <Tag style={{ color: 'inherit' }} title={`近 20 日平均一天只成交 ${worthText(now.value, stock.market)}，可能買不到或賣不掉`}>量少</Tag>}
      {now?.atrp < CALM && <Tag style={{ color: 'inherit' }} title={calmText(now)}>波動小</Tag>}
    </>
  );
}
const cashOf = ({ cash }, market) => (cash ? ` ${Number(cash.toFixed(3))} ${UNITS[market]}` : '');
function DateNotice({ stock: s }) {
  const dates = useDates(s);
  const bars = useSelector((x) => barsOf(x, s.key));
  if (!dates) return null;
  const { next, result, past: [latest] } = dates;
  const gap = latest && bars ? dividendGap(bars, latest) : null;
  const notes = [];
  if (result?.left <= NEAR) notes.push(`${day(result.day)} 公布財報或開法說會${result.estimate ? '（預估日期）' : ''}，前後的波動通常比較大。`);
  if (next?.left <= NEAR) notes.push(`${day(next.day)} ${dividendName(next)}${cashOf(next, s.market)}，當天開盤的參考價會往下調整，那一段不是下跌。`);
  if (gap?.size >= 1 && gap.bars < 20) notes.push(`${day(latest.day)} ${dividendName(latest)}，價格因此少了約 ${num(gap.size, 1)}%。行情沒有還原現金股利，再過 ${20 - gap.bars} 個交易日月線才不受影響，這段期間的分數可能偏低。`);
  return notes.length > 0 && <Alert type="info" showIcon title={notes.map((text) => <div key={text}>{text}</div>)} />;
}

function LiveNote({ children }) {
  const { prices, at, failed } = useSelector((s) => s.live);
  if (Object.keys(prices).length) return <p className="muted small live-note">現價來自 Binance 現貨，更新於 {timeOnly.format(at)}，約每 15 秒一次。{children}</p>;
  return <p className="muted small live-note">{failed ? '現價沒有載入成功，會自動再試。' : '現價載入中…'}</p>;
}
function LivePrice({ symbol }) {
  const quote = useSelector((s) => s.live.prices[symbol]);
  return <span className="end live"><span className="lab">現價 </span><b>{price(quote?.price)}</b><small><span className="lab">24 小時 </span><Move value={quote?.chg} /></small></span>;
}
function LiveBar({ stock: s }) {
  const { prices, asked, at, failed } = useSelector((x) => x.live);
  const quote = prices[s.symbol];
  if (!quote) return <p className="muted small">{failed ? '現價沒有載入成功，會自動再試。下面都是收盤資料。' : asked.includes(s.symbol) ? '查不到這種幣的現價。' : '現價載入中…'}</p>;
  const off = (v) => signed(100 * (v / quote.price - 1), 1);
  return <p>現價 <b>{price(quote.price)}</b> 美元，24 小時 <Move value={quote.chg} />。到停損參考 {off(s.stop)}，到目標參考 {off(s.target)}。<span className="muted small">Binance {timeOnly.format(at)}</span></p>;
}

/* ========== 畫面：搜尋與滑鼠特效開關 ========== */
// 寬的螢幕放在分頁名稱的右邊，整頁時在最上面一排。放不下的時候，搜尋改成右下角的圓鈕，特效開關移到頁尾
const TIGHT = '(max-width:960px)';
// onDone 是圓鈕打開的那一種：一出現就可以打字，選好之後收起來
function Search({ onDone }) {
  const dispatch = useDispatch();
  const stocks = useSelector((s) => s.radar.stocks);
  const { market } = useSelector(selectUi);
  const [word, setWord] = useState('');
  const box = useRef(null);
  const every = useSelector(selectEveryGroup);
  // 有找到類股時，個股少列幾檔，兩種都看得到
  const options = useMemo(() => {
    const groups = findGroups(every, word, market).map((g) => ({ value: `group ${g.market} ${g.dim}:${g.name}`, label: g.name, group: g }));
    const list = findStocks(stocks, word, market, groups.length ? 6 : 12).map((s) => ({ value: s.key, label: s.name, stock: s }));
    return groups.length ? [{ label: '個股', options: list }, { label: '類股', options: groups }].filter((x) => x.options.length) : list;
  }, [stocks, every, word, market]);
  const choose = (key, { group }) => {
    setWord('');
    box.current?.blur();
    onDone?.();
    dispatch(group ? showPeers(group.market, `${group.dim}:${group.name}`) : lookUp(stocks.find((s) => s.key === key)));
  };
  return (
    <Select ref={box} className="find" value={null} onChange={choose} autoFocus={!!onDone} defaultOpen={!!onDone} showSearch={{ filterOption: false, onSearch: setWord }} suffixIcon={null} prefix={<Icon name="search" />}
      placeholder="搜尋個股或類股" aria-label="搜尋台股、美股與加密貨幣的個股或類股" notFoundContent={word.trim() ? '找不到。沒有列入的有：ETF、市值不到 10 億美元的美股，以及上市未滿 70 個交易日或停止交易的' : '輸入代號、名稱，或族群、題材，例如「散熱」'} popupMatchSelectWidth={onDone ? true : 320} listHeight={440} virtual={false}
      options={options}
      optionRender={({ data: { stock: s, group: g } }) => g ? <span className="found"><span><b>{g.name}</b><small className="muted">{MARKETS[g.market]}｜{DIMENSIONS[g.dim]}</small></span><span>{g.n} 檔</span></span> : <span className="found"><span><b>{s.name}</b> <span className="muted">{s.symbol} {nickname(s)}</span><small className="muted">{MARKETS[s.market]}｜{s.sector}</small></span><span>{price(s.close)}<small><Move label="漲跌" value={s.chg} /></small></span></span>} />
  );
}
function SearchButton() {
  const [state, setState] = useState('shut'); // open 是打開了；back 是按了關閉，焦點還給圓鈕
  if (state !== 'open') return <button type="button" className="find-button" autoFocus={state === 'back'} aria-label="搜尋個股" title="搜尋個股" onClick={() => setState('open')}><Icon name="search" /></button>;
  const close = () => setState('back');
  return (
    <div className="find-panel" role="search" onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
      <button type="button" className="find-shade" tabIndex={-1} aria-hidden="true" onClick={close} />
      <div><Search onDone={() => setState('shut')} /><Button icon={<Icon name="close" />} aria-label="關閉搜尋" onClick={close} /></div>
    </div>
  );
}
// 沒有滑鼠的裝置，或系統設定成減少動態效果時，本來就不會出現，所以也沒有開關
function LightSwitch() {
  const dispatch = useDispatch();
  const on = useSelector((s) => s.view.light);
  const mouse = useMedia('(any-hover:hover) and (any-pointer:fine)');
  const still = useMedia(STILL);
  return mouse && !still && <label className="light-switch">滑鼠特效<Switch size="small" checked={on} onChange={(light) => dispatch(keepView({ light }))} /></label>;
}
const Tools = () => <div className="tools"><Search /><LightSwitch /></div>;

// 換到上一檔或下一檔，中間寫現在是第幾檔
function Stepper() {
  const dispatch = useDispatch();
  const queue = useSelector(selectQueue);
  if (!queue || queue.list.length < 2) return null;
  const { label, list, at } = queue;
  const step = (to, name, icon) => {
    const s = list[to];
    const text = s ? `${name}：${s.name}` : `沒有${name}`;
    return <Button icon={<Icon name={icon} />} disabled={!s} aria-label={text} title={text} onClick={() => dispatch(stepTo(s))} />;
  };
  return (
    <span className="stepper" role="group" aria-label="換一檔看">
      {step(at - 1, '上一檔', 'back')}
      <span title={`依「${label}」的順序，第 ${at + 1} 檔，共 ${list.length} 檔`}><small className="muted">{label}</small><span>{at + 1} / {list.length}</span></span>
      {step(at + 1, '下一檔', 'next')}
    </span>
  );
}

/* ========== 畫面：頁首與大盤 ========== */
// 每個市場兩行：名稱與資料日期、數字與漲跌，寬的螢幕右邊再放近 60 日，手機的漲跌在第三行。放不下的部分自動不顯示。
// 加密貨幣整天都在交易，有現價就用現價
function Header() {
  const dispatch = useDispatch();
  const { market: chosen, full, picked } = useSelector(selectUi);
  const market = full ? picked.split(':')[0] : chosen;
  const regimes = useSelector(selectRegimes);
  const trends = useSelector(selectTrends);
  const waiting = useSelector((s) => !s.radar.loadedAt && s.radar.status !== 'failed');
  const bitcoin = useSelector((s) => s.live.prices.BTC);
  const phone = useMedia('(max-width:760px)');
  return (
    <header className="band">
      <div className="wrap">
        <h1>波段雷達</h1>
        <nav className="markets" aria-label="選擇市場">
          {Object.entries(MARKETS).map(([key, label]) => {
            const r = regimes[key];
            const trend = trends[key];
            const live = key === 'crypto' && r ? bitcoin : null;
            const chg = live ? live.chg : r?.chg;
            const now = live ? live.price : r?.close;
            const points = chg == null ? null : now - now / (1 + chg / 100);
            return (
              <button key={key} type="button" aria-pressed={market === key} title={live ? `${r.name}現價，漲跌是和 24 小時前比` : undefined} onClick={() => dispatch(switchMarket(key))}>
                <span>
                  <span>{label.slice(0, 2)}<span className="wide">{label.slice(2)}</span></span>
                  {r && <><span className="of wide">{r.name}</span><span className="of">{live ? '現價' : <>{day(r.date)}<span className="wide"> 收盤</span></>}</span></>}
                </span>
                <span className="quote">
                  <b>{live ? num(now, 0) : price(now)}</b>
                  {r ? <><Move value={chg} /><span className="points"><Move label="點數" value={points} digits={live || phone || Math.abs(points) >= 1000 ? 0 : 2} unit="" /></span></> : <span>{waiting ? '載入中' : '沒有資料'}</span>}
                </span>
                {trend && <span className="trend" title="近 60 個交易日的漲跌與走勢"><span>60 日 <Move value={trend.chg} digits={1} /></span><Sparkline values={trend.line} /></span>}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

// 看一個市場的全部，還是只看熱門的。美股旁邊另外有一排指數，選了就看那個指數的全部成分股，兩排合起來只會選一個
const SCOPES = {
  tw: { label: '台股的範圍', all: '全部台股', whole: '證交所與櫃買中心的全部普通股與存託憑證', hot: '成交值與市值最大的約 200 檔，每天重新選', days: '個交易日' },
  us: { label: '美股的範圍', all: '全部美股', whole: '在美國掛牌、市值 10 億美元以上的公司與存託憑證，加上 S&P 500 的全部成分股，不含 ETF', hot: 'S&P 500 權值最大的 110 檔、當天成交最熱絡的大型股，加上道瓊工業、那斯達克 100 與費城半導體的全部成分股', days: '個交易日' },
  crypto: { label: '加密貨幣的範圍', all: '全部幣種', whole: '市值前 500 名中，在 Binance 一天成交 50 萬美元以上的幣種，不含穩定幣與股票代幣', hot: '市值前 150 名中，一天成交 300 萬美元以上的，最多 40 種，每天重新選', days: '天' },
};
function Scope() {
  const dispatch = useDispatch();
  const { market, index } = useSelector(selectUi);
  const hot = useSelector(selectHot);
  const counts = useSelector((s) => s.radar.wide[market]);
  const regimes = useSelector(selectRegimes);
  const all = regimes[WHOLE[market]];
  if (!all && market !== 'us') return null;
  const words = SCOPES[market];
  const left = all ? counts.young + counts.stopped : 0;
  const option = (value, label, r, title) => ({ value, label: <span title={title}>{label}{r && <span className="n">{num(r.total, 0)}</span>}</span> });
  const choose = (v) => {
    if (index) dispatch(setIndex(''));
    dispatch(keepHot(v === 'hot'));
  };
  return (
    <div className="scope">
      <Segmented aria-label={words.label} value={index ? null : all && hot ? 'hot' : 'all'} onChange={choose} options={[
        option('all', words.all, all || regimes[market], !all ? words.hot : `${words.whole}${left ? `。上市未滿 ${WARM_UP} ${words.days}或停止交易的 ${left} ${market === 'crypto' ? '種' : '檔'}沒有分數，沒有列入` : ''}`),
        ...(all ? [option('hot', HOT[market], regimes[market], words.hot)] : []),
      ]} />
      {market === 'us' && <Segmented aria-label="只看一個指數的成分股" value={index || null} onChange={(v) => dispatch(setIndex(v))} options={Object.entries(INDEXES).map(([value, { name }]) => ({ value, label: name }))} />}
    </div>
  );
}
// 全部的那一份還沒有補齊，或這次沒有跟上最新一天時才顯示
function ScopeNote() {
  const { market } = useSelector(selectUi);
  const counts = useSelector((s) => s.radar.wide[market]);
  const regimes = useSelector(selectRegimes);
  const notes = regimes[WHOLE[market]] ? [counts.day < regimes[market].date && `${HOT[market]}以外停在 ${day(counts.day)}，還沒有更新。`, counts.waiting > 0 && `還有 ${num(counts.waiting, 0)} 檔${MARKETS[market]}分批下載中，之後每次更新會再補上一批。`].filter(Boolean) : [];
  return notes.length > 0 && <p className="muted small">{notes.join('')}</p>;
}

// 大盤概況排成一行。頁首已經有的指數不重複，只補上美股的個別指數，以及加密貨幣的日線收盤
function Regime({ children }) {
  const { market } = useSelector(selectUi);
  const regimes = useSelector(selectRegimes);
  const r = useSelector(selectRegime);
  const above = market !== 'crypto' && r?.name === regimes[market]?.name;
  const part = (v) => (v == null ? '—' : `${num(v, 0)}%`);
  const facts = r ? [
    ...(above ? [] : [[`${r.name} ${day(r.date)} 收盤`, <>{price(r.close)} <Move value={r.chg} /></>]]),
    ['大盤位置', placeOf(r.on20, r.on60)],
    ['個股站上月線', part(r.above20)],
    ['個股站上季線', part(r.above60)],
    ['波段候選', <>{r.picks}<span className="muted"> / {num(r.total, 0)} 檔</span></>],
  ] : [];
  return (
    <Card size="small" className="overview">
      <Scope />
      {r ? <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : <p className="muted">這個市場目前沒有資料。</p>}
      {children}
      <ScopeNote />
    </Card>
  );
}

/* ========== 畫面：自選股上次看過之後的變化 ========== */
const NEWS_TAGS = { stop: ['跌破停損', 'orange'], goal: ['到達目標', 'blue'] };
function NewsText({ item: { what, from, to } }) {
  if (what === 'setup') return <span>{from} → {to}</span>;
  const [label, color] = what === 'ban' ? [`處置到 ${day(to)}`, 'orange'] : NEWS_TAGS[what];
  return <Tag color={color} style={{ color: 'inherit' }}>{label}</Tag>;
}

const NEWS_FEW = 5;
// 沒有變化時整塊不顯示
function WatchNews() {
  const dispatch = useDispatch();
  const list = useSelector(selectNews);
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, NEWS_FEW);
  const seen = () => {
    setAll(false);
    dispatch(keepSeen(true));
  };
  return (
    <Card size="small" className="gap watch-news" title={`自選股有 ${list.length} 檔有變化`} extra={<Button size="small" onClick={seen}>知道了</Button>}>
      <p className="muted small">和你上次看過時（最早是 {day(Math.min(...list.map((w) => w.since)))} 收盤）相比，只看收盤。</p>
      {shown.map((w) => (
        <button key={w.key} type="button" className="row news" onClick={() => dispatch(openStock(w.key))}>
          <span className="who"><b>{w.name}</b> <span className="muted">{w.symbol}</span></span>
          <span className="what">{w.what.map((x) => <NewsText key={x.what} item={x} />)}</span>
          <span className="end"><span className="sr">收盤 </span><b>{price(w.stock.close)}</b><small><Move label="漲跌" value={w.stock.chg} /></small></span>
        </button>
      ))}
      {list.length > shown.length && <Button type="link" size="small" onClick={() => setAll(true)}>看另外 {list.length - shown.length} 檔</Button>}
    </Card>
  );
}

/* ========== 畫面：今天的變化 ========== */
// 平常只有一行檔數，點了才展開名單，選股清單才不會被推到畫面外
const CHANGES = { in: '新進候選', out: '掉出候選', setup: '型態改變' };
const CHANGES_FEW = 6;
function Changes() {
  const dispatch = useDispatch();
  const { market, index } = useSelector(selectUi);
  const list = useSelector(selectChanges);
  const [open, setOpen] = useState(null); // 展開的是哪個市場的哪一種
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  const of = (kind) => `${market} ${index} ${kind}`;
  const kind = Object.keys(CHANGES).find((k) => of(k) === open);
  const mine = list.filter((x) => x.kind === kind);
  const shown = all ? mine : mine.slice(0, CHANGES_FEW);
  const compared = `${day(list[0].date)} 和 ${day(list[0].before)} 收盤相比`;
  const toggle = (k) => {
    setAll(false);
    setOpen(k === kind ? null : of(k));
  };
  const turn = (x) => (x.wasSetup === x.setup ? x.setup : `${x.wasSetup} → ${x.setup}`);
  return (
    <>
      <div className="changed" role="group" aria-label={`今天的變化，${compared}`}>
        <span className="muted small" title={compared}>今天的變化</span>
        {Object.entries(CHANGES).map(([k, label]) => {
          const n = list.filter((x) => x.kind === k).length;
          return <Button key={k} className="toggle" disabled={!n} aria-expanded={k === kind} onClick={() => toggle(k)}>{label}<span className="n">{n}</span><Icon name="down" /></Button>;
        })}
      </div>
      {mine.length > 0 && (
        <div className="changed-list">
          <p className="muted small">{compared}。</p>
          <div className="changes">
            {shown.map((x) => (
              <button key={x.key} type="button" className="row change" onClick={() => dispatch(openStock(x.key))}>
                <span className="who"><b>{x.stock.name}</b> <span className="muted">{x.stock.symbol}</span><small className="muted">{kind !== 'setup' && `${x.was} → ${x.score} 分，`}{turn(x)}</small></span>
                <span className="end"><Move label="漲跌" value={x.stock.chg} /></span>
              </button>
            ))}
          </div>
          {mine.length > CHANGES_FEW && <Button type="link" size="small" onClick={() => setAll(!all)}>{all ? '收起' : `看另外 ${mine.length - CHANGES_FEW} 檔`}</Button>}
        </div>
      )}
    </>
  );
}

/* ========== 畫面：自訂條件 ========== */
const CONDITION_CHOICES = [...new Set(Object.values(CONDITIONS).map((c) => c.group))].map((group) => ({
  label: group, title: group,
  options: Object.entries(CONDITIONS).filter(([, c]) => c.group === group).map(([value, { label, markets }]) => ({ value, label: markets ? `${label}（${markets.map((m) => MARKETS[m]).join('、')}）` : label })),
}));
function RuleRow({ rule, market, onChange, onRemove }) {
  const { label, unit, flag, options, hint, markets } = CONDITIONS[rule.key];
  const all = useSelector((s) => s.radar.regimes.all != null && !s.view.hot);
  const limit = (side, name) => <InputNumber prefix={name} value={rule[side]} onChange={(v) => onChange({ [side]: limitOf(v) })} controls={false} placeholder="不限" aria-label={`${label}${name}`} />;
  let note = null;
  if (!suits(rule, market)) note = `這個條件只用在${markets.map((m) => MARKETS[m]).join('與')}，這裡沒有套用。`;
  else if (isBlank(rule)) note = '還沒有填範圍，先不套用。';
  else if (rule.min != null && rule.max != null && rule.min > rule.max) note = '最少比最多還大，不會有符合的個股。';
  else if (rule.key === 'quiet' && market === 'tw' && all) note = '熱門股以外沒有財報日的資料，所以不會列出來。';
  return (
    <li className="rule">
      <span>{label}{hint && <small className="muted">{hint}</small>}</span>
      {!flag && !options && <span className="rule-range">{limit('min', '最少')}{limit('max', '最多')}<span className="muted">{unit}</span></span>}
      {options && <Select mode="multiple" value={rule.list} onChange={(list) => onChange({ list })} options={options.map((value) => ({ value, label: value }))} placeholder="選一種或多種" aria-label={label} className="rule-list" />}
      <button type="button" className="rule-x" aria-label={`移除「${label}」`} title="移除這個條件" onClick={onRemove}><Icon name="close" /></button>
      {note && <small className="muted rule-note">{note}</small>}
    </li>
  );
}

function RuleEditor() {
  const dispatch = useDispatch();
  const { market, rules, screen } = useSelector(selectUi);
  const { screens: saved, kept, by } = useSelector((s) => s.extras);
  const lost = useSelector((s) => s.radar.lost.includes('macro'));
  const none = useSelector(selectNoBasics);
  const count = useSelector(selectList).length;
  const [name, setName] = useState(screen);
  const [note, setNote] = useState('');
  const title = name.trim();
  const old = saved.some((x) => x.name === title);
  const change = (next) => dispatch(setRules({ rules: next }));
  const load = (x, from) => { dispatch(setRules({ rules: readRules(x.rules), screen: from })); setName(x.name); setNote(''); };
  const save = () => {
    dispatch(changeExtras({ type: 'screen', name: title, rules }));
    dispatch(setRules({ rules, screen: title }));
    setNote(`已${old ? '更新' : '存下'}「${title}」。`);
  };
  const drop = () => {
    dispatch(changeExtras({ type: 'unscreen', name: screen }));
    dispatch(setRules({ rules, screen: '' }));
    setNote(`已刪除「${screen}」。條件還在，按「存起來」可以存回去。`);
  };
  const used = rules.map((r) => r.key);
  const full = !old && saved.length >= SCREEN_MAX;
  const samples = EXAMPLES.filter((x) => !saved.some((y) => y.name === x.name));
  const same = (x) => JSON.stringify(readRules(x.rules)) === JSON.stringify(rules);
  return (
    <section className="editor" aria-label="自訂條件">
      <header><b>自訂條件</b><span className="muted small">每個條件都要符合才會列出來</span><Button type="text" size="small" onClick={() => dispatch(setEditing(false))}>收起</Button></header>
      {saved.length > 0 && <div className="pills"><span className="muted small">我的條件</span>{saved.map((x) => <button key={x.name} type="button" className="pill" aria-pressed={x.name === screen} onClick={() => load(x, x.name)}>{x.name}</button>)}</div>}
      {samples.length > 0 && <div className="pills"><span className="muted small">{saved.length ? '範例' : '從範例開始'}</span>{samples.map((x) => <button key={x.name} type="button" className="pill" aria-pressed={same(x)} onClick={() => load(x, '')}>{x.name}</button>)}</div>}
      {rules.length > 0 && <ul className="rules">{rules.map((r) => <RuleRow key={r.key} rule={r} market={market} onChange={(patch) => change(rules.map((x) => (x.key === r.key ? { ...x, ...patch } : x)))} onRemove={() => change(rules.filter((x) => x.key !== r.key))} />)}</ul>}
      {rules.length < RULE_MAX && (
        <Select value={null} onChange={(key) => change([...rules, newRule(key)])} options={CONDITION_CHOICES.map((g) => ({ ...g, options: g.options.filter((o) => !used.includes(o.value)) })).filter((g) => g.options.length)}
          showSearch={{ optionFilterProp: 'label' }} prefix={<Icon name="plus" />} placeholder={rules.length ? '再加一個條件' : '自己加條件'} aria-label="加一個條件" notFoundContent="找不到這個條件" className="rule-add" />
      )}
      {lost && rules.some((r) => CONDITIONS[r.key].now) && <p className="muted small">這次沒有載入籌碼、基本面與行事曆，用到這些資料的條件都不會符合。</p>}
      {!lost && none && rules.some((r) => CONDITIONS[r.key].group === '基本面') && <p className="muted small">還沒有基本面資料，下一次每日更新後才會有符合的個股。</p>}
      {rules.length > 0 && (
        <div className="editor-foot">
          <b>符合 {count} 檔</b>
          <Button icon={<Icon name="rewind" />} onClick={() => dispatch(showTests())}>用過去的資料測試</Button>
          <Button type="text" onClick={() => { dispatch(setRules(noRules)); setName(''); setNote(''); }}>清除條件</Button>
          <span className="save-as">
            {screen && saved.some((x) => x.name === screen) && <Button type="text" title={`刪除「${screen}」`} onClick={drop}>刪除這組</Button>}
            <Input prefix="名稱" value={name} onChange={(e) => setName(e.target.value)} maxLength={NAME_MAX} placeholder="幫這組條件取名" aria-label="這組條件的名稱" />
            <Button type="primary" disabled={!title || full} onClick={save}>{old ? '更新' : '存起來'}</Button>
          </span>
        </div>
      )}
      <p className="muted small" role="status">{note || (by ? '存起來的條件跟著你的 Google 帳號，其他裝置也看得到。' : '存起來的條件只留在這台裝置。在「自選股」登入 Google 帳號後，就會跟著帳號。')}{full && ` 最多存 ${SCREEN_MAX} 組，先刪掉一組才能再存。`}{!kept && ' 這個瀏覽器不讓網頁存資料，關掉頁面後會消失。'}</p>
    </section>
  );
}

// 列出目前套用了哪些篩選，按一下就移除。編輯區打開時，自訂條件已經寫在裡面，不再重複
const tagText = (tag) => { const [dim, names] = tag.split(/:(.*)/s); return `${DIMENSIONS[dim]}：${names.includes('|') ? `其他 ${names.split('|').length} 類` : names}`; };
function Applied() {
  const dispatch = useDispatch();
  const { q, tag, setup, rules, screen, editing } = useSelector(selectUi);
  const on = useSelector(selectRules);
  const count = useSelector(selectList).length;
  const filter = (patch) => dispatch(setFilter(patch));
  const word = q.trim();
  const picks = [word && ['q', `搜尋「${word}」`, { q: '' }], tag && ['tag', tagText(tag), { tag: null }], setup && ['setup', `型態：${setup}`, { setup: null }]].filter(Boolean);
  const own = editing ? [] : on;
  if (!picks.length && !own.length) return null;
  const pill = (key, text, remove) => <button key={key} type="button" className="pill" title="移除這個條件" onClick={remove}>{text}<Icon name="close" /><span className="sr">移除</span></button>;
  const clear = () => { filter({ q: '', tag: null, setup: null }); if (own.length) dispatch(setRules(noRules)); };
  return (
    <div className="pills applied">
      <b>符合 {count} 檔</b>
      {picks.map(([key, text, patch]) => pill(key, text, () => filter(patch)))}
      {own.length > 0 && screen && <span className="muted small">{screen}</span>}
      {own.map((r) => pill(r.key, ruleText(r), () => dispatch(setRules({ rules: rules.filter((x) => x.key !== r.key) }))))}
      {picks.length + own.length > 1 && <Button type="link" size="small" onClick={clear}>全部清除</Button>}
    </div>
  );
}

// 用數字篩選時，把那一檔的數字寫出來，看得出離門檻多遠
function RuleValues({ stock: s }) {
  const rules = useSelector(selectRules).filter(({ key }) => key !== 'score' && !CONDITIONS[key].flag && !CONDITIONS[key].options).slice(0, 3);
  const more = useSelector(selectMore);
  if (!rules.length) return null;
  const text = ({ key }) => {
    const { label, unit, of, now } = CONDITIONS[key];
    const v = of(s, now ? more(s) : null);
    if (v === Infinity) return `${label} 沒有排定`;
    return `${label} ${v == null ? '—' : `${num(v, Number.isInteger(v) ? 0 : 1).replace('-', '−')}${unit}`}`;
  };
  return <small className="muted rule-values">{rules.map((r) => <span key={r.key}>{text(r)}</span>)}</small>;
}

/* ========== 畫面：波段選股 ========== */
// 依其他欄位排序時，把排序的數值寫在名稱下方
const SORT_NOTES = {
  ret20: (s) => <Move value={s.ret20} digits={1} />,
  volr: (s) => num(s.volr),
  value: (s) => worthText(s.value, s.market),
  weight: (s) => (s.weight == null ? '—' : `${s.board === 'tpex' ? '上櫃 ' : ''}${num(s.weight)}%`),
};
function StockRow({ stock: s }) {
  const dispatch = useDispatch();
  const sort = useSelector((x) => x.ui.sort);
  const shown = useSelector((x) => x.ui.open && x.ui.picked === s.key);
  return (
    <List.Item className="flat">
      <Star item={s} />
      <button type="button" className={`row stock ${s.market}`} aria-current={shown || undefined} onClick={() => dispatch(openStock(s.key))}>
        <span className="who"><b>{s.name}</b> <span className="muted">{s.symbol}</span> <Flags stock={s} /><small className="muted">{s.sector}{SORT_NOTES[sort] && <span className={sort === 'ret20' ? 'mid' : ''}>｜{SORTS[sort]} {SORT_NOTES[sort](s)}</span>}</small><RuleValues stock={s} /></span>
        <Sparkline values={s.spark} />
        {s.market === 'crypto' && <LivePrice symbol={s.symbol} />}
        <span className="end"><span className="sr">收盤 </span><b>{price(s.close)}</b><small><Move label="漲跌" value={s.chg} /></small></span>
        <span className="end d20"><Move label="20 日" value={s.ret20} digits={1} /></span>
        <span className="tail">
          <span className="end"><span className="lab">強弱 </span><Move value={s.rs60} digits={1} unit="" /></span>
          <span className="end"><span className="lab">停損 </span>−{num(STOP * s.atrp, 1)}%</span>
          <span className="setup"><Setup name={s.setup} /></span>
          <span className="end score"><span className="sr">分數 </span><b>{s.score}</b></span>
        </span>
      </button>
      <a className="to-page" href={pageLink(s)} aria-label={`用整頁看 ${s.name}`} title={`用整頁看 ${s.name}`}><Icon name="expand" /></a>
    </List.Item>
  );
}

// 圖牆的一格：名稱、收盤、K 棒與均線、成交量、型態與分數。點了和清單一樣在右側預覽。圖很小，均線只畫天數最多的兩條
const tileAverages = (span) => averagesIn(span).slice(-2);
const TILE_NOTES = { ...SORT_NOTES, rs60: (s) => <Move value={s.rs60} digits={1} unit="" /> };
function Tile({ stock: s }) {
  const dispatch = useDispatch();
  const { sort, span } = useSelector(selectUi);
  const shown = useSelector((x) => x.ui.open && x.ui.picked === s.key);
  const bars = useSelector((x) => barsOf(x, s.key));
  const lost = useSelector((x) => x.deep[s.key]?.status === 'failed');
  const art = useMemo(() => {
    if (!bars) return null;
    const k = chartOf(bars, span, s.market);
    const drawn = tileAverages(span);
    const { y } = scaleOf([...k.h, ...k.l, ...drawn.flatMap((n) => k.ma[n])], k.d.length);
    const { x, sides } = candlePaths(k, y);
    return { sides, lines: averagePaths(k, drawn, x, y) };
  }, [bars, span, s.market]);
  return (
    <li className="tile">
      <button type="button" aria-current={shown || undefined} onClick={() => dispatch(openStock(s.key))}>
        <span className="tile-name"><b>{s.name}</b> <span className="muted">{s.symbol}</span></span>
        <span className="tile-price"><span className="sr">收盤 </span><b>{price(s.close)}</b><Move label="漲跌" value={s.chg} /></span>
        <span className="plot">{art ? <Canvas><Candles sides={art.sides} /><Averages lines={art.lines} /></Canvas> : <small className="muted">{lost ? '線圖沒有下載成功' : '線圖下載中…'}</small>}</span>
        <span className="plot low">{art && <Volumes sides={art.sides} />}</span>
        <span className="tile-foot"><Setup name={s.setup} /><Flags stock={s} />{TILE_NOTES[sort] && <small className="muted">{SORTS[sort]} {TILE_NOTES[sort](s)}</small>}<span><b>{s.score}</b><small className="muted"> 分</small></span></span>
        <RuleValues stock={s} />
      </button>
      <Star item={s} />
    </li>
  );
}
function WallBar() {
  const dispatch = useDispatch();
  const { span, page } = useSelector(selectUi);
  const list = useSelector(selectList);
  const deep = useSelector((s) => s.deep);
  const lost = list.slice((page - 1) * LIST_ROWS, page * LIST_ROWS).map((s) => s.key).filter((key) => deep[key]?.status === 'failed' && !deep[key].bars);
  return (
    <div className="wall-bar">
      <SpanPicker label="圖牆的期間" weekly />
      <span className="muted small">紅漲綠跌，{tileAverages(span).map((n) => <span key={n}><i style={{ background: averageColor(n) }} />{averageName(n, span)}</span>)}，下方是成交量</span>
      {lost.length > 0 && <span className="small" role="status">{lost.length} 檔的線圖沒有下載成功。<button type="button" className="link" onClick={() => dispatch(loadStocks(lost))}>再試一次</button></span>}
    </div>
  );
}
const VIEWS = [[false, 'rows', '清單'], [true, 'grid', '圖牆']].map(([value, icon, label]) => ({ value, label: <span title={label}><Icon name={icon} /><span>{label}</span></span> }));

// 點欄位名稱，就由大到小依那一欄排
function SortBy({ by, title, children }) {
  const dispatch = useDispatch();
  const on = useSelector((s) => s.ui.sort === by);
  return <button type="button" className="sort-by" aria-pressed={on} title={`${title ? `${title}。` : ''}${on ? '目前依這一欄排序' : '按一下依這一欄排序'}`} onClick={() => dispatch(setFilter({ sort: by }))}><Icon name="down" />{children}</button>;
}

// 篩選類股的選單：上面換分類方式，打字時全部一起找
function GroupSelect({ options, value, onChange }) {
  const [kind, setKind] = useState('sector');
  const [word, setWord] = useState('');
  const now = options.some((x) => x.dim === kind) ? kind : options[0]?.dim;
  const finding = word.trim() !== '';
  const onOpen = (open) => {
    if (open && value) setKind(value.split(':')[0]);
    if (!open) setWord('');
  };
  const kinds = (
    <div className="kinds" onMouseDown={(e) => e.preventDefault()}>
      {options.map((x) => <button key={x.dim} type="button" className="pill" aria-pressed={x.dim === now} onClick={() => setKind(x.dim)}>{x.label} <span className="muted">{x.options.length}</span></button>)}
      <small className="muted">依 20 日漲跌由強到弱，括號是檔數</small>
    </div>
  );
  return (
    <Select allowClear showSearch={{ optionFilterProp: 'label', onSearch: setWord }} prefix="類股" value={value} onChange={(v) => onChange(v ?? null)} onOpenChange={onOpen}
      options={finding ? options : options.find((x) => x.dim === now)?.options} labelRender={() => tagText(value).replace(/^.*?：/, '')} popupRender={(menu) => <>{!finding && kinds}{menu}</>}
      notFoundContent="沒有這一類" placeholder="全部" aria-label="類股：族群、產業、題材或集團" popupMatchSelectWidth={330} listHeight={320} className={value ? 'field on' : 'field'} />
  );
}

function Screener() {
  const dispatch = useDispatch();
  const { market, q, tag, setup, only, sort, page, jump, editing } = useSelector(selectUi);
  const wall = useSelector((s) => s.view.wall);
  const ruled = useSelector(selectRules).length;
  const list = useSelector(selectList);
  const groups = useSelector(selectGroups);
  const anyTag = useSelector(selectAnyTag);
  const anySetup = useSelector(selectAnySetup);
  const regime = useSelector(selectRegime);
  const top = useRef(null);
  const tags = useMemo(() => {
    const mixed = tag?.includes('|') ? [{ value: tag, label: `其他族群（${tag.split('|').length} 類）` }] : [];
    return Object.entries(DIMENSIONS).map(([dim, label]) => {
      const counts = tally(anyTag, (s) => s[dim].split('、'));
      return {
        dim, label, title: label,
        options: [...(dim === 'sector' ? mixed : []), ...groups[dim].filter(({ name }) => counts.has(name) || `${dim}:${name}` === tag).map(({ name }) => ({ value: `${dim}:${name}`, label: `${name}（${counts.get(name) || 0}）` }))],
      };
    }).filter((d) => d.options.length);
  }, [groups, anyTag, tag]);
  const setups = useMemo(() => {
    const counts = tally(anySetup, (s) => [s.setup]);
    return (only ? CANDIDATE_SETUPS : Object.keys(SETUP_COLORS)).map((value) => ({ value, label: `${value}（${counts.get(value) || 0}）`, disabled: !counts.has(value) && value !== setup }));
  }, [anySetup, only, setup]);
  // 從族群或權值占比圖過來時，直接停在篩選好的清單
  useEffect(() => {
    if (!jump) return;
    top.current?.scrollIntoView({ block: 'start' });
    dispatch(landed());
  }, [dispatch, jump]);
  const filter = (patch) => dispatch(setFilter(patch));
  const turn = (p) => {
    dispatch(setPage(p));
    top.current?.scrollIntoView({ block: 'start' });
  };
  const scope = (value, label, n) => ({ value, label: <>{label}{n != null && <span className="n">{num(n, 0)}</span>}</> });
  return (
    <div ref={top} className="screener">
      <Card size="small">
        <div className="toolbar">
          <Segmented aria-label="顯示範圍" value={only} onChange={(v) => filter({ only: v, setup: v && !CANDIDATE_SETUPS.includes(setup) ? null : setup })} options={[scope(true, '候選', regime?.picks), scope(false, '全部', regime?.total)]} />
          <Input allowClear prefix={<Icon name="search" />} value={q} onChange={(e) => filter({ q: e.target.value, ...(e.target.value.trim() && { only: false }) })} placeholder="代號或名稱" aria-label="搜尋代號或名稱" className="field" />
          <GroupSelect options={tags} value={tag} onChange={(v) => filter({ tag: v })} />
          <Select allowClear prefix="型態" value={setup} onChange={(v) => filter({ setup: v ?? null })} options={setups} placeholder="全部" aria-label="型態" popupMatchSelectWidth={200} className={setup ? 'field on' : 'field'} />
          <Button className={ruled ? 'toggle on' : 'toggle'} icon={<Icon name="tune" />} aria-expanded={editing} onClick={() => dispatch(setEditing(!editing))}>自訂條件{ruled > 0 && <span className="n">{ruled}</span>}<Icon name="down" /></Button>
          <Select prefix="排序" value={sort} onChange={(v) => filter({ sort: v })} options={Object.entries(SORTS).map(([value, label]) => ({ value, label }))} aria-label="排序" popupMatchSelectWidth={200} className="field sort" />
          <Segmented aria-label="清單或圖牆" value={wall} onChange={(v) => dispatch(keepView({ wall: v }))} options={VIEWS} className="views" />
        </div>
        <Applied />
        {editing && <RuleEditor />}
        {market === 'crypto' && <LiveNote>「收盤」與「漲跌」是最近一根日線，一天才變一次。</LiveNote>}
        <List
          dataSource={list} rowKey="key" renderItem={(s) => (wall ? <Tile stock={s} /> : <StockRow stock={s} />)} className={wall ? 'wall' : undefined}
          header={wall ? <WallBar /> : <div className={`row stock head starred ${market}`}><span>名稱</span><span>近 60 日</span>{market === 'crypto' && <span className="end">現價／24 小時</span>}<span className="end"><SortBy by="chg" title="依漲跌幅排">收盤／漲跌</SortBy></span><span className="end d20"><SortBy by="ret20">20 日</SortBy></span><span className="end"><SortBy by="rs60" title="近 60 日的漲跌減去大盤的漲跌，單位是百分點。正數是贏過大盤">60 日強弱</SortBy></span><span className="end" title="從收盤到停損參考（2 倍 ATR）的距離。數字越大，平常的波動越大">離停損</span><span><button type="button" className="ask" title="看每一種型態怎麼判斷" onClick={() => dispatch(openGuide())}>型態<Icon name="help" /></button></span><span className="end"><SortBy by="score">分數</SortBy></span></div>}
          locale={{ emptyText: <Empty description={only ? '目前沒有符合條件的候選，可以切換到「全部」' : ruled ? '沒有個股同時符合這些條件，可以放寬其中一個' : '沒有符合條件的個股'} /> }}
          pagination={{ current: page, pageSize: LIST_ROWS, onChange: turn, showSizeChanger: false, hideOnSinglePage: true, showTotal: (t) => `共 ${t} 檔`, align: 'center' }}
        />
      </Card>
    </div>
  );
}

/* ========== 畫面：跟著 Google 帳號 ========== */
// LINE、Facebook 等 App 內建的瀏覽器，Google 不讓登入
const IN_APP = /\bLine\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent);
const ACCOUNT_ERRORS = {
  'login-mismatch': '那是之前打開的登入頁，已經不能用了。請再按一次「用 Google 登入同步」。',
  'auth/popup-blocked': '瀏覽器擋住了登入視窗。請允許這個網站開啟彈出視窗，再按一次。',
  'auth/network-request-failed': '連不上 Google，請檢查網路後再試一次。',
  'auth/unauthorized-domain': '這個網址還不能用 Google 登入，請通知網站管理者。',
  'auth/operation-not-allowed': '這個網站還沒有開啟 Google 登入，請通知網站管理者。',
  'auth/configuration-not-found': '這個網站還沒有開啟 Google 登入，請通知網站管理者。',
  'permission-denied': '這個網站還沒有開放帳號同步，清單先留在這台裝置。',
  unavailable: '現在連不上資料庫，修改先留在這台裝置，連上後會自動送出。',
  'resource-exhausted': '今天的免費額度用完了，修改先留在這台裝置，之後會再送出。',
};
const ACCOUNT_NOTES = {
  out: '已登出。帳號裡的清單還在，登入就會回來。',
  left: '已停止同步，清單移回這台裝置，帳號裡的資料已刪除。',
  kept: '已停止同步，清單移回這台裝置，帳號裡的資料已刪除。登入紀錄（你的信箱）還在，因為 Google 只允許剛登入時刪除；想一併刪除，請再登入一次，馬上按「停止同步」。',
  old: '登入已經失效，清單先留在這台裝置，再登入一次就會繼續同步。',
};

function SignIn() {
  const dispatch = useDispatch();
  const a = useSelector((s) => s.account);
  const ready = a.ready || a.error;
  return (
    <>
      {a.note && <p>{ACCOUNT_NOTES[a.note]}</p>}
      <Flex wrap gap={12} align="center" justify="space-between">
        <span>想在手機和電腦看到同一份清單，可以用 Google 帳號登入。不登入也能照常使用。</span>
        {!IN_APP && !a.user && <Button loading={(a.signing && !DESKTOP) || !ready} onClick={() => dispatch(signIn())}>{a.signing ? (DESKTOP ? '重新打開登入頁' : '等待 Google 登入…') : '用 Google 登入同步'}</Button>}
        {a.user && <span><Button size="small" onClick={() => dispatch(retryAccount())}>再試一次</Button> <Button type="link" size="small" onClick={() => dispatch(signOut())}>登出</Button></span>}
      </Flex>
      {DESKTOP && a.signing && <p role="status">已經在瀏覽器打開登入頁。在那裡登入 Google 後，會自動回到這裡。</p>}
      {IN_APP && <p className="warn">Google 不允許在 App 內建的瀏覽器登入，請改用 Chrome 或 Safari 開啟這個網址。</p>}
      {a.error && <p className="warn">{ACCOUNT_ERRORS[a.error] || `沒有成功（${a.error}）。`}</p>}
      <p className="muted small">登入後會存到這個網站的資料庫：清單、加入時的價格、你填的成本與股數、存起來的自訂條件，另外 Google 會提供你的信箱。只有你的帳號讀得到，但網站管理者在後台看得到。隨時可以停止同步並刪除。</p>
    </>
  );
}

// 網站的 #app-login：替桌面程式登入。不保留登入狀態，也不會動到這個瀏覽器裡的自選股
function AppLogin() {
  const [state, setState] = useState({ step: 'wait' });
  const by = useRef(null);
  useEffect(() => {
    let gone = false;
    loadSdk().then((firebase) => {
      if (gone) return;
      by.current = sdk.initializeAuth(firebase, { persistence: sdk.inMemoryPersistence, popupRedirectResolver: sdk.browserPopupRedirectResolver });
      setState({ step: 'ready' });
    }).catch((e) => { if (!gone) setState({ step: 'lost', error: codeOf(e) }); });
    return () => { gone = true; };
  }, []);
  const start = async () => {
    setState({ step: 'busy' });
    try {
      const { accessToken } = sdk.GoogleAuthProvider.credentialFromResult(await askGoogle(by.current));
      const link = `swing-radar://login/${await seal(accessToken, LOGIN_KEY)}`;
      setState({ step: 'done', link });
      window.location.href = link;
    } catch (e) {
      setState({ step: 'ready', error: CANCELLED.includes(e.code) ? '' : codeOf(e) });
    }
  };
  const { step, error, link } = state;
  return (
    <main className="wrap app-login">
      <Card title="登入波段雷達桌面程式">
        {step === 'done' ? (
          <>
            <p role="status">Google 登入完成，正在回到波段雷達。瀏覽器問要不要開啟時，請選「開啟」。</p>
            <Button type="primary" href={link}>回到波段雷達</Button>
            <p className="muted small">程式裡顯示你的帳號後，就可以關掉這一頁。沒有顯示的話，請在程式的「自選股」再按一次「用 Google 登入同步」。</p>
          </>
        ) : (
          <>
            <p>用 Google 帳號登入後，桌面程式會和其他裝置看到同一份自選股、股數與自訂條件。</p>
            {IN_APP ? <p className="warn">Google 不允許在 App 內建的瀏覽器登入，請改用 Chrome 或 Edge 開啟這個網址。</p>
              : step === 'lost' ? <Button onClick={() => window.location.reload()}>再試一次</Button>
                : <Button type="primary" loading={step !== 'ready'} onClick={start}>{step === 'busy' ? '等待 Google 登入…' : '用 Google 登入'}</Button>}
            {error && <p className="warn" role="alert">{ACCOUNT_ERRORS[error] || `沒有成功（${error}）。`}</p>}
            <p className="muted small">請確認這一頁是你在波段雷達裡按了「用 Google 登入同步」才打開的。如果不是，請直接關掉。</p>
          </>
        )}
      </Card>
    </main>
  );
}

function SignedIn() {
  const dispatch = useDispatch();
  const a = useSelector((s) => s.account);
  const both = useSelector((s) => !!s.extras.by);
  let state = '已同步，其他裝置登入同一個帳號就會看到';
  if (a.busy || (!a.ready && !a.error)) state = '同步中…';
  else if (a.wait) state = `有 ${a.wait} 項修改還沒送出`;
  else if (a.error) state = '';
  return (
    <>
      <Flex wrap gap="4px 12px" align="center">
        <span className="mail">{both ? '自選股、股數與自訂條件' : '自選股'}跟著 <b>{a.user.mail || '你的 Google 帳號'}</b></span>
        <span className="muted small" role="status">{state}</span>
        <span className="push">
          {a.error && <Button type="link" size="small" onClick={() => dispatch(retryAccount())}>再試一次</Button>}
          <Button type="link" size="small" onClick={() => dispatch(signOut())}>登出</Button>
          <Button type="link" size="small" aria-expanded={a.leaving} onClick={() => dispatch(setAccount({ leaving: !a.leaving }))}>停止同步</Button>
        </span>
      </Flex>
      {a.error && <p className="warn">{ACCOUNT_ERRORS[a.error] || `沒有成功（${a.error}）。`}</p>}
      {a.extra === 'permission-denied' && <p className="muted small">自訂條件與股數還不能跟著帳號，先留在這台裝置。</p>}
      {a.left > 0 && <p className="muted small">帳號最多存 {WATCH_MAX} 檔，有 {a.left} 檔沒有放進去，留在這台裝置，登出後看得到。</p>}
      {a.sure && <p className="warn">有修改還沒存到帳號。請連上網路後再登出；現在再按一次「登出」會放棄這些修改。</p>}
      {a.leaving && (
        <Alert type="warning" title="清單、股數與自訂條件會移回這台裝置，帳號裡的會刪除，其他裝置不再同步。"
          action={<Flex gap={8}><Button size="small" danger onClick={() => dispatch(leaveAccount())}>確定停止同步</Button><Button size="small" onClick={() => dispatch(setAccount({ leaving: false }))}>取消</Button></Flex>} />
      )}
    </>
  );
}

function Account() {
  const dispatch = useDispatch();
  const { user, joining, busy, error } = useSelector((s) => s.account);
  useEffect(() => {
    dispatch(openAccount());
    dispatch(refreshAccount());
  }, [dispatch]);
  const stuck = joining && !busy && error; // 第一次登入，但清單還沒放進帳號
  return <Card size="small" className="gap account">{user && !stuck ? <SignedIn /> : <SignIn />}</Card>;
}

/* ========== 畫面：自選股 ========== */
const WATCH_STATES = { stop: ['跌破停損', 'orange'], goal: ['到達目標', 'blue'], moved: ['價格換算過', 'orange'], gone: ['沒有資料', 'default'] };

// 成本或股數。手機上平常只顯示數字，點了才換成輸入框，一檔才不會占掉半個畫面
function OwnInput({ item: w, label, value, set }) {
  const dispatch = useDispatch();
  const narrow = useMedia('(max-width:760px)');
  const [mode, setMode] = useState('read'); // read、edit，或 back：按 Enter 存好，焦點還給按鈕
  const [draft, setDraft] = useState(null); // 沒有在編輯時是 null，現價更新不會打斷輸入
  const save = (next) => {
    setMode(next);
    if (draft == null) return;
    dispatch(set(w.key, draft));
    setDraft(null);
  };
  if (narrow && mode !== 'edit') return <button type="button" className="link" autoFocus={mode === 'back'} aria-label={value ? `${w.name}的${label} ${price(value)}，點一下修改` : `填${label}：${w.name}`} onClick={() => setMode('edit')}>{value ? `${label} ${price(value)}` : `填${label}`}</button>;
  return <Input className="cost" autoFocus={narrow} inputMode="decimal" autoComplete="off" maxLength={14} placeholder="未填" aria-label={`${w.name} 的${label}`} value={draft ?? value ?? ''} onChange={(e) => setDraft(e.target.value)} onBlur={() => save('read')} onPressEnter={(e) => { e.preventDefault(); save('back'); }} />; // 不擋下來的話，同一個 Enter 會接著按到換上來的按鈕
}

// 現在的價格在停損和目標之間的哪裡。停損在成本下方 STOP 倍 ATR、目標在上方 GOAL 倍，所以成本的刻度固定在三分之一的地方
const COST_AT = (100 * STOP) / (STOP + GOAL);
const rounded = (v) => (v >= 100 ? num(v, v >= 1000 ? 0 : 1) : price(v));
function Place({ item: w }) {
  if (w.stop == null && w.goal == null) return <span className="place none muted">—</span>;
  const at = Math.min(100, Math.max(0, (100 * (w.now - w.stop)) / (w.goal - w.stop)));
  const side = at < COST_AT ? 'down' : 'up';
  const end = (label, v, off) => <span><span className="lab">{label} </span>{v == null ? '—' : <>{rounded(v)} <span className="muted">{signed(off, 1)}</span></>}</span>;
  return (
    <span className="place" title={`圓點是${w.live ? '現價' : '最新收盤'}，直線是${w.cost ? '你的成本' : '加入時的收盤'}`}>
      {w.stop != null && (
        <span className="place-bar" aria-hidden="true">
          <i className={side} style={{ left: `${Math.min(at, COST_AT)}%`, width: `${Math.abs(at - COST_AT)}%` }} />
          <i className="mark" style={{ left: `${COST_AT}%` }} />
          <b className={side} style={{ left: `${at}%` }} />
        </span>
      )}
      <span className="place-ends">{end('停損', w.stop, w.stopOff)}{end('目標', w.goal, w.goalOff)}</span>
    </span>
  );
}

// 金額大的時候縮成幾萬、幾億
const money = (v) => (v == null || Math.abs(v) < 1e4 ? signed(v, 0, '') : `${v > 0 ? '+' : ''}${compact(v)}`);
const unitName = (market) => (market === 'crypto' ? '數量' : '股數');
function WatchRow({ item: w }) {
  const dispatch = useDispatch();
  const n = useSelector((s) => s.extras.shares[w.key]);
  const [state, color] = WATCH_STATES[w.state] || [];
  return (
    <List.Item className="flat">
      <Star item={w} />
      <div className="row watch">
        <span className="who">
          <span className="title">{w.stock ? <button type="button" className="link" onClick={() => dispatch(openStock(w.key))}>{w.name}</button> : <b>{w.name}</b>} <span className="muted">{w.symbol}</span></span>
          {state && <> <Tag color={color} style={{ color: 'inherit' }}>{state}</Tag></>} <Flags stock={w} now={w.stock} />
          <small className="muted wide">{w.day ? `加入時的收盤日 ${fullDay(w.day)}` : ''}</small>
        </span>
        <span className="end now"><span className="sr">價格 </span><b>{price(w.now)}</b><small><Move label="漲跌" value={w.chg} /> <span className="muted wide">{w.live ? '現價' : w.date ? day(w.date) : ''}</span></small></span>
        <span className="own">
          <span className="end"><span className="lab wide" aria-hidden="true">你的成本</span><OwnInput item={w} label="成本" value={w.cost} set={setCost} /></span>
          <span className="end"><span className="lab wide" aria-hidden="true">{unitName(w.market)}</span><OwnInput item={w} label={unitName(w.market)} value={n} set={setShares} /></span>
          {!w.cost && w.day && <span className="first muted">停損用 {day(w.day)} 收盤算</span>}
          <span className={w.gain == null ? 'end wide' : 'end'}><span className="lab">損益 </span><Move value={w.gain} digits={1} />{n > 0 && w.gain != null && <small className={tone(w.gain)}>{money(n * (w.now - w.cost))}</small>}</span>
        </span>
        <Place item={w} />
        <span className="kind">{w.stock ? <><Setup name={w.stock.setup} /><small className="muted">{w.stock.score}<span className="wide"> 分</span></small></> : '—'}</span>
      </div>
    </List.Item>
  );
}

// 填了股數的幾檔合起來：市值、最新一天的漲跌、損益，還有全部碰到停損時會變成多少
const HOLDING_NOTES = [['value', '市值'], ['day', '最新一天'], ['gain', '損益'], ['atStop', '全部停損時的損益']];
function Holdings() {
  const list = useSelector(selectFollowed);
  const shares = useSelector((s) => s.extras.shares);
  const dollar = useSelector((s) => s.radar.review?.gauges.find((g) => g.key === 'TWD=X'));
  if (!list.length) return null;
  const { rows, total, held, lost, free } = holdingsOf(list, shares, dollar?.close);
  if (!held) return <p className="muted small gap">在下面填股數（台股 1 張是 1,000 股），這裡就會算出總市值、總損益，以及全部碰到停損時會虧多少。</p>;
  const whole = (v) => signed(v, 0, '');
  const share = (v, of) => (v == null || !of ? null : 100 * (v / of));
  const parts = (r) => ({
    value: [num(r.value, 0), null], day: [whole(r.day), share(r.day, r.value - r.day), r.day],
    gain: [whole(r.gain), share(r.gain, r.cost), r.gain], atStop: [whole(r.atStop), share(r.atStop, r.cost), r.atStop],
  });
  const notes = [
    lost > 0 && `${lost} 檔沒有資料或價格換算過，沒有算進去。`, free > 0 && `${free} 檔沒填成本，只算進市值與最新一天。`,
    rows.length > 1 && (total ? `美元用 ${day(dollar.date)} 的匯率 ${num(dollar.close, 2)} 換算成台幣。` : '沒有載入匯率，不同幣別沒有加總。'),
  ].filter(Boolean).join('');
  return (
    <Card size="small" title="持股總覽" extra={<span className="muted small">{held} 檔有填股數</span>} className="gap holdings">
      {total && (
        <div className="totals">
          {HOLDING_NOTES.map(([key, label]) => { const [text, part, side] = parts(total)[key]; return <span key={key}><span className="muted small">{label}</span><b className={tone(side)}>{text}</b><small className="muted">{total.unit}{part != null && `　${signed(part, 1)}`}</small></span>; })}
        </div>
      )}
      {total?.drop != null && <p className="small">{total.drop < 0 ? <>停損都在成本下方 {STOP} 倍 ATR。如果每一檔都碰到停損，和現在比會再少 <b>{num(-total.drop, 0)}</b> {total.unit}。</> : '有填成本的都已經在停損以下，上面的數字就是現在的損益。'}</p>}
      {rows.length > 1 && (
        <div className="by-market">
          <div className="muted small" aria-hidden="true"><span>市場</span>{HOLDING_NOTES.map(([key, label]) => <span key={key}>{label}</span>)}</div>
          {rows.map((r) => <div key={r.market}><span>{MARKETS[r.market]}<small className="muted">{UNITS[r.market]}，{r.count} 檔</small></span>{HOLDING_NOTES.map(([key, label]) => { const [text, part, side] = parts(r)[key]; return <span key={key}><span className="lab">{label} </span><span className={tone(side)}>{text}</span>{part != null && <small className="muted">{signed(part, 1)}</small>}</span>; })}</div>)}
        </div>
      )}
      {notes && <p className="muted small">{notes}</p>}
    </Card>
  );
}

function Watch() {
  const dispatch = useDispatch();
  const list = useSelector(selectFollowed);
  const saved = useSelector((s) => s.watch.saved);
  return (
    <>
      {!saved && <Alert type="warning" showIcon className="gap" title={UNSAVED} />}
      <WatchNews />
      <Holdings />
      <Account />
      {!list.length && <Empty className="gap" description="還沒有自選股。在「波段選股」或個股明細按 ☆ 就會加到這裡"><Button onClick={() => dispatch(setTab('radar'))}>去波段選股</Button></Empty>}
      {Object.entries(MARKETS).map(([market, label]) => {
        const mine = list.filter((w) => w.market === market);
        return mine.length > 0 && (
          <Card key={market} size="small" title={label} className="gap">
            <List dataSource={mine} rowKey="key" renderItem={(w) => <WatchRow item={w} />}
              header={<div className="row watch head starred" aria-hidden="true"><span>名稱</span><span className="end">價格／漲跌</span><span className="end">你的成本</span><span className="end">{unitName(market)}</span><span className="end">損益</span><span className="place-ends"><span>停損參考</span><span>目標參考</span></span><span>型態／分數</span></div>} />
          </Card>
        );
      })}
      {list.some((w) => w.market === 'crypto') && <LiveNote />}
      {list.length > 0 && (
        <ul className="muted small notes">
          <li>橫線的左端是停損、右端是目標，中間的直線是你的成本（沒填就用加入時的收盤），圓點是現在的價格。旁邊的百分比是從現在的價格算起的距離。</li>
          <li>停損與目標在加入時就固定，不會跟著股價移動：從成本往下 {STOP} 倍、往上 {GOAL} 倍 ATR。</li>
          <li>台股與美股用最新收盤比較，盤中碰到停損或目標不會顯示。加密貨幣有現價時用現價，漲跌是和 24 小時前比。損益沒有計入股利、手續費與稅。台股的股數以股計算，1 張是 1,000 股。</li>
          <li>「沒有資料」是今天的資料裡沒有這一檔，例如停止交易，或美股與加密貨幣不在追蹤的名單裡，之後有資料就會再顯示。「價格換算過」是加入後有股票分割或減資，請移除後重新加入。</li>
          <li>{DESKTOP ? '沒有登入時，清單、成本與股數只存在這個程式裡，不會上傳，也不會出現在網站上。' : '沒有登入時，清單、成本與股數只存在這個瀏覽器，不會上傳，清除瀏覽資料時會一起消失。'}</li>
          <li>「有變化」的提示是每台裝置各自記的，要自己打開來看，不會主動通知。</li>
        </ul>
      )}
    </>
  );
}

/* ========== 畫面：族群權值 ========== */
const MAP_NOTES = {
  tw: '面積是占加權指數的比重，上櫃股不屬於加權指數，沒有列入。',
  us: '面積是占 S&P 500 的比重（以 SPY 持股代表）。',
  crypto: '面積是占加密貨幣總市值的比重。',
  dow: '面積是占道瓊工業指數的比重（以 DIA 持股代表）。道瓊用股價加權，股價越高比重越大。',
  sp500: '面積是占 S&P 500 的比重（以 SPY 持股代表）。',
  ndx: '面積是占那斯達克 100 的比重（以 QQQ 持股代表）。',
  sox: '面積是占費城半導體指數的比重（以 SOXQ 持股代表）。',
};
const MAP_PAD = 8;
const TIP_HEIGHT = 190; // 說明框最高大約多少，決定放在方塊的下面或上面
const MapLine = ({ label, children }) => <span className="map-line"><span className="muted">{label}</span><span>{children}</span></span>;
function MapTip({ tile: { stock: s, more, weight, box }, title, size }) {
  const middle = MAP_PAD + box.x + box.w / 2;
  const below = MAP_PAD + box.y + box.h + 6;
  const over = size.height - MAP_PAD - box.y + 6;
  const style = { left: Math.max(4, Math.min(size.width - 244, middle - 120)), ...(below + TIP_HEIGHT < size.height ? { top: below } : over + TIP_HEIGHT < size.height ? { bottom: over } : { top: 4 }) };
  return (
    <div className="map-tip small" style={style}>
      {more ? (
        <>
          <b>另外 {more.length} 檔，合計 {shareText(weight)}</b>
          {more.slice(0, 5).map((x) => <MapLine key={x.key} label={x.market === 'crypto' ? x.symbol : x.name}>{shareText(x.weight)}　<Move value={x.chg} digits={1} /></MapLine>)}
          <span className="muted">點一下，到波段選股看{title}的全部個股</span>
        </>
      ) : (
        <>
          <b>{s.name} {s.symbol}</b>
          <MapLine label="權值占比">{shareText(weight)}</MapLine>
          <MapLine label="漲跌"><Move value={s.chg} /></MapLine>
          <MapLine label="族群">{s.sector}</MapLine>
          <MapLine label="分數">{s.score}，{s.setup}</MapLine>
        </>
      )}
    </div>
  );
}

function MapBoard({ rows, market }) {
  const dispatch = useDispatch();
  const board = useRef(null);
  const [size, setSize] = useState(null);
  const [hover, setHover] = useState(null);
  // 顯示之前先量好大小，才不會閃一下空白
  useLayoutEffect(() => {
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = board.current;
      if (!width) return; // 看個股整頁時，這一頁先藏起來
      setSize((old) => (old?.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(board.current);
    return () => watch.disconnect();
  }, []);
  const groups = useMemo(() => {
    if (!size?.width) return [];
    const pen = document.createElement('canvas').getContext('2d');
    pen.font = `600 100px ${getComputedStyle(board.current).fontFamily}`;
    return buildMap(rows, { width: size.width - MAP_PAD * 2, height: size.height - MAP_PAD * 2, wide: (text, px) => (pen.measureText(text).width * px) / 100 });
  }, [rows, size]);
  const place = ({ x, y, w, h }) => ({ left: MAP_PAD + x, top: MAP_PAD + y, width: w, height: h });
  const show = (g) => dispatch(showGroup({ tag: `sector:${g.names.join('|')}`, sort: 'weight' }));
  const shown = hover && groups[hover[0]]?.tiles[hover[1]];
  return (
    <div className="map" ref={board} onPointerLeave={() => setHover(null)}>
      {groups.map((g, i) => (
        <Fragment key={g.names.join()}>
          <button type="button" className="map-head" style={{ ...place(g.box), height: MAP_HEAD }} title={`到波段選股看${g.title}的個股`} onClick={() => show(g)}>
            <span>{g.title}</span>{g.box.w > 130 && <small>{shareText(Math.min(100, g.weight))}</small>}
          </button>
          {g.tiles.map((tile, k) => tile.box.w > 2 && tile.box.h > 2 && (
            <button
              key={tile.stock?.key || 'more'} type="button" tabIndex={-1} className={tile.more ? 'more' : heatOf(tile.stock.chg, market)} style={place(tile.box)}
              aria-label={tile.more ? `${g.title}另外 ${tile.more.length} 檔 ${shareText(tile.weight)}` : `${tile.stock.name} ${tile.stock.symbol} ${shareText(tile.weight)} ${signed(tile.stock.chg, 1)}`}
              onPointerEnter={(e) => setHover(e.pointerType === 'mouse' ? [i, k] : null)}
              onClick={() => (tile.more ? show(g) : dispatch(openStock(tile.stock.key)))}
            >
              {tile.words.map((line) => <span key={line.text} className={line.name ? 'name' : ''} style={{ fontSize: line.size }}>{line.text}</span>)}
            </button>
          ))}
        </Fragment>
      ))}
      {shown && <MapTip tile={shown} title={groups[hover[0]].title} size={size} />}
    </div>
  );
}

function WeightMap() {
  const dispatch = useDispatch();
  const { market, index } = useSelector(selectUi);
  const pool = useSelector(selectPool);
  const rows = useMemo(() => mapRows(pool), [pool]);
  if (!rows.length) return null;
  const all = weigh(rows);
  const [a, b] = HEAT[market];
  const steps = [['d3', `−${b}%`], ['d2', `−${a}%`], ['d1'], ['z', '0'], ['u1', `+${a}%`], ['u2', `+${b}%`], ['u3']];
  return (
    <Card size="small" className="gap" title="權值占比" extra={<Button type="link" size="small" onClick={() => dispatch(showGroup({ sort: 'weight' }))}>依權值排序看清單</Button>}>
      <p className="muted small">{MAP_NOTES[index || market]}顏色是當日漲跌。點個股看走勢圖；點族群名稱或「另外幾檔」，會到「波段選股」列出那一類的個股。</p>
      <div className="map-bar">
        <p className="small">
          前 5 大占 <b>{shareText(weigh(heavy(rows).slice(0, 5)))}</b>　上漲 <b className="up">{rows.filter((s) => s.chg > 0).length}</b> 檔　下跌 <b className="down">{rows.filter((s) => s.chg < 0).length}</b> 檔
          {all < 99.8 && <span className="muted">　圖上的 {num(rows.length, 0)} 檔合計 {shareText(all)}，其餘是清單外的</span>}
        </p>
        <div className="map-key small muted" role="img" aria-label={`顏色是當日漲跌，界線在正負 ${a}% 與 ${b}%`}>
          <span>跌</span>{steps.map(([key, text]) => <i key={key} className={key}>{text && <span>{text}</span>}</i>)}<span>漲</span>
        </div>
      </div>
      <MapBoard key={`${market} ${index}`} rows={rows} market={market} />
    </Card>
  );
}

// 漲紅跌綠，漲跌越多顏色越深。cap 以上都是最深的，取最大的那一成，一兩個特別大的才不會讓其他的都變淡
const capOf = (values) => {
  const sizes = values.filter((v) => v != null).map(Math.abs).sort((a, b) => a - b);
  return Math.max(1, sizes[Math.floor(sizes.length * 0.9)] || 0);
};
const tintOf = (v, cap, most = 46) => `color-mix(in srgb,var(${v > 0 ? '--up' : '--down'}) ${Math.round(most * Math.min(1, Math.abs(v) / cap))}%,var(--fill))`;

// 族群輪動：每一格是一個族群一週比全部個股強多少，右邊是名次的升降
const TURNS = 8; // 轉強與轉弱先各列幾個
function TurnRow({ row: r, cap, dim }) {
  const dispatch = useDispatch();
  return (
    <List.Item className="flat">
      <button type="button" className="row turn" onClick={() => dispatch(showGroup({ tag: `${dim}:${r.name}` }))}>
        <span><b>{r.name}</b> <span className="muted small">{r.n} 檔</span></span>
        <span className="heats">{r.weeks.map((v, i) => <span key={i} style={v == null ? undefined : { background: tintOf(v, cap) }}>{v == null ? '—' : signed(v, Math.abs(v) >= 9.95 ? 0 : 1, '')}</span>)}</span>
        <span className="end"><span className="sr">名次從 </span><span className="muted">{r.was} →</span> <b>{r.rank}</b></span>
        <span className={`end ${tone(r.turn)}`}>{r.turn ? `${r.turn > 0 ? '升' : '降'} ${Math.abs(r.turn)} 名` : '不變'}</span>
      </button>
    </List.Item>
  );
}
function Rotation({ dim }) {
  const { market, index } = useSelector(selectUi);
  const hot = useSelector(selectPool).some((s) => s.wide); // 看全部時，輪動還是只有熱門的
  const { ends, rows } = useSelector(selectRotation)(dim);
  const [all, setAll] = useState(false);
  const whole = hot ? `${index ? ` ${INDEXES[index].name} 裡的` : ''}${HOT[market]}` : '全部個股';
  if (rows.length < 2) return <p className="muted small rest">{hot && `這裡只算${whole}。`}有 {CREW} 檔以上的{DIMENSIONS[dim]}太少，不能比較名次。</p>;
  const cap = capOf(rows.flatMap((r) => r.weeks));
  const up = rows.filter((r) => r.turn > 0);
  const down = rows.filter((r) => r.turn < 0).reverse();
  const same = rows.filter((r) => !r.turn);
  const cut = (list) => (all ? list : list.slice(0, TURNS));
  const head = (title) => <div className="row turn head"><b>{title}</b><span className="heats" aria-hidden="true">{ends.map((d) => <span key={d}>{day(d)}</span>)}</span><span className="end" aria-hidden="true">前 4 週 → 近 4 週</span><span className="end" aria-hidden="true">名次</span></div>;
  const rest = rows.length - cut(up).length - cut(down).length;
  return (
    <>
      <p className="muted small rest">最近 {WEEKS} 週哪些轉強、哪些轉弱。每一格是那一週各{DIMENSIONS[dim]}漲跌幅的中位數，減掉{whole}的中位數，單位是百分點。{hot && `這裡只算${whole}，因為其他的沒有整批下載日線。`}紅色是比較強，綠色是比較弱。一週是 {market === 'crypto' ? '7 天' : '5 個交易日'}，日期是那一週的最後一天。點一列看成分股。</p>
      {[['轉強', cut(up)], ['轉弱', cut(down)], ['名次不變', all ? same : []]].map(([title, list]) => list.length > 0 && <List key={title} dataSource={list} rowKey="name" header={head(title)} renderItem={(r) => <TurnRow row={r} cap={cap} dim={dim} />} className="turns" />)}
      {(all || rest > 0) && <Button className="gap" onClick={() => setAll(!all)}>{all ? '只看變化最大的' : `看全部 ${rows.length} 個`}</Button>}
      <p className="muted small gap">名次依 4 週漲跌幅的中位數排，只列有 {CREW} 檔以上的{DIMENSIONS[dim]}。升降是這段期間的結果，不代表之後會延續。</p>
    </>
  );
}

// 強弱排行：上面是最強與最弱的各幾類，下面是全部，由強到弱排
const RANKS = 8;
const TINTS = 30; // 手機先列幾類
const PERIOD_NOTES = { chg: '當日漲跌幅的中位數', ret20: ' 20 日漲跌幅的中位數', rs60: ' 60 日漲跌減掉大盤漲跌的中位數，單位是百分點，正數是贏過大盤' };
const crewText = ({ n, picks }) => (picks > 0 ? `候選 ${picks}／${n}` : `${n} 檔`);
function RankList({ title, rows, top, dim, period, side }) {
  const dispatch = useDispatch();
  const market = useSelector((s) => s.ui.market);
  const unit = period === 'rs60' ? '' : '%';
  return (
    <section>
      <Typography.Title level={5}>{title}</Typography.Title>
      <ol>
        {rows.map((r, i) => (
          <li key={r.name}>
            <button type="button" className="rank" onClick={() => dispatch(showGroup({ tag: `${dim}:${r.name}` }))}>
              <i aria-hidden="true" className={tone(r.value)} style={{ '--part': Math.min(1, Math.abs(r.value) / top) }} />
              <span className="muted" aria-hidden="true">{i + 1}</span>
              <span>
                <b>{r.name}</b> <span className="muted small">{crewText(r)}</span>
                <small className="muted">{side === 'best' ? '領漲' : '領跌'} {r[side].name} {signed(r[side][period], 1, unit)}{r.weight >= 0.005 && <span className="wide">｜{market === 'tw' ? '占上市' : '權值'} {shareText(r.weight)}</span>}</small>
              </span>
              <b><Move label="中位數" value={r.value} digits={1} unit={unit} /></b>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
function Strength({ dim }) {
  const dispatch = useDispatch();
  const period = useSelector((s) => s.ui.period);
  const pool = useSelector(selectPool);
  const groups = useSelector(selectGroups)[dim];
  const phone = useMedia('(max-width:760px)');
  const [all, setAll] = useState(false);
  const rows = useMemo(() => rankGroups(groups, period, Math.max(...pool.map((s) => s.date))), [groups, period, pool]);
  const crews = rows.filter((r) => r.n >= CREW && !VAGUE.includes(r.name));
  const n = Math.min(RANKS, crews.length >> 1);
  const [first, final] = [crews.slice(0, n), crews.slice(crews.length - n).reverse()];
  const top = capOf([...first, ...final].map((r) => r.value)); // 一類特別大時長條到底，其他的才看得出差別
  const cap = capOf(rows.map((r) => r.value));
  const few = phone && !all && rows.length > TINTS + 6;
  return (
    <>
      <p className="muted small rest">數字是一類裡個股{PERIOD_NOTES[period]}。{n > 0 && `最強與最弱只排 ${CREW} 檔以上的。`}點一類看全部個股。</p>
      {n > 0 && <div className="ranks">{[['最強', first, 'best'], ['最弱', final, 'worst']].map(([title, list, side]) => <RankList key={side} title={title} rows={list} top={top} dim={dim} period={period} side={side} />)}</div>}
      <Flex gap="0 12px" align="baseline" wrap className="gap"><Typography.Title level={5}>全部 {rows.length} 類</Typography.Title><span className="muted small">由強到弱，顏色越深漲跌越多。「候選 2／9」是 9 檔裡有 2 檔候選</span></Flex>
      <ul className="tints">
        {(few ? rows.slice(0, TINTS) : rows).map((r) => (
          <li key={r.name}>
            <button type="button" style={{ background: tintOf(r.value, cap) }} onClick={() => dispatch(showGroup({ tag: `${dim}:${r.name}` }))}>
              <b title={r.name}>{r.name}</b><small>{crewText(r)}</small><span>{signed(r.value, 1, period === 'rs60' ? '' : '%')}</span>
            </button>
          </li>
        ))}
      </ul>
      {few && <Button className="gap" onClick={() => setAll(true)}>看全部 {rows.length} 類</Button>}
    </>
  );
}

function Groups() {
  const dispatch = useDispatch();
  const { dim, market, period } = useSelector(selectUi);
  const groups = useSelector(selectGroups);
  const [turning, setTurning] = useState(false);
  const shown = groups[dim].length ? dim : 'sector';
  return (
    <Card size="small" className="gap">
      <div className="toolbar">
        <Segmented aria-label="看排行或輪動" value={turning} onChange={setTurning} options={[{ value: false, label: '強弱排行' }, { value: true, label: '輪動' }]} />
        <Segmented aria-label="分類方式" value={shown} onChange={(v) => dispatch(setDim(v))} options={Object.entries(DIMENSIONS).filter(([key]) => groups[key].length).map(([value, label]) => ({ value, label }))} />
        {!turning && <Segmented aria-label="期間" value={period} onChange={(v) => dispatch(setPeriod(v))} options={Object.entries(PERIODS).map(([value, label]) => ({ value, label }))} />}
      </div>
      {turning ? <Rotation key={market} dim={shown} /> : <Strength key={`${market} ${shown}`} dim={shown} />}
    </Card>
  );
}
/* ========== 畫面：每日覆盤 ========== */
const MANUAL = [
  ['etf', '比特幣現貨 ETF 淨流入／流出', '例如 12/30 淨流入 1.2 億美元', [['Farside', 'https://farside.co.uk/btc/'], ['SoSoValue', 'https://sosovalue.com/assets/etf/us-btc-spot']]],
  ['liq', '全網爆倉量', '例如 12/30 24 小時 2.5 億美元，多單占七成', [['CoinGlass', 'https://www.coinglass.com/liquidations']]],
];
// 現在的時段與自己填的內容。隔天就不再使用昨天選的與填的
const formAt = ({ slot, slotDay, day: kept, etf, liq }, now) => ({ slot: slotDay === taipeiDay(now) ? slot : slotAt(now), ...(kept === taipeiDay(now) ? { etf, liq } : { etf: '', liq: '' }) });
// 頁面一直開著時，換了時段或日期才重畫。每分鐘都重畫的話，全文裡選取的文字會跑掉
const everyMinute = (notify) => {
  const timer = setInterval(notify, 60000);
  document.addEventListener('visibilitychange', notify);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', notify);
  };
};
const phaseNow = () => `${taipeiDay()} ${slotAt(Date.now())}`;
function Brief() {
  const dispatch = useDispatch();
  const review = useSelector((s) => s.radar.review);
  const kept = useSelector((s) => s.brief);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(null);
  const area = useRef(null);
  useSyncExternalStore(everyMinute, phaseNow);
  const now = Date.now();
  const form = formAt(kept, now);
  const change = (action) => { setCopied(null); dispatch(action); };
  const copy = async () => {
    const at = Date.now();
    try {
      await navigator.clipboard.writeText(composeBrief(review, formAt(kept, at), at));
      setCopied({ ok: true });
    } catch {
      setMore(true);
      setOpen(true);
      setCopied({ ok: false });
    }
  };
  // 瀏覽器不讓網頁寫入剪貼簿時，展開全文並選取，讓使用者自己複製
  useEffect(() => { if (copied && !copied.ok) area.current?.focus({ cursor: 'all' }); }, [copied]);
  const blank = MANUAL.filter(([key]) => !form[key].trim()).length;
  return (
    <Card size="small" className="span">
      <Flex wrap gap="8px 12px" align="center">
        <b>寫今天的覆盤</b>
        <span className="muted small">{SLOTS[form.slot]}{blank > 0 && `，${blank} 項要自己填`}</span>
        <Button type="primary" icon={<Icon name="copy" />} onClick={copy}>複製完整 prompt</Button>
        <Button className="toggle" aria-expanded={more} onClick={() => setMore(!more)}>時段、自填與預覽<Icon name="down" /></Button>
        <Button type="link" icon={<Icon name="out" />} href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">開啟 Claude</Button>
        <span role="status">{copied && (copied.ok ? '已複製，可以貼到 AI 了' : '瀏覽器不允許自動複製，已選取全文，請自行複製')}</span>
      </Flex>
      {more && <div className="brief">
        <p className="muted small">把今天的數據填進覆盤 prompt，複製後貼到 Claude 或其他 AI。下面兩項沒有自動來源，請自己填；留空的話，prompt 會請 AI 先查證。</p>
        <Segmented aria-label="時段" value={form.slot} onChange={(slot) => change(setBrief({ slot, slotDay: taipeiDay() }))} options={Object.entries(SLOTS).map(([value, label]) => ({ value, label }))} />
        <div className="manual">
          {MANUAL.map(([key, label, hint, sites]) => (
            <div key={key}>
              <label htmlFor={`brief-${key}`}>{label}</label>
              <Input id={`brief-${key}`} value={form[key]} maxLength={80} autoComplete="off" placeholder={hint} onChange={(e) => change(fillManual({ [key]: e.target.value }))} />
              <span className="small muted">查詢：{sites.map(([name, url], i) => <span key={name}>{i > 0 && '、'}<Typography.Link href={url} target="_blank" rel="noopener noreferrer">{name}</Typography.Link></span>)}</span>
            </div>
          ))}
        </div>
        <Button className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>先看全文<Icon name="down" /></Button>
        {open && <Input.TextArea ref={area} readOnly rows={14} aria-label="prompt 全文" value={composeBrief(review, form, now)} />}
      </div>}
    </Card>
  );
}

// 頁面一直開著時，有事件過去了才重畫
const useAgenda = () => {
  const { events, known } = useSelector((s) => s.radar.review);
  useSyncExternalStore(everyMinute, () => `${known > Date.now()} ${agendaAt(events, Date.now()).map((e) => e.key + e.when).join()}`);
  const now = Date.now();
  return { now, current: known > now, list: agendaAt(events, now) };
};

// 今天的重點：每個市場一行，全部是這一頁的數字依固定句型排出來的，不做判斷
const GaugeMove = ({ gauge: g, span = 'chg', label }) => <Move label={label} value={g[span]} digits={g.unit ? 1 : 2} unit={g.moveUnit} />;
const Sentences = ({ parts }) => parts.filter((p) => p.length).map((p, i) => <span key={i}>{p.map((x, k) => <Fragment key={k}>{k > 0 && '、'}{x}</Fragment>)}。</span>);
function Glance() {
  const { gauges, mood, flows, futuresNote, leaders } = useSelector((s) => s.radar.review);
  const { list, current } = useAgenda();
  const by = Object.fromEntries(gauges.map((g) => [g.key, g]));
  const quote = (key, full) => {
    const g = by[key];
    if (!g) return [];
    const place = full && key.startsWith('^') && g.group !== 'macro' && g.ma20 != null && g.ma60 != null ? `（${placeOf(g.close >= g.ma20, g.close >= g.ma60)}）` : '';
    return [<>{g.name} {full && `${num(g.close, g.digits)}${g.unit} `}<b><GaugeMove gauge={g} /></b>{place}</>];
  };
  const coin = (key) => (by[key]?.live == null ? quote(key, true) : [<>{by[key].name} {price(by[key].live)}，24 小時 <b><Move value={by[key].live24} /></b></>]);
  const ends = (market) => {
    const { up: [best], down } = leaders[market];
    const worst = last(down);
    return best && worst ? [<>最強族群 {best.name} <b><Move value={best.chg} digits={1} /></b></>, <>最弱 {worst.name} <b><Move value={worst.chg} digits={1} /></b></>] : [];
  };
  const net = flows.find((f) => f.total != null);
  const held = flows.find((f) => f.futures != null);
  const bought = (label, v) => <>{label} <b className={tone(v)}>{v > 0 ? '買超 ' : v < 0 ? '賣超 ' : '持平 '}{num(Math.abs(v), 1)} 億</b></>;
  const late = (f) => (by['^TWII'] && f.date !== by['^TWII'].date ? `（${day(f.date)}）` : '');
  // 各市場的收盤日可能不同，標在名稱下面
  const dates = Object.fromEntries(Object.entries(BOARDS).map(([group, label]) => [label, Math.max(0, ...gauges.filter((g) => g.group === group).map((g) => g.date))]));
  const rows = [
    ['台股', [
      [...quote('^TWII', true), ...quote('otc')],
      net ? [bought('外資', net.foreign), bought('投信', net.trust), <>{bought('自營商', net.dealer)}{late(net)}</>] : [],
      held ? [<>外資期貨{netLots(held.futures)}{held.futuresChg != null && `，較前一日${netTurn(held.futures, held.futuresChg)}`}{late(held)}</>] : futuresNote ? [<>外資期貨：{futuresNote}</>] : [],
      ends('tw'),
    ]],
    ['美股', [quote('^GSPC', true), [...quote('^IXIC'), ...quote('^SOX'), ...quote('^DJI')], ends('us')]],
    ['加密貨幣', [
      [...coin('BTC'), ...coin('ETH')],
      mood.fear == null ? [] : [<>恐懼與貪婪指數 <b>{mood.fear}</b>（{fearText(mood.fear)}）{mood.fearWeek != null && `，一週前 ${mood.fearWeek}`}</>],
    ]],
    ['總經', [quote('^TNX', true), [...quote('DX-Y.NYB', true), ...quote('^VIX', true), ...quote('TWD=X', true)]]],
  ].filter(([, parts]) => parts.some((p) => p.length));
  const soon = list.filter((e) => e.when === 'soon');
  const order = (e) => (e.high ? 0 : e.type === 'data' ? 1 : 2);
  const first = [...soon].sort((a, b) => order(a) - order(b)).slice(0, 4).sort((a, b) => a.at - b.at);
  return (
    <Card size="small" title="今天的重點" className="span">
      <dl className="glance">
        {rows.map(([label, parts]) => <div key={label}><dt>{label} {dates[label] > 0 && <span className="muted small">{day(dates[label])}</span>}</dt><dd><Sentences parts={parts} /></dd></div>)}
        <div>
          <dt>未來 48 小時</dt>
          <dd>
            {first.map((e) => <div key={e.key}><span className="muted">{whenOf(e)}</span> {e.title}</div>)}
            {soon.length > first.length && <Button type="link" size="small" className="inline" onClick={() => jumpTo('review-agenda')}>看全部 {soon.length} 項</Button>}
            {!current && <div className="muted">這一週的經濟數據沒有抓到，請自行查證。</div>}
            {current && !soon.length && <span className="muted">行事曆上沒有事件。</span>}
          </dd>
        </div>
      </dl>
    </Card>
  );
}

// 當日最強與最弱的題材各三個，點了看那一類的全部個股
function Topics({ market }) {
  const dispatch = useDispatch();
  const { up, down } = useSelector((s) => s.radar.review.topics[market]);
  const cap = capOf([...up, ...down].map((g) => g.chg));
  return up.length > 0 && (
    <div className="topics">
      {[['最強題材', up], ['最弱題材', [...down].reverse()]].map(([label, list]) => (
        <div key={label}><small className="muted">{label}</small>{list.map((g) => <button key={g.name} type="button" style={{ background: tintOf(g.chg, cap, 34) }} onClick={() => dispatch(showPeers(market, `themes:${g.name}`))}>{g.name} <b>{signed(g.chg, 1)}</b></button>)}</div>
      ))}
    </div>
  );
}
// 三個市場的漲跌有多同步，填在總經那一張的下面
function Links() {
  const { links } = useSelector((s) => s.radar.review);
  const list = [['那斯達克與隔日台股', links.ndxTw], ['比特幣與那斯達克', links.btcNdx], ['比特幣與隔日台股', links.btcTw]].filter(([, v]) => v != null);
  return list.length > 0 && (
    <div className="topics">
      <div><small className="muted">近 30 日連動</small>{list.map(([label, v]) => <span key={label}>{label} <b>{num(v).replace('-', '−')}</b></span>)}<small className="muted">相關係數，1 是完全同步</small></div>
    </div>
  );
}

// 台股與加密貨幣各兩項、美股與總經各四項，這樣排左右才會等高
const BOARDS = { tw: '台股', crypto: '加密貨幣', us: '美股', macro: '總經' };
function Boards() {
  const { gauges } = useSelector((s) => s.radar.review);
  return Object.entries(BOARDS).map(([group, label]) => {
    const list = gauges.filter((g) => g.group === group);
    const date = Math.max(...list.map((g) => g.date));
    return list.length > 0 && (
      <Card key={group} size="small" title={<>{label} <span className="muted small">{day(date)} 收盤</span></>}>
        {list.map((g) => (
          <div key={g.key} className="row board">
            <span className="who"><b>{g.name}</b>{g.date !== date && <span className="muted small"> {day(g.date)}</span>}{g.ma20 != null && g.ma60 != null && <small className="muted">{placeOf(g.close >= g.ma20, g.close >= g.ma60)}</small>}</span>
            <Sparkline values={g.trend} />
            <span className="spans"><small><span className="muted">5 日</span> <GaugeMove gauge={g} span="chg5" /></small><small><span className="muted">20 日</span> <GaugeMove gauge={g} span="chg20" /></small></span>
            <span className="end"><span className="sr">收盤 </span><b>{num(g.close, g.digits)}{g.unit}</b><small><GaugeMove gauge={g} label="1 日" /></small></span>
            {g.live != null && <small className="muted full">{clock.format(Date.parse(g.liveAt))} 價格 {price(g.live)}，24 小時 <Move value={g.live24} /></small>}
          </div>
        ))}
        {group === 'macro' ? <Links /> : <Topics market={group} />}
      </Card>
    );
  });
}

// 依日期分組，同一天的財報合成一行，已經過去的用淡色
const EVENT_TYPES = { data: '數據', earnings: '財報', expiry: '結算', holiday: '休市' };
const dayNumber = (t) => Math.floor((t + 8 * HOUR) / DAY);
const EventTag = ({ event: e }) => <Tag color={e.high ? 'red' : 'default'} style={{ color: 'inherit' }}>{e.high ? '重要' : EVENT_TYPES[e.type]}</Tag>;
function AgendaDay({ date, today, events }) {
  const reports = events.filter((e) => e.type === 'earnings');
  const near = { 0: '今天', 1: '明天' }[date - today];
  return (
    <section className={date === today ? 'today' : ''}>
      <b>{stamp(date * DAY).slice(5, 10)}（{'日一二三四五六'[new Date(date * DAY).getUTCDay()]}）</b>{near && <span className="muted small"> {near}</span>}
      <ul>
        {events.filter((e) => e.type !== 'earnings').map((e) => (
          <li key={e.key} className={e.when === 'past' ? 'past' : ''}>
            <span className="muted">{e.on == null ? stamp(e.at).slice(11) : e.us ? '美東' : ''}</span><EventTag event={e} />
            <span>{e.high ? <b>{e.title}</b> : e.title}{(e.forecast || e.previous) && <small className="muted">預期 {e.forecast || '—'}，前值 {e.previous || '—'}</small>}{e.when === 'past' && <span className="sr">（已過）</span>}</span>
          </li>
        ))}
        {reports.length > 0 && (
          <li className={reports.every((e) => e.when === 'past') ? 'past' : ''}>
            <span /><EventTag event={{ type: 'earnings', high: reports.some((e) => e.high) }} />
            <span>{reports.map((e, i) => <Fragment key={e.key}>{i > 0 && '、'}{e.high ? <b>{e.who}</b> : e.who}{e.estimate && <span className="muted small">（預估）</span>}</Fragment>)}</span>
          </li>
        )}
      </ul>
    </section>
  );
}
function Agenda() {
  const { now, current, list } = useAgenda();
  const days = new Map();
  for (const e of list) days.set(dayNumber(e.on ?? e.at), [...(days.get(dayNumber(e.on ?? e.at)) || []), e]);
  return (
    <Card size="small" title="行事曆（台北時間）" className="span" id="review-agenda">
      <p className="muted small">{current ? '經濟數據只涵蓋本週。' : '這一週的經濟數據沒有抓到，請自行查證。'}台指期與美股的結算日是推算的，遇假日會提前或順延。</p>
      {!list.length && <p className="muted">近期沒有事件。</p>}
      <div className="agenda">{[...days].sort(([a], [b]) => a - b).map(([date, events]) => <AgendaDay key={date} date={date} today={dayNumber(now)} events={events} />)}</div>
    </Card>
  );
}

const TOPICS = { macro: '總經與央行', trade: '產業與監管' };
const TOPIC_FEW = 5;
function Topic({ topic }) {
  const news = useSelector((s) => s.radar.review.news).filter((n) => n.topic === topic);
  const [all, setAll] = useState(false);
  return (
    <Card size="small" title={TOPICS[topic]}>
      <List size="small" dataSource={all ? news : news.slice(0, TOPIC_FEW)} rowKey="key" locale={{ emptyText: '目前沒有消息' }} renderItem={(n) => (
        <List.Item>
          <List.Item.Meta title={n.url ? <Typography.Link href={n.url} target="_blank" rel="noopener noreferrer">{n.title}</Typography.Link> : n.title} description={`${clock.format(n.at)}｜${n.source}`} />
        </List.Item>
      )} />
      {news.length > TOPIC_FEW && <Button type="link" size="small" aria-expanded={all} onClick={() => setAll(!all)}>{all ? '收起' : `看另外 ${news.length - TOPIC_FEW} 則`}</Button>}
    </Card>
  );
}

const SECTIONS = { glance: '重點', boards: '市場', mood: '加密情緒', flows: '台股籌碼', agenda: '行事曆', news: '消息' };
const jumpTo = (id) => document.getElementById(id)?.scrollIntoView({ block: 'start' });
// 一排按鈕，直接跳到這一頁的某一段。段落的 id 是 page-名稱
const Jump = ({ page, parts }) => (
  <nav className="jump span" aria-label="這一頁的段落">
    {Object.entries(parts).map(([id, label]) => <button key={id} type="button" className="pill" onClick={() => jumpTo(`${page}-${id}`)}>{label}</button>)}
  </nav>
);
function Review() {
  const { mood, flows, futuresNote, turnover20, otc } = useSelector((s) => s.radar.review);
  const days = flows.filter((f) => f.total != null);
  const total = (k) => signed(days.reduce((all, f) => all + f[k], 0), 1, '');
  return (
    <div className="review">
      <Brief />
      <Jump page="review" parts={SECTIONS} />
      <div className="span" id="review-glance"><Glance /></div>
      <div className="span pair boards" id="review-boards"><Boards /></div>
      <Card size="small" title={`加密貨幣情緒${mood.at ? `（${clock.format(Date.parse(mood.at))}）` : ''}`} className="span" id="review-mood">
        <div className="regime">
          <Statistic title="恐懼與貪婪指數" value={mood.fear ?? '—'} suffix={<span className="small">{fearText(mood.fear)}{mood.fearWeek != null && `，7 日前 ${mood.fearWeek}`}</span>} />
          <Statistic title="總市值" value={mood.cap == null ? '—' : num(mood.cap / 1e12)} suffix={<span className="small">兆美元 <Move value={mood.capChg} /></span>} />
          <Statistic title="比特幣市占率" value={mood.btc ?? '—'} suffix={mood.btc == null ? '' : '%'} />
          <Statistic title="比特幣資金費率（每 8 小時）" value={signed(mood.funding, 4)} />
        </div>
        {mood.fear != null && (
          <div className="fear" aria-hidden="true">
            <div>{mood.fearWeek != null && <i className="was" style={{ left: `${mood.fearWeek}%` }} />}<i style={{ left: `${mood.fear}%` }} /></div>
            <p className="muted small"><span>0 極度恐懼</span><span>實心是最新，空心是 7 日前</span><span>極度貪婪 100</span></p>
          </div>
        )}
      </Card>
      <Card size="small" title="台股籌碼（億元）" className="span" id="review-flows">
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
        {futuresNote && <p className="small">{futuresNote}。查詢：<Typography.Link href="https://www.taifex.com.tw/cht/3/futContractsDate" target="_blank" rel="noopener noreferrer">期交所三大法人</Typography.Link></p>}
        <p className="muted small">
          {days.length > 1 && `近 ${days.length} 日合計：外資 ${total('foreign')}、投信 ${total('trust')}、自營商 ${total('dealer')}。`}
          {turnover20 != null && `成交值 20 日均值 ${num(turnover20, 0)}。`}
          {otc && `上櫃 ${day(otc.date)}：外資 ${signed(otc.foreign, 1, '')}、投信 ${signed(otc.trust, 1, '')}、自營商 ${signed(otc.dealer, 1, '')}。`}
          {!futuresNote && flows[0]?.total != null && flows[0].futures == null && '外資期貨隔天才有數字。'}
        </p>
      </Card>
      <Agenda />
      <div className="span pair" id="review-news">{Object.keys(TOPICS).map((topic) => <Topic key={topic} topic={topic} />)}</div>
    </div>
  );
}

/* ========== 畫面：規則回測 ========== */
const INDEX_NAMES = { tw: '加權指數', us: 'S&P 500', crypto: '比特幣' };
const VERDICTS = { better: ['贏過平均', 'blue'], worse: ['輸給平均', 'orange'], even: ['差不多', 'default'], few: ['次數太少', 'default'] };
// 差距與誤差範圍畫成一個點和一條線，中間的直線是和平均一樣
function GapBar({ edge, err, reach, verdict }) {
  const at = (v) => 50 + 50 * Math.max(-1, Math.min(1, v / reach));
  return (
    <span className={`gap-bar ${verdict}`} aria-hidden="true">
      <i style={{ left: `${at(edge - err)}%`, right: `${100 - at(edge + err)}%` }} />
      <b style={{ left: `${at(edge)}%` }} />
    </span>
  );
}

// 先碰到停損、都沒碰到、先碰到目標各占多少
const ENDS = [['stop', '停損'], ['none', '都沒碰到'], ['goal', '目標']];
const EndsBar = ({ r }) => (
  <span className="ends">
    <span className="ends-bar" aria-hidden="true">{ENDS.map(([key]) => r[key] > 0 && <i key={key} className={key} style={{ flexGrow: r[key] }} />)}</span>
    <span className="small">{ENDS.map(([key, label]) => <span key={key}><i className={key} />{label} <b>{num(r[key], 0)}%</b></span>)}</span>
  </span>
);
const HALVES = [[true, '大盤在季線之上'], [false, '大盤在季線之下']];

function Backtest() {
  const dispatch = useDispatch();
  const { market, rules, screen } = useSelector(selectUi);
  const saved = useSelector((s) => s.extras.screens);
  const closes = useSelector((s) => s.radar.closes);
  const total = useSelector((s) => s.radar.regimes[market]?.total ?? 0);
  const hot = useSelector((s) => hasMore(s, market)); // 只有熱門的有整批的日線
  const whole = hot ? HOT[market] : '全部';
  const history = useSelector(selectHistories)(market);
  const past = useSelector((s) => s.past);
  const [exit, setExit] = useState(false); // 照停損與目標出場，還是持有固定的天數
  const [split, setSplit] = useState(false); // 大盤強和弱的時候分開看
  const [hold, setHold] = useState(HOLDS[2]);
  const [limit, setLimit] = useState(WAITS[2]);
  const chipAt = useMemo(() => (past.status === 'ready' ? pastChips(past, closes) : null), [past, closes]);
  const sets = useMemo(() => {
    const own = [...saved];
    const same = own.find((x) => x.name === screen && JSON.stringify(x.rules) === JSON.stringify(rules));
    if (rules.length && !same) own.unshift({ name: '目前的條件', rules });
    const mine = own.map(({ name, rules: all }) => {
      const on = rulesFor(all, market);
      const usable = on.filter(({ key }) => !CONDITIONS[key].now || CONDITIONS[key].past);
      const left = on.filter((r) => !usable.includes(r));
      const chips = usable.some(({ key }) => CONDITIONS[key].past);
      const note = [usable.map(ruleText).join('、'), left.length > 0 && `沒有算進去：${left.map(ruleText).join('、')}`].filter(Boolean).join('。');
      const ready = usable.length && (!chips || chipAt);
      return { key: `own ${name}`, name, note, chips, match: ready ? (s, x) => meets(s, usable, chips ? { chip: chipAt(x) } : null) : null };
    });
    return [
      { key: 'all', name: '內建的候選規則', note: `分數 ${PASS} 以上，而且是下面三種型態`, match: (s) => s.candidate },
      ...CANDIDATE_SETUPS.map((setup) => ({ key: setup, name: `候選中的「${setup}」`, match: (s) => s.candidate && s.setup === setup })),
      ...mine,
    ];
  }, [market, rules, saved, screen, chipAt]);
  const chips = sets.some((x) => x.chips);
  useEffect(() => { if (chips) dispatch(loadPast()); }, [dispatch, chips]);
  const days = useMemo(() => (exit ? exitsOf(history, closes, limit) : history), [exit, history, closes, limit]);
  const shown = useMemo(() => {
    const run = (list, match) => (exit ? exitTest(list, match, limit) : backtest(list, match).find((t) => t.hold === hold));
    return sets.flatMap(({ match, ...set }) => {
      if (!match || !split) return [{ ...set, r: match && run(days, match) }];
      return HALVES.map(([strong, half], i) => ({ ...set, key: `${set.key} ${half}`, half, again: i > 0, r: run(days.filter((x) => x.strong === strong), match) }));
    });
  }, [sets, days, exit, split, hold, limit]);
  if (!history.length) return <p className="gap">這個市場的資料暫時無法讀取，不能回測。</p>;
  // 次數太少的誤差通常很大，不用它決定刻度，其他幾條才看得清楚
  const sized = shown.filter(({ r }) => r?.edge != null);
  const firm = sized.filter(({ r }) => r.verdict !== 'few');
  const reach = Math.max(1, ...(firm.length ? firm : sized).map(({ r }) => Math.abs(r.edge) + r.err)) * 1.05;
  const open = () => { dispatch(setTab('radar')); dispatch(setEditing(true)); };
  const strong = history.filter((x) => x.strong).length;
  const index = INDEX_NAMES[market];
  return (
    <>
      <p className="gap">
        把規則套回過去：從 {fullDay(last(history).date)} 到 {fullDay(history[0].date)}，每 {SAMPLE} 個交易日看一次當天收盤後符合的個股，
        {exit ? `假設用收盤價買進，之後先碰到停損（跌 ${STOP} 倍 ATR）還是目標（漲 ${GOAL} 倍 ATR）。最多等 ${limit} 個交易日，再和同一天${whole} ${total} 檔用同樣方法的平均比。` : `${hold} 個交易日後漲跌多少，再和同一天${whole} ${total} 檔的平均比。`}
        {split && `${index}收在季線（60 日均線）之上的有 ${strong} 天，之下的有 ${history.length - strong} 天。`}
      </p>
      <Card size="small" className="gap">
        <div className="toolbar tests">
          <Segmented aria-label="怎麼結算" value={exit} onChange={setExit} options={[{ value: false, label: '持有固定天數' }, { value: true, label: '停損與目標' }]} />
          <span>{exit ? '最多等' : '持有'} <Segmented aria-label={exit ? '最多等幾個交易日' : '持有幾個交易日'} value={exit ? limit : hold} onChange={exit ? setLimit : setHold} options={(exit ? WAITS : HOLDS).map((value) => ({ value, label: String(value) }))} /> 個交易日</span>
          <span>大盤 <Segmented aria-label="大盤強和弱的時候要不要分開看" value={split} onChange={setSplit} options={[{ value: false, label: '全部日子' }, { value: true, label: '分強弱看' }]} /></span>
          <Button className="push" icon={<Icon name="tune" />} onClick={open}>{saved.length || rules.length ? '修改自訂條件' : '加入自己的條件'}</Button>
        </div>
        <List dataSource={shown} rowKey="key"
          header={exit ? <div className="row test exits head" aria-hidden="true"><span>規則</span><span>結論</span><span>先碰到哪一個</span><span className="end">平均賺賠</span><span className="end">全部的平均</span><span className="end">平均幾天</span></div>
            : <div className="row test head" aria-hidden="true"><span>規則</span><span>結論</span><span className="end">符合的平均</span><span className="end">全部的平均</span><span>差距與誤差（百分點）</span><span className="end">上漲比例</span></div>}
          renderItem={({ name, note, chips: late, half, again, r }) => (
            <List.Item className={`flat${again ? ' again' : ''}`}>
              <div className={`row test${exit ? ' exits' : ''}`}>
                <span className="who"><b className={again ? 'sr' : ''}>{name}</b>{note && !again && <small className="muted">{note}</small>}{half && <small>{half}</small>}{r?.edge != null && <small className="muted">{r.dates} 天、{num(r.count, 0)} 檔次</small>}</span>
                {r?.edge == null ? <span className="muted small rest">{r ? `符合的日子只有 ${r.dates} 天，不能計算。` : !late ? '這組條件都沒有過去的資料，不能回測。' : past.status === 'failed' ? <>{past.error}。<button type="button" className="link" onClick={() => dispatch(loadPast())}>再試一次</button></> : '正在下載過去的籌碼…'}</span> : exit ? (
                  <>
                    <span className="verdict"><Tag color={VERDICTS[r.verdict][1]} style={{ color: 'inherit' }}>{VERDICTS[r.verdict][0]}</Tag><small className="muted"><span className="sr">差距與誤差 </span>{signed(r.edge, 1, '')} ± {num(r.err, 1)}</small></span>
                    <EndsBar r={r} />
                    <span className="end"><small className="lab">平均賺賠</small><Move value={r.avg} digits={1} /></span>
                    <span className="end"><small className="lab">全部的平均</small><Move value={r.pool} digits={1} /></span>
                    <span className="end"><small className="lab">平均幾天</small>{num(r.days, 0)} 天</span>
                  </>
                ) : (
                  <>
                    <span className="verdict"><Tag color={VERDICTS[r.verdict][1]} style={{ color: 'inherit' }}>{VERDICTS[r.verdict][0]}</Tag></span>
                    <span className="end"><small className="lab">符合的平均</small><Move value={r.avg} digits={1} /></span>
                    <span className="end"><small className="lab">全部的平均</small><Move value={r.pool} digits={1} /></span>
                    <span className="gap-cell"><small className="lab">差距與誤差（百分點）</small><GapBar edge={r.edge} err={r.err} reach={reach} verdict={r.verdict} /><span><b>{signed(r.edge, 1, '')}</b> <span className="muted small">± {num(r.err, 1)}</span></span></span>
                    <span className="end"><small className="lab">上漲比例</small>{num(r.win, 0)}%</span>
                  </>
                )}
              </div>
            </List.Item>
          )} />
      </Card>
      <ul className="muted small notes">
        {exit ? (
          <>
            <li>目標的距離是停損的 {GOAL / STOP} 倍，所以先碰到目標的次數超過停損的一半，合起來大致上就是賺的。</li>
            <li>開盤就跳過停損或目標時用開盤價計算。同一天兩個價位都碰到，日線看不出先後，一律當成先碰到停損。等了 {limit} 個交易日都沒碰到，就用那天的收盤價結算。</li>
            <li>結論下面的數字是和全部平均的差距與誤差範圍，單位是百分點。差距比誤差大，才算「贏過平均」或「輸給平均」；否則是「差不多」，差距可能只是碰巧。等的天數越長，互不重疊的期間越少，越容易是「次數太少」。</li>
          </>
        ) : <li>差距圖中間的直線代表和平均一樣，點是差距，橫線是誤差範圍。橫線沒有碰到直線，才算「贏過平均」或「輸給平均」；碰到了就是「差不多」，差距可能只是碰巧。</li>}
        {split && <li>強和弱的日子各自和同一天的平均比，所以比的是規則在那種日子有沒有用，不是大盤本身的漲跌。</li>}
        {chips && past.days.length > 0 && <li>法人與融資在收盤後才公布，所以每一天只用到前一個交易日的籌碼。籌碼紀錄從 {fullDay(past.days[0])} 開始，更早的日子不算。</li>}
        <li>試的條件越多，越容易碰巧找到一組看起來有效的。</li>
        {hot && <li>{MARKETS[market]}只用{HOT[market]}回測，因為其他的日線點開才下載，沒有整批放在這一頁。</li>}
        <li>名單是用現在追蹤的個股往回算，已經下市或退出名單的不在裡面，所以兩邊的平均都會偏高。差距受的影響比較小。</li>
        <li>沒有計入股利、手續費與稅{exit && '，除息當天的下跌也可能算成碰到停損'}。處置股、基本面與除權息日沒有留下過去的資料，不能回測。過去的成績不代表之後也會一樣。</li>
      </ul>
    </>
  );
}

/* ========== 畫面：型態說明 ========== */
// 判斷的順序和 rate() 相同，先符合哪一個就是哪一個
const SETUP_NOTES = {
  過熱: '收盤比月線高出 3 倍 ATR 以上，或 RSI 超過 80。漲得太急，分數會扣 15 分。',
  空頭走勢: '收盤在月線之下，月線也在季線之下。',
  帶量突破: '近 3 天有一天收盤突破更早 20 天的最高價，那天的量至少是 20 日均量的 1.3 倍，而且現在還在那個高點與月線之上。',
  拉回月線: '多頭趨勢（收盤與月線都在季線之上，季線上揚）裡，近 3 天的低點回到月線附近，收盤守在月線之上。附近是指離月線 0.5 倍 ATR 以內。',
  多頭續強: '多頭趨勢裡，5 日線 > 10 日線 > 月線，沒有拉回到月線附近。',
  低檔轉強: '5 天前 5 日線還在月線之下，現在已經穿到上面，收盤也在月線之上。',
  無明確型態: '以上都不符合。',
};
const GUIDE_HOLD = last(HOLDS);
function GuideList() {
  const dispatch = useDispatch();
  const { market, setup } = useSelector((s) => s.ui.guide);
  const histories = useSelector(selectHistories);
  const hot = useSelector((s) => hasMore(s, market));
  const [tests, setTests] = useState(null); // 先顯示文字，成績算好再補上
  useEffect(() => {
    const timer = setTimeout(() => {
      const history = histories(market);
      setTests(Object.fromEntries(Object.keys(SETUP_NOTES).map((name) => [name, backtest(history, (s) => s.setup === name).find((r) => r.hold === GUIDE_HOLD)])));
    }, 50);
    return () => clearTimeout(timer);
  }, [histories, market]);
  const result = (r) => {
    if (!r) return <span className="muted small">計算中…</span>;
    if (r.edge == null) return <span className="muted small">過去一年很少出現，不能計算</span>;
    return <><Tag color={VERDICTS[r.verdict][1]} style={{ color: 'inherit' }}>{VERDICTS[r.verdict][0]}</Tag><span><Move value={r.avg} digits={1} /> <span className="muted small">全部平均 {signed(r.pool, 1)}</span></span></>;
  };
  return (
    <div className="guide">
      <p>每檔個股每天依收盤分到一種型態，由上往下看，先符合哪一個就是哪一個。</p>
      <ul>
        <li className="guide-head muted small" aria-hidden="true"><span>型態</span><span>怎麼判斷</span><span>{MARKETS[market]}過去出現後 {GUIDE_HOLD} 個交易日</span></li>
        {Object.entries(SETUP_NOTES).map(([name, note]) => (
          <li key={name} className={name === setup ? 'on' : ''}>
            <span><Setup name={name} />{CANDIDATE_SETUPS.includes(name) && <small className="muted">可列入候選</small>}</span>
            <span>{note}</span>
            <span className="guide-past"><span className="lab">{MARKETS[market]}過去出現後 {GUIDE_HOLD} 個交易日</span>{result(tests?.[name])}</span>
          </li>
        ))}
      </ul>
      <p className="muted small">ATR 是平均每天的波動幅度，月線是 20 日均線，季線是 60 日均線。候選股是型態可列入、分數又在 {PASS} 分以上的個股。這裡的過去成績{hot && `只用${HOT[market]}計算，`}不看分數，也不代表之後會一樣。</p>
      <Button icon={<Icon name="rewind" />} onClick={() => dispatch(showTests(market))}>看規則回測</Button>
    </div>
  );
}
function SetupGuide() {
  const dispatch = useDispatch();
  const open = useSelector((s) => s.ui.guide.open);
  return <Modal open={open} onCancel={() => dispatch(closeGuide())} footer={null} title="型態說明" width={860} destroyOnHidden><GuideList /></Modal>;
}

/* ========== 畫面：成績與回測 ========== */
const PROOFS = [[false, 'list', '每天的紀錄', '名單選出來以後，實際漲跌多少'], [true, 'rewind', '規則回測', '把規則套回過去，看有沒有贏過平均']]
  .map(([value, icon, label, about]) => ({ value, label: <><Icon name={icon} /><span><b>{label}</b><small>{about}</small></span></> }));
function Proof() {
  const dispatch = useDispatch();
  const { proof } = useSelector(selectUi);
  return (
    <>
      <Segmented block aria-label="要看哪一種" value={proof} onChange={(v) => dispatch(setProof(v))} options={PROOFS} className="gap proofs" />
      {proof ? <Backtest /> : <Track />}
    </>
  );
}
const TRACK_ROWS = 20;
// 還沒有成績的時候，寫第一份名單還要等幾天
const Filling = ({ done, hold }) => (done < hold ? (
  <><p className="muted small">第一份名單過了 {done} 個交易日，還差 {hold - done} 個。</p><div className="filling" aria-hidden="true"><i style={{ width: `${(100 * done) / hold}%` }} /></div></>
) : <p className="muted small">還沒有滿 {hold} 個交易日的名單。</p>);
function Track() {
  const { market } = useSelector(selectUi);
  const days = useSelector((s) => s.radar.tracks[market]) || [];
  const lost = useSelector((s) => s.radar.lost.includes('macro'));
  const hot = useSelector((s) => hasMore(s, market));
  const dates = useSelector((s) => s.radar.closes[s.radar.benches[market]]?.d);
  const passed = days.length && dates ? dates.filter((d) => d > last(days).d).length : 0;
  const summary = trackSummary(days);
  const index = INDEX_NAMES[market];
  let lead = '還沒有紀錄。每日更新第一次執行後，就會從那一天開始記。';
  if (lost) lead = '這次沒有載入候選紀錄。';
  else if (days.length) lead = `${MARKETS[market]}從 ${fullDay(last(days).d)} 開始記錄，目前有 ${days.length} 份名單${summary[0].lists ? `，其中 ${summary[0].lists} 份已滿 ${HOLDS[0]} 個交易日` : `。滿 ${HOLDS[0]} 個交易日後會出現第一筆成績`}。`;
  return (
    <>
      <p className="gap">{lead}</p>
      {days.length > 0 && (
        <>
          <div className="tracks">
            {summary.map((r) => (
              <Card key={r.hold} size="small" title={`${r.hold} 個交易日後`}>
                {!r.lists ? <Filling done={passed} hold={r.hold} /> : (
                  <>
                    <div className="regime">
                      <Statistic title="候選股平均" value={signed(r.avg, 1)} />
                      <Statistic title={`同期${index}`} value={signed(r.index, 1)} />
                      <Statistic title="差距" value={signed(r.edge, 1, '')} suffix={<span className="small">個百分點</span>} />
                      <Statistic title="上漲的比例" value={num(r.win, 0)} suffix={r.win == null ? '' : '%'} />
                    </div>
                    <p className="muted small">{r.lists} 份名單、共 {num(r.names, 0)} 檔次，其中 {num(r.better, 0)}% 的名單贏過大盤。</p>
                  </>
                )}
              </Card>
            ))}
          </div>
          <Card size="small" title="每天記下的名單" className="gap">
            <List dataSource={days.slice(0, TRACK_ROWS)} rowKey="d"
              header={<div className="row track head" aria-hidden="true"><span>日期</span><span className="end">檔數</span>{HOLDS.map((h) => <span key={h} className="end">{h} 日後</span>)}</div>}
              renderItem={(r) => (
                <List.Item className="flat">
                  <div className="row track">
                    <b>{day(r.d)}</b><span className="end"><span className="sr">檔數 </span>{r.n}</span>
                    {HOLDS.map((h) => <span key={h} className="end">{r[`a${h}`] == null ? <span className="muted">未滿</span> : <><Move label={`${h} 日後`} value={r[`a${h}`]} digits={1} /><small className="muted">大盤 {signed(r[`b${h}`], 1)}</small></>}</span>)}
                  </div>
                </List.Item>
              )} />
          </Card>
        </>
      )}
      <ul className="muted small notes">
        <li>每天更新後，把當天的候選名單與收盤記下來，之後不再改動，滿 {HOLDS.join('、')} 個交易日就和{index}比較一次。</li>
        {hot && <li>{MARKETS[market]}記的是{HOT[market]}裡的候選，不是全部。</li>}
        <li>紀錄從這個功能上線那天開始，不會往前補，因為事後重做的名單會用到今天的股票池。之後大跌或離開股票池的個股也算在內。</li>
        <li>沒有計入股利、手續費與稅。過去的成績不代表之後也會一樣。</li>
      </ul>
    </>
  );
}

/* ========== 畫面：個股 ========== */
const AMOUNTS = { tw: '例如 10,000', us: '例如 300', crypto: '例如 300' };
// 進場與停損留空時，用最新收盤與停損參考
function PositionSize({ stock: s, column = { xs: 1, sm: 2 } }) {
  const dispatch = useDispatch();
  const risk = useSelector((x) => x.ui.risk[s.market]);
  const [entry, setEntry] = useState('');
  const [stop, setStop] = useState('');
  const unit = UNITS[s.market];
  const money = (v) => `${v.toLocaleString('zh-TW', { maximumFractionDigits: v >= 1000 ? 0 : 2 })} ${unit}`;
  const [amount, from, to] = [risk, entry, stop].map(costOf);
  const size = positionSize({ risk: amount, entry: from ?? s.close, stop: to ?? s.stop, goal: s.target, market: s.market });
  const fields = [
    ['risk', `這筆最多願意虧（${unit}）`, risk, (v) => dispatch(setRisk({ [s.market]: v })), AMOUNTS[s.market]],
    ['entry', '進場價', entry, setEntry, `收盤 ${price(s.close)}`],
    ['stop', '停損價', stop, setStop, `停損參考 ${price(s.stop)}`],
  ];
  let note = null;
  if ([amount, from, to].includes(undefined)) note = '請填大於 0 的數字。';
  else if (size.state === 'blank') note = '填入金額後，這裡會列出最多幾股、需要多少資金。';
  else if (size.state === 'above') note = '停損價要低於進場價。';
  else if (size.state === 'small') note = `金額不夠買 1 股：每股到停損就差 ${money(size.each)}。`;
  let count = '';
  if (size.state === 'ok') {
    count = s.market === 'crypto' ? `${size.count.toLocaleString('zh-TW', { maximumFractionDigits: 8 })} ${s.symbol}` : `${num(size.count, 0)} 股`;
    if (s.market === 'tw') count += size.count < 1000 ? '（零股）' : `（${num(Math.floor(size.count / 1000), 0)} 張${size.count % 1000 ? `又 ${size.count % 1000} 股` : ''}）`;
  }
  return (
    <section className="stack">
      <Typography.Title level={5}>部位試算</Typography.Title>
      <div className="manual short">
        {fields.map(([id, label, value, change, hint]) => (
          <div key={id}>
            <label htmlFor={`size-${id}`}>{label}</label>
            <Input id={`size-${id}`} value={value} inputMode="decimal" autoComplete="off" maxLength={14} placeholder={hint} onChange={(e) => change(e.target.value)} />
          </div>
        ))}
      </div>
      <div role="status">
        {note ? <p className="muted small">{note}</p> : (
          <Descriptions size="small" column={column} items={[
            { key: 'count', label: '最多', children: <b>{count}</b> },
            { key: 'cost', label: '需要資金', children: money(size.cost) },
            { key: 'loss', label: '碰到停損約虧', children: money(size.loss) },
            ...(size.gain == null ? [] : [{ key: 'gain', label: '到目標參考約賺', children: <span><span className="keep">{money(size.gain)}</span><span className="keep">（賺賠比 {num(size.ratio, 1)} 比 1）</span></span> }]),
          ]} />
        )}
      </div>
      <p className="muted small">只是把數字相除，沒有計入手續費與稅，跳空時虧損可能更大，也不是買賣建議。</p>
    </section>
  );
}

const CHIP_ROWS = 10;
function Chips({ stock: s }) {
  const held = useSelector((x) => heldOf(x, s));
  const bars = useSelector((x) => barsOf(x, s.key));
  const lost = useSelector((x) => !s.wide && x.radar.lost.includes('macro'));
  const rows = useMemo(() => (bars ? chipsOf(held, bars) : []), [held, bars]);
  if (!bars) return <Waiting stock={s} what="籌碼" />;
  if (!rows.length) return <p className="muted small">{lost ? '籌碼的資料暫時無法讀取。' : '沒有這檔股票的籌碼資料。'}</p>;
  const sum5 = chipSummary(rows);
  const lots = (v) => <span className="keep"><Move value={v} digits={0} unit=" 張" /></span>;
  const side = (key, label) => {
    const { lots: net, share, streak } = sum5[key];
    return { key, label, children: <div>{lots(net)} <span className="muted small">{share != null && <span className="keep">占成交量 {num(Math.abs(share), 1)}%</span>}{Math.abs(streak) > 1 && <span className="keep">，連 {Math.abs(streak)} 天{streak > 0 ? '買超' : '賣超'}</span>}</span></div> };
  };
  const moved = (v) => (v == null ? '' : `　${sum5.span} 日 ${signed(v, 0, '')}`);
  const cells = [['foreign', '外資'], ['trust', '投信'], ['dealer', '自營商'], ['total', '合計', 'wide']];
  return (
    <>
      <p className="muted small">{sum5.days > 0 && `買賣超是近 ${sum5.days} 個交易日合計，到 ${day(sum5.date)}。`}{sum5.marginDate ? `融資融券到 ${day(sum5.marginDate)}。` : '這檔不能融資融券，或還沒有資料。'}單位是張。</p>
      <Descriptions size="small" column={{ xs: 1, sm: 2 }} items={[
        ...(sum5.days ? [side('foreign', '外資'), side('trust', '投信'), side('dealer', '自營商'), side('total', '三大法人合計')] : []),
        ...(sum5.long == null ? [] : [
          { key: 'long', label: '融資餘額', children: <><span className="keep">{num(sum5.long, 0)}</span><span className="muted small">{moved(sum5.longChg)}</span></> },
          { key: 'short', label: '融券餘額', children: <><span className="keep">{num(sum5.short, 0)}</span><span className="muted small">{moved(sum5.shortChg)}{sum5.ratio != null && `，券資比 ${num(sum5.ratio, 1)}%`}</span></> },
        ]),
      ]} />
      <List size="small" dataSource={rows.slice(0, CHIP_ROWS)} rowKey="date"
        header={<div className="row chip head" aria-hidden="true"><span>日期</span><span className="end wide">漲跌</span>{cells.map(([k, label, c = '']) => <span key={k} className={`end ${c}`}>{label}</span>)}<span className="end">融資</span><span className="end wide">融券</span></div>}
        renderItem={(r) => (
          <List.Item className="flat">
            <div className="row chip">
              <b>{day(r.date)}</b><span className="end wide"><Move label="漲跌" value={r.chg} /></span>
              {cells.map(([k, label, c = '']) => <span key={k} className={`end ${c}`}><Move label={label} value={r[k]} digits={0} unit="" /></span>)}
              <span className="end"><span className="sr">融資 </span>{num(r.long, 0)}</span><span className="end wide"><span className="sr">融券 </span>{num(r.short, 0)}</span>
            </div>
          </List.Item>
        )} />
    </>
  );
}

const FactList = ({ items, five }) => <dl className={five ? 'facts five' : 'facts'}>{items.map(({ key, label, value, off }) => <div key={key}><dt>{label}</dt><dd>{value}{off && <small>{off}</small>}</dd></div>)}</dl>;
// 金額大，用億或萬表示
const hundredMillion = (v) => (v >= 1e8 ? `${num(v / 1e8, v >= 1e10 ? 0 : 1)} 億元` : `${num(v / 1e4, 0)} 萬元`);
// 整頁（wide）和上方的重點數字排法相同，右側預覽用表格
function Basics({ stock: s, wide = false }) {
  const b = useSelector((x) => (s.wide ? x.deep[s.key]?.basics : x.radar.basics[s.symbol]));
  const lost = useSelector((x) => !s.wide && x.radar.lost.includes('macro'));
  const none = useSelector((x) => !s.wide && selectNoBasics(x));
  if (b === undefined && s.wide) return <Waiting stock={s} what="基本面" />;
  if (!b) return <p className="muted small">{lost ? '基本面的資料暫時無法讀取。' : none ? '還沒有基本面資料，下一次每日更新後會出現。' : '沒有這檔股票的基本面資料。'}</p>;
  const { sales, report, held } = b;
  const plain = (v, digits) => num(v, digits).replace('-', '−');
  const week = (v, digits) => (v == null ? null : <span className="muted">比上週 {signed(v, digits, '')}</span>);
  const items = [
    ...(b.valued ? [
      { key: 'pe', label: '本益比', value: b.pe == null ? '—' : `${num(b.pe)} 倍`, off: b.pe == null && <span className="muted">虧損或沒有資料</span> },
      { key: 'yield', label: '殖利率', value: b.yield == null ? '—' : `${num(b.yield)}%` },
      { key: 'pb', label: '股價淨值比', value: b.pb == null ? '—' : `${num(b.pb)} 倍` },
    ] : []),
    ...(report ? [
      { key: 'eps', label: `${quarterText(report.quarter)}每股盈餘`, value: `${plain(report.eps, 2)} 元`, off: report.was != null && <span className="muted">去年同期 {plain(report.was, 2)}</span> },
      { key: 'margin', label: '營業利益率', value: report.margin == null ? '—' : `${plain(report.margin, 1)}%` },
    ] : []),
    ...(sales ? [
      { key: 'sales', label: `${monthText(sales.month)}營收`, value: hundredMillion(sales.amount), off: <span className="muted">月增 <Move value={sales.mom} digits={1} /></span> },
      { key: 'yoy', label: '比去年同月', value: <Move value={sales.yoy} digits={1} />, off: <span className="muted">今年累計 <Move value={sales.ytd} digits={1} /></span> },
    ] : []),
    ...(held ? [
      { key: 'big', label: '大戶（超過 400 張）持股', value: `${num(held.big, 1)}%`, off: week(held.bigChg, 2) },
      { key: 'top', label: '超過 1,000 張的持股', value: `${num(held.top, 1)}%`, off: week(held.topChg, 2) },
      { key: 'people', label: '股東人數', value: `${num(held.people, 0)} 人`, off: week(held.peopleChg, 0) },
    ] : []),
  ];
  const dated = [b.valued && `本益比、殖利率與淨值比到 ${day(b.valued)}`, held && `持股分布是 ${day(held.day)} 那一週`].filter(Boolean).join('，');
  return (
    <>
      {wide ? <FactList items={items} five /> : <Descriptions size="small" bordered column={{ xs: 1, sm: 2 }} items={items.map(({ key, label, value, off }) => ({ key, label, children: <><span className="keep">{value}</span>{off && <> <small className="keep">{off}</small></>}</> }))} />}
      {dated && <p className="muted small">{dated}。大戶是集保帳戶的持股合計，包含公司派、外資與基金。</p>}
    </>
  );
}

// 這個市場整份沒有載入時，不能說成「沒有公布」
function useDateRows(s) {
  const { dividends, results } = useSelector((x) => x.radar.dates);
  const dates = useDates(s);
  if (!dates) return [];
  const { next, result, past: [latest] } = dates;
  const text = (x, lead = '') => <><span className="keep">{lead}{fullDay(x.day)}</span> <span className="keep">{dividendName(x)}{cashOf(x, s.market)}</span></>;
  let report = '—';
  if (result) report = `${fullDay(result.day)}${result.estimate ? '（預估）' : ''}`;
  else if (results.markets.includes(datesIn(s))) report = '60 天內沒有公布';
  else if (s.wide) report = '沒有資料';
  let dividend = '—';
  if (next) dividend = text(next);
  else if (latest) dividend = text(latest, '上次 ');
  else if (dividends.markets.includes(datesIn(s))) dividend = '近一年沒有';
  return [{ key: 'report', label: '財報或法說會', value: report }, { key: 'dividend', label: '除權息日', value: dividend }];
}

const unrated = (s, lost) => (s.market === 'crypto' ? '加密貨幣沒有銀行評級' : s.wide ? '法人評級只整理熱門股' : lost ? '法人評級的資料暫時無法讀取' : '沒有公開的法人評級');
function Ratings({ stock, column = { xs: 1, sm: 2 }, rows = 5 }) {
  const r = useSelector((s) => s.radar.ratings[stock.key]);
  const lost = useSelector((s) => s.radar.lost.includes('ratings'));
  if (!r) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={unrated(stock, lost)} />;
  const unit = stock.market === 'tw' ? ' 元' : ' 美元';
  return (
    <>
      <Descriptions size="small" column={column} items={[
        { key: 'grade', label: '共識', children: r.grade ? `${r.grade}（平均 ${num(r.avg)}，${r.voters} 人）` : '—' },
        { key: 'target', label: '平均目標價', children: r.target == null ? '—' : <>{price(r.target)}{unit}（<Move value={100 * (r.target / stock.close - 1)} digits={1} />）</> },
        { key: 'range', label: '目標價區間', children: r.low == null || r.high == null ? '—' : `${price(r.low)} 到 ${price(r.high)}` },
      ]} />
      {r.calls.length > 0 && (
        <List size="small" dataSource={r.calls} rowKey={(c) => `${c.firm}-${c.date}`} pagination={r.calls.length > rows && { pageSize: rows, size: 'small', showSizeChanger: false }}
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

// 個股明細的各個區塊，右側預覽和整頁共用
function StockLinks({ stock: s, children }) {
  const dispatch = useDispatch();
  const watched = useSelector(selectWatched);
  const url = quoteUrl(s);
  return (
    <Flex gap={12} align="center" wrap>
      <Button aria-pressed={watched.has(s.key)} onClick={() => dispatch(toggleWatch(s))}>{watched.has(s.key) ? '★ 已在自選股' : '☆ 加入自選股'}</Button>
      {url && <Typography.Link href={url} target="_blank" rel="noopener noreferrer">到 Yahoo 看盤中報價</Typography.Link>}
      {children}
    </Flex>
  );
}
const StockNotes = ({ stock }) => <>{stock.market === 'crypto' && <LiveBar stock={stock} />}<BanNotice stock={stock} /><DateNotice stock={stock} />{stock.atrp < CALM && <Alert type="info" showIcon title={calmText(stock)} />}</>;
// 這一檔屬於哪些類股，點了看同一類的全部個股
function Tags({ stock: s }) {
  const dispatch = useDispatch();
  return (
    <div className="tags">
      {tagsOf(s).map(([dim, names]) => (
        <span key={dim}><small className="muted">{DIMENSIONS[dim]}</small>{names.map((name) => <button key={name} type="button" title={`看${DIMENSIONS[dim]}「${name}」的全部個股`} onClick={() => dispatch(showPeers(s.market, `${dim}:${name}`))}>{name}</button>)}</span>
      ))}
    </div>
  );
}

// off 是這個價位離收盤多遠
const levelRows = (s) => {
  const off = (v) => <Move value={100 * (v / s.close - 1)} digits={1} />;
  return [
    { key: 'stop', label: '停損（2 倍 ATR）', value: price(s.stop), off: off(s.stop) },
    { key: 'target', label: '目標（4 倍 ATR）', value: price(s.target), off: off(s.target) },
    { key: 'hi20', label: '20 日高', value: price(s.hi20), off: off(s.hi20) },
    { key: 'lo20', label: '20 日低', value: price(s.lo20), off: off(s.lo20) },
    { key: 'rs20', label: '20 日相對基準', value: <Move value={s.rs20} digits={1} unit=" 個百分點" /> },
    { key: 'rs60', label: '60 日相對基準', value: <Move value={s.rs60} digits={1} unit=" 個百分點" /> },
    { key: 'rsi', label: 'RSI 14', value: num(s.rsi, 1) },
    { key: 'kd', label: 'K／D', value: `${num(s.k, 1)}／${num(s.d, 1)}` },
    { key: 'volr', label: '量比（5 日／20 日）', value: num(s.volr) },
    { key: 'atr', label: '平均每日波幅', value: `${num(s.atrp, 1)}%` },
  ];
};

function Levels({ stock }) {
  const dates = useDateRows(stock);
  const table = (rows) => ({ size: 'small', bordered: true, column: { xs: 1, sm: 2 }, items: rows.map(({ key, label, value, off }) => ({ key, label, children: off ? <>{value}（{off}）</> : value })) });
  return (
    <>
      <Descriptions title="參考價位與指標" {...table(levelRows(stock))} />
      {dates.length > 0 && <Descriptions {...table(dates)} />}
    </>
  );
}

// 整頁上方的一排重點數字
function Facts({ stock }) {
  const dates = useDateRows(stock);
  return <FactList items={[...levelRows(stock), ...dates]} five={!dates.length} />;
}

const ScoreList = ({ stock: s }) => (
  <List size="small" header={<Flex justify="space-between"><b>評分明細</b><b>{s.score} 分</b></Flex>} dataSource={RULES} rowKey={([, label]) => label}
    renderItem={([part, label, max], i) => (
      <List.Item extra={<span className={s.hits[i] ? '' : 'muted'}>{s.hits[i] ? signed(max, 0, '') : 0}{max > 0 && <span className="muted"> / {max}</span>}</span>}>
        <span className={s.hits[i] ? '' : 'muted'}><span aria-hidden="true">{s.hits[i] ? '✓' : '–'}</span><span className="sr">{s.hits[i] ? '符合' : '不符合'}</span>　{label} <small className="muted">{part}</small></span>
      </List.Item>
    )} />
);
// 整頁的評分明細，依趨勢、動能等分組，每組有小計
const SCORE_PARTS = [...new Set(RULES.map(([part]) => part))].map((part) => {
  const rules = RULES.flatMap(([p, label, max], i) => (p === part ? [{ i, label, max }] : []));
  return { part, rules, full: rules.reduce((sum, { max }) => sum + Math.max(max, 0), 0) };
});
const ScoreParts = ({ stock: s }) => (
  <section className="stack">
    <Flex justify="space-between" align="baseline"><Typography.Title level={5}>評分明細</Typography.Title><b className="total">{s.score} 分</b></Flex>
    <div className="score-parts">
      {SCORE_PARTS.map(({ part, rules, full }) => {
        const got = rules.reduce((sum, { i, max }) => sum + (s.hits[i] ? max : 0), 0);
        return (
          <section key={part}>
            <header><b>{part}</b>{full > 0 && <i aria-hidden="true"><i style={{ width: `${(100 * got) / full}%` }} /></i>}<b>{full > 0 ? got : signed(got, 0, '')}{full > 0 && <span className="muted"> / {full}</span>}</b></header>
            <ul>
              {rules.map(({ i, label, max }) => (
                <li key={i} className={s.hits[i] ? '' : 'muted'}>
                  <span aria-hidden="true">{s.hits[i] ? '✓' : '–'}</span><span><span className="sr">{s.hits[i] ? '符合：' : '不符合：'}</span>{label}</span><span>{s.hits[i] ? signed(max, 0, '') : 0}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  </section>
);
const ChipPart = ({ stock }) => <section className="stack"><Typography.Title level={5}>個股籌碼</Typography.Title><Chips stock={stock} /></section>;
const BasicPart = ({ stock, ...rest }) => <section className="stack"><Typography.Title level={5}>基本面</Typography.Title><Basics stock={stock} {...rest} /></section>;
const RatingPart = ({ stock, ...rest }) => <section className="stack"><Typography.Title level={5}>法人評級</Typography.Title><div><Ratings key={stock.key} stock={stock} {...rest} /></div></section>;

// 右側預覽：不離開清單，快速看一檔。標題、按鈕與內容各自讀取選到的個股，因為 Drawer 在動畫途中不會重畫裡面的東西，連續按下一檔時會停在舊的那檔
function PreviewTitle() {
  const s = useSelector(selectPicked);
  return s && `${s.name} ${s.symbol}`;
}
function PreviewLinks() {
  const s = useSelector(selectPicked);
  return s && <Flex gap={12} align="center"><Stepper /><Button type="primary" href={pageLink(s)}>看整頁</Button></Flex>;
}
function Preview() {
  const s = useSelector(selectPicked);
  return s && (
    <div className="detail">
      <Flex gap="4px 16px" align="baseline" wrap>
        <span className="big">{price(s.close)}</span><Move value={s.chg} /><SetupAsk stock={s} /><span className="muted small">{day(s.date)} 收盤</span>
      </Flex>
      <Tags stock={s} />
      <StockLinks stock={s}><WatchNote /></StockLinks>
      <StockNotes stock={s} />
      <CandleChart key={s.key} stock={s} />
      <Levels stock={s} />
      <PositionSize key={`size ${s.key}`} stock={s} />
      {s.market === 'tw' && <><BasicPart stock={s} /><ChipPart stock={s} /></>}
      <ScoreList stock={s} />
      <RatingPart stock={s} />
    </div>
  );
}
function StockDrawer() {
  const dispatch = useDispatch();
  const open = useSelector((x) => x.ui.open && selectPicked(x) != null);
  return <Drawer destroyOnHidden open={open} onClose={() => dispatch(closeStock())} size="min(100vw, max(860px, 60vw), 1100px)" title={<PreviewTitle />} extra={<PreviewLinks />}><Preview /></Drawer>;
}

// 整頁：內容和預覽相同。寬螢幕的重點數字排在走勢圖右邊，圖的高度跟著視窗，一個畫面就看得完。下方每一列兩張卡片等高
const Panel = ({ id, children }) => <Card size="small" id={`stock-${id}`}><div className="detail">{children}</div></Card>;
// 同一類的其他個股，成交值大的在前面，第一列是這一檔自己。點了換成那一檔的整頁
const PEERS = 8;
function PeerRow({ stock: x, self }) {
  const cells = (
    <>
      <span className="who"><b>{x.name}</b> <span className="muted">{x.symbol}</span></span>
      <Sparkline values={x.spark} />
      <span className="end"><span className="sr">收盤 </span>{price(x.close)}</span>
      <span className="end"><Move label="漲跌" value={x.chg} /></span>
      <span className="end wide"><Move label="20 日" value={x.ret20} digits={1} /></span>
      <span className="end wide"><Move label="60 日強弱" value={x.rs60} digits={1} unit="" /></span>
      <span className="wide"><Setup name={x.setup} /></span>
      <b className="end"><span className="sr">分數 </span>{x.score}</b>
    </>
  );
  return <li>{self ? <div className="row peer on">{cells}</div> : <a className="row peer" href={pageLink(x)}>{cells}</a>}</li>;
}
function Peers({ stock: s }) {
  const dispatch = useDispatch();
  const stocks = useSelector((x) => x.radar.stocks);
  const [tag, setTag] = useState(null);
  const { groups, nearest } = useMemo(() => peersOf(s, stocks), [s, stocks]);
  const now = groups.find((g) => g.tag === tag) || nearest;
  if (!now) return null;
  const list = now.list.slice(0, PEERS);
  const compare = () => {
    dispatch(compareWith(s, { slots: ALONE.slots.map((_, i) => list[i]?.key ?? null), bench: false }));
    jumpTo('stock-chart');
  };
  return (
    <Panel id="peers">
      <section className="stack">
        <Flex justify="space-between" align="center" wrap gap={8}><Typography.Title level={5}>同類個股</Typography.Title><Button icon={<Icon name="plus" />} onClick={compare}>和前 {Math.min(RIVALS, list.length)} 檔比走勢</Button></Flex>
        <div className="pills">{groups.map((g) => <button key={g.tag} type="button" className="pill" aria-pressed={g === now} onClick={() => setTag(g.tag)}>{g.name} <span className="muted">{g.list.length + 1}</span></button>)}</div>
        <div>
          <div className="row peer head" aria-hidden="true"><span>名稱</span><span>近 60 日</span><span className="end">收盤</span><span className="end">漲跌</span><span className="end wide">20 日</span><span className="end wide">60 日強弱</span><span className="wide">型態</span><span className="end">分數</span></div>
          <ol className="peers"><PeerRow stock={s} self />{list.map((x) => <PeerRow key={x.key} stock={x} />)}</ol>
        </div>
        <p className="muted small">依成交值由大到小。{now.list.length > PEERS && <button type="button" className="link" onClick={() => dispatch(showPeers(s.market, now.tag))}>看全部 {now.list.length + 1} 檔</button>}</p>
      </section>
    </Panel>
  );
}
function StockPage() {
  const dispatch = useDispatch();
  const s = useSelector(selectPicked);
  const rated = useSelector((x) => s != null && x.radar.ratings[s.key] != null);
  const lost = useSelector((x) => x.radar.lost.includes('ratings'));
  const tight = useMedia(TIGHT);
  const name = s && `${s.name} ${s.symbol}`;
  useEffect(() => {
    document.title = name ? `${name}｜${TITLE}` : TITLE;
    return () => { document.title = TITLE; };
  }, [name]);
  const back = <Button icon={<Icon name="back" />} onClick={() => dispatch(leavePage())}>返回清單</Button>;
  if (!s) return <Result status="info" title="找不到這檔個股" subTitle="可能已經不在追蹤的名單裡、上市未滿 70 個交易日、停止交易，或是這個市場的資料暫時無法讀取。" extra={back} />;
  const parts = { chart: '走勢', facts: '重點', score: '評分', size: '部位', ...(s.market === 'tw' && { basics: '基本面', chips: '籌碼' }), ...(rated && { ratings: '評級' }), peers: '同類' };
  return (
    <article className="page">
      <div className="page-nav">{back}<Stepper />{!tight && <Tools />}</div>
      <header className="page-head">
        <div className="page-name"><Flex gap="4px 12px" align="center" wrap><Typography.Title level={2}>{name}</Typography.Title><SetupAsk stock={s} /></Flex></div>
        <div className="page-price"><span className="big">{price(s.close)}</span><span><Move value={s.chg} /><small className="muted">{day(s.date)} 收盤</small></span></div>
        <StockLinks stock={s} />
      </header>
      <Tags stock={s} />
      <StockNotes stock={s} />
      <Jump page="stock" parts={parts} />
      <div className="page-top"><Panel id="chart"><PageChart key={s.key} stock={s} /></Panel><Panel id="facts"><Facts stock={s} /></Panel></div>
      <div className="page-row">
        <Panel id="score"><ScoreParts stock={s} /></Panel>
        <Panel id="size"><PositionSize key={`size ${s.key}`} stock={s} column={1} /></Panel>
      </div>
      {s.market === 'tw' && <Panel id="basics"><BasicPart stock={s} wide /></Panel>}
      {(s.market === 'tw' || rated) && (
        <div className="page-row">
          {s.market === 'tw' && <Panel id="chips"><ChipPart stock={s} /></Panel>}
          {rated && <Panel id="ratings">{s.market === 'tw' ? <RatingPart stock={s} column={1} /> : <RatingPart stock={s} column={{ xs: 1, sm: 3 }} rows={10} />}</Panel>}
        </div>
      )}
      {!rated && s.market !== 'crypto' && <p className="muted small">{unrated(s, lost)}。</p>}
      <Peers stock={s} />
    </article>
  );
}

/* ========== 畫面：主程式 ========== */
function WatchLabel() {
  const count = useSelector(selectNews).length;
  return <>自選股{count > 0 && <span className="count" title={`${count} 檔有變化`}>{count}<span className="sr"> 檔有變化</span></span>}</>;
}
const TABS = [
  { key: 'radar', label: '波段選股', children: <><WatchNews /><Regime><Changes /></Regime><Screener /></> },
  { key: 'watch', label: <WatchLabel />, children: <Watch /> },
  { key: 'groups', label: '族群權值', children: <><Regime /><WeightMap /><Groups /></> },
  { key: 'review', label: '每日覆盤', children: <Review /> },
  { key: 'track', label: '成績與回測', children: <Proof /> },
];

function App() {
  const dispatch = useDispatch();
  const { status, error, lost, loadedAt } = useSelector((s) => s.radar);
  const { tab, open, full, picked } = useSelector(selectUi);
  const coins = useSelector(selectCoins);
  const tight = useMedia(TIGHT);

  const settled = useSelector(selectSettled);
  const bans = useSelector(selectBans);
  const wanted = useSelector(selectWanted);
  const ready = loadedAt > 0;
  const loading = status === 'loading' || status === 'idle';
  useEffect(() => {
    dispatch(loadRadar());
    const onVisible = () => { if (!document.hidden) dispatch(refreshIfStale()); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [dispatch]);
  useEffect(() => (ready ? dispatch(followPrices(coins.split(','))) : undefined), [dispatch, ready, coins]);
  useEffect(() => { if (ready) dispatch(wantStocks(wanted.split(','))); }, [dispatch, ready, loadedAt, wanted]);
  // 在桌面程式裡，網站有沒有新版由程式告訴這裡。重新載入會回到第一個分頁，所以讓使用者自己決定什麼時候換
  const [newer, setNewer] = useState(false);
  const [changing, setChanging] = useState(false); // 網站回應慢的時候，按下去要等一下才會換
  useEffect(() => { DESKTOP?.onNewer(setNewer); }, []);
  // 第一次看到的自選股先記下現在的樣子，之後有變化才提示
  useEffect(() => { if (ready) dispatch(keepSeen()); }, [dispatch, ready, settled, bans]);
  // 上次有登入的話，一開始就載入登入元件。回到頁面或重新連上網路時，看看別的裝置有沒有改過
  useEffect(() => {
    const refresh = () => dispatch(refreshAccount());
    refresh();
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [dispatch]);
  // 同一個瀏覽器開了兩個分頁時，跟著另一頁的修改
  useEffect(() => {
    const onStorage = (e) => {
      if ([WATCH_KEY, MINE_KEY, null].includes(e.key)) dispatch(followStorage());
      if (e.key === SEEN_KEY) dispatch(setSeen(readSeen(readStored(SEEN_KEY))));
      if ([SCREENS_KEY, SHARES_KEY, EXTRAS_KEY, null].includes(e.key)) dispatch(followExtras());
      if (e.key === BRIEF_KEY || e.key === null) dispatch(setBrief(readManual(readStored(BRIEF_KEY), taipeiDay())));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [dispatch]);

  // 網址換成某一檔的整頁，或按上一頁回來。離開清單前先記下看到哪裡
  useEffect(() => {
    window.history.scrollRestoration = 'manual'; // 瀏覽器自己捲的話，會在記下來之前就把位置改掉
    const onHash = () => {
      if (!store.getState().ui.full) listTop = window.scrollY;
      dispatch(showPage(pageOf()));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [dispatch]);
  const page = full ? picked : null;
  useLayoutEffect(() => { window.scrollTo(0, page ? 0 : listTop); }, [page]);

  const retry = <Button type="primary" loading={loading} onClick={() => dispatch(loadRadar())}>再試一次</Button>;
  return (
    <div className={full ? 'roomy' : undefined}>
      <Header />
      <main className="wrap">
        {!loadedAt && loading && <Skeleton active paragraph={{ rows: 12 }} className="gap" />}
        {!loadedAt && status === 'failed' && <Result status="warning" title="資料載入失敗" subTitle={error} extra={retry} />}
        {ready && (
          <>
            {status === 'failed' && <Alert type="error" showIcon className="gap" title={`更新失敗：${error}，目前顯示先前的資料`} action={retry} />}
            {lost.length > 0 && <Alert type="warning" showIcon className="gap" title={`${lost.map((n) => DATASETS[n]).join('、')}的資料暫時無法讀取`} />}
            {full && <StockPage />}
            <div hidden={full}><Tabs activeKey={tab} onChange={(key) => dispatch(setTab(key))} items={TABS} destroyOnHidden tabBarExtraContent={!tight && !full && <Tools />} /></div>
            <StockDrawer />
            <SetupGuide />
            {tight && <SearchButton />}
            {/* 桌面程式看到頁尾，才當作行情畫出來了（desktop/main.js），所以頁尾要和行情一起出現 */}
            <footer className="muted small">
              <p>候選是 {PASS} 分以上且型態為{CANDIDATE_SETUPS.join('、')}的標的（<button type="button" className="link" onClick={() => dispatch(openGuide())}>型態怎麼判斷</button>）。名單由固定規則算出，不是投資建議，也不保證有效。v{VERSION}</p>
              <Flex gap={12} align="center" wrap><span>{clock.format(loadedAt)} 載入，除了標示「現價」的以外，價格為最近一個交易日的收盤</span><Button size="small" loading={loading} onClick={() => dispatch(loadRadar())}>重新載入</Button>{tight && <LightSwitch />}</Flex>
            </footer>
          </>
        )}
      </main>
      {!open && (
        <div className="toast">
          <div role="status">{newer && <Note text="網站有新版" onClose={() => setNewer(false)}><Button type="link" size="small" loading={changing} onClick={() => { setChanging(true); window.location.reload(); }}>換上新版</Button></Note>}</div>
          <WatchNote />
        </div>
      )}
    </div>
  );
}

/* ========== 畫面：滑鼠的光 ========== */
// 滑鼠移動時有一圈柔光跟著走，後面留下會淡掉的小光點。畫在最上層的畫布，點得到下面的東西，停下來就收掉
const HALO = 320; // 柔光的直徑
const DOT_GAP = 8; // 每移動幾個像素留一個光點
const DOT_MAX = 140; // 同時最多幾個
const DOT_COLORS = ['56,180,255', '74,141,255', '143,134,255']; // 不用紅色和綠色，免得看成漲跌
// 中間亮、往外淡掉的圓。先畫好，之後每一格只要貼上
const lightOf = (size, stops) => {
  const image = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const pen = image.getContext('2d');
  const shade = pen.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([at, color]) => shade.addColorStop(at, color));
  pen.fillStyle = shade;
  pen.fillRect(0, 0, size, size);
  return image;
};

function MouseLight({ dark }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const pen = canvas.getContext('2d');
    if (!pen) return undefined;
    const halo = lightOf(HALO, [[0, 0.26], [0.08, 0.2], [0.2, 0.12], [0.45, 0.045], [0.7, 0.012], [1, 0]].map(([at, alpha]) => [at, `rgba(${dark ? '130,185,255' : '74,141,255'},${alpha})`]));
    const looks = DOT_COLORS.map((c) => lightOf(32, [[0, dark ? '#fff' : `rgb(${c})`], [0.3, `rgba(${c},0.9)`], [0.55, `rgba(${c},0.3)`], [1, `rgba(${c},0)`]]));
    let dots = [];
    let mouse = null; // 最後一次移動的位置與時間
    let glow = null; // 柔光的位置與亮度，會慢一點跟上
    let walked = 0; // 離上一個光點多遠
    let last = 0; // 上一格的時間
    let frame = 0;

    const draw = (now) => {
      const pass = Math.max(0, now - last);
      const follow = (from, to, ms) => from + (to - from) * (1 - Math.exp(-pass / ms)); // 快慢和螢幕的更新率無關
      const moving = now - mouse.at < 120;
      last = now;
      glow = { x: follow(glow.x, mouse.x, 28), y: follow(glow.y, mouse.y, 28), on: moving ? follow(glow.on, 1, 90) : follow(glow.on, 0, 260) };
      dots = dots.filter((d) => now - d.born < d.life);
      pen.clearRect(0, 0, canvas.width, canvas.height);
      pen.globalAlpha = glow.on;
      pen.drawImage(halo, glow.x - HALO / 2, glow.y - HALO / 2);
      dots.forEach((d) => {
        const age = Math.max(0, (now - d.born) / d.life);
        const size = d.size * (1 - age * 0.6);
        pen.globalAlpha = (1 - age) ** 1.5;
        pen.drawImage(d.look, d.x + d.dx * age - size / 2, d.y + d.dy * age - size / 2, size, size);
      });
      const done = !moving && glow.on < 0.01 && !dots.length;
      frame = done ? 0 : requestAnimationFrame(draw);
      if (done) canvas.style.display = 'none';
    };
    const onMove = (e) => {
      if (e.pointerType !== 'mouse') return;
      const next = { x: e.clientX, y: e.clientY, at: performance.now() }; // 事件自己的時間可能早很多，會被當成已經停下來
      const from = mouse && next.at - mouse.at < 150 ? mouse : next; // 停過或從視窗外回來，不從舊的位置連過來
      walked += Math.hypot(next.x - from.x, next.y - from.y);
      const count = Math.min(Math.floor(walked / DOT_GAP), 14);
      walked %= DOT_GAP;
      for (let i = 1; i <= count; i += 1) {
        const between = (key) => from[key] + (next[key] - from[key]) * (i / count);
        dots.push({
          x: between('x') + (Math.random() - 0.5) * 12, y: between('y') + (Math.random() - 0.5) * 12, born: between('at'),
          dx: (Math.random() - 0.5) * 32, dy: (Math.random() - 0.5) * 32 + 8, size: 6 + Math.random() ** 2 * 13, life: 400 + Math.random() * 500,
          look: looks[Math.floor(Math.random() * looks.length)],
        });
      }
      dots = dots.slice(-DOT_MAX);
      mouse = next;
      if (frame) return;
      const { innerWidth: width, innerHeight: height } = window; // 光點是柔邊，高解析度的螢幕也不用畫得更細
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      canvas.style.display = 'block';
      glow = { x: next.x, y: next.y, on: 0 };
      last = next.at;
      frame = requestAnimationFrame(draw);
    };
    window.addEventListener('pointermove', onMove);
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(frame);
      canvas.style.display = 'none';
    };
  }, [dark]);
  return <canvas ref={ref} className="mouse-light" aria-hidden="true" />;
}

/* ========== 主題與樣式 ========== */
const styles = (t, dark) => `
:root{color-scheme:${dark ? 'dark' : 'light'};--up:${dark ? '#f0696c' : '#c92a31'};--down:${dark ? '#3fbf7c' : '#0a7f3f'};--line-close:${dark ? '#5a9cf0' : '#1c64c4'};--line-ma5:${dark ? '#3cbcdc' : '#0e9ab5'};--line-ma10:${dark ? '#e8edf6' : '#3f4d69'};--line-ma20:${dark ? '#d9822b' : '#d9730d'};--line-ma60:${dark ? '#a478e8' : '#8a4fd0'};--star:${dark ? '#ffb020' : '#a86500'};--vs-1:${dark ? '#5a9cf0' : '#1c64c4'};--vs-2:${dark ? '#ee4499' : '#cc0077'};--vs-3:${dark ? '#bb9900' : '#999900'};--vs-4:${dark ? '#aa4400' : '#884400'};--card:${t.colorBgContainer};--picked:${t.colorPrimaryBg};--muted:${t.colorTextSecondary};--line:${t.colorBorderSecondary};--fill:${t.colorFillSecondary};--hover:${t.colorFillQuaternary};--accent:${t.colorPrimary};--on-picked:${dark ? '#b9d6fb' : t.colorPrimary};--edge:${t.colorBorder}}
*{box-sizing:border-box}
body{margin:0;background:${t.colorBgLayout};color:${t.colorText};font:${t.fontSize}px/1.5 ${t.fontFamily}}
button{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.up{color:var(--up)}.down{color:var(--down)}.muted{color:var(--muted)}.small,small{font-size:13px}
.sr,.lab{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.wrap{max-width:1200px;margin:0 auto;padding-inline:clamp(16px,3vw,32px)}
.roomy .wrap{max-width:1600px}
.gap{margin-top:20px}
.ant-result-subtitle{text-wrap:balance}
[role=tabpanel]>.gap:first-child{margin-top:0}
.watch-news+*{margin-top:20px}
p{margin:0}
.star{flex:none;align-self:stretch;width:40px;min-height:44px;padding:0;border:0;border-radius:8px;background:none;color:var(--muted);font-size:18px;cursor:pointer}
.star:hover,.star[aria-pressed=true]{color:var(--star)}
.star:hover{background:var(--hover)}
.link{padding:2px 0;border:0;background:none;font-weight:600;text-align:left;cursor:pointer;text-decoration:underline;text-decoration-color:var(--muted);text-underline-offset:4px}
.link:hover{text-decoration-color:currentColor}
.toast{position:fixed;z-index:900;left:50%;bottom:20px;transform:translateX(-50%);width:max-content;max-width:calc(100vw - 32px)}
.toast .note{margin-top:8px;padding:8px 8px 8px 16px;border-radius:12px;background:${t.colorBgElevated};box-shadow:${t.boxShadowSecondary}}
.toast .note>:last-child{margin-left:auto}
#root:has(.toast .note) footer{padding-bottom:116px}
.mouse-light{position:fixed;z-index:2000;left:0;top:0;display:none;width:100vw;height:100vh;pointer-events:none}
.tools{display:flex;align-items:center;gap:20px}
.find.ant-select{width:230px}
.find .ant-select-prefix{color:var(--muted)}
.found{display:flex;justify-content:space-between;gap:16px;font-variant-numeric:tabular-nums}
.found>:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis}
.found>:last-child{text-align:right}
.found small{display:block;line-height:1.4}
.light-switch{display:inline-flex;align-items:center;gap:8px;white-space:nowrap;cursor:pointer}
.find-button{position:fixed;z-index:800;right:16px;bottom:20px;display:grid;place-items:center;width:52px;height:52px;padding:0;border:0;border-radius:50%;background:var(--accent);color:${dark ? '#08131f' : '#fff'};box-shadow:${t.boxShadowSecondary};cursor:pointer}
.find-button .icon{width:22px;height:22px}
.find-panel{position:fixed;z-index:950;inset:0}
.find-panel>div{position:relative;display:flex;gap:8px;padding:12px 16px;background:${t.colorBgElevated};box-shadow:${t.boxShadowSecondary}}
.find-panel .find.ant-select{flex:1;width:auto;min-width:0;height:40px;font-size:16px}
.find-panel .ant-btn{width:40px;height:40px}
.find-shade{position:absolute;inset:0;width:100%;border:0;background:#0007}
.ask{display:inline-flex;align-items:center;gap:4px;min-height:24px;padding:0;border:0;background:none;white-space:nowrap;cursor:pointer}
.ask .ant-tag{margin:0;cursor:inherit}
.ask .icon{color:var(--muted)}
.ask:hover,.ask:hover .icon{color:var(--accent)}
.views .icon{margin-right:6px}
.wall .ant-list-items{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;padding-top:12px}
.wall-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}
.wall-bar i{display:inline-block;width:12px;height:3px;margin:0 6px 0 8px;border-radius:2px;vertical-align:middle}
.tile{position:relative;min-width:0}
.tile>button:first-child{display:grid;gap:6px;align-content:start;width:100%;height:100%;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:none;text-align:left;font-variant-numeric:tabular-nums;cursor:pointer}
.tile>button:first-child:hover{border-color:var(--accent)}
.tile>button[aria-current]{border-color:var(--accent);background:var(--picked)}
.tile>button>*{min-width:0}
.tile .star{position:absolute;right:2px;top:0;min-height:0;height:40px}
.tile-name{padding-right:28px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tile-price{display:flex;align-items:baseline;gap:8px}
.tile-foot{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;margin-top:2px}
.tile-foot .ant-tag{margin:0}
.tile-foot>:last-child{margin-left:auto}
.guide{display:grid;gap:16px;justify-items:start}
.guide ul{width:100%;margin:0;padding:0;list-style:none}
.guide li{display:grid;grid-template-columns:96px minmax(0,1fr) 210px;gap:4px 20px;align-items:start;padding:12px 8px;border-top:1px solid var(--line)}
.guide .guide-head{padding-block:0 6px;border:0}
.guide li.on{border-radius:8px;background:var(--picked)}
.guide li small{display:block;margin-top:4px}
.guide-past{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;font-variant-numeric:tabular-nums}
.guide-past .ant-tag{margin:0}
.stepper{display:inline-flex;align-items:center;gap:4px;font-variant-numeric:tabular-nums}
.stepper>span{display:flex;align-items:baseline;justify-content:center;gap:6px;min-width:112px;white-space:nowrap}
.live-note{margin-block:12px}
.warn{color:var(--star)}
.count,.n{display:inline-block;min-width:18px;padding:0 5px;border-radius:9px;font-size:12px;line-height:18px;text-align:center;font-variant-numeric:tabular-nums}
.count{margin-left:6px}
.n{background:var(--fill)}
.count,.toggle.on .n,.toggle[aria-expanded=true] .n{background:var(--accent);color:${dark ? '#000' : '#fff'}}
.ant-segmented .n{min-width:0;margin-left:6px;padding:0;background:none}
.icon{flex:none;width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;vertical-align:-2px}
.toolbar,.pills{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.pill{display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:2px 12px;border:1px solid var(--edge);border-radius:16px;background:var(--card);font-size:13px;white-space:nowrap;cursor:pointer}
.pill:hover{border-color:var(--accent);color:var(--accent)}
.pill[aria-pressed=true]{border-color:var(--accent);background:var(--picked);color:var(--on-picked);font-weight:600}
.pill .icon{width:12px;height:12px;margin-right:-4px;opacity:.65}
.pill[aria-pressed=true] .muted{color:inherit}
.kinds{display:flex;flex-wrap:wrap;gap:6px;padding:4px 4px 8px}
.kinds .pill{flex:1 0 auto;justify-content:center;min-height:30px;padding-inline:8px;gap:4px}
.kinds small{flex:0 0 100%;padding-inline:4px}
.toggle.ant-btn{gap:6px}
.toggle.ant-btn.on,.toggle.ant-btn[aria-expanded=true]{border-color:var(--accent);color:var(--accent)}
.toggle.ant-btn[aria-expanded=true]{background:var(--picked);color:var(--on-picked)}
.toggle .i-down{width:12px;height:12px;margin-right:-3px;transition:transform .2s}
.toggle[aria-expanded=true] .i-down{transform:rotate(180deg)}
.account .ant-card-body{display:grid;gap:8px}
.mail{overflow-wrap:anywhere}
.app-login{max-width:560px;padding-block:clamp(24px,12vh,120px)}
.app-login .ant-card-body{display:grid;gap:16px;justify-items:start}
.push{margin-left:auto}
.stack{display:grid;gap:12px}
.stack h5.ant-typography{margin:0}
.keep{white-space:nowrap}
.inline.ant-btn{height:auto;padding:0}
.notes{margin:16px 0 0;padding-left:20px}
.band{background:#0e2238;color:#fff;padding-block:10px;--up:#ff8d8f;--down:#5bd797;--accent:#ffb020;--line-close:#8dbcf7}
.band .wrap{display:flex;align-items:center;gap:20px}
.band h1{flex:none;margin:0;font-size:22px;line-height:1.2}
.markets{flex:1;min-width:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.markets button{display:grid;grid-template:20px 28px/minmax(0,1fr);min-width:0;padding:5px 12px;overflow:hidden;border:1px solid #ffffff24;border-radius:8px;background:#ffffff12;color:#fff;font-variant-numeric:tabular-nums;text-align:left;white-space:nowrap;cursor:pointer}
.markets button:hover{background:#ffffff1f}
.markets button[aria-pressed=true]{background:#fff;color:#0e2238;--up:#c92a31;--down:#0a7f3f;--line-close:#1c64c4}
.markets button>span{grid-column:1;display:flex;flex-wrap:wrap;align-items:baseline;gap:30px 8px;min-width:0;overflow:hidden;font-size:13px;line-height:20px}
.markets .quote{font-size:14px}
.markets b{font-size:21px;line-height:28px}
.markets .of{opacity:.75}
.markets .trend{display:none}
.overview .ant-card-body{display:flex;flex-wrap:wrap;align-items:center;gap:10px 24px}
.scope{display:flex;flex-wrap:wrap;gap:8px}
.overview dl{flex:1 1 500px;display:flex;flex-wrap:wrap;gap:4px 24px;margin:0;font-variant-numeric:tabular-nums}
.overview dl>div{display:flex;align-items:baseline;gap:8px;white-space:nowrap}
.overview dt{color:var(--muted);font-size:13px}
.overview dd{margin:0;font-weight:600}
.overview dd .muted{font-weight:400}
.changed{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.changed-list{flex:0 0 100%;display:grid;gap:4px;justify-items:start;padding-top:10px;border-top:1px solid var(--line)}
.changed-list .changes{width:100%}
.regime{display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:12px 24px}
.regime .ant-statistic-content{font-size:20px;line-height:1.4}
.screener{margin-top:16px;scroll-margin-top:12px}
.field{width:190px}
.toolbar .ant-segmented-item-label{min-width:40px}
.toolbar .field{flex:1 1 150px;width:auto;min-width:0}
.toolbar .field.sort{flex:0 1 150px}
.toolbar .ant-select-prefix{color:var(--muted)}
.toolbar .ant-select-placeholder{color:inherit}
.toolbar .field.on.ant-select{border-color:var(--accent);color:var(--accent)}
.toolbar .field.on .ant-select-prefix{color:inherit}
.applied{margin-top:10px}
.applied .pill{max-width:100%;overflow-wrap:anywhere;text-align:left;white-space:normal}
.sort-by{position:relative;padding:4px 0;border:0;background:none;white-space:nowrap;cursor:pointer}
.sort-by:hover{color:var(--accent)}
.sort-by[aria-pressed=true]{color:var(--accent);font-weight:600}
.sort-by .icon{position:absolute;right:100%;top:50%;width:12px;height:12px;margin-right:1px;transform:translateY(-50%);opacity:0}
.sort-by:hover .icon{opacity:.5}
.sort-by[aria-pressed=true] .icon{opacity:1}
.editor{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin-top:12px;padding:12px 16px;border:1px solid var(--line);border-radius:8px;background:${t.colorBgLayout}}
.editor>header{display:flex;flex-wrap:wrap;align-items:center;gap:0 12px}
.editor>header .ant-btn{margin:0 -7px 0 auto}
.editor-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding-top:12px;border-top:1px solid var(--line)}
.editor-foot>b{margin-right:4px}
.save-as{display:flex;flex-wrap:wrap;gap:8px;margin-left:auto}
.save-as .ant-input-affix-wrapper{width:220px}
.save-as .ant-input-prefix{color:var(--muted)}
.rules{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,440px),1fr));gap:8px;margin:0;padding:0;list-style:none}
.rule{display:grid;grid-template-columns:minmax(0,1fr) auto 36px;gap:4px 12px;align-items:center;min-height:50px;padding:6px 6px 6px 14px;border:1px solid var(--line);border-radius:8px;background:var(--card)}
.rule small{display:block}
.rule-range{display:flex;gap:6px;align-items:center}
.rule-range .ant-input-number{width:104px}
.rule-range .ant-input-number-prefix{color:var(--muted);font-size:13px}
.rule-range>span:last-child{width:56px;font-size:13px}
.rule-list{width:min(280px,40vw)}
.rule-x{display:grid;place-items:center;grid-column:3;grid-row:1;width:36px;height:36px;padding:0;border:0;border-radius:8px;background:none;color:var(--muted);cursor:pointer}
.rule-x:hover{background:var(--hover);color:inherit}
.rule-note{grid-column:1/-1}
.rule-add.ant-select{width:min(100%,260px);border:1px dashed var(--accent)}
.rule-add .ant-select-prefix,.rule-add .ant-select-placeholder{color:var(--accent)}
.rule-values span{white-space:nowrap}
.rule-values span+span::before{content:'｜';margin-inline:-2px}
.proofs .ant-segmented-item-label{display:flex;align-items:center;gap:14px;padding:10px 18px;line-height:1.4;text-align:left;white-space:normal}
.proofs b,.proofs small{display:block}
.proofs b{font-size:16px}
.proofs .icon{width:24px;height:24px;stroke-width:1.3}
.row.test{grid-template-columns:minmax(0,1.6fr) 84px 76px 76px minmax(200px,1.2fr) 64px;padding-block:12px}
.row.test.exits{grid-template-columns:minmax(0,1.3fr) 92px minmax(260px,1.6fr) 76px 84px 72px}
.row.test.head{padding-block:0}
.row.test .verdict small{display:block;margin-top:2px;white-space:nowrap}
.ant-list .ant-list-item:has(+.again){border-block-end:0}
.toolbar.tests{gap:8px 20px}
.toolbar.tests>span{display:flex;align-items:center;gap:8px;white-space:nowrap}
.ends{display:grid;gap:6px;min-width:0}
.ends-bar{display:flex;gap:2px;height:10px}
.ends-bar i{flex:0 1 0;min-width:2px}
.ends-bar i:first-child{border-radius:4px 0 0 4px}
.ends-bar i:last-child{border-radius:0 4px 4px 0}
.ends>.small{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 12px;font-variant-numeric:tabular-nums}
.ends>.small i{display:inline-block;width:8px;height:8px;margin-right:5px;border-radius:2px}
.ends .stop{background:var(--line-ma20)}
.ends .none{background:var(--edge)}
.ends .goal{background:var(--line-close)}
.row.test .rest{grid-column:2/-1}
.verdict .ant-tag{margin:0}
.gap-cell{display:flex;align-items:center;gap:12px}
.gap-cell>span:last-child{flex:none;min-width:88px}
.gap-bar{position:relative;flex:1;min-width:0;height:16px;background:linear-gradient(var(--muted),var(--muted)) center/1px 100% no-repeat}
.gap-bar i{position:absolute;top:7px;height:2px;border-radius:1px;background:var(--muted)}
.gap-bar b{position:absolute;top:3px;width:10px;height:10px;border-radius:50%;background:var(--muted);box-shadow:0 0 0 2px var(--card);transform:translateX(-50%)}
.gap-bar.better i,.gap-bar.better b,.gap-bar.worse i,.gap-bar.worse b{background:var(--accent)}
.ant-list .ant-list-item{flex-wrap:nowrap}
.ant-list .ant-list-item.flat{padding:0}
.ant-list .ant-list-empty-text{color:var(--muted)}
.mid{display:none}
.row{display:grid;align-items:center;gap:4px 16px;width:100%;min-height:56px;padding:8px;text-align:left;border:0;background:none;font-variant-numeric:tabular-nums}
.row>*{min-width:0}
button.row{cursor:pointer;border-radius:8px}
button.row:hover{background:var(--hover)}
button.row[aria-current]{background:var(--picked)}
.row.head{min-height:0;padding-block:0;color:var(--muted);font-size:13px}
.row.starred{width:calc(100% - 40px);margin-left:40px}
.row.stock.starred{width:calc(100% - 80px)}
.to-page{flex:none;display:grid;place-items:center;align-self:stretch;width:40px;border-radius:8px;color:var(--muted)}
.to-page:hover{background:var(--hover);color:var(--accent)}
.to-page .icon{width:16px;height:16px}
.row .end{text-align:right}
.row small{display:block}
.row .full{grid-column:1/-1}
.row.stock{grid-template-columns:minmax(0,1.5fr) minmax(80px,1fr) 104px 72px 76px 64px 88px 36px}
.row.stock.crypto{grid-template-columns:minmax(0,1.5fr) minmax(80px,1fr) 112px 104px 72px 76px 64px 88px 36px}
.tail{display:contents}
.row.watch{grid-template-columns:minmax(0,1fr) 112px 96px 88px 76px minmax(220px,1.1fr) 88px;gap:4px 16px;padding-block:10px}
.holdings .ant-card-body{display:grid;gap:12px}
.totals{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px 24px;font-variant-numeric:tabular-nums}
.totals>span{display:grid;align-content:start}
.totals b{font-size:22px;line-height:1.35;overflow-wrap:anywhere}
.row.watch .first{display:none}
.by-market{font-variant-numeric:tabular-nums}
.by-market>div{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px 24px;padding-block:7px;border-top:1px solid var(--line)}
.by-market>div:first-child{padding-block:4px}
.by-market>div>:not(:first-child){text-align:right}
.by-market small{margin-left:8px}
.row.watch.head{padding-block:0}
.row.watch .who{overflow:visible;overflow-wrap:anywhere}
.own{display:contents}
.place{display:grid;gap:4px}
.place-bar{position:relative;height:12px;margin-inline:6px;background:linear-gradient(var(--fill),var(--fill)) center/100% 4px no-repeat}
.place-bar>*{position:absolute;background:currentColor}
.place-bar i{top:4px;height:4px}
.place-bar .mark{top:0;width:2px;height:12px;margin-left:-1px;background:var(--muted)}
.place-bar b{top:0;width:12px;height:12px;margin-left:-6px;border-radius:50%;box-shadow:0 0 0 2px var(--card)}
.place-ends{display:flex;justify-content:space-between;gap:12px;font-size:13px}
.cost input,input.cost{text-align:right}
.ranks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 28px;margin-top:16px}
.ranks h5.ant-typography,.gap>h5.ant-typography{margin:0}
.ranks ol{display:grid;gap:4px;margin-top:8px}
.rank{position:relative;display:grid;grid-template-columns:20px minmax(0,1fr) auto;gap:10px;align-items:center;width:100%;min-height:52px;padding:5px 12px 5px 8px;overflow:hidden;border:0;border-radius:8px;background:none;text-align:left;font-variant-numeric:tabular-nums;cursor:pointer}
.rank:hover{box-shadow:inset 0 0 0 1px var(--accent)}
.rank>*{position:relative}
.rank>i{position:absolute;inset:0 auto 0 0;width:calc((100% - 88px)*var(--part));border-radius:8px;background:color-mix(in srgb,currentColor 24%,transparent)}
.rank>.muted{text-align:center}
.rank>span:nth-of-type(2){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rank small{display:block;overflow:hidden;text-overflow:ellipsis}
.rank>b{font-size:16px}
.tints{display:grid;grid-template-columns:repeat(auto-fill,minmax(156px,1fr));gap:6px;margin-top:10px}
.tints button{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 8px;align-items:baseline;width:100%;padding:7px 10px;border:0;border-radius:8px;text-align:left;font-variant-numeric:tabular-nums;cursor:pointer}
.tints button:hover{box-shadow:inset 0 0 0 1px var(--accent)}
.tints b{grid-column:1/-1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tints span{font-weight:600}
.row.turn{grid-template-columns:minmax(0,190px) minmax(0,1fr) 124px 72px;padding-block:5px}
.row.turn.head b{color:${t.colorText};font-size:15px}
.toolbar+.rest{margin-top:12px}
.turns{margin-top:12px}
.turns+.turns{margin-top:24px}
.heats{display:grid;grid-template-columns:repeat(${WEEKS},minmax(0,1fr));gap:2px;text-align:center;font-variant-numeric:tabular-nums}
button .heats>span{padding-block:6px;border-radius:4px}
.row.news{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) 110px;min-height:48px}
.what{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center}
.changes{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:0 16px}
.row.change{grid-template-columns:minmax(0,1fr) auto;min-height:52px}
.row.board{grid-template-columns:minmax(0,1fr) 56px 92px;gap:4px 10px;padding-inline:0}
.row.board .spans{grid-row:2;grid-column:1/-1}
.row.board .spans small{display:inline-block;margin-right:14px}
.boards.pair{align-items:stretch}
.boards .ant-card{display:flex;flex-direction:column}
.boards .ant-card-body{flex:1;display:flex;flex-direction:column;container-type:inline-size}
.row.board{flex:1 0 auto}
@container (min-width:440px){
.row.board{grid-template-columns:minmax(0,1fr) 80px 110px 92px;gap:4px 16px}
.row.board .spans{grid-area:auto}
.row.board .spans small{display:block;margin:0}
}
.topics{display:grid;gap:6px;padding-top:10px;border-top:1px solid var(--line);font-size:13px;font-variant-numeric:tabular-nums}
.topics>div{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.topics button,.topics div>span{padding:3px 10px;border:0;border-radius:6px;background:var(--fill);white-space:nowrap}
.topics button{cursor:pointer}
.topics button:hover,.tags button:hover{box-shadow:0 0 0 1px var(--accent)}
.topics b{font-weight:600}
.tags{display:flex;flex-wrap:wrap;gap:6px 18px}
.tags>span{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.tags button{padding:2px 10px;border:0;border-radius:6px;background:var(--fill);font-size:13px;cursor:pointer}
.row.peer{grid-template-columns:minmax(0,1.5fr) minmax(80px,1fr) 92px 72px 72px 76px 92px 36px;min-height:48px;color:inherit;text-decoration:none}
.row.peer.head{min-height:0}
.row.peer .ant-tag{margin:0}
.row.peer.on{border-radius:8px;background:var(--picked)}
a.row.peer:hover{background:var(--hover)}
.peers,.tints,.ranks ol{margin:0;padding:0;list-style:none}
.peers li+li{border-top:1px solid var(--line)}
.row.board+.row.board,.row.news+.row.news{border-top:1px solid var(--line);border-radius:0}
.row.flow{grid-template-columns:64px repeat(5,minmax(0,1fr))}
.row.track{grid-template-columns:64px 64px repeat(3,minmax(0,1fr))}
.row.chip{grid-template-columns:52px repeat(7,minmax(0,1fr));gap:4px 8px;min-height:44px}
.row.chip.head,.row.track.head{min-height:0}
.tracks{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px;margin-top:16px}
.tracks .regime{grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:8px}
.filling{height:6px;margin-block:10px 4px;overflow:hidden;border-radius:3px;background:var(--fill)}
.filling i{display:block;height:100%;border-radius:3px;background:var(--line-close)}
.who{overflow:hidden;text-overflow:ellipsis}
.spark{display:block;width:100%;height:32px}
.spark path{fill:none;stroke:var(--line-close);stroke-width:1.5;vector-effect:non-scaling-stroke}
.map,.map-key{--u1:#7d2a2f;--u2:#a5292f;--u3:#d2272b;--d1:#24664d;--d2:#1d7750;--d3:#11884e;--z:#46515e;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.map{position:relative;height:clamp(460px,48vw,600px);border-radius:12px;background:#0e2238;color:#fff}
.map button{position:absolute;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;padding:0;border:0;border-radius:4px;background:var(--z);line-height:1.3;white-space:nowrap;cursor:pointer}
.map .name{font-weight:600;white-space:pre-line;text-align:center}
.map button:not(.map-head):hover{filter:brightness(1.18);box-shadow:inset 0 0 0 2px #fff}
.map .more{background:#ffffff14;color:#c3d0de}
.map .map-head{flex-direction:row;justify-content:flex-start;gap:7px;padding:0 3px;background:none;color:#dbe4ee;font-size:13px;font-weight:600}
.map-head span{overflow:hidden;text-overflow:ellipsis}
.map-head small{color:#a9b8c8;font-weight:400}
.map-head:hover span{text-decoration:underline}
.map .map-head:focus-visible{outline-color:#ffb020;outline-offset:-2px}
.map .u1,.map-key .u1{background:var(--u1)}.map .u2,.map-key .u2{background:var(--u2)}.map .u3,.map-key .u3{background:var(--u3)}
.map .d1,.map-key .d1{background:var(--d1)}.map .d2,.map-key .d2{background:var(--d2)}.map .d3,.map-key .d3{background:var(--d3)}
.map-tip{position:absolute;z-index:3;display:grid;width:240px;padding:8px 12px;border:1px solid var(--line);border-radius:8px;background:${t.colorBgElevated};color:${t.colorText};box-shadow:${t.boxShadowSecondary};pointer-events:none;font-variant-numeric:tabular-nums}
.map-line{display:flex;justify-content:space-between;gap:12px;white-space:nowrap}
.map-line>.muted{overflow:hidden;text-overflow:ellipsis}
.map-bar{display:flex;flex-wrap:wrap;gap:8px 24px;align-items:flex-end;justify-content:space-between;margin-block:8px 4px}
.map-key{display:flex;gap:2px;padding-bottom:20px;line-height:12px}
.map-key i{position:relative;width:34px;height:12px;background:var(--z);font-style:normal}
.map-key>span{margin-inline:4px}
.map-key i span{position:absolute;top:15px;right:-1px;transform:translateX(50%);font-size:12px;white-space:nowrap}
.map-key .z span{right:50%}
.review{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start}
.review .span{grid-column:1/-1}
.review [id],.page [id]{scroll-margin-top:56px}
.ant-tabs,.ant-tabs-content-holder{overflow:visible}
.ant-tabs .ant-tabs-nav .ant-tabs-tab{font-size:16px}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start}
.jump{position:sticky;z-index:5;top:0;display:flex;gap:8px;overflow-x:auto;scrollbar-width:thin;margin-inline:-4px;padding:8px 4px;background:${t.colorBgLayout}}
.glance{display:grid;margin:0}
.glance>div{display:grid;grid-template-columns:120px minmax(0,1fr);gap:4px 16px;padding-block:10px;border-top:1px solid var(--line)}
.glance>div:first-child{padding-top:0;border-top:0}
.glance dt{font-weight:600}
.glance dd{margin:0;line-height:1.75;font-variant-numeric:tabular-nums}
.agenda{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr));gap:16px 32px;margin-top:12px}
.agenda ul{display:grid;gap:8px;margin:6px 0 0;padding:0;list-style:none}
.agenda li{display:grid;grid-template-columns:42px auto minmax(0,1fr);gap:0 6px;align-items:baseline}
.agenda li .ant-tag{margin:0}
.agenda li small{display:block}
.agenda .past{color:var(--muted)}
.agenda .today>b{color:var(--accent)}
.fear{max-width:520px;margin-top:16px}
.fear>div{position:relative;height:8px;border-radius:4px;background:var(--fill)}
.fear i{position:absolute;top:50%;width:14px;height:14px;border:2px solid ${t.colorBgContainer};border-radius:50%;background:var(--accent);transform:translate(-50%,-50%)}
.fear .was{border-color:var(--accent);background:${t.colorBgContainer}}
.fear p{display:flex;justify-content:space-between;gap:8px;margin-top:8px}
.brief{display:grid;gap:16px;justify-items:start;margin-top:16px}
.brief>*{min-width:0;max-width:100%}
.brief>.manual,.brief>textarea{width:100%}
.manual{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:12px 24px}
.manual.short{grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr))}
.manual>div{display:grid;gap:4px;align-content:start}
.detail{display:grid;gap:24px}
.detail>*{min-width:0}
.detail .ant-list-item{gap:12px}.detail .ant-list-item>span:last-child{white-space:nowrap}
.big{font-size:30px;font-weight:600;line-height:1.2}
.page{display:grid;gap:16px;margin-top:20px}
.page>*{min-width:0}
.page h2.ant-typography{margin:0;font-size:24px;line-height:1.3}
.page .ant-card-body{padding:16px 20px}
.page-nav{display:flex;align-items:center;gap:12px 24px}
.page-nav .tools{margin-left:auto}
.page-head{display:flex;flex-wrap:wrap;align-items:center;gap:12px 24px}
.page-head>:last-child{margin-left:auto}
.page-price{display:flex;align-items:center;gap:12px;font-variant-numeric:tabular-nums}
.page-price small{display:block;font-size:13px}
.page .big{font-size:34px}
.page .jump{display:none}
.page-top{display:flex;flex-direction:column-reverse;gap:16px}
.page-row{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:16px}
.page-row>:only-child{grid-column:1/-1}
.page-row>:only-child .ant-list-items{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:32px}
.facts{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:16px 20px;margin:0}
.facts.five{grid-template-columns:repeat(5,minmax(0,1fr))}
.facts dt{color:var(--muted);font-size:13px}
.facts dd{margin:2px 0 0;font-size:16px;font-weight:600;font-variant-numeric:tabular-nums}
.facts small{margin-left:6px;font-size:13px;font-weight:400;white-space:nowrap}
.total{font-size:20px}
.score-parts{columns:2;column-gap:40px}
.score-parts>section{break-inside:avoid;padding-bottom:16px}
.score-parts header{display:flex;align-items:center;gap:12px;padding-bottom:6px;border-bottom:1px solid var(--line);font-variant-numeric:tabular-nums}
.score-parts header>i{flex:1;height:6px;border-radius:3px;background:var(--fill);overflow:hidden}
.score-parts header>i>i{display:block;height:100%;border-radius:3px;background:var(--accent)}
.score-parts header>b:last-child{margin-left:auto;min-width:56px;text-align:right}
.score-parts ul{margin:6px 0 0;padding:0;list-style:none}
.score-parts li{display:grid;grid-template-columns:16px minmax(0,1fr) auto;gap:8px;padding:3px 0;font-variant-numeric:tabular-nums}
.chart{margin:0}
.chart figcaption{display:flex;flex-wrap:wrap;gap:4px 16px;margin-bottom:8px;font-variant-numeric:tabular-nums}
.candles{display:grid;gap:12px}
.candles figcaption{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px 12px;margin:0}
.candles figcaption small{display:block;color:var(--muted);font-size:12px;white-space:nowrap}
.k-top{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;font-variant-numeric:tabular-nums}
.k-now{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline}
.k-top .ant-segmented-item-label{padding-inline:8px}
.k-signs{display:flex;gap:6px;margin-left:auto}
.k-signs .pill{padding-inline:10px}
.k-lines{display:grid;grid-template-columns:repeat(4,minmax(0,160px));gap:8px;font-variant-numeric:tabular-nums}
.k-lines .pill{justify-content:center;gap:5px;padding-inline:6px;font-weight:400}
.k-lines .pill[aria-pressed=true]{color:inherit}
.k-lines .pill[aria-pressed=false]{color:var(--muted)}
.k-lines .pill[aria-pressed=false] i{opacity:.35}
.k-lines .pill[aria-pressed=false] b{font-weight:400}
.k-lines i{flex:none;width:12px;height:3px;border-radius:2px}
.k-body{--main:300px;--sub:64px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 8px}
.page .k-body{--sub:clamp(52px,8vh,76px);--main:clamp(260px,calc(100vh - 254px - var(--rows)*(var(--sub) + 26px)),440px)}
.k-wait{display:grid;place-content:center;min-height:430px;border:1px dashed var(--line);border-radius:10px;text-align:center}
.page .k-wait{min-height:clamp(430px,calc(100vh - 220px),760px)}
.tile .plot>small{position:absolute;inset:0;display:grid;place-content:center;color:var(--muted)}
.k-plots,.k-axes{position:relative;display:grid;grid-template-rows:var(--main);grid-auto-rows:26px var(--sub)}
.k-plots{touch-action:pan-y;cursor:crosshair}
.k-plots>small{align-self:end;padding-bottom:4px;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}
.k-plots>small span{margin-left:10px}
.k-plots>small i{display:inline-block;width:12px;height:3px;margin-right:4px;border-radius:2px;vertical-align:middle}
.k-plots .plot.plot{height:auto;min-height:0}
.k-plots .plot svg{position:absolute;inset:0}
.plot path.wick{stroke:currentColor;stroke-width:1}
.plot path.cell{fill:currentColor;stroke:none}
.plot path.soft{opacity:.6}
.plot .level{stroke:var(--muted);stroke-dasharray:5 4;vector-effect:non-scaling-stroke}
.k-level{position:absolute;left:0;padding-inline:4px;border-radius:4px;background:color-mix(in srgb,var(--card) 78%,transparent);font-size:12px;font-variant-numeric:tabular-nums;transform:translateY(-100%);pointer-events:none}
.k-gap{position:absolute;bottom:0;padding-inline:3px;border:1px solid var(--line);border-radius:4px;background:var(--card);font-size:11px;line-height:16px;transform:translateX(-50%)}
.k-plots .cursor{position:absolute;inset-block:0;width:1px;background:var(--muted);pointer-events:none}
.k-axes>div{position:relative}
.k-axes{color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.k-axes span{position:absolute;left:0;white-space:nowrap;transform:translateY(-50%)}
.k-axes b{display:block;height:0;overflow:hidden;font-weight:400;white-space:nowrap}
.k-times{position:relative;height:18px;margin-top:6px;color:var(--muted);font-size:12px}
.k-times span{position:absolute;white-space:nowrap;transform:translateX(-50%)}
.plot{position:relative;height:320px;touch-action:pan-y;cursor:crosshair}
.page .plot{height:clamp(280px,calc(100vh - 460px),520px)}
.tile .plot{display:block;height:116px;cursor:inherit;touch-action:auto}
.tile .plot.low{height:26px}
.plot svg{display:block;width:100%;height:100%;overflow:visible}
.plot path{fill:none;stroke-width:2;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.plot path.average{stroke-width:1.5}
.plot .grid{stroke:var(--line);vector-effect:non-scaling-stroke}
.plot .cursor{position:absolute;inset-block:0;width:1px;background:var(--muted);pointer-events:none}
.chart figcaption .vs-name i,.vs-table th i{display:inline-block;width:14px;height:0;margin-right:6px;border-top:3px solid currentColor;border-radius:0;vertical-align:middle}
.chart figcaption .vs-name i.dashed,.vs-table th i.dashed{border-top-style:dashed}
.vs-name button{min-width:24px;height:24px;margin-left:2px;padding:0;border:0;border-radius:6px;background:none;color:var(--muted);font:inherit;font-size:12px;cursor:pointer}
.vs-name button:hover{background:var(--hover)}
.vs-stop{margin-left:auto}
.vs-body{display:grid;grid-template-columns:48px minmax(0,1fr) 112px;gap:8px}
.vs-axis,.vs-tails{position:relative;font-size:12px}
.vs-axis span{position:absolute;right:0;transform:translateY(-50%);color:var(--muted);font-variant-numeric:tabular-nums}
.vs-tails>span{position:absolute;left:0;right:0;display:flex;align-items:center;gap:6px;transform:translateY(-50%);font-size:13px}
.vs-tails i{flex:none;width:8px;height:8px;border-radius:50%}
.vs-tails span span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.plot .zero{stroke:var(--muted)}
.plot .mark{stroke:var(--edge);stroke-dasharray:3 4}
.plot path.dashed{stroke-dasharray:5 4}
.vs-dates{margin:6px 120px 0 56px}
.chart>p{margin:8px 0 0}
.vs-table{overflow-x:auto}
.vs-table table{width:100%;border-collapse:separate;border-spacing:0;font-variant-numeric:tabular-nums}
.vs-table th,.vs-table td{padding:8px 12px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
.vs-table th:first-child,.vs-table td:first-child{position:sticky;left:0;z-index:1;background:var(--card);text-align:left}
.vs-table tbody th{color:var(--muted);font-weight:400}
.vs-table thead th{vertical-align:top}
.vs-table thead small{display:block;max-width:150px;margin-left:auto;overflow:hidden;text-overflow:ellipsis;font-weight:400}
.vs-table .on>*,.vs-table .on>:first-child{background:var(--picked)}
.vs-table .on th{color:inherit;font-weight:600}
.vs-table .ant-tag{margin:0}
footer{padding-block:24px 40px}
footer p{margin:0 0 8px}
@media (min-width:1200px){
.markets button{grid-template-columns:minmax(0,auto) minmax(82px,1fr);column-gap:12px}
.markets .trend{display:grid;grid-area:1/2/3/3;grid-template-rows:20px 28px;justify-items:end;align-items:center;gap:0}
.markets .trend .spark{width:100%;max-width:140px;height:24px}
.page-top{display:grid;grid-template-columns:minmax(0,1fr) 320px}
.page-top .k-body{--main:clamp(240px,calc(100vh - 420px - var(--rows)*(var(--sub) + 26px)),560px)}
#stock-facts .ant-card-body,#stock-facts .detail{height:100%}
#stock-facts .facts{grid-template-columns:minmax(0,1fr);gap:0;height:100%;max-height:780px}
#stock-facts .facts>div{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-block:6px;border-top:1px solid var(--line)}
#stock-facts .facts>div:first-child{border-top:0}
#stock-facts .facts dt{flex:none}
#stock-facts .facts dd{margin:0;text-align:right}
}
@media (max-width:1100px){
.band .wrap{gap:14px}
.band h1{width:2em}
.ant-list-header:has(.row.watch){display:none}
.row.watch{grid-template-columns:minmax(0,1fr) 108px 92px 80px 72px 84px;gap:10px 16px;align-items:start}
.star:has(+.row.watch){align-self:start}
.row.watch .place{grid-row:2;grid-column:1/-1}
.row.watch .none{display:none}
.row.watch .lab{position:static;width:auto;height:auto;clip-path:none;color:var(--muted);font-size:13px}
.own .lab{display:block}
}
@media (max-width:960px){
.row.stock{grid-template-columns:minmax(0,1fr) 72px 92px 60px 52px 84px 28px;gap:4px 12px}
.row.stock.crypto{grid-template-columns:minmax(0,1fr) 92px 92px 60px 52px 84px 28px}
.d20,.row.stock.crypto .spark,.row.crypto.head span:nth-child(2){display:none}
.mid{display:inline}
}
@media (max-width:960px){
.page-row{grid-template-columns:minmax(0,1fr)}
.facts{grid-template-columns:repeat(4,minmax(0,1fr))}
.page .jump{display:flex}
}
@media (max-width:760px){
.to-page{display:none}
.plot{height:240px}
.page .plot{height:260px}
.k-body,.page .k-body{--main:250px;--sub:60px}
.candles figcaption{grid-template-columns:repeat(3,minmax(0,1fr)) auto;gap:8px}
.k-top{gap:8px}
.k-top .ant-segmented,.k-now{flex:0 0 100%}
.k-top .ant-segmented-group{width:100%}
.k-top .ant-segmented-item{flex:1}
.k-top .ant-segmented-item-label{padding-inline:2px}
.k-now{order:1}
.k-signs{margin:0}
.k-signs+button{margin-left:auto}
.jump{gap:6px}
.jump .pill{flex:1 0 auto;justify-content:center;padding-inline:4px}
.proofs .ant-segmented-item-label{align-items:flex-start;gap:8px;padding:8px 10px}
.proofs .icon{width:20px;height:20px;margin-top:2px}
.row.test{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 12px;align-items:start}
.row.test .who{grid-column:1/3}
.row.test .verdict{justify-self:end}
.row.test.exits{grid-template-columns:repeat(3,minmax(0,1fr))}
.row.test .gap-cell,.row.test .rest,.row.test .ends{grid-column:1/-1}
.row.test .gap-cell{order:1;flex-wrap:wrap;gap:4px 12px}
.row.test .gap-cell .lab{flex:0 0 100%}
.row.test .end{text-align:left}
.row.test .lab{position:static;display:block;width:auto;height:auto;clip-path:none;color:var(--muted)}
.ant-list-header:has(.row.test){display:none}
.toolbar .field,.toolbar .field.sort,.screener .toolbar>.toggle{flex:1 1 calc(50% - 4px)}
.screener .toolbar .ant-input-affix-wrapper{flex-basis:120px}
.screener .toolbar>.toggle,.toolbar .field.sort{flex-basis:90px}
.screener .toolbar>.toggle{padding-inline:8px}
.screener .toolbar>.toggle .i-tune,.views .icon+span{display:none}
.views.ant-segmented .ant-segmented-item-label{min-width:32px;padding:0}
.views .icon{margin:0}
.wall .ant-list-items{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.wall .ant-list-header{padding-block:10px 0}
.tile>button:first-child{padding:8px}
.tile .plot{height:88px}
.guide li{grid-template-columns:minmax(0,1fr);gap:6px}
.guide .guide-head{display:none}
.guide li small{display:inline;margin:0 0 0 8px}
.guide-past .lab{position:static;flex:0 0 100%;height:auto;clip-path:none;color:var(--muted);font-size:13px}
.screener .ant-list{margin-top:10px;border-top:1px solid var(--line)}
.toolbar .push{flex:1 1 100%}
.editor{padding:12px}
.rule{grid-template-columns:minmax(0,1fr) 36px;padding:4px 6px 4px 12px}
.rule:has(.rule-range,.rule-list){padding-bottom:10px}
.rule-range,.rule-list{grid-column:1/-1;grid-row:2;margin-right:6px}
.rule-range .ant-input-number{flex:1 1 0;width:auto;min-width:0}
.rule-range>span:last-child{flex:none;width:auto}
.rule-range>span:last-child:empty{display:none}
.rule-list{width:auto}
.rule-x{grid-column:2}
.editor-foot>b{flex:1}
.editor-foot>.ant-btn:not(.ant-btn-variant-text){order:1;flex:1 1 100%}
.save-as{order:2;flex:1 1 100%;margin:0}
.save-as .ant-input-affix-wrapper{flex:1 1 130px;width:auto}
.page .ant-card-body{padding:12px}
.vs-body{grid-template-columns:44px minmax(0,1fr)}
.vs-tails{display:none}
.vs-stop{padding-inline:4px}
.vs-dates{margin:6px 0 0 52px}
.vs-table th,.vs-table td{padding:8px}
.vs-table thead small{max-width:88px}
.ant-drawer .stepper>span{display:none}
.toast{bottom:84px}
#root:has(.toast .note) footer{padding-bottom:180px}
.page-head{gap:12px 16px}
.page-head>:last-child{margin-left:0}
.page-name{flex:1 1 60%}
.page-top{flex-direction:column}
.page-row>:only-child .ant-list-items{grid-template-columns:minmax(0,1fr)}
.facts,.facts.five{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px}
.score-parts{columns:1}
.wide{display:none}
.row.watch .first{display:inline}
.regime{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px}
.regime .ant-statistic-content{font-size:17px}
.band{padding-block:8px}
.band .wrap{gap:10px}
.band h1{font-size:17px;line-height:1.3}
.markets{gap:6px}
.markets button{grid-template-rows:18px 40px;padding:4px 6px}
.markets button>span{column-gap:4px;font-size:12px;line-height:18px}
.markets .quote{row-gap:0;align-content:start;font-size:12px;line-height:18px}
.markets .quote b{flex:0 0 100%;font-size:16px;line-height:22px}
.scope{flex:1 1 100%}
.scope .ant-segmented,.scope .ant-segmented-group{width:100%}
.scope .ant-segmented-item{flex:1}
.scope .ant-segmented-item-label{padding-inline:4px}
.overview dl{flex-basis:100%;display:grid;grid-template-columns:repeat(2,auto);justify-content:space-between;gap:4px 12px}
.overview dl>div{gap:6px}
.overview dl>div:first-child:nth-last-child(odd){grid-column:1/-1}
.changed{flex:1 1 100%;gap:6px}
.changed>.muted{display:none}
.changed .ant-btn{flex:1 1 auto;padding-inline:4px;font-size:13px}
.changed .i-down{display:none}
.field{flex:1 1 calc(50% - 6px);width:auto;min-width:0}
.ant-pagination{--ant-pagination-item-spacing-actual:4px;flex-wrap:wrap;row-gap:8px}
.ant-pagination .ant-pagination-total-text{flex:0 0 100%;margin:0;text-align:center}
.review,.pair{grid-template-columns:minmax(0,1fr)}
.row.stock,.row.stock.crypto{grid-template-columns:minmax(0,1fr) auto}
.row.stock .spark,.ant-list-header:has(.row.stock){display:none}
.row.stock .tail{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;font-size:13px}
.row.stock .tail .lab{font-size:12px}
.row.stock .setup{order:-1}.row.stock .score{margin-left:auto}
.row.stock .live{order:1;grid-column:1/-1;display:flex;flex-wrap:wrap;gap:0 12px;text-align:left;font-size:13px}
.row.stock .lab{position:static;width:auto;height:auto;clip-path:none;color:var(--muted)}
.row.watch{grid-template-columns:minmax(0,1fr) auto;gap:6px 12px}
.row.watch .title{display:flex;gap:6px}
.row.watch .title>*{flex:none}
.row.watch .title>:first-child{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row.watch .wide{display:none}
.row.watch .now small,.row.watch .kind small{display:inline;margin-left:6px}
.row.watch .kind{justify-self:end}
.row.watch .kind .ant-tag{margin:0}
.totals{grid-template-columns:repeat(2,minmax(0,1fr))}
.totals b{font-size:19px}
.by-market>div:first-child{display:none}
.by-market>div{grid-template-columns:repeat(2,minmax(0,1fr))}
.by-market>div>:first-child{grid-column:1/-1;font-weight:600}
.by-market>div>:first-child small{display:inline;margin-left:8px;font-weight:400}
.by-market>div>:not(:first-child){text-align:left}
.by-market .lab{position:static;display:block;width:auto;height:auto;clip-path:none;color:var(--muted);font-size:13px}
.by-market small{display:inline;margin-left:6px}
.own{display:flex;flex-wrap:wrap;gap:0 10px;align-items:center;font-size:13px}
.own small{display:inline;margin-left:4px;white-space:nowrap}
.own .end{text-align:left}
.own .lab{display:inline}
.own .cost{width:112px}
.ranks{grid-template-columns:minmax(0,1fr)}
.tints{grid-template-columns:repeat(auto-fill,minmax(140px,1fr))}
.row.turn{grid-template-columns:minmax(0,1fr) auto auto;gap:4px 12px;padding-block:8px}
.row.turn .heats{grid-row:2;grid-column:1/-1;font-size:12px}
.row.turn.head .end{display:none}
.row.news{grid-template-columns:minmax(0,1fr) 96px}
.row.news .what{grid-row:2;grid-column:1/-1}
.row.peer{grid-template-columns:minmax(0,1fr) 92px 36px;gap:0 10px}
.row.peer .spark,.row.peer .wide,.row.peer.head>:nth-child(2),.row.peer.head>:nth-child(4){display:none}
.row.peer:not(.head)>:nth-child(1),.row.peer:not(.head)>:last-child{grid-row:1/3}
.row.peer:not(.head)>:last-child{grid-column:3}
.row.peer:not(.head)>:nth-child(4){grid-area:2/2;font-size:13px}
.row.track{grid-template-columns:44px 36px repeat(3,minmax(0,1fr));gap:4px 8px}
.row.track small{font-size:12px;white-space:nowrap}
.ant-tabs .ant-tabs-nav .ant-tabs-tab{font-size:14px}
.ant-tabs .ant-tabs-nav .ant-tabs-tab+.ant-tabs-tab{margin-left:14px}
.row.chip{grid-template-columns:44px repeat(3,minmax(0,1fr)) minmax(0,1.1fr)}
.glance>div{grid-template-columns:minmax(0,1fr)}
.map{height:700px}
.row.flow{grid-template-columns:44px repeat(3,minmax(0,1fr)) minmax(0,1.15fr);gap:4px}
}
@media (max-width:650px){
.k-lines{grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.k-lines .pill{flex-wrap:wrap;gap:0 4px;padding:4px 2px;border-radius:12px;font-size:12px;line-height:1.45}
.k-lines b{flex:0 0 100%}
}
@media (max-width:409px),(min-width:761px) and (max-width:899px){.markets .points{display:none}}
@media (max-width:400px){
.row.stock{padding-inline:4px}
.row.stock .tail{gap:4px}
}
@media (max-width:374px){
.markets .quote b{font-size:15px}
.ant-tabs .ant-tabs-nav .ant-tabs-tab+.ant-tabs-tab{margin-left:10px}
}
@media (max-width:350px){
.markets .quote b{font-size:13px}
.overview dl{grid-template-columns:minmax(0,1fr)}
.overview dl>div{white-space:normal}
.stepper small{display:none}
.stepper>span{min-width:0}
.scope .ant-segmented{font-size:12px}
.scope .ant-segmented-item-label{padding-inline:2px}
.map-key i{width:29px}
.tints button{grid-template-columns:minmax(0,1fr) auto 52px}
.tints b{grid-column:auto}
.tints span{text-align:right}
}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

function Styles({ dark }) {
  const { token } = theme.useToken();
  return <style>{styles(token, dark)}</style>;
}

function Root() {
  const dark = useMedia('(prefers-color-scheme: dark)');
  const still = useMedia(STILL);
  const light = useSelector((s) => s.view.light);
  const config = useMemo(() => ({
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: dark ? '#5a9cf0' : '#1c64c4', colorPrimaryBorder: dark ? '#5a9cf0' : '#1c64c4', colorLink: dark ? '#5a9cf0' : '#1c64c4',
      colorTextTertiary: dark ? 'rgba(255,255,255,0.65)' : 'rgba(0,0,0,0.65)', colorTextPlaceholder: dark ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.6)',
      borderRadius: 8, motion: !still,
      fontFamily: 'system-ui, -apple-system, "Segoe UI", "Noto Sans TC", "Microsoft JhengHei", sans-serif',
    },
    // 預設的底色和頁面背景一樣，看不出是一組切換鈕
    components: dark
      ? { Segmented: { trackBg: '#242b34', itemSelectedBg: '#465363', itemSelectedColor: '#fff' }, Button: { primaryColor: '#08131f' } }
      : { Segmented: { trackBg: '#e1e7ee', itemSelectedColor: '#1c64c4' } },
  }), [dark, still]);
  return (
    <ConfigProvider locale={zhTW} theme={config}>
      <Styles dark={dark} />
      {LOGIN_KEY ? <AppLogin /> : <App />}
      {light && !still && <MouseLight dark={dark} />}
    </ConfigProvider>
  );
}

document.title = TITLE;
document.documentElement.lang = 'zh-Hant';
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Provider store={store}>
      <Root />
    </Provider>
  </StrictMode>,
);
