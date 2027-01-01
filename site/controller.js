// Controller｜分頁、市場、篩選、語言與列印。收使用者的操作、改狀態（dash.setParams），畫面由 View 自己重畫。
(() => {
  const {each, redraw} = App.view, C = App.controller, P = () => dash.params();
  const TABS = ['overview', 'review', 'watchlist', 'screener', 'stock', 'sectors', 'method'];
  const CLEAR = {sector: '', theme: '', group: '', setup: '', q: ''};
  const roots = () => document.querySelectorAll('.sw');
  const {store} = C; // 存在這個瀏覽器，寫在 controller-watch.js
  let tab = 'overview';

  // ---------- 分頁 ----------
  const open = (next) => {
    tab = TABS.includes(next) ? next : 'overview'; C.opened(tab);
    each('.sw-tab', (n) => { n.hidden = n.id !== tab; });
    each('[data-tab]', (b) => {
      if (b.dataset.tab !== tab) return b.removeAttribute('aria-current');
      b.setAttribute('aria-current', 'page');
      // 手機上選單放不下時，把目前的分頁捲進畫面
      const nav = b.parentElement, a = b.getBoundingClientRect(), box = nav.getBoundingClientRect();
      if (a.left < box.left || a.right > box.right) nav.scrollLeft += a.left - box.left - 24;
    });
  };
  C.go = (next) => {
    const moved = next !== tab;
    if (moved) Object.assign(App.view.watch, {note: null, undo: null}); // 換頁後不再顯示上一頁的「已移除」
    open(next); dash.setLink(tab);
    if (moved) roots().forEach((n) => { if (n.getBoundingClientRect().top < 0) n.scrollIntoView({block: 'start'}); });
  };
  each('[data-tab]', (b) => b.addEventListener('click', () => C.go(b.dataset.tab)));
  // 每日覆盤的子選單：捲到那一段，並標出目前看到哪一段
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  C.goto = (id) => each('#' + id, (n) => n.scrollIntoView({block: 'start', behavior: calm.matches ? 'auto' : 'smooth'}));
  each('[data-goto]', (b) => b.addEventListener('click', () => C.goto(b.dataset.goto)));
  let spying = 0;
  const spy = () => {
    spying = 0; if (tab !== 'review') return;
    each('.sw-sub', (nav) => {
      const list = [...nav.querySelectorAll('[data-goto]')], top = nav.getBoundingClientRect().bottom + 40, end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
      const on = end ? list.at(-1) : list.filter((b) => nav.closest('.sw-tab').querySelector('#' + b.dataset.goto).getBoundingClientRect().top <= top).at(-1) || list[0];
      if (on.getAttribute('aria-current')) return;
      list.forEach((b) => b.removeAttribute('aria-current')); on.setAttribute('aria-current', 'true');
      const a = on.getBoundingClientRect(), box = nav.getBoundingClientRect(); if (a.left < box.left || a.right > box.right) nav.scrollLeft += a.left - box.left - 24;
    });
  };
  addEventListener('scroll', () => { spying ||= requestAnimationFrame(spy); }, {passive: true});
  // 連結可以是分頁，也可以是分頁裡的某一段
  const fromHash = () => {
    const n = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null, t = n && n.closest('.sw-tab');
    if (!t) return;
    open(t.id);
    if (n !== t) n.scrollIntoView({block: 'start'});
  };
  open('overview'); fromHash();
  addEventListener('hashchange', fromHash);

  // ---------- 市場、個股、篩選 ----------
  const wipe = () => each('#f-q', (i) => { i.value = ''; });
  C.market = (market) => { wipe(); dash.setParams({...CLEAR, pick: '', market, sort: 'score', dir: 'desc', dim: market !== 'tw' && P().dim === 'group' ? 'sector' : P().dim}); };
  C.index = (index) => { wipe(); dash.setParams({...CLEAR, index}); };
  C.stock = (symbol) => { dash.setParams({pick: symbol}); C.go('stock'); };
  // 從每日覆盤跳到另一個市場的個股：市場、指數與篩選一起換掉，才找得到那一檔
  C.jump = (market, symbol) => { wipe(); dash.setParams({...CLEAR, market, index: 'all', pick: symbol, sort: 'score', dir: 'desc', dim: market !== 'tw' && P().dim === 'group' ? 'sector' : P().dim}); C.go('stock'); };
  C.filter = (change) => dash.setParams(change);
  const list = () => { C.go('screener'); each('#list', (n) => { n.scrollTop = 0; }); }; // 換了一批個股，從第一檔看起
  C.group = (key, value, order) => { wipe(); dash.setParams({...CLEAR, only: 'all', [key]: value, ...order}); list(); };
  C.byWeight = () => { wipe(); dash.setParams({...CLEAR, only: 'all', sort: 'weight', dir: 'desc'}); list(); };
  each('#by-weight', (b) => b.addEventListener('click', C.byWeight));
  C.clear = () => { wipe(); dash.setParams({...CLEAR}); };

  const onClick = (attr, fn) => each(`[data-${attr}]`, (b) => b.addEventListener('click', () => fn(b.dataset[attr])));
  onClick('market', C.market); onClick('index', C.index);
  onClick('range', (v) => dash.setParams({range: +v})); onClick('sub', (sub) => dash.setParams({sub})); onClick('dim', (dim) => dash.setParams({dim}));
  onClick('pool', (only) => dash.setParams({only})); onClick('firms', (firms) => dash.setParams({firms}));
  onClick('sort', (k) => { const p = P(), text = ['symbol', 'setup', 'sector', 'group', 'mean'].includes(k); dash.setParams({sort: k, dir: p.sort === k ? (p.dir === 'asc' ? 'desc' : 'asc') : text ? 'asc' : 'desc'}); });
  each('#clear', (b) => b.addEventListener('click', C.clear));
  let typing = 0;
  each('#f-q', (i) => i.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => { typing = 0; dash.setParams({q: i.value.slice(0, 40), ...(i.value.trim() ? {only: 'all'} : {})}); }, 220); }));

  // 線圖上要畫哪幾條均線：只影響這個瀏覽器
  App.view.averages = new Set([5, 10, 20, 60]);
  each('[data-ma]', (b) => b.addEventListener('click', () => {
    const n = +b.dataset.ma, set = App.view.averages, on = !set.has(n);
    if (on) set.add(n); else set.delete(n);
    b.setAttribute('aria-pressed', String(on)); dash.draw('chart');
  }));

  // 今天的變化：展開或收起其中一欄
  C.unfold = (kind) => { const set = App.view.opened; if (set.has(kind)) set.delete(kind); else set.add(kind); dash.draw('changes'); };

  // ---------- 部位試算 ----------
  // 願意虧的金額每個市場各記一個，只存在這個瀏覽器；進場與停損換一檔就清掉
  const Z = App.view.size, SIZE = 'sw-risk', sizes = {risk: '#sz-risk', entry: '#sz-entry', stop: '#sz-stop'};
  try { const k = JSON.parse(store(SIZE) || '{}'); for (const m of Object.keys(Z.risk)) if (typeof k?.[m] === 'number' && k[m] > 0) Z.risk[m] = k[m]; } catch {}
  for (const [k, id] of Object.entries(sizes)) each(id, (i) => i.addEventListener('input', () => {
    const v = App.model.watch.cost(i.value); Z.bad = v === undefined ? k : Z.bad === k ? '' : Z.bad;
    if (v !== undefined) { if (k === 'risk') { Z.risk[P().market] = v; store(SIZE, JSON.stringify(Z.risk)); } else Z[k] = v; }
    dash.draw('size');
  }));
  let sized = '';
  const resize = () => {
    const p = P(), r = dash.data('pick').data?.[0], now = `${p.market}|${r?.symbol}`; if (now === sized) return;
    sized = now; Object.assign(Z, {entry: null, stop: null, bad: ''});
    each(sizes.risk, (i) => { i.value = Z.risk[p.market] == null ? '' : d3.format(',~f')(Z.risk[p.market]); }); each(sizes.entry, (i) => { i.value = ''; }); each(sizes.stop, (i) => { i.value = ''; });
  };

  // ---------- 每日覆盤的 prompt ----------
  // 自己填的兩項是當天的數字，只留在這個瀏覽器，隔天就清掉
  const form = App.view.review, today = () => new Date(Date.now() + 288e5).toISOString().slice(0, 10);
  const kept = (() => { try { const k = JSON.parse(store('sw-review')); return k && k.day === today() ? k : {}; } catch { return {}; } })();
  Object.assign(form, {slot: App.model.review.slotNow(), etf: String(kept.etf || ''), liq: String(kept.liq || '')});
  const rewrite = () => { dash.draw('prompt'); dash.draw('promptSize'); each('#copy-state', (n) => { n.textContent = ''; }); };
  const slots = () => each('[data-slot]', (b) => b.setAttribute('aria-pressed', String(b.dataset.slot === form.slot)));
  onClick('slot', (v) => { form.slot = v; slots(); rewrite(); }); slots();
  for (const k of ['etf', 'liq']) each(`#rv-${k}`, (i) => { i.value = form[k]; i.addEventListener('input', () => { form[k] = i.value.trim(); store('sw-review', JSON.stringify({day: today(), etf: form.etf, liq: form.liq})); rewrite(); }); });
  each('#copy-prompt', (b) => b.addEventListener('click', async () => {
    const text = App.view.composePrompt(form), root = b.closest('.sw'), area = root.querySelector('#prompt-text'), say = (zh, en) => { root.querySelector('#copy-state').textContent = App.i18n.L(zh, en); };
    if (!text) return say('資料還沒載入，無法複製。', 'The data has not loaded, so there is nothing to copy.');
    try { await navigator.clipboard.writeText(text); say('已複製，可以貼到 AI 了。', 'Copied. Paste it into your AI.'); }
    // 瀏覽器不讓網頁寫入剪貼簿時，展開內容並全選，讓使用者自己按複製
    catch { area.closest('details').open = true; area.value = text; area.focus(); area.select(); area.scrollTop = 0; say('瀏覽器不允許自動複製，已選取全文，請按 Ctrl+C（Mac 是 ⌘C）。', 'The browser blocked copying. The text is selected: press Ctrl+C, or ⌘C on a Mac.'); }
  }));

  // ---------- 加密貨幣現價 ----------
  // 只問畫面用得到的幣，頁面在背景時不問。連不到時頁面照常，只是沒有現價
  const LIVE = 'https://data-api.binance.vision/api/v3/ticker/24hr?type=MINI&symbols=', EVERY = 15000, W = App.view.watch, M = App.model.watch, live = App.view.live, refused = new Set();
  let timer = 0, turn = 0, misses = 0;
  // Firebase 版在資料載入前整頁是隱藏的，那時還沒有清單可以看。載入畫面也是 .sw，所以從導覽列往上找
  const page = document.querySelector('[data-tab]'), shown = () => !!page && !page.closest('[hidden]');
  const wanted = () => {
    const all = P().market === 'crypto' ? dash.data('all') : null, mine = all?.status === 'ok' ? all.data.filter((r) => r.market === 'crypto') : [];
    return [...new Set(['BTC', ...mine.map((r) => r.symbol), ...W.list.filter((q) => q.market === 'crypto').map((q) => q.symbol)])].filter((s) => !refused.has(s));
  };
  const get = async (coins) => {
    const r = await fetch(LIVE + encodeURIComponent(JSON.stringify(coins.map((s) => s + 'USDT'))), {signal: AbortSignal.timeout(10000), credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'});
    if (!r.ok) throw Error('quotes ' + r.status);
    return r.json();
  };
  // 只要一種幣下市，整批都會被退回，而且瀏覽器看不到原因。先單獨問比特幣：有回答就對半拆開，找出是哪一種，之後不再問它；沒回答就是連不上
  const split = async (coins) => {
    try { return await get(coins); } catch (e) {
      if (e.name === 'TimeoutError') throw e;
      if (coins.length === 1) { refused.add(coins[0]); return []; }
      const half = coins.length >> 1;
      return [...await split(coins.slice(0, half)), ...await split(coins.slice(half))];
    }
  };
  const ask = async (coins) => {
    try { return await get(coins); } catch (e) {
      if (coins.length === 1) throw e;
      return [...await get(['BTC']), ...await split(coins.filter((s) => s !== 'BTC'))];
    }
  };
  // Claude 版不准頁面連到外面：不再重試，也把現價欄收起來
  document.addEventListener('securitypolicyviolation', (e) => { if (!e.blockedURI.startsWith(new URL(LIVE).origin)) return; live.blocked = true; roots().forEach((n) => n.classList.add('nolive')); App.view.showLive(); });
  const tick = async () => {
    clearTimeout(timer);
    if (live.blocked || document.hidden || !shown()) return;
    const mine = ++turn;
    let prices = null; try { prices = M.quotes(await ask(wanted())); } catch (e) { console.warn('live prices', e); }
    if (mine !== turn) return; // 等待時又問了一次，以新的為準
    if (prices?.size) { Object.assign(live, {prices, at: Date.now(), failed: false}); misses = 0; } else { live.failed = true; misses++; }
    App.view.showLive(); if (!live.blocked) timer = setTimeout(tick, Math.min(300000, EVERY * 2 ** misses));
  };
  const soon = C.soon = () => { if (!live.failed) { clearTimeout(timer); timer = setTimeout(tick, 60); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { clearTimeout(timer); timer = setTimeout(tick, 60); } });

  // ---------- 控制項狀態 ----------
  roots().forEach((root) => { [5, 10, 20, 60, 120, 240].forEach((n, i) => root.style.setProperty(`--ma${n}`, dash.colors[i])); });
  dash.onData(() => {
    const p = P(), press = (attr, v) => each(`[data-${attr}]`, (b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === String(v))));
    const index = App.model.engine.indexOf(p) || 'all';
    press('market', p.market); press('index', index); press('range', p.range); press('sub', p.sub); press('dim', p.dim); press('pool', p.only || 'picks'); press('firms', p.firms || 'big');
    each('#f-q', (i) => { if (!typing && document.activeElement !== i) i.value = p.q || ''; });
    each('[data-only]', (n) => { n.hidden = !n.dataset.only.split(' ').includes(p.market); });
    each('[data-for]', (n) => { n.hidden = !n.dataset.for.split(' ').includes(index); });
    each('th[data-field]', (th) => { const b = th.querySelector('[data-sort]'); if (b && b.dataset.sort === p.sort) th.setAttribute('aria-sort', p.dir === 'asc' ? 'ascending' : 'descending'); else th.removeAttribute('aria-sort'); });
    if (!shown()) return;
    resize(); C.settle();
    if (wanted().some((s) => !live.prices.has(s))) soon();
  });

  // ---------- 語言 ----------
  const LABELS = {market: ['市場', 'Market'], index: ['美股指數', 'US index'], nav: ['主選單', 'Main menu'], sections: ['這一頁的段落', 'Sections of this page'], lang: ['語言', 'Language'], range: ['期間', 'Period'], sub: ['副圖指標', 'Lower chart'], ma: ['均線', 'Moving averages'], dim: ['分類方式', 'Group by'], pool: ['範圍', 'Scope'], firms: ['評級機構', 'Firms'], strength: ['類股強弱', 'Group strength'], list: ['選股清單', 'Stock list'], sector: ['族群', 'Sector'], theme: ['題材', 'Theme'], group: ['集團', 'Corporate group'], setup: ['型態', 'Setup'], stock: ['選擇個股', 'Choose a stock'], calls: ['各機構評級', 'Ratings by firm'], slot: ['時段', 'Edition'], cross: ['均線與 20 日高低點', 'Averages and 20-day range'], flows: ['台股三大法人與期貨', 'Taiwan institutional flows'], prompt: ['完整 prompt', 'Full prompt'], watch: ['自選股', 'Watchlist'], chips: ['近 10 個交易日的籌碼', 'Institutions and margin over 10 sessions'], trackDays: ['每天的候選名單紀錄', 'Recorded lists day by day']};
  const HINTS = {etf: ['例如 12/30 淨流入 1.2 億美元', 'e.g. 12/30 net inflow $120M'], liq: ['例如 24 小時 2.5 億美元，多單占七成', 'e.g. $250M in 24h, 70% longs']};
  const speak = () => {
    const en = App.i18n.lang === 'en';
    roots().forEach((r) => r.classList.toggle('en', en));
    each('[data-lang]', (b) => b.setAttribute('aria-pressed', String(b.dataset.lang === App.i18n.lang)));
    each('[data-aria]', (n) => { const t = LABELS[n.dataset.aria]; if (t) n.setAttribute('aria-label', t[en ? 1 : 0]); });
    each('[data-hint]', (n) => { n.placeholder = HINTS[n.dataset.hint][en ? 1 : 0]; });
    each('#copy-state', (n) => { n.textContent = ''; });
  };
  onClick('lang', (v) => { App.i18n.set(v); speak(); redraw(); });
  addEventListener('languagechange', () => { App.i18n.follow(); speak(); redraw(); });
  speak();

  // ---------- 漲跌顏色 ----------
  const flip = (on) => roots().forEach((n) => n.classList.toggle('flip', on));
  each('#flip', (c) => { c.checked = store('sw-flip') === '1'; flip(c.checked); c.addEventListener('change', () => { flip(c.checked); store('sw-flip', c.checked ? '1' : '0'); }); });

  // ---------- 列印：每個分頁各印一頁 ----------
  addEventListener('beforeprint', () => { each('.sw-tab', (n) => { n.hidden = false; }); redraw(); });
  addEventListener('afterprint', () => open(tab));
})();
