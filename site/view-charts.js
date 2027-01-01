// View｜圖表：權值占比地圖與 K 線圖
(() => {
  const {T, L} = App.i18n, {px, pct, share, day, DAY, name, el, fail, draw, line} = App.view, C = App.controller, E = App.model.engine;
  const P = () => dash.params(), P1 = d3.format('.1f');
  const unit = (m) => ({tw: L('張', 'lots of 1,000'), us: L('股', 'shares'), crypto: L('千 USDT', 'thousand USDT')})[m];

  // ---------- 權值占比地圖 ----------
  // 外層是族群、裡層是個股，面積都是權重。漲跌分成七級，每級的界線依市場平常的波動決定
  const STEPS = {tw: [1, 3], us: [1, 2], crypto: [3, 8]}, HEAD = 22, PAD = 8, TILE = 2300, GROUP = 7600;
  const heat = (chg, m) => { const [a, b] = STEPS[m], v = Math.abs(chg); return !(v >= 0.05) ? 'z' : (chg > 0 ? 'u' : 'd') + (v >= b ? 3 : v >= a ? 2 : 1); };
  const members = () => { const s = dash.data('mine'); return s.status === 'ok' ? s.data.filter((r) => r.board !== 'tpex' && r.weight > 0) : null; };
  const total = (list) => d3.sum(list, (r) => r.weight), heavy = (list) => d3.sort(list, (r) => -r.weight);

  draw('mapNote', (n) => {
    const rows = members(); if (!rows?.length) return n.replaceChildren();
    const all = total(rows), five = total(heavy(rows).slice(0, 5)), up = rows.filter((r) => r.chg > 0).length, dn = rows.filter((r) => r.chg < 0).length;
    n.replaceChildren(L('前 5 大占 ', 'Top 5: '), el('b', {textContent: share(five)}), L('　上漲 ', '  Up: '), el('b', {className: 'up', textContent: up}), L(' 檔　下跌 ', '  Down: '), el('b', {className: 'dn', textContent: dn}), L(' 檔', ''),
      ...(all < 99.8 ? [L(`　圖上的 ${rows.length} 檔合計 ${share(all)}，其餘是清單外的，沒有畫出來。`, `  The ${rows.length} names shown add up to ${share(all)}; the rest are not listed here.`)] : []));
  });
  draw('mapKey', (n) => {
    const [a, b] = STEPS[P().market], end = (zh, en) => el('em', {textContent: L(zh, en)});
    n.replaceChildren(end('跌', 'Down'), ...[['d3', `−${b}%`], ['d2', `−${a}%`], ['d1'], ['z', '0'], ['u1', `+${a}%`], ['u2', `+${b}%`], ['u3']].map(([c, text]) => el('i', {className: c}, ...(text ? [el('span', {textContent: text})] : []))), end('漲', 'Up'));
    n.setAttribute('aria-label', L(`顏色是當日漲跌，界線在正負 ${a}% 與 ${b}%`, `Color is the day’s change, with steps at ±${a}% and ±${b}%`));
  });

  draw('map', (box) => {
    const s = dash.data('mine'), p = P(), rows = members();
    if (s.status === 'error') return void (box.textContent = fail());
    if (!rows?.length) return box.replaceChildren();
    const W = box.clientWidth - PAD * 2, H = box.clientHeight - PAD * 2, per = W * H / total(rows);
    // 放不下字的個股合成一塊，放不下標題的族群合成「其他族群」
    const sets = d3.groups(rows, (r) => r.sector || '').map(([key, list]) => ({key, list})), roomy = (g) => g.key && total(g.list) * per >= GROUP;
    const tail = sets.filter((g) => !roomy(g)), shown = tail.length > 1 ? [...sets.filter(roomy), {other: true, list: tail.flatMap((g) => g.list)}] : sets;
    const pen = document.createElement('canvas').getContext('2d'); pen.font = `650 100px ${getComputedStyle(box).fontFamily}`;
    const wide = (text, size) => pen.measureText(text).width * size / 100;
    // 方塊裡的字：名稱放不下就拆成兩行，再放不下改用代號，太扁的寫成一行。名稱和漲跌都要放得下，否則回傳 null（last 是最後一次，至少寫名稱）
    const words = (r, w, h, last) => {
      const room = w - 6, big = Math.max(13, Math.min(34, Math.sqrt(w * h) / 7)), full = r.more ? '' : name(r), cut = Math.ceil(full.length / 2);
      const names = r.more ? [[L(`另外 ${r.more.length} 檔`, `${r.more.length} more`)], [`+${r.more.length}`]] : p.market !== 'tw' ? [[r.symbol]] : [[full], ...(/^[\u4e00-\u9fff]{4,}$/.test(full) ? [[full.slice(0, cut), full.slice(cut)]] : []), [r.symbol]];
      for (const text of names) {
        const size = Math.min(big, room / Math.max(...text.map((q) => wide(q, 1)))), sub = Math.max(11.5, Math.min(18, size * 0.62));
        const out = [['b', text.join('\n'), size]]; let left = h - 6 - size * 1.3 * text.length;
        const put = (tag, q) => { if (left < sub * 1.3 || wide(q, sub) > room) return false; left -= sub * 1.3; return out.push([tag, q, sub]); };
        if (size < 11.5 || left < 0) continue;
        if (r.more) { put('small', share(r.weight)); return out; }
        if (!put('span', pct(r.chg))) continue;
        if (h > 74) put('small', L(`占 ${share(r.weight)}`, `Wt ${share(r.weight)}`));
        return out;
      }
      const flat = names.map((text) => `${text.join('')} ${r.more ? share(r.weight) : pct(r.chg)}`).find((q) => wide(q, 11.5) <= room), one = names.at(-1)[0];
      if (flat && h >= 17) return [['b', flat, Math.min(13, room / wide(flat, 1))]];
      return last && h >= 17 && wide(one, 11.5) <= room ? [['b', one, 11.5]] : null;
    };
    // 同一族群先試幾種排法，每一塊都寫得下字就用；都不行才用原本的，再由下面併掉最小的。
    // 字是橫的，所以多試幾種偏寬的方塊（把高度放大 k 倍排好再縮回來）；一檔獨大時，上下疊能避免細長的直條
    const fits = (n) => n.children.every((q) => words(q.data, q.x1 - q.x0, q.y1 - q.y0));
    const wider = (k) => (n, x0, y0, x1, y1) => { d3.treemapSquarify(n, x0, y0, x1, y0 + (y1 - y0) * k); for (const q of n.children) { q.y0 = y0 + (q.y0 - y0) / k; q.y1 = y0 + (q.y1 - y0) / k; } };
    const ways = [...[1, 1.4, 1.8, 2.4, 3.2].map(wider), d3.treemapSlice];
    const tile = (n, ...at) => { if (!n.depth || !ways.some((way) => { way(n, ...at); return fits(n); })) ways[0](n, ...at); };
    const least = W < 520 ? TILE * 0.65 : TILE;
    // 先依面積決定每個族群畫幾檔；排好之後還有放不下字的，就從那個族群最小的開始併掉，再排一次
    const keep = new Map(shown.map((g) => { const n = g.list.filter((r) => r.weight * per >= least).length; return [g, g.list.length - n === 1 ? n + 1 : n]; }));
    const fold = (g) => { const all = heavy(g.list), n = keep.get(g), more = all.slice(n); return more.length ? [...all.slice(0, n), {more, weight: total(more)}] : all; };
    const arrange = () => d3.treemap().tile(tile).size([W, H]).paddingInner((n) => (n.depth ? 2 : 6)).paddingTop((n) => (n.depth === 1 ? HEAD : 0)).round(true)(
      d3.hierarchy({kids: shown.map((g) => ({...g, from: g, kids: fold(g)}))}, (d) => d.kids).sum((d) => (d.kids ? 0 : d.weight))
        .sort((a, b) => !!(a.data.other || a.data.more) - !!(b.data.other || b.data.more) || b.value - a.value));
    let root = arrange();
    for (let i = 0; i < 40; i++) {
      const tight = root.children.filter((g) => keep.get(g.data.from) > 1 && g.children.some((n) => !n.data.more && !words(n.data, n.x1 - n.x0, n.y1 - n.y0)));
      if (!tight.length) break;
      for (const g of tight) keep.set(g.data.from, keep.get(g.data.from) - 1);
      root = arrange();
    }

    const place = (n, b) => { Object.assign(b.style, {left: `${PAD + n.x0}px`, top: `${PAD + n.y0}px`, width: `${n.x1 - n.x0}px`}); return b; };
    const tip = el('div', {className: 'sw-tip'});
    const hover = (b, n, make) => {
      b.onpointerenter = () => {
        tip.replaceChildren(...make());
        const w = tip.offsetWidth, h = tip.offsetHeight, x = PAD + (n.x0 + n.x1) / 2 - w / 2, below = PAD + n.y1 + 6;
        tip.style.left = `${Math.max(4, Math.min(box.clientWidth - w - 4, x))}px`; tip.style.top = `${below + h < box.clientHeight ? below : Math.max(4, PAD + n.y0 - h - 6)}px`; tip.style.visibility = 'visible';
      };
      b.onpointerleave = () => { tip.style.visibility = 'hidden'; };
    };

    // 族群名稱和「另外幾檔」都會到波段選股，篩選好這一類並依權值排序。「其他族群」是好幾個族群一起篩選
    const title = (g) => (g.other ? L('其他族群', 'Other groups') : g.key ? T(g.key) : L('未分類', 'Unclassified'));
    const list = (g) => C.group('sector', g.other ? tail.map((q) => q.key).join('|') : g.key, {sort: 'weight', dir: 'desc'});
    const heads = root.children.map((n) => {
      const g = n.data, w = n.x1 - n.x0, label = title(g), sum = share(Math.min(100, n.value));
      const b = place(n, el('button', {type: 'button', className: 'head', onclick: () => list(g)}, el('span', {textContent: label})));
      if (wide(label, 13) + wide(sum, 13) + 18 < w) b.append(el('small', {textContent: sum}));
      b.style.height = `${HEAD}px`; b.setAttribute('aria-label', `${label} ${sum}`); b.title = L(`到波段選股看${label}的個股`, `List ${label} in the screener`);
      return b;
    });
    const tiles = root.leaves().map((n) => {
      const r = n.data, g = n.parent.data, w = n.x1 - n.x0, h = n.y1 - n.y0;
      if (w < 3 || h < 3) return null;
      const b = place(n, el('button', {type: 'button', tabIndex: -1, className: r.more ? 'more' : heat(r.chg, p.market), onclick: () => (r.more ? list(g) : C.stock(r.symbol))}));
      b.style.height = `${h}px`;
      for (const [tag, text, size] of words(r, w, h, true) || []) { const q = el(tag, {textContent: text}); q.style.fontSize = `${size}px`; b.append(q); }
      b.setAttribute('aria-label', r.more ? `${title(g)} ${L(`另外 ${r.more.length} 檔`, `${r.more.length} more`)} ${share(r.weight)}` : `${name(r)} ${r.symbol} ${share(r.weight)} ${pct(r.chg)}`);
      hover(b, n, () => (r.more
        ? [el('b', {textContent: L(`另外 ${r.more.length} 檔，合計 ${share(r.weight)}`, `${r.more.length} more, ${share(r.weight)} in total`)}), ...r.more.slice(0, 6).map((q) => line(p.market === 'crypto' ? q.symbol : name(q), `${share(q.weight)}　${pct(q.chg)}`)), el('small', {textContent: L(`點一下，到波段選股看${title(g)}的全部個股`, `Select to list all of ${title(g)} in the screener`)})]
        : [el('b', {textContent: `${name(r)} ${r.symbol}`}), line(L('權值占比', 'Weight'), share(r.weight)), line(L('漲跌', 'Change'), pct(r.chg, 2)), line(L('族群', 'Sector'), r.sector ? T(r.sector) : '—'), line(L('分數', 'Score'), L(`${r.score}，${r.setup}`, `${r.score}, ${T(r.setup)}`))]));
      return b;
    });
    box.replaceChildren(...heads, ...tiles.filter(Boolean), tip);
  });
  // ---------- K 線圖 ----------
  draw('chart', (box) => {
    const p = P(), set = dash.data(p.market), pk = dash.data('pick');
    if (set.status === 'error' || pk.status === 'error') return void (box.textContent = fail());
    if (set.status !== 'ok' || pk.status !== 'ok' || !pk.data.length) return box.replaceChildren();
    const me = pk.data[0], raw = set.data.find((r) => r.symbol === me.symbol);
    if (!raw) return box.replaceChildren();
    const [row] = E.open([raw]);
    // 股票一年約 240 個交易日；加密貨幣每天都有日線，換成日曆天數
    const bars = p.market === 'crypto' ? {60: 90, 120: 180, 240: 365}[p.range] || 180 : p.range || 120;
    const x = E.ind(row), N = row.c.length, from = Math.max(0, N - bars), n = N - from, idx = d3.range(from, N);
    const W = box.clientWidth, small = W < 520, PH = small ? 250 : 330, VH = 58, SH = 92, GAP = 24, H = PH + VH + SH + GAP * 2 + 30;
    const lines = [...App.view.averages].sort((a, b) => a - b).map((k) => ({k, a: x.ma[k], color: `var(--ma${k})`}));
    const levels = me.candidate ? [[L('目標參考', 'Target ref.'), me.target], [L('停損參考', 'Stop ref.'), me.stop]] : [];
    let lo = d3.min(idx, (i) => row.l[i]), hi = d3.max(idx, (i) => row.h[i]);
    for (const {a} of lines) for (const i of idx) if (a[i] != null) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]); }
    for (const [, v] of levels) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const y = d3.scaleLinear([lo, hi], [PH - 4, 12]).nice(5), ticks = y.ticks(5);
    const MR = Math.max(44, 7.2 * d3.max([...ticks, ...levels.map((q) => q[1])], (t) => px(t).length) + 12), IW = W - MR, step = IW / n, X = (i) => (i - from + 0.5) * step, bw = Math.max(1, Math.min(12, step * 0.66));
    const svg = d3.create('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('tabindex', 0)
      .attr('aria-label', L(`${row.name} 日 K 線，收盤 ${px(me.close)}，月線 ${px(me.ma20)}，季線 ${px(me.ma60)}，型態${me.setup}`, `${name(me)} daily candles: close ${px(me.close)}, 20-day average ${px(me.ma20)}, 60-day average ${px(me.ma60)}, setup ${T(me.setup)}`));
    const grid = (yy) => svg.append('line').attr('x2', IW).attr('y1', yy).attr('y2', yy).style('stroke', 'var(--cds-chart-grid)');
    const label = (yy, t) => svg.append('text').attr('x', IW + 6).attr('y', yy + 4).text(t);
    for (const t of ticks) { grid(y(t)); if (!levels.some(([, v]) => Math.abs(y(v) - y(t)) < 13)) label(y(t), px(t)); }

    // 月份刻度
    let last = -99;
    const V0 = PH + GAP, S0 = V0 + VH + GAP, B = S0 + SH;
    idx.forEach((i) => {
      if (i === from || Math.floor(row.d[i] / 100) === Math.floor(row.d[i - 1] / 100) || X(i) - last < 46 || X(i) > IW - 18) return;
      last = X(i);
      const d = day(row.d[i]), m = d.getUTCMonth() + 1;
      svg.append('text').attr('x', X(i)).attr('y', B + 20).attr('text-anchor', 'middle').text(m === 1 ? d.getUTCFullYear() : L(`${m} 月`, d3.utcFormat('%b')(d)));
    });

    // K 棒：收盤高於開盤為漲色
    const draw = { up: ['', ''], dn: ['', ''] }, vol = {up: '', dn: ''}, vy = d3.scaleLinear([0, d3.max(idx, (i) => row.v[i]) || 1], [V0 + VH, V0 + 14]);
    for (const i of idx) {
      const s = row.c[i] >= row.o[i] ? 'up' : 'dn', a = y(Math.max(row.o[i], row.c[i])), b = y(Math.min(row.o[i], row.c[i])), l = X(i) - bw / 2;
      draw[s][0] += `M${X(i).toFixed(1)},${y(row.h[i]).toFixed(1)}V${y(row.l[i]).toFixed(1)}`;
      draw[s][1] += `M${l.toFixed(1)},${a.toFixed(1)}h${bw.toFixed(1)}v${Math.max(1, b - a).toFixed(1)}h${-bw.toFixed(1)}z`;
      vol[s] += `M${l.toFixed(1)},${vy(row.v[i]).toFixed(1)}h${bw.toFixed(1)}V${V0 + VH}h${-bw.toFixed(1)}z`;
    }
    for (const s of ['up', 'dn']) {
      svg.append('path').attr('d', draw[s][0]).style('stroke', `var(--${s})`);
      svg.append('path').attr('d', draw[s][1]).style('fill', `var(--${s})`);
      svg.append('path').attr('d', vol[s]).style('fill', `var(--${s})`).style('opacity', 0.55);
    }
    svg.append('line').attr('x2', IW).attr('y1', V0 + VH).attr('y2', V0 + VH).style('stroke', 'var(--cds-chart-axis)');
    svg.append('text').attr('y', V0 + 4).text(L(`成交量（${unit(p.market)}）`, `Volume (${unit(p.market)})`));
    const path = (a, yy) => d3.line().defined((i) => a[i] != null).x(X).y((i) => yy(a[i]))(idx);
    const stroke = (a, yy, color, w = 1.8) => svg.append('path').attr('d', path(a, yy)).style('fill', 'none').style('stroke', color).style('stroke-width', w).style('stroke-linejoin', 'round');
    for (const q of lines) stroke(q.a, y, q.color);
    for (const [t, v] of levels) {
      svg.append('line').attr('x2', IW).attr('y1', y(v)).attr('y2', y(v)).style('stroke', 'var(--cds-chart-reference)').style('stroke-dasharray', '5 4');
      svg.append('text').attr('x', 2).attr('y', y(v) - 5).style('font-weight', 600).text(t);
      label(y(v), px(v)).style('font-weight', 600);
    }

    // 除權息日：畫在價格區底部，那天的缺口不是下跌
    const past = App.view.datesOf(me)?.past || [], ex = new Map();
    for (const q of past) { const i = row.d.findIndex((d) => d >= q.day); if (i > from) { ex.set(i, q); svg.append('text').attr('x', X(i)).attr('y', PH + 9).attr('text-anchor', 'middle').style('font-weight', 600).text(L(q.type === '權' ? '權' : '息', 'D')); svg.append('line').attr('x1', X(i)).attr('x2', X(i)).attr('y1', PH - 8).attr('y2', PH - 2).style('stroke', 'var(--cds-text-secondary)'); } }

    // 副圖
    const subs = {
      kd: {title: L('KD（9, 3, 3）', 'Stochastic KD (9, 3, 3)'), dom: [0, 100], at: [20, 80], list: [['K', x.k, 0], ['D', x.dd, 1]]},
      rsi: {title: L('RSI（14）', 'RSI (14)'), dom: [0, 100], at: [30, 70], list: [['RSI', x.rsi, 0]]},
      macd: {title: L('MACD（12, 26, 9）', 'MACD (12, 26, 9)'), at: [0], list: [['DIF', x.dif, 0], ['DEA', x.dea, 1], [L('柱狀', 'Histogram'), x.hist]]},
    }[p.sub] || {};
    const ext = subs.dom || d3.extent(subs.list.flatMap((q) => idx.map((i) => q[1][i]))), sy = d3.scaleLinear(ext, [B - 2, S0 + 12]);
    for (const t of subs.at) { grid(sy(t)); label(sy(t), t); }
    if (p.sub === 'macd') for (const s of ['up', 'dn']) svg.append('path').style('fill', `var(--${s})`).style('opacity', 0.55).attr('d', idx.filter((i) => (x.hist[i] >= 0) === (s === 'up')).map((i) => `M${(X(i) - bw / 2).toFixed(1)},${sy(0).toFixed(1)}h${bw.toFixed(1)}V${sy(x.hist[i]).toFixed(1)}h${-bw.toFixed(1)}z`).join(''));
    for (const [, a, c] of subs.list) if (c != null) stroke(a, sy, dash.colors[c], 1.6);
    const key = svg.append('text').attr('y', S0 + 2).text(subs.title);
    subs.list.filter((q) => q[2] != null && subs.list.length > 1).forEach(([t, , c]) => { key.append('tspan').attr('dx', 10).style('fill', dash.colors[c]).text('━'); key.append('tspan').attr('dx', 3).text(t); });

    // 十字線與提示
    const cross = svg.append('g').style('visibility', 'hidden');
    cross.append('line').attr('y1', 8).attr('y2', B).style('stroke', 'var(--cds-chart-axis)');
    const tip = el('div', {className: 'sw-tip'}), num = (v) => (v == null ? '—' : Math.abs(v) >= 100 || p.sub !== 'macd' ? P1(v) : px(v));
    let at = N - 1;
    const move = (i) => {
      at = Math.max(from, Math.min(N - 1, i));
      cross.style('visibility', 'visible').attr('transform', `translate(${X(at)},0)`);
      const chg = at ? 100 * (row.c[at] / row.c[at - 1] - 1) : null;
      tip.replaceChildren(el('b', {textContent: DAY(day(row.d[at]))}), line(L('收盤', 'Close'), px(row.c[at])), line(L('漲跌', 'Change'), pct(chg, 2)), line(L('開盤', 'Open'), px(row.o[at])), line(L('最高', 'High'), px(row.h[at])), line(L('最低', 'Low'), px(row.l[at])), line(L('成交量', 'Volume'), d3.format(',d')(row.v[at])), ...(ex.has(at) ? [line(L({息: '除息', 權: '除權'}[ex.get(at).type] || '除權息', 'Ex-dividend'), ex.get(at).cash ? d3.format('.3~f')(ex.get(at).cash) : '')] : []),
        ...lines.map((q) => line(L(`${q.k} 日線`, `${q.k}-day`), px(q.a[at]), q.color)), ...subs.list.map(([t, a, c]) => line(t, num(a[at]), c == null ? null : dash.colors[c])));
      const tw = tip.offsetWidth, right = X(at) + 14 + tw < IW;
      tip.style.left = `${Math.max(0, right ? X(at) + 14 : X(at) - 14 - tw)}px`; tip.style.top = '8px'; tip.style.visibility = 'visible';
    };
    const hide = () => { cross.style('visibility', 'hidden'); tip.style.visibility = 'hidden'; };
    svg.append('rect').attr('width', IW).attr('height', B).style('fill', 'transparent').style('touch-action', 'pan-y')
      .on('pointermove pointerdown', (e) => move(from + Math.floor(d3.pointer(e)[0] / step))).on('pointerleave', hide);
    svg.on('keydown', (e) => { const k = {ArrowLeft: -1, ArrowRight: 1}[e.key]; if (k) { e.preventDefault(); move(at + k); } else if (e.key === 'Escape') hide(); }).on('blur', hide);
    box.replaceChildren(svg.node(), tip);
  });
})();
