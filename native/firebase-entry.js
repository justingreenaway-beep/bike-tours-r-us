// Source for js/firebase-bundle.js (window.FB). Rebuild with: npm install && npm run firebase
// Recreated in Dec 2026 from the bundle's behaviour (the original entry file wasn't kept). Same API as before, plus FB.verify
// and FB.account, so email verification and account deletion no longer load Firebase from www.gstatic.com (which may not
// work inside the iPhone app). Auth uses initializeAuth with no popup/redirect resolver, as Capacitor on iOS needs.
import { initializeApp } from 'firebase/app';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, onAuthStateChanged,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut,
  sendEmailVerification, reauthenticateWithCredential, EmailAuthProvider, deleteUser
} from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, query, where,
  getDoc, getDocs, onSnapshot, setDoc, updateDoc, deleteDoc, serverTimestamp, writeBatch
} from 'firebase/firestore';

let db, auth;
const snap = s => ({ id: s.id, exists: s.exists(), data: s.exists() ? s.data() : null });
const q = (path, opts) => { const c = collection(db, path); return opts && opts.where ? query(c, where(...opts.where)) : c; };

window.FB = {
  init(cfg) {
    const app = initializeApp(cfg);
    try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
    catch (e) { db = initializeFirestore(app, {}); }
    auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  },
  onAuth: cb => onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, email: (u.email || '').toLowerCase() } : null)),
  signIn: (email, pw) => signInWithEmailAndPassword(auth, email.trim(), pw),
  signUp: (email, pw) => createUserWithEmailAndPassword(auth, email.trim(), pw),
  reset: email => sendPasswordResetEmail(auth, email.trim()),
  signOut: () => signOut(auth),
  get: async path => snap(await getDoc(doc(db, path))),
  list: async (path, opts) => (await getDocs(q(path, opts))).docs.map(snap),
  watchDoc: (path, cb, err) => onSnapshot(doc(db, path), s => cb(snap(s)), err),
  watchCol: (path, cb, err, opts) => onSnapshot(q(path, opts), s => cb(s.docs.map(snap)), err),
  set: (path, data, merge) => setDoc(doc(db, path), data, merge ? { merge: true } : {}),
  update: (path, data) => updateDoc(doc(db, path), data),
  del: path => deleteDoc(doc(db, path)),
  newId: path => doc(collection(db, path)).id,
  now: () => serverTimestamp(),
  async batch(ops) {
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(db);
      ops.slice(i, i + 400).forEach(o => o.op === 'del' ? b.delete(doc(db, o.path)) : b.set(doc(db, o.path), o.data, o.merge ? { merge: true } : {}));
      await b.commit();
    }
  },
  // email verification (app v4.14 uses FB.verify when it exists)
  verify: {
    async status() { const u = auth.currentUser; if (!u) return null; await u.reload(); if (u.emailVerified) await u.getIdToken(true); return u.emailVerified; },
    async send() { const u = auth.currentUser; if (!u) throw new Error('not signed in'); await sendEmailVerification(u); }
  },
  // delete my account (app v4.18 uses FB.account when it exists)
  account: {
    async reauth(pw) { const u = auth.currentUser; await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, pw)); },
    async deleteUser() { await deleteUser(auth.currentUser); }
  }
};
