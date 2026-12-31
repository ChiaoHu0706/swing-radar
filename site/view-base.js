// View｜共用：格式、小元件、繪製登記，以及畫面上的單一數值。只讀 Model，不改狀態。
(() => {
  const {T, L} = App.i18n, V = App.view;
  const COMMA = d3.format(',.2~f'), int = d3.format(',d');

  // ---------- 格式 ----------
  // 低價的幣要多留小數，顯示的價格和漲跌幅才對得起來
  const price = (v, market) => {
    if (v == null) return '—';
    const a = Math.abs(v), coin = a < 100 && market === 'crypto';
    return a >= 1000 ? d3.format(',.1~f')(v) : a >= 1 ? (coin ? d3.format(a < 10 ? '.4~f' : '.3~f')(v) : COMMA(v)) : d3.format('.4~r')(v);
  };
  const px = (v) => price(v, dash.params().market);
  const pct = (v, n = 1) => { if (v == null) return '—'; const s = Math.abs(v).toFixed(n); return `${+s === 0 ? '' : v > 0 ? '+' : '−'}${s}%`; };
  const share = (v) => (v == null ? '—' : `${v >= 10 ? v.toFixed(1) : v.toFixed(2)}%`);
  const held = (r) => (r.weight == null ? '—' : (r.board === 'tpex' ? L('上櫃 ', 'OTC ') : '') + share(r.weight));
  const day = (n) => new Date(Date.UTC(Math.floor(n / 1e4), Math.floor(n / 100) % 100 - 1, n % 100));
  const DAY = d3.utcFormat('%Y/%m/%d'), MD = d3.utcFormat('%m/%d');
  const tint = (v) => (v > 0 ? 'up' : v < 0 ? 'dn' : '');
  // 台股英文模式用公司英文名；沒有就用中文名
  const name = (r) => (App.i18n.lang === 'en' && r.en ? r.en : r.name);

  // ---------- 元件 ----------
  const each = (s, fn) => document.querySelectorAll('.sw ' + s).forEach(fn);
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const td = (text, c = '') => el('td', {className: c, textContent: text});
  const fail = () => L('這部分的資料沒有載入成功。', 'This part of the data did not load.');
  const chip = (r) => el('span', {className: 'sw-chip' + (r.candidate ? ' hit' : ''), textContent: T(r.setup)});
  const line = (label, value, color) => {
    const l = el('span');
    if (color) { const i = el('i'); i.style.background = color; l.append(i); }
    l.append(label);
    return el('div', {}, l, el('b', {textContent: value}));
  };

  // ---------- 繪製登記：切換語言時整批重畫 ----------
  const names = new Set();
  const draw = (id, fn) => { names.add(id); dash.draw(id, fn); };
  const redraw = () => names.forEach((id) => dash.draw(id));

  function put(id, src, field, fmt, color) {
    draw(id, (n) => {
      const s = dash.data(src), r = s.status === 'ok' ? s.data[0] : null;
      n.classList.toggle('dash-skeleton', s.status === 'loading');
      n.textContent = r && r[field] != null && r[field] !== '' ? fmt(r[field], r) : '—';
      if (color) { n.classList.toggle('up', !!r && r[field] > 0); n.classList.toggle('dn', !!r && r[field] < 0); }
    });
  }
  Object.assign(V, {price, px, pct, share, held, day, DAY, MD, tint, name, int, each, el, td, fail, chip, line, draw, redraw, put});

  // ---------- 市場列：三個市場的指數 ----------
  for (const m of ['tw', 'us', 'crypto']) {
    const at = (field, fmt, color) => draw(`${m}-${field}`, (n) => {
      const s = dash.data('regime'), r = s.status === 'ok' ? s.data.find((q) => q.market === m) : null;
      n.classList.toggle('dash-skeleton', s.status === 'loading');
      n.textContent = r ? fmt(r[field]) : '—';
      if (color) { n.classList.toggle('up', !!r && r[field] > 0); n.classList.toggle('dn', !!r && r[field] < 0); }
    });
    at('close', px); at('chg', (v) => pct(v, 2), true); at('date', (v) => MD(day(v)));
  }

  // ---------- 美股四大指數 ----------
  for (const k of ['dow', 'sp500', 'ndx', 'sox']) {
    const at = (field, fmt, color) => draw(`${k}-${field}`, (n) => {
      const s = dash.data('indexes'), of = (i) => (s.status === 'ok' ? s.data.find((q) => q.index === i) : null), r = of(k);
      const late = !!r && r.date < (of('sp500')?.date ?? 0); // 來源缺最新一天時改寫日期，不把前一天的漲跌當成今天的
      n.classList.toggle('dash-skeleton', s.status === 'loading');
      n.textContent = !r ? '—' : late && color ? MD(day(r.date)) : fmt(r[field]);
      if (color) { n.classList.toggle('up', !!r && !late && r[field] > 0); n.classList.toggle('dn', !!r && !late && r[field] < 0); }
    });
    at('close', px); at('chg', (v) => pct(v, 2), true);
  }

  // ---------- 單一數值 ----------
  put('total', 'now', 'total', int); put('picksN', 'now', 'picks', int);
  put('above20', 'now', 'above20', (v) => `${v.toFixed(0)}%`); put('above60', 'now', 'above60', (v) => `${v.toFixed(0)}%`);
  put('covered', 'now', 'covered', (v) => `${v.toFixed(0)}%`);
  put('pName', 'pick', 'name', (v, r) => name(r)); put('pCode', 'pick', 'symbol', String); put('pClose', 'pick', 'close', px); put('pChg', 'pick', 'chg', (v) => pct(v, 2), true); put('pDate', 'pick', 'date', (v) => DAY(day(v)));
  put('wLabel', 'pick', 'board', (v) => ({twse: L('占加權指數', 'TAIEX weight'), tpex: L('占上櫃市值', 'Share of OTC market cap'), sp500: L('占 S&P 500', 'S&P 500 weight'), dow: L('占道瓊工業', 'Dow weight'), ndx: L('占那斯達克 100', 'Nasdaq-100 weight'), sox: L('占費城半導體', 'PHLX Semiconductor weight'), other: L('非 S&P 500 成分', 'Not in S&P 500'), crypto: L('占總市值', 'Share of total market cap')})[v]);
  put('pWeight', 'pick', 'weight', share); put('pScore', 'pick', 'score', String); put('pSetup', 'pick', 'setup', T); put('pSector', 'pick', 'sector', T);
  put('pIndexes', 'pick', 'indexes', (v) => App.i18n.list(v)); put('pGroup', 'pick', 'group', (v) => App.i18n.list(v)); put('pThemes', 'pick', 'themes', (v) => App.i18n.list(v));
  for (const n of [5, 10, 20, 60, 120, 240]) put(`ma${n}`, 'pick', `ma${n}`, px);
  for (const f of ['target', 'hi20', 'lo20', 'stop']) put(f, 'pick', f, px);
  for (const f of ['targetp', 'hi20p', 'ma20p', 'lo20p', 'stopp']) put(f, 'pick', f, (v) => pct(v));
  put('edge', 'edge20', 'size', (v) => v.toFixed(1)); put('err', 'edge20', 'err', (v) => v.toFixed(1));

  // ---------- 由資料挑選的整句話 ----------
  const choose = (id, attr, pickOne) => draw(id, () => { const v = pickOne(); each(`[data-${attr}]`, (n) => { n.hidden = n.dataset[attr] !== v; }); });
  choose('mood', 'regime', () => { const s = dash.data('now'), r = s.status === 'ok' ? s.data[0] : null, w = dash.data('regime'), last = w.status === 'ok' ? w.data.find((q) => q.market === r?.market)?.date : 0; return !r || r.date < last ? '' : r.on20 && r.on60 ? 'up' : r.on20 || r.on60 ? 'mix' : 'down'; });
  choose('verdict', 'edge', () => { const s = dash.data('edge20'), g = s.status === 'ok' ? s.data[0] : null; return !g ? '' : g.edge > g.err ? 'good' : g.edge < -g.err ? 'bad' : 'flat'; });
})();
