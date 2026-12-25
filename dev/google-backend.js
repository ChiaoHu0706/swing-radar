// 本機預覽 Firebase 版時的假後端：不連 Google，資料讀 data/，名單放在記憶體。
// 用法：/app/?as=owner（擁有者）、viewer（受邀的人）、stranger（不在名單上），不寫就從登入畫面開始
//       &fail=load|market|sign-in|members 讓那一步失敗；&fail=us 讓美股少一段；&empty 表示還沒有資料
const q = new URLSearchParams(location.search), fail = q.get('fail');
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const people = new Map([['owner@example.com', 'owner'], ['viewer@example.com', 'viewer'], ['friend.with.a.long.address@example.com', 'viewer']]);
let mail = {owner: 'owner@example.com', viewer: 'viewer@example.com', stranger: 'stranger@example.com'}[q.get('as')] || '', tell = () => {};
const PART = 900000;

async function parts(market) {
  const text = await (await fetch(`/data/${market}.json`)).arrayBuffer();
  const gz = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const n = Math.ceil(gz.length / PART);
  return Array.from({length: n}, (_, i) => ({market, i, n, sha: 'x' + text.byteLength, gz: gz.slice(i * PART, (i + 1) * PART)}));
}

export const backend = {
  async start(onUser) { tell = () => onUser(mail ? {mail} : null); await wait(150); tell(); },
  async signIn() { await wait(200); if (fail === 'sign-in') throw Object.assign(Error('blocked'), {code: 'auth/popup-blocked'}); mail = 'owner@example.com'; tell(); },
  async signOut() { mail = ''; tell(); },
  async role() { await wait(100); if (fail === 'load') throw Object.assign(Error('offline'), {code: 'unavailable'}); return people.get(mail) || ''; },
  async market() {
    if (q.has('empty')) return [];
    if (fail === 'market') throw Object.assign(Error('quota'), {code: 'resource-exhausted'});
    const all = (await Promise.all(['tw', 'us', 'crypto', 'ratings'].map(parts))).flat().reverse();
    return fail === 'us' ? all.filter((p) => !(p.market === 'us' && p.i === 1)) : all;
  },
  async members() { await wait(100); if (fail === 'members') throw Error('denied'); return [...people].map(([m, role]) => ({mail: m, role})); },
  async addMember(m) { await wait(100); people.set(m, 'viewer'); },
  async removeMember(m) { await wait(100); people.delete(m); },
};
