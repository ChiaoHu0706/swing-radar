// View｜圖表：權值占比地圖與 K 線圖
(() => {
  const {T, L} = App.i18n, {px, pct, share, day, DAY, name, el, fail, draw, line} = App.view, C = App.controller, E = App.model.engine;
  const P = () => dash.params(), P1 = d3.format('.1f');
  const unit = (m) => ({tw: L('張', 'lots of 1,000'), us: L('股', 'shares'), crypto: L('千 USDT', 'thousand USDT')})[m];

  // ---------- 權值占比地圖 ----------
  draw('map', (box) => {
    const s = dash.data('mine'), p = P();
    if (s.status === 'error') return void (box.textContent = fail());
    if (s.status !== 'ok') return box.replaceChildren();
    const rows = s.data.filter((r) => r.board !== 'tpex' && r.weight > 0), rest = 100 - d3.sum(rows, (r) => r.weight);
    const W = box.clientWidth, H = box.clientHeight, cap = p.market === 'crypto' ? 8 : 5;
    const root = d3.hierarchy({kids: [...rows, ...(rest > 0.2 ? [{rest: true, weight: rest}] : [])]}, (d) => d.kids).sum((d) => d.weight || 0).sort((a, b) => !!a.data.rest - !!b.data.rest || b.value - a.value);
    d3.treemap().size([W, H]).paddingInner(2)(root);
    box.replaceChildren(...root.leaves().map((n) => {
      const r = n.data, w = n.x1 - n.x0, h = n.y1 - n.y0, label = r.rest ? L('清單外', 'Not listed here') : p.market === 'tw' ? L(r.name, `${r.symbol} ${name(r)}`) : r.symbol;
      const b = el('button', {type: 'button', tabIndex: -1, className: (r.rest ? 'rest' : '') + (w > 150 && h > 90 ? ' big' : ''), onclick: r.rest ? null : () => C.stock(r.symbol)});
      Object.assign(b.style, {left: `${n.x0}px`, top: `${n.y0}px`, width: `${w}px`, height: `${h}px`});
      if (!r.rest) b.style.background = `color-mix(in oklab, var(${r.chg >= 0 ? '--up' : '--dn'}) ${Math.round(8 + 42 * Math.min(Math.abs(r.chg) / cap, 1))}%, var(--color-panel))`;
      if (w < 40 || h < 24) b.style.padding = '0';
      else { b.append(el('b', {textContent: label})); if (h > 42) b.append(share(r.weight)); if (h > 62 && !r.rest) b.append(el('br'), pct(r.chg)); }
      b.setAttribute('aria-label', r.rest ? `${L('清單外合計', 'Not listed here')} ${share(r.weight)}` : `${name(r)} ${r.symbol} ${share(r.weight)} ${pct(r.chg)}`);
      b.onpointerenter = () => {
        tip.replaceChildren(el('b', {textContent: r.rest ? L('清單外的其他成分', 'Members not listed here') : `${name(r)} ${r.symbol}`}), line(L('權值占比', 'Weight'), share(r.weight)), ...(r.rest ? [] : [line(L('漲跌', 'Change'), pct(r.chg, 2)), line(L('分數', 'Score'), L(`${r.score}，${r.setup}`, `${r.score}, ${T(r.setup)}`))]));
        const tw = tip.offsetWidth, th = tip.offsetHeight;
        tip.style.left = `${Math.max(0, Math.min(W - tw, n.x0 + w / 2 - tw / 2))}px`; tip.style.top = `${n.y1 + th + 6 < H ? n.y1 + 6 : Math.max(0, n.y0 - th - 6)}px`; tip.style.visibility = 'visible';
      };
      b.onpointerleave = () => { tip.style.visibility = 'hidden'; };
      return b;
    }));
    const tip = el('div', {className: 'sw-tip'});
    box.append(tip);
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
      tip.replaceChildren(el('b', {textContent: DAY(day(row.d[at]))}), line(L('收盤', 'Close'), px(row.c[at])), line(L('漲跌', 'Change'), pct(chg, 2)), line(L('開盤', 'Open'), px(row.o[at])), line(L('最高', 'High'), px(row.h[at])), line(L('最低', 'Low'), px(row.l[at])), line(L('成交量', 'Volume'), d3.format(',d')(row.v[at])),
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
