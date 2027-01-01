// Controller｜自選股：增刪與成本、上次看過之後的變化、跟著 Google 帳號同步。
// 沒有登入時清單只存在這個瀏覽器。登入由外殼（google/web/app.js）提供，Claude 版沒有，這時同步的部分整個不出現。
(() => {
  const C = App.controller, V = App.view, W = V.watch, S = V.seen, A = V.account, M = App.model.watch;
  const store = C.store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { return null; } };
  const read = (k) => { try { return JSON.parse(store(k)); } catch { return null; } };
  // KEEP 是這台裝置自己的清單；MINE 是帳號清單的副本，開頁面時先顯示；WAIT 是還沒送到帳號的修改；SEEN 是每一檔上次看過的樣子
  const KEEP = 'sw-watch', MINE = 'sw-watch-mine', WAIT = 'sw-watch-pending', SEEN = 'sw-seen';

  // ---------- 清單 ----------
  const mine = () => { const m = read(MINE); return m && typeof m.id === 'string' ? {id: m.id, mail: String(m.mail || ''), list: M.parse(JSON.stringify(m.list))} : null; };
  const own = () => M.parse(store(KEEP)), keepOwn = (list) => { const text = list.length ? JSON.stringify(list) : null; store(KEEP, text); W.saved = store(KEEP) === text; };
  const waiting = (id) => { const w = read(WAIT); return w && w.id === id ? M.parseOps(w.ops) : []; };
  const later = (id, ops) => { store(WAIT, ops.length ? JSON.stringify({id, ops}) : null); A.wait = ops.length; };
  const keepMine = (list) => store(MINE, JSON.stringify({id: A.user.id, mail: A.user.mail, list}));
  const show = (list, note = null, undo = null) => { Object.assign(W, {list, note, undo}); C.settle(); V.showWatch(); };
  // 每次修改只描述改了什麼。已經和帳號同步時，先改畫面與副本，再送到帳號
  const synced = () => A.user && !A.joining;
  const queue = (ops) => later(A.user.id, [...waiting(A.user.id), ...ops.map((op) => ({...op, id: `${Date.now()}-${Math.random()}`}))]);
  const change = (op, note, undo) => {
    const list = M.apply(W.list, op); if (op.type === 'cost') delete S.map[op.key]; // 自己改成本造成的「跌破停損」不用提示
    if (synced()) { keepMine(list); queue([op]); } else keepOwn(list);
    show(list, note, undo); if (synced()) { dash.draw('account'); send(); }
  };
  C.watch = (r) => {
    const key = M.key(r), at = W.list.findIndex((q) => M.key(q) === key), old = W.list[at];
    if (old) return change({type: 'drop', key}, [`已移除 ${old.name}。`, `Removed ${old.en || old.name}.`], {type: 'put', key, entry: old, at});
    if (W.list.length >= M.MAX) return show(W.list, [`自選股最多 ${M.MAX} 檔，請先移除一些。`, `The watchlist holds up to ${M.MAX} names. Remove some first.`]);
    change({type: 'put', key, entry: M.entry(r)}); C.soon();
  };
  C.undo = () => { if (W.undo) change(W.undo); };
  C.cost = (key, input) => {
    const cost = M.cost(input.value); if (cost !== undefined) return change({type: 'cost', key, cost});
    input.value = W.list.find((q) => M.key(q) === key)?.cost ?? ''; show(W.list, ['成本請填大於 0 的數字。', 'Enter a cost above 0.']);
  };

  // ---------- 上次看過之後的變化 ----------
  // 每台裝置各自記。第一次看到的先記下來，之後有變化才提示，按「知道了」才更新
  C.settle = (all) => {
    const s = (() => { try { return dash.data('disposal'); } catch { return {status: 'error'}; } })(), rows = V.watchStates(); if (!rows || s.status === 'loading') return;
    const was = JSON.stringify(S.map); S.map = M.settle(rows, S.map, s.status === 'ok' ? s.data : null, all);
    const now = JSON.stringify(S.map); if (now !== was) store(SEEN, now);
  };
  C.seen = () => { C.settle(true); S.all = false; dash.draw('watchNews'); };
  C.allNews = () => { S.all = true; dash.draw('watchNews'); };

  // ---------- 帳號 ----------
  let api = null, chain = Promise.resolve(), checked = 0;
  const GONE = {code: 'gone'}, paint = (more) => { Object.assign(A, more); dash.draw('account'); };
  const problem = (e) => { console.warn('account', e); return String(e?.code || e?.message || 'unknown').slice(0, 80); };
  // 第一次登入：把這台裝置的清單併進帳號。併進去的就不再留在裝置上，免得登出後又出現、下次登入又加回來
  const join = async (user) => {
    const local = own(); let merged = {list: [], added: 0, left: []}, base = [];
    const text = await api.change((now) => { merged = M.merge(M.parse(now), local); base = waiting(user.id); return JSON.stringify(base.reduce(M.apply, merged.list)); });
    if (A.user?.id !== user.id) return;
    const since = M.diff(local, own()), list = since.reduce(M.apply, M.parse(text)); // 等待時又改的，接著送
    keepOwn(merged.left); A.joining = false; A.left = merged.left.length; later(user.id, []); keepMine(list); if (since.length) queue(since);
    show(list, merged.added ? [`已把這台裝置上的 ${merged.added} 檔加進帳號。`, `${merged.added} ${merged.added > 1 ? 'names' : 'name'} on this device added to your account.`] : null);
  };
  // 之後：送的是動作，由帳號裡最新的清單套上去，兩台裝置同時改也不會互相蓋掉。帳號裡的資料不見了，表示在別的裝置按了停止同步
  const update = async (user) => {
    const ops = waiting(user.id), sent = new Set(ops.map((o) => o.id));
    const text = ops.length ? await api.change((now) => { if (now == null) throw GONE; return JSON.stringify(ops.reduce(M.apply, M.parse(now))); }) : await api.load();
    if (text == null) throw GONE; if (A.user?.id !== user.id) return;
    const rest = waiting(user.id).filter((o) => !sent.has(o.id)), list = rest.reduce(M.apply, M.parse(text));
    later(user.id, rest); if (JSON.stringify(list) !== JSON.stringify(W.list)) { keepMine(list); show(list, W.note, W.undo); }
  };
  const send = () => (chain = chain.then(async () => {
    const user = A.user; if (!user || !A.ready) return;
    paint({busy: true});
    try { await (A.joining ? join(user) : update(user)); checked = Date.now(); A.error = ''; A.sure = false; C.soon(); }
    catch (e) { if (e === GONE) { const list = W.list; store(MINE, null); keepOwn(list); later(user.id, []); A.note = 'left'; await api.signOut().catch(problem); } else A.error = problem(e); }
    paint({busy: false});
  }));
  const onUser = (user) => {
    const kept = mine();
    if (user) {
      if (A.ready && A.user?.id === user.id) return;
      const known = kept?.id === user.id; paint({ready: true, user, joining: !known, error: '', note: '', left: 0, wait: waiting(user.id).length, sure: false, leaving: false});
      if (kept && !known) { store(MINE, null); show(own()); }
      return void send();
    }
    // 按了登出時副本已經先清掉；副本還在，表示登入失效了，清單先留在這台裝置
    if (kept) { store(MINE, null); keepOwn(M.merge(kept.list, own()).list); A.note = 'old'; }
    const was = A.user; paint({ready: true, user: null, joining: false, busy: false, error: '', left: 0, wait: 0, sure: false, leaving: false}); if (was || kept) show(own());
  };
  // 登入元件約 200 KB，登入過或打開自選股分頁時才載入。彈出視窗要在按下的當下開，所以要先載入好
  const prepare = () => {
    if (!api || A.ready || A.loading) return; paint({loading: true, error: ''});
    api.open(onUser).catch((e) => paint({error: problem(e)})).finally(() => paint({loading: false}));
  };
  const refresh = () => { if (A.user && !document.hidden && (Date.now() - checked > 60000 || waiting(A.user.id).length)) if (A.ready) send(); else prepare(); };
  C.connect = (backend) => { api = backend; paint({can: true}); if (A.user || document.querySelector('#watchlist:not([hidden])')) prepare(); };
  C.opened = (tab) => { if (tab === 'watchlist') { prepare(); refresh(); } };
  const QUIET = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'];
  C.signIn = async () => {
    if (!A.ready) return prepare(); paint({signing: true, error: '', note: ''});
    try { await api.signIn(); } catch (e) { if (!QUIET.includes(e?.code)) A.error = problem(e); } finally { paint({signing: false}); }
  };
  // 還有修改沒送出時先試著送；送不出去就說明，再按一次才放棄
  C.signOut = async () => {
    const user = A.user, kept = mine(); if (!user) return;
    if (waiting(user.id).length && !A.sure) { await send(); if (waiting(user.id).length) return paint({sure: true}); }
    store(MINE, null); A.note = 'out';
    try { await api.signOut(); later(user.id, []); } catch (e) { if (kept) store(MINE, JSON.stringify(kept)); paint({note: '', error: problem(e)}); }
  };
  // 停止同步：清單移回這台裝置，刪掉帳號裡的資料
  C.leave = async (sure) => {
    if (!sure) return paint({leaving: !A.leaving}); const list = W.list, before = store(KEEP), kept = store(MINE), user = A.user;
    paint({busy: true, leaving: false}); await chain; keepOwn(list); store(MINE, null); A.note = 'left';
    try { const all = await api.leave(); later(user.id, []); if (!all) paint({note: 'kept'}); } catch (e) { store(KEEP, before); store(MINE, kept); paint({busy: false, note: '', error: problem(e)}); }
  };
  C.retry = () => { if (A.ready) send(); else prepare(); };
  addEventListener('online', refresh);
  document.addEventListener('visibilitychange', refresh);
  // 同一個瀏覽器開了兩個分頁時，跟著另一頁的修改
  addEventListener('storage', (e) => {
    const m = mine();
    if ([KEEP, MINE, null].includes(e.key)) show(synced() && m?.id === A.user.id ? m.list : own());
    if (e.key === SEEN) { S.map = M.parseSeen(store(SEEN)); dash.draw('watchNews'); }
  });

  // ---------- 一開始 ----------
  // 上次有登入就先顯示帳號清單的副本，連上後再換成最新的
  const had = mine(); W.list = had ? had.list : own(); if (had) Object.assign(A, {user: {id: had.id, mail: had.mail}, wait: waiting(had.id).length});
  S.map = M.parseSeen(store(SEEN));
})();
