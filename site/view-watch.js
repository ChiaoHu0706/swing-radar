// View｜自選股分頁、星號、處置標記、報價連結與加密貨幣現價。只讀 Model，操作交給 App.controller。
(() => {
  const {T, L} = App.i18n, V = App.view, {price, pct, day, MD, DAY, tint, name, el, td, fail, chip, each, draw} = V, C = App.controller, M = App.model.watch;
  // 處置名單只有 Firebase 版有，讀不到時其他內容照常顯示
  const ok = (id) => { try { const s = dash.data(id); return s.status === 'ok' ? s.data : null; } catch { return null; } };
  // 由 Controller 更新：自選股清單與提示、現價
  const W = V.watch = {list: [], note: null, undo: null, saved: true}, live = V.live = {prices: new Map(), at: 0, failed: false, blocked: false};
  const FRESH = 90000; // 超過這個時間沒有更新就不當成現價
  const prices = () => (Date.now() - live.at < FRESH ? live.prices : new Map());

  // ---------- 處置股 ----------
  const ban = (r) => (r.market === 'tw' ? (ok('disposal') || []).find((q) => q.symbol === r.symbol) : null);
  const span = (q) => L(`${MD(day(q.from))} 到 ${MD(day(q.to))}`, `${MD(day(q.from))} to ${MD(day(q.to))}`);
  const flag = (r) => { const q = ban(r); return q ? el('span', {className: 'sw-chip warn', title: span(q), textContent: q.active ? L('處置中', 'Disposition') : L('即將處置', 'Disposition soon')}) : ''; };
  draw('pDisposal', (n) => {
    const r = ok('pick')?.[0], q = r && ban(r), listed = M.listedOn(ok('macro'));
    n.className = `sw-notice${q ? ' warn' : ''}`;
    if (!r || r.market !== 'tw') n.textContent = '';
    else if (q) {
      const every = q.every ? L(`約每 ${q.every} 分鐘撮合一次，`, `orders are matched about every ${q.every} minutes, `) : '';
      n.textContent = L(`${q.active ? '處置中' : '即將處置'}：${span(q)}。處置期間${every}下單可能要預收款券，進出會比平常慢。名單日期 ${MD(day(q.listed))}。`, `${q.active ? 'Under disposition' : 'Disposition starts soon'}: ${span(q)}. During this time ${every}and payment or shares may be collected in advance, so trading is slower than usual. List of ${MD(day(q.listed))}.`);
    } else if (!listed) n.textContent = L('處置股名單沒有載入，進場前請自行到證交所或櫃買中心確認。', 'The disposition list did not load. Check with TWSE or TPEx before you trade.');
    else if (day(M.today()) - day(listed) > 864e5) n.textContent = L(`處置股名單停在 ${MD(day(listed))}，可能漏掉之後公布的。`, `The disposition list is from ${MD(day(listed))}, so later notices may be missing.`);
    else n.textContent = '';
  });

  // ---------- 星號：加入或移除自選股 ----------
  const paintStar = (b) => {
    const on = W.list.some((q) => M.key(q) === b.dataset.star), label = `${on ? L('從自選股移除', 'Remove from watchlist') : L('加入自選股', 'Add to watchlist')}${L('：', ': ')}${b.dataset.name}`;
    b.textContent = on ? '★' : '☆'; b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', String(on));
  };
  const star = (r) => {
    const b = el('button', {type: 'button', className: 'sw-star', onclick: (e) => { e.stopPropagation(); C.watch(r); }});
    b.dataset.star = M.key(r); b.dataset.name = name(r); paintStar(b);
    return b;
  };
  draw('pWatch', (b) => {
    const r = ok('pick')?.[0], on = !!r && W.list.some((q) => M.key(q) === M.key(r));
    b.textContent = on ? L('★ 已在自選股', '★ On your watchlist') : L('☆ 加入自選股', '☆ Add to watchlist'); b.setAttribute('aria-pressed', String(on)); b.disabled = !r; b.onclick = () => C.watch(r);
  });
  draw('watchNote', (n) => {
    n.replaceChildren(W.note ? L(...W.note) : W.saved ? '' : L('這個瀏覽器不讓網頁存資料，關掉頁面後自選股會消失。', 'This browser does not let the page store data, so the watchlist is lost when you close it.'));
    if (W.undo) n.append(' ', el('button', {type: 'button', className: 'sw-link', textContent: L('復原', 'Undo'), onclick: () => C.undo()}));
  });

  // ---------- 自選股分頁 ----------
  const MARKET = {tw: ['台股', 'Taiwan'], us: ['美股', 'US'], crypto: ['加密貨幣', 'Crypto']}, COLS = 11;
  const STATE = {stop: ['跌破停損', 'Below stop', ' warn'], goal: ['到達目標', 'Target reached', ' hit'], hold: ['停損與目標之間', 'Between stop and target', ''], moved: ['價格換算過', 'Price rescaled', ' warn'], gone: ['沒有資料', 'No data', '']};
  const FIELDS = [['now'], ['chg'], ['cost'], ['gain'], ['stop'], ['goal'], ['state', 't'], ['score'], ['setup', 't'], ['day']];
  const build = (w) => {
    const go = w.row ? () => C.jump(w.market, w.symbol) : null;
    const tr = el('tr', {onclick: go}, el('td', {className: 't'}, star(w), go ? el('button', {type: 'button'}, name(w)) : name(w), el('span', {className: 'sw-code', textContent: w.symbol}), ' ', flag(w)));
    for (const [f, c = ''] of FIELDS) { const n = el('td', {className: c}); n.dataset.c = f; tr.append(n); }
    const input = el('input', {type: 'text', inputMode: 'decimal', className: 'sw-cost', autocomplete: 'off', maxLength: 14, onchange: () => C.cost(w.key, input)});
    input.setAttribute('aria-label', L(`${name(w)} 的成本`, `Your cost for ${name(w)}`));
    const cell = tr.querySelector('[data-c=cost]'); cell.onclick = (e) => e.stopPropagation(); cell.append(input);
    tr.dataset.key = w.key; if (go) tr.dataset.go = '';
    return tr;
  };
  // 只換數字，不重建整列：現價每 15 秒更新一次，不能打斷正在輸入的成本
  const fill = (tr, w) => {
    const at = (f) => tr.querySelector(`[data-c=${f}]`), put = (f, text, c = '') => { const n = at(f); n.textContent = text; n.className = c; }, p = (v) => price(v, w.market);
    const both = (f, v, off) => at(f).replaceChildren(p(v), ...(v == null ? [] : [el('span', {className: 'sw-code', textContent: pct(off)})]));
    at('now').replaceChildren(p(w.now), el('span', {className: 'sw-code', textContent: w.live ? L('現價', 'live') : w.date ? MD(day(w.date)) : ''}));
    put('chg', pct(w.chg, 2), tint(w.chg)); put('gain', pct(w.gain), tint(w.gain)); both('stop', w.stop, w.stopp); both('goal', w.goal, w.goalp);
    const [zh, en, c] = STATE[w.state]; at('state').replaceChildren(el('span', {className: `sw-chip${c}`, textContent: L(zh, en)}));
    put('score', w.row ? String(w.row.score) : '—'); at('setup').replaceChildren(w.row ? chip(w.row) : '—'); put('day', w.day ? DAY(day(w.day)) : '—');
    const i = at('cost').firstChild; if (document.activeElement !== i) i.value = w.cost ?? '';
  };
  draw('watch', (tb) => {
    const s = dash.data('all'), say = (t) => { tb.dataset.sig = ''; tb.replaceChildren(el('tr', {}, el('td', {className: 't sw-muted', colSpan: COLS, textContent: t}))); };
    if (s.status === 'loading') return tb.replaceChildren();
    if (s.status !== 'ok') return say(fail());
    if (!W.list.length) return say(L('還沒有自選股。到「波段選股」或「個股分析」按 ☆ 就會加到這裡。', 'Nothing here yet. Select ☆ on the Screener or Stock page to add a stock.'));
    const sets = Object.fromEntries(Object.keys(MARKET).map((m) => [m, App.model.engine.open(ok(m) || [])]));
    const groups = d3.groups(M.follow(W.list, s.data, sets, prices()), (w) => w.market).sort((a, b) => Object.keys(MARKET).indexOf(a[0]) - Object.keys(MARKET).indexOf(b[0]));
    const sig = JSON.stringify([App.i18n.lang, groups.map(([, list]) => list.map((w) => [w.key, !!w.row, flag(w).textContent]))]);
    if (tb.dataset.sig !== sig) {
      tb.replaceChildren(...groups.flatMap(([m, list]) => [el('tr', {className: 'sw-part'}, Object.assign(el('th', {className: 't', colSpan: COLS, textContent: L(...MARKET[m])}), {scope: 'rowgroup'})), ...list.map(build)]));
      tb.dataset.sig = sig;
    }
    const rows = new Map([...tb.rows].map((tr) => [tr.dataset.key, tr]));
    for (const [, list] of groups) for (const w of list) fill(rows.get(w.key), w);
  });

  // ---------- 報價連結與加密貨幣現價 ----------
  draw('pQuote', (a) => { const r = ok('pick')?.[0], url = r ? M.quoteUrl(r) : ''; if (url) a.href = url; else a.removeAttribute('href'); a.textContent = url ? L('到 Yahoo 看盤中報價', 'Intraday quote on Yahoo') : ''; });
  const clock = () => new Date(live.at).toLocaleTimeString('en-GB');
  draw('btcLive', (n) => { const q = prices().get('BTC'); n.replaceChildren(...(q ? [`${L('現價', 'Now')} ${price(q.price, 'crypto')}　24h `, el('span', {className: tint(q.chg), textContent: pct(q.chg, 2)})] : [])); });
  draw('pLive', (n) => {
    const r = ok('pick')?.[0], q = r && prices().get(r.symbol);
    if (!r || r.market !== 'crypto' || live.blocked) return n.replaceChildren();
    if (!q) return n.replaceChildren(live.failed ? L('現價沒有載入成功，會自動再試。下面都是收盤資料。', 'The live price did not load and will be tried again. Everything below is from the last close.') : Date.now() - live.at < FRESH ? L('查不到這種幣的現價。', 'No live price for this coin.') : L('現價載入中…', 'Loading the live price…'));
    const off = (v) => pct(100 * (v / q.price - 1));
    n.replaceChildren(L('現價 ', 'Now '), el('b', {textContent: price(q.price, 'crypto')}), L(' 美元，24 小時 ', ' USDT, 24h '), el('b', {className: tint(q.chg), textContent: pct(q.chg, 2)}),
      L(`。到停損參考 ${off(r.stop)}，到目標參考 ${off(r.target)}。`, `. ${off(r.stop)} to the stop reference, ${off(r.target)} to the target reference. `), el('span', {className: 'sw-muted', textContent: `Binance ${clock()}`}));
  });
  draw('liveAt', (n) => {
    n.textContent = live.blocked ? '' : prices().size ? L(`現價更新於 ${clock()}，約每 15 秒一次。「收盤」與「漲跌」是最近一根日線，一天才變一次。`, `Live prices as of ${clock()}, refreshed about every 15 seconds. Close and Change come from the last daily bar and move once a day.`) : live.failed ? L('現價沒有載入成功，會自動再試。', 'Live prices did not load and will be tried again.') : L('現價載入中…', 'Loading live prices…');
  });
  // 選股清單的現價欄：清單很長，只換這兩格
  const liveCells = (r) => ['live', 'live24'].map((k) => { const n = td('—'); n.dataset[k] = r.symbol; return n; });
  const paintCells = () => {
    const p = prices();
    each('td[data-live]', (n) => { n.textContent = price(p.get(n.dataset.live)?.price, 'crypto'); });
    each('td[data-live24]', (n) => { const v = p.get(n.dataset.live24)?.chg; n.textContent = pct(v, 2); n.className = tint(v); });
  };

  const showWatch = () => { each('[data-star]', paintStar); ['watch', 'watchNote', 'pWatch'].forEach((id) => dash.draw(id)); };
  const showLive = () => { ['btcLive', 'pLive', 'liveAt', 'watch'].forEach((id) => dash.draw(id)); paintCells(); };
  Object.assign(V, {star, flag, liveCells, paintCells, showWatch, showLive});
})();
