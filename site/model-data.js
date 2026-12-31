// Model｜資料集的整理與計算。每個 dash.calc 都會列在頁面的「來源」面板，不碰畫面。
(() => {
  const {L} = App.i18n;

  dash.calc('all', {
    title: L('全部個股評分', 'All stock scores'), description: L('三個市場每檔股票最新一根日線的指標、分數與型態。', 'Indicators, score and setup of every stock on its latest daily bar.'),
    inputs: ['tw', 'us', 'crypto'], fn: (tw, us, crypto) => App.model.engine.screen({tw, us, crypto}),
  });
  dash.calc('regime', {
    title: L('大盤與廣度', 'Market and breadth'), description: L('各市場基準指數的位置，以及站上月線、季線的個股比例。', 'Where each benchmark stands, and the share of stocks above their 20- and 60-day averages.'),
    inputs: ['tw', 'us', 'crypto', 'all'], fn: (tw, us, crypto, all) => App.model.engine.regime({tw, us, crypto}, all),
  });
  dash.calc('indexes', {
    title: L('美股四大指數', 'Four US indexes'), description: L('道瓊工業、S&P 500、那斯達克、費城半導體的位置，以及各自成分股站上月線、季線的比例；S&P 500 只計股票池內的成分股，那斯達克的點位是綜合指數，成分股用那斯達克 100。', 'Where the Dow, S&P 500, Nasdaq and PHLX Semiconductor indexes stand, and the share of their members above the 20- and 60-day averages; for the S&P 500, only the members in the pool. The Nasdaq level is the Composite, its members are the Nasdaq-100.'),
    inputs: ['us', 'all'], fn: (us, all) => App.model.engine.indexes(us, all),
  });
  dash.calc('now', {
    title: L('目前市場', 'Current market'), description: L('目前所選市場或美股指數的位置與廣度。', 'Trend and breadth of the selected market or US index.'),
    inputs: ['regime', 'indexes'],
    fn: (regime, indexes) => {
      const p = dash.params(), key = App.model.engine.indexOf(p);
      return key ? indexes.filter((r) => r.index === key) : regime.filter((r) => r.market === p.market);
    },
  });
  dash.calc('mine', {
    title: L('目前股票池', 'Current stock pool'), description: L('所選市場的個股；美股選了指數時只留成分股，權值是占那個指數的比重。', 'Stocks of the selected market. With a US index chosen, only its members, weighted within that index.'),
    inputs: ['all'], fn: (all) => App.model.engine.pool(all, dash.params()),
  });
  dash.calc('view', {
    title: L('篩選後清單', 'Filtered list'), description: L('套用市場、族群、題材、集團、型態與搜尋後的個股，依所選欄位排序。', 'Stocks left after the market, sector, theme, group, setup and search filters, in the chosen order.'),
    inputs: ['mine'],
    fn: (mine) => {
      const p = dash.params(), q = (p.q || '').trim().toLowerCase(), has = (s, x) => s.split('、').includes(x), sectors = (p.sector || '').split('|'); // 族群可以一次選好幾個，用 | 隔開
      const rows = mine.filter((r) => (p.only === 'all' || r.candidate) && (!p.sector || sectors.includes(r.sector || '')) && (!p.theme || has(r.themes, p.theme))
        && (!p.group || has(r.group, p.group)) && (!p.setup || r.setup === p.setup) && (!q || `${r.symbol} ${r.name} ${r.en} ${r.abbr}`.toLowerCase().includes(q)));
      const k = p.sort || 'score', s = p.dir === 'asc' ? 1 : -1;
      const none = (v) => v == null || v === '', cmp = (a, b) => none(a) - none(b) || (none(a) ? 0 : s * (typeof a === 'string' ? a.localeCompare(b, 'zh-Hant') : a - b)); // 沒有值的一律排最後
      const otc = (r) => +(k === 'weight' && r.board === 'tpex'); // 上櫃股占的是上櫃市值，不能和上市股比大小，所以接在後面
      return rows.sort((a, b) => none(a[k]) - none(b[k]) || otc(a) - otc(b) || cmp(a[k], b[k]) || b.score - a.score || (b.rs60 ?? 0) - (a.rs60 ?? 0));
    },
  });
  dash.calc('best', {
    title: L('波段候選', 'Swing candidates'), description: L('目前市場符合波段條件的個股，分數高的在前。', 'Stocks in the selected market that meet the swing rules, highest score first.'),
    inputs: ['mine'], fn: (mine) => mine.filter((r) => r.candidate),
  });
  dash.calc('pick', {
    title: L('目前看的個股', 'Selected stock'), description: L('個股分析頁這一檔的指標與參考價位；還沒點選時是分數最高的波段候選，沒有候選時才是分數最高的個股。', 'Indicators and reference prices of the stock on the Stock page: the top candidate until one is chosen, or the highest score when there are no candidates.'),
    inputs: ['mine', 'best'],
    fn: (mine, best) => {
      const p = dash.params(), row = mine.find((r) => r.symbol === p.pick) || best[0] || mine[0];
      return row ? [row] : [];
    },
  });
  dash.calc('rules', {
    title: L('評分明細', 'Score breakdown'), description: L('目前個股每一項條件的得分。', 'Points the selected stock earned on each rule.'),
    inputs: ['tw', 'us', 'crypto', 'pick'],
    fn: (tw, us, crypto, pick) => {
      if (!pick.length) return [];
      const E = App.model.engine, rows = E.open({tw, us, crypto}[pick[0].market]), row = rows.find((r) => r.symbol === pick[0].symbol);
      return E.rate(row, E.benchOf(rows), row.c.length - 1).rules.map(([part, label, max, ok]) => ({label, part, max, ok, got: ok ? max : 0}));
    },
  });
  dash.calc('groups', {
    title: L('類股強弱', 'Group strength'), description: L('依族群、題材或集團彙整：20 日漲跌幅中位數、權值占比合計、候選檔數。上櫃股不計入占比合計。', 'Median 20-day change, total index weight and number of candidates by sector, theme or corporate group. OTC stocks are left out of the weight total.'),
    inputs: ['mine'],
    fn: (mine) => {
      const p = dash.params(), dim = p.dim || 'sector', map = new Map();
      for (const r of mine) for (const name of (r[dim] || '').split('、')) if (name) map.set(name, [...(map.get(name) || []), r]);
      return [...map].map(([name, m]) => ({
        name, n: m.length, picks: m.filter((r) => r.candidate).length, ret20: d3.median(m, (r) => r.ret20),
        weight: d3.sum(m.filter((r) => r.board !== 'tpex'), (r) => r.weight),
      })).sort((a, b) => b.ret20 - a.ret20);
    },
  });
  dash.calc('test', {
    title: L('規則回測', 'Rule backtest'), description: L('每 5 個交易日取樣一次，比較候選股與同一天整個股票池之後 5、10、20 日的報酬。', 'Sampled every 5 sessions: returns of candidates over the next 5, 10 and 20 sessions against the whole pool on the same day.'),
    inputs: ['tw', 'us', 'crypto'], fn: (tw, us, crypto) => App.model.engine.test({tw, us, crypto}),
  });
  dash.calc('tested', {title: L('目前市場的回測', 'Backtest, current market'), description: L('規則回測中，目前所選市場的部分。', 'The selected market’s part of the backtest.'), inputs: ['test'], fn: (test) => test.filter((r) => r.market === dash.params().market)});
  dash.calc('edge20', {
    title: L('20 日差距', '20-day gap'), description: L('候選股與股票池 20 日平均報酬差距的大小。', 'Size of the 20-day average return gap between candidates and the pool.'),
    inputs: ['tested'], fn: (tested) => tested.filter((r) => r.hold === 20).map((r) => ({edge: r.edge, size: Math.abs(r.edge), err: r.err})),
  });

  // ---------- 法人評級 ----------
  // 各機構用詞不同，歸成偏多、中立、偏空三類；先判斷偏空，因為 Underperform 也含有 perform
  const stance = (g) => (/sell|underperform|under-?weight|reduce|negative|below average/i.test(g) ? 'neg' : /buy|outperform|over-?weight|positive|accumulate|^add$|above average|top pick/i.test(g) ? 'pos' : 'mid');
  const BIG = new Set(['Goldman Sachs', 'Morgan Stanley', 'JP Morgan', 'B of A Securities', 'Citigroup', 'UBS', 'Barclays', 'Deutsche Bank', 'HSBC', 'Wells Fargo', 'RBC Capital', 'BMO Capital', 'Scotiabank', 'TD Cowen', 'Nomura', 'Mizuho', 'Macquarie', 'Jefferies', 'BNP Paribas', 'BNP Paribas Exane', 'Exane BNP Paribas', 'Societe Generale', 'Santander', 'Bernstein', 'CIBC', 'CLSA', 'Daiwa Capital', 'DZ Bank', 'KGI Securities', 'CICC', 'Evercore ISI Group']);
  const opened = new WeakMap();
  const calls = (r) => {
    if (!opened.has(r)) opened.set(r, (typeof r.calls === 'string' ? JSON.parse(r.calls) : r.calls || []).map(([date, firm, grade, from, action, target, prior]) => ({date, firm, grade, from, action, target, prior, stance: stance(grade), big: BIG.has(firm)})));
    return opened.get(r);
  };
  App.model.ratings = {stance, calls, BIG};

  dash.calc('consensus', {
    title: L('分析師共識', 'Analyst consensus'), description: L('平均評級由評級人數加權算出：強力買進 1、買進 2、持有 3、減碼 4、賣出 5。另列目標價與收盤的距離。', 'The average rating is weighted by the number of ratings: strong buy 1, buy 2, hold 3, underperform 4, sell 5. Also the gap between target and close.'),
    inputs: ['ratings', 'all'],
    fn: (ratings, all) => {
      const px = new Map(all.map((r) => [`${r.market}|${r.symbol}`, r]));
      return ratings.filter((r) => px.has(`${r.market}|${r.symbol}`)).map((r) => {
        const s = px.get(`${r.market}|${r.symbol}`), off = (v) => (v == null ? null : 100 * (v / s.close - 1));
        const votes = [r.strongBuy, r.buy, r.hold, r.sell, r.strongSell].map((v) => v || 0), voters = d3.sum(votes), mean = voters ? d3.sum(votes, (v, i) => v * (i + 1)) / voters : null;
        const key = mean == null ? '' : ['strong_buy', 'buy', 'hold', 'underperform', 'sell'][Math.min(4, Math.max(0, Math.ceil(mean - 1.5)))];
        return {market: r.market, symbol: r.symbol, name: s.name, adr: r.adr, key, mean, n: r.n, target: r.target, low: r.low, high: r.high, close: s.close, up: off(r.target), lowp: off(r.low), highp: off(r.high),
          strongBuy: r.strongBuy, buy: r.buy, hold: r.hold, sell: r.sell, strongSell: r.strongSell, voters};
      });
    },
  });
  dash.calc('street', {
    title: L('目前個股的共識', 'Consensus, selected stock'), description: L('分析師共識中，目前個股的那一列。', 'The selected stock’s row of the analyst consensus.'),
    inputs: ['consensus', 'pick'], fn: (consensus, pick) => consensus.filter((r) => pick.length && r.market === pick[0].market && r.symbol === pick[0].symbol),
  });
  dash.calc('calls', {
    title: L('各機構評級', 'Ratings by firm'), description: L('目前個股一年內每家機構最新一筆評級與目標價。', 'Each firm’s newest rating and target for the selected stock within a year.'),
    inputs: ['ratings', 'pick'],
    fn: (ratings, pick) => {
      const p = dash.params(), row = pick.length ? ratings.find((r) => r.market === pick[0].market && r.symbol === pick[0].symbol) : null;
      return row ? App.model.ratings.calls(row).filter((c) => p.firms === 'all' || c.big).map((c) => ({...c, up: row.adr || c.target == null ? null : 100 * (c.target / pick[0].close - 1)})) : [];
    },
  });
  dash.calc('moves', {
    title: L('法人最新動作', 'Latest bank calls'), description: L('目前股票池的主流銀行評級，美股取近 60 天，台股取一年內。調升、調降與新納入在前，其餘依日期。', 'Large banks’ ratings of the current pool, from the past 60 days for the US and the past year for Taiwan: upgrades, downgrades and new coverage first, then by date.'),
    inputs: ['ratings', 'mine'],
    fn: (ratings, mine) => {
      const m = dash.params().market, name = new Map(mine.map((r) => [r.symbol, r]));
      const rows = ratings.filter((r) => r.market === m && name.has(r.symbol)).flatMap((r) => App.model.ratings.calls(r).filter((c) => c.big).map((c) => ({key: `${r.symbol}-${c.firm}`, symbol: r.symbol, name: name.get(r.symbol).name, en: name.get(r.symbol).en, adr: r.adr, ...c})));
      const t = (d) => Date.UTC(Math.floor(d / 1e4), Math.floor(d / 100) % 100 - 1, d % 100), last = d3.max(mine, (r) => t(r.date)), span = m === 'tw' ? 366 : 60, news = (r) => (['up', 'down', 'init'].includes(r.action) ? 1 : 0);
      return rows.filter((r) => last - t(r.date) <= span * 864e5).sort((a, b) => news(b) - news(a) || b.date - a.date).slice(0, 12);
    },
  });
})();
