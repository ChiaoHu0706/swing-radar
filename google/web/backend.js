// 和 Firebase 有關的呼叫，現在只剩讀取行情資料；網站不需要登入。能不能讀由 google/firestore.rules 決定，這裡不做把關。
// 本機預覽時由 dev/google-backend.js 代替。兩個檔的 export 要一致。
import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {getFirestore, collection, getDocs} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore-lite.js';

let db;

export const backend = {
  async start() {
    const r = await fetch('/__/firebase/init.json');
    if (!r.ok) throw Error('init.json ' + r.status);
    db = getFirestore(initializeApp(await r.json()));
  },
  // 一次查詢拿全部，得到的是同一個時間點的資料
  async market() { return (await getDocs(collection(db, 'market'))).docs.map((d) => { const {market, i, n, sha, gz} = d.data(); return {market, i, n, sha, gz: gz.toUint8Array()}; }); },
};
