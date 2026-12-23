{
// 가계부 '항목 정리' (index.html의 window.gb를 쓴다)
 // ---- 항목 정리 ----
 const cm = gb.cm = { kind: '지출', cur: null, grouped: true, q: '', sub: '', sort: 'amt', sel: new Set(), open: new Set(), more: 0, mode: null, pick: [], draft: '', err: '', msg: '', undo: [], busy: false, drag: null, last: null, span: 0, wide: true };
 const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
 const btn = (t, cls, fn) => { const b = el('button', cls, t); b.type = 'button'; b.addEventListener('click', fn); return b; };
 const LOCK = '확인 필요', OUT = '내부 이체', NEW = '__new';
 const T = () => gb.tax(dash.data('edits').data);
 const cmShown = () => { const s = document.getElementById('catman'); return !!s && s.open && !s.closest('.gb-off'); };
 const cmDraw = (...n) => (n.length ? n : ['cm-cats', 'cm-head', 'cm-panel', 'cm-sub', 'cm-list', 'cm-bar', 'cm-gone']).forEach((x) => dash.draw(x));
 const cmAll = () => { // 모든 내역 (한 번 계산한 것은 다시 쓴다)
  const t = dash.data('tx').data, c = dash.data('cash').data, e = dash.data('edits').data;
  if (!cm.c || cm.c.t !== t || cm.c.ca !== c || cm.c.e !== e) cm.c = { t, ca: c, e, rows: gb.merge(t || [], c || [], e || []).map((r) => ({ ...r, k: r.cash ? r.id : gb.hkey(r), g: `${r.kind0 || r.kind}|${gb.baseName(r.name)}` })) };
  return cm.c.rows;
 };
 const cmKind = () => cmAll().filter((r) => r.kind === cm.kind);
 // 1·3·6개월과 1년은 위에서 고른 달까지. 보는 범위일 뿐이고, 이름 바꾸기·합치기·삭제는 늘 전체 기간에 적용한다
 const cmFrom = () => { if (!cm.span) return ''; let m = dash.params().month; for (let i = 1; i < cm.span; i++) m = gb.prevMonth(m); return m; };
 const cmIn = () => { if (!cm.span) return cmKind(); const a = cmFrom(), b = dash.params().month; return cmKind().filter((r) => r.month >= a && r.month <= b); };
 const cmOutside = (keys) => { // 묶음을 통째로 골랐을 때, 보고 있는 기간 밖에 있는 같은 이름
  if (!cm.span || !cm.grouped) return [];
  const all = cmKind().filter((r) => !r.cash), inside = new Set(cmIn().map((r) => r.k));
  return d3.groups(all.filter((r) => keys.has(r.k)), (r) => r.g).flatMap(([g, v]) => {
   const c = new Set(v.map((r) => r.cid)), same = all.filter((r) => r.g === g && c.has(r.cid));
   return same.filter((r) => inside.has(r.k)).every((r) => keys.has(r.k)) ? same.filter((r) => !keys.has(r.k)) : [];
  });
 };
 const cmWide = (keys) => (cm.wide ? new Set([...keys, ...cmOutside(keys).map((r) => r.k)]) : keys);
 const cmCats = (kind) => { // 쓰는 항목 + 직접 입력에만 있는 항목
  const list = [...T().list(kind)], has = new Set(list.map((x) => x.id));
  cmAll().forEach((r) => { if (r.kind === kind && !has.has(r.cid)) { has.add(r.cid); list.push({ id: r.cid, name: r.cat }); } });
  return [...list.filter((x) => x.id !== LOCK), ...list.filter((x) => x.id === LOCK)];
 };
 const cmName = (id) => (id === OUT ? OUT : (cmCats(cm.kind).find((x) => x.id === id) || { name: id }).name);
 const cmRows = () => { // 지금 목록에 보이는 내역
  const q = cm.q.toLowerCase().replace(/\s+/g, '');
  return cmIn().filter((r) => (cm.cur == null || r.cid === cm.cur) && (!cm.sub || (r.sub || '세부 없음') === cm.sub) && (!q || [r.name, r.sub, r.pay, String(Math.abs(r.amt))].some((t) => String(t || '').toLowerCase().replace(/\s+/g, '').includes(q))));
 };
 const sumOf = (v) => d3.sum(v, (r) => Number(r.amt));
 const jong = (w) => { const c = w.charCodeAt(w.length - 1) - 44032; return c >= 0 && c < 11172 ? c % 28 : 0; };
 const ro = (w) => `'${w}'${jong(w) && jong(w) !== 8 ? '으로' : '로'}`, eul = (w) => `'${w}'${jong(w) ? '을' : '를'}`;
 const day = (r) => `${r.date.slice(2, 4)}.${Number(r.date.slice(5, 7))}.${Number(r.date.slice(8, 10))}`;

 // 저장
 const cmDo = async (fn) => {
  if (cm.busy) return false;
  const s = dash.data('edits');
  if (s.status !== 'ok' || s.truncated) { cm.msg = '저장된 분류를 다 불러오지 못해서 지금은 바꿀 수 없어요. 새로 고친 뒤 다시 해 주세요.'; cmDraw('cm-bar'); return false; }
  cm.busy = true;
  const back = [];
  try { await fn(back); cm.undo.push(back); return true; }
  catch { for (const b of back.reverse()) { try { await b(); } catch {} } cm.msg = '저장되지 않았어요. 다시 시도해 주세요.'; return false; }
  finally { cm.busy = false; cmDraw(); undoBtn(); }
 };
 const undoBtn = () => document.querySelectorAll('.cm-undo').forEach((b) => { b.disabled = !cm.undo.length; });
 const undo = async () => {
  const back = cm.undo.pop(); if (!back || cm.busy) return;
  cm.busy = true;
  try { for (const b of [...back].reverse()) await b(); cm.msg = '되돌렸어요.'; } catch { cm.msg = '되돌리지 못했어요. 다시 시도해 주세요.'; cm.undo.push(back); }
  cm.busy = false; cmDraw(); undoBtn();
 };
 const saveTax = async (back, change) => { // 항목 목록은 문서 하나에 통째로 둔다
  const { db, base } = await gb.editPath(), doc = db.doc(`${base}/cats`), old = (dash.data('edits').data || []).find((e) => e && e.id === 'cats');
  const t = gb.tax.copy(dash.data('edits').data); change(t);
  await doc.set({ type: 'cats', json: JSON.stringify(t), ts: Date.now() });
  back.push(() => (old ? doc.set({ type: 'cats', json: old.json, ts: Date.now() }) : doc.delete()));
 };
 const entry = (t, kind, id) => { let x = t[kind].find((y) => y.id === id); if (!x) { x = { id, name: gb.tax(dash.data('edits').data).name(kind, id) }; t[kind].push(x); } return x; };
 const badName = (name, kind, self) => {
  const n = name.trim();
  if (!n) return '이름을 적어 주세요.';
  if ([LOCK, OUT, '전체'].includes(n)) return '이 이름은 쓸 수 없어요.';
  return cmCats(kind).some((x) => x.id !== self && x.name === n) ? 'dup' : '';
 };
 const newId = (kind, name) => { const t = T(); return t.known(kind, name) || cmAll().some((r) => r.cat0 === name || r.cid === name) ? `${name}#${Date.now().toString(36)}` : name; };
 gb.addCat = async (back, kind, name) => { const id = newId(kind, name.trim()); await saveTax(back, (t) => { t[kind].push({ id, name: name.trim() }); }); return id; };
 const followSel = (from, to) => { const c = dash.params().cats; if (Array.isArray(c) && c.includes(from)) dash.setParams({ cats: [...new Set(c.map((x) => (x === from ? to : x)))] }); };

 // 옮기기. 같은 이름을 전부 고르면 이름 규칙으로 저장해서 앞으로 들어올 내역에도 적용하고, 일부만 고르면 그 건만 옮긴다
 gb.manyUse = /송금 내역|쿠팡(?!이츠)|카카오|네이버페이|토스/;
 gb.plan = (keys, grouped) => {
  const all = cmAll(), pick = all.filter((r) => keys.has(r.k)), names = [], rows = [], cash = [];
  let part = 0;
  d3.groups(pick, (r) => (r.cash ? 'cash' : r.g)).forEach(([g, v]) => {
   if (g === 'cash') { cash.push(...v); return; }
   const whole = all.filter((r) => !r.cash && r.g === g).every((r) => keys.has(r.k));
   if (grouped && whole && !gb.manyUse.test(v[0].name)) names.push([v[0].kind0 || v[0].kind, gb.baseName(v[0].name)]);
   else { rows.push(...new Set(v.map((r) => r.k))); if (grouped) part++; }
  });
  return { pick, names, rows, cash, part };
 };
 gb.move = async (keys0, target, newName) => {
  const keys = cmWide(keys0), kind = cm.kind, p = gb.plan(keys, cm.grouped);
  if (!p.pick.length) return;
  const n = new Set(p.pick.map((r) => r.name)).size, what = n === 1 ? `'${p.pick[0].name}' ${p.pick.length}건` : `${n}개 이름 ${p.pick.length}건`;
  const label = target === NEW ? newName.trim() : cmName(target);
  const ok = await cmDo(async (back) => {
   const id = target === NEW ? await gb.addCat(back, kind, newName) : target, { db, base } = await gb.editPath();
   if (p.names.length || p.rows.length) {
    const doc = db.doc(`${base}/p${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`);
    back.push(() => doc.delete());
    await doc.set({ type: 'pack', kind, to: id, names: JSON.stringify(p.names), rows: JSON.stringify(p.rows), ts: Date.now() });
   }
   if (id !== OUT) for (const r of p.cash) {
    const { base: cb } = await gb.cashPath(), { id: cid, ...row } = dash.data('cash').data.find((c) => `c-${c.id}` === r.id), doc = db.doc(`${cb}/${cid}`);
    await doc.set({ ...row, cat: id }); back.push(() => doc.set(row));
   }
  });
  if (!ok) return;
  cm.sel.clear(); cm.last = null;
  cm.msg = `${what}을 ${ro(label)} 옮겼어요.${p.names.length ? ' 앞으로 들어올 같은 이름도 여기로 와요.' : ''}${p.part ? ` ${p.part}개 이름은 고른 건만 옮겼고, 앞으로 들어올 내역은 원래 항목으로 가요.` : ''}`;
  cmDraw();
 };

 const targetSelect = (cur, on) => {
  const s = el('select', 'gb-select'); s.setAttribute('aria-label', '옮길 항목');
  s.append(new Option('어디로 옮길까요?', ''), ...cmCats(cm.kind).filter((x) => x.id !== cur).map((x) => new Option(x.name, x.id)), new Option('＋ 새 항목 만들기', NEW), new Option('내부 이체 (합계에서 빼기)', OUT));
  s.addEventListener('change', () => on(s.value)); return s;
 };
 const nameInput = (value, ph, enter) => {
  const i = el('input', 'cm-in'); i.value = value; i.placeholder = ph; i.maxLength = 20; i.setAttribute('aria-label', ph);
  i.addEventListener('input', () => { cm.draft = i.value; });
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); enter(); } if (e.key === 'Escape') setMode(null); });
  return i;
 };
 const setMode = (m, draft) => { cm.mode = m; cm.draft = draft || ''; cm.err = ''; if (m !== 'merge') cm.pick = []; if (m) cm.msg = ''; cmDraw(); if (m) focusIn(); };
 const focusIn = () => setTimeout(() => { const i = document.querySelector('#catman .cm-pbox .cm-in'); if (i) { i.focus(); i.select(); } }, 0);

 const newCat = async () => {
  const name = cm.draft, bad = badName(name, cm.kind), keys = cm.keys;
  if (bad) { cm.err = bad === 'dup' ? '이미 있는 항목이에요. 그 항목을 골라 옮겨 주세요.' : bad; cmDraw('cm-head', 'cm-panel'); focusIn(); return; }
  cm.mode = null; cm.keys = null;
  if (keys && keys.size) { await gb.move(keys, NEW, name); return; }
  let id; if (await cmDo(async (b) => { id = await gb.addCat(b, cm.kind, name); })) { cm.msg = `'${name.trim()}' 항목을 만들었어요. 내역을 끌어다 놓으면 돼요.`; cmDraw(); }
 };
 const rename = async () => {
  const id = cm.cur, old = cmName(id), name = cm.draft.trim(), bad = badName(name, cm.kind, id);
  if (name === old) { setMode(null); return; }
  if (bad === 'dup') { cm.pick = [cmCats(cm.kind).find((x) => x.name === name).id, id]; cm.mode = 'merge'; cm.err = '같은 이름의 항목이 이미 있어요. 합칠까요?'; cmDraw(); return; }
  if (bad) { cm.err = bad; cmDraw('cm-head', 'cm-panel'); focusIn(); return; }
  cm.mode = null;
  if (await cmDo((b) => saveTax(b, (t) => { entry(t, cm.kind, id).name = name; }))) { followSel(old, name); cm.msg = `'${old}'의 이름을 ${ro(name)} 바꿨어요.`; cmDraw(); }
 };
 const merge = async () => {
  const [keep, ...rest] = cm.pick, name = cm.draft.trim(), dup = cmCats(cm.kind).some((x) => !cm.pick.includes(x.id) && x.name === name);
  if (!rest.length) { cm.err = '두 개 이상 골라 주세요.'; cmDraw('cm-head', 'cm-panel'); return; }
  if (!name || [LOCK, OUT, '전체'].includes(name) || dup) { cm.err = dup ? '합치지 않는 항목 중에 같은 이름이 있어요.' : '쓸 수 있는 이름을 적어 주세요.'; cmDraw('cm-head', 'cm-panel'); return; }
  const olds = cm.pick.map(cmName);
  if (await cmDo((b) => saveTax(b, (t) => { rest.forEach((id) => { entry(t, cm.kind, id).to = keep; }); entry(t, cm.kind, keep).name = name; }))) {
   cm.mode = null; cm.pick = []; cm.cur = keep; olds.forEach((o) => followSel(o, name)); cm.msg = `${olds.map((o) => `'${o}'`).join(', ')} 항목을 '${name}' 하나로 합쳤어요.`; cmDraw();
  }
 };
 const remove = async (to) => {
  const id = cm.cur, old = cmName(id), n = cmKind().filter((r) => r.cid === id).length;
  cm.mode = null;
  if (await cmDo((b) => saveTax(b, (t) => { entry(t, cm.kind, to); entry(t, cm.kind, id).to = to; }))) { cm.cur = to; followSel(old, cmName(to)); cm.msg = `${eul(old)} 지우고 ${n ? `${n}건을 '${cmName(to)}'에 넣었어요.` : '정리했어요.'}`; cmDraw(); }
 };
 const revive = async (x) => {
  const taken = cmCats(cm.kind).some((y) => y.name === x.name), name = taken ? `${x.name} 2` : x.name;
  if (await cmDo((b) => saveTax(b, (t) => { const e = entry(t, cm.kind, x.id); delete e.to; e.name = name; }))) { cm.msg = `'${name}' 항목을 되살렸어요.`; cm.cur = x.id; cmDraw(); }
 };
 const togglePick = (id) => { if (id === LOCK) return; const was = cm.pick.map(cmName); cm.pick = cm.pick.includes(id) ? cm.pick.filter((x) => x !== id) : [...cm.pick, id]; if (!cm.draft || was.includes(cm.draft)) cm.draft = cm.pick.length ? cmName(cm.pick[0]) : ''; cm.err = ''; cmDraw('cm-cats', 'cm-head', 'cm-panel'); };

 const catCard = (x, st, dock) => {
  const b = el('button', 'cm-cat' + (st && !dock ? '' : '')); b.type = 'button';
  if (cm.mode === 'merge' && !dock) { const c = el('input'); c.type = 'checkbox'; c.checked = cm.pick.includes(x.id); c.tabIndex = -1; c.disabled = x.id === LOCK; b.append(c); b.setAttribute('aria-pressed', String(c.checked)); }
  if (dock) b.append(x.name); else b.append(el('b', '', x.name), el('small', '', st ? `${st.n}건 ${gb.man2(st.amt)}` : '0건'));
  b.dataset.drop = x.id; return b;
 };
 dash.draw('cm-cats', (box) => {
  if (!cmShown()) return;
  const s = dash.data('tx'); if (!gb.status(box, s, '항목')) return;
  const rows = cmIn(), by = d3.rollup(rows, (v) => ({ n: v.length, amt: sumOf(v) }), (r) => r.cid), cats = cmCats(cm.kind), keep = box.scrollTop;
  if (cm.cur != null && !cats.some((x) => x.id === cm.cur)) cm.cur = null;
  const all = btn('', 'cm-cat all' + (cm.cur == null && cm.mode !== 'merge' ? ' on' : ''), () => { if (cm.mode === 'merge') return; cm.cur = null; cm.sub = ''; cm.more = 0; cm.mode = null; cmDraw(); });
  all.append(el('b', '', '전체'), el('small', '', `${rows.length}건`));
  const add = btn('＋ 새 항목', 'cm-cat new', () => { cm.keys = cm.sel.size ? new Set(cm.sel) : null; setMode('new'); }); add.dataset.drop = NEW;
  const sorted = [...cats].sort((a, b) => ((a.id === LOCK) - (b.id === LOCK)) || ((by.get(b.id) || { amt: 0 }).amt - (by.get(a.id) || { amt: 0 }).amt));
  box.replaceChildren(all, ...sorted.map((x) => {
   const b = catCard(x, by.get(x.id)); if (cm.cur === x.id && cm.mode !== 'merge') b.classList.add('on'); if (cm.pick.includes(x.id)) b.classList.add('on');
   b.addEventListener('click', () => { if (cm.skip) return; if (cm.mode === 'merge') togglePick(x.id); else { cm.cur = x.id; cm.sub = ''; cm.more = 0; cm.mode = null; cm.err = ''; cmDraw(); } });
   if (x.id !== LOCK) b.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0 && cm.mode !== 'merge') startDrag(e, { cat: x.id, label: `${x.name} 합치기` }); });
   return b;
  }), add);
  box.scrollTop = keep;
 });
 dash.draw('cm-head', (box) => {
  if (!cmShown()) return;
  const rows = cmIn().filter((r) => cm.cur == null || r.cid === cm.cur), name = cm.cur == null ? '전체' : cmName(cm.cur), lock = cm.cur == null || cm.cur === LOCK;
  const kids = [el('h3', '', name), el('small', '', `${cm.span ? `${cm.span > 1 ? `${gb.monthLabel(cmFrom())} ~ ` : ''}${gb.monthLabel(dash.params().month)} · ` : ''}${rows.length}건 · ${gb.won(sumOf(rows))}원`)];
  if (!lock && !cm.mode) kids.push(el('span', 'cm-acts', btn('이름 바꾸기', 'gb-linkbtn', () => setMode('rename', name)), btn('합치기', 'gb-linkbtn', () => { cm.pick = [cm.cur]; setMode('merge', name); }), btn('삭제', 'gb-linkbtn', () => setMode('delete'))));
  box.replaceChildren(...kids);
 });
 dash.draw('cm-panel', (box) => {
  if (!cmShown()) return;
  const rows = cmKind().filter((r) => r.cid === cm.cur), name = cm.cur == null ? '' : cmName(cm.cur), kids = [];
  const err = () => (cm.err ? [el('p', 'err', cm.err)] : []), cancel = () => btn('취소', 'gb-linkbtn', () => { cm.keys = null; setMode(null); });
  if (cm.mode === 'rename') kids.push(el('div', 'cm-panel', nameInput(cm.draft, '새 이름', rename), btn('저장', 'gb-btn', rename), cancel(), ...err()));
  if (cm.mode === 'new') { const n = cm.keys ? cm.keys.size : 0; kids.push(el('div', 'cm-panel', el('p', '', n ? '새 항목을 만들고 고른 내역을 넣어요.' : '새 항목을 만들어요.'), nameInput(cm.draft, '새 항목 이름', newCat), btn(n ? '만들고 옮기기' : '만들기', 'gb-btn', newCat), cancel(), ...err())); }
  if (cm.mode === 'delete') {
   const s = targetSelect(cm.cur, () => {}); [...s.options].forEach((o) => { if (['', NEW, OUT].includes(o.value)) o.remove(); });
   const opt = [...s.options].map((o) => o.value); s.value = opt.includes('기타') ? '기타' : opt.includes('기타 수입') ? '기타 수입' : opt[0];
   kids.push(el('div', 'cm-panel', el('p', '', rows.length ? `'${name}'에 있는 ${rows.length}건을 어디로 옮기고 지울까요? 앞으로 ${ro(name)} 분류될 내역도 그쪽으로 가요.` : `이 항목은 비어 있어요. 앞으로 들어올 내역은 어디로 보낼까요?`), s, btn('옮기고 삭제', 'gb-btn', () => remove(s.value)), cancel(), ...err()));
  }
  if (cm.mode === 'merge') {
   const v = cmKind().filter((r) => cm.pick.includes(r.cid));
   kids.push(el('div', 'cm-panel', el('p', '', cm.pick.length ? `${cm.pick.map(cmName).join(' + ')} · ${v.length}건 ${gb.won(sumOf(v))}원` : '합칠 항목을 목록에서 두 개 이상 눌러 주세요.'), nameInput(cm.draft, '합친 뒤 이름', merge), btn('합치기', 'gb-btn', merge), cancel(), ...err()));
  }
  box.replaceChildren(...kids);
 });
 dash.draw('cm-sub', (s) => {
  if (!cmShown()) return;
  const v = d3.rollups(cmIn().filter((r) => cm.cur == null || r.cid === cm.cur), (x) => x.length, (r) => r.sub || '세부 없음').sort((a, b) => b[1] - a[1]).slice(0, 40);
  if (cm.sub && !v.some(([k]) => k === cm.sub)) cm.sub = '';
  s.replaceChildren(new Option('모든 세부 분류', ''), ...v.map(([k, n]) => new Option(`${k.length > 16 ? `${k.slice(0, 15)}…` : k} (${n})`, k))); s.value = cm.sub;
  s.onchange = () => { cm.sub = s.value; cm.more = 0; cmDraw('cm-list'); };
 });
 const pickRow = (keys, on, i, shift) => {
  if (shift && cm.last != null && cm.vis) { const [a, b] = [cm.last, i].sort((x, y) => x - y); cm.vis.slice(a, b + 1).forEach((ks) => ks.forEach((k) => cm.sel.add(k))); }
  else keys.forEach((k) => (on ? cm.sel.add(k) : cm.sel.delete(k)));
  cm.last = i; cm.msg = ''; cmDraw('cm-list', 'cm-bar');
 };
 dash.draw('cm-list', (box) => {
  if (!cmShown()) return;
  const s = dash.data('tx'); if (!gb.status(box, s, '내역')) return;
  const rows = cmRows();
  if (!rows.length) { box.replaceChildren(el('p', 'gb-empty', cm.q || cm.sub ? '찾는 내역이 없어요.' : cm.span ? '이 기간에는 내역이 없어요.' : '아직 비어 있어요. 다른 항목의 내역을 여기로 끌어다 놓으세요.')); return; }
  const wrap = (v, key) => ({ key, v, keys: [...new Set(v.map((r) => r.k))], amt: sumOf(v), n: v.length, date: d3.max(v, (r) => r.date), name: cm.grouped && !v[0].cash ? gb.baseName(v[0].name) : v[0].name });
  const gs = (cm.grouped ? d3.groups(rows, (r) => (r.cash ? r.k : r.g)).map(([k, v]) => wrap(v, k)) : rows.map((r, i) => wrap([r], `${r.k}${i}`)))
   .sort((a, b) => (cm.sort === 'n' ? b.n - a.n || b.amt - a.amt : cm.sort === 'date' ? d3.descending(a.date, b.date) : cm.sort === 'name' ? a.name.localeCompare(b.name, 'ko') : b.amt - a.amt));
  const max = 60 + cm.more, list = gs.slice(0, max); cm.vis = [];
  const line = (g, sub) => {
   const i = cm.vis.push(g.keys) - 1, have = g.keys.filter((k) => cm.sel.has(k)).length, on = have === g.keys.length;
   const c = el('input'); c.type = 'checkbox'; c.checked = on; c.indeterminate = have > 0 && !on; c.setAttribute('aria-label', `${g.name} 고르기`);
   c.addEventListener('click', (e) => { e.stopPropagation(); pickRow(g.keys, !on, i, e.shiftKey); });
   const r = g.v[0], cats = cm.cur == null ? [...new Set(g.v.map((x) => x.cat))] : [], memos = d3.rollups(g.v, (x) => x.length, gb.memo).sort((a, b) => b[1] - a[1]).map(([k]) => k).filter((k, j, l) => k && (k !== '환불·취소' || l.length === 1));
   const meta = g.n > 1 ? [cats.length > 1 ? `${cats[0]} 외 ${cats.length - 1}` : cats[0], `최근 ${day({ date: g.date })}`, memos.slice(0, 2).join(', ')] : [cats[0], day(r), memos[0], sub || !cm.grouped ? r.pay : ''];
   const grip = el('span', 'cm-grip', '⠿'); grip.setAttribute('aria-hidden', 'true');
   const row = el('div', `cm-row${on ? ' sel' : ''}${sub ? ' sub' : ''}${g.n === 1 && gb.isBig(r) ? ' gb-hi' : ''}`, c, grip, el('span', 'cm-nm', el('b', '', sub ? day(r) : g.name), el('small', '', (sub ? [r.name === g.name ? '' : r.name, memos[0], r.pay] : meta).filter(Boolean).join(' · '))), el('span', 'cm-amt', gb.won(g.amt)));
   if (!sub && g.n > 1) { const x = btn(`${g.n}건 ${cm.open.has(g.key) ? '▴' : '▾'}`, 'cm-x', (e) => { e.stopPropagation(); if (cm.open.has(g.key)) cm.open.delete(g.key); else cm.open.add(g.key); cmDraw('cm-list'); }); x.setAttribute('aria-expanded', String(cm.open.has(g.key))); row.append(x); } else row.append(el('span', 'cm-x', sub || !cm.grouped ? '' : '1건'));
   row.addEventListener('click', (e) => { if (!cm.skip) pickRow(g.keys, !on, i, e.shiftKey); });
   row.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, input') || (e.pointerType === 'mouse' ? e.button !== 0 : !e.target.closest('.cm-grip'))) return;
    const keys = have ? new Set(cm.sel) : new Set(g.keys); startDrag(e, { keys, label: (() => { const w = cmWide(keys), v = cmAll().filter((x) => w.has(x.k)), n = new Set(v.map((x) => x.name)).size; return n > 1 ? `${n}개 이름 ${v.length}건` : `${v[0].name} ${v.length}건`; })() });
   });
   return row;
  };
  const every = [...new Set(gs.flatMap((g) => g.keys))], all = every.every((k) => cm.sel.has(k)), top = el('label', 'cm-row top');
  const tc = el('input'); tc.type = 'checkbox'; tc.checked = all; tc.indeterminate = !all && every.some((k) => cm.sel.has(k));
  tc.addEventListener('change', () => { every.forEach((k) => (all ? cm.sel.delete(k) : cm.sel.add(k))); cm.msg = ''; cmDraw('cm-list', 'cm-bar'); });
  top.append(tc, '', el('span', 'cm-nm', `여기 있는 것 모두 고르기 (${cm.grouped ? `${gs.length}개 이름 · ` : ''}${rows.length}건)`), el('span', 'cm-amt', gb.won(sumOf(rows))), el('span', 'cm-x')); top.firstChild.after(el('span'));
  const kids = [top];
  list.forEach((g) => { kids.push(line(g)); if (g.n > 1 && cm.open.has(g.key)) [...g.v].sort((a, b) => d3.descending(a.date, b.date)).forEach((r) => kids.push(line({ ...wrap([r], r.k), name: g.name }, true))); });
  if (gs.length > max) { const m = btn(`${gs.length - max}개 더 보기`, 'gb-morebtn', () => { cm.more += 200; cmDraw('cm-list'); }); kids.push(m); }
  box.replaceChildren(...kids);
 });
 dash.draw('cm-bar', (box) => {
  box.classList.toggle('drag', !!(cm.drag && cm.drag.keys));
  if (!cmShown()) return;
  const v = cmAll().filter((r) => cm.sel.has(r.k)), dragging = cm.drag && cm.drag.keys;
  if (!v.length && !dragging) { box.replaceChildren(...(cm.msg ? [el('div', 'cm-barin', el('span', '', cm.msg), ...(cm.undo.length && !/되돌|않았|없어요\. 새로/.test(cm.msg) ? [btn('되돌리기', 'gb-btn gb-btn2', undo)] : []), btn('닫기', 'gb-linkbtn', () => { cm.msg = ''; cmDraw('cm-bar'); }))] : [])); return; }
  const dock = el('div', 'cm-dock', ...cmCats(cm.kind).map((x) => catCard(x, null, true))), plus = el('button', 'cm-cat new', '＋ 새 항목'); plus.dataset.drop = NEW; dock.append(plus);
  if (dragging && !v.length) { box.replaceChildren(el('div', 'cm-barin only', dock)); return; }
  const names = new Set(v.map((r) => r.name)).size, s = targetSelect(cm.sel.size && new Set(v.map((r) => r.cid)).size === 1 ? v[0].cid : null, () => {});
  const go = btn('옮기기', 'gb-btn cm-act', () => { if (s.value === NEW) { cm.keys = new Set(cm.sel); setMode('new'); const h = document.querySelector('#catman .cm-headrow'); if (h) h.scrollIntoView({ block: 'center' }); } else if (s.value) gb.move(new Set(cm.sel), s.value); });
  s.classList.add('cm-act');
  const out = cmOutside(cm.sel), wide = [];
  if (out.length) { const c = el('input'); c.type = 'checkbox'; c.checked = cm.wide; c.addEventListener('change', () => { cm.wide = c.checked; cmDraw('cm-bar'); }); wide.push(el('label', 'gb-check cm-act', c, ` 이 기간 밖의 같은 이름 ${out.length}건도 함께`)); }
  box.replaceChildren(el('div', 'cm-barin', el('span', '', el('b', '', `${names}개 이름 · ${v.length}건`), ` ${gb.won(sumOf(v))}원`), ...wide, s, go, btn('선택 해제', 'gb-linkbtn cm-act', () => { cm.sel.clear(); cmDraw('cm-list', 'cm-bar'); }), ...(cm.msg ? [el('small', '', cm.msg)] : []), dock));
 });
 dash.draw('cm-gone', (box) => {
  if (!cmShown()) return;
  const gone = T().gone(cm.kind); if (!gone.length) { box.replaceChildren(); return; }
  box.replaceChildren(el('h4', '', '합치거나 지운 항목'), el('ul', '', ...gone.map((x) => el('li', '', `${x.name} → ${T().name(cm.kind, x.id)}`, btn('되살리기', 'gb-linkbtn', () => revive(x))))));
 });

 // 끌어서 옮기기 (마우스는 줄 아무 데나, 손가락은 ⠿ 손잡이)
 const startDrag = (e0, what) => {
  const root = document.getElementById('catman'), x0 = e0.clientX, y0 = e0.clientY; let ghost = null, over = null;
  const hit = (e) => { const t = document.elementFromPoint(e.clientX, e.clientY), d = t && t.closest('#catman [data-drop]'); return d && !(what.cat && (d.dataset.drop === what.cat || [LOCK, NEW].includes(d.dataset.drop))) ? d : null; };
  const move = (e) => {
   if (e.pointerId !== e0.pointerId) return;
   if (!ghost) {
    if (Math.hypot(e.clientX - x0, e.clientY - y0) < 6) return;
    ghost = el('div', 'cm-ghost', what.label); root.append(ghost); root.classList.add('cm-dragging'); cm.drag = what; if (what.keys) cmDraw('cm-bar');
   }
   e.preventDefault();
   const b = root.getBoundingClientRect(); ghost.style.left = `${Math.min(e.clientX - b.left + 12, b.width - ghost.offsetWidth)}px`; ghost.style.top = `${e.clientY - b.top - 38}px`;
   const h = hit(e); if (h !== over) { if (over) over.classList.remove('cm-over'); if (h) h.classList.add('cm-over'); over = h; }
  };
  const end = (e, drop) => {
   ['pointermove', 'pointerup', 'pointercancel', 'keydown'].forEach((n) => window.removeEventListener(n, on[n]));
   if (!ghost) return;
   ghost.remove(); root.classList.remove('cm-dragging'); if (over) over.classList.remove('cm-over'); cm.drag = null;
   cm.skip = true; setTimeout(() => { cm.skip = false; }, 0); // 놓을 때 생기는 클릭은 무시
   const to = drop && over ? over.dataset.drop : null; cmDraw('cm-bar');
   if (!to) return;
   if (what.cat) { cm.pick = [to, what.cat]; setMode('merge', cmName(to)); }
   else if (to === NEW) { cm.keys = what.keys; setMode('new'); const h = root.querySelector('.cm-headrow'), t = h && h.getBoundingClientRect().top; if (h && (t < 120 || t > innerHeight - 80)) h.scrollIntoView({ block: 'center' }); }
   else gb.move(what.keys, to);
  };
  const on = { pointermove: move, pointerup: (e) => end(e, true), pointercancel: (e) => end(e, false), keydown: (e) => { if (e.key === 'Escape') end(e, false); } };
  Object.keys(on).forEach((n) => window.addEventListener(n, on[n], n === 'pointermove' ? { passive: false } : undefined));
 };

 document.querySelectorAll('.cm-kind').forEach((b) => b.addEventListener('click', () => {
  cm.kind = b.dataset.kind; Object.assign(cm, { cur: null, sub: '', more: 0, mode: null, pick: [], keys: null, msg: '' }); cm.sel.clear();
  document.querySelectorAll('.cm-kind').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); cmDraw();
 }));
 document.querySelectorAll('.cm-span').forEach((b) => b.addEventListener('click', () => {
  cm.span = Number(b.dataset.span); cm.more = 0; cm.last = null; document.querySelectorAll('.cm-span').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); cmDraw();
 }));
 document.querySelectorAll('.cm-merge').forEach((b) => b.addEventListener('click', () => { cm.pick = []; setMode(cm.mode === 'merge' ? null : 'merge'); }));
 document.querySelectorAll('.cm-undo').forEach((b) => b.addEventListener('click', undo));
 document.querySelectorAll('.cm-q').forEach((i) => i.addEventListener('input', () => { clearTimeout(cm.t); cm.t = setTimeout(() => { cm.q = i.value; cm.more = 0; cmDraw('cm-list'); }, 150); }));
 document.querySelectorAll('.cm-sort').forEach((s) => s.addEventListener('change', () => { cm.sort = s.value; cmDraw('cm-list'); }));
 document.querySelectorAll('.cm-group').forEach((c) => c.addEventListener('change', () => { cm.grouped = c.checked; cm.more = 0; cm.last = null; cmDraw('cm-list', 'cm-bar'); }));
 document.querySelectorAll('#catman').forEach((d) => d.addEventListener('toggle', () => cmDraw()));
 document.querySelectorAll('.cm-go').forEach((b) => b.addEventListener('click', () => {
  const c = gb.isAll() ? null : gb.sel()[0], x = c && cmCats('지출').find((y) => y.name === c), d = document.getElementById('catman');
  Object.assign(cm, { kind: '지출', cur: x ? x.id : null, sub: '', mode: null }); document.querySelectorAll('.cm-kind').forEach((k) => k.setAttribute('aria-pressed', String(k.dataset.kind === '지출')));
  if (d) d.open = true; gb.setTab('manage'); if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
 }));
 gb.cmDraw = cmDraw;
 
}
