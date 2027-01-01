// View｜每日覆盤：一覽表、情緒、籌碼、連動圖、族群、行事曆、消息與 prompt。只讀 Model，操作交給 App.controller。
(() => {
  const {T, L} = App.i18n, {pct, day, DAY, MD, tint, name, el, td, fail, line, draw} = App.view, C = App.controller, R = App.model.review;
  const ok = (id) => { const s = dash.data(id); return s.status === 'ok' ? s.data : null; };
  const fix = (v, n = 2) => (v == null ? '—' : v.toLocaleString('en-US', {minimumFractionDigits: n, maximumFractionDigits: n}).replace('-', '−')), sign = (v, n = 2, unit = '') => (v == null ? '—' : `${v > 0 ? '+' : ''}${fix(v, n)}${unit}`);
  const none = () => L('沒有資料', 'No data');
  const WEEK = [['日', 'Sun'], ['一', 'Mon'], ['二', 'Tue'], ['三', 'Wed'], ['四', 'Thu'], ['五', 'Fri'], ['六', 'Sat']];
  const when = (t) => R.taipei(t), wday = (t) => L(...WEEK[new Date(t + 288e5).getUTCDay()]);
  const MARKET = {crypto: ['加密貨幣', 'Crypto'], us: ['美股', 'US'], tw: ['台股', 'Taiwan'], macro: ['總經', 'Macro']};
  // 表格還沒有資料：失敗或缺少時寫一列說明
  const table = (id, src, cols, rows) => draw(id, (tb) => {
    const s = dash.data(src), say = (t) => tb.replaceChildren(el('tr', {}, el('td', {className: 't sw-muted', colSpan: cols, textContent: t})));
    if (s.status === 'loading') return tb.replaceChildren();
    if (s.status !== 'ok') return say(fail());
    if (!s.data.length) return say(none());
    tb.replaceChildren(...rows(s.data));
  });
  const row = (key, ...cells) => { const tr = el('tr', {}, ...cells); tr.dataset.key = key; return tr; };

  // ---------- 資料日期 ----------
  draw('rvDates', (n) => {
    const by = Object.fromEntries((ok('cross') || []).map((r) => [r.key, r])), d = (k) => (by[k] ? DAY(day(by[k].date)) : '—'), mood = ok('mood')?.[0];
    n.textContent = L(`台股 ${d('^TWII')}、美股 ${d('^GSPC')}、加密貨幣日線 ${d('BTC')} 收盤`, `Closes: Taiwan ${d('^TWII')}, US ${d('^GSPC')}, crypto ${d('BTC')}`)
      + (mood?.at ? (() => { const t = when(Date.parse(mood.at)); return L(`；加密貨幣的 24 小時數字取自台北時間 ${t.day} ${t.time}。`, `. 24-hour crypto figures as of ${t.day} ${t.time} Taipei time.`); })() : L('。', '.'));
  });

  // ---------- 今天的重點 ----------
  // 每個市場一行，全部是這一頁的數字依固定句型排出來的，不做判斷
  const places = (r) => (r.key === '^TNX' || r.key === 'TWD=X' ? 3 : 2), num = (t, v) => el('b', {className: tint(v), textContent: t});
  const move = (r, k = 'chg') => num(r.unit === '%' ? sign(r[k], 1, L(' 基點', ' bp')) : pct(r[k], 2), r[k]);
  const comma = (list) => list.flatMap((x, i) => (i ? [L('、', ', '), ...x] : x));
  draw('glance', (box) => {
    const s = dash.data('cross');
    if (s.status !== 'ok') return box.replaceChildren(...(s.status === 'error' ? [el('p', {className: 'sw-muted', textContent: fail()})] : []));
    const by = Object.fromEntries(s.data.map((r) => [r.key, r])), m = ok('mood')?.[0], flows = ok('flows') || [], f = flows.find((r) => r.total != null), x = flows.find((r) => r.futures != null), lead = ok('leaders') || [], cal = ok('calendar') || [], lost = R.futuresNote(ok('macro') || [], flows);
    const quote = (key, value) => { const r = by[key]; return r ? [[`${L(r.name, r.en)} `, ...(value ? [`${fix(r.close, places(r))}${r.unit} `] : []), move(r)]] : []; };
    const ends = (k) => { const up = lead.find((r) => r.market === k && r.side === 'up'), down = lead.filter((r) => r.market === k && r.side === 'down').at(-1); return up && down ? [[L('最強族群 ', 'Strongest group '), `${T(up.name)} `, num(pct(up.chg), up.chg), L('，最弱 ', ', weakest '), `${T(down.name)} `, num(pct(down.chg), down.chg)]] : []; };
    const yi = (zh, en, v) => (v == null ? [] : [[L(zh, `${en} `), num(L(`${v > 0 ? '買超' : v < 0 ? '賣超' : '持平'} ${fix(Math.abs(v), 1)} 億`, sign(v, 1)), v)]]);
    const late = (r, key) => (by[key] && r.date !== by[key].date ? L(`（${MD(day(r.date))}）`, ` (${MD(day(r.date))})`) : '');
    const at = (key) => { const r = by[key]; if (r?.ma20 == null || r.ma60 == null) return []; const a = r.close >= r.ma20, b = r.close >= r.ma60; return [[a === b ? L(`月線與季線都在${a ? '下方' : '上方'}`, `${a ? 'above' : 'below'} both its 20- and 60-day averages`) : L(`在${a ? '月' : '季'}線之上、${a ? '季' : '月'}線之下`, `above its ${a ? 20 : 60}-day but below its ${a ? 60 : 20}-day average`)]]; };
    const part = (...list) => list.filter((q) => q.length).map((q, i, all) => el('span', {}, ...comma(q), i < all.length - 1 ? L('。', '. ') : L('。', '.')));
    const soon = cal.filter((r) => r.when === 'soon'), key = [...soon.filter((r) => r.high), ...soon.filter((r) => !r.high && r.type === 'data'), ...soon.filter((r) => !r.high && r.type !== 'data')].slice(0, 4).sort((a, b) => a.at - b.at);
    const lines = [
      ['tw', part([...quote('^TWII', true), ...at('^TWII')], [...quote('otc')], f ? [...yi('外資', 'Foreign', f.foreign), ...yi('投信', 'trusts', f.trust), ...yi('自營商', 'dealers', f.dealer), ...(late(f, '^TWII') ? [[late(f, '^TWII')]] : [])] : [],
        x ? [[L(`外資期貨淨${x.futures >= 0 ? '多' : '空'}單 ${fix(Math.abs(x.futures), 0)} 口`, `Foreign futures net ${x.futures >= 0 ? 'long' : 'short'} ${fix(Math.abs(x.futures), 0)}`), ...(x.futuresChg == null ? [] : [L('，淨部位較前一日 ', ', net change '), num(sign(x.futuresChg, 0), x.futuresChg)])]] : lost ? [[L(`外資期貨：${lost.zh}`, lost.en)]] : [], ends('tw'))],
      ['us', part([...quote('^GSPC', true), ...at('^GSPC')], [...quote('^IXIC'), ...quote('^SOX'), ...quote('^DJI')], ends('us'))],
      ['crypto', part([...(['BTC', 'ETH'].flatMap((k) => { const r = by[k]; return !r ? [] : r.live == null ? quote(k, true) : [[`${L(r.name, r.en)} ${fix(r.live)} `, L('24 小時 ', '24h '), num(pct(r.live24, 2), r.live24)]]; }))], m?.fear == null ? [] : [[L('恐懼與貪婪指數 ', 'Fear and greed index '), el('b', {textContent: String(m.fear)}), m.fearWeek == null ? '' : L(`，一週前 ${m.fearWeek}`, `, ${m.fearWeek} a week ago`)]], m?.rateBtc == null ? [] : [[L('BTC 資金費率 ', 'BTC funding '), el('b', {textContent: pct(m.rateBtc, 4)})]])],
      ['macro', part([...quote('^TNX', true)], [...quote('DX-Y.NYB', true), ...quote('^VIX', true), ...quote('TWD=X', true)])],
    ].filter(([, list]) => list.length);
    box.replaceChildren(...lines.map(([k, list]) => el('div', {}, el('dt', {textContent: L(...MARKET[k])}), el('dd', {}, ...list))),
      el('div', {}, el('dt', {textContent: L('未來 48 小時', 'Next 48 hours')}), key.length ? el('dd', {}, el('ul', {}, ...key.map((r) => { const t = when(r.on ?? r.at); return el('li', {}, el('span', {className: 'sw-muted', textContent: `${t.day}${r.on == null ? ` ${t.time}` : r.us ? L('（美東）', ' (US)') : ''}`}), ` ${L(r.zh, r.en)}`); }), ...(soon.length > key.length ? [el('li', {}, el('button', {type: 'button', className: 'sw-link', textContent: L(`看全部 ${soon.length} 項`, `See all ${soon.length}`), onclick: () => C.goto('coming')}))] : []))) : el('dd', {className: 'sw-muted', textContent: ok('macro')?.some((r) => r.kind === 'event') ? L('沒有列入行事曆的事件。', 'Nothing on the calendar.') : none()})));
  });

  // ---------- 市場卡片 ----------
  // 小走勢圖：只看形狀，數值寫在旁邊，所以沒有座標軸
  const spark = (text, v) => {
    const a = JSON.parse(text || '[]'), W = 92, H = 28, svg = d3.create('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('aria-hidden', 'true'); if (a.length < 2) return svg.node();
    const x = d3.scaleLinear([0, a.length - 1], [2, W - 5]), y = d3.scaleLinear(d3.extent(a), [H - 4, 4]);
    svg.append('path').attr('d', d3.line((q, i) => x(i), (q) => y(q))(a)).style('fill', 'none').style('stroke', 'var(--color-fg-muted)').style('stroke-width', 1.5).style('stroke-linejoin', 'round');
    svg.append('circle').attr('cx', x(a.length - 1)).attr('cy', y(a.at(-1))).attr('r', 3).style('fill', v > 0 ? 'var(--up)' : v < 0 ? 'var(--dn)' : 'var(--color-fg-muted)');
    return svg.node();
  };
  draw('boards', (box) => {
    const s = dash.data('cross');
    if (s.status !== 'ok') return box.replaceChildren(...(s.status === 'error' ? [el('p', {className: 'sw-muted', textContent: fail()})] : []));
    // 台股與加密貨幣各兩項、美股與總經各四項，這樣排左右才會等高
    box.replaceChildren(...['tw', 'crypto', 'us', 'macro'].flatMap((m) => {
      const list = s.data.filter((r) => r.market === m), date = d3.max(list, (r) => r.date); if (!list.length) return [];
      return [el('section', {}, el('h3', {}, L(...MARKET[m]), el('span', {className: 'sw-code', textContent: `${MD(day(date))} ${L('收盤', 'close')}`})), el('ul', {}, ...list.map((r) => {
        const back = el('small', {}, ...(r.date !== date ? [`${MD(day(r.date))}　`] : []), `${spot(r)}　`, L('5 日 ', '5d '), move(r, 'chg5'), L('　20 日 ', '　20d '), move(r, 'chg20'));
        const li = el('li', {}, el('span', {className: 'n'}, el('b', {textContent: L(r.name, r.en)}), back, ...(r.live == null ? [] : [el('small', {}, L(`更新時 ${fix(r.live)}，24 小時 `, `At update ${fix(r.live)}, 24h `), num(pct(r.live24, 2), r.live24))])), spark(r.trend, r.chg), el('span', {className: 'v'}, el('b', {textContent: `${fix(r.close, places(r))}${r.unit}`}), move(r)));
        li.dataset.key = r.key; return li;
      })))];
    }));
  });

  // ---------- 均線與高低點 ----------
  const spot = (r) => (r.ma20 == null || r.ma60 == null ? '—' : r.close >= r.ma20 ? (r.close >= r.ma60 ? L('兩線之上', 'Above both') : L('只在月線之上', 'Above 20-day only')) : r.close >= r.ma60 ? L('只在季線之上', 'Above 60-day only') : L('兩線之下', 'Below both'));
  table('cross', 'cross', 7, (rows) => ['tw', 'us', 'crypto', 'macro'].flatMap((m) => {
    const list = rows.filter((r) => r.market === m); if (!list.length) return [];
    return [el('tr', {className: 'sw-part'}, Object.assign(el('th', {className: 't', colSpan: 7, textContent: L(...MARKET[m])}), {scope: 'rowgroup'})),
      ...list.map((r) => { const n = places(r); return row(r.key, el('td', {className: 't'}, el('b', {textContent: L(r.name, r.en)})), td(MD(day(r.date))), td(fix(r.close, n) + r.unit), td(fix(r.ma20, n)), td(fix(r.ma60, n)), td(fix(r.lo20, n)), td(fix(r.hi20, n))); })];
  }));

  // ---------- 加密貨幣情緒 ----------
  draw('fear', (box) => {
    const m = ok('mood')?.[0]; if (m?.fear == null) return box.replaceChildren();
    const at = (v, c) => { const i = el('i', {className: c}); i.style.left = `${v}%`; return i; }, bar = el('div', {className: 'bar'}, ...(m.fearWeek == null ? [] : [at(m.fearWeek, 'was')]), at(m.fear, 'now'));
    bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', L(`恐懼與貪婪指數 ${m.fear}，0 是極度恐懼，100 是極度貪婪`, `Fear and greed index ${m.fear}; 0 is extreme fear, 100 extreme greed`));
    box.replaceChildren(el('p', {}, L('恐懼與貪婪指數 ', 'Fear and greed index '), el('b', {textContent: String(m.fear)}), el('span', {className: 'sw-small sw-muted', textContent: L(`前一日 ${m.fearPrev ?? '—'}，一週前 ${m.fearWeek ?? '—'}（空心圓）`, `${m.fearPrev ?? '—'} a day ago, ${m.fearWeek ?? '—'} a week ago (hollow dot)`)})), bar, el('p', {className: 'ends'}, el('span', {textContent: L('0 極度恐懼', '0 extreme fear')}), el('span', {textContent: L('極度貪婪 100', 'extreme greed 100')})));
  });
  draw('mood2', (box) => {
    const s = dash.data('mood');
    if (s.status !== 'ok') return box.replaceChildren(...(s.status === 'error' ? [el('p', {className: 'sw-muted', textContent: fail()})] : []));
    const m = s.data[0], item = (label, value, note = '', c = '') => el('div', {}, el('dt', {textContent: label}), el('dd', {textContent: value}), el('dd', {className: c, textContent: note}));
    box.replaceChildren(
      ...(m.fear == null ? [item(L('恐懼與貪婪指數', 'Fear and greed index'), '—')] : []),
      item(L('總市值', 'Total market cap'), m.cap == null ? '—' : L(`${fix(m.cap / 1e12)} 兆美元`, `$${fix(m.cap / 1e12)}T`), m.capChg == null ? '' : L(`24 小時 ${pct(m.capChg, 2)}`, `24h ${pct(m.capChg, 2)}`), tint(m.capChg)),
      item(L('比特幣市占率 BTC.D', 'Bitcoin dominance'), m.btc == null ? '—' : `${fix(m.btc)}%`, m.btcMove == null ? L('變動從明天起累積', 'Change builds from tomorrow') : L(`自 ${MD(day(m.btcSince))} ${sign(m.btcMove)} 個百分點`, `${sign(m.btcMove)} points since ${MD(day(m.btcSince))}`)),
      item(L('以太幣市占率', 'Ethereum dominance'), m.eth == null ? '—' : `${fix(m.eth)}%`),
      item(L('BTC 資金費率', 'BTC funding rate'), m.rateBtc == null ? '—' : pct(m.rateBtc, 4), L('每 8 小時，三家交易所加權', 'per 8 hours, three exchanges')),
      item(L('ETH 資金費率', 'ETH funding rate'), m.rateEth == null ? '—' : pct(m.rateEth, 4), L('每 8 小時，三家交易所加權', 'per 8 hours, three exchanges')),
      item(L('BTC 未平倉合計', 'BTC open interest'), m.oi == null ? '—' : L(`${fix(m.oi / 1e8, 1)} 億美元`, `$${fix(m.oi / 1e9, 1)}B`), L('Binance、OKX、Bybit', 'Binance, OKX, Bybit')),
    );
  });

  // ---------- 台股籌碼 ----------
  table('flows', 'flows', 7, (rows) => rows.map((r) => row(r.date, td(MD(day(r.date)), 't'), ...['foreign', 'trust', 'dealer', 'total'].map((k) => td(sign(r[k], 1), tint(r[k]))), td(r.futures == null ? '—' : sign(r.futures, 0), tint(r.futures)), td(fix(r.turnover, 0)))));
  draw('flowNote', (n) => {
    const o = ok('flowsOtc')?.[0], f = ok('flows')?.[0], lost = R.futuresNote(ok('macro') || [], ok('flows') || []), bits = lost ? [L(`${lost.zh}。`, `${lost.en}.`)] : [], days = (ok('flows') || []).filter((r) => r.total != null), all = (k) => sign(d3.sum(days, (r) => r[k]), 1);
    if (days.length > 1) bits.push(L(`近 ${days.length} 日合計：外資 ${all('foreign')}、投信 ${all('trust')}、自營商 ${all('dealer')} 億元。`, `Over ${days.length} days: foreign ${all('foreign')}, trusts ${all('trust')}, dealers ${all('dealer')}.`));
    if (f?.futuresChg != null) bits.push(L(`外資台指期淨部位較前一日 ${sign(f.futuresChg, 0)} 口。`, `Foreign net futures changed by ${sign(f.futuresChg, 0)} contracts from the day before.`));
    if (f?.turnover20 != null) bits.push(L(`成交值 20 日均值 ${fix(f.turnover20, 0)} 億元。`, `20-day average turnover is ${fix(f.turnover20, 0)}.`));
    if (o) bits.push(L(`上櫃 ${MD(day(o.date))}：外資 ${sign(o.foreign, 1)}、投信 ${sign(o.trust, 1)}、自營商 ${sign(o.dealer, 1)} 億元。`, `OTC on ${MD(day(o.date))}: foreign ${sign(o.foreign, 1)}, trusts ${sign(o.trust, 1)}, dealers ${sign(o.dealer, 1)}.`));
    n.textContent = bits.join(L('', ' '));
  });

  // ---------- 三個市場走勢 ----------
  draw('together', (box) => {
    const s = dash.data('together');
    if (s.status === 'error') return void (box.textContent = fail());
    if (s.status !== 'ok') return box.replaceChildren();
    const rows = s.data; if (rows.length < 5) return void (box.textContent = none());
    const list = [['btc', L('比特幣', 'Bitcoin')], ['ndx', L('那斯達克', 'Nasdaq')], ['tw', L('加權指數', 'TAIEX')]].map(([k, t], i) => ({k, t, color: dash.colors[i]}));
    const W = box.clientWidth, H = W < 520 ? 260 : 320, MR = 96, ML = 34, MB = 26, IW = W - MR, last = rows.length - 1, f1 = d3.format('.1f');
    const x = d3.scaleLinear([0, last], [ML, IW - 4]), y = d3.scaleLinear(d3.extent(rows.flatMap((r) => [100, ...list.map((q) => r[q.k])])), [H - MB, 12]).nice(5);
    const svg = d3.create('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('tabindex', 0)
      .attr('aria-label', L(`近 ${last} 個交易日走勢，起點為 100：`, `Past ${last} sessions, start = 100: `) + list.map((q) => `${q.t} ${f1(rows[last][q.k])}`).join(L('、', ', ')));
    for (const t of y.ticks(5)) {
      svg.append('line').attr('x1', ML).attr('x2', IW).attr('y1', y(t)).attr('y2', y(t)).style('stroke', t === 100 ? 'var(--cds-chart-axis)' : 'var(--cds-chart-grid)');
      svg.append('text').attr('x', ML - 6).attr('y', y(t) + 4).attr('text-anchor', 'end').text(t);
    }
    const step = Math.ceil(rows.length / (W < 520 ? 4 : 7));
    rows.forEach((r, i) => { if (i === last || i % step === 0 && x(last) - x(i) > 60) svg.append('text').attr('x', x(i)).attr('y', H - 6).attr('text-anchor', i === 0 ? 'start' : i === last ? 'end' : 'middle').text(MD(day(r.date))); });
    for (const q of list) svg.append('path').attr('d', d3.line((r, i) => x(i), (r) => y(r[q.k]))(rows)).style('fill', 'none').style('stroke', q.color).style('stroke-width', 2).style('stroke-linejoin', 'round');
    // 線尾標名稱與數值，太近時往下錯開
    const ends = list.map((q) => ({...q, v: rows[last][q.k], at: y(rows[last][q.k])})).sort((a, b) => a.at - b.at);
    ends.forEach((q, i) => { if (i) q.at = Math.max(q.at, ends[i - 1].at + 16); });
    const over = ends[ends.length - 1].at - (H - MB); if (over > 0) ends.forEach((q) => { q.at -= over; });
    for (const q of ends) {
      svg.append('circle').attr('cx', x(last)).attr('cy', y(q.v)).attr('r', 4).style('fill', q.color).style('stroke', 'var(--color-bg)').style('stroke-width', 2);
      const t = svg.append('text').attr('x', IW + 6).attr('y', q.at + 4); t.append('tspan').text(q.t); t.append('tspan').attr('dx', 5).style('font-weight', 650).style('fill', 'var(--color-fg)').text(f1(q.v));
    }
    const cross = svg.append('g').style('visibility', 'hidden'), tip = el('div', {className: 'sw-tip'});
    cross.append('line').attr('y1', 8).attr('y2', H - MB).style('stroke', 'var(--cds-chart-axis)');
    const dots = list.map((q) => cross.append('circle').attr('r', 4).style('fill', q.color).style('stroke', 'var(--color-bg)').style('stroke-width', 2));
    let at = last;
    const move = (i) => {
      at = Math.max(0, Math.min(last, i));
      cross.style('visibility', 'visible').attr('transform', `translate(${x(at)},0)`); dots.forEach((c, k) => c.attr('cy', y(rows[at][list[k].k])));
      tip.replaceChildren(el('b', {textContent: DAY(day(rows[at].date))}), ...list.map((q) => line(q.t, `${f1(rows[at][q.k])}（${pct(rows[at][q.k] - 100)}）`, q.color)));
      const w = tip.offsetWidth; tip.style.left = `${x(at) + 14 + w < IW ? x(at) + 14 : Math.max(0, x(at) - 14 - w)}px`; tip.style.top = '8px'; tip.style.visibility = 'visible';
    };
    const hide = () => { cross.style('visibility', 'hidden'); tip.style.visibility = 'hidden'; };
    svg.append('rect').attr('x', ML).attr('width', Math.max(0, IW - ML)).attr('height', H - MB).style('fill', 'transparent').style('touch-action', 'pan-y')
      .on('pointermove pointerdown', (e) => move(Math.round(x.invert(d3.pointer(e)[0])))).on('pointerleave', hide);
    svg.on('keydown', (e) => { const k = {ArrowLeft: -1, ArrowRight: 1}[e.key]; if (k) { e.preventDefault(); move(at + k); } else if (e.key === 'Escape') hide(); }).on('blur', hide);
    box.replaceChildren(svg.node(), tip);
  });
  draw('togetherKey', (ul) => ul.replaceChildren(...[L('比特幣', 'Bitcoin'), L('那斯達克', 'Nasdaq'), L('加權指數', 'TAIEX')].map((t, i) => { const m = el('i'); m.style.background = dash.colors[i]; return el('li', {}, m, t); })));

  const PAIR = {'btc-ndx': ['比特幣與那斯達克', 'Bitcoin and Nasdaq'], 'ndx-tw': ['那斯達克與隔天的加權指數', 'Nasdaq and the next TAIEX day'], 'btc-tw': ['比特幣與隔天的加權指數', 'Bitcoin and the next TAIEX day']};
  const how = (v) => { const a = Math.abs(v), side = v >= 0 ? ['同向', 'together'] : ['反向', 'opposite']; return a >= 0.7 ? L(`高度${side[0]}`, `Strongly ${side[1]}`) : a >= 0.4 ? L(`中度${side[0]}`, `Moderately ${side[1]}`) : a >= 0.2 ? L(`略為${side[0]}`, `Slightly ${side[1]}`) : L('幾乎無關', 'Hardly related'); };
  draw('corr', (box) => {
    const s = dash.data('corr');
    if (s.status !== 'ok' || !s.data.length) return box.replaceChildren(...(s.status === 'loading' ? [] : [el('p', {className: 'sw-muted', textContent: s.status === 'ok' ? none() : fail()})]));
    box.replaceChildren(...s.data.map((r) => el('div', {}, el('dt', {textContent: L(...PAIR[r.pair])}), el('dd', {textContent: fix(r.v)}), el('dd', {textContent: r.v == null ? '' : how(r.v)}))));
  });

  // ---------- 族群與權值股 ----------
  draw('leaders', (box) => {
    const s = dash.data('leaders'), h = ok('heavy') || [];
    if (s.status !== 'ok') return box.replaceChildren(...(s.status === 'error' ? [el('p', {className: 'sw-muted', textContent: fail()})] : []));
    box.replaceChildren(...['crypto', 'us', 'tw'].map((m) => {
      const mine = s.data.filter((r) => r.market === m), big = h.filter((r) => r.market === m), date = mine.find((r) => r.date)?.date;
      const list = (side, label) => { const a = mine.filter((r) => r.side === side); return [el('h4', {textContent: label}), a.length ? el('ul', {}, ...a.map((r) => el('li', {}, el('span', {textContent: T(r.name)}), el('b', {className: tint(r.chg), textContent: pct(r.chg)})))) : el('p', {className: 'sw-small sw-muted', textContent: none()})]; };
      return el('section', {}, el('h3', {}, L(...MARKET[m]), el('span', {className: 'sw-code', textContent: m === 'crypto' ? L('24 小時', '24 hours') : date ? MD(day(date)) : ''})), ...list('up', L('相對強勢', 'Leading')), ...list('down', L('相對弱勢', 'Lagging')),
        el('h4', {textContent: L('權值股', 'Heavyweights')}), el('ul', {className: 'sw-heavy'}, ...big.map((r) => el('li', {}, el('button', {type: 'button', onclick: () => C.jump(m, r.symbol)}, el('span', {textContent: m === 'us' ? r.symbol : name(r)}), el('b', {className: tint(r.chg), textContent: pct(r.chg)}))))));
    }));
  });

  // ---------- 行事曆與消息 ----------
  const TYPE = {data: ['數據', 'Data'], earnings: ['財報', 'Results'], expiry: ['交割', 'Expiry'], holiday: ['休市', 'Holiday']};
  // 依日期分組，同一天的財報合成一行；已經過去的用淡色
  draw('calendar', (box) => {
    const s = dash.data('calendar');
    if (s.status !== 'ok' || !s.data.length) return box.replaceChildren(...(s.status === 'loading' ? [] : [el('p', {className: 'sw-muted', textContent: s.status === 'ok' ? none() : fail()})]));
    const on = (r) => r.on ?? r.at, now = when(Date.now()).day, next = when(Date.now() + 864e5).day, mark = (r) => el('span', {className: `sw-chip${r.high ? ' hit' : ''}`, textContent: L(...TYPE[r.type])});
    const event = (r) => { const out = el('li', {className: r.when === 'past' ? 'past' : ''}, el('span', {className: 'h', textContent: r.on == null ? when(r.at).time : r.us ? L('美東', 'US') : ''}), mark(r), el('span', {}, r.high ? el('b', {textContent: L(r.zh, r.en)}) : L(r.zh, r.en), ...(r.forecast || r.previous ? [el('small', {textContent: L(`預期 ${r.forecast || '—'}，前值 ${r.previous || '—'}`, `Forecast ${r.forecast || '—'}, previous ${r.previous || '—'}`)})] : []))); out.dataset.key = r.key; return out; };
    const reports = (list) => { const big = list.some((r) => r.high); return el('li', {className: list.every((r) => r.when === 'past') ? 'past' : ''}, el('span', {className: 'h'}), mark({type: 'earnings', high: big}), el('span', {}, ...list.flatMap((r, i) => [...(i ? [L('、', ', ')] : []), r.high ? el('b', {textContent: L(r.who, r.whoEn)}) : L(r.who, r.whoEn), ...(r.estimate ? [el('small', {className: 'in', textContent: L('（預估）', ' (est.)')})] : [])]))); };
    box.replaceChildren(...d3.groups(d3.sort(s.data, (r) => Math.floor((on(r) + 288e5) / 864e5)), (r) => when(on(r)).day).map(([d, list]) => { const e = list.filter((r) => r.type === 'earnings'), rest = list.filter((r) => r.type !== 'earnings');
      return el('section', {className: d === now ? 'today' : ''}, el('h3', {}, `${d}${L(`（${wday(on(list[0]))}）`, ` ${wday(on(list[0]))}`)}`, ...(d === now || d === next ? [el('span', {className: 'sw-code', textContent: d === now ? L('今天', 'today') : L('明天', 'tomorrow')})] : [])), el('ul', {}, ...rest.map(event), ...(e.length ? [reports(e)] : []))); }));
  });
  const FIRST = 5; // 先列最新的幾則，其餘收起來
  for (const topic of ['macro', 'trade']) draw(`news-${topic}`, (box) => {
    const s = dash.data('news'), rows = (ok('news') || []).filter((r) => r.topic === topic);
    if (s.status !== 'ok' || !rows.length) return box.replaceChildren(...(s.status === 'loading' ? [] : [el('p', {className: 'sw-muted', textContent: s.status === 'ok' ? none() : fail()})]));
    const item = (r) => { const t = when(r.at); return el('li', {}, r.url ? el('a', {href: r.url, target: '_blank', rel: 'noopener noreferrer', textContent: r.title, lang: r.source === 'Federal Reserve' ? 'en-US' : 'zh-TW'}) : el('span', {textContent: r.title}), el('span', {className: 'sw-small sw-muted', textContent: `${r.source}　${t.day} ${t.time}`})); };
    const open = box.querySelector('details')?.open, more = rows.length - FIRST;
    box.replaceChildren(el('ul', {className: 'sw-news'}, ...rows.slice(0, FIRST).map(item)), ...(more > 0 ? [el('details', {className: 'sw-more', open: !!open}, el('summary', {textContent: L(`看另外 ${more} 則`, `Show ${more} more`)}), el('ul', {className: 'sw-news'}, ...rows.slice(FIRST).map(item)))] : []));
  });

  // ---------- prompt ----------
  // 行事曆依現在的時間重算，頁面開著幾小時也不會把過去的事件寫成即將發生
  const NEED = ['cross', 'mood', 'flows', 'flowsOtc', 'leaders', 'heavy', 'news', 'corr'];
  App.view.review = {slot: 'morning', etf: '', liq: ''}; // 由 Controller 依使用者的選擇更新
  App.view.composePrompt = (form) => {
    const d = Object.fromEntries(NEED.map((id) => [id, ok(id) || []])), macro = ok('macro'), all = ok('all');
    if (!d.cross.length) return '';
    return R.brief(form, {...d, calendar: macro && all ? R.calendar(macro, all, Date.now()) : [], known: macro && R.known(macro), futuresNote: macro && R.futuresNote(macro, d.flows), newest: all && R.newest(all)});
  };
  draw('prompt', (area) => { const text = App.view.composePrompt(App.view.review); if (area.value !== text) area.value = text; });
  draw('promptSize', (n) => { const len = App.view.composePrompt(App.view.review).length; n.textContent = len ? L(`共 ${d3.format(',')(len)} 字`, `${d3.format(',')(len)} characters`) : L('資料還沒載入', 'Data not loaded yet'); });
})();
