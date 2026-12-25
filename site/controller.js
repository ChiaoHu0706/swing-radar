// Controller｜分頁、市場、篩選、語言與列印。收使用者的操作、改狀態（dash.setParams），畫面由 View 自己重畫。
(() => {
  const {each, redraw} = App.view, C = App.controller, P = () => dash.params();
  const TABS = ['overview', 'screener', 'stock', 'sectors', 'method'];
  const CLEAR = {sector: '', theme: '', group: '', setup: '', q: ''};
  const roots = () => document.querySelectorAll('.sw');
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
  let tab = 'overview';

  // ---------- 分頁 ----------
  const open = (next) => {
    tab = TABS.includes(next) ? next : 'overview';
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
    open(next); dash.setLink(tab);
    if (moved) roots().forEach((n) => { if (n.getBoundingClientRect().top < 0) n.scrollIntoView({block: 'start'}); });
  };
  each('[data-tab]', (b) => b.addEventListener('click', () => C.go(b.dataset.tab)));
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
  C.filter = (change) => dash.setParams(change);
  C.group = (key, value) => { wipe(); dash.setParams({...CLEAR, only: 'all', [key]: value}); C.go('screener'); };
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
  });

  // ---------- 語言 ----------
  const LABELS = {market: ['市場', 'Market'], index: ['美股指數', 'US index'], nav: ['主選單', 'Main menu'], lang: ['語言', 'Language'], range: ['期間', 'Period'], sub: ['副圖指標', 'Lower chart'], ma: ['均線', 'Moving averages'], dim: ['分類方式', 'Group by'], pool: ['範圍', 'Scope'], firms: ['評級機構', 'Firms'], strength: ['類股強弱', 'Group strength'], list: ['選股清單', 'Stock list'], sector: ['族群', 'Sector'], theme: ['題材', 'Theme'], group: ['集團', 'Corporate group'], setup: ['型態', 'Setup'], stock: ['選擇個股', 'Choose a stock'], calls: ['各機構評級', 'Ratings by firm']};
  const speak = () => {
    const en = App.i18n.lang === 'en';
    roots().forEach((r) => r.classList.toggle('en', en));
    each('[data-lang]', (b) => b.setAttribute('aria-pressed', String(b.dataset.lang === App.i18n.lang)));
    each('[data-aria]', (n) => { const t = LABELS[n.dataset.aria]; if (t) n.setAttribute('aria-label', t[en ? 1 : 0]); });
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
