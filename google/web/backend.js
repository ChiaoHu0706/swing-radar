// 和 Google 有關的全部呼叫：登入、名單、行情資料。能不能讀由 google/firestore.rules 決定，這裡不做把關。
// 本機預覽時由 dev/google-backend.js 代替。三個模組的版號要一致
import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {initializeAuth, browserLocalPersistence, browserSessionPersistence, browserPopupRedirectResolver, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getFirestore, collection, doc, getDoc, getDocs, setDoc, deleteDoc, serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore-lite.js';

let auth, db;
const own = () => (auth.currentUser?.email || '').toLowerCase();
const provider = () => { const p = new GoogleAuthProvider(); p.setCustomParameters({prompt: 'select_account'}); return p; };

export const backend = {
  // onUser 在一開始、登入和登出時各叫一次，值是 {mail} 或 null
  async start(onUser, onProblem) {
    const r = await fetch('/__/firebase/init.json');
    if (!r.ok) throw Error('init.json ' + r.status);
    const config = await r.json();
    // 登入的小視窗和頁面同一個網址時最穩定，所以 web.app 一律轉到 firebaseapp.com
    if (config.authDomain && location.hostname !== config.authDomain && location.hostname.endsWith('.web.app')) { location.replace('https://' + config.authDomain + location.pathname + location.search + location.hash); return; }
    const app = initializeApp(config);
    // localStorage 排第一：13.5 版在較慢的手機上用 IndexedDB 會逾時（firebase-js-sdk #10826、#10837）
    auth = initializeAuth(app, {persistence: [browserLocalPersistence, browserSessionPersistence], popupRedirectResolver: browserPopupRedirectResolver});
    db = getFirestore(app);
    onAuthStateChanged(auth, (u) => onUser(u ? {mail: (u.email || '').toLowerCase()} : null));
    // 用跳轉方式登入失敗時，錯誤只能從這裡取回（SDK 會先吞掉）
    getRedirectResult(auth).catch(onProblem);
  },
  signIn: () => signInWithPopup(auth, provider()).catch((e) => { if (e?.code === 'auth/popup-blocked') return signInWithRedirect(auth, provider()); throw e; }),
  signOut: () => signOut(auth),
  // 'owner'、'viewer'，不在名單上是 ''
  async role() { const d = await getDoc(doc(db, 'members', own())); return d.exists() ? d.data().role || 'viewer' : ''; },
  // 一次查詢拿全部，得到的是同一個時間點的資料
  async market() { return (await getDocs(collection(db, 'market'))).docs.map((d) => { const {market, i, n, sha, gz} = d.data(); return {market, i, n, sha, gz: gz.toUint8Array()}; }); },
  async members() {
    const list = (await getDocs(collection(db, 'members'))).docs.map((d) => ({mail: d.id, role: d.data().role}));
    return list.sort((a, b) => (b.role === 'owner') - (a.role === 'owner') || a.mail.localeCompare(b.mail));
  },
  addMember: (mail) => setDoc(doc(db, 'members', mail), {role: 'viewer', added: serverTimestamp()}),
  removeMember: (mail) => deleteDoc(doc(db, 'members', mail)),
};
