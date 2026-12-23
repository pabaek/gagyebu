// 잠금과 저장. 비밀번호 → 열쇠(KEK) → 자료 열쇠(DK) → 내역. 비밀번호와 풀린 내역은 밖으로 나가지 않는다.
window.GBStore = (() => {
  const Cl = window.GBCloud, enc = new TextEncoder(), dec = new TextDecoder(), ITER = 600000;
  const blank = () => ({ tx: [], edits: [], cash: [], rules: {}, sites: [], filePw: '', lastBackup: '', updated: '' });
  const fail = (code, message) => Object.assign(new Error(message), { code });
  let state = blank(), key = null, meta = null, user = null, seen = {}, stops = [], kept = false, listener = () => {};

  /* ---------- 자료 다듬기 ---------- */
  const str = (v, n = 200) => String(v ?? '').slice(0, n), okDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v), arr = (v) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object');
  function clean(s) {
    const o = blank(); if (!s || typeof s !== 'object') return o;
    o.tx = arr(s.tx).filter((r) => okDate(r.date) && ['지출', '수입', '이체'].includes(r.kind) && Number.isFinite(Number(r.amt))).map((r) => ({ date: r.date, time: str(r.time, 5), month: r.date.slice(0, 7), kind: r.kind, cat: str(r.cat, 60), cat0: str(r.cat0, 60), sub: str(r.sub, 80), name: str(r.name), amt: Number(r.amt), pay: str(r.pay, 100), routine: str(r.routine, 80), flag: str(r.flag, 20), review: r.review ? 1 : 0, bs_cat: str(r.bs_cat, 30), unsure: r.unsure ? 1 : 0, ...(r.annual ? { annual: 1 } : {}) }));
    o.edits = arr(s.edits).filter((e) => e.id).map((e) => { const v = { id: str(e.id, 60) }; for (const k of ['type', 'kind', 'name', 'cat', 'sub', 'src', 'to', 'json', 'rows', 'names']) if (e[k] != null) v[k] = str(e[k], 200000); for (const k of ['ts', 'routine', 'own', 'big']) if (e[k] != null && Number.isFinite(Number(e[k]))) v[k] = Number(e[k]); if (e.bigOff) v.bigOff = true; return v; });
    o.cash = arr(s.cash).map((c) => ({ id: str(c.id, 60), date: str(c.date, 10), kind: c.kind === '지출' ? '지출' : '수입', cat: str(c.cat, 60), name: str(c.name, 40), amt: Math.round(Number(c.amt)), ...(c.ts ? { ts: Number(c.ts) } : {}) })).filter((c) => c.id && okDate(c.date) && c.amt > 0);
    const r = s.rules || {}; o.rules = { own: (Array.isArray(r.own) ? r.own : []).map((x) => str(x, 40)).filter(Boolean), list: arr(r.list), cards: r.cards && typeof r.cards === 'object' ? r.cards : null };
    o.sites = arr(s.sites).map((v) => ({ word: str(v.word, 40).trim(), where: str(v.where, 40).trim(), abroad: v.abroad ? 1 : 0 })).filter((v) => v.word.length >= 2).slice(0, 30);
    o.filePw = str(s.filePw, 100); o.lastBackup = str(s.lastBackup, 30); o.updated = str(s.updated, 30); return o;
  }

  /* ---------- 암호 ---------- */
  const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
  const pipe = async (u, s) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(s)).arrayBuffer());
  const kek = async (pw, salt, iter) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, await crypto.subtle.importKey('raw', enc.encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
  const aad = (n, id) => enc.encode(`gagyebu|${id}|${n}`);
  const seal = async (n, v) => { const iv = rnd(12), z = await pipe(enc.encode(JSON.stringify(v)), new CompressionStream('gzip')), data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(n, meta.id) }, key, z)); if (data.length > 1000000) throw fail('big', '내역이 저장 한도를 넘었어요.'); return { v: 1, id: meta.id, iv, data, rev: [...rnd(8)].map((x) => x.toString(16).padStart(2, '0')).join('') }; };
  const unseal = async (n, d) => JSON.parse(dec.decode(await pipe(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.iv, additionalData: aad(n, meta.id) }, key, d.data)), new DecompressionStream('gzip'))));
  const wrap = async (pw, dk, id) => { const salt = rnd(16), iv = rnd(12); return { v: 1, id, pin: pw.length, salt, iter: ITER, iv, key: new Uint8Array(await crypto.subtle.wrapKey('raw', dk, await kek(pw, salt, ITER), { name: 'AES-GCM', iv, additionalData: aad('key', id) })) }; };
  const unwrap = async (pw, m, open = false) => { try { return await crypto.subtle.unwrapKey('raw', m.key, await kek(pw, m.salt, m.iter), { name: 'AES-GCM', iv: m.iv, additionalData: aad('key', m.id) }, 'AES-GCM', open, ['encrypt', 'decrypt']); } catch { throw fail('password', '비밀번호가 맞지 않아요.'); } };

  /* ---------- 이 기기에 열쇠 기억 (꺼낼 수 없는 형태로) ---------- */
  const idb = (mode, f) => new Promise((ok, no) => { const q = indexedDB.open('gagyebu', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onerror = () => no(q.error); q.onsuccess = () => { const t = q.result.transaction('kv', mode), r = f(t.objectStore('kv')); t.oncomplete = () => { q.result.close(); ok(r && r.result); }; t.onerror = () => { q.result.close(); no(t.error); }; }; });
  const keep = async (yes) => { kept = yes; try { await idb('readwrite', (s) => (yes ? s.put({ uid: user.uid, id: meta.id, key }, 'key') : s.delete('key'))); } catch { kept = false; } };

  /* ---------- 흐름: 로그인 → 비밀번호 → 열림 ---------- */
  let slow = 0; // '여는 중'에서 15초 넘게 멈추면 그대로 두지 않고 다시 할 수 있게 알린다
  const phase = (p, x) => { clearTimeout(slow); if (p === 'busy') slow = setTimeout(() => listener('error', `여는 데 너무 오래 걸려요. 인터넷을 확인하고 새로 고쳐 주세요. (${user ? (meta ? '내역' : '저장소') : '로그인'} 단계)`), 15000); listener(p, x); };
  const stop = () => { stops.forEach((f) => f()); stops = []; seen = {}; state = blank(); key = null; };
  const bad = (e) => phase('error', e && e.code === 'permission-denied' ? '이 구글 계정으로는 쓸 수 없는 가계부예요. 다른 계정으로 로그인해 주세요.' : '저장소에 연결하지 못했어요. 인터넷을 확인하고 새로 고쳐 주세요.');
  const take = (n, v) => { if (n === 'tx') state = { ...state, tx: clean({ tx: v.tx }).tx }; else { const c = clean(v); state = { ...c, tx: state.tx }; } };
  let queue = Promise.resolve();
  function open() {
    const got = new Set(), id = meta.id;
    ['tx', 'user'].forEach((n) => stops.push(Cl.watch(n, (d) => { queue = queue.then(async () => {
      if (!key || meta.id !== id) return; if (d && d.id !== id) return;
      if (!d || seen[n] !== d.rev) { try { if (d) take(n, await unseal(n, d)); else take(n, {}); seen[n] = d ? d.rev : ''; } catch { return phase('error', '저장된 내용을 풀지 못했어요. 새로 고쳐 주세요.'); } } else if (got.has(n)) return;
      got.add(n); if (got.size === 2) { phase('open'); dash.refresh(); }
    }); }, bad)));
  }
  async function onMeta(m) {
    if (!m) { if (key) { stop(); await keep(false); } meta = null; return phase('new'); }
    const fresh = !meta || meta.id !== m.id; meta = m; if (!fresh) return;
    if (key) stop();
    let k = null; try { k = await Promise.race([idb('readonly', (s) => s.get('key')), new Promise((ok) => setTimeout(ok, 4000))]); } catch {}
    if (k && k.uid === user.uid && k.id === m.id) { key = k.key; kept = true; phase('busy'); open(); } else phase('locked');
  }
  let offMeta = null;
  const watch0 = () => { offMeta?.(); offMeta = Cl.watch('meta', (m) => { onMeta(m).catch(bad); }, bad); };
  function start(f) {
    listener = f; if (!Cl.ready) return phase('error', '아직 저장소가 연결되지 않았어요.');
    phase('busy'); let note = ''; Cl.back().then((saved) => {
      if (saved && matchMedia('(display-mode: standalone)').matches) { location.replace(location.pathname + location.search); return new Promise(() => {}); } // 설치한 앱은 구글 화면을 다녀오면 화면 높이가 어긋날 수 있어 깨끗하게 다시 연다
      if (saved === false) note = 'nosave';
    }).catch((e) => { note = e.message; }).then(() => Cl.onUser((u) => { offMeta?.(); offMeta = null; stop(); meta = null; user = u; if (!u) { if (!note && Cl.canResume?.()) return Cl.login(true); return phase('out', note && note !== 'nosave' ? note : ''); } Cl.remember?.(u.email); navigator.storage?.persist?.().catch(() => {}); if (note === 'nosave') setTimeout(() => dispatchEvent(new Event('gb-nosave')), 3000); note = ''; phase('busy'); watch0(); }));
  }
  const strong = (pw) => { if (!/^(\d{4}|\d{6})$/.test(pw)) throw fail('weak', '숫자 4자리나 6자리로 정해 주세요.'); };
  async function create(pw, remember) {
    strong(pw); const id = [...rnd(8)].map((x) => x.toString(16).padStart(2, '0')).join(''), dk = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']), m = await wrap(pw, dk, id);
    const safe = await crypto.subtle.importKey('raw', await crypto.subtle.exportKey('raw', dk), 'AES-GCM', false, ['encrypt', 'decrypt']);
    meta = m; key = safe; let ok = false;
    try { const [a, b] = [await seal('tx', { tx: [] }), await seal('user', {})]; ok = await Cl.transact(['meta'], async (g) => (g.meta ? { value: false } : { set: { meta: m, tx: a, user: b }, value: true })); } catch (e) { key = null; meta = null; throw e; }
    if (!ok) { key = null; meta = null; watch0(); throw fail('exists', '다른 기기에서 이미 비밀번호를 정했어요. 그 비밀번호를 넣어 주세요.'); }
    await keep(remember); open();
  }
  async function unlock(pw, remember) { const k = await unwrap(pw, meta); key = k; await keep(remember); phase('busy'); open(); }
  async function changePw(now, next) { strong(next); const dk = await unwrap(now, meta, true), m = await wrap(next, dk, meta.id); await Cl.transact(['meta'], async (g) => { if (!g.meta || g.meta.id !== m.id) throw new Error('changed'); return { set: { meta: m } }; }); meta = m; }
  const lock = async () => { await keep(false); location.reload(); };
  const wipe = () => Cl.transact(['meta'], async () => ({ set: { meta: null, tx: null, user: null } }));

  // 읽고-고치고-쓰기를 한 묶음으로 해서 폰과 PC에서 함께 고쳐도 서로 덮어쓰지 않는다. tx는 파일을 넣을 때만 쓴다
  async function update(fn, withTx = false) {
    if (!key) throw new Error('locked'); const names = withTx ? ['tx', 'user'] : ['user'];
    const done = await Cl.transact(names, async (g) => {
      if (names.some((n) => g[n] && g[n].id !== meta.id)) throw new Error('changed');
      const user0 = g.user ? await unseal('user', g.user) : {}, tx0 = withTx ? (g.tx ? await unseal('tx', g.tx) : { tx: [] }) : { tx: state.tx }, next = clean(fn(clean({ ...user0, ...tx0 }))), { tx, ...rest } = next;
      const set = { user: await seal('user', rest) }; if (withTx) set.tx = await seal('tx', { tx }); return { set, value: { next, rev: Object.fromEntries(Object.entries(set).map(([n, v]) => [n, v.rev])) } };
    });
    state = withTx ? done.next : { ...done.next, tx: state.tx }; Object.assign(seen, done.rev); dash.refresh();
  }
  return {
    start, create, unlock, changePw, lock, wipe, update, clean, blank, get: () => state, user: () => user, isKept: () => kept, isOpen: () => !!key, pin: () => (meta && meta.pin) || 0, login: () => Cl.login(), forget: () => keep(false),
    logout: async () => { await keep(false); await Cl.logout(); await Cl.clearLocal?.(); location.reload(); },
    db: { doc: (path) => { const [c, id] = path.split('/'); return {
      set: async (v) => { const row = clean({ [c]: [{ ...v, id }] })[c][0]; if (!row) throw new Error('저장할 수 없는 값'); await update((s) => ({ ...s, [c]: [...s[c].filter((x) => x.id !== id), row] })); },
      delete: () => update((s) => ({ ...s, [c]: s[c].filter((x) => x.id !== id) })) }; } },
  };
})();

// 화면 갱신
window.dash = (() => {
  const P = { month: '', min: 0, cats: null, cmp: 1, csum: false, rfrom: null, rto: null, rv: 'month', span: 12, spread: false, all: false };
  const calcs = new Map(), draws = new Map(), subs = []; let cache = new Map(), rows = [], from = null, on = false;
  const base = { tx: () => rows, cash: () => GBStore.get().cash, edits: () => GBStore.get().edits };
  const data = (id) => {
    if (base[id]) return { status: on ? 'ok' : 'loading', data: base[id]() };
    if (!cache.has(id)) { const c = calcs.get(id); let r; try { r = { status: on ? 'ok' : 'loading', data: on ? c.fn(...c.inputs.map((i) => data(i).data)) : [] }; } catch (e) { console.error(id, e); r = { status: 'error', data: [] }; } cache.set(id, r); }
    return cache.get(id);
  };
  const run = (name) => document.querySelectorAll(`[data-draw="${name}"]`).forEach((el) => { try { draws.get(name)(el); } catch (e) { console.error(name, e); } });
  const paint = () => { cache = new Map(); subs.forEach((f) => { try { f(); } catch (e) { console.error(e); } }); for (const n of draws.keys()) run(n); };
  return {
    colors: ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)'], params: () => ({ ...P }), data,
    setParams(p) { Object.assign(P, p); if (on) paint(); }, calc: (id, o) => calcs.set(id, o), onData: (f) => subs.push(f),
    draw(name, fn) { if (fn) draws.set(name, fn); else run(name); }, paint: () => { if (on) paint(); },
    refresh() {
      const s = GBStore.get(); if (s.tx !== from) { from = s.tx; rows = s.tx.map((r, i) => ({ ...r, id: `t${i}` })); }
      const ms = [...new Set([...rows, ...s.cash].map((r) => r.date.slice(0, 7)))].sort(); if (!ms.includes(P.month)) P.month = ms[ms.length - 1] || '';
      on = ms.length > 0; window.gb.onState?.(on); if (on) paint();
    },
  };
})();
