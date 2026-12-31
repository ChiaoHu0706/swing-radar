// View｜清單、表格、選單與法人評級。使用者的操作一律交給 App.controller。
(() => {
  const {T, L, firm} = App.i18n, {px, pct, share, held, day, DAY, MD, tint, name, int, el, td, fail, chip, draw, star, flag, liveCells, paintCells} = App.view, C = App.controller;
  const P = () => dash.params(), ok = (id) => { const s = dash.data(id); return s.status === 'ok' ? s.data : null; };
  const RATING = {strong_buy: ['強力買進', 'Strong buy'], buy: ['買進', 'Buy'], hold: ['持有', 'Hold'], underperform: ['減碼', 'Underperform'], sell: ['賣出', 'Sell'], strong_sell: ['強力賣出', 'Strong sell']};
  const rating = (k) => (RATING[k] ? L(...RATING[k]) : '—');
  const STANCE = {pos: ['偏多', 'Positive'], mid: ['中立', 'Neutral'], neg: ['偏空', 'Negative']};
  const ACTION = {up: ['調升', 'Upgraded'], down: ['調降', 'Downgraded'], init: ['新納入', 'Initiated'], main: ['維持', 'Maintained'], reit: ['重申', 'Reiterated']};
  const stance = (c) => el('span', {className: `sw-st ${c.stance}`, textContent: L(...STANCE[c.stance])});
  const action = (c) => (ACTION[c.action] ? L(...ACTION[c.action]) : '—');
  const moved = (c) => L(`${{up: '調升為', down: '調降為', init: '新納入，'}[c.action] || action(c)} ${c.grade}`, `${{up: 'upgraded to', down: 'downgraded to', init: 'initiated at', main: 'maintained at', reit: 'reiterated'}[c.action] || ''} ${c.grade}`);
  const usd = (v) => (v == null ? '—' : `$${px(v)}`);
  const street = () => new Map((ok('consensus') || []).map((r) => [`${r.market}|${r.symbol}`, r]));
  // 可點的列：data-go 給樣式用，data-key 讓來源面板找得到這一列
  const row = (key, go, ...cells) => { const tr = el('tr', {onclick: go}, ...cells); tr.dataset.key = key; if (go) tr.dataset.go = ''; return tr; };
  const nameCell = (r) => el('td', {className: 't'}, star(r), el('button', {type: 'button'}, name(r), el('span', {className: 'sw-code', textContent: r.symbol})), ' ', flag(r));

  // 表格資料還沒好：載入失敗時寫一列說明，載入中先留空
  const blocked = (tb, id, cols) => {
    const s = dash.data(id);
    if (s.status === 'ok') return false;
    tb.replaceChildren(...(s.status === 'error' ? [el('tr', {}, el('td', {className: 't', colSpan: cols, textContent: fail()}))] : []));
    return true;
  };

  // 距平均目標價，附上給目標價的分析師人數
  const upCell = (c) => (c?.up == null ? td('—') : el('td', {}, pct(c.up, 0), el('span', {className: 'sw-code', textContent: L(`${c.n} 人`, `n=${c.n}`)})));

  // ---------- 篩選選單 ----------
  const SETUPS = ['帶量突破', '拉回月線', '多頭續強', '低檔轉強', '無明確型態', '過熱', '空頭走勢'];
  function choices(id, param, all, list) {
    draw(id, (sel) => {
      const p = P(), rows = (ok('mine') || []).filter((r) => p.only === 'all' || r.candidate);
      const items = list(rows), now = p[param] || '';
      // 從權值占比圖點「其他族群」進來時，一次選了好幾個族群
      const many = now.includes('|') ? now.split('|') : null, text = (v) => (many && v === now ? L('其他族群', 'Other groups') : T(v));
      if (now && !items.some(([v]) => v === now)) items.unshift([now, many ? rows.filter((r) => many.includes(r[param] || '')).length : 0]);
      sel.replaceChildren(new Option(L(...all), ''), ...items.map(([v, n]) => new Option(L(`${text(v)}（${n}）`, `${text(v)} (${n})`), v)));
      sel.value = now;
      sel.onchange = () => C.filter({[param]: sel.value});
    });
  }
  const tally = (f) => (rows) => d3.rollups(rows.flatMap((r) => (r[f] || '').split('、').filter(Boolean)), (v) => v.length, (d) => d).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hant'));
  choices('fSector', 'sector', ['全部族群', 'All sectors'], tally('sector'));
  choices('fTheme', 'theme', ['全部題材', 'All themes'], tally('themes'));
  choices('fGroup', 'group', ['全部集團', 'All groups'], tally('group'));
  choices('fSetup', 'setup', ['全部型態', 'All setups'], (rows) => SETUPS.map((s) => [s, rows.filter((r) => r.setup === s).length]).filter((q) => q[1]));
  draw('stockPick', (sel) => {
    const rows = ok('mine') || [], cur = ok('pick')?.[0]?.symbol, opt = (r) => new Option(`${name(r)} ${r.symbol}`, r.symbol);
    const part = (label, list) => { const g = el('optgroup', {label}); g.append(...list.map(opt)); return g; };
    const hits = rows.filter((r) => r.candidate), rest = rows.filter((r) => !r.candidate).sort((a, b) => a.symbol.localeCompare(b.symbol));
    sel.replaceChildren(...(hits.length ? [part(L('波段候選', 'Candidates'), hits)] : []), part(L('其他個股', 'Other stocks'), rest));
    if (cur) sel.value = cur;
    sel.onchange = () => C.stock(sel.value);
  });

  // ---------- 總覽：候選股與法人最新動作 ----------
  draw('best', (tb) => {
    const s = dash.data('best'), by = street();
    if (s.status === 'error') return tb.replaceChildren(el('tr', {}, el('td', {className: 't', colSpan: 7, textContent: fail()})));
    if (s.status !== 'ok') return tb.replaceChildren();
    if (!s.data.length) return tb.replaceChildren(el('tr', {}, el('td', {className: 't sw-muted', colSpan: 7, textContent: L('目前沒有符合條件的個股。', 'No stock meets the rules right now.')})));
    tb.replaceChildren(...s.data.slice(0, 8).map((r) => {
      const c = by.get(`${r.market}|${r.symbol}`);
      return row(r.symbol, () => C.stock(r.symbol), nameCell(r), el('td', {className: 't'}, chip(r)), td(r.score), td(px(r.close)), td(pct(r.chg, 2), tint(r.chg)), td(c ? rating(c.key) || '—' : '—'), upCell(c));
    }));
  });
  draw('moves', (ul) => {
    const s = dash.data('moves');
    if (s.status === 'error') return ul.replaceChildren(el('li', {textContent: fail()}));
    if (s.status !== 'ok') return ul.replaceChildren();
    if (!s.data.length) return ul.replaceChildren(el('li', {className: 'sw-muted', textContent: P().market === 'crypto' ? L('加密貨幣沒有銀行評級。', 'Banks do not rate cryptocurrencies.') : P().market === 'tw' ? L('一年內沒有可列出的銀行評級。', 'No bank ratings in the past year.') : L('近 60 天沒有可列出的銀行評級。', 'No bank ratings in the past 60 days.')}));
    ul.replaceChildren(...s.data.slice(0, 7).map((c) => {
      const t = c.target == null ? '' : c.prior && c.prior !== c.target ? `${usd(c.prior)} → ${usd(c.target)}` : usd(c.target);
      return el('li', {}, el('button', {type: 'button', onclick: () => C.stock(c.symbol)},
        el('span', {className: 'w'}, el('b', {textContent: name(c)}), ` ${c.adr ? `${c.symbol}（ADR ${c.adr}）` : c.symbol}`), el('span', {className: 'r sw-muted', textContent: MD(day(c.date))}),
        el('span', {className: 'w sw-small'}, stance(c), ` ${firm(c.firm)}${L('　', ' ')}${moved(c)}`), el('span', {className: 'r sw-small', textContent: t})));
    }));
  });

  // ---------- 個股頁：候選名單 ----------
  draw('picks', (ol) => {
    const s = dash.data('best'), cur = ok('pick')?.[0]?.symbol;
    if (s.status === 'error') return ol.replaceChildren(el('li', {textContent: fail()}));
    if (s.status !== 'ok') return ol.replaceChildren();
    if (!s.data.length) return ol.replaceChildren(el('li', {className: 'sw-muted', textContent: L('目前沒有符合條件的個股，可用上方選單挑其他個股。', 'No candidates right now. Choose any stock from the menu above.')}));
    ol.replaceChildren(...s.data.slice(0, 12).map((r) => {
      const b = el('button', {type: 'button', onclick: () => C.stock(r.symbol)},
        el('b', {textContent: `${name(r)} ${r.symbol}`}), el('span', {className: 'r ' + tint(r.chg), textContent: pct(r.chg)}),
        el('span', {className: 'w sw-small sw-muted'}, flag(r), ' ', chip(r), ` ${T(r.sector)}`), el('span', {className: 'r sw-small sw-muted', textContent: L(`${r.score} 分`, `Score ${r.score}`)}));
      b.setAttribute('aria-pressed', String(r.symbol === cur));
      return el('li', {}, b);
    }));
  });
  draw('rules', (tb) => blocked(tb, 'rules', 2) || tb.replaceChildren(...ok('rules').map((r) => {
    return row(r.label, null, td(`${r.ok ? '✓' : '–'} ${T(r.label)}`, 't' + (r.ok ? '' : ' no')), td(r.max < 0 ? (r.ok ? `−${-r.max}` : '0') : `${r.got}`, r.ok ? '' : 'no'));
  })));

  // ---------- 個股頁：法人評級 ----------
  App.view.put('cKey', 'street', 'key', rating);
  App.view.put('cMean', 'street', 'mean', (v) => v.toFixed(1)); App.view.put('cN', 'street', 'n', int);
  App.view.put('cTarget', 'street', 'target', px); App.view.put('cUp', 'street', 'up', (v) => pct(v)); App.view.put('cAdr', 'street', 'adr', String);
  draw('streetState', () => {
    const p = P(), s = dash.data('street'), r = s.status === 'ok' ? s.data[0] : null, state = p.market === 'crypto' ? 'none' : s.status === 'error' ? (dash.data('ratings').status === 'error' ? 'error' : 'price') : s.status !== 'ok' ? 'wait' : r ? 'rated' : 'empty';
    App.view.each('[data-street]', (n) => { n.hidden = !n.dataset.street.split(' ').includes(state); });
    App.view.each('[data-adr]', (n) => { n.hidden = !(r && r.adr); });
    const unnamed = !!r && p.market === 'tw' && !r.adr;
    App.view.each('[data-calls]', (n) => { n.hidden = (n.dataset.calls === 'no') !== unnamed; });
  });
  // 評級分布：偏多用藍、偏空用橘，持有為中性灰
  const VOTES = [['strongBuy', '強力買進', 'Strong buy', 'color-mix(in oklab,var(--pos) 100%,var(--color-fg) 22%)'], ['buy', '買進', 'Buy', 'var(--pos)'], ['hold', '持有', 'Hold', 'var(--mid)'], ['sell', '減碼', 'Underperform', 'var(--neg)'], ['strongSell', '賣出', 'Sell', 'color-mix(in oklab,var(--neg) 100%,var(--color-fg) 22%)']];
  draw('votes', (box) => {
    const r = ok('street')?.[0];
    if (!r || !r.voters) return box.replaceChildren();
    const bar = el('div', {className: 'sw-votes'}), key = el('ul', {className: 'sw-votekey'});
    bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', VOTES.map(([k, zh, en]) => `${L(zh, en)} ${r[k] ?? 0}`).join(L('，', ', ')));
    for (const [k, zh, en, color] of VOTES) {
      if (r[k]) { const i = el('i'); i.style.flexGrow = r[k]; i.style.background = color; bar.append(i); }
      const dot = el('i'); dot.style.background = color;
      key.append(el('li', {}, dot, L(zh, en), el('b', {textContent: r[k] ?? 0})));
    }
    box.replaceChildren(bar, key);
  });
  draw('range', (box) => {
    const r = ok('street')?.[0];
    if (!r || r.target == null || r.low == null || r.high == null) return box.replaceChildren();
    const lo = Math.min(r.low, r.close), hi = Math.max(r.high, r.close), pad = (hi - lo) * 0.04 || 1, x = (v) => 100 * (v - lo + pad) / (hi - lo + 2 * pad);
    const track = el('div', {className: 'sw-range'}), span = el('i', {className: 'span'}), mid = el('i', {className: 'mean'}), now = el('i', {className: 'now'});
    span.style.left = `${x(r.low)}%`; span.style.width = `${x(r.high) - x(r.low)}%`; mid.style.left = `${x(r.target)}%`; now.style.left = `${x(r.close)}%`;
    track.append(span, mid, now); track.setAttribute('role', 'img');
    track.setAttribute('aria-label', L(`目標價最低 ${px(r.low)}、平均 ${px(r.target)}、最高 ${px(r.high)}，收盤 ${px(r.close)}`, `Targets: low ${px(r.low)}, average ${px(r.target)}, high ${px(r.high)}; close ${px(r.close)}`));
    const item = (c, a, v, p) => el('div', {}, el('dt', {}, el('i', {className: c}), a), el('dd', {textContent: px(v)}), el('dd', {textContent: p == null ? '' : pct(p, 0)}));
    box.replaceChildren(track, el('dl', {className: 'sw-levels'}, item('hi', L('最高目標價', 'Highest target'), r.high, r.highp), item('mean', L('平均目標價', 'Average target'), r.target, r.up), item('now', L('最新收盤', 'Last close'), r.close), item('lo', L('最低目標價', 'Lowest target'), r.low, r.lowp)));
  });
  draw('calls', (tb) => {
    const s = dash.data('calls'), adr = ok('street')?.[0]?.adr, us = P().market === 'us' || adr;
    if (s.status === 'error') return tb.replaceChildren(el('tr', {}, el('td', {className: 't', colSpan: 6, textContent: fail()})));
    if (s.status !== 'ok') return tb.replaceChildren();
    if (!s.data.length) return tb.replaceChildren(el('tr', {}, el('td', {className: 't sw-muted', colSpan: 6, textContent: L('一年內沒有這類機構的評級，可切換到「全部機構」。', 'No rating from these firms within a year. Try “All firms”.')})));
    tb.replaceChildren(...s.data.map((c) => {
      return row(c.firm, null, td(firm(c.firm), 't'), el('td', {className: 't'}, stance(c), ` ${c.grade}`), td(action(c), 't'), td(us ? usd(c.target) : px(c.target)), td(c.prior && c.prior !== c.target ? (us ? usd(c.prior) : px(c.prior)) : '—'), td(DAY(day(c.date))));
    }));
  });

  // ---------- 類股強弱 ----------
  const KEY = {sector: 'sector', themes: 'theme', group: 'group'};
  const barCell = (v, top) => {
    const w = Math.min(50, 50 * Math.abs(v) / top), bar = el('i');
    Object.assign(bar.style, {width: `${w}%`, left: v >= 0 ? '50%' : `${50 - w}%`, background: v >= 0 ? 'var(--up)' : 'var(--dn)'});
    return el('td', {}, el('div', {className: 'sw-bar'}, bar));
  };
  const reach = (rows) => 1.15 * d3.quantile(rows.map((r) => Math.abs(r.ret20)), 0.9) || 1; // 極端值的長條封頂，數字照實顯示
  draw('groups', (tb) => {
    if (blocked(tb, 'groups', 6)) return;
    const rows = ok('groups'), key = KEY[P().dim], top = reach(rows);
    tb.replaceChildren(...rows.map((r) => row(r.name, () => C.group(key, r.name), el('td', {className: 't'}, el('button', {type: 'button', textContent: T(r.name)})), barCell(r.ret20, top),
      td(pct(r.ret20), tint(r.ret20)), td(r.weight ? share(r.weight) : '—'), td(r.picks), td(r.n))));
  });
  draw('ends', (tb) => {
    if (blocked(tb, 'groups', 3)) return;
    const rows = ok('groups').filter((r) => r.n > 1), key = KEY[P().dim], top = reach(rows), n = Math.min(4, Math.floor(rows.length / 2)), list = [...rows.slice(0, n), ...rows.slice(rows.length - n)];
    if (!n) return tb.replaceChildren(el('tr', {}, el('td', {className: 't sw-muted', colSpan: 3, textContent: L('有兩檔以上的類股不到兩個，沒有強弱可比。', 'Fewer than two groups have two or more stocks, so there is nothing to compare.')})));
    tb.replaceChildren(...list.map((r, i) => { const tr = row(r.name, () => C.group(key, r.name), el('td', {className: 't'}, el('button', {type: 'button', textContent: T(r.name)})), barCell(r.ret20, top), td(pct(r.ret20), tint(r.ret20))); if (i === n) tr.className = 'cut'; return tr; }));
  });

  // ---------- 選股清單 ----------
  const RATED = {mean: 'mean', up: 'up'};
  draw('viewN', (n) => { const v = ok('view'); n.textContent = v ? int(v.length) : '—'; });
  draw('rows', (tb) => {
    const s = dash.data('view'), p = P(), tw = p.market === 'tw', coin = p.market === 'crypto', by = street();
    if (s.status === 'error') return tb.replaceChildren(el('tr', {}, el('td', {className: 't', colSpan: 17, textContent: fail()})));
    if (s.status !== 'ok') return tb.replaceChildren();
    if (!s.data.length) {
      // 找的股票在美股股票池裡，只是不屬於所選的指數
      const q = (p.q || '').trim().toLowerCase(), mine = new Set((ok('mine') || []).map((r) => r.symbol));
      const other = q && App.model.engine.indexOf(p) ? (ok('all') || []).find((r) => r.market === 'us' && !mine.has(r.symbol) && `${r.symbol} ${r.name}`.toLowerCase().includes(q)) : null;
      if (other) return tb.replaceChildren(el('tr', {}, el('td', {className: 't sw-muted', colSpan: 17, textContent: L(`${other.name}（${other.symbol}）不是所選指數的成分股。改選上方的「全部美股」再搜尋就找得到。`, `${other.name} (${other.symbol}) is not in the selected index. Choose “All US” above and search again.`)})));
    }
    if (!s.data.length) return tb.replaceChildren(el('tr', {}, el('td', {className: 't sw-muted', colSpan: 17, textContent: L('沒有符合條件的個股，也可能不在股票池內。可以清除篩選，或改看「全部個股」。', 'No stock matches, or it is outside the pool. Clear the filters or switch to “All stocks”.')})));
    let rows = s.data.map((r) => ({r, c: by.get(`${r.market}|${r.symbol}`)}));
    // 評級欄位的排序在這裡做，評級檔載入失敗時清單照常顯示
    if (RATED[p.sort]) { const k = RATED[p.sort], d = p.dir === 'asc' ? 1 : -1; rows = rows.sort((a, b) => (a.c?.[k] == null) - (b.c?.[k] == null) || d * ((a.c?.[k] ?? 0) - (b.c?.[k] ?? 0))); }
    tb.replaceChildren(...rows.map(({r, c}) => {
      return row(r.symbol, () => C.stock(r.symbol), nameCell(r), ...(coin ? liveCells(r) : []), td(r.score), el('td', {className: 't'}, chip(r)), td(px(r.close)), td(pct(r.chg, 2), tint(r.chg)), td(held(r)), td(T(r.sector), 't'),
        ...(tw ? [td(r.group ? App.i18n.list(r.group) : '—', 't')] : []), ...(coin ? [] : [td(c?.mean == null ? '—' : `${rating(c.key)} ${c.mean.toFixed(1)}`), upCell(c)]),
        td(pct(r.bias)), td(d3.format('.1f')(r.rsi)), td(r.volr == null ? '—' : r.volr.toFixed(2)), td(pct(r.ret20), tint(r.ret20)), td(pct(r.rs60), tint(r.rs60)), td(px(r.stop)), td(px(r.target)));
    }));
    if (coin) paintCells();
  });
  draw('tested', (tb) => blocked(tb, 'tested', 8) || tb.replaceChildren(...ok('tested').map((r) => row(r.hold, null, td(L(`${r.hold} 日`, `${r.hold} days`), 't'), td(pct(r.avg)), td(pct(r.pool)), td(pct(r.edge).replace('%', '')), td(`±${r.err.toFixed(1)}`), td(r.win == null ? '—' : `${r.win.toFixed(0)}%`), td(r.better == null ? '—' : `${r.better.toFixed(0)}%`), td(int(r.n))))));

})();
