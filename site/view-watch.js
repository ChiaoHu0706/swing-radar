// View｜自選股分頁、星號、處置標記、報價連結與加密貨幣現價。只讀 Model，操作交給 App.controller。
(() => {
  const {T, L} = App.i18n, V = App.view, {price, pct, day, MD, DAY, tint, name, el, td, fail, chip, each, draw} = V, C = App.controller, M = App.model.watch;
  // 處置名單只有 Firebase 版有，讀不到時其他內容照常顯示
  const ok = (id) => { try { const s = dash.data(id); return s.status === 'ok' ? s.data : null; } catch { return null; } };
  // 由 Controller 更新：自選股清單與提示、現價
  const W = V.watch = {list: [], note: null, undo: null, saved: true}, A = V.account = {can: false, ready: false, loading: false, signing: false, busy: false, joining: false, user: null, wait: 0, left: 0, error: '', note: '', sure: false, leaving: false}, live = V.live = {prices: new Map(), at: 0, failed: false, blocked: false};
  const FRESH = 90000; // 超過這個時間沒有更新就不當成現價
  const prices = () => (Date.now() - live.at < FRESH ? live.prices : new Map());

  // ---------- 處置股 ----------
  const ban = (r) => (r.market === 'tw' ? (ok('disposal') || []).find((q) => q.symbol === r.symbol) : null);
  const span = (q) => L(`${MD(day(q.from))} 到 ${MD(day(q.to))}`, `${MD(day(q.from))} to ${MD(day(q.to))}`);
  // 名稱旁的小標籤：處置，以及一週內的除權息與財報
  const NEAR = 7;
  const flag = (r) => {
    const q = ban(r), d = V.datesOf(r), md = (n) => MD(day(n)), mark = (c, title, text) => el('span', {className: `sw-chip${c}`, title, textContent: text});
    const list = [...(q ? [mark(' warn', span(q), q.active ? L('處置中', 'Disposition') : L('即將處置', 'Disposition soon'))] : []),
      ...(d?.next && d.nextIn <= NEAR ? [mark(' date', L('除權息日', 'Ex-dividend day'), L(`${{息: '除息', 權: '除權'}[d.next.type] || '除權息'} ${md(d.next.day)}`, `Ex-div ${md(d.next.day)}`))] : []),
      ...(d?.result && d.resultIn <= NEAR ? [mark(' date', d.result.estimate ? L('預估日期', 'Estimated date') : L('財報或法說會', 'Results or call'), L(`財報 ${md(d.result.day)}`, `Results ${md(d.result.day)}`))] : [])];
    return list.length ? el('span', {className: 'sw-flags'}, ...list) : '';
  };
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

  // ---------- 跟著 Google 帳號 ----------
  // LINE、Facebook 等 App 內建的瀏覽器，Google 不讓登入
  const INAPP = /\bLine\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent);
  const WHY = {
    'auth/popup-blocked': ['瀏覽器擋住了登入視窗。請允許這個網站開啟彈出視窗，再按一次。', 'The browser blocked the sign-in window. Allow pop-ups for this site and try again.'], 'auth/network-request-failed': ['連不上 Google，請檢查網路後再試一次。', 'Google could not be reached. Check your connection and try again.'],
    'auth/unauthorized-domain': ['這個網址還不能用 Google 登入，請通知網站管理者。', 'Google sign-in is not set up for this address yet. Please tell the site’s owner.'], 'auth/operation-not-allowed': ['這個網站還沒有開啟 Google 登入，請通知網站管理者。', 'Google sign-in is not turned on yet. Please tell the site’s owner.'],
    'permission-denied': ['這個網站還沒有開放帳號同步，清單先留在這台裝置。', 'This site does not accept synced lists yet, so your list stays on this device.'], unavailable: ['現在連不上資料庫，修改先留在這台裝置，連上後會自動送出。', 'The database cannot be reached. Changes stay on this device and are sent once it is back.'],
    'resource-exhausted': ['今天的免費額度用完了，修改先留在這台裝置，之後會再送出。', 'Today’s free quota is used up. Changes stay on this device and are sent later.'],
  };
  const why = (code) => (WHY[code] ? L(...WHY[code]) : L(`沒有成功（${code}）。`, `That did not work (${code}).`));
  draw('account', (box) => {
    const b = (zh, en, onclick, c = 'sw-plain', disabled = false) => el('button', {type: 'button', className: c, textContent: L(zh, en), onclick, disabled}), p = (text, c = 'sw-small sw-muted') => el('p', {className: c, textContent: text}), row = (...kids) => el('div', {className: 'sw-tools'}, ...kids);
    box.className = `sw-sync${A.can ? ' on' : ''}`;
    if (!A.can) return box.replaceChildren(p(L('清單與成本只存在這個瀏覽器，不會上傳，換裝置也不會同步。', 'The list and your costs stay in this browser: they are not uploaded and do not sync to other devices.')));
    const bad = A.error ? [p(why(A.error), 'sw-small bad')] : [], again = b('再試一次', 'Try again', () => C.retry(), 'sw-link');
    if (!A.user || A.joining && !A.busy && A.error) {
      const said = {out: ['已登出。帳號裡的清單還在，登入就會回來。', 'Signed out. The list in your account is still there when you sign in.'], left: ['已停止同步，清單移回這台裝置，帳號裡的資料已刪除。', 'Syncing stopped. The list is back on this device and your account’s copy is deleted.'],
        kept: ['已停止同步，清單移回這台裝置，帳號裡的清單與成本已刪除。登入紀錄（你的信箱）還在，因為 Google 只允許剛登入時刪除；想一併刪除，請再登入一次，馬上按「停止同步」。', 'Syncing stopped. The list is back on this device, and the list and costs in your account are deleted. The sign-in record (your email address) is still there, because Google only lets you delete it right after signing in. To remove it too, sign in again and press Stop syncing straight away.'], old: ['登入已經失效，清單先留在這台裝置，再登入一次就會繼續同步。', 'Your sign-in ended. The list stays on this device; sign in again to keep syncing.']}[A.note];
      return box.replaceChildren(...(said ? [p(L(...said), 'sw-small')] : []), p(L('想在手機和電腦看到同一份清單，可以用 Google 帳號登入。不登入也能用，清單就只存在這個瀏覽器。', 'Sign in with Google to see the same list on your phone and computer. Without it, the list simply stays in this browser.'), ''),
        ...(INAPP ? [p(L('Google 不允許在 App 內建的瀏覽器登入，請改用 Chrome 或 Safari 開啟這個網址。', 'Google does not allow sign-in inside this app’s browser. Open this address in Chrome or Safari.'), 'sw-small bad')] : A.user ? [...bad, row(again, b('登出', 'Sign out', () => C.signOut()))]
          : [row(b(...(A.signing ? ['等待 Google 登入…', 'Waiting for Google…'] : A.ready || A.error ? ['用 Google 登入同步', 'Sign in with Google to sync'] : ['準備登入…', 'Getting ready…']), () => C.signIn(), 'sw-go', A.signing || !A.ready && !A.error)), ...bad]),
        p(L('登入後會存到這個網站的資料庫：清單、加入時的價格與你填的成本，另外 Google 會提供你的信箱。只有你的帳號讀得到，但網站管理者在後台看得到。隨時可以停止同步並刪除。', 'Signing in stores your list, the prices when you added each name and the costs you typed in this site’s database, and Google passes on your email address. Only your account can read them, though the site’s owner can see them in the console. You can stop and delete them at any time.')));
    }
    const wait = A.wait, state = A.busy || !A.ready && !A.error ? L('同步中…', 'Syncing…') : wait ? L(`有 ${wait} 項修改還沒送出。`, `${wait} ${wait > 1 ? 'changes' : 'change'} not sent yet.`) : A.error ? '' : L('已同步，其他裝置登入同一個帳號就會看到。', 'In sync. Sign in with the same account on another device to see it.');
    box.replaceChildren(row(el('span', {}, L('自選股跟著 ', 'Watchlist of '), el('b', {textContent: A.user.mail || L('你的 Google 帳號', 'your Google account')})), el('span', {className: 'sw-small sw-muted', textContent: state}), ...(A.error ? [again] : []), el('span', {className: 'end'}, b('登出', 'Sign out', () => C.signOut(), 'sw-link'), b('停止同步', 'Stop syncing', () => C.leave(), 'sw-link'))), ...bad,
      ...(A.left ? [p(L(`帳號最多存 ${M.MAX} 檔，有 ${A.left} 檔沒有放進去，留在這台裝置，登出後看得到。`, `An account holds ${M.MAX} names. ${A.left} did not fit and stay on this device; sign out to see them.`))] : []), ...(A.sure ? [p(L('有修改還沒存到帳號。請連上網路後再登出；現在再按一次「登出」會放棄這些修改。', 'Some changes have not reached your account. Go online first, or press Sign out again to discard them.'), 'sw-small bad')] : []),
      ...(A.leaving ? [el('div', {className: 'ask'}, p(L('清單會移回這台裝置，帳號裡的清單與成本會刪除，其他裝置不再同步。', 'The list moves back to this device. The list and costs in your account are deleted and other devices stop syncing.'), ''), row(b('確定停止同步', 'Stop and delete', () => C.leave(true)), b('取消', 'Cancel', () => C.leave(), 'sw-link')))] : []));
  });

  // ---------- 上次看過之後的變化 ----------
  // 由 Controller 更新：每一檔上次看過的樣子。沒有變化時整條不顯示
  const S = V.seen = {map: {}, all: false}, FEW = 5;
  const states = V.watchStates = () => { const all = ok('all'); return all ? M.follow(W.list, all, Object.fromEntries(['tw', 'us', 'crypto'].map((m) => [m, App.model.engine.open(ok(m) || [])])), new Map()) : null; };
  const told = (q) => (q.what === 'stop' ? el('span', {className: 'sw-chip warn', textContent: L('跌破停損', 'Below stop')}) : q.what === 'goal' ? el('span', {className: 'sw-chip hit', textContent: L('到達目標', 'Target reached')}) : q.what === 'ban' ? el('span', {className: 'sw-chip warn', textContent: L(`處置到 ${MD(day(q.to))}`, `Disposition to ${MD(day(q.to))}`)}) : el('span', {textContent: `${T(q.from)} → ${T(q.to)}`}));
  draw('watchNews', (box) => {
    const rows = W.list.length ? states() : null, list = rows ? M.news(rows, S.map, ok('disposal')) : []; if (!list.length) return box.replaceChildren();
    // 停損與處置排前面
    const rank = (w) => Math.min(...w.what.map((q) => ['stop', 'ban', 'goal', 'setup'].indexOf(q.what))), sorted = list.sort((a, b) => rank(a) - rank(b)), some = S.all ? sorted : sorted.slice(0, FEW), from = Math.min(...list.map((w) => w.since));
    box.replaceChildren(el('div', {className: 'sw-title'}, el('h2', {textContent: L(`自選股有 ${list.length} 檔有變化`, `${list.length} watchlist ${list.length > 1 ? 'names have' : 'name has'} changed`)}), el('button', {type: 'button', className: 'sw-plain', textContent: L('知道了', 'Got it'), onclick: () => C.seen()})),
      el('p', {className: 'sw-small sw-muted', textContent: L(`和你上次看過時（最早是 ${MD(day(from))} 收盤）相比，只看收盤。`, `Compared with when you last looked (from the close of ${MD(day(from))}), on closing prices only.`)}),
      el('ul', {}, ...some.map((w) => el('li', {}, el('button', {type: 'button', onclick: () => C.jump(w.market, w.symbol)}, el('b', {textContent: name(w)}), el('span', {className: 'sw-code', textContent: w.symbol})), el('span', {className: 'w'}, ...w.what.map(told)), el('span', {className: 'r', textContent: price(w.row.close, w.market)}), el('b', {className: tint(w.row.chg), textContent: pct(w.row.chg)})))),
      ...(sorted.length > some.length ? [el('button', {type: 'button', className: 'sw-link', textContent: L(`看另外 ${sorted.length - some.length} 檔`, `Show ${sorted.length - some.length} more`), onclick: () => C.allNews()})] : []));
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

  const showWatch = () => { each('[data-star]', paintStar); ['watch', 'watchNote', 'watchNews', 'pWatch'].forEach((id) => dash.draw(id)); };
  const showLive = () => { ['btcLive', 'pLive', 'liveAt', 'watch'].forEach((id) => dash.draw(id)); paintCells(); };
  Object.assign(V, {star, flag, liveCells, paintCells, showWatch, showLive});
})();
