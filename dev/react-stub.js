// 本機預覽 React 版（dev/react.html）時，代替 axios 與 Firebase 登入元件：行情讀 data/，登入與帳號裡的清單都是假的，不連 Google。加密貨幣現價是真的。
// 用法：/react/ 直接看；?fail=market 讓讀取失敗，?fail=quota 額度用完，?fail=us 讓美股少一段，?fail=macro 讓總經與籌碼整份缺少，?fail=history 讀不到一年份的籌碼，?empty 還沒有資料
// 全部台股與更多幣種：?fail=wide、?fail=coins 還沒有這份資料，?fail=broken 這份少一段，?fail=bars 點開的明細讀不到，?slow=2000 明細慢 2 秒才到
// 按「用 Google 登入同步」就以 ?user= 的名字登入（預設 demo），「雲端」存在這個瀏覽器的 dev-cloud。?fail=auth 登入元件載不到，?fail=popup 登入視窗被擋，?fail=sync 存取被拒絕，?fail=extras 只有自訂條件與股數被拒絕
// 開著的頁面可以改 devFail：另外還有 'offline' 連不上資料庫，'race' 寫入前被別的裝置搶先一次，'old' 登入太久，登入紀錄刪不掉
import axios, { AxiosError } from 'axios-real';

const query = new URLSearchParams(location.search);
window.devFail = query.get('fail');
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PART = 900000;

/* ---------- 行情 ---------- */
const zip = async (x) => new Uint8Array(await new Response(new Blob([x]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
async function partsOf(market) {
  const text = await (await fetch(`/data/${market}.json`)).arrayBuffer();
  const gz = await zip(text);
  const n = Math.ceil(gz.length / PART);
  return Array.from({ length: n }, (_, i) => ({ document: { fields: { market: { stringValue: market }, i: { integerValue: String(i) }, n: { integerValue: String(n) }, sha: { stringValue: `x${text.byteLength}` }, gz: { bytesValue: base64(gz.subarray(i * PART, (i + 1) * PART)) } } } }));
}
async function market(place) {
  if (query.has('empty')) return { status: 200, data: [{ readTime: '' }] };
  if (place === 'history') return window.devFail === place ? null : { status: 200, data: (await fetch(`/data/${place}.json`, { method: 'HEAD' })).ok ? await partsOf(place) : [{ readTime: '' }] };
  if (window.devFail === 'market') return null;
  if (window.devFail === 'quota') return { status: 429, data: {} };
  const wide = window.devFail !== 'wide' && (await fetch('/data/wide.json', { method: 'HEAD' })).ok;
  const coins = window.devFail !== 'coins' && (await fetch('/data/coins.json', { method: 'HEAD' })).ok;
  const all = (await Promise.all(['tw', 'us', 'crypto', 'ratings', 'macro', ...(wide ? ['wide'] : []), ...(coins ? ['coins'] : [])].filter((m) => window.devFail !== m || m === 'us').map(partsOf))).flat().reverse();
  if (window.devFail === 'broken') all.find(({ document: { fields: f } }) => f.market.stringValue === 'wide').document.fields.n.integerValue = '2';
  return { status: 200, data: window.devFail === 'us' ? all.filter(({ document: { fields: f } }) => !(f.market.stringValue === 'us' && f.i.integerValue === '1')) : all };
}
// 熱門以外的明細。data/bars.json 與 data/coinbars.json 一行一檔，第一次要用時讀一次
let lines = null;
async function single(names) {
  if (window.devFail === 'bars') return null;
  lines ||= Promise.all(['bars', 'coinbars'].map((name) => fetch(`/data/${name}.json`).then((r) => (r.ok ? r.text() : '')))).then((texts) => new Map(texts.join('\n').split('\n').filter((x) => x.startsWith('{"symbol"')).map((x) => [x.slice(11, x.indexOf('"', 11)), x.replace(/,$/, '')])));
  const all = await lines;
  await wait(Number(query.get('slow')) || 0);
  return {
    status: 200,
    data: await Promise.all(names.map(async (name) => {
      const line = all.get(name.split('/').pop());
      return line ? { found: { name, fields: { gz: { bytesValue: base64(await zip(line)) } } } } : { missing: name };
    })),
  };
}

/* ---------- 帳號裡的資料：watch/<uid> 是自選股，extras/<uid> 是自訂條件與股數 ---------- */
const cloud = () => JSON.parse(localStorage.getItem('dev-cloud') || '{}');
const put = (id, list) => {
  const all = cloud();
  if (list == null) delete all[id];
  else all[id] = { list, at: Math.max(Date.now(), (all[id]?.at || 0) + 1) };
  localStorage.setItem('dev-cloud', JSON.stringify(all));
};
const refuse = (status, name) => ({ status, data: { error: { status: name } } });
async function account(method, path, body) {
  const [part, uid] = path.split('/');
  const id = part === 'watch' ? uid : path; // dev-cloud 裡自選股的名稱就是帳號，和以前相同
  await wait(250);
  if (window.devFail === 'offline') return null;
  if (window.devFail === 'sync' || window.devFail === part || uid !== localStorage.getItem('dev-auth')) return refuse(403, 'PERMISSION_DENIED');
  const kept = cloud()[id];
  if (method === 'get') return kept ? { status: 200, data: { fields: { list: { stringValue: kept.list } }, updateTime: String(kept.at) } } : refuse(404, 'NOT_FOUND');
  if (method === 'delete') { put(id, null); return { status: 200, data: {} }; }
  const [{ update, updateTransforms: [stamp], currentDocument: { exists, updateTime } }] = body.writes;
  if (Object.keys(update.fields).join() !== 'list' || stamp.fieldPath !== 'at' || stamp.setToServerValue !== 'REQUEST_TIME') return refuse(403, 'PERMISSION_DENIED'); // google/firestore.rules
  if (window.devFail === 'race') { window.devFail = null; put(id, kept?.list ?? (part === 'watch' ? '[]' : '{}')); return refuse(400, 'FAILED_PRECONDITION'); }
  if (exists === false && kept) return refuse(409, 'ALREADY_EXISTS');
  if (updateTime && updateTime !== String(kept?.at)) return refuse(400, 'FAILED_PRECONDITION');
  put(id, update.fields.list.stringValue);
  return { status: 200, data: {} };
}

/* ---------- axios：只攔下面這幾個網址，其他照常連線 ---------- */
const online = axios.getAdapter(axios.defaults.adapter);
axios.defaults.adapter = async (config) => {
  const { url, method } = config;
  const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
  let answer;
  if (url.endsWith(':runQuery')) answer = await market(body.structuredQuery.from[0].collectionId);
  else if (url.endsWith(':batchGet')) answer = await single(body.documents);
  else if (url.endsWith('/init.json')) answer = window.devFail === 'auth' ? null : { status: 200, data: { projectId: 'demo' } };
  else if (url.endsWith(':commit')) answer = await account('post', body.writes[0].update.name.split('/').slice(-2).join('/'), body);
  else if (/\/documents\/(watch|extras)\//.test(url)) answer = await account(method, url.split('/').slice(-2).join('/'));
  else return online(config);
  if (!answer) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
  const response = { ...answer, statusText: '', headers: {}, config };
  if (answer.status >= 400) throw new AxiosError(`status ${answer.status}`, AxiosError.ERR_BAD_REQUEST, config, null, response);
  return response;
};
export default axios;

/* ---------- 登入元件 ---------- */
const auth = { currentUser: null };
let tell = () => {};
const look = () => {
  const id = localStorage.getItem('dev-auth');
  auth.currentUser = id ? { uid: id, email: `${id}@example.com`, getIdToken: async () => `token-${id}` } : null;
  tell(auth.currentUser);
};
addEventListener('storage', (e) => { if (e.key === 'dev-auth') look(); });
const failWith = (code) => { throw Object.assign(new Error(code), { code }); };
export const initializeApp = () => ({});
export const initializeAuth = (_app, { persistence }) => (persistence === inMemoryPersistence ? {} : auth);
export const [browserLocalPersistence, browserSessionPersistence, browserPopupRedirectResolver, inMemoryPersistence] = [{}, {}, {}, {}];
export class GoogleAuthProvider {
  setCustomParameters() {}
  static credentialFromResult = (result) => result;
  static credential = (_idToken, accessToken) => ({ accessToken });
}
export const onAuthStateChanged = (_, onUser) => { tell = onUser; setTimeout(look, 300); return () => { tell = () => {}; }; };
// 桌面程式的登入頁 #app-login 只要通行碼，不會登入這個預覽
export const signInWithPopup = async (by) => {
  await wait(300);
  if (window.devFail === 'popup') failWith('auth/popup-blocked');
  if (by !== auth) return { accessToken: 'dev-token' };
  localStorage.setItem('dev-auth', query.get('user') || 'demo');
  look();
};
export const signInWithCredential = signInWithPopup;
export const signOut = async () => { await wait(50); localStorage.removeItem('dev-auth'); look(); };
export const deleteUser = async () => { if (window.devFail === 'old') failWith('auth/requires-recent-login'); await signOut(); };
