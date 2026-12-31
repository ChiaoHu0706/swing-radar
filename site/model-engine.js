// Model｜指標、波段評分、型態判斷與回測。只做計算，不碰畫面。資料列：{symbol, name, board, bench, weight, sector, sub, themes, group, d, o, h, l, c, v}
(() => {
  const PASS = 70; // 波段候選門檻
  const STOP = 2, GOAL = 4; // 停損與目標參考各是幾倍 ATR，自選股也用這兩個數字

  const sma = (a, n) => {
    const out = new Array(a.length).fill(null);
    let s = 0;
    for (let i = 0; i < a.length; i++) {
      s += a[i];
      if (i >= n) s -= a[i - n];
      if (i >= n - 1) out[i] = s / n;
    }
    return out;
  };
  const ema = (a, n) => {
    const k = 2 / (n + 1), out = [];
    a.forEach((x, i) => { out[i] = i ? out[i - 1] + k * (x - out[i - 1]) : x; });
    return out;
  };

  // 資料列的日線陣列以 JSON 文字傳入，解開後沿用同一份
  const opened = new WeakMap();
  const open = (rows) => rows.map((r) => {
    if (typeof r.c !== 'string') return r;
    if (!opened.has(r)) opened.set(r, {...r, ...Object.fromEntries(['d', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, JSON.parse(r[k])]))});
    return opened.get(r);
  });

  const cache = new WeakMap();
  // 一檔股票的全部技術指標（與日線等長的陣列）
  function ind(row) {
    if (cache.has(row)) return cache.get(row);
    const {c, h, l, v} = row, n = c.length;
    const x = {ma: {}};
    for (const p of [5, 10, 20, 60, 120, 240]) x.ma[p] = sma(c, p);
    x.v5 = sma(v, 5); x.v20 = sma(v, 20);
    // MACD 12-26-9
    const e12 = ema(c, 12), e26 = ema(c, 26);
    x.dif = c.map((_, i) => e12[i] - e26[i]);
    x.dea = ema(x.dif, 9);
    x.hist = x.dif.map((d, i) => d - x.dea[i]);
    // RSI 14（Wilder）與 ATR 14（Wilder）
    x.rsi = new Array(n).fill(null); x.atr = new Array(n).fill(null);
    let g = 0, b = 0, tr = 0;
    for (let i = 1; i < n; i++) {
      const up = Math.max(c[i] - c[i - 1], 0), dn = Math.max(c[i - 1] - c[i], 0);
      const t = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
      if (i <= 14) { g += up / 14; b += dn / 14; tr += t / 14; }
      else { g = (g * 13 + up) / 14; b = (b * 13 + dn) / 14; tr = (tr * 13 + t) / 14; }
      if (i >= 14) { x.rsi[i] = g + b === 0 ? 50 : 100 * g / (g + b); x.atr[i] = tr; }
    }
    // KD 9-3-3
    x.k = new Array(n).fill(null); x.dd = new Array(n).fill(null);
    let K = 50, D = 50;
    for (let i = 8; i < n; i++) {
      let hi = -Infinity, lo = Infinity;
      for (let j = i - 8; j <= i; j++) { if (h[j] > hi) hi = h[j]; if (l[j] < lo) lo = l[j]; }
      const rsv = hi === lo ? 50 : 100 * (c[i] - lo) / (hi - lo);
      K = (2 * K + rsv) / 3; D = (2 * D + K) / 3;
      x.k[i] = K; x.dd[i] = D;
    }
    cache.set(row, x);
    return x;
  }

  // 基準指數在某日（或之前最近一日）的收盤
  function benchAt(b, day) {
    let lo = 0, hi = b.d.length - 1, at = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (b.d[m] <= day) { at = m; lo = m + 1; } else hi = m - 1; }
    return at < 0 ? null : b.c[at];
  }
  const excess = (row, b, i, n) => {
    if (i < n) return null;
    const p = benchAt(b, row.d[i]), q = benchAt(b, row.d[i - n]);
    return p && q ? 100 * (row.c[i] / row.c[i - n] - p / q) : null;
  };

  // 第 i 根日線當下的評分，只用到 i 為止的資料
  function rate(row, b, i) {
    const x = ind(row), {c, h, l, v} = row, m = x.ma, px = c[i], atr = x.atr[i];
    if (i < 70 || m[60][i - 10] == null || !atr) return null;
    let up = 0, dn = 0, hi20 = -Infinity, lo20 = Infinity;
    for (let j = i - 19; j <= i; j++) {
      if (c[j] > c[j - 1]) up += v[j]; else if (c[j] < c[j - 1]) dn += v[j];
      if (h[j] > hi20) hi20 = h[j];
      if (l[j] < lo20) lo20 = l[j];
    }
    let prevHigh = -Infinity;
    for (let j = i - 22; j <= i - 3; j++) if (h[j] > prevHigh) prevHigh = h[j];
    const rsi = x.rsi[i], volr = x.v20[i] ? x.v5[i] / x.v20[i] : null;
    const rs20 = excess(row, b, i, 20), rs60 = excess(row, b, i, 60), stretch = (px - m[20][i]) / atr;
    const r = [
      ['趨勢', '收盤站上月線（20 日）', 8, px > m[20][i]],
      ['趨勢', '5 日 > 10 日 > 20 日線', 8, m[5][i] > m[10][i] && m[10][i] > m[20][i]],
      ['趨勢', '月線在季線（60 日）之上', 8, m[20][i] > m[60][i]],
      ['趨勢', '月線上揚', 8, m[20][i] > m[20][i - 5]],
      ['趨勢', '季線上揚', 8, m[60][i] > m[60][i - 10]],
      ['動能', 'RSI 落在 50 到 70', 10, rsi >= 50 && rsi <= 70],
      ['動能', 'MACD 柱狀為正', 5, x.hist[i] > 0],
      ['動能', 'DIF 在零軸之上', 5, x.dif[i] > 0],
      ['動能', 'K 值在 D 值之上', 5, x.k[i] > x.dd[i]],
      ['量能', '5 日均量大於 20 日均量', 7, volr >= 1],
      ['量能', '20 日內上漲量大於下跌量', 8, up > dn],
      ['相對強弱', '近 20 日贏過基準', 8, rs20 > 0],
      ['相對強弱', '近 60 日贏過基準', 12, rs60 > 0],
      ['過熱扣分', '高於月線超過 3 倍 ATR 或 RSI 超過 80', -15, stretch > 3 || rsi > 80],
    ];
    const score = Math.max(0, r.reduce((s, q) => s + (q[3] ? q[2] : 0), 0));
    const trend = px > m[60][i] && m[20][i] > m[60][i] && m[60][i] > m[60][i - 10];
    const crossed = m[5][i] > m[20][i] && m[5][i - 5] <= m[20][i - 5];
    let volBreak = false;
    for (let j = i - 2; j <= i; j++) if (c[j] > prevHigh && v[j] >= 1.3 * x.v20[j]) volBreak = true;
    let setup = '無明確型態';
    if (stretch > 3 || rsi > 80) setup = '過熱';
    else if (px < m[20][i] && m[20][i] < m[60][i]) setup = '空頭走勢';
    else if (volBreak && px > prevHigh && px > m[20][i]) setup = '帶量突破';
    else if (trend && px >= m[20][i] && Math.min(l[i], l[i - 1], l[i - 2]) <= m[20][i] + 0.5 * atr) setup = '拉回月線';
    else if (trend && m[5][i] > m[10][i] && m[10][i] > m[20][i]) setup = '多頭續強';
    else if (crossed && px > m[20][i]) setup = '低檔轉強';
    const candidate = score >= PASS && ['帶量突破', '拉回月線', '多頭續強'].includes(setup);
    return {score, setup, candidate, rules: r, rsi, volr, rs20, rs60, stretch, atr, hi20, lo20};
  }

  const benchOf = (rows) => rows.find((r) => r.bench);
  const ret = (c, n) => (c.length > n ? 100 * (c[c.length - 1] / c[c.length - 1 - n] - 1) : null);

  // 三個市場全部個股的最新評分
  function screen(sets) {
    const out = [];
    for (const [market, raw] of Object.entries(sets)) {
      const rows = open(raw);
      const b = benchOf(rows);
      if (!b) continue;
      for (const row of rows) {
        if (row.board === 'index') continue;
        const i = row.c.length - 1, q = rate(row, b, i);
        if (!q) continue;
        const x = ind(row), px = row.c[i], off = (v) => 100 * (v / px - 1);
        out.push({
          ma120: x.ma[120][i], ma240: x.ma[240][i], targetp: off(px + GOAL * q.atr), stopp: off(px - STOP * q.atr), hi20p: off(q.hi20), lo20p: off(q.lo20), ma20p: off(x.ma[20][i]),
          symbol: row.symbol, name: row.name, en: row.en || '', abbr: row.abbr || '', market, board: row.board, date: row.d[i],
          close: px, chg: ret(row.c, 1), weight: row.weight, dow: row.dow ?? null, ndx: row.ndx ?? null, sox: row.sox ?? null, score: q.score, setup: q.setup, candidate: q.candidate,
          indexes: market === 'us' ? Object.values(INDEXES).filter((x) => row[x.weight] != null).map((x) => x.name).join('、') : '',
          sector: row.sector || '未分類', sub: row.sub || '', themes: row.themes || '', group: row.group || '',
          ma5: x.ma[5][i], ma10: x.ma[10][i], ma20: x.ma[20][i], ma60: x.ma[60][i],
          bias: 100 * (px / x.ma[20][i] - 1), rsi: q.rsi, k: x.k[i], volr: q.volr, ret20: ret(row.c, 20), rs20: q.rs20, rs60: q.rs60,
          atrp: 100 * q.atr / px, stop: px - STOP * q.atr, target: px + GOAL * q.atr, hi20: q.hi20, lo20: q.lo20,
        });
      }
    }
    return out.sort((p, q) => q.score - p.score || (q.rs60 ?? 0) - (p.rs60 ?? 0));
  }

  // 一個指數的位置，加上它那群個股的廣度
  function stand(b, mine) {
    const x = ind(b), i = b.c.length - 1, share = (f) => (mine.length ? 100 * mine.filter(f).length / mine.length : null);
    return {
      date: b.d[i], close: b.c[i], chg: ret(b.c, 1), ma20: x.ma[20][i], ma60: x.ma[60][i],
      on20: b.c[i] > x.ma[20][i], on60: b.c[i] > x.ma[60][i], total: mine.length,
      picks: mine.filter((r) => r.candidate).length,
      above20: share((r) => r.close > r.ma20), above60: share((r) => r.close > r.ma60),
      covered: mine.filter((r) => r.board !== 'tpex').reduce((s, r) => s + (r.weight || 0), 0),
    };
  }
  // 各市場大盤位置與廣度。沒有基準指數的市場（資料沒載入）略過，不影響其他市場
  const regime = (sets, all) => Object.entries(sets).flatMap(([market, raw]) => {
    const b = benchOf(open(raw));
    return b ? [{market, ...stand(b, all.filter((r) => r.market === market))}] : [];
  });

  // 美股四大指數。weight 是資料列裡存放該指數權值的欄位，不是成分股的就沒有值
  const INDEXES = {
    dow: {symbol: '^DJI', weight: 'dow', name: '道瓊工業'}, sp500: {symbol: '^GSPC', weight: 'weight', name: 'S&P 500'},
    ndx: {symbol: '^IXIC', weight: 'ndx', name: '那斯達克 100'}, sox: {symbol: '^SOX', weight: 'sox', name: '費城半導體'},
  };
  const indexOf = (p) => (p.market === 'us' && Object.hasOwn(INDEXES, p.index || '') ? p.index : '');
  // 目前的股票池：所選市場的個股；美股選了指數就只留成分股，權值換成占那個指數的比重
  function pool(all, p) {
    const key = indexOf(p), mine = all.filter((r) => r.market === p.market);
    if (!key) return mine;
    const f = INDEXES[key].weight;
    return mine.filter((r) => r[f] != null).map((r) => ({...r, weight: r[f], board: key}));
  }
  const indexes = (us, all) => open(us).flatMap((b) => {
    const key = Object.keys(INDEXES).find((k) => INDEXES[k].symbol === b.symbol);
    return key ? [{index: key, market: 'us', ...stand(b, pool(all, {market: 'us', index: key}))}] : [];
  });

  // 回測：每 5 根取樣一次，候選股之後 5／10／20 根的平均報酬，對照同一天整個股票池
  function test(sets) {
    const out = [];
    for (const [market, raw] of Object.entries(sets)) {
      const rows = open(raw);
      const b = benchOf(rows), days = new Map();
      for (const row of rows) {
        if (row.board === 'index') continue;
        const at = new Map(row.d.map((d, i) => [d, i]));
        for (let j = b.d.length - 6; j >= 70; j -= 5) {
          const i = at.get(b.d[j]);
          if (i == null) continue;
          const q = rate(row, b, i);
          if (!q) continue;
          if (!days.has(b.d[j])) days.set(b.d[j], []);
          days.get(b.d[j]).push([q.candidate, ...[5, 10, 20].map((n) => (i + n < row.c.length ? 100 * (row.c[i + n] / row.c[i] - 1) : null))]);
        }
      }
      [5, 10, 20].forEach((n, k) => {
        // 每個取樣日先算候選股平均與股票池平均，再對日期取平均，避免訊號多的日子主導結果
        const sigs = [], pools = []; let win = 0, cnt = 0;
        for (const list of days.values()) {
          const ok = list.filter((q) => q[k + 1] != null), sig = ok.filter((q) => q[0]), mean = (a) => a.reduce((s, q) => s + q[k + 1], 0) / a.length;
          if (!sig.length) continue;
          sigs.push(mean(sig)); pools.push(mean(ok)); cnt += sig.length; win += sig.filter((q) => q[k + 1] > 0).length;
        }
        const m = sigs.length, avg = (a) => a.reduce((s, q) => s + q, 0) / a.length;
        if (m < 3) return;
        const gaps = sigs.map((s, i) => s - pools[i]), edge = avg(gaps), sd = Math.sqrt(gaps.reduce((s, g) => s + (g - edge) ** 2, 0) / (m - 1));
        // 持有期重疊，有效樣本數以不重疊的段數計
        const err = 1.96 * sd / Math.sqrt(Math.max(2, m * 5 / n));
        out.push({key: `${market}-${n}`, market, hold: n, n: cnt, dates: m, avg: avg(sigs), pool: avg(pools), edge, err, win: 100 * win / cnt, better: 100 * gaps.filter((g) => g > 0).length / m});
      });
    }
    return out;
  }

  App.model.engine = {PASS, STOP, GOAL, open, ind, rate, screen, regime, indexes, indexOf, pool, test, benchOf};
})();
