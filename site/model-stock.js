// Model｜今天的變化、個股籌碼、除權息與財報日、部位試算、候選成績追蹤。只做計算，不碰畫面。
// 籌碼、日期與紀錄來自 macro（daily/stocks.ps1），Claude 版沒有這份資料，這時結果是空的。
(() => {
  const {L} = App.i18n, E = App.model.engine, W = App.model.watch;
  const arr = (v) => (typeof v === 'string' ? JSON.parse(v) : v || []), last = (a, n = 0) => a[a.length - 1 - n], sum = (a) => a.reduce((s, v) => s + (v || 0), 0);
  const find = (macro, symbol) => macro.find((r) => r.symbol === symbol);

  // ---------- 今天的變化 ----------
  // 用同一套規則算出前一根日線當時的分數，和最新一根比。最新一天沒有成交的個股不比
  function changes(sets, all) {
    const out = [];
    for (const [market, raw] of Object.entries(sets)) {
      const rows = E.open(raw), b = E.benchOf(rows); if (!b || b.d.length < 2) continue;
      const by = new Map(rows.map((r) => [r.symbol, r])), end = last(b.d);
      for (const r of all) {
        const row = r.market === market ? by.get(r.symbol) : null, i = row ? row.d.length - 1 : 0; if (!row || row.d[i] !== end) continue;
        const was = E.rate(row, b, i - 1); if (!was) continue;
        const kind = r.candidate && !was.candidate ? 'in' : !r.candidate && was.candidate ? 'out' : r.candidate && r.setup !== was.setup ? 'setup' : '';
        if (kind) out.push({key: `${market}-${r.symbol}`, kind, market, symbol: r.symbol, name: r.name, en: r.en, board: r.board, date: end, before: row.d[i - 1], close: r.close, chg: r.chg, score: r.score, was: was.score, setup: r.setup, wasSetup: was.setup, candidate: r.candidate});
      }
    }
    return out.sort((a, b) => Math.max(b.score, b.was) - Math.max(a.score, a.was));
  }
  dash.calc('changes', {
    title: L('今天的變化', 'Changes today'), description: L('最新一個交易日和前一個交易日比：新進候選、掉出候選，以及仍是候選但型態改變的個股。', 'The latest session against the one before: new candidates, names that dropped out, and candidates whose setup changed.'),
    inputs: ['tw', 'us', 'crypto', 'all'], fn: (tw, us, crypto, all) => changes({tw, us, crypto}, all),
  });
  dash.calc('changed', {
    title: L('目前市場的變化', 'Changes, current market'), description: L('今天的變化中，目前所選市場或指數的部分。', 'The selected market’s or index’s part of today’s changes.'),
    inputs: ['changes', 'mine'], fn: (changes, mine) => { const m = dash.params().market, has = new Set(mine.map((r) => r.symbol)); return changes.filter((r) => r.market === m && has.has(r.symbol)); },
  });

  // ---------- 除權息與財報日 ----------
  dash.calc('dividends', {
    title: L('除權息日', 'Ex-dividend days'), description: L('股票池內個股近一年與已公告的除權息日。台股來自證交所與櫃買中心，美股來自 Yahoo Finance。', 'Ex-dividend days of the pool over the past year and those already announced. Taiwan from TWSE and TPEx, US from Yahoo Finance.'),
    inputs: ['macro'], fn: (macro) => macro.filter((r) => r.kind === 'dividend').flatMap((r) => { const day = arr(r.day), type = arr(r.type), cash = arr(r.cash), ref = arr(r.ref); return arr(r.code).map((symbol, i) => ({key: `${r.market}|${symbol}`, market: r.market, symbol, day: day[i], type: type[i], cash: cash[i] ?? null, ref: ref[i] ?? null})); }),
  });
  dash.calc('results', {
    title: L('財報日', 'Result dates'), description: L('股票池內個股未來 60 天的財報日或法說會日期，來自 Yahoo Finance，可能是預估。', 'Result dates of the pool over the next 60 days from Yahoo Finance; some are estimates.'),
    inputs: ['macro'], fn: (macro) => macro.filter((r) => r.kind === 'results').flatMap((r) => { const day = arr(r.day), guess = arr(r.estimate); return arr(r.code).map((symbol, i) => ({key: `${r.market}|${symbol}`, market: r.market, symbol, day: day[i], estimate: !!guess[i]})); }),
  });
  const books = new WeakMap(), byKey = (list) => { if (!books.has(list)) books.set(list, d3.group(list, (r) => r.key)); return books.get(list); };
  const DAY = 864e5, date = (n) => Date.UTC(Math.floor(n / 1e4), Math.floor(n / 100) % 100 - 1, n % 100);
  const todayIn = (market, now = Date.now()) => (market === 'us' ? W.today(now - 13 * 36e5) : W.today(now)); // 美股的日期以紐約為準
  // 一檔個股的日期：next 是還沒到的除權息，past 是已經除過的（新的在前），result 是下一次財報
  function dates(r, dividends, results, now) {
    const t = todayIn(r.market, now), k = W.key(r), all = byKey(dividends).get(k) || [], next = all.filter((q) => q.day >= t).sort((a, b) => a.day - b.day)[0] || null;
    const result = (byKey(results).get(k) || []).filter((q) => q.day >= t).sort((a, b) => a.day - b.day)[0] || null, off = (q) => (q ? Math.round((date(q.day) - date(t)) / DAY) : null);
    return {next, nextIn: off(next), result, resultIn: off(result), past: all.filter((q) => q.day < t).sort((a, b) => b.day - a.day)};
  }
  // 除權息那天開盤前，參考價比前一天收盤低多少（%）。行情已還原配股，所以剩下的就是現金股利的部分
  function gap(row, q) {
    const i = row.d.findIndex((d) => d >= q.day); if (i < 1) return null;
    const p = row.c[i - 1], v = q.ref ? 100 * (1 - q.ref / p) : q.cash ? 100 * q.cash / p : null;
    return {at: i, size: v != null && v > -5 && v < 50 ? Math.max(0, v) : null, bars: row.d.length - i};
  }

  // ---------- 個股籌碼 ----------
  const FIVE = 5;
  dash.calc('chips', {
    title: L('個股籌碼', 'Institutions and margin'), description: L('目前這檔台股近 20 個交易日的外資、投信、自營商買賣超，以及融資與融券餘額，單位都是張。', 'Net purchases of foreign investors, trusts and dealers, and the balances of margin loans and short sales in the selected Taiwan stock over 20 sessions, in lots of 1,000 shares.'),
    inputs: ['macro', 'tw', 'pick'],
    fn: (macro, tw, pick) => {
      const me = pick[0]; if (!me || me.market !== 'tw') return [];
      const a = find(macro, `chip-${me.symbol}`), m = find(macro, `margin-${me.symbol}`), row = E.open(tw).find((r) => r.symbol === me.symbol); if (!a && !m) return [];
      const of = (r, k) => new Map(r ? arr(r.d).map((d, i) => [d, arr(r[k])[i]]) : []), net = {foreign: of(a, 'foreign'), trust: of(a, 'trust'), dealer: of(a, 'dealer'), long: of(m, 'long'), short: of(m, 'short')}, at = new Map(row.d.map((d, i) => [d, i]));
      return [...new Set([...net.foreign.keys(), ...net.long.keys()])].sort((x, y) => y - x).map((d) => {
        const v = Object.fromEntries(Object.entries(net).map(([k, map]) => [k, map.get(d) ?? null])), i = at.get(d);
        return {date: d, ...v, total: v.foreign == null ? null : v.foreign + v.trust + v.dealer, volume: i == null ? null : row.v[i], chg: i > 0 ? 100 * (row.c[i] / row.c[i - 1] - 1) : null};
      });
    },
  });
  // 連續幾天買超（正）或賣超（負）
  const streak = (rows, k) => { const s = Math.sign(rows[0]?.[k] ?? 0); if (!s) return 0; const n = rows.findIndex((r) => Math.sign(r[k] ?? 0) !== s); return s * (n < 0 ? rows.length : n); };
  dash.calc('chipsum', {
    title: L('籌碼重點', 'Institutions, summary'), description: L('近 5 個交易日的買賣超合計、占成交量的比例、連續買賣超天數，以及融資券的變化。', 'Net purchases over 5 sessions and their share of volume, days in a row on one side, and the change in margin balances.'),
    inputs: ['chips'],
    fn: (chips) => {
      if (!chips.length) return [];
      const net = chips.filter((r) => r.foreign != null), five = net.slice(0, FIVE), vol = sum(five.map((r) => r.volume)), bal = chips.filter((r) => r.long != null), past = bal[Math.min(FIVE, bal.length - 1)];
      const of = (k) => ({[k]: five.length ? sum(five.map((r) => r[k])) : null, [`${k}p`]: five.length && vol ? 100 * sum(five.map((r) => r[k])) / vol : null, [`${k}n`]: streak(net, k)});
      return [{days: five.length, date: net[0]?.date ?? null, kept: net.length, ...of('foreign'), ...of('trust'), ...of('dealer'), ...of('total'),
        margin: bal[0]?.date ?? null, long: bal[0]?.long ?? null, longChg: bal.length > 1 ? bal[0].long - past.long : null, short: bal[0]?.short ?? null, shortChg: bal.length > 1 ? bal[0].short - past.short : null, span: Math.min(FIVE, bal.length - 1), ratio: bal[0]?.long ? 100 * bal[0].short / bal[0].long : null}];
    },
  });

  // ---------- 部位試算 ----------
  // 願意虧的金額 ÷ 每股從進場到停損的距離。台股與美股是整數股，加密貨幣留四位有效數字，都往下取
  function size({risk, entry, stop, goal, market}) {
    if (!(risk > 0) || !(entry > 0) || !(stop > 0)) return {state: 'blank'};
    if (stop >= entry) return {state: 'above'};
    const raw = risk / (entry - stop) * (1 + 1e-12), step = market === 'crypto' ? 10 ** (Math.floor(Math.log10(raw)) - 3) : 1, n = Math.floor(raw / step) * step;
    if (!(n > 0)) return {state: 'small', each: entry - stop};
    return {state: 'ok', n, each: entry - stop, cost: n * entry, loss: n * (entry - stop), gain: goal > entry ? n * (goal - entry) : null, ratio: goal > entry ? (goal - entry) / (entry - stop) : null};
  }

  // ---------- 候選成績追蹤 ----------
  const HOLDS = [5, 10, 20];
  const track = (macro, market) => {
    const r = find(macro, `track-${market}`); if (!r) return [];
    const col = Object.fromEntries(['d', 'n', ...HOLDS.flatMap((h) => ['a', 'b', 'w', 'k'].map((k) => k + h))].map((k) => [k, arr(r[k])]));
    return col.d.map((d, i) => Object.fromEntries(Object.entries(col).map(([k, v]) => [k === 'd' ? 'date' : k, v[i] ?? null])));
  };
  dash.calc('trackdays', {
    title: L('每天記下的候選名單', 'Recorded lists'), description: L('目前市場每天實際記下的候選檔數，以及 5、10、20 個交易日後的平均漲跌與同期大盤。', 'Candidates recorded each day in the selected market, and their average change after 5, 10 and 20 sessions beside the index.'),
    inputs: ['macro'], fn: (macro) => track(macro, dash.params().market).reverse(),
  });
  dash.calc('tracked', {
    title: L('候選成績', 'Track record'), description: L('把每天記下的名單平均起來：候選股平均漲跌、同期大盤、差距、上漲比例與贏過大盤的天數比例。', 'The recorded lists averaged: candidates, the index over the same days, the gap, the share that rose and the share of days ahead of the index.'),
    inputs: ['trackdays'],
    fn: (days) => HOLDS.map((h) => {
      const done = days.filter((r) => r[`a${h}`] != null && r[`b${h}`] != null), avg = (k) => (done.length ? d3.mean(done, (r) => r[k + h]) : null), names = sum(done.map((r) => r[`k${h}`]));
      return {hold: h, lists: done.length, names, avg: avg('a'), index: avg('b'), edge: done.length ? avg('a') - avg('b') : null, win: names ? 100 * sum(done.map((r) => r[`w${h}`])) / names : null, better: done.length ? 100 * done.filter((r) => r[`a${h}`] > r[`b${h}`]).length / done.length : null};
    }),
  });

  App.model.stock = {changes, dates, gap, size, date, todayIn, HOLDS};
})();
