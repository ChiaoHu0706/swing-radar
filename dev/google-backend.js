// 本機預覽 Firebase 舊介面（2.0.0 以前）時的假後端：不連 Google，資料讀 data/。
// 用法：/app/ 直接看；&fail=load 讓啟動失敗，&fail=market 讓讀取失敗，&fail=us 讓美股少一段，&fail=macro 讓總經與籌碼整份缺少；&empty 表示還沒有資料
const q = new URLSearchParams(location.search), fail = q.get('fail');
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PART = 900000;

async function parts(market) {
  const text = await (await fetch(`/data/${market}.json`)).arrayBuffer();
  const gz = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const n = Math.ceil(gz.length / PART);
  return Array.from({length: n}, (_, i) => ({market, i, n, sha: 'x' + text.byteLength, gz: gz.slice(i * PART, (i + 1) * PART)}));
}

export const backend = {
  async start() { await wait(150); if (fail === 'load') throw Object.assign(Error('offline'), {code: 'unavailable'}); },
  async market() {
    await wait(100);
    if (q.has('empty')) return [];
    if (fail === 'market') throw Object.assign(Error('quota'), {code: 'resource-exhausted'});
    const all = (await Promise.all(['tw', 'us', 'crypto', 'ratings', 'macro'].filter((m) => fail !== m || m === 'us').map(parts))).flat().reverse();
    return fail === 'us' ? all.filter((p) => !(p.market === 'us' && p.i === 1)) : all;
  },
};
