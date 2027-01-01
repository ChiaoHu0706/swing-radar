// View｜今天的變化、個股的日期與籌碼、部位試算、候選成績追蹤。只讀 Model，操作交給 App.controller。
(() => {
  const {T, L} = App.i18n, V = App.view, {price, px, pct, day, MD, DAY, tint, name, int, el, td, fail, draw} = V, C = App.controller, M = App.model.stock;
  const P = () => dash.params(), state = (id) => { try { return dash.data(id); } catch { return {status: 'error', data: null}; } }, ok = (id) => { const s = state(id); return s.status === 'ok' ? s.data : null; };
  const md = (d) => MD(day(d)), lots = (v) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${int(Math.abs(v))}`), cell = (v) => td(lots(v), tint(v));
  const say = (tb, cols, text) => tb.replaceChildren(el('tr', {}, el('td', {className: 't sw-muted', colSpan: cols, textContent: text})));

  // ---------- 今天的變化 ----------
  const KIND = {in: ['新進候選', 'New candidates', '沒有新進的個股。', 'None.'], out: ['掉出候選', 'Dropped out', '沒有掉出的個股。', 'None.'], setup: ['型態改變', 'Setup changed', '候選股的型態都和前一天一樣。', 'Every candidate keeps its setup.']};
  const opened = V.opened = new Set(); // 哪幾欄展開了，由 Controller 更新
  draw('changeDays', (n) => { const r = ok('changed')?.[0]; n.textContent = r ? L(`${md(r.date)} 和 ${md(r.before)} 收盤比`, `Close of ${md(r.date)} against ${md(r.before)}`) : ''; });
  draw('changes', (box) => {
    const s = state('changed');
    if (s.status !== 'ok') return box.replaceChildren(...(s.status === 'error' ? [el('p', {className: 'sw-muted', textContent: fail()})] : []));
    const FEW = box.clientWidth < 620 ? 3 : 5; // 手機上三欄會疊起來，先各列三檔
    box.replaceChildren(...Object.entries(KIND).map(([kind, [zh, en, none, noneEn]]) => {
      const list = s.data.filter((r) => r.kind === kind), some = opened.has(kind) ? list : list.slice(0, FEW), more = list.length - some.length;
      const turn = (r) => (r.wasSetup === r.setup ? T(r.setup) : `${T(r.wasSetup)} → ${T(r.setup)}`), why = (r) => (kind === 'setup' ? turn(r) : L(`${r.was} → ${r.score} 分，${turn(r)}`, `Score ${r.was} → ${r.score}, ${turn(r)}`));
      return el('section', {}, el('h3', {}, L(zh, en), el('span', {className: 'sw-code', textContent: L(`${list.length} 檔`, String(list.length))})),
        list.length ? el('ul', {}, ...some.map((r) => el('li', {}, el('button', {type: 'button', onclick: () => C.stock(r.symbol)}, el('span', {}, el('b', {textContent: name(r)}), el('span', {className: 'sw-code', textContent: r.symbol}), el('small', {textContent: why(r)})), el('b', {className: tint(r.chg), textContent: pct(r.chg)}))))) : el('p', {className: 'sw-small sw-muted', textContent: L(none, noneEn)}),
        ...(more || opened.has(kind) && list.length > FEW ? [el('button', {type: 'button', className: 'sw-link', textContent: more ? L(`看另外 ${more} 檔`, `Show ${more} more`) : L('收起', 'Show fewer'), onclick: () => C.unfold(kind)})] : []));
    }));
  });

  // ---------- 個股：除權息與財報日 ----------
  const TYPE = {息: ['除息', 'Ex-dividend'], 權: ['除權', 'Ex-rights'], 權息: ['除權息', 'Ex-dividend and rights']}, kind = (q) => L(...(TYPE[q.type] || TYPE.息));
  const cash = (q, market) => (q.cash ? L(` ${d3.format('.3~f')(q.cash)} ${market === 'us' ? '美元' : '元'}`, ` ${market === 'us' ? '$' : 'NT$'}${d3.format('.3~f')(q.cash)}`) : '');
  const datesOf = V.datesOf = (r) => { const a = r && r.market !== 'crypto' ? ok('dividends') : null, b = a && ok('results'); return b ? M.dates(r, a, b) : null; };
  const barsOf = (r) => { const s = ok(r.market); return s ? App.model.engine.open([s.find((q) => q.symbol === r.symbol)])[0] : null; };
  const NEAR = 7;
  const known = (id, r) => !!ok(id)?.some((q) => q.market === r?.market); // 這個市場整份沒有載入時，不能說成「沒有公布」
  draw('pResult', (n) => { const r = ok('pick')?.[0], q = datesOf(r)?.result; n.textContent = !known('results', r) ? '—' : q ? `${DAY(day(q.day))}${q.estimate ? L('（預估）', ' (estimate)') : ''}` : L('60 天內沒有公布', 'None announced within 60 days'); });
  draw('pDividend', (n) => {
    const r = ok('pick')?.[0], q = datesOf(r); if (!q || !known('dividends', r)) return void (n.textContent = '—');
    n.textContent = q.next ? `${DAY(day(q.next.day))} ${kind(q.next)}${cash(q.next, r.market)}` : q.past[0] ? L(`上次 ${DAY(day(q.past[0].day))} ${kind(q.past[0])}${cash(q.past[0], r.market)}`, `Last ${DAY(day(q.past[0].day))}, ${kind(q.past[0]).toLowerCase()}${cash(q.past[0], r.market)}`) : L('近一年沒有', 'None in the past year');
  });
  draw('pDates', (n) => {
    const r = ok('pick')?.[0], q = datesOf(r), out = [];
    if (q?.result && q.resultIn <= NEAR) out.push(L(`${md(q.result.day)} 公布財報或開法說會${q.result.estimate ? '（預估日期）' : ''}，前後的波動通常比較大。`, `Results or a call on ${md(q.result.day)}${q.result.estimate ? ' (estimated date)' : ''}; prices often move more around it.`));
    if (q?.next && q.nextIn <= NEAR) out.push(L(`${md(q.next.day)} ${kind(q.next)}${cash(q.next, r.market)}，當天開盤的參考價會往下調整，那一段不是下跌。`, `${kind(q.next)}${cash(q.next, r.market)} on ${md(q.next.day)}: the opening reference is lowered that morning, which is not a fall.`));
    if (q?.past[0]) {
      const g = M.gap(barsOf(r), q.past[0]), left = g ? 20 - g.bars : 0;
      if (g?.size >= 1 && left > 0) out.push(L(`${md(q.past[0].day)} ${kind(q.past[0])}，價格因此少了約 ${g.size.toFixed(1)}%。行情沒有還原現金股利，再過 ${left} 個交易日月線才不受影響，這段期間的分數可能偏低。`, `${kind(q.past[0])} on ${md(q.past[0].day)} took about ${g.size.toFixed(1)}% off the price. Prices are not adjusted for cash dividends, so the 20-day average is affected for ${left} more sessions and the score may be too low.`));
    }
    n.className = `sw-notice${out.length ? ' info' : ''}`; n.replaceChildren(...out.map((t) => el('span', {textContent: t})));
  });

  // ---------- 個股籌碼 ----------
  const run = (v) => (Math.abs(v) < 2 ? '' : v > 0 ? L(`，連 ${v} 天買超`, `, ${v} days of buying`) : L(`，連 ${-v} 天賣超`, `, ${-v} days of selling`));
  draw('chipSum', (box) => {
    const s = ok('chipsum')?.[0]; if (!s) return box.replaceChildren();
    const item = (label, value, note, c = '') => el('div', {}, el('dt', {textContent: label}), el('dd', {className: c, textContent: value}), el('dd', {textContent: note}));
    const net = (k, zh, en) => item(L(zh, en), lots(s[k]), s[`${k}p`] == null ? '' : L(`占成交量 ${Math.abs(s[`${k}p`]).toFixed(1)}%${run(s[`${k}n`])}`, `${Math.abs(s[`${k}p`]).toFixed(1)}% of volume${run(s[`${k}n`])}`), tint(s[k]));
    const over = (v) => (v == null ? '' : L(`${s.span} 日 ${lots(v)}`, `${lots(v)} in ${s.span} days`));
    box.replaceChildren(...(s.days ? [net('foreign', '外資', 'Foreign investors'), net('trust', '投信', 'Trusts'), net('dealer', '自營商', 'Dealers'), net('total', '三大法人合計', 'All three')] : []),
      ...(s.long == null ? [item(L('融資融券', 'Margin trading'), '—', L('這檔不能融資融券，或還沒有資料', 'Not marginable, or no data yet'))] : [item(L('融資餘額', 'Margin loans'), int(s.long), over(s.longChg)), item(L('融券餘額', 'Short sales'), int(s.short), `${over(s.shortChg)}${s.ratio == null ? '' : L(`，券資比 ${s.ratio.toFixed(1)}%`, `, ${s.ratio.toFixed(1)}% of loans`)}`)]));
  });
  draw('chipNote', (n) => { const s = ok('chipsum')?.[0]; n.textContent = !s ? '' : L(`買賣超是近 ${s.days} 個交易日合計${s.date ? `，到 ${md(s.date)}` : ''}；融資融券${s.margin ? `到 ${md(s.margin)}` : '還沒有資料'}。`, `Net purchases over the last ${s.days} sessions${s.date ? ` to ${md(s.date)}` : ''}; margin balances ${s.margin ? `as of ${md(s.margin)}` : 'not available yet'}.`); });
  draw('chips', (tb) => {
    const s = state('chips');
    if (s.status === 'loading') return tb.replaceChildren();
    if (s.status !== 'ok') return say(tb, 8, fail());
    if (!s.data.length) return say(tb, 8, L('沒有這檔股票的籌碼資料。', 'No data for this stock.'));
    tb.replaceChildren(...s.data.slice(0, 10).map((r) => { const tr = el('tr', {}, td(md(r.date), 't'), td(pct(r.chg, 2), tint(r.chg)), cell(r.foreign), cell(r.trust), cell(r.dealer), cell(r.total), td(r.long == null ? '—' : int(r.long)), td(r.short == null ? '—' : int(r.short))); tr.dataset.key = r.date; return tr; }));
  });

  // ---------- 部位試算 ----------
  // 由 Controller 更新：每個市場各記一個願意虧的金額；進場與停損沒填時用收盤與停損參考
  const Z = V.size = {risk: {tw: null, us: null, crypto: null}, entry: null, stop: null, bad: ''};
  const MONEY = {tw: ['元', 'NT$'], us: ['美元', 'US$'], crypto: ['美元', 'USDT']}, unit = () => L(...MONEY[P().market]);
  draw('szUnit', (n) => {
    n.textContent = unit(); const r = ok('pick')?.[0], raw = (v) => (v == null ? '' : String(+v.toPrecision(6)));
    V.each('#sz-entry', (i) => { i.placeholder = raw(r?.close); }); V.each('#sz-stop', (i) => { i.placeholder = raw(r?.stop); }); V.each('#sz-risk', (i) => { i.placeholder = L('例如 ', 'e.g. ') + {tw: '10,000', us: '300', crypto: '300'}[P().market]; });
  });
  draw('size', (box) => {
    const r = ok('pick')?.[0], m = P().market, note = (t) => box.replaceChildren(el('p', {className: 'sw-small sw-muted', textContent: t})); if (!r) return box.replaceChildren();
    if (Z.bad) return note(L('請填大於 0 的數字。', 'Enter numbers above 0.'));
    const q = M.size({risk: Z.risk[m], entry: Z.entry ?? r.close, stop: Z.stop ?? r.stop, goal: r.target, market: m}), money = (v) => `${d3.format(v >= 1000 ? ',.0f' : ',.2~f')(v)} ${unit()}`;
    if (q.state === 'blank') return note(L('填入金額後，這裡會列出最多幾股、需要多少資金。', 'Enter an amount to see how many shares it allows and the money needed.'));
    if (q.state === 'above') return note(L('停損價要低於進場價。', 'The stop has to be below the entry.'));
    if (q.state === 'small') return note(L(`金額不夠買 1 股：每股到停損就差 ${money(q.each)}。`, `Too little for one share: each risks ${money(q.each)}.`));
    const item = (label, value, extra = '') => el('div', {}, el('dt', {textContent: label}), el('dd', {textContent: value}), el('dd', {textContent: extra}));
    const count = m === 'crypto' ? `${d3.format(',.8~f')(q.n)} ${r.symbol}` : L(`${int(q.n)} 股`, `${int(q.n)} shares`), big = Math.floor(q.n / 1000), odd = q.n % 1000;
    box.replaceChildren(item(L('最多', 'At most'), count, m === 'tw' ? (big ? L(`${int(big)} 張${odd ? `又 ${odd} 股` : ''}`, `${int(big)} lots${odd ? ` and ${odd} shares` : ''}`) : L('零股', 'odd lot')) : ''), item(L('需要資金', 'Money needed'), money(q.cost)),
      item(L('碰到停損約虧', 'Loss at the stop'), money(q.loss), L(`每${m === 'crypto' ? '單位' : '股'} ${price(q.each, m)}`, `${price(q.each, m)} each`)), ...(q.gain == null ? [] : [item(L('到目標參考約賺', 'Gain at the target ref.'), money(q.gain), L(`賺賠比 ${q.ratio.toFixed(1)} 比 1`, `${q.ratio.toFixed(1)} to 1`))]));
  });

  // ---------- 候選成績追蹤 ----------
  const INDEX = {tw: ['加權指數', 'the TAIEX'], us: ['S&P 500', 'the S&P 500'], crypto: ['比特幣', 'Bitcoin']}, points = (v) => pct(v).replace('%', '');
  draw('trackLead', (n) => {
    const s = state('trackdays'), d = s.status === 'ok' ? s.data : [], done = ok('tracked')?.find((q) => q.hold === 5)?.lists;
    if (s.status === 'loading') return void (n.textContent = '');
    if (!ok('macro')?.length) return void (n.textContent = L('這次沒有載入候選紀錄。', 'The record was not loaded.'));
    if (!d.length) return void (n.textContent = L('還沒有紀錄。每日更新第一次執行後，就會從那一天開始記。', 'Nothing recorded yet. The record starts with the first daily update.'));
    const from = DAY(day(d.at(-1).date));
    n.textContent = done ? L(`從 ${from} 開始記錄，目前有 ${d.length} 份名單，其中 ${done} 份已滿 5 個交易日。`, `Recorded since ${from}: ${d.length} lists so far, ${done} of them at least 5 sessions old.`) : L(`從 ${from} 開始記錄，目前有 ${d.length} 份名單。滿 5 個交易日後會出現第一筆成績。`, `Recorded since ${from}: ${d.length} ${d.length > 1 ? 'lists' : 'list'} so far. The first result comes after 5 sessions.`);
  });
  draw('trackIndex', (n) => { n.textContent = L(INDEX[P().market][0], INDEX[P().market][1].replace(/^the /, '')); });
  draw('tracked', (tb) => {
    const s = state('tracked'); if (s.status === 'loading') return tb.replaceChildren(); if (s.status !== 'ok') return say(tb, 8, fail());
    tb.replaceChildren(...s.data.map((r) => { const tr = el('tr', {}, td(L(`${r.hold} 日`, `${r.hold} days`), 't'), td(r.lists), td(int(r.names)), td(pct(r.avg)), td(pct(r.index)), td(points(r.edge), tint(r.edge)), td(r.win == null ? '—' : `${r.win.toFixed(0)}%`), td(r.better == null ? '—' : `${r.better.toFixed(0)}%`)); tr.dataset.key = r.hold; return tr; }));
  });
  draw('trackDays', (tb) => {
    const s = state('trackdays'); if (s.status === 'loading') return tb.replaceChildren(); if (s.status !== 'ok') return say(tb, 5, fail());
    if (!s.data.length) return say(tb, 5, L('還沒有名單。', 'No lists yet.'));
    const both = (r, h) => (r[`a${h}`] == null ? td(L('未滿', 'Not yet'), 'sw-muted') : el('td', {}, el('b', {className: tint(r[`a${h}`]), textContent: pct(r[`a${h}`])}), el('span', {className: 'sw-code', textContent: L(`大盤 ${pct(r[`b${h}`])}`, `index ${pct(r[`b${h}`])}`)})));
    tb.replaceChildren(...s.data.slice(0, 20).map((r) => { const tr = el('tr', {}, td(DAY(day(r.date)), 't'), td(r.n), ...M.HOLDS.map((h) => both(r, h))); tr.dataset.key = r.date; return tr; }));
  });
})();
