// 執行層：提供 site/ 各檔要用的 dash.*（參數、資料、計算、重畫）。
// 在 Claude 上這些由儀表板自己提供；Firebase 版和本機預覽用這一份，所以 site/ 不必為了換地方而改。
window.createDash = (root, start) => {
  const source = {}, calcs = {}, memo = new Map(), draws = {}, subs = [], errors = [], reading = [];
  let params = {...start}, ready = false;
  const note = (what, e) => { errors.push(`${what}: ${e && e.stack || e}`); console.error(what, e); };

  // 每個計算記下自己（或它用到的計算）有沒有讀參數；改篩選時只重算讀過參數的
  const usesParams = () => { if (reading.length) reading[reading.length - 1].params = true; };
  const data = (id) => {
    if (source[id]) return source[id];
    if (!calcs[id]) throw Error('no source ' + id);
    if (!memo.has(id)) {
      const entry = {params: false, value: {status: 'error', data: null}};
      reading.push(entry);
      try {
        const ins = calcs[id].inputs.map(data), bad = ins.find((i) => i.status !== 'ok');
        entry.value = bad ? {status: bad.status, data: null} : {status: 'ok', data: calcs[id].fn(...ins.map((i) => i.data))};
      } catch (e) { note(id, e); } finally { reading.pop(); }
      memo.set(id, entry);
    }
    if (memo.get(id).params) usesParams();
    return memo.get(id).value;
  };

  const paint = (name) => root.querySelectorAll(`[data-draw="${name}"]`).forEach((n) => {
    if (n.closest('[hidden]')) return;
    try { draws[name](n); } catch (e) { note(name, e); }
  });
  const run = () => {
    if (!ready) return;
    for (const f of subs) try { f(); } catch (e) { note('onData', e); }
    Object.keys(draws).forEach(paint);
  };

  // 被隱藏的區塊不畫，等 hidden 拿掉時再畫；寬度改變時圖要重畫
  new MutationObserver((list) => { if (list.some((m) => m.oldValue !== null && !m.target.hidden)) run(); })
    .observe(root, {attributes: true, attributeFilter: ['hidden'], attributeOldValue: true, subtree: true});
  let width = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; run(); } });

  return {
    colors: ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'],
    errors,
    params: () => { usesParams(); return {...params}; },
    setParams: (change) => { params = {...params, ...change}; for (const [id, e] of memo) if (e.params) memo.delete(id); run(); },
    calc: (id, c) => { calcs[id] = c; },
    data,
    draw: (name, fn) => { if (fn) draws[name] = fn; if (ready && draws[name]) paint(name); },
    onData: (f) => { subs.push(f); try { f(); } catch (e) { note('onData', e); } },
    setLink: (tab) => { history.replaceState(null, '', tab === 'overview' ? location.pathname + location.search : '#' + tab); },
    // 以下只給外殼用。rows 是資料檔的列；陣列轉成文字，和儀表板交給頁面的形式相同
    feed: (id, rows) => {
      source[id] = rows ? {status: 'ok', data: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Array.isArray(v) ? JSON.stringify(v) : v])))} : {status: 'error', data: null};
      memo.clear();
    },
    start: () => { ready = true; run(); },
  };
};

// 把 site/index.html 放進 root，再依序載入它列出的程式
window.mountPage = async (root, html, base = '') => {
  const files = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  root.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<(?:meta|link)\b[^>]*>/g, '');
  for (const file of files) await new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = base + file; s.onload = ok; s.onerror = () => no(Error('missing ' + file));
    document.body.append(s);
  });
};
