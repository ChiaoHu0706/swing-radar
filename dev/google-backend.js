// 本機預覽 Firebase 舊介面（2.0.0 以前）時的假後端：不連 Google，資料讀 data/。
// 用法：/app/ 直接看；&fail=load 讓啟動失敗，&fail=market 讓讀取失敗，&fail=us 讓美股少一段，&fail=macro 讓總經與籌碼整份缺少；&empty 表示還沒有資料
// 帳號也是假的：按「用 Google 登入」就以 &user= 的名字登入（預設 demo），「雲端」存在這個瀏覽器的 dev-cloud。&fail=popup 登入視窗被擋，&fail=sync 存取被拒絕，&fail=auth 登入元件載不到；開著的頁面可以改 devFail
const q = new URLSearchParams(location.search), fail = q.get('fail');
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PART = 900000;

async function parts(market) {
  const text = await (await fetch(`/data/${market}.json`)).arrayBuffer();
  const gz = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const n = Math.ceil(gz.length / PART);
  return Array.from({length: n}, (_, i) => ({market, i, n, sha: 'x' + text.byteLength, gz: gz.slice(i * PART, (i + 1) * PART)}));
}

window.devFail = fail;
const cloud = () => JSON.parse(localStorage.getItem('dev-cloud') || '{}'), who = () => { const id = localStorage.getItem('dev-auth'); return id ? {id, mail: id + '@example.com'} : null; };
const put = (id, list) => { const all = cloud(); if (list == null) delete all[id]; else all[id] = {list, at: Date.now()}; localStorage.setItem('dev-cloud', JSON.stringify(all)); };
const reach = async () => { await wait(250); if (window.devFail === 'sync') throw Object.assign(Error('denied'), {code: 'permission-denied'}); if (window.devFail === 'offline') throw Object.assign(Error('offline'), {code: 'unavailable'}); };
let tell = () => {};
addEventListener('storage', (e) => { if (e.key === 'dev-auth') tell(who()); });

export const backend = {
  account: {
    async open(onUser) { await wait(300); if (window.devFail === 'auth') throw Object.assign(Error('blocked'), {code: 'auth/network-request-failed'}); tell = onUser; onUser(who()); },
    async signIn() { await wait(300); if (window.devFail === 'popup') throw Object.assign(Error('blocked'), {code: 'auth/popup-blocked'}); localStorage.setItem('dev-auth', q.get('user') || 'demo'); tell(who()); },
    async signOut() { await wait(50); localStorage.removeItem('dev-auth'); tell(null); },
    async load() { await reach(); return cloud()[who().id]?.list ?? null; },
    async change(edit) { await reach(); const id = who().id, list = edit(cloud()[id]?.list ?? null); put(id, list); return list; },
    async leave() { await reach(); put(who().id, null); localStorage.removeItem('dev-auth'); tell(null); return window.devFail !== 'old'; }, // devFail = 'old'：登入太久，登入紀錄刪不掉
  },
  async start() { await wait(150); if (fail === 'load') throw Object.assign(Error('offline'), {code: 'unavailable'}); },
  async market() {
    await wait(100);
    if (q.has('empty')) return [];
    if (fail === 'market') throw Object.assign(Error('quota'), {code: 'resource-exhausted'});
    const all = (await Promise.all(['tw', 'us', 'crypto', 'ratings', 'macro'].filter((m) => fail !== m || m === 'us').map(parts))).flat().reverse();
    return fail === 'us' ? all.filter((p) => !(p.market === 'us' && p.i === 1)) : all;
  },
};
