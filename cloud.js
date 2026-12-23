// 구글 로그인과 저장소(Firestore). 여기로는 잠긴 글자만 오간다. 푸는 열쇠는 store.js가 이 기기 안에서만 다룬다.
window.GBCloud = window.GBCloud || (() => {
  const C = window.GBCONFIG, on = !!(C.firebase && window.firebase); if (!on) return { ready: false };
  firebase.initializeApp(C.firebase); const auth = firebase.auth(), fs = firebase.firestore(), B = firebase.firestore.Blob;
  fs.enablePersistence({ synchronizeTabs: true }).catch(() => {}); // 인터넷이 없을 때도 잠긴 사본을 열 수 있게
  const here = location.origin + location.pathname.replace(/index\.html$/, ''), rnd = () => [...crypto.getRandomValues(new Uint8Array(18))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const root = () => fs.collection('gagyebu').doc(auth.currentUser.uid), ref = (n) => (n === 'meta' ? root() : root().collection('parts').doc(n));
  const out = (d) => { if (!d.exists) return null; const v = d.data(); return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x instanceof B ? x.toUint8Array() : x])); };
  const inn = (v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x instanceof Uint8Array ? B.fromUint8Array(x) : x]));
  return {
    ready: true,
    // 구글에서 이 페이지로 바로 돌아오는 방식 (팝업은 폰에서 자주 실패한다)
    login() {
      const st = { s: rnd(), n: rnd(), t: Date.now() }; localStorage.setItem('gb-li', JSON.stringify(st));
      location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: C.googleClientId, redirect_uri: here, response_type: 'id_token', scope: 'openid email', state: st.s, nonce: st.n, prompt: 'select_account' })}`);
    },
    async back() { // 구글에서 돌아온 주소를 읽고 바로 지운다
      const q = new URLSearchParams(location.hash.slice(1)); if (!q.get('state')) return;
      let st = {}; try { st = JSON.parse(localStorage.getItem('gb-li') || '{}'); localStorage.removeItem('gb-li'); } catch {}
      history.replaceState(history.state, '', location.pathname + location.search);
      if (q.get('error')) { if (q.get('error') === 'access_denied') return; throw new Error('구글 로그인을 마치지 못했어요.'); }
      if (!st.s || st.s !== q.get('state') || Date.now() - st.t > 9e5) throw new Error('로그인 시간이 지났어요. 다시 눌러 주세요.');
      const t = q.get('id_token'), c = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); if (c.nonce !== st.n) throw new Error('로그인을 확인하지 못했어요. 다시 눌러 주세요.');
      await auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(t));
    },
    onUser: (f) => auth.onAuthStateChanged((u) => f(u ? { uid: u.uid, email: u.email } : null)),
    logout: () => auth.signOut(),
    watch: (n, f, bad) => ref(n).onSnapshot({ includeMetadataChanges: true }, (d) => { if (!d.exists && d.metadata.fromCache) return; f(out(d)); }, bad), // 아직 서버를 못 읽은 '없음'은 무시
    transact: (names, fn) => fs.runTransaction(async (t) => {
      const got = {}; for (const n of names) got[n] = out(await t.get(ref(n)));
      const next = await fn(got); for (const [n, v] of Object.entries(next.set || {})) { if (v) t.set(ref(n), inn(v)); else t.delete(ref(n)); } return next.value;
    }),
    clearLocal: async () => { try { await fs.terminate(); await fs.clearPersistence(); } catch {} },
  };
})();
