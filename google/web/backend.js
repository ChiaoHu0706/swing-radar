// 和 Firebase 有關的呼叫：讀行情資料，以及自選股跟著 Google 帳號（要不要登入由使用者決定，看行情不需要）。
// 誰能讀寫什麼由 google/firestore.rules 決定，這裡不做把關。本機預覽時由 dev/google-backend.js 代替，兩個檔的 export 要一致。
// 三個模組的版號要一致；登入的那一個等到需要時才載入
import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {getFirestore, collection, doc, getDoc, getDocs, deleteDoc, runTransaction, serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore-lite.js';

let app, db, sdk, auth, stop;
const mine = () => doc(db, 'watch', auth.currentUser.uid);

export const backend = {
  async start() {
    const r = await fetch('/__/firebase/init.json');
    if (!r.ok) throw Error('init.json ' + r.status);
    app = initializeApp(await r.json());
    db = getFirestore(app);
  },
  // 一次查詢拿全部，得到的是同一個時間點的資料
  async market() { return (await getDocs(collection(db, 'market'))).docs.map((d) => { const {market, i, n, sha, gz} = d.data(); return {market, i, n, sha, gz: gz.toUint8Array()}; }); },

  // 自選股：每個帳號一份 watch/<uid>，內容是 {list: 清單的 JSON 文字, at: 時間}
  account: {
    // onUser 在一開始、登入和登出時各叫一次，值是 {id, mail} 或 null
    async open(onUser) {
      sdk ||= await import('https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js');
      // localStorage 排第一：13.5 版在較慢的手機上用 IndexedDB 會逾時（firebase-js-sdk #10826、#10837）
      auth ||= sdk.initializeAuth(app, {persistence: [sdk.browserLocalPersistence, sdk.browserSessionPersistence], popupRedirectResolver: sdk.browserPopupRedirectResolver});
      stop?.(); stop = sdk.onAuthStateChanged(auth, (u) => onUser(u ? {id: u.uid, mail: u.email || ''} : null));
    },
    signIn() { const p = new sdk.GoogleAuthProvider(); p.setCustomParameters({prompt: 'select_account'}); return sdk.signInWithPopup(auth, p); },
    signOut: () => sdk.signOut(auth),
    // 還沒有資料時是 null
    async load() { const d = await getDoc(mine()); return d.exists() ? d.data().list : null; },
    // 讀最新的、交給 edit 改、寫回去，中間有別的裝置寫入就整個重來
    change: (edit) => runTransaction(db, async (t) => { const d = await t.get(mine()), list = edit(d.exists() ? d.data().list : null); t.set(mine(), {list, at: serverTimestamp()}); return list; }),
    // 刪掉清單，也刪登入紀錄（信箱）。Google 只讓剛登入不久的人刪登入紀錄，不行時改成登出，回傳 false
    async leave() { await deleteDoc(mine()); try { await sdk.deleteUser(auth.currentUser); return true; } catch { await sdk.signOut(auth); return false; } },
  },
};
