// 잠금 화면 · 파일 넣기 · 백업 · 상품명
(() => {
  const $ = (s) => document.querySelector(s), S = GBStore, all = (s, f) => document.querySelectorAll(s).forEach(f);
  const ymd = (d) => (d ? `${+d.slice(0, 4)}.${+d.slice(5, 7)}.${+d.slice(8, 10)}` : '');
  const say = (el, t, bad) => { el.textContent = t; el.hidden = !t; el.classList.toggle('gb-msg', !!bad); el.classList.toggle('gb-okmsg', !bad); };
  let toastT; const toast = (t) => { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 7000); };
  const importDlg = $('#dlg-import'), restoreDlg = $('#dlg-restore'), why = (e, t) => (e && e.code && !/^(permission|unavailable|failed|aborted|auth)/.test(e.code) ? e.message : t);

  /* ---------- 잠금 화면 ---------- */
  let opened = false;
  const show = (p, x) => {
    const open = p === 'open'; opened = open; $('#gate').hidden = open; if (!open) { $('.gb').hidden = true; $('#welcome').hidden = true; [importDlg, restoreDlg].forEach((d) => d.open && d.close()); }
    all('[data-gate]', (el) => { el.hidden = el.dataset.gate !== p; });
    if (p === 'error') $('#gate-error').textContent = x; if (p === 'out') say($('#out-msg'), x || '', true);
    const u = S.user(); $('#gate-who').hidden = !u || p === 'busy' || p === 'error'; if (u) { $('#gate-who span').textContent = u.email; all('.gate-mail', (i) => { i.value = u.email; }); all('.gate-mailtext', (i) => { i.textContent = u.email; }); }
    if (p === 'locked') { const n = S.pin(), i = $('#lock-pw'); i.inputMode = n ? 'numeric' : 'text'; i.maxLength = n || 200; i.placeholder = n ? `숫자 ${n}자리` : ''; setTimeout(() => i.focus(), 0); } $('#pw-now').inputMode = S.pin() ? 'numeric' : 'text'; if (p === 'new') setTimeout(() => $('#new-pw').focus(), 0);
    if (open) received();
  };
  const busy = async (form, msg, f) => { const b = form.querySelector('[type=submit]'); b.disabled = true; say(msg, '잠시만요…'); try { await f(); say(msg, ''); form.reset(); } catch (e) { console.error(e); say(msg, why(e, '저장하지 못했어요. 인터넷을 확인하고 다시 해 주세요.'), true); } finally { b.disabled = false; } };
  addEventListener('gb-nosave', () => toast('이 브라우저가 로그인을 저장하지 못했어요. 시크릿 모드라면 일반 창에서 열어 주세요.'));
  $('#gate-login').addEventListener('click', () => S.login()); $('#gate-retry').addEventListener('click', () => location.reload());
  $('#new-form').addEventListener('submit', (e) => { e.preventDefault(); const pw = $('#new-pw').value; if (pw !== $('#new-pw2').value) return say($('#new-msg'), '두 비밀번호가 달라요.', true); busy(e.target, $('#new-msg'), () => S.create(pw, $('#new-keep').checked)); });
  // 다섯 번 틀리면 1분 쉬게 해서, 기기를 주운 사람이 숫자를 하나씩 눌러 보기 어렵게 한다
  const miss = (v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem('gb-miss') || '{"n":0,"t":0}'); localStorage.setItem('gb-miss', JSON.stringify(v)); } catch {} return { n: 0, t: 0 }; };
  let opening = false; const tryOpen = async () => {
    if (opening) return; const m = miss(), left = m.n >= 5 && m.n % 5 === 0 ? Math.ceil((m.t + 60000 - Date.now()) / 1000) : 0; if (left > 0) { $('#lock-pw').value = ''; return say($('#lock-msg'), `여러 번 틀렸어요. ${left}초 뒤에 다시 해 주세요.`, true); }
    opening = true; const pw = $('#lock-pw').value, keep = $('#lock-keep').checked;
    await busy($('#lock-form'), $('#lock-msg'), async () => { try { await S.unlock(pw, keep); miss({ n: 0, t: 0 }); } catch (e) { if (e.code === 'password') miss({ n: m.n + 1, t: Date.now() }); throw e; } });
    opening = false; if (!$('#lock-msg').hidden) { $('#lock-pw').value = ''; $('#lock-pw').focus(); }
  };
  $('#lock-form').addEventListener('submit', (e) => { e.preventDefault(); tryOpen(); });
  $('#lock-pw').addEventListener('input', (e) => { const n = S.pin(); if (n && e.target.value.length === n) tryOpen(); }); // 자릿수를 다 누르면 바로 연다
  ['#new-pw', '#new-pw2', '#pw-next', '#pw-again'].forEach((s) => $(s).addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, ''); }));
  $('#lost-word').addEventListener('input', (e) => { $('#lost-go').disabled = e.target.value.trim() !== '지우기'; });
  $('#lost-word').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  $('#lost-go').addEventListener('click', async () => { try { await S.wipe(); $('#lost-word').value = ''; } catch { say($('#lock-msg'), '지우지 못했어요. 인터넷을 확인해 주세요.', true); } });
  all('[data-act=lock]', (b) => b.addEventListener('click', () => S.lock())); all('[data-act=logout]', (b) => b.addEventListener('click', () => S.logout()));
  $('#pw-form').addEventListener('submit', (e) => { e.preventDefault(); const next = $('#pw-next').value, msg = $('#pw-msg'); if (next !== $('#pw-again').value) return say(msg, '새 비밀번호 두 개가 달라요.', true); busy(e.target, msg, () => S.changePw($('#pw-now').value, next)).then(() => { if (msg.hidden) say(msg, '비밀번호를 바꿨어요. 새 비밀번호를 안전한 곳에 적어 두세요.'); }); });
  // 기억하지 않기로 한 기기는 5분 넘게 다른 화면에 있다가 돌아오면 다시 잠근다
  let away = 0; document.addEventListener('visibilitychange', () => { if (document.hidden) away = Date.now(); else if (opened && !S.isKept() && away && Date.now() - away > 3e5) location.reload(); });

  gb.onState = (has) => {
    if (!opened) return; $('#welcome').hidden = has; $('.gb').hidden = !has;
    const f = $('#import-form'), home = has ? $('#dlg-import-slot') : $('#welcome-slot'); if (f.parentNode !== home) home.appendChild(f); $('#import-close').hidden = !has;
  };

  // 내역이 줄어들 때 묻기
  const ask = (loss) => new Promise((done) => {
    const box = $('#imp-ask'); box.hidden = false; $('#imp-go').hidden = true;
    $('#imp-ask-text').textContent = `이 파일을 넣으면 같은 기간 내역이 ${loss.before.toLocaleString('ko-KR')}건에서 ${loss.after.toLocaleString('ko-KR')}건으로 바뀌어요.` + (loss.gone.length ? ' 새 파일에 없는 결제수단이 있어요. 뱅크샐러드에서 연결이 끊겼을 수 있어요.' : ' 이전보다 많이 줄어드니 맞는 파일인지 확인해 주세요.');
    $('#imp-ask-list').replaceChildren(...loss.gone.map((g) => { const li = document.createElement('li'); li.textContent = `${g.pay} ${g.count}건`; return li; }));
    box.querySelector('[data-ans=keep]').hidden = !loss.gone.length;
    const end = (v) => { box.hidden = true; $('#imp-go').hidden = false; box.onclick = null; importDlg.removeEventListener('close', off); done(v); }, off = () => end('cancel');
    box.onclick = (e) => { const v = e.target.dataset.ans; if (v) end(v); }; importDlg.addEventListener('close', off); box.focus();
  });

  /* ---------- [공유로 받기: 시험 기능] 다른 앱에서 '공유 → 가계부'로 온 파일 ---------- */
  let gift = null; const INBOX = 'gagyebu-inbox';
  const dropGift = async () => { gift = null; $('#imp-shared').hidden = true; $('#imp-filebox').hidden = false; try { await caches.delete(INBOX); } catch {} };
  async function received() {
    const came = new URLSearchParams(location.search).has('received'); if (came) history.replaceState(history.state, '', location.pathname);
    try { const c = await caches.open(INBOX), r = await c.match('./inbox'); if (!r) { if (came) toast('공유한 파일을 받지 못했어요. 내역 넣기에서 파일을 골라 주세요.'); return; }
      if (Date.now() - Number(r.headers.get('x-at')) > 864e5) return dropGift(); gift = new File([await r.blob()], decodeURIComponent(r.headers.get('x-name') || '내역 파일')); } catch { return; }
    const b = document.createElement('b'), t = document.createElement('span'); t.className = 'gb-testtag'; t.textContent = '시험 기능'; b.textContent = `공유로 받은 파일: ${gift.name}`; $('#imp-shared').replaceChildren(b, ' ', t); $('#imp-shared').hidden = false; $('#imp-filebox').hidden = true;
    if (!$('.gb').hidden) openImport();
  }
  $('#share-state').textContent = matchMedia('(display-mode: standalone)').matches && /Android/.test(navigator.userAgent) ? '지금 설치한 앱으로 열려 있어서 쓸 수 있어요.' : '';

  /* ---------- 내역 파일 ---------- */
  const openImport = () => { say($('#imp-msg'), ''); const p = S.get().filePw; $('#imp-pw').value = p; $('#imp-keep').checked = !!p; if (!importDlg.open) importDlg.showModal(); };
  all('header [data-act=import], #mydata [data-act=import]', (b) => b.addEventListener('click', openImport));
  importDlg.addEventListener('close', () => { if (gift) dropGift(); });
  $('#import-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const form = e.target, file = gift || $('#imp-file').files[0], msg = $('#imp-msg'), btn = $('#imp-go'); if (!file) return say(msg, '파일을 먼저 골라 주세요.', true);
    btn.disabled = true; say(msg, '파일을 읽고 있어요…');
    try {
      const pw = $('#imp-pw').value, recs = await GBCore.readFile(await file.arrayBuffer(), pw), s0 = S.get(), rows = GBRules.prepare(recs, s0.rules); if (!rows.length) throw new Error('파일에 거래 내역이 없어요.');
      const had = s0.tx.length, last = rows.reduce((m, r) => (r.date > m ? r.date : m), ''), mine = s0.tx.reduce((m, r) => (r.date > m ? r.date : m), '');
      if (had && last < mine) throw new Error(`이 파일은 ${ymd(last)}까지라 지금 내역(${ymd(mine)}까지)보다 오래됐어요. 새로 내보낸 파일인지 확인해 주세요.`);
      const gap = GBCore.gapBefore(s0.tx, rows), loss = GBCore.mergeLoss(s0.tx, rows); let keep = [], out;
      if (loss) { say(msg, ''); const a = await ask(loss); if (a === 'cancel') return say(msg, '넣지 않았어요. 기존 내역은 그대로예요.'); if (a === 'keep') keep = loss.gone.map((g) => g.pay); say(msg, '넣고 있어요…'); }
      await S.update((s) => { out = GBRules.merge(s.tx, recs, s.rules, keep); return { ...s, tx: out.rows, filePw: $('#imp-keep').checked ? pw : '', updated: new Date().toISOString() }; }, true);
      const ask5 = out.added.filter((r) => r.flag || r.review).length; form.reset(); say(msg, ''); await dropGift(); if (importDlg.open) importDlg.close();
      toast(`새 거래 ${out.added.length.toLocaleString('ko-KR')}건을 넣었어요 (${ymd(last)}까지).${ask5 ? ` 확인할 내역이 ${ask5}건 있어요. 관리 탭의 '검토 권장'에서 볼 수 있어요.` : ''}${gap ? ` 이전 내역(${ymd(gap)}까지)과 새 파일 사이가 비어 있어요.` : ''}`); scrollTo(0, 0);
    } catch (x) { console.error(x); say(msg, x.code && !/password|format|sheet|big/.test(x.code) ? '저장하지 못했어요. 인터넷을 확인하고 다시 해 주세요.' : x.message || '파일을 읽지 못했어요.', true); if (/password/.test(x.code || '')) { $('#imp-pw').focus(); $('#imp-pw').select(); } } finally { btn.disabled = false; }
  });
  all('[data-close]', (b) => b.addEventListener('click', () => b.closest('dialog').close()));

  /* ---------- 백업 ---------- */
  const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const keyOf = async (pw, salt, n) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: n }, await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  $('#backup-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const msg = $('#backup-msg'), pw = $('#backup-pw').value; if (pw.length < 4) return say(msg, '백업 비밀번호는 4자 이상으로 정해 주세요.', true);
    try {
      const { filePw, ...s } = S.get(), salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), body = new TextEncoder().encode(JSON.stringify({ app: 'gagyebu', v: 1, savedAt: new Date().toISOString(), ...s }));
      const data = b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyOf(pw, salt, 600000), body))), file = new File([JSON.stringify({ app: 'gagyebu', v: 1, locked: true, iter: 600000, salt: b64(salt), iv: b64(iv), data })], `가계부 백업 ${gb.today()}.json`, { type: 'application/json' });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
      $('#backup-pw').value = ''; await S.update((v) => ({ ...v, lastBackup: new Date().toISOString() })); say(msg, '잠근 백업을 만들었어요. 이 비밀번호를 잊으면 열 수 없어요.');
    } catch (x) { if (x.name !== 'AbortError') say(msg, '백업을 만들지 못했어요. 다시 해 주세요.', true); }
  });
  all('[data-act=restore]', (b) => b.addEventListener('click', () => { say($('#rst-msg'), ''); $('#rst-warn').hidden = !S.get().tx.length; restoreDlg.showModal(); }));
  $('#restore-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const msg = $('#rst-msg'), file = $('#rst-file').files[0]; if (!file) return say(msg, '파일을 골라 주세요.', true); const btn = e.target.querySelector('[type=submit]'); btn.disabled = true; say(msg, '불러오고 있어요…');
    try {
      let d; try { d = JSON.parse(await file.text()); } catch { throw Error('이 가계부에서 만든 파일이 아니에요.'); } if (d?.app !== 'gagyebu') throw Error('이 가계부에서 만든 파일이 아니에요.');
      if (d.locked) { if (!$('#rst-pw').value) throw Error('잠근 파일이에요. 파일 비밀번호를 넣어 주세요.'); try { d = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(d.iv) }, await keyOf($('#rst-pw').value, un64(d.salt), d.iter), un64(d.data)))); } catch { throw Error('파일 비밀번호가 맞지 않아요.'); } }
      const next = S.clean(d); if (!next.tx.length && !next.cash.length) throw Error('파일에 내역이 없어요.'); next.lastBackup = String(d.savedAt || '');
      await S.update((s) => ({ ...next, filePw: s.filePw }), true); e.target.reset(); say(msg, ''); restoreDlg.close(); toast(`불러왔어요 (${next.tx.length.toLocaleString('ko-KR')}건).`); scrollTo(0, 0);
    } catch (x) { say(msg, x.code ? '저장하지 못했어요. 인터넷을 확인하고 다시 해 주세요.' : x.message, true); } finally { btn.disabled = false; }
  });

  // AI로 상품명 붙이기
  const lb = { kind: $('#lb-kind'), prompt: $('#lb-prompt'), answer: $('#lb-answer'), pre: $('#lb-pre'), msg: $('#lb-msg'), apply: $('#lb-apply'), undo: $('#lb-undo') };
  let lbHits = [], lbBefore = null;
  const txs = () => dash.data('tx').data || [];
  const lbSites = () => [...Object.entries(GBCore.SHOPS).map(([k, v]) => ({ key: k, site: v })), ...S.get().sites.map((v) => ({ key: `my:${v.word}`, site: GBCore.siteOf(v), mine: true }))].map((o) => ({ ...o, n: GBCore.labelTargets(txs(), o.site).length }));
  const lbSite = () => lbSites().find((o) => o.key === lb.kind.value);
  const lbList = () => { const o = lbSite(); return o ? GBCore.labelTargets(txs(), o.site) : []; };
  const lbCats = () => gb.tax(S.get().edits).list('지출'); // 이름을 바꾸거나 새로 만든 항목도 쓴다
  const catName = (id) => gb.tax(S.get().edits).name('지출', id);
  const lbRead = () => {
    const { hits, miss } = GBCore.readLabels(lb.answer.value, lbList(), lbCats().map((c) => c.name));
    hits.forEach((h) => { const c = h.cat && lbCats().find((x) => x.name === h.cat); h.cat = c ? c.id : h.row.cat; }); lbHits = hits; lb.apply.disabled = !hits.length;
    lb.apply.textContent = hits.length ? `${hits.length}건에 상품명 붙이기` : '상품명 붙이기';
    lb.pre.hidden = !hits.length; lb.pre.replaceChildren(...hits.slice(0, 5).map((h) => { const li = document.createElement('li'); li.textContent = `${ymd(h.row.date)} · ${gb.won(h.row.amt)}원 → ${h.sub} (${catName(h.cat)})`; return li; }), ...(hits.length > 5 ? [Object.assign(document.createElement('li'), { textContent: `외 ${hits.length - 5}건` })] : []));
    say(lb.msg, !lb.answer.value.trim() ? '' : !hits.length ? '날짜와 금액이 맞는 결제를 찾지 못했어요. AI에게 형식을 지켜 다시 답해 달라고 해 주세요.' : miss.length ? `${miss.length}줄은 맞는 결제가 없어 건너뛰어요.` : '', !hits.length);
  };
  let lbPick = '', lbAdding = false; // lbAdding: '다른 곳 더하기'를 직접 골랐을 때만 참
  const lbShow = () => {
    // 내 내역에 있는 곳만 고를 수 있게 하고, 없는 곳은 직접 더한다
    const list = lbSites().filter((o) => o.n || o.mine || o.key === lbPick); if (!lbAdding && !list.some((o) => o.key === lbPick)) lbPick = list.length ? list[0].key : '+';
    lb.kind.replaceChildren(...list.map((o) => new Option(`${o.site.title} (${o.n}건)`, o.key)), new Option('다른 곳 더하기…', '+')); lb.kind.value = lbPick;
    const add = lbPick === '+', o = lbSite(), v = add ? [] : lbList();
    $('#lb-add').hidden = !add; $('#lb-steps').hidden = add; $('#lb-del').hidden = !(o && o.mine);
    $('#lb-names').replaceChildren(...GBCore.hardNames(txs(), S.get().sites).map((h) => { const p = new Option(`${h.n}건 · ${gb.won(h.amt)}원`, h.name); return p; }));
    lb.prompt.value = v.length ? GBCore.labelPrompt(v, o.site, lbCats().map((c) => c.name)) : add ? '' : '이름을 붙일 결제가 없어요.'; $('#lb-copy').disabled = !v.length;
  };
  const lbFind = () => { const word = $('#lb-word').value.trim(), v = word.length >= 2 ? GBCore.labelTargets(txs(), GBCore.siteOf({ word })) : []; $('#lb-found').textContent = word.length < 2 ? '' : v.length ? `${v.length}건을 찾았어요.` : '이 이름으로 찍힌 결제가 없어요.'; return v.length; };
  $('#lb-word').addEventListener('input', lbFind);
  $('#lb-add').addEventListener('submit', async (e) => {
    e.preventDefault(); if (!lbFind()) return; const word = $('#lb-word').value.trim(), site = { word, where: $('#lb-where').value.trim(), abroad: $('#lb-abroad').checked ? 1 : 0 };
    lbPick = `my:${word}`; lbAdding = false; try { await S.update((s) => ({ ...s, sites: [...s.sites.filter((v) => v.word !== word), site] })); e.target.reset(); $('#lb-found').textContent = ''; } catch { lbPick = '+'; lbAdding = true; $('#lb-found').textContent = '저장하지 못했어요.'; }
  });
  $('#lb-del').addEventListener('click', async () => { const o = lbSite(); if (!o || !o.mine) return; try { await S.update((s) => ({ ...s, sites: s.sites.filter((v) => `my:${v.word}` !== o.key) })); } catch { say(lb.msg, '저장하지 못했어요.', true); } });
  dash.onData(lbShow); lb.kind.addEventListener('change', () => { lbPick = lb.kind.value; lbAdding = lbPick === '+'; lbShow(); lbRead(); }); lb.answer.addEventListener('input', lbRead);
  $('#lb-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(lb.prompt.value); say(lb.msg, '복사했어요. AI에게 붙여 넣어 주세요.'); } catch { lb.prompt.focus(); lb.prompt.select(); say(lb.msg, '자동으로 복사하지 못했어요. 글을 선택해 두었으니 직접 복사해 주세요.', true); } });
  lb.apply.addEventListener('click', async () => {
    const hits = lbHits; if (!hits.length) return; const ids = new Set(hits.map((h) => h.row.ekey)); let before;
    try {
      await S.update((s) => { before = s.edits.filter((e) => ids.has(e.id)); return { ...s, edits: [...s.edits.filter((e) => !ids.has(e.id)), ...new Map(hits.map((h) => [h.row.ekey, { id: h.row.ekey, cat: h.cat, sub: h.sub, name: h.row.name, ts: Date.now() }])).values()] }; });
      lbBefore = { ids, before }; lb.answer.value = ''; lbRead(); lb.undo.hidden = false; say(lb.msg, `${hits.length}건에 상품명을 붙였어요.`);
    } catch { say(lb.msg, '저장하지 못했어요. 다시 시도해 주세요.', true); }
  });
  lb.undo.addEventListener('click', async () => { const u = lbBefore; if (!u) return; try { await S.update((s) => ({ ...s, edits: [...s.edits.filter((e) => !u.ids.has(e.id)), ...u.before] })); lbBefore = null; lb.undo.hidden = true; say(lb.msg, '되돌렸어요.'); } catch { say(lb.msg, '되돌리지 못했어요.', true); } });

  const picks = document.querySelectorAll('[data-theme-set]'), mark = () => picks.forEach((b) => { const on = b.dataset.themeSet === GBTheme.get(); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('gb-btn2', !on); });
  picks.forEach((b) => b.addEventListener('click', () => { GBTheme.set(b.dataset.themeSet); mark(); })); mark();

  /* ---------- 상태와 안내 ---------- */
  dash.onData(() => {
    const s = S.get(), ds = s.tx.map((r) => r.date).sort(), lo = ds[0] || '', hi = ds[ds.length - 1] || '';
    $('#data-state').textContent = `${s.tx.length.toLocaleString('ko-KR')}건 · ${ymd(lo)} ~ ${ymd(hi)}`; const days = s.lastBackup ? Math.floor((Date.now() - Date.parse(s.lastBackup)) / 864e5) : null;
    $('#backup-state').textContent = `비밀번호를 잊거나 저장소에 문제가 생겼을 때 쓰는 파일이에요. ${days == null ? '아직 백업이 없어요.' : days < 1 ? '마지막 백업: 오늘' : `마지막 백업: ${days}일 전`}`;
    $('#dev-state').textContent = `${S.user()?.email || ''} · ${S.isKept() ? '이 기기에서는 비밀번호를 묻지 않아요. 다른 사람과 같이 쓰는 기기라면 잠가 주세요.' : '새로 열 때마다 비밀번호를 물어요.'}`;
    all('.gb-rfrom, .gb-rto', (i) => { i.min = lo.slice(0, 7); i.max = hi.slice(0, 7); });
    $('#notices').replaceChildren(...GBRules.cardCheck(s.tx, s.rules).slice(0, 3).map(({ why: w, r }) => { const d = document.createElement('div'), p = document.createElement('p'), b = document.createElement('b'); d.className = 'gb-notice'; b.textContent = w === 'new' ? `처음 보는 카드대금: ${r.name}` : `쓴 내역이 없는 카드대금: ${r.name}`; p.append(b, ` ${ymd(r.date)}에 ${gb.won(r.amt)}원이 나갔어요. 뱅크샐러드에서 카드 연결이 끊기지 않았는지 확인해 주세요.`); d.append(p); return d; }));
  });
  let w = 0; new ResizeObserver(() => { const n = document.documentElement.clientWidth; if (n === w) return; w = n; if (!document.querySelector('.gb-editor')) dash.paint(); }).observe(document.documentElement);
  S.start(show);
})();
