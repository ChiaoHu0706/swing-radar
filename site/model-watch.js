// Model｜處置股、自選股（含變化提示與帳號同步的合併規則）、加密貨幣現價。只做計算，不碰畫面，也不連線、不存檔。
(() => {
  const {L} = App.i18n, E = App.model.engine;
  const arr = (v) => (typeof v === 'string' ? JSON.parse(v) : v || []), key = (r) => `${r.market}|${r.symbol}`;
  const today = (now = Date.now()) => +new Date(now + 288e5).toISOString().slice(0, 10).replaceAll('-', ''); // 台北日期

  // ---------- 處置股 ----------
  // 同一檔可能連續被處置好幾次：正在處置的合成一段，沒有的話列最近一次即將開始的
  function disposals(macro, day) {
    const r = macro.find((q) => q.kind === 'disposal'); if (!r) return [];
    const from = arr(r.from), to = arr(r.to), every = arr(r.every), map = new Map();
    arr(r.code).forEach((symbol, i) => { if (to[i] >= day) map.set(symbol, [...(map.get(symbol) || []), {from: from[i], to: to[i], every: every[i]}]); });
    return [...map].map(([symbol, list]) => {
      const on = list.filter((q) => q.from <= day), use = on.length ? on : [list.reduce((a, b) => (b.from < a.from ? b : a))];
      return {symbol, active: on.length > 0, from: Math.min(...use.map((q) => q.from)), to: Math.max(...use.map((q) => q.to)), every: Math.max(...use.map((q) => q.every || 0)), listed: r.got};
    });
  }
  dash.calc('disposal', {
    title: L('處置股', 'Stocks under disposition'), description: L('證交所與櫃買中心公布、處置期間還沒結束的個股。處置期間改為每隔幾分鐘撮合一次，並預收款券。', 'Stocks named by TWSE and TPEx whose disposition period has not ended. They are matched only every few minutes and must be paid for in advance.'),
    inputs: ['macro'], fn: (macro) => disposals(macro, today()),
  });
  // 名單是哪一天抓到的；整份沒抓到時是 null，畫面要說明無法標示
  const listedOn = (macro) => macro?.find((q) => q.kind === 'disposal')?.got ?? null;

  // ---------- 自選股 ----------
  const MARKETS = ['tw', 'us', 'crypto'], MAX = 100, num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  // 瀏覽器裡存的可能是舊版或壞掉的內容，看不懂的略過
  function parse(text) {
    let list = null; try { list = JSON.parse(text || '[]'); } catch {}
    const seen = new Set();
    return (Array.isArray(list) ? list : []).filter((r) => {
      if (!r || !MARKETS.includes(r.market) || typeof r.symbol !== 'string' || !r.symbol || r.symbol.length > 20 || seen.has(key(r))) return false;
      return seen.add(key(r));
    }).slice(0, MAX).map((r) => ({market: r.market, symbol: r.symbol, name: String(r.name || r.symbol).slice(0, 80), en: String(r.en || '').slice(0, 80), day: num(r.day), close: num(r.close), atr: num(r.atr), cost: num(r.cost)}));
  }
  // 記下加入那天的收盤與 ATR：停損與目標要固定，不能跟著股價往下移
  const entry = (r) => ({market: r.market, symbol: r.symbol, name: r.name, en: r.en || '', day: r.date, close: r.close, atr: r.close * r.atrp / 100, cost: null});
  // 使用者輸入的成本：空白是清除（null），看不懂是 undefined
  const cost = (text) => { const s = text.trim().replace(/[,，\s]/g, ''); return s === '' ? null : /^\d*\.?\d+$|^\d+\.$/.test(s) && +s > 0 && +s < 1e9 ? +s : undefined; };

  const closeOn = (rows, symbol, day) => { const r = day && rows.find((q) => q.symbol === symbol), i = r ? r.d.indexOf(day) : -1; return i < 0 ? null : r.c[i]; };
  // 每一檔現在的位置。有現價就用現價（只有加密貨幣），否則用最新收盤
  function follow(list, all, sets, prices) {
    const by = new Map(all.map((r) => [key(r), r]));
    return list.map((w) => {
      const r = by.get(key(w)) || null, q = w.market === 'crypto' ? prices.get(w.symbol) : null, now = q?.price ?? r?.close ?? null, base = w.cost ?? w.close;
      // 分割或減資後，整段日線會換算，加入時記下的價格就不能再比
      const then = closeOn(sets[w.market], w.symbol, w.day), moved = !!then && !!w.close && Math.abs(then / w.close - 1) > 0.02;
      const ok = now != null && !moved, line = (n) => { const v = base && w.atr ? base + n * w.atr : 0; return ok && v > 0 ? v : null; }, stop = line(-E.STOP), goal = line(E.GOAL), off = (v) => (v == null ? null : 100 * (v / now - 1));
      return {...w, key: key(w), row: r, now, live: !!q, date: r?.date ?? null, chg: q ? q.chg : r?.chg ?? null, gain: ok && w.cost ? 100 * (now / w.cost - 1) : null, stop, goal, stopp: off(stop), goalp: off(goal),
        state: now == null ? 'gone' : moved ? 'moved' : stop != null && now <= stop ? 'stop' : goal != null && now >= goal ? 'goal' : 'hold'};
    });
  }

  // ---------- 上次看過之後的變化 ----------
  // seen 是上次看過時每一檔的樣子。一律用收盤比，現價來回跳動不會一直提示
  // bans 是 null 表示處置名單沒有載入，這時沿用上次記下的
  const shot = (w, ban) => ({day: w.date, state: w.state, setup: w.row.setup, ban: !!ban}), banned = (w, bans) => (w.market === 'tw' && bans ? bans.find((q) => q.symbol === w.symbol && q.active) : null);
  function news(rows, seen, bans) {
    return rows.flatMap((w) => {
      const was = seen[w.key], ban = banned(w, bans); if (!was || !w.row) return [];
      const now = shot(w, ban), what = [...(now.state !== was.state && ['stop', 'goal'].includes(now.state) ? [{what: now.state}] : []), ...(now.setup !== was.setup ? [{what: 'setup', from: was.setup, to: now.setup}] : []), ...(now.ban && !was.ban ? [{what: 'ban', to: ban.to}] : [])];
      return what.length ? [{...w, since: was.day, what}] : [];
    });
  }
  // 沒有變化的（和第一次看到的）直接記成現在的樣子；有變化的留到使用者按「知道了」。讀不到資料的保留原樣，移除的不再記
  function settle(rows, seen, bans, all) {
    const open = new Set(all ? [] : news(rows, seen, bans).map((w) => w.key));
    return Object.fromEntries(rows.flatMap((w) => { const now = w.row && !open.has(w.key) ? shot(w, bans ? banned(w, bans) : seen[w.key]?.ban) : seen[w.key]; return now ? [[w.key, now]] : []; }));
  }
  const parseSeen = (text) => { try { const o = JSON.parse(text || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).filter(([, v]) => v && typeof v.state === 'string' && typeof v.setup === 'string')) : {}; } catch { return {}; } };

  // ---------- 帳號同步 ----------
  // 每個動作只描述改了什麼，套在帳號裡最新的清單上，兩台裝置同時開著也不會互相蓋掉
  function apply(list, op) {
    const at = list.findIndex((q) => key(q) === op.key);
    if (op.type === 'drop') return at < 0 ? list : list.filter((q, i) => i !== at);
    if (op.type === 'cost') return at < 0 ? list : list.map((q, i) => (i === at ? {...q, cost: op.cost} : q));
    return at >= 0 || list.length >= MAX ? list : list.toSpliced(Math.min(op.at ?? list.length, list.length), 0, op.entry);
  }
  const parseOps = (v) => (Array.isArray(v) ? v : []).flatMap((o) => (o?.type === 'put' ? parse(JSON.stringify([o.entry])).map((entry) => ({type: 'put', id: o.id, key: key(entry), entry, at: Number.isInteger(o.at) && o.at >= 0 ? o.at : undefined})) : ['drop', 'cost'].includes(o?.type) && typeof o.key === 'string' ? [{type: o.type, id: o.id, key: o.key, ...(o.type === 'cost' ? {cost: num(o.cost)} : {})}] : []));
  // 兩份清單之間差了哪些動作
  function diff(from, to) {
    const a = new Map(from.map((r) => [key(r), r])), b = new Map(to.map((r) => [key(r), r]));
    return [...from.filter((r) => !b.has(key(r))).map((r) => ({type: 'drop', key: key(r)})), ...to.filter((r) => !a.has(key(r))).map((entry) => ({type: 'put', key: key(entry), entry})), ...to.filter((r) => a.has(key(r)) && a.get(key(r)).cost !== r.cost).map((r) => ({type: 'cost', key: key(r), cost: r.cost}))];
  }
  // 登入時把這台裝置的清單併進帳號：同一檔以帳號裡的為準，超過上限的留在裝置上
  function merge(mine, local) {
    const has = new Set(mine.map(key)), extra = local.filter((r) => !has.has(key(r))), room = Math.max(0, MAX - mine.length);
    return {list: [...mine, ...extra.slice(0, room)], added: Math.min(extra.length, room), left: extra.slice(room)};
  }

  // ---------- 報價 ----------
  // Binance 的 24 小時行情。漲跌是和 24 小時前比，不是和昨天收盤比
  const quotes = (list) => new Map(list.flatMap((q) => {
    const price = +q.lastPrice, open = +q.openPrice;
    return String(q.symbol).endsWith('USDT') && price > 0 && open > 0 ? [[q.symbol.slice(0, -4), {price, chg: 100 * (price / open - 1)}]] : [];
  }));
  // 台股與美股的盤中報價不能在這裡轉載，所以連到 Yahoo
  const quoteUrl = (r) => (r.market === 'tw' ? `https://tw.stock.yahoo.com/quote/${encodeURIComponent(r.symbol)}.${r.board === 'tpex' ? 'TWO' : 'TW'}` : r.market === 'us' ? `https://finance.yahoo.com/quote/${encodeURIComponent(r.symbol)}` : '');

  App.model.watch = {key, today, disposals, listedOn, parse, entry, cost, follow, news, settle, parseSeen, apply, parseOps, diff, merge, quotes, quoteUrl, MAX};
})();
