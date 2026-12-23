// 구글 로그인과 저장소(Firestore). 여기로는 잠긴 글자만 오간다. 푸는 열쇠는 store.js가 이 기기 안에서만 다룬다.
window.GBCloud = window.GBCloud || (() => {
  const C = window.GBCONFIG, on = !!(C.firebase && window.firebase); if (!on) return { ready: false };
  firebase.initializeApp(C.firebase); const auth = firebase.auth(), fs = firebase.firestore(), B = firebase.firestore.Blob;
  // 인터넷이 없을 때 열 잠긴 사본. Firestore의 기기 저장 기능은 뒤에 얼어 있는 탭이 하나만 있어도 로그인이 영원히 멈춰서 쓰지 않는다. 여기는 늦으면 그냥 건너뛴다
  const soon = (p, ms = 1500) => Promise.race([p, new Promise((ok) => setTimeout(ok, ms))]).catch(() => {});
  const get = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, put = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch {} };
  const mark = `firebase:authUser:${C.firebase.apiKey}:[DEFAULT]`;
  const stored = async () => !!get(mark) || !!await soon(new Promise((ok, no) => { const q = indexedDB.open('firebaseLocalStorageDb'); q.onerror = () => no(q.error); q.onsuccess = () => { const db = q.result; try { const r = db.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').get(mark); r.onsuccess = () => { db.close(); ok(r.result); }; r.onerror = () => { db.close(); no(r.error); }; } catch (e) { db.close(); no(e); } }; }), 2500);
  const copy = (mode, f) => soon(new Promise((ok, no) => {
    const q = indexedDB.open('gagyebu-copy', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onerror = () => no(q.error);
    q.onsuccess = () => { const db = q.result; db.onversionchange = () => db.close(); const t = db.transaction('kv', mode), r = f(t.objectStore('kv')); t.oncomplete = () => { db.close(); ok(r && r.result); }; t.onerror = t.onabort = () => { db.close(); no(t.error); }; };
  }));
  try { indexedDB.deleteDatabase(`firestore/[DEFAULT]/${C.firebase.projectId}/main`); } catch {} // 예전 방식의 사본. 끝나기를 기다리지 않는다
  const here = location.origin + location.pathname.replace(/index\.html$/, ''), rnd = () => [...crypto.getRandomValues(new Uint8Array(18))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const root = () => fs.collection('gagyebu').doc(auth.currentUser.uid), ref = (n) => (n === 'meta' ? root() : root().collection('parts').doc(n));
  const out = (d) => { if (!d.exists) return null; const v = d.data(); return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x instanceof B ? x.toUint8Array() : x])); };
  const inn = (v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x instanceof Uint8Array ? B.fromUint8Array(x) : x]));
  return {
    ready: true,
    // 구글에서 이 페이지로 바로 돌아오는 방식 (팝업은 폰에서 자주 실패한다)
    // 전에 로그인한 계정을 기억해 두었다가, 로그인이 풀렸으면 묻지 않고 한 번 다시 잇는다(quiet). 로그아웃을 누르면 잊는다
    login(quiet) {
      const st = { s: rnd(), n: rnd(), t: Date.now(), quiet: quiet ? 1 : 0 }, last = get('gb-in'); localStorage.setItem('gb-li', JSON.stringify(st));
      location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: C.googleClientId, redirect_uri: here, response_type: 'id_token', scope: 'openid email', state: st.s, nonce: st.n, ...(quiet ? { prompt: 'none' } : last ? {} : { prompt: 'select_account' }), ...(last ? { login_hint: last } : {}) })}`);
    },
    canResume() { if (!get('gb-in') || !navigator.onLine || Date.now() - Number(get('gb-again') || 0) < 6e5) return false; put('gb-again', String(Date.now())); return true; },
    remember: (email) => put('gb-in', email),
    async back() { // 구글에서 돌아온 주소를 읽고 바로 지운다. 로그인이 이 기기에 저장됐으면 true
      const q = new URLSearchParams(location.hash.slice(1)); if (!q.get('state')) return;
      let st = {}; try { st = JSON.parse(localStorage.getItem('gb-li') || '{}'); localStorage.removeItem('gb-li'); } catch {}
      history.replaceState(history.state, '', location.pathname + location.search);
      if (q.get('error')) { if (st.quiet || q.get('error') === 'access_denied') return; throw new Error('구글 로그인을 마치지 못했어요.'); }
      if (!st.s || st.s !== q.get('state') || Date.now() - st.t > 9e5) throw new Error('로그인 시간이 지났어요. 다시 눌러 주세요.');
      const t = q.get('id_token'), c = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); if (c.nonce !== st.n) throw new Error('로그인을 확인하지 못했어요. 다시 눌러 주세요.');
      await auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(t));
      if (await stored()) return true; await soon(auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL), 3000); return stored();
    },
    onUser: (f) => auth.onAuthStateChanged((u) => f(u ? { uid: u.uid, email: u.email } : null)),
    logout: () => { put('gb-in', ''); return auth.signOut(); },
    // 서버에서 읽은 것이 먼저다. 서버를 못 읽으면(오프라인) 이 기기의 잠긴 사본을 보여 준다
    watch(n, f, bad) {
      const id = `${auth.currentUser.uid}|${n}`; let live = false, over = false;
      const saved = async () => { if (live || over) return; const v = await copy('readonly', (s) => s.get(id)); if (v && !live && !over) f(v); };
      const off = ref(n).onSnapshot({ includeMetadataChanges: true }, (d) => {
        if (d.metadata.fromCache && !live) { if (!d.exists) saved(); return; }
        if (d.metadata.hasPendingWrites) return; live = true; const v = out(d); f(v); copy('readwrite', (s) => (v ? s.put(v, id) : s.delete(id)));
      }, bad);
      if (!navigator.onLine) saved(); return () => { over = true; off(); };
    },
    transact: (names, fn) => fs.runTransaction(async (t) => {
      const got = {}; for (const n of names) got[n] = out(await t.get(ref(n)));
      const next = await fn(got); for (const [n, v] of Object.entries(next.set || {})) { if (v) t.set(ref(n), inn(v)); else t.delete(ref(n)); } return next.value;
    }),
    clearLocal: () => copy('readwrite', (s) => s.clear()),
  };
})();
