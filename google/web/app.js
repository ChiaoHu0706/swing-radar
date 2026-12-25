// 外殼的控制：登入、檢查名單、載入資料、帳號視窗。和 Google 有關的呼叫都在 backend.js
// backend.js 在啟動時才載入，這樣 Google 的檔案載不到時仍能顯示錯誤畫面
let backend;

const $ = (id) => document.getElementById(id), all = (s) => document.querySelectorAll(s);
const root = $('dash-root'), L = (zh, en) => App.i18n.L(zh, en);
const MARKETS = ['tw', 'us', 'crypto', 'ratings'], STALE = 3 * 60 * 60 * 1000;
let user = null, role = '', loadedAt = 0, turn = 0, started = false;

const show = (state) => {
  $('gate').dataset.state = state;
  all('#gate [data-when]').forEach((n) => { n.hidden = n.dataset.when !== state; });
  $('gate').hidden = state === 'ready'; root.hidden = state !== 'ready';
};
const broken = (e) => { console.error(e); $('error-detail').textContent = String(e?.code || e?.message || e).slice(0, 200); show('error'); };

// 每個市場的資料壓縮後切成幾段。各段要屬於同一份而且到齊，才解開來用
const unpack = async (parts) => {
  parts.sort((a, b) => a.i - b.i);
  if (!parts.length || parts.length !== parts[0].n || parts.some((p, i) => p.i !== i || p.sha !== parts[0].sha)) throw Error('incomplete data');
  const stream = new Blob(parts.map((p) => p.gz)).stream().pipeThrough(new DecompressionStream('gzip'));
  return (await new Response(stream).json()).rows;
};

const load = async () => {
  const mine = ++turn, docs = await backend.market();
  if (!docs.length) return show('empty');
  const rows = await Promise.all(MARKETS.map((m) => unpack(docs.filter((d) => d.market === m)).catch((e) => { console.error(m, e); return null; })));
  if (mine !== turn || !user) return; // 等待時已經登出，或又載入了一次
  if (rows.every((r) => !r)) throw Error('no market could be read');
  // 少一個市場時其他市場照常顯示，並在頁面上方說明
  MARKETS.forEach((m, i) => dash.feed(m, rows[i] || (m === 'ratings' ? null : [])));
  const lost = MARKETS.filter((m, i) => !rows[i]);
  $('lost').hidden = !lost.length;
  all('#lost [data-lost]').forEach((n) => { n.hidden = !lost.includes(n.dataset.lost); });
  loadedAt = Date.now(); show('ready'); dash.start();
};

const enter = async () => {
  if (!user) return show('signin');
  show('wait');
  const who = user;
  try {
    role = await backend.role();
    if (who !== user) return;
    if (!role) return show('denied');
    await load();
  } catch (e) { if (who === user) broken(e); }
};

// ---------- 帳號與名單 ----------
const memberProblem = (e) => { console.error(e); $('member-problem').textContent = L('沒有成功，請再試一次。', 'That did not work. Please try again.'); };
const listMembers = async () => {
  const people = await backend.members();
  $('member-list').replaceChildren(...people.map(({mail, role: r}) => {
    const li = document.createElement('li'), name = document.createElement('span');
    name.textContent = mail; li.append(name);
    if (r === 'owner') { const t = document.createElement('span'); t.className = 'sw-muted sw-small'; t.textContent = L('擁有者', 'Owner'); li.append(t); return li; }
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = L('移除', 'Remove'); b.setAttribute('aria-label', L(`移除 ${mail}`, `Remove ${mail}`));
    b.addEventListener('click', async () => { b.disabled = true; $('member-problem').textContent = ''; try { await backend.removeMember(mail); await listMembers(); } catch (e) { b.disabled = false; memberProblem(e); } });
    li.append(b);
    return li;
  }));
};
const openAccount = () => {
  $('members').hidden = role !== 'owner'; $('member-problem').textContent = '';
  $('account').showModal();
  if (role === 'owner') listMembers().catch(memberProblem);
};
$('account-close').addEventListener('click', () => $('account').close());
$('member-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('member-mail'), mail = input.value.trim().toLowerCase(), button = e.target.querySelector('button');
  $('member-problem').textContent = ''; button.disabled = true;
  try {
    if ((await backend.members()).some((p) => p.mail === mail)) {
      $('member-problem').textContent = L('這個信箱已經在名單上。', 'This address is already on the list.');
      return;
    }
    await backend.addMember(mail); input.value = ''; await listMembers();
  } catch (x) { memberProblem(x); } finally { button.disabled = false; }
});

// ---------- 按鈕 ----------
const WHY = {
  'auth/popup-blocked': () => L('瀏覽器擋住了登入視窗，請允許這個網站開啟彈出視窗，再按一次。', 'The browser blocked the sign-in window. Allow pop-ups for this site and try again.'),
  'auth/network-request-failed': () => L('連不上 Google，請檢查網路後再試一次。', 'Google could not be reached. Check your connection and try again.'),
  'auth/unauthorized-domain': () => L('這個網址還沒有加入 Firebase 的授權網域。', 'This address is not among the authorised domains in Firebase.'),
  'auth/operation-not-allowed': () => L('Firebase 專案還沒有開啟 Google 登入。', 'Google sign-in is not turned on in the Firebase project.'),
  'auth/configuration-not-found': () => L('Firebase 專案還沒有開啟 Google 登入。', 'Google sign-in is not turned on in the Firebase project.'),
};
const signInProblem = (e) => {
  // 自己關掉視窗不算錯誤
  if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(e?.code)) return;
  console.error(e);
  $('sign-in-problem').textContent = WHY[e?.code]?.() || `${L('登入沒有成功，請再試一次。', 'Sign-in did not work. Please try again.')} ${e?.code || ''}`;
};
$('sign-in').addEventListener('click', async () => {
  const b = $('sign-in');
  $('sign-in-problem').textContent = ''; b.disabled = true;
  try { await backend.signIn(); } catch (e) { signInProblem(e); } finally { b.disabled = false; }
});
// 啟動還沒完成就按「再試一次」，只能重新載入整個頁面
all('[data-act=retry]').forEach((b) => b.addEventListener('click', () => (started ? enter() : location.reload())));
all('[data-act=sign-out]').forEach((b) => b.addEventListener('click', () => { $('account').close(); backend.signOut().catch(broken); }));

// ---------- 啟動 ----------
try {
  // 先確認 d3 已載入；沒有它，頁面的數字與圖表都無法畫
  if (!window.d3) throw Error('d3 did not load');
  ({backend} = await import('./backend.js'));
  const [html, params] = await Promise.all([fetch('page.html').then((r) => { if (!r.ok) throw Error('page.html ' + r.status); return r.text(); }), fetch('params.json').then((r) => r.json())]);
  window.dash = createDash(root, params);
  await mountPage(root, html);
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'sw-account'; b.innerHTML = '<span lang="zh-Hant">帳號</span><span lang="en">Account</span>'; b.addEventListener('click', openAccount);
  root.querySelector('.sw-lang').after(b);
  root.querySelector('.sw-body').prepend($('lost'));
  $('in-app').hidden = !/\bLine\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(navigator.userAgent);
  await backend.start((next) => {
    user = next; role = ''; turn++;
    all('[data-mail]').forEach((n) => { n.textContent = user?.mail || ''; });
    if (!user) MARKETS.forEach((m) => dash.feed(m, null)); // 登出後不留資料在畫面上
    enter();
  }, signInProblem);
  started = true;
  // 分頁開著好幾天時，回到這一頁就換成新的資料；失敗時清掉時間，下次回來會再試
  document.addEventListener('visibilitychange', () => { if (!document.hidden && user && !root.hidden && Date.now() - loadedAt > STALE) { loadedAt = Date.now(); load().catch((e) => { console.error(e); loadedAt = 0; if (e?.code === 'permission-denied') enter(); }); } });
} catch (e) { broken(e); }
