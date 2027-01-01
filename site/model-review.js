// Model｜每日覆盤：把三個市場、總經、籌碼、行事曆與消息整理成一頁，並組成可以貼給 AI 的 prompt。只做計算，不碰畫面。
// macro 的列：{symbol, kind, part, got, ...}，由 daily/macro.ps1 產生。日期陣列以 JSON 文字傳入。
(() => {
  const {L} = App.i18n, E = App.model.engine;
  const arr = (v) => (typeof v === 'string' ? JSON.parse(v) : v || []), row = (macro, symbol) => macro.find((r) => r.symbol === symbol);
  const last = (a, n = 0) => a[a.length - 1 - n], mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const ago = (a, n) => (a.length > n ? last(a, n) : null);

  // 一條日線的位置：漲跌、均線與近 20 日高低。yield 的漲跌用基點
  function stand(b, bp) {
    const {d, h, l, c} = b, move = (n) => { const p = ago(c, n); return p == null ? null : bp ? 100 * (last(c) - p) : 100 * (last(c) / p - 1); };
    return {date: last(d), close: last(c), chg: move(1), chg5: move(5), chg20: move(20), ma20: c.length >= 20 ? mean(c.slice(-20)) : null, ma60: c.length >= 60 ? mean(c.slice(-60)) : null, hi20: Math.max(...h.slice(-20)), lo20: Math.min(...l.slice(-20))};
  }

  const ITEMS = [
    {key: 'BTC', market: 'crypto', set: 'crypto', name: '比特幣 BTC', en: 'Bitcoin'}, {key: 'ETH', market: 'crypto', set: 'crypto', name: '以太幣 ETH', en: 'Ethereum'},
    {key: '^GSPC', market: 'us', set: 'us', name: 'S&P 500', en: 'S&P 500'}, {key: '^IXIC', market: 'us', set: 'us', name: '那斯達克', en: 'Nasdaq Composite'},
    {key: '^SOX', market: 'us', set: 'us', name: '費城半導體', en: 'PHLX Semiconductor'}, {key: '^DJI', market: 'us', set: 'us', name: '道瓊工業', en: 'Dow Jones'},
    {key: '^TWII', market: 'tw', set: 'tw', name: '加權指數', en: 'TAIEX'}, {key: 'otc', market: 'tw', set: 'macro', name: '櫃買指數', en: 'Taiwan OTC index'},
    {key: '^TNX', market: 'macro', set: 'macro', name: '美國 10 年期公債殖利率', en: 'US 10-year yield', unit: '%'}, {key: 'DX-Y.NYB', market: 'macro', set: 'macro', name: '美元指數 DXY', en: 'US dollar index'},
    {key: '^VIX', market: 'macro', set: 'macro', name: 'VIX 恐慌指數', en: 'VIX volatility index'}, {key: 'TWD=X', market: 'macro', set: 'macro', name: '美元兌新台幣', en: 'US dollar in NT$'},
  ];
  dash.calc('cross', {
    title: L('三大市場與總經一覽', 'Three markets and macro'), description: L('各指數、BTC、ETH 與總經指標的最新收盤、1／5／20 日變動、月線、季線與近 20 日高低。殖利率的變動以基點計。BTC 與 ETH 另附抓取當下的價格與 24 小時漲跌。', 'Latest close, 1-, 5- and 20-session moves, 20- and 60-day averages and 20-day range of each index, BTC, ETH and macro gauge. Yield moves are in basis points. BTC and ETH also carry the price and 24-hour change at fetch time.'),
    inputs: ['tw', 'us', 'crypto', 'macro'],
    fn: (tw, us, crypto, macro) => {
      const sets = {tw: E.open(tw), us: E.open(us), crypto: E.open(crypto)};
      return ITEMS.flatMap((i) => {
        const r = i.set === 'macro' ? row(macro, i.key) : sets[i.set].find((q) => q.symbol === i.key);
        if (!r) return [];
        const b = i.set === 'macro' ? {d: arr(r.d), h: arr(r.h), l: arr(r.l), c: arr(r.c)} : r, now = i.set === 'crypto' ? row(macro, i.key) : null;
        return [{key: i.key, market: i.market, name: i.name, en: i.en, unit: i.unit || '', ...stand(b, i.unit === '%'), trend: JSON.stringify(b.c.slice(-30)), live: now ? now.price : null, live24: now ? now.chg : null, at: now ? now.at : null}];
      });
    },
  });

  dash.calc('mood', {
    title: L('加密貨幣情緒', 'Crypto mood'), description: L('總市值、比特幣與以太幣市占率、恐懼與貪婪指數，以及 Binance、OKX、Bybit 三家的永續合約資金費率（以未平倉量加權，每 8 小時）。', 'Total market cap, share of Bitcoin and Ethereum, the fear and greed index, and the perpetual funding rate on Binance, OKX and Bybit (weighted by open interest, per 8 hours).'),
    inputs: ['macro'],
    fn: (macro) => {
      const cap = row(macro, 'cap'), fear = row(macro, 'fear'), f = fear ? arr(fear.c) : [], b = row(macro, 'funding-BTC'), e = row(macro, 'funding-ETH'), share = cap ? arr(cap.btc) : [];
      return [{cap: cap?.usd ?? null, capChg: cap?.chg ?? null, at: cap?.at ?? null, btc: last(share) ?? null, btcMove: share.length > 1 ? last(share) - share[0] : null, btcSince: share.length > 1 ? arr(cap.d)[0] : null, eth: cap ? last(arr(cap.eth)) : null,
        fear: last(f) ?? null, fearPrev: ago(f, 1), fearWeek: ago(f, 7), fearDate: fear ? last(arr(fear.d)) : null, rateBtc: b?.rate ?? null, rateEth: e?.rate ?? null, oi: b?.oi ?? null, rateN: b?.n ?? null, rateAt: (b || e)?.at ?? null}];
    },
  });

  dash.calc('flows', {
    title: L('台股籌碼', 'Taiwan flows'), description: L('上市三大法人買賣超（億元）、外資臺股期貨淨未平倉口數與上市成交值，近幾個交易日。', 'Net purchases of institutions in listed stocks (NT$100 million), foreign net open interest in TAIEX futures and turnover, over the latest sessions.'),
    inputs: ['macro'],
    fn: (macro) => {
      const f = row(macro, 'flows'), x = row(macro, 'futures'), t = row(macro, 'turnover'), at = (r, k) => new Map(r ? arr(r.d).map((d, i) => [d, arr(r[k])[i]]) : []);
      const net = {foreign: at(f, 'foreign'), trust: at(f, 'trust'), dealer: at(f, 'dealer'), total: at(f, 'total')}, fut = at(x, 'foreign'), turn = at(t, 'c'), all = t ? arr(t.c) : [];
      const days = [...new Set([...net.total.keys(), ...fut.keys(), ...turn.keys()])].sort((a, b) => b - a).slice(0, 6);
      return days.map((d, i) => ({date: d, foreign: net.foreign.get(d) ?? null, trust: net.trust.get(d) ?? null, dealer: net.dealer.get(d) ?? null, total: net.total.get(d) ?? null, futures: fut.get(d) ?? null,
        futuresChg: fut.has(d) && fut.has(days[i + 1]) ? fut.get(d) - fut.get(days[i + 1]) : null, turnover: turn.get(d) ?? null, turnover20: all.length >= 20 && d === last(arr(t.d)) ? mean(all.slice(-20)) : null})).slice(0, 5);
    },
  });
  // 期貨這次沒有抓到時的說明。daily/macro.ps1 只在抓不到時留這一列，來源恢復後就消失
  const futuresNote = (macro, flows) => {
    const r = row(macro, 'futures-note'), x = flows.find((f) => f.futures != null), to = x ? ymd(x.date).slice(5) : ''; if (!r) return null;
    return {zh: `${r.refused ? '期貨資料來源目前拒絕連線' : '期貨資料這次沒有抓到'}，請自行查證${to && ` ${to} 之後的數字`}`, en: `${r.refused ? 'The futures source refuses the connection at the moment' : 'The futures figures could not be fetched this time'}, please check ${to ? `the days after ${to}` : 'them'} yourself`};
  };
  dash.calc('flowsOtc', {
    title: L('上櫃法人買賣超', 'OTC flows'), description: L('上櫃三大法人最新一日的買賣超，單位億元。', 'Net purchases of institutions in OTC stocks on the latest day, in NT$100 million.'),
    inputs: ['macro'], fn: (macro) => { const r = row(macro, 'flows-otc'); return r ? [{date: last(arr(r.d)), foreign: last(arr(r.foreign)), trust: last(arr(r.trust)), dealer: last(arr(r.dealer)), total: last(arr(r.total))}] : []; },
  });

  // ---------- 強弱族群 ----------
  const TOP = 3;
  dash.calc('leaders', {
    title: L('強弱族群', 'Leading and lagging groups'), description: L('台股與美股取各族群個股當日漲跌幅的中位數（三檔以上才列），加密貨幣取 CoinGecko 各類別 24 小時市值變動；各列最強與最弱三個。', 'Taiwan and US: median one-day change of each sector with three or more stocks. Crypto: 24-hour change in market cap of each CoinGecko category. Strongest and weakest three of each.'),
    inputs: ['all', 'macro'],
    fn: (all, macro) => {
      const ends = (market, date, list) => { const s = list.sort((a, b) => b.chg - a.chg), n = Math.min(TOP, Math.floor(s.length / 2)); return [...s.slice(0, n).map((r) => ({side: 'up', ...r})), ...s.slice(s.length - n).map((r) => ({side: 'down', ...r}))].map((r) => ({key: `${market}-${r.name}`, market, date, ...r})); };
      const stocks = (m) => {
        const mine = all.filter((r) => r.market === m), date = d3.max(mine, (r) => r.date), map = d3.group(mine.filter((r) => r.date === date && r.chg != null), (r) => r.sector);
        return ends(m, date, [...map].filter(([name, v]) => v.length >= 3 && name !== '其他' && name !== '未分類').map(([name, v]) => ({name, n: v.length, chg: d3.median(v, (r) => r.chg)})));
      };
      return [...ends('crypto', null, macro.filter((r) => r.kind === 'sector').map((r) => ({name: r.name, n: null, chg: r.chg, at: r.at}))), ...stocks('us'), ...stocks('tw')];
    },
  });
  dash.calc('heavy', {
    title: L('關鍵權值股', 'Heavyweights'), description: L('各市場權值最大的 8 檔與當日漲跌。', 'The eight largest weights of each market and their latest move.'),
    inputs: ['all'], fn: (all) => ['crypto', 'us', 'tw'].flatMap((m) => all.filter((r) => r.market === m && r.weight != null && r.board !== 'tpex').sort((a, b) => b.weight - a.weight).slice(0, 8).map((r) => ({key: `${m}-${r.symbol}`, market: m, symbol: r.symbol, name: r.name, en: r.en, weight: r.weight, chg: r.chg, date: r.date}))),
  });

  // ---------- 連動 ----------
  const SPAN = 30;
  // 某日之前（或當日）最近一根的收盤
  const asOf = (b, day, same) => { let v = null; for (let i = b.d.length - 1; i >= 0; i--) if (same ? b.d[i] <= day : b.d[i] < day) { v = b.c[i]; break; } return v; };
  const corr = (x, y) => {
    const n = x.length, a = mean(x), b = mean(y); let p = 0, q = 0, r = 0;
    for (let i = 0; i < n; i++) { p += (x[i] - a) * (y[i] - b); q += (x[i] - a) ** 2; r += (y[i] - b) ** 2; }
    return q && r ? p / Math.sqrt(q * r) : null;
  };
  const steps = (v) => v.slice(1).map((c, i) => c / v[i] - 1);
  const trio = (tw, us, crypto) => { const f = (s, k) => E.open(s).find((r) => r.symbol === k), t = f(tw, '^TWII'), n = f(us, '^IXIC'), b = f(crypto, 'BTC'); return t && n && b ? {t, n, b} : null; };
  dash.calc('together', {
    title: L('三個市場近 30 個交易日走勢', 'Three markets over 30 sessions'), description: L('以那斯達克的交易日為準，比特幣、那斯達克與加權指數從同一天的 100 開始。某市場當天休市時沿用前一個收盤。', 'On Nasdaq sessions, Bitcoin, the Nasdaq and the TAIEX start at 100 on the same day. A market closed that day keeps its previous close.'),
    inputs: ['tw', 'us', 'crypto'],
    fn: (tw, us, crypto) => {
      const m = trio(tw, us, crypto); if (!m) return [];
      const days = m.n.d.slice(-SPAN - 1).filter((d) => d <= last(m.b.d)), first = days[0], at = (b, d) => 100 * asOf(b, d, true) / asOf(b, first, true);
      return days.map((d) => ({date: d, btc: at(m.b, d), ndx: at(m.n, d), tw: at(m.t, d)}));
    },
  });
  dash.calc('corr', {
    title: L('近 30 個交易日相關係數', 'Correlation over 30 sessions'), description: L('日漲跌幅的相關係數，1 是完全同向，−1 是完全反向。台股收盤早於美股與比特幣，所以台股當天對照的是它們前一個交易日的漲跌。', 'Correlation of daily moves: 1 is fully together, −1 fully opposite. Taiwan closes before the US and Bitcoin, so its day is compared with their previous session.'),
    inputs: ['tw', 'us', 'crypto'],
    fn: (tw, us, crypto) => {
      const m = trio(tw, us, crypto); if (!m) return [];
      const u = m.n.d.slice(-SPAN - 1).filter((d) => d <= last(m.b.d)), t = m.t.d.slice(-SPAN - 1), of = (b, days, same) => steps(days.map((d) => asOf(b, d, same)));
      return [{pair: 'btc-ndx', to: last(u) ?? null, v: corr(of(m.b, u, true), of(m.n, u, true))}, {pair: 'ndx-tw', to: last(t), v: corr(of(m.n, t, false), of(m.t, t, true))}, {pair: 'btc-tw', to: last(t), v: corr(of(m.b, t, false), of(m.t, t, true))}];
    },
  });

  // ---------- 行事曆 ----------
  // Forex Factory 的英文名稱；沒有對照的照原文顯示
  const EVENTS = {'FOMC Rate Decision': 'FOMC 利率決策', 'FOMC Statement': 'FOMC 聲明', 'FOMC Meeting Minutes': 'FOMC 會議紀錄', 'FOMC Press Conference': 'FOMC 記者會', 'FOMC Economic Projections': 'FOMC 經濟預測', 'Federal Funds Rate': '聯邦基金利率', 'Fed Chair Powell Speaks': 'Fed 主席談話',
    'Non-Farm Employment Change': '非農就業人數', 'ADP Non-Farm Employment Change': 'ADP 就業人數', 'Unemployment Rate': '失業率', 'Unemployment Claims': '初領失業救濟金人數', 'Average Hourly Earnings m/m': '平均時薪月增率', 'JOLTS Job Openings': 'JOLTS 職缺數', 'Employment Cost Index q/q': '就業成本指數季增率',
    'CPI m/m': 'CPI 月增率', 'CPI y/y': 'CPI 年增率', 'Core CPI m/m': '核心 CPI 月增率', 'PPI m/m': 'PPI 月增率', 'Core PPI m/m': '核心 PPI 月增率', 'Core PCE Price Index m/m': '核心 PCE 物價月增率', 'Prelim GDP q/q': 'GDP 季增率修正值', 'Advance GDP q/q': 'GDP 季增率初值', 'Final GDP q/q': 'GDP 季增率終值',
    'Retail Sales m/m': '零售銷售月增率', 'Core Retail Sales m/m': '核心零售銷售月增率', 'ISM Manufacturing PMI': 'ISM 製造業 PMI', 'ISM Services PMI': 'ISM 服務業 PMI', 'Flash Manufacturing PMI': '製造業 PMI 初值', 'Flash Services PMI': '服務業 PMI 初值', 'Final Manufacturing PMI': '製造業 PMI 終值', 'Final Services PMI': '服務業 PMI 終值', 'Chicago PMI': '芝加哥 PMI',
    'CB Consumer Confidence': '消費者信心指數', 'Prelim UoM Consumer Sentiment': '密大消費者信心初值', 'Revised UoM Consumer Sentiment': '密大消費者信心終值', 'Prelim UoM Inflation Expectations': '密大通膨預期初值', 'Durable Goods Orders m/m': '耐久財訂單月增率', 'Core Durable Goods Orders m/m': '核心耐久財訂單月增率', 'Existing Home Sales': '成屋銷售', 'New Home Sales': '新屋銷售', 'Pending Home Sales m/m': '成屋待完成銷售月增率', 'Building Permits': '建築許可', 'Empire State Manufacturing Index': '紐約州製造業指數', 'Philly Fed Manufacturing Index': '費城 Fed 製造業指數',
    'Crude Oil Inventories': '原油庫存', '10-y Bond Auction': '10 年期公債標售', '30-y Bond Auction': '30 年期公債標售', 'BOJ Policy Rate': '日本央行利率決策', 'BOJ Press Conference': '日本央行記者會', 'Monetary Policy Statement': '貨幣政策聲明', 'Main Refinancing Rate': '歐洲央行利率決策', 'ECB Press Conference': '歐洲央行記者會', 'President Trump Speaks': '川普總統談話'};
  const LAND = {USD: ['美國', 'US'], JPY: ['日本', 'Japan'], CNY: ['中國', 'China'], EUR: ['歐元區', 'Euro area']};
  const HOUR = 36e5, DAY = 24 * HOUR;
  // 每月固定的結算日。guess 是依規則推算的日期，遇假日會提前或順延
  const nth = (y, m, weekday, n) => { const first = new Date(Date.UTC(y, m, 1)).getUTCDay(); return Date.UTC(y, m, 1 + (weekday - first + 7) % 7 + 7 * (n - 1)); };
  const lastOf = (y, m, weekday) => { const end = new Date(Date.UTC(y, m + 1, 0)); return end.getTime() - ((end.getUTCDay() - weekday + 7) % 7) * DAY; };
  function expiries(now) {
    const t = new Date(now), out = [];
    for (let k = -1; k < 2; k++) {
      const y = t.getUTCFullYear(), m = t.getUTCMonth() + k, quarter = (m + 1) % 3 === 0;
      out.push({key: `tw-${m}`, at: nth(y, m, 3, 3) + 5.5 * HOUR, on: nth(y, m, 3, 3), guess: true, zh: '台指期與選擇權月結算', en: 'TAIEX futures and options settlement'}, {key: `us-${m}`, at: nth(y, m, 5, 3) + 21 * HOUR, on: nth(y, m, 5, 3), us: true, guess: true, zh: quarter ? '美股季度期權到期（四巫日）' : '美股月期權到期', en: quarter ? 'US quarterly options expiry' : 'US monthly options expiry'},
        {key: `btc-${m}`, at: lastOf(y, m, 5) + 8 * HOUR, zh: quarter ? '比特幣季度期權交割（Deribit）' : '比特幣月期權交割（Deribit）', en: quarter ? 'Bitcoin quarterly options expiry (Deribit)' : 'Bitcoin monthly options expiry (Deribit)'});
    }
    return out;
  }
  // 只知道日期的事件：on 是畫面上的日期，at 是那天結束的時間（美股收盤或台北午夜），過了才算過去。
  // 美股盤後公布時台北已是隔天，所以美國的事件用美東日期。夏令時間差一小時，不影響日期
  const allDay = (t, us) => { const on = Math.floor((t + (us ? -5 : 8) * HOUR) / DAY) * DAY; return {on, us, at: on + (us ? 21 : 16) * HOUR}; };
  // 經濟數據的行事曆一次只有一週（美東的星期日到星期六），抓不到時會沿用舊的。用最後一個事件推算它涵蓋到什麼時候，完全沒有就是 null
  const known = (macro) => {
    const times = macro.filter((r) => r.part === 'calendar').map((r) => Date.parse(r.at)); if (!times.length) return null;
    const {on} = allDay(Math.max(...times), true); return on + (7 - new Date(on).getUTCDay()) * DAY + 5 * HOUR;
  };
  const calendar = (macro, all, now) => {
    const names = new Map(all.map((r) => [`${r.market}|${r.symbol}`, r])), t = (s) => Date.parse(s), who = (r) => names.get(`${r.market}|${r.code}`);
    return [
      ...macro.filter((r) => r.kind === 'event').map((r) => ({key: r.symbol, ...(r.impact === 'Holiday' ? allDay(t(r.at), r.country === 'USD') : {at: t(r.at)}), type: r.impact === 'Holiday' ? 'holiday' : 'data', result: r.impact !== 'Holiday' && !!(r.forecast || r.previous), high: r.impact === 'High', zh: r.impact === 'Holiday' ? `${LAND[r.country]?.[0] || r.country}銀行假日（股市多半休市）` : `${LAND[r.country]?.[0] || r.country} ${EVENTS[r.title] || r.title}`, en: `${LAND[r.country]?.[1] || r.country} ${r.title}`, forecast: r.forecast, previous: r.previous})),
      ...macro.filter((r) => r.kind === 'earnings').map((r) => ({key: r.symbol, ...allDay(t(r.at), r.market === 'us'), at: t(r.at), type: 'earnings', result: true, high: (who(r)?.weight ?? 0) >= 2, who: `${who(r)?.name || r.code} ${r.code}`, whoEn: who(r)?.en || who(r)?.name || r.code, estimate: !!r.estimate, zh: `${who(r)?.name || r.code} ${r.code} ${r.market === 'tw' ? '法說會／財報' : '財報'}${r.estimate ? '（預估日期）' : ''}`, en: `${who(r)?.en || who(r)?.name || r.code} ${r.code} results${r.estimate ? ' (estimated date)' : ''}`})),
      ...expiries(now).map((r) => ({...r, type: 'expiry', high: false})),
    ].filter((r) => r.at > now - 36 * HOUR && (r.at < now + 10 * DAY || r.key === 'fomc')).sort((a, b) => a.at - b.at)
      .map((r) => ({forecast: '', previous: '', ...r, when: r.at < now ? 'past' : r.at < now + 48 * HOUR ? 'soon' : 'later'}));
  };
  dash.calc('calendar', {
    title: L('行事曆', 'Calendar'), description: L('美國中高影響力數據與日、中、歐的高影響力事件、下一次 FOMC、大型公司財報日，以及推算的期權交割日；列過去 36 小時到未來 10 天。', 'US releases of medium and high impact, high-impact events in Japan, China and the euro area, the next FOMC decision, results of large companies and computed expiry dates; from 36 hours ago to 10 days ahead.'),
    inputs: ['macro', 'all'], fn: (macro, all) => calendar(macro, all, Date.now()),
  });
  dash.calc('news', {
    title: L('消息標題', 'Headlines'), description: L('近 40 小時和總經、央行、產業與監管有關的標題，依關鍵字挑選，連到原文；聯準會公告取近 4 天。', 'Headlines of the past 40 hours on macro, central banks, industry and regulation, picked by keyword, linking to the publisher. Federal Reserve releases go back 4 days.'),
    inputs: ['macro'], fn: (macro) => macro.filter((r) => r.kind === 'news').map((r) => ({key: r.symbol, topic: r.topic, at: Date.parse(r.at), title: r.title, url: /^https:\/\//.test(r.url) ? r.url : '', source: r.source})),
  });

  // ---------- 時段與 prompt ----------
  const SLOTS = {morning: ['早報', 'Morning'], close: ['台股收盤後', 'After Taiwan closes'], open: ['美股開盤前', 'Before the US opens']};
  const slotNow = (now = Date.now()) => { const h = new Date(now + 8 * HOUR).getUTCHours(); return h >= 13 && h < 19 ? 'close' : h >= 19 && h < 23 ? 'open' : 'morning'; };

  // d 是各個計算的結果，known 是經濟數據的行事曆涵蓋到什麼時候；manual 是使用者自己填的兩項。prompt 一律用中文，因為要寫的是中文覆盤
  const num = (v, n = 2) => (v == null ? '缺' : v.toLocaleString('en-US', {minimumFractionDigits: n, maximumFractionDigits: n}));
  const sign = (v, n = 2, unit = '%') => { if (v == null) return '缺'; const r = +v.toFixed(n); return `${r > 0 ? '+' : r < 0 ? '−' : ''}${num(Math.abs(r), n)}${unit}`; };
  const ymd = (d) => (d ? `${Math.floor(d / 1e4)}/${String(Math.floor(d / 100) % 100).padStart(2, '0')}/${String(d % 100).padStart(2, '0')}` : '日期不明');
  const taipei = (t) => { const x = new Date(t + 8 * HOUR), p = (v) => String(v).padStart(2, '0'); return {day: `${p(x.getUTCMonth() + 1)}/${p(x.getUTCDate())}`, time: `${p(x.getUTCHours())}:${p(x.getUTCMinutes())}`, year: x.getUTCFullYear()}; };
  const stamp = (t) => { const x = taipei(t); return `${x.year}/${x.day} ${x.time}`; };
  const LACK = '缺（本站沒有可靠的自動來源，請先上網查證；查不到就註明資料缺漏，不要推測）';

  // 各市場最新的收盤日
  const newest = (all) => Object.fromEntries(['tw', 'us', 'crypto'].map((m) => [m, d3.max(all.filter((r) => r.market === m), (r) => r.date)]));

  function brief({slot, etf, liq}, d, now = Date.now()) {
    const X = Object.fromEntries((d.cross || []).map((r) => [r.key, r])), M = d.mood?.[0] || {}, F = d.flows || [], O = d.flowsOtc?.[0], f0 = F.find((r) => r.total != null), x0 = F.find((r) => r.futures != null), t0 = F.find((r) => r.turnover != null);
    const typed = (text) => (text ? `${text}（${stamp(now).slice(0, 10)} 手動填入）` : LACK);
    const places = (r) => (r.key === '^TNX' || r.key === 'TWD=X' ? 3 : 2);
    const spot = (r) => `月線 ${num(r.ma20, places(r))}、季線 ${num(r.ma60, places(r))}、近 20 日區間 ${num(r.lo20, places(r))}–${num(r.hi20, places(r))}`;
    const index = (key, label) => { const r = X[key]; return r ? `${label}：${num(r.close, places(r))} / ${sign(r.chg)}（${ymd(r.date)} 收盤；5 日 ${sign(r.chg5)}、20 日 ${sign(r.chg20)}；${spot(r)}）` : `${label}：缺`; };
    const gauge = (key, label) => { const r = X[key]; if (!r) return `${label}：缺`; const u = r.unit === '%' ? ' 個基點' : '%', n = r.unit === '%' ? 1 : 2; return `${label}：${num(r.close, places(r))}${r.unit}（${ymd(r.date)}；1 日 ${sign(r.chg, n, u)}、5 日 ${sign(r.chg5, n, u)}、20 日 ${sign(r.chg20, n, u)}）`; };
    const coin = (key) => { const r = X[key]; if (!r) return `${key} 缺`; return `${key} ${r.live == null ? '' : `${num(r.live)} 美元 / 24H ${sign(r.live24)}（${stamp(Date.parse(r.at))}）；`}日線 ${num(r.close)} / ${sign(r.chg)}（${ymd(r.date)} 收盤；5 日 ${sign(r.chg5)}、20 日 ${sign(r.chg20)}；${spot(r)}）`; };
    const ends = (m) => { const a = (d.leaders || []).filter((r) => r.market === m), s = (side) => a.filter((r) => r.side === side).map((r) => `${r.name} ${sign(r.chg, 1)}`).join('、') || '缺'; return `相對強勢：${s('up')}；相對弱勢：${s('down')}`; };
    const at = (t) => (t ? stamp(Date.parse(t)) : '日期不明'), group = (m) => (d.leaders || []).find((r) => r.market === m), newest = (m) => (d.newest || {})[m];
    // 停牌的個股日期會比較舊，另外標出來
    const big = (m) => (d.heavy || []).filter((r) => r.market === m).map((r) => `${m === 'tw' ? `${r.name} ${r.symbol}` : r.symbol} ${sign(r.chg)}${r.date === newest(m) ? '' : `（${ymd(r.date).slice(5)}）`}`).join('、') || '缺';
    const yi = (v) => (v == null ? '缺' : v === 0 ? '持平' : `${v > 0 ? '買超' : '賣超'} ${num(Math.abs(v), 1)} 億`);
    const lots = (v) => (v == null ? '缺' : `淨${v >= 0 ? '多' : '空'}單 ${num(Math.abs(v), 0)} 口`);
    // 淨空單縮小和淨多單增加的正負號相同，寫成文字才不會看反
    const turned = (now, chg) => { const was = now - chg; return `，前一日${lots(was)}，${now * was < 0 ? (now > 0 ? '由空翻多' : '由多翻空') : Math.abs(now) === Math.abs(was) ? '沒有變化' : `淨${now >= 0 ? '多' : '空'}單${Math.abs(now) < Math.abs(was) ? '縮小' : '擴大'} ${num(Math.abs(chg), 0)} 口`}`; };
    const head = (topic) => { const a = (d.news || []).filter((r) => r.topic === topic); return a.length ? a.map((r) => `  * ${taipei(r.at).day} ${taipei(r.at).time}｜${r.title}（${r.source}）`).join('\n') : '  * 缺，請自行查證近 24 小時的重要消息'; };
    const event = (r) => `  * ${r.on == null ? `${taipei(r.at).day} ${taipei(r.at).time}` : `${taipei(r.on).day}${r.us ? '（美東）' : ''}`}｜${r.zh}${r.guess ? '（推算日，遇假日會調整）' : ''}${r.forecast ? `，預期 ${r.forecast}` : ''}${r.previous ? `，前值 ${r.previous}` : ''}${r.when === 'past' && r.result ? '，公布結果：缺，請查證' : ''}`;
    const list = (when, none) => {
      const a = (d.calendar || []).filter((r) => r.when === when).map(event);
      if (!d.known || d.known < now) a.push('  * 經濟數據：缺，請自行查證');
      else if (when === 'soon' && d.known < now + 48 * HOUR) a.push(`  * 經濟數據：行事曆只到 ${taipei(d.known).day} ${taipei(d.known).time}，之後的請自行查證`);
      if (when === 'later' && !(d.calendar || []).some((r) => r.key === 'fomc' && r.when !== 'past')) a.push('  * 下一次 FOMC 日期：缺，請自行查證');
      if (when === 'later' && !(d.calendar || []).some((r) => r.type === 'earnings')) a.push('  * 大型公司財報：近 10 天沒有列出，請自行確認');
      return a.join('\n') || `  * ${none}`;
    };
    const C = Object.fromEntries((d.corr || []).map((r) => [r.pair, `${num(r.v)}${r.to ? `（到 ${ymd(r.to)}）` : ''}`])), rate = (v) => (v == null ? '缺' : sign(v, 4));
    return `# 角色與任務

請你扮演一位擁有 20 年跨市場實戰經驗、精通宏觀流動性與資產配置的頂級首席分析師。請根據我提供的最新盤勢資訊，撰寫一篇具深度與統整力的「全球跨市場每日覆盤（加密貨幣／美股／台股）」，幫我釐清三大市場的連動邏輯與資金情緒，並提供具體的配置與風控建議。

# 輸入資訊

**目前時段：** ${SLOTS[slot][0]}（請依時段切換覆盤重點）
**產生時間：** ${stamp(now)}（台北時間）
**時區說明：** 有幾點幾分的都是台北時間。收盤日期是各市場當地的交易日：美股與美國指標是美東日期；加密貨幣以 UTC 計，日線在台北時間隔天 08:00 收盤。
**資料說明：** 數字由程式從公開來源抓取，每項附日期。日期落後或標示「缺」的項目，請先查證再引用，不要自行編造數字。

**1. 加密貨幣（24H 風險情緒與流動性風向球）：**
* **核心指標：**
  * ${coin('BTC')}
  * ${coin('ETH')}
  * 總市值與市佔率（${at(M.at)}）：總市值 ${M.cap == null ? '缺' : `${num(M.cap / 1e12)} 兆美元（24H ${sign(M.capChg)}）`}；比特幣市佔率（BTC.D）${M.btc == null ? '缺' : `${num(M.btc)}%${M.btcMove == null ? '' : `（自 ${ymd(M.btcSince)} 變動 ${sign(M.btcMove, 2, ' 個百分點')}）`}`}；以太幣市佔率 ${M.eth == null ? '缺' : `${num(M.eth)}%`}
* **市場情緒與籌碼：**
  * 恐懼與貪婪指數：${M.fear == null ? '缺' : `${M.fear}（${ymd(M.fearDate)}；前一日 ${M.fearPrev ?? '缺'}、一週前 ${M.fearWeek ?? '缺'}；0 極度恐懼，100 極度貪婪）`}
  * 比特幣現貨 ETF 淨流入/流出：${typed(etf)}
  * 全網爆倉量：${typed(liq)}
  * 永續合約資金費率（${at(M.rateAt)}；每 8 小時，Binance、OKX、Bybit 以未平倉量加權${M.rateN < 3 && M.rateN ? `，這次只有 ${M.rateN} 家有資料，不能和前幾天比` : ''}）：BTC ${rate(M.rateBtc)}、ETH ${rate(M.rateEth)}；BTC 未平倉合計 ${M.oi == null ? '缺' : `${num(M.oi / 1e8, 1)} 億美元`}
* **強勢 / 弱勢板塊（24H 市值變動，${at(group('crypto')?.at)}）：** ${ends('crypto')}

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
* **關鍵權值（${ymd(newest('us'))} 收盤）：** ${big('us')}
* **領漲領跌族群（${ymd(newest('us'))} 漲跌中位數）：** ${ends('us')}

**3. 台股（亞股科技供應鏈與外資籌碼）：**
* **大盤與櫃買：**
  * ${index('^TWII', '加權指數')}
  * 上市成交值：${t0 ? `${num(t0.turnover, 0)} 億（${ymd(t0.date)}${t0.turnover20 ? `；20 日均值 ${num(t0.turnover20, 0)} 億` : ''}）` : '缺'}
  * ${index('otc', '櫃買指數（OTC）')}
* **三大法人與匯率：**
  * 上市（${f0 ? ymd(f0.date) : '缺'}）：外資 ${yi(f0?.foreign)}；投信 ${yi(f0?.trust)}；自營商 ${yi(f0?.dealer)}；合計 ${yi(f0?.total)}
  * 近幾日外資：${F.filter((r) => r.foreign != null).map((r) => `${ymd(r.date).slice(5)} ${yi(r.foreign)}`).join('、') || '缺'}
  * 上櫃（${O ? ymd(O.date) : '缺'}）：外資 ${yi(O?.foreign)}；投信 ${yi(O?.trust)}；自營商 ${yi(O?.dealer)}
  * 外資臺股期貨未平倉（${x0 ? ymd(x0.date) : '缺'}）：${lots(x0?.futures)}${x0?.futuresChg == null ? '' : turned(x0.futures, x0.futuresChg)}${d.futuresNote ? `；${d.futuresNote.zh}` : ''}
  * ${gauge('TWD=X', '美元兌新台幣')}，數字上升代表新台幣貶值
* **關鍵權值（${ymd(newest('tw'))} 收盤）：** ${big('tw')}
* **領漲 / 領跌族群（${ymd(newest('tw'))} 漲跌中位數）：** ${ends('tw')}

**4. 跨市場重要新聞 / 總經事件：**
* **[宏觀 / 央行]：**
${head('macro')}
* **[產業 / 監管]：**
${head('trade')}
* **過去 36 小時：**
${list('past', '沒有列入行事曆的事件')}
* **未來 48 小時：**
${list('soon', '行事曆上沒有重要事件')}
* **更後面（經濟數據行事曆只涵蓋本週，下週的數據請自行查證）：**
${list('later', '行事曆上沒有重要事件')}

**5. 近 30 個交易日相關係數（日漲跌幅）：** BTC 與那斯達克 ${C['btc-ndx'] || '缺'}；那斯達克與隔日台股加權 ${C['ndx-tw'] || '缺'}；BTC 與隔日台股加權 ${C['btc-tw'] || '缺'}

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
  App.model.review = {brief, slotNow, SLOTS, taipei, calendar, futuresNote, known, newest, expiries, corr, EVENTS};
})();
