// 화면: 계산과 그리기
{
 window.gb = {
  nkey: (name) => { let h = 2166136261; for (const ch of String(name)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return `n${h.toString(36)}${String(name).length.toString(36)}`; },
  hkey: (r) => { const k = `${r.date}|${Number(r.amt)}|${r.name}`; let h = 2166136261; for (const ch of k) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return `e${h.toString(36)}${k.length.toString(36)}`; },
  // 내부 이체의 이름 규칙은 지출·수입 규칙과 따로 둔다
  baseName: (n) => { const m = /^(\D{2,}?)\d{4,}$/.exec(String(n)); return m ? m[1] : String(n); }, // '보험12345'처럼 매달 번호만 바뀌는 이름
  ruleKey: (r) => gb.nkey(r.kind === '이체' ? `이체|${gb.baseName(r.name)}` : gb.baseName(r.name)),
  autoSub: (r) => !!r.sub && (r.sub === String(r.bs_cat || '').replace('/', '·') || ['기타 송금', '소액 송금', '용도 미확인', '경조사'].includes(r.sub)), // 자동으로 붙은 세부 분류 (메모가 아님)
  memo: (r) => { // 목록에 보일 세부 내용. 항목 이름과 겹치는 자동 분류는 뺀다
   const t = String(r.sub || ''); if (!t || t === r.name) return '';
   const c = String(r.cat || '').split('·'), p = t.split('·');
   return c.includes(t) || (gb.autoSub(r) && p.some((x) => c.includes(x))) ? '' : t; },
  subs: (r) => r, // 구독 규칙은 내역을 넣을 때 rules.js가 적용한다
  // 항목 목록. id는 처음 이름 그대로 두고 보이는 이름만 바꾼다. 합치거나 지운 항목은 to로 다른 항목을 가리킨다
  ix: (edits) => { // 직접 고친 내용을 찾기 쉽게 정리 (같은 자료면 한 번만)
   const arr = Array.isArray(edits) ? edits : gb.none; let x = gb.ixs.get(arr); if (x) { gb.now = x; return x; }
   const js = (t) => { try { const v = typeof t === 'string' ? JSON.parse(t) : t; return Array.isArray(v) || (v && typeof v === 'object') ? v : []; } catch { return []; } };
   const ok = arr.filter((e) => e && e.id), em = new Map(ok.filter((e) => e.cat).map((e) => [e.id, e])), rowPack = new Map(), namePack = new Map();
   ok.filter((e) => e.type === 'pack').sort((a, b) => Number(a.ts) - Number(b.ts)).forEach((e) => {
    const v = { cat: String(e.to || ''), ts: Number(e.ts) || 0 };
    js(e.rows).forEach((k) => rowPack.set(k, v)); js(e.names).forEach(([k, n]) => namePack.set(`${k}|${n}`, v));
   });
   const names = new Map([...em.values()].filter((e) => e.type === 'name' && e.name).map((e) => [gb.ruleKey({ kind: e.kind, name: e.name }), e])); // 번호가 붙은 옛 이름 규칙도 같은 이름으로 본다
   const saved = js((ok.find((e) => e.id === 'cats') || {}).json), base = { 지출: gb.BASE_SPEND, 수입: gb.BASE_INCOME }, tax = {};
   Object.keys(base).forEach((k) => { const l = Array.isArray(saved[k]) ? saved[k].filter((c) => c && c.id && c.name) : [], has = new Set(l.map((c) => c.id)); tax[k] = [...l, ...base[k].filter((n) => !has.has(n)).map((n) => ({ id: n, name: n }))]; });
   const find = (kind, id0) => {
    const l = tax[kind] || [], id = id0 === '근로소득' ? '급여' : String(id0); let c = l.find((y) => y.id === id) || l.find((y) => !y.to && y.name === id);
    for (let i = 0; c && c.to && i < 50; i++) c = l.find((y) => y.id === c.to) || { id: c.to, name: c.to };
    return c || { id, name: id };
   };
   const memo = new Map(), at = (kind, id) => { const k = `${kind}|${id}`; if (!memo.has(k)) memo.set(k, find(kind, id)); return memo.get(k); };
   const st = ok.find((e) => e.id === 'set') || {};
   x = { big: st.bigOff ? Infinity : Number(st.big) > 0 ? Number(st.big) : 1e5, em, names, rowPack, namePack, tax, at, list: (kind) => tax[kind].filter((c) => !c.to), gone: (kind) => tax[kind].filter((c) => c.to), known: (kind, id) => tax[kind].some((c) => c.id === id), name: (kind, id) => at(kind, id).name };
   gb.ixs.set(arr, x); gb.now = x; return x;
  },
  label: (r, x) => { if (r.kind !== '지출' && r.kind !== '수입') return { ...r, cid: r.cat }; const c = x.at(r.kind, r.cat); return { ...r, cid: c.id, cat: c.name }; },
  applyEdits: (rows0, edits) => {
   const x = gb.ix(edits), { em, names, rowPack, namePack } = x;
   return rows0.map(gb.subs).map((r) => {
    if (r.cash) return gb.label(r, x);
    const ekey = gb.hkey(r), nkey = gb.ruleKey(r), one = em.get(ekey), ts = (e) => (e ? Number(e.ts) || 0 : -1);
    let byName = em.get(nkey) || names.get(nkey);
    if (byName && byName.own && (!r.unsure || Number(r.amt) % 10000)) byName = null; // '내 계좌' 규칙은 만 원 단위일 때만
    if (byName && byName.kind && byName.kind !== r.kind) byName = null;
    // '항목 정리'에서 옮긴 것. 한 건과 이름 규칙 중 나중에 한 쪽을 따르고, 메모와 정기 설정은 ✎에서 적은 것을 그대로 쓴다
    const pr = rowPack.get(ekey), pn = namePack.get(`${r.kind}|${gb.baseName(r.name)}`);
    const late = (p, e) => (p && p.ts >= ts(e) ? (p.cat ? p : null) : e || null), a = late(pr, one), b = late(pn, byName), win = a && b ? (ts(b) > ts(a) ? b : a) : a || b;
    if (!win) return gb.label(r, x);
    const from = one || byName || {}, e = { ...from, cat: win.cat };
    const o = { ...r, ekey, nkey: byName ? byName.id : nkey, kind0: r.kind, flag: '', review: 0, unsure: 0, edited: win === a ? 'one' : 'name', cat: String(e.cat), sub: e.sub && !(gb.autoSub(r) && e.sub === r.sub && e.cat !== r.cat) ? String(e.sub) : r.kind === '이체' || (gb.autoSub(r) && e.cat !== r.cat) ? '' : r.sub };
    if (e.cat === '내부 이체') {
     if (r.kind !== '이체') Object.assign(o, { kind: '이체', cat: '직접 지정', amt: r.kind === '수입' ? -Number(r.amt) : Number(r.amt), routine: '' });
     else Object.assign(o, r.unsure ? { cat: '본인 계좌·증권', sub: '내 계좌로 고름' } : { cat: r.cat, sub: r.sub });
    } else if (r.kind === '이체') Object.assign(o, { cat0: String(e.cat), routine: '' }, Number(r.amt) >= 0 ? { kind: '지출' } : { kind: '수입', amt: -Number(r.amt) });
    if (e.routine === 1 || e.routine === 2) { o.routine = r.routine || gb.baseName(r.name); o.annual = e.routine === 2 ? 1 : 0; } else if (e.routine === 0) { o.routine = ''; o.annual = 0; }
    return gb.label(o, x);
   });
  },
  merge: (tx, cash, edits) => gb.applyEdits([...tx, ...(Array.isArray(cash) ? cash : []).filter((c) => c && c.date && Number(c.amt)).map((c) => ({
   id: `c-${c.id}`, date: String(c.date), time: '', month: String(c.date).slice(0, 7), kind: c.kind === '지출' ? '지출' : '수입',
   cat: c.cat || '기타', sub: '현금', name: c.name || '현금', amt: Number(c.amt), pay: '현금', routine: '', flag: '', cash: true }))], edits),
  won: (n) => (n == null || isNaN(n) ? '—' : Math.round(n).toLocaleString('ko-KR') + '원'),
  monthLabel: (m) => (m ? `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월` : '—'),
  ixs: new WeakMap(), none: [], now: null,
  BASE_SPEND: ['식비', '주거·고정비', '사진', '생활·쇼핑', '교통·차량', '의복·미용', '여가·여행', '건강·교육', '기타', '확인 필요'],
  BASE_INCOME: ['급여', '중고판매', '개인 입금', '환불·캐시백', '이자', '세금 환급', '기타 수입', '확인 필요'], // 데이터의 '근로소득'은 '급여'로 본다
  open: { 지출: new Set(), 수입: new Set(), 이체: new Set() },
  median: (arr) => { const s = [...arr].sort((a, b) => a - b); if (!s.length) return 0; const k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; },
  groupCats: (tx, kind, month) => {
   const rows = tx.filter((r) => r.kind === kind && r.month === month);
   const total = d3.sum(rows, (r) => Number(r.amt));
   return d3.rollups(rows, (v) => ({ amt: d3.sum(v, (r) => Number(r.amt)), n: v.length }), (r) => r.cat)
    .map(([cat, v]) => ({ cat, amt: v.amt, n: v.n, share: total > 0 ? Math.round((v.amt / total) * 1000) / 10 : 0 }))
    .sort((a, b) => ((a.cat === '확인 필요') - (b.cat === '확인 필요')) || b.amt - a.amt);
  },
  status: (el, s, what) => {
   el.classList.toggle('dash-skeleton', s.status === 'loading');
   if (s.status === 'ok') return true;
   const p = document.createElement('p');
   p.className = 'gb-empty';
   p.textContent = s.status === 'loading' ? '' : s.status === 'error' ? `${what}을(를) 불러오지 못했어요.` : '—';
   el.replaceChildren(p);
   return false;
  },
 };

 gb.tax = (edits) => gb.ix(edits);
 gb.tax.copy = (edits) => JSON.parse(JSON.stringify(gb.ix(edits).tax));

 dash.calc('monthly', {
  inputs: ['tx', 'cash', 'edits'], title: '월별 합계', description: '달마다 지출·수입·정기 지출 합계와 확인 필요 건수 (내부 이체 제외, 현금 입력 포함)',
  fn: (tx, cash, edits) => { const days = d3.extent(tx, (r) => r.date); return d3.rollups(gb.merge(tx, cash, edits), (v) => ({
   from: days[0], to: days[1],
   spend: d3.sum(v.filter((r) => r.kind === '지출'), (r) => Number(r.amt)),
   income: d3.sum(v.filter((r) => r.kind === '수입'), (r) => Number(r.amt)),
   routine: d3.sum(v.filter((r) => r.kind === '지출' && r.routine), (r) => Number(r.amt)),
   review: v.filter((r) => r.flag).length,
   first: d3.min(v, (r) => r.date), last: d3.max(v, (r) => r.date),
  }), (r) => r.month).map(([month, v]) => ({ month, ...v, net: v.income - v.spend })).sort((a, b) => d3.ascending(a.month, b.month)); },
 });

 gb.span = () => { const n = Number(dash.params().span); return [3, 6, 12].includes(n) ? n : 12; };
 gb.window = (monthly) => {
  const span = gb.span();
  return monthly.slice(-span);
 };
 gb.partial = (r) => { // 내역이 시작한 달·끝난 달이 한 달치가 아니면 '진행 중'
  if (!r || !r.from) return false;
  const end = new Date(Date.UTC(+r.month.slice(0, 4), +r.month.slice(5, 7), 0)).getUTCDate();
  return (r.month === r.from.slice(0, 7) && Number(r.from.slice(8, 10)) > 1) || (r.month === r.to.slice(0, 7) && Number(r.to.slice(8, 10)) < end);
 };
 dash.calc('rangesum', {
  inputs: ['monthly'], title: '기간 합산', description: '드래그하거나 지정한 기간(없으면 그래프에 보이는 기간)의 지출·수입 합계와 월평균 지출',
  fn: (monthly) => {
   const p = dash.params();
   let rows = (p.rfrom && p.rto) ? monthly.filter((r) => r.month >= String(p.rfrom) && r.month <= String(p.rto)) : gb.window(monthly);
   if (!rows.length) return [];
   const spend = d3.sum(rows, (r) => r.spend), income = d3.sum(rows, (r) => r.income);
   return [{ from: rows[0].month, to: rows[rows.length - 1].month, months: rows.length, spend, income, net: income - spend,
    avg_spend: Math.round(spend / rows.length), custom: !!(p.rfrom && p.rto), partial: rows.some((r) => gb.partial(r)) }];
  },
 });

 dash.calc('kpi', {
  inputs: ['monthly'], title: '선택한 달 요약', description: '선택한 달의 지출·수입·남은 돈·정기 지출과 지난달 대비 지출 변화',
  fn: (monthly) => {
   const m = dash.params().month;
   const i = monthly.findIndex((r) => r.month === m);
   if (i < 0) return [];
   const cur = monthly[i], prev = monthly[i - 1];
   const change = prev ? cur.spend - prev.spend : null;
   return [{ ...cur, prev_month: prev ? prev.month : null, prev_spend: prev ? prev.spend : null, spend_change: change, spend_change_abs: change == null ? null : Math.abs(change) }];
  },
 });

 dash.calc('bycat', { inputs: ['tx', 'cash', 'edits'], title: '항목별 지출', description: '선택한 달의 지출을 항목별로 더한 금액, 건수, 비중(%) (현금 입력 포함)',
  fn: (tx, cash, edits) => gb.groupCats(gb.merge(tx, cash, edits), '지출', dash.params().month) });
 dash.calc('catchg', {
  inputs: ['tx', 'cash', 'edits'], title: '항목별 지난달 대비 변화', description: '선택한 달 항목별 지출에서 지난달 같은 항목 지출을 뺀 금액',
  fn: (tx, cash, edits) => {
   const m = dash.params().month, pm = gb.prevMonth(m), all = gb.merge(tx, cash, edits).filter((r) => r.kind === '지출');
   if (!all.some((r) => r.month === pm)) return [];
   const sum = (mm) => d3.rollup(all.filter((r) => r.month === mm), (v) => d3.sum(v, (r) => Number(r.amt)), (r) => r.cat), cur = sum(m), past = sum(pm);
   return [...cur].map(([cat, amt]) => { const prev = past.get(cat) || 0; return { cat, amt, prev, diff: amt - prev, diff_abs: Math.abs(amt - prev) }; });
  },
 });
 dash.calc('incat', { inputs: ['tx', 'cash', 'edits'], title: '항목별 수입', description: '선택한 달의 수입을 항목별로 더한 금액과 건수 (현금 입력 포함)',
  fn: (tx, cash, edits) => gb.groupCats(gb.merge(tx, cash, edits), '수입', dash.params().month) });
 dash.calc('xfercat', { inputs: ['tx', 'edits'], title: '내부 이체', description: '선택한 달의 내부 이체(합계 제외)를 종류별로 더한 금액',
  fn: (tx, edits) => gb.groupCats(gb.applyEdits(tx, edits), '이체', dash.params().month) });

 dash.calc('unsure', { inputs: ['tx', 'edits'], title: '확인 안 된 이체', description: '본인 이름으로 보냈지만 내 계좌인지 확인되지 않아 지출에 넣지 않은 돈',
  fn: (tx, edits) => gb.applyEdits(tx, edits).filter((r) => r.unsure).map((r) => ({ id: r.id, date: r.date, month: r.month, name: r.name, amt: Number(r.amt), pay: r.pay, kind: r.kind })) });
 dash.calc('unsureby', { inputs: ['unsure'], title: '확인 안 된 이체 (이름별)', description: '확인 안 된 이체를 이름별로 묶은 건수와 금액',
  fn: (rows) => d3.rollups(rows, (v) => ({ n: v.length, amt: d3.sum(v, (r) => r.amt) }), (r) => r.name).map(([name, v]) => ({ name, ...v })) });
 dash.calc('unsureall', { inputs: ['unsure'], title: '확인 안 된 이체 합계', description: '전체 기간의 확인 안 된 이체 건수와 금액', fn: (rows) => [{ n: rows.length, amt: d3.sum(rows, (r) => r.amt) }] });
 dash.calc('unsuremonth', { inputs: ['unsure'], title: '확인 안 된 이체 (선택한 달)', description: '선택한 달의 확인 안 된 이체 건수와 금액',
  fn: (rows) => { const v = rows.filter((r) => r.month === dash.params().month); return [{ n: v.length, amt: d3.sum(v, (r) => r.amt) }]; } });

 dash.calc('subcat', {
  inputs: ['tx', 'cash', 'edits'], title: '세부 분류별 합계', description: '선택한 달의 항목 안 세부 분류별 금액과 건수',
  fn: (tx, cash, edits) => d3.rollups(gb.merge(tx, cash, edits).filter((r) => r.month === dash.params().month), (v) => ({ amt: d3.sum(v, (r) => Number(r.amt)), n: v.length }), (r) => r.kind, (r) => r.cat, (r) => r.sub || '')
   .flatMap(([kind, cs]) => cs.flatMap(([cat, ss]) => ss.map(([sub, v]) => ({ kind, cat, sub, amt: v.amt, n: v.n }))))
   .sort((a, b) => b.amt - a.amt),
 });

 gb.selOf = (p, bycat) => { // 고른 항목. 아직 안 골랐으면 가장 많이 쓴 항목
  if (p.all) return [...new Set([...(gb.now || gb.ix()).list('지출').map((x) => x.name), ...bycat.map((r) => r.cat)])]; // '전체'
  const sum = p.cmp !== null && p.cmp !== undefined && Number(p.cmp) === 0, n = sum ? Infinity : Math.min(3, Math.max(1, Number(p.cmp) || 1));
  if (Array.isArray(p.cats)) { const v = p.cats.filter((c) => (gb.now || gb.ix()).list('지출').some((x) => x.name === c) || bycat.some((r) => r.cat === c)); if (v.length || !p.cats.length) return v.slice(-n); }
  return bycat.length ? [bycat[0].cat] : [];
 };
 // 원형 그래프: 큰 5개 + 나머지. 환불로 0원 이하가 된 항목은 뺀다
 gb.shares = (rows, max) => {
  const pos = rows.filter((r) => r.amt > 0).sort((a, b) => b.amt - a.amt), total = d3.sum(pos, (r) => r.amt);
  const keep = pos.length > max + 1 ? pos.slice(0, max) : pos, rest = pos.slice(keep.length);
  const out = keep.map((r) => ({ label: r.label, amt: r.amt }));
  if (rest.length) out.push({ label: `나머지 ${rest.length}개`, amt: d3.sum(rest, (r) => r.amt), rest: true });
  return out.map((r) => ({ ...r, share: total ? Math.round((r.amt / total) * 1000) / 10 : 0 }));
 };
 dash.calc('catshare', {
  inputs: ['bycat'], title: '이 달 지출 비중', description: '선택한 달 지출에서 항목마다 차지하는 비율(%). 큰 5개와 나머지',
  fn: (bycat) => gb.shares(bycat.map((r) => ({ label: r.cat, amt: r.amt })), 5),
 });
 dash.calc('selshare', {
  inputs: ['bycat', 'subcat', 'tx', 'cash', 'edits'], title: '고른 항목 비중', description: '여러 항목을 고르면 고른 항목끼리의 비율(%), 하나만 고르면 그 항목 안 세부 분류의 비율(%), 전체면 많이 쓴 곳의 비율(%)',
  fn: (bycat, subcat, tx, cash, edits) => {
   if (dash.params().all) return gb.shares(d3.rollups(gb.merge(tx, cash, edits).filter((r) => r.kind === '지출' && r.month === dash.params().month), (v) => d3.sum(v, (r) => Number(r.amt)), (r) => gb.baseName(r.name)).map(([label, amt]) => ({ label, amt })), 5);
   const sel = gb.selOf(dash.params(), bycat);
   if (sel.length > 1) return sel.map((c) => ({ label: c, amt: (bycat.find((r) => r.cat === c) || { amt: 0 }).amt })).filter((r) => r.amt > 0)
    .map((r, _, all) => ({ ...r, share: Math.round((r.amt / d3.sum(all, (x) => x.amt)) * 1000) / 10 }));
   return gb.shares(subcat.filter((r) => r.kind === '지출' && r.cat === sel[0]).map((r) => ({ label: r.sub || '세부 없음', amt: r.amt })), 5);
  },
 });

 dash.calc('cattop', {
  inputs: ['tx', 'cash', 'edits'], title: '항목별 큰 지출 3건', description: '달마다 항목별로 금액이 큰 지출 3건',
  fn: (tx, cash, edits) => d3.groups(gb.merge(tx, cash, edits).filter((r) => r.kind === '지출' && Number(r.amt) > 0), (r) => r.month, (r) => r.cat)
   .flatMap(([month, cs]) => cs.flatMap(([cat, v]) => v.sort((a, b) => Number(b.amt) - Number(a.amt)).slice(0, 3).map((r) => ({ month, cat, date: r.date, name: r.name, sub: gb.memo(r), amt: Number(r.amt) })))),
 });

 dash.calc('top10', {
  inputs: ['tx', 'cash', 'edits'], title: '비싼 지출 10건', description: '선택한 달 지출 중 정기 지출을 뺀 금액 큰 순 10건 (현금 포함)',
  fn: (tx, cash, edits) => gb.merge(tx, cash, edits).filter((r) => r.kind === '지출' && r.month === dash.params().month && !r.routine && Number(r.amt) > 0)
   .sort((a, b) => Number(b.amt) - Number(a.amt)).slice(0, 10)
   .map((r) => ({ id: r.id, date: r.date, name: r.name, cat: r.cat, amt: Number(r.amt) })),
 });

 dash.calc('catbym', {
  inputs: ['tx', 'cash', 'edits'], title: '항목별 월 지출', description: '달마다 항목별 지출 합계 (현금 포함)',
  fn: (tx, cash, edits) => d3.rollups(gb.merge(tx, cash, edits).filter((r) => r.kind === '지출'), (v) => d3.sum(v, (r) => Number(r.amt)), (r) => r.month, (r) => r.cat)
   .flatMap(([month, cs]) => cs.map(([cat, amt]) => ({ month, cat, amt }))),
 });

 dash.calc('incomelist', {
  inputs: ['tx', 'cash', 'edits'], title: '이 달 수입 내역', description: '선택한 달 수입 중 1,000원 넘는 건 (현금 포함), 큰 순',
  fn: (tx, cash, edits) => gb.merge(tx, cash, edits).filter((r) => r.kind === '수입' && r.month === dash.params().month && Number(r.amt) > 1000)
   .sort((a, b) => Number(b.amt) - Number(a.amt)).map((r) => ({ id: r.id, date: r.date, name: r.name, cat: r.cat, amt: Number(r.amt), cash: !!r.cash })),
 });
 dash.calc('cashmonth', {
  inputs: ['cash'], title: '이 달 현금 지출', description: '선택한 달에 직접 입력한 현금 지출',
  fn: (cash) => gb.merge([], cash).filter((r) => r.kind === '지출' && r.month === dash.params().month).sort((a, b) => b.amt - a.amt)
   .map((r) => ({ id: r.id, date: r.date, name: r.name, cat: r.cat, amt: r.amt })),
 });

 dash.calc('byday', {
  inputs: ['tx', 'cash', 'edits'], title: '날짜별 합계', description: '선택한 달 날짜마다 지출·수입 합계와 건수 (내부 이체 제외, 현금 포함)',
  fn: (tx, cash, edits) => d3.rollups(gb.merge(tx, cash, edits).filter((r) => r.month === dash.params().month && (r.kind === '지출' || r.kind === '수입')), (v) => ({
   spend: d3.sum(v.filter((r) => r.kind === '지출'), (r) => Number(r.amt)),
   income: d3.sum(v.filter((r) => r.kind === '수입'), (r) => Number(r.amt)), n: v.length }), (r) => r.date)
   .map(([date, v]) => ({ date, ...v })).sort((a, b) => d3.ascending(a.date, b.date)),
 });

 gb.prevMonth = (m) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 2, 1)); return d.toISOString().slice(0, 7); };
 dash.calc('cumday', {
  inputs: ['tx', 'cash', 'edits'], title: '날짜별 누적 지출', description: '선택한 달과 지난달의 1일부터 그날까지 쓴 돈 (내부 이체 제외, 현금 포함). 내역이 있는 마지막 날까지만',
  fn: (tx, cash, edits) => {
   const m = dash.params().month, pm = gb.prevMonth(m), all = gb.merge(tx, cash, edits), last = d3.max(all, (r) => r.date) || '', first = d3.min(all, (r) => r.date) || '';
   const by = d3.rollup(all.filter((r) => r.kind === '지출' && (r.month === m || r.month === pm)), (v) => d3.sum(v, (r) => Number(r.amt)), (r) => r.date);
   const len = (x) => new Date(Date.UTC(+x.slice(0, 4), +x.slice(5, 7), 0)).getUTCDate(), n = Math.max(len(m), len(pm));
   const hasPrev = first.slice(0, 7) <= pm; let a = 0, b = 0;
   return d3.range(1, n + 1).map((day) => {
    const dd = String(day).padStart(2, '0'), cur = `${m}-${dd}`, prv = `${pm}-${dd}`;
    a += by.get(cur) || 0; b += by.get(prv) || 0;
    return { day, spend: by.get(cur) || 0, cum: day <= len(m) && cur <= last ? a : null, prev_cum: hasPrev && day <= len(pm) && prv >= first ? b : null };
   });
  },
 });
 dash.calc('topdays', {
  inputs: ['tx', 'cash', 'edits'], title: '많이 쓴 날', description: '선택한 달에 지출이 큰 날 3일과 그날 가장 큰 지출',
  fn: (tx, cash, edits) => d3.rollups(gb.merge(tx, cash, edits).filter((r) => r.kind === '지출' && r.month === dash.params().month), (v) => {
   const top = [...v].sort((a, b) => Number(b.amt) - Number(a.amt))[0]; return { spend: d3.sum(v, (r) => Number(r.amt)), name: top.name, n: v.length }; }, (r) => r.date)
   .map(([date, v]) => ({ date, ...v })).filter((r) => r.spend > 0).sort((a, b) => b.spend - a.spend).slice(0, 3),
 });

 gb.whyReview = (r) => (r.cat === '확인 필요' || r.flag ? '어디에 썼는지 몰라요' : r.mixed ? '같은 이름이 다른 항목에도 있어요' : '');
 gb.needsReview = (r) => (r.kind === '지출' && r.cat === '확인 필요') || !r.edited && ((r.kind === '지출' && (Number(r.review) || r.cat === '확인 필요')) || r.flag === '확인 필요');
 dash.calc('reviewall', {
  inputs: ['tx', 'cash', 'edits'], title: '검토할 내역 (전체 기간)', description: '확인 필요로 남은 내역과, 자동 분류만 된 10만 원 이상 지출 중 아직 고치지 않은 것 (옷 가게는 같은 이름이 다른 항목에도 있을 때만)',
  fn: (tx, cash, edits) => {
   const all = gb.merge(tx, cash, edits), cats = d3.rollup(all.filter((r) => r.kind === '지출'), (v) => new Set(v.map((r) => r.cat)).size, (r) => gb.baseName(r.name));
   // 옷 가게는 자동 분류가 잘 맞아서, 같은 이름이 다른 항목에도 있을 때만 올린다
   return all.filter(gb.needsReview).map((r) => ({ ...r, mixed: r.kind === '지출' && cats.get(gb.baseName(r.name)) > 1 })).filter((r) => r.flag || r.cid !== '의복·미용' || r.mixed).sort((a, b) => Number(b.amt) - Number(a.amt));
  },
 });
 dash.calc('reviewmonth', {
  inputs: ['reviewall'], title: '검토할 내역 (선택한 달)', description: '선택한 달의 검토할 내역',
  fn: (all) => all.filter((r) => r.month === dash.params().month),
 });

 dash.calc('routinebym', {
  inputs: ['tx', 'edits'], title: '월별 정기 지출 항목', description: '달마다 정기 지출에 들어간 항목별 금액 (환불 제외)',
  fn: (tx, edits) => d3.rollups(gb.applyEdits(tx, edits).filter((r) => r.kind === '지출' && r.routine), (v) => d3.sum(v, (r) => Number(r.amt)), (r) => r.month, (r) => r.routine)
   .flatMap(([month, ls]) => ls.map(([label, amt]) => ({ month, label, amt }))).sort((a, b) => b.amt - a.amt),
 });

 // '한 달 치씩 나누기'를 켜면 연간 구독을 결제한 달부터 열두 달에 나눈다. 그 안에 다시 결제하면 새 금액으로 바뀐다
 gb.spreadRows = (rows, on) => {
  const r0 = rows.filter((r) => r.kind === '지출' && r.routine);
  if (!on) return r0;
  const add = (m, k) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + k, 1)).toISOString().slice(0, 7), last = d3.max(rows, (r) => r.month);
  const paid = d3.groups(r0.filter((r) => r.annual && Number(r.amt) > 0), (r) => r.routine).flatMap(([, v]) => {
   const by = new Map();
   v.sort((a, b) => d3.ascending(a.date, b.date)).forEach((r) => d3.range(12).forEach((k) => by.set(add(r.month, k), { ...r, month: add(r.month, k), amt: Math.round(Number(r.amt) / 12) })));
   return [...by.values()].filter((r) => r.month <= last);
  });
  return [...r0.filter((r) => !r.annual), ...paid];
 };
 dash.calc('routineview', {
  inputs: ['tx', 'edits'], title: '월별 정기 지출 항목 (보는 방식 적용)', description: "달마다 정기 지출에 들어간 항목별 금액. '한 달 치씩 나누기'를 켜면 연간 구독을 결제한 달부터 열두 달에 나눠 넣음",
  fn: (tx, edits) => d3.rollups(gb.spreadRows(gb.applyEdits(tx, edits), dash.params().spread), (v) => ({ amt: d3.sum(v, (r) => Number(r.amt)), annual: v[0].annual ? 1 : 0 }), (r) => r.month, (r) => r.routine)
   .flatMap(([month, ls]) => ls.map(([label, v]) => ({ month, label, ...v }))).sort((a, b) => b.amt - a.amt),
 });
 dash.calc('routinesum', {
  inputs: ['routineview'], title: '정기 지출 합계', description: "선택한 달 정기 지출 합계와 그중 연간 구독. '한 달 치씩 나누기'를 켜면 나눈 금액으로 더함",
  fn: (rows) => { const v = rows.filter((r) => r.month === dash.params().month); return [{ amt: d3.sum(v, (r) => r.amt), annual: d3.sum(v.filter((r) => r.annual), (r) => r.amt) }]; },
 });

 gb.routineGroup = (r) => r.annual ? '연간 구독' : r.kind === '이체' ? (r.cat === '저축' ? '저축' : '카드대금 (합계 제외)')
   : r.cat0 === '구독' ? '구독' : r.cat0 === '주거·통신' ? '주거·통신' : (r.cat0 === '자동차' || r.cat0 === '전자기기') ? '차량·할부' : r.cat0 === '학자금' ? '학자금' : '기타 정기 지출';
 gb.RGROUPS = ['주거·통신', '차량·할부', '구독', '학자금', '기타 정기 지출', '연간 구독'];
 dash.calc('routinegrp', {
  inputs: ['tx', 'edits'], title: '월별 정기 지출 (묶음별)', description: '달마다 정기 지출을 주거·통신, 차량·할부, 구독 등으로 묶은 합계. 보는 방식에 따라 연간 구독을 나눠 넣음',
  fn: (tx, edits) => d3.rollups(gb.spreadRows(gb.applyEdits(tx, edits), dash.params().spread), (v) => d3.sum(v, (r) => Number(r.amt)), (r) => r.month, (r) => gb.routineGroup({ ...r, cat0: r.cat0 || r.cat }))
   .flatMap(([month, gs]) => gs.map(([group, amt]) => ({ month, group, amt }))),
 });

 dash.calc('annual', {
  inputs: ['tx', 'edits'], title: '연간 구독', description: '1년에 한 번 나가는 구독의 마지막 결제일과 금액, 1년 뒤 예정일, 12로 나눈 금액',
  fn: (tx, edits) => d3.rollups(gb.applyEdits(tx, edits).filter((r) => r.kind === '지출' && r.annual && Number(r.amt) > 0), (v) => v.sort((a, b) => d3.descending(a.date, b.date))[0], (r) => r.routine)
   .map(([label, r]) => ({ label, last: r.date, next: `${Number(r.date.slice(0, 4)) + 1}${r.date.slice(4)}`, amt: Number(r.amt), monthly: Math.round(Number(r.amt) / 12) })).sort((a, b) => d3.ascending(a.next, b.next)),
 });

 dash.calc('annualsum', {
  inputs: ['annual'], title: '연간 구독 합계', description: '연간 구독의 개수, 1년 합계, 12로 나눈 한 달 금액',
  fn: (annual) => (annual.length ? [{ n: annual.length, amt: d3.sum(annual, (r) => r.amt), monthly: Math.round(d3.sum(annual, (r) => r.amt) / 12) }] : []),
 });

 // 금액 변동: 같은 금액이 3번 이상 이어지던 정기 결제가 달라졌을 때. 매번 금액이 다른 관리비 같은 것은 빼고, 새 금액이 3번 이어지면 그 금액을 기준으로 본다
 dash.calc('routinechg', {
  inputs: ['tx', 'edits'], title: '정기 결제 금액 변동', description: '3번 이상 같은 금액이던 매달 결제가 선택한 달까지 달라진 경우, 이전 금액과 지금 금액의 차이',
  fn: (tx, edits) => {
   const m = dash.params().month, pm = gb.prevMonth(m);
   return d3.groups(gb.applyEdits(tx, edits).filter((r) => r.kind === '지출' && r.routine && !r.annual && Number(r.amt) > 0 && r.month <= m), (r) => r.routine).flatMap(([label, v]) => {
    const p = v.sort((a, b) => d3.ascending(a.date, b.date)), now = p[p.length - 1];
    if (now.month < pm || p.length > 1.5 * new Set(p.map((r) => r.month)).size) return [];
    for (let i = p.length - 1; i >= 2; i--) {
     const a = Number(p[i].amt);
     if (Number(p[i - 1].amt) !== a || Number(p[i - 2].amt) !== a) continue;
     const diff = Number(now.amt) - a;
     return i < p.length - 1 && Math.abs(diff) >= 500 ? [{ label, before: a, now: Number(now.amt), diff, since: p[i + 1].month }] : [];
    }
    return [];
   }).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  },
 });

 dash.calc('routine', {
  inputs: ['tx', 'edits'], title: '정기 입출금', description: '반복되는 항목별 보통 금액(나간 달들의 중간값), 보통 결제일, 선택한 달 금액, 1년 합계',
  fn: (tx0, edits) => {
   const tx = gb.applyEdits(tx0, edits);
   const m = dash.params().month;
   const order = { 지출: 0, 이체: 1, 수입: 2 };
   return d3.rollups(tx.filter((r) => r.routine), (v) => {
    const byMonth = d3.rollup(v, (w) => d3.sum(w, (r) => Number(r.amt)), (r) => r.month);
    const pos = [...byMonth.values()].filter((x) => x > 0);
    const days = v.filter((r) => Number(r.amt) > 0).map((r) => Number(r.date.slice(8, 10)));
    return { annual: v[0].annual ? 1 : 0, kind: v[0].kind, cat: v[0].cat, cat0: v[0].cat0 || v[0].cat, months: pos.length, typical: gb.median(pos), day: days.length ? Math.round(gb.median(days)) : null, this_month: byMonth.get(m) || 0, total: d3.sum(v, (r) => Number(r.amt)) };
   }, (r) => r.routine).map(([label, v]) => ({ label, ...v }))
    .sort((a, b) => order[a.kind] - order[b.kind] || b.typical - a.typical);
  },
 });
}
{
 gb.today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

 // Controls
 document.querySelectorAll('.gb-min').forEach((sel) => {
  sel.value = String(dash.params().min ?? 0);
  sel.addEventListener('change', () => dash.setParams({ min: Number(sel.value) }));
 });
 dash.onData(() => {
  const v = String(dash.params().min ?? 0);
  document.querySelectorAll('.gb-min').forEach((sel) => { if (document.activeElement !== sel && sel.value !== v) sel.value = v; });
 });

 document.querySelectorAll('.gb-q1').forEach((b) => b.addEventListener('click', (e) => { // 제목 옆 ?: 구역을 접지 않고 설명만 펼친다
  e.preventDefault(); e.stopPropagation();
  const sec = b.closest('.gb-fold'), box = sec && sec.querySelector('.gb-helpbox'); if (!box) return;
  const on = box.hidden || (sec.tagName === 'DETAILS' && !sec.open);
  if (on && sec.tagName === 'DETAILS') sec.open = true;
  box.hidden = !on; b.setAttribute('aria-expanded', String(on));
 }));
 document.querySelectorAll('.gb-rcard').forEach((card) => {
  const toggle = () => { const on = !card.classList.contains('gb-show'); card.classList.toggle('gb-show', on); card.setAttribute('aria-expanded', String(on)); };
  card.addEventListener('click', toggle);
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } if (e.key === 'Escape') { card.classList.remove('gb-show'); card.setAttribute('aria-expanded', 'false'); } });
 });

 gb.isAll = () => !!dash.params().all;
 gb.isSum = () => gb.isAll() || Number(dash.params().cmp) === 0 && dash.params().cmp !== null && dash.params().cmp !== undefined;
 gb.cmp = () => (gb.isSum() ? Infinity : Math.min(3, Math.max(1, Number(dash.params().cmp) || 1)));
 gb.sel = () => { const b = dash.data('bycat'); return gb.selOf(dash.params(), b.status === 'ok' ? b.data : []); };
 gb.goMonth = (month) => { const c = dash.params().cats; if (gb.isAll()) { dash.setParams({ month }); return; } dash.setParams({ month, cats: Array.isArray(c) ? c : gb.sel() }); }; // 달을 옮겨도 보던 항목을 이어 본다
 gb.pickCat = (cat) => {
  const c0 = dash.params().cmp, n = c0 != null && Number(c0) === 0 ? Infinity : Math.min(3, Math.max(1, Number(c0) || 1));
  let cur = gb.isAll() ? [] : gb.sel();
  if (n === 1) cur = cur.length === 1 && cur[0] === cat ? [] : [cat];
  else {
   cur = cur.includes(cat) ? cur.filter((x) => x !== cat) : [...cur, cat];
   if (cur.length > n) cur = cur.slice(cur.length - n);
  }
  dash.setParams({ cats: cur, all: false });
 };
 document.querySelectorAll('.gb-cmp-btn').forEach((b) => b.addEventListener('click', () => {
  const n = Number(b.dataset.cmp);
  const c = dash.params().cats, cur = gb.isAll() ? (Array.isArray(c) && c.length ? c : dash.data('bycat').data.slice(0, 1).map((r) => r.cat)) : gb.sel();
  dash.setParams({ all: false, cmp: n, cats: n === 0 ? cur : cur.slice(-n) });
 }));
 document.querySelectorAll('.gb-allgo').forEach((b) => b.addEventListener('click', () => {
  dash.setParams({ all: true, min: 0 }); const c = document.getElementById('categories'), d = document.getElementById('cat-detail');
  if (c) c.open = true; if (d) setTimeout(() => d.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
 }));
 document.querySelectorAll('.gb-clear').forEach((b) => b.addEventListener('click', () => dash.setParams({ cats: [], all: false })));
 document.querySelectorAll('.gb-csum').forEach((c) => c.addEventListener('change', () => dash.setParams({ csum: c.checked })));
 dash.onData(() => {
  const multi = gb.cmp() > 1 && !gb.isSum();
  document.querySelectorAll('.gb-csum-wrap').forEach((w) => { w.hidden = !multi; });
  document.querySelectorAll('.gb-csum').forEach((c) => { c.checked = !!dash.params().csum; });
 });
 dash.onData(() => {
  const n = gb.isAll() ? -1 : gb.isSum() ? 0 : gb.cmp();
  document.querySelectorAll('.gb-cmp-btn').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.cmp) === n)));
 });
 gb.won = (v) => Math.round(v).toLocaleString('ko-KR');
 gb.man2 = (v) => (v >= 1e4 ? `${(Math.round(v / 1e3) / 10).toLocaleString('ko-KR')}만` : `${Math.round(v).toLocaleString('ko-KR')}`);
 gb.yearTicks = (g, months) => g.selectAll('.tick').each(function (v) { // 첫 달과 해가 바뀌는 달 아래에 연도
  const i = months.indexOf(v); if (i > 0 && months[i - 1].slice(0, 4) === v.slice(0, 4)) return;
  const t = d3.select(this).select('text'), l = t.text(); t.text(null);
  t.append('tspan').attr('x', 0).text(l); t.append('tspan').attr('x', 0).attr('dy', '1.25em').style('font-weight', 600).text(`${v.slice(2, 4)}년`);
 });
 gb.man = (v) => `${(Math.round(v / 1e5) * 10).toLocaleString('ko-KR')}만`;

 dash.draw('k-top10', (ul) => {
  const s = dash.data('top10');
  const rows = s.status === 'ok' ? s.data : [];
  if (!rows.length) { const li = document.createElement('li'); li.textContent = s.status === 'ok' ? '이 달에는 정기 지출 외 지출이 없어요.' : '—'; ul.replaceChildren(li); return; }
  ul.replaceChildren(...rows.map((r) => {
   const li = document.createElement('li');
   const a = document.createElement('span'); a.className = 'gb-pn';
   const t = document.createElement('span'); t.textContent = r.name;
   const sm = document.createElement('small'); sm.textContent = `${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))} · ${r.cat}`;
   a.append(t, sm);
   const b = document.createElement('span'); b.textContent = gb.won(r.amt);
   
   li.append(a, b); return li;
  }));
 });

 gb.popList = (ul, rows, src, empty) => {
  if (!rows.length) { const li = document.createElement('li'); li.textContent = empty; ul.replaceChildren(li); return; }
  ul.replaceChildren(...rows.map((r) => {
   const li = document.createElement('li');
   const a = document.createElement('span'); a.className = 'gb-pn';
   const t = document.createElement('span'); t.textContent = r.name + (r.cash ? ' (현금)' : '');
   const sm = document.createElement('small'); sm.textContent = `${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))} · ${r.cat}`;
   a.append(t, sm);
   const b = document.createElement('span'); b.textContent = gb.won(r.amt);
   
   li.append(a, b); return li;
  }));
 };
 dash.draw('k-incomes', (ul) => { const s = dash.data('incomelist'); gb.popList(ul, s.status === 'ok' ? s.data : [], 'incomelist', s.status === 'ok' ? '이 달에는 수입이 없어요.' : '—'); });
 dash.draw('k-cashspend', (ul) => { const s = dash.data('cashmonth'); const rows = s.status === 'ok' ? s.data : []; ul.hidden = !rows.length; if (rows.length) gb.popList(ul, rows, 'cashmonth', ''); else ul.replaceChildren(); });
 dash.onData(() => { const s = dash.data('cashmonth'); document.querySelectorAll('.gb-cash-h').forEach((h) => { h.hidden = !(s.status === 'ok' && s.data.length); }); });

 gb.routineRows = () => { const s = dash.data('routineview'), m = dash.params().month; return s.status === 'ok' ? s.data.filter((r) => r.month === m) : null; };
 gb.routineLi = (r) => {
  const li = document.createElement('li');
  const a = document.createElement('span'); a.textContent = r.label + (r.annual && dash.params().spread ? ' (연간 1/12)' : '');
  const b = document.createElement('span'); b.textContent = gb.won(r.amt);
  
  li.append(a, b); return li;
 };
 gb.routineMax = (rows) => { const g = document.querySelector('.gb'), n = g && g.clientWidth < 560 ? 3 : 5; return rows.length === n + 1 ? n + 1 : n; }; // 하나만 남으면 그냥 보여 준다
 const routineEmpty = (rows) => { const li = document.createElement('li'); li.textContent = rows ? '이 달에는 정기 지출이 없어요.' : '—'; return li; };
 dash.draw('k-routine-items', (ul) => { const rows = gb.routineRows(); ul.replaceChildren(...(rows && rows.length ? rows.map(gb.routineLi) : [routineEmpty(rows)])); });
 dash.draw('k-routine-top', (ul) => { const rows = gb.routineRows(); ul.replaceChildren(...(rows && rows.length ? rows.slice(0, gb.routineMax(rows)).map(gb.routineLi) : [routineEmpty(rows)])); });
 dash.draw('k-routine-more', (el) => { const rows = gb.routineRows() || [], left = rows.length - gb.routineMax(rows); el.textContent = left > 0 ? `${left}개 더 보기` : ''; });

 gb.cashPath = async () => ({ db: GBStore.db, base: 'cash' });
 gb.flagSaved = (ok) => document.querySelectorAll('#cash-unsaved').forEach((p) => { p.hidden = ok; });
 document.querySelectorAll('#cash-form').forEach((form) => {
  const dateEl = form.querySelector('input[name=date]');
  if (dateEl && !dateEl.value) dateEl.value = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  form.addEventListener('submit', async (e) => {
   e.preventDefault();
   const f = new FormData(form);
   const kd = f.get('kind') === '지출' ? '지출' : '수입', typed = String(f.get('cat') || '').trim(), hit = gb.tax(dash.data('edits').data).list(kd).find((c) => c.name === typed);
   const row = { date: String(f.get('date') || ''), kind: kd, cat: hit ? hit.id : typed, name: String(f.get('name') || '').trim(), amt: Math.round(Number(f.get('amt'))), memo: '' };
   if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !row.cat || !row.name || !(row.amt > 0)) { gb.flagSaved(false); return; }
   try { const { db, base } = await gb.cashPath(); await db.doc(`${base}/c${Date.now()}`).set(row); gb.flagSaved(true);
    form.querySelectorAll('input[name=name], input[name=amt]').forEach((i) => { i.value = ''; }); }
   catch { gb.flagSaved(false); }
  });
 });

 dash.draw('cat-options', (el) => { const t = gb.tax(dash.data('edits').data); el.replaceChildren(...[...new Set([...t.list('지출'), ...t.list('수입')].map((c) => c.name))].map((n) => { const o = document.createElement('option'); o.value = n; return o; })); });

 dash.draw('cash-list', (el) => {
  const s = dash.data('cash');
  if (s.status !== 'ok') { gb.status(el, s, '직접 입력 내역'); return; }
  const rows = [...s.data].filter((r) => r && r.date).sort((a, b) => d3.descending(String(a.date), String(b.date)));
  if (!rows.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = '아직 입력한 내역이 없어요. 위에서 날짜·구분·항목·내용·금액을 넣고 추가를 눌러 주세요.'; el.replaceChildren(p); return; }
  const box = document.createElement('div'); box.className = 'gb-days';
  const card = document.createElement('div'); card.className = 'gb-daycard';
  const h = document.createElement('div'); h.className = 'gb-dayh';
  const a = document.createElement('span'); a.textContent = '입력한 내역'; const b = document.createElement('span'); b.textContent = `${rows.length}건`;
  h.append(a, b); card.appendChild(h);
  rows.forEach((r) => {
   const it = document.createElement('div'); it.className = 'gb-item';
   const nm = document.createElement('div'); nm.className = 'gb-iname';
   const t = document.createElement('b'); t.textContent = String(r.name ?? '');
   const sm = document.createElement('small'); sm.textContent = `${String(r.date)} · ${r.kind} · ${gb.tax(dash.data('edits').data).name(r.kind === '지출' ? '지출' : '수입', String(r.cat ?? ''))}`;
   nm.append(t, sm);
   const right = document.createElement('span'); right.className = 'gb-iright';
   const v = document.createElement('span'); v.className = 'gb-iamt' + (r.kind === '수입' ? ' gb-inc' : ''); if (gb.isBig(r)) it.classList.add('gb-hi'); v.textContent = (r.kind === '수입' ? '+' : '') + gb.won(Number(r.amt));
   const del = document.createElement('button'); del.type = 'button'; del.className = 'gb-linkbtn'; del.textContent = '삭제';
   del.addEventListener('click', async () => { try { const { db, base } = await gb.cashPath(); await db.doc(`${base}/${r.id}`).delete(); gb.flagSaved(true); } catch { gb.flagSaved(false); } });
   right.append(v, del);
   it.append(nm, right); card.appendChild(it);
  });
  box.appendChild(card);
  el.replaceChildren(box);
 });

 dash.onData(() => { document.querySelectorAll('.gb').forEach((r) => r.style.setProperty('--gb-accent', dash.colors[0])); });

 dash.draw('month-strip', (el) => {
  const s = dash.data('monthly');
  const rows = s.status === 'ok' ? s.data : [];
  const cur = dash.params().month;
  el.replaceChildren(...rows.map((r) => {
   const b = document.createElement('button'); b.type = 'button'; b.className = 'gb-mpill';
   const y = r.month.slice(0, 4), mo = Number(r.month.slice(5, 7));
   const t = document.createElement('span'); t.textContent = `${mo}월`;
   b.appendChild(t);
   if (mo === 1 || r === rows[0]) { const yy = document.createElement('small'); yy.textContent = `${y.slice(2)}년`; b.prepend(yy); }
   b.setAttribute('aria-pressed', String(r.month === cur));
   b.setAttribute('aria-label', gb.monthLabel(r.month));
   b.addEventListener('click', () => gb.goMonth(r.month));
   return b;
  }));
  const on = el.querySelector('[aria-pressed="true"]');
  if (on) requestAnimationFrame(() => { el.scrollLeft = on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2; });
 });
 document.querySelectorAll('.gb-mstep').forEach((b) => b.addEventListener('click', () => {
  const s = dash.data('monthly'); if (s.status !== 'ok') return;
  const ms = s.data.map((r) => r.month), i = ms.indexOf(dash.params().month), j = i + Number(b.dataset.step);
  if (j >= 0 && j < ms.length) gb.goMonth(ms[j]);
 }));
 document.addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input, select, textarea, [contenteditable]')) return;
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const s = dash.data('monthly'); if (s.status !== 'ok') return;
  const ms = s.data.map((r) => r.month), i = ms.indexOf(dash.params().month), j = i + (e.key === 'ArrowLeft' ? -1 : 1);
  if (j >= 0 && j < ms.length) gb.goMonth(ms[j]);
 });
 dash.onData(() => {
  const s = dash.data('monthly'); const ms = s.status === 'ok' ? s.data.map((r) => r.month) : [];
  const i = ms.indexOf(dash.params().month);
  document.querySelectorAll('.gb-mstep').forEach((b) => { b.setAttribute('aria-disabled', String(b.dataset.step === '-1' ? i <= 0 : i >= ms.length - 1)); });
 });

 // Headline sentence
 const kpi = () => { const s = dash.data('kpi'); return s.status === 'ok' && s.data.length ? s.data[0] : null; };
 dash.draw('s-month', (el) => { el.classList.remove('dash-skeleton'); el.textContent = gb.monthLabel(dash.params().month); });
 dash.draw('s-spend', (el) => { const k = kpi(); el.classList.toggle('dash-skeleton', dash.data('kpi').status === 'loading'); el.textContent = k ? gb.won(k.spend) : '—'; });
 dash.draw('s-change', (el) => { const k = kpi(); el.classList.toggle('dash-skeleton', dash.data('kpi').status === 'loading'); el.textContent = k && k.spend_change_abs != null ? gb.won(k.spend_change_abs) : '—'; });
 dash.draw('s-dir', (el) => { const k = kpi(); el.textContent = !k || k.spend_change == null ? '비교할 수 없어요' : k.spend_change > 0 ? '더 썼어요' : '덜 썼어요'; });
 dash.draw('s-top', (el) => { const s = dash.data('bycat'); el.classList.toggle('dash-skeleton', s.status === 'loading'); el.textContent = s.status === 'ok' && s.data.length ? s.data[0].cat : '—'; });
 dash.draw('s-partial', (el) => {
  const k = kpi(); if (!k) { el.textContent = ''; return; }
  const partial = gb.partial(k);
  el.textContent = partial ? `이 달은 ${Number(k.first.slice(5, 7))}/${Number(k.first.slice(8, 10))}~${Number(k.last.slice(5, 7))}/${Number(k.last.slice(8, 10))} 내역만 있어요.` : '';
 });

 dash.onData(() => { const s = dash.data('kpi'), none = s.status === 'ok' && s.data.length > 0 && s.data[0].spend_change == null; document.querySelectorAll('.gb-cmpwrap').forEach((e) => { e.hidden = none; }); });
 dash.draw('cover', (el) => { const s = dash.data('monthly'), r = s.status === 'ok' && s.data[0]; el.textContent = r ? `${r.from} ~ ${r.to}` : '—'; });

 // 본인 이름으로 보냈지만 내 계좌인지 모르는 이체
 gb.num = (v, source, field, where) => { const e = document.createElement('span'); e.textContent = gb.won(v);  return e; };
 // '확인할 것' 카드: 분류 검토 + 모르는 이체
 dash.draw('k-todo', (el) => {
  const ss = ['reviewmonth', 'reviewall', 'unsuremonth', 'unsureall'].map((id) => dash.data(id));
  if (ss.some((s) => s.status !== 'ok')) { el.textContent = '—'; return; }
  const [rm, ra, um, ua] = ss.map((s) => s.data);
  const line = (cls, label, now, all, extra, go) => {
   const b = document.createElement(all ? 'button' : 'div'); b.className = `gb-todoline ${cls}`;
   const t = document.createElement('span'); t.className = 'gb-tdn'; t.textContent = label;
   const v = document.createElement('span'); v.className = 'gb-tdv' + (all ? '' : ' none');
   if (all) v.append(...now, ' / ', ...extra); else v.textContent = '없음';
   b.append(t, v);
   if (all) { b.type = 'button'; b.addEventListener('click', go); }
   return b;
  };
  const u = line('gb-todo-unsure', '내 계좌인지 모르는 이체', ['이번 달 ', gb.num(um[0].n, 'unsuremonth', 'n'), '건'], ua[0].n, ['전체 ', gb.num(ua[0].n, 'unsureall', 'n'), '건'], () => { gb.unsureOpen = !gb.unsureOpen; dash.draw('unsure-box'); dash.draw('k-todo'); });
  if (ua[0].n) {
   u.setAttribute('aria-expanded', String(gb.unsureOpen));
   const m = document.createElement('small'); m.append(gb.num(ua[0].amt, 'unsureall', 'amt'), '원 · 지출에 넣지 않았어요'); u.append(m);
  }
  const r = line('gb-todo-review', '분류 검토', [rm.length ? `이번 달 ${rm.length}건` : '이번 달 없음'], ra.length, [`전체 ${ra.length}건`], () => {
   gb.setTab('manage'); dash.setParams({ rv: rm.length ? 'month' : 'all' });
   const box = document.getElementById('review'); if (box) { box.open = true; box.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
  const c = dash.data('routinechg'), chg = c.status === 'ok' ? c.data : [];
  if (!chg.length) { el.replaceChildren(r, u); return; }
  const p = line('gb-todo-chg', '정기 결제 금액 변동', [], chg.length, [], () => {
   gb.setTab('trend'); const box = document.getElementById('routine'); if (box) { box.open = true; const li = box.querySelector('.gb-rgrid .gb-chg'); (li || box).scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  });
  p.querySelector('.gb-tdv').textContent = `${chg.length}건`;
  chg.slice(0, 3).forEach((x) => { const l = document.createElement('span'), n = document.createElement('span'); l.className = 'gb-chgl'; n.textContent = x.label; l.append(n, gb.chgNum(x)); p.append(l); });
  el.replaceChildren(r, u, p);
 });
 gb.chgNum = (x) => { // 오르면 +, 내리면 −
  const e = document.createElement('span'); e.className = `gb-chg ${x.diff > 0 ? 'up' : 'down'}`;
  e.append(gb.num(x.diff, 'routinechg', 'diff', `label=${encodeURIComponent(x.label)}`), '원');
  e.firstChild.textContent = (x.diff > 0 ? '+' : '−') + gb.won(Math.abs(x.diff)); return e;
 };
 dash.draw('k-annual-month', (el) => {
  const s = dash.data('annualsum'), t = dash.data('routinesum');
  if (s.status !== 'ok' || t.status !== 'ok' || !s.data.length) { el.replaceChildren(); return; }
  if (!dash.params().spread) el.replaceChildren('한 달 치 ', gb.num(s.data[0].monthly, 'annualsum', 'monthly'));
  else if (t.data[0].annual) el.replaceChildren(gb.num(t.data[0].annual, 'routinesum', 'annual'), ' 포함');
  else el.replaceChildren('이 달은 없음');
 });
 dash.onData(() => { const s = dash.data('annualsum'); document.querySelectorAll('.gb-permonth').forEach((p) => { p.hidden = !(s.status === 'ok' && s.data.length); }); });
 document.querySelectorAll('.gb-permonth .gb-check').forEach((l) => ['click', 'keydown'].forEach((t) => l.addEventListener(t, (e) => e.stopPropagation()))); // 카드가 펼쳐지지 않게
 gb.unsureOpen = false; gb.unsureEach = ''; gb.unsureErr = false;
 dash.draw('unsure-box', (el) => {
  const all = dash.data('unsureall'), by = dash.data('unsureby'), rows = dash.data('unsure');
  if (all.status !== 'ok' || by.status !== 'ok' || rows.status !== 'ok' || !all.data[0].n || !gb.unsureOpen) { el.replaceChildren(); return; }
  const mk = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
  const act = (t, cls, f) => { const b = mk('button', cls, t); b.type = 'button'; b.addEventListener('click', async () => {
   el.querySelectorAll('button').forEach((x) => { x.disabled = true; });
   try { await f(); gb.unsureErr = false; } catch { gb.unsureErr = true; }
   dash.draw('unsure-box'); }); return b; };
  const save = async (list, v) => { const { db, base } = await gb.editPath(); for (const r of list) await db.doc(`${base}/${gb.hkey(r)}`).set({ src: `${r.date}|${r.amt}|${r.name}`, kind: '이체', ts: Date.now(), ...v }); };
  const spent = (list) => save(list, { cat: '확인 필요', sub: '본인 이름으로 낸 돈' });
  const mine = (list) => save(list, { cat: '내부 이체', sub: '' });
  const lines = by.data.map((g) => {
   const list = rows.data.filter((r) => r.name === g.name), where = `name=${encodeURIComponent(g.name)}`, on = gb.unsureEach === g.name;
   const acts = mk('span', 'gb-uacts',
    act('내 계좌예요', 'gb-btn gb-btn2', async () => { await mine(list); const { db, base } = await gb.editPath(); await db.doc(`${base}/${gb.ruleKey(list[0])}`).set({ type: 'name', kind: '이체', name: g.name, cat: '내부 이체', sub: '', own: 1, ts: Date.now() }); }),
    act('쓴 돈이에요', 'gb-btn gb-btn2', () => spent(list)));
   if (list.length > 1) { const b = mk('button', 'gb-linkbtn', on ? '접기' : '하나씩'); b.type = 'button'; b.setAttribute('aria-expanded', String(on)); b.addEventListener('click', () => { gb.unsureEach = on ? '' : g.name; dash.draw('unsure-box'); }); acts.append(b); }
   const box = mk('div', '', mk('div', 'gb-uline', mk('span', '', mk('b', '', g.name), ' ', gb.num(g.n, 'unsureby', 'n', where), '건 · ', gb.num(g.amt, 'unsureby', 'amt', where), '원'), acts));
   if (on || list.length === 1) list.forEach((r) => box.append(mk('div', 'gb-uline gb-usub', mk('span', '', `${r.date.slice(2, 4)}년 ${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))} · `, gb.num(r.amt, 'unsure', 'amt', `id=${encodeURIComponent(r.id)}`), `원 · ${r.pay}`),
    ...(list.length > 1 ? [mk('span', 'gb-uacts', act('내 계좌', 'gb-linkbtn', () => mine([r])), act('쓴 돈', 'gb-linkbtn', () => spent([r])))] : []))));
   return box;
  });
  const close = mk('button', 'gb-linkbtn', '닫기'); close.type = 'button'; close.addEventListener('click', () => { gb.unsureOpen = false; dash.draw('unsure-box'); dash.draw('k-todo'); });
  const d = mk('div', 'gb-notice', mk('div', 'gb-sechead', mk('b', '', '내 계좌인지 모르는 이체 ', gb.num(all.data[0].n, 'unsureall', 'n'), '건 · ', gb.num(all.data[0].amt, 'unsureall', 'amt'), '원'), close),
   mk('p', '', "본인 이름으로 보낸 돈인데, 과태료나 공과금일 수도 있어 따로 모았어요. 고르기 전에는 지출에 넣지 않아요. '쓴 돈'으로 고른 건은 검토 목록에서 항목을 정해 주세요."), ...lines);
  if (gb.unsureErr) d.append(mk('p', 'gb-msg', '저장되지 않았어요. 다시 시도해 주세요.'));
  el.replaceChildren(d);
 });

 // KPI cards
 const kpiDraw = (name, field) => dash.draw(name, (el) => {
  const s = dash.data('kpi'); el.classList.toggle('dash-skeleton', s.status === 'loading');
  const k = kpi(); el.textContent = k ? (field === 'review' ? `${k.review}건` : gb.won(k[field])) : '—';
 });
 kpiDraw('k-spend', 'spend'); kpiDraw('k-income', 'income'); kpiDraw('k-net', 'net');
 dash.draw('k-routine', (el) => { const s = dash.data('routinesum'); el.classList.toggle('dash-skeleton', s.status === 'loading'); el.textContent = s.status === 'ok' && kpi() ? gb.won(s.data[0].amt) : '—'; });
 dash.draw('k-change', (el) => {
  const k = kpi();
  el.classList.remove('gb-up', 'gb-down');
  if (!k || k.spend_change == null) { el.textContent = '—'; return; }
  el.textContent = (k.spend_change > 0 ? '+' : '−') + gb.won(Math.abs(k.spend_change));
  el.classList.add(k.spend_change > 0 ? 'gb-up' : 'gb-down');
 });
 dash.draw('lg-all', (el) => { el.style.background = dash.colors[0]; el.style.opacity = '0.35'; });
 dash.draw('lg-routine', (el) => { el.style.background = dash.colors[0]; });
 dash.draw('lg-income', (el) => { el.style.background = dash.colors[1]; el.style.borderRadius = '50%'; });

 // Monthly trend chart
 dash.draw('trend', (el) => {
  const s = dash.data('monthly');
  if (!gb.status(el, s, '월별 합계')) return;
  el.replaceChildren();
  const data = gb.window(s.data), sel = dash.params().month, p = dash.params();
  const W = Math.max(260, el.clientWidth), H = 300, m = { t: 22, r: 8, b: 42, l: 52 };
  const x = d3.scaleBand().domain(data.map((d) => d.month)).range([m.l, W - m.r]).padding(0.25);
  const y = d3.scaleLinear().domain([0, d3.max(data, (d) => Math.max(d.spend, d.income)) || 1]).nice().range([H - m.b, m.t]);
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
   .attr('aria-label', '월별 지출 막대와 수입 선 그래프, 점선 테두리는 진행 중인 달');
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat((v) => (v >= 1e4 ? `${v / 1e4}만` : v)))
   .call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').attr('x2', W - m.l - m.r).style('stroke', 'var(--cds-chart-grid)'));
  const step = W < 480 && data.length > 6 ? 2 : 1, shown = data.map((d) => d.month).filter((_, i) => i % step === 0);
  svg.append('g').attr('transform', `translate(0,${H - m.b})`)
   .call(d3.axisBottom(x).tickValues(shown)
    .tickFormat((v) => { const r = data.find((d) => d.month === v); return `${Number(v.slice(5))}월${gb.partial(r) ? '*' : ''}`; }).tickSize(0).tickPadding(8)).call(gb.yearTicks, shown)
   .call((g) => g.select('.domain').style('stroke', 'var(--cds-chart-axis)'));
  // selected range band
  if (p.rfrom && p.rto) {
   const inR = data.filter((d) => d.month >= p.rfrom && d.month <= p.rto);
   if (inR.length) svg.append('rect').attr('x', x(inR[0].month) - x.step() * x.paddingInner() / 2).attr('width', x(inR[inR.length - 1].month) + x.bandwidth() - x(inR[0].month) + x.step() * x.paddingInner())
    .attr('y', m.t - 14).attr('height', H - m.b - m.t + 14).style('fill', 'var(--color-fg)').style('opacity', 0.06);
  }
  const g = svg.append('g').selectAll('g').data(data).join('g');
  g.append('rect').attr('x', (d) => x(d.month)).attr('width', x.bandwidth())
   .attr('y', (d) => y(Math.max(0, d.spend))).attr('height', (d) => y(0) - y(Math.max(0, d.spend)))
   .style('fill', dash.colors[0]).style('opacity', (d) => (gb.partial(d) ? 0.12 : d.month === sel ? 0.45 : 0.22));
  g.append('rect').attr('x', (d) => x(d.month)).attr('width', x.bandwidth())
   .attr('y', (d) => y(Math.max(0, d.routine))).attr('height', (d) => y(0) - y(Math.max(0, d.routine)))
   .style('fill', dash.colors[0]).style('opacity', (d) => (gb.partial(d) ? 0.35 : d.month === sel ? 1 : 0.55));
  g.filter((d) => gb.partial(d)).append('rect').attr('x', (d) => x(d.month)).attr('width', x.bandwidth())
   .attr('y', (d) => y(Math.max(0, d.spend))).attr('height', (d) => y(0) - y(Math.max(0, d.spend)))
   .style('fill', 'none').style('stroke', 'var(--color-fg-muted)').style('stroke-width', 1.5).style('stroke-dasharray', '4 3');
  g.filter((d) => d.month === sel).append('rect').attr('x', (d) => x(d.month) - 2).attr('width', x.bandwidth() + 4)
   .attr('y', (d) => y(Math.max(0, d.spend)) - 2).attr('height', (d) => y(0) - y(Math.max(0, d.spend)) + 2)
   .style('fill', 'none').style('stroke', 'var(--color-fg)').style('stroke-width', 1.5);
  const showLabels = x.bandwidth() >= 30;
  const clash = (d) => { const a = y(Math.max(0, d.spend)) - 5, i = y(d.income); return i > a - 26 && i < a + 14; }; // 수입 점·숫자와 겹치면 막대 안쪽에
  if (showLabels) g.append('text').attr('x', (d) => x(d.month) + x.bandwidth() / 2).attr('y', (d) => { const t = y(Math.max(0, d.spend)); return clash(d) ? Math.max(t, y(d.income)) + 17 : t - 5; })
   .attr('text-anchor', 'middle').style('font-variant-numeric', 'tabular-nums').text((d) => gb.man(d.spend) + (gb.partial(d) ? '…' : ''));
  if (data.length > 1) svg.append('path').datum(data).attr('d', d3.line().x((d) => x(d.month) + x.bandwidth() / 2).y((d) => y(d.income)))
   .style('fill', 'none').style('stroke', dash.colors[1]).style('stroke-width', 1.5).style('pointer-events', 'none');
  const inc = svg.append('g').style('pointer-events', 'none').selectAll('g').data(data).join('g');
  inc.append('circle').attr('cx', (d) => x(d.month) + x.bandwidth() / 2).attr('cy', (d) => y(d.income)).attr('r', 3.5)
   .style('fill', (d) => (gb.partial(d) ? 'var(--color-bg)' : dash.colors[1])).style('stroke', dash.colors[1]).style('stroke-width', 1.5);
  if (showLabels) inc.append('text').attr('x', (d) => x(d.month) + x.bandwidth() / 2).attr('y', (d) => y(d.income) - 8)
   .attr('text-anchor', 'middle').style('font-variant-numeric', 'tabular-nums').style('fill', 'var(--color-fg)').style('paint-order', 'stroke').style('stroke', 'var(--color-panel)').style('stroke-width', '4px').text((d) => gb.man(d.income));
  // interaction: click = pick month, drag = sum range, hover = tooltip
  const tip = d3.select(el).append('div').attr('class', 'gb-tip').style('display', 'none');
  const monthAt = (px) => data.reduce((a, b) => (Math.abs(x(b.month) + x.bandwidth() / 2 - px) < Math.abs(x(a.month) + x.bandwidth() / 2 - px) ? b : a)).month;
  const brush = d3.brushX().extent([[m.l, m.t - 14], [W - m.r, H - m.b]])
   .on('end', (e) => {
    if (!e.sourceEvent) return;
    if (!e.selection) { const [px] = d3.pointer(e.sourceEvent, svg.node()); gb.goMonth(monthAt(px)); return; }
    const [a, b] = e.selection;
    const hit = data.filter((d) => x(d.month) + x.bandwidth() >= a && x(d.month) <= b).map((d) => d.month);
    if (hit.length) dash.setParams({ rfrom: hit[0], rto: hit[hit.length - 1] });
   });
  const bg = svg.append('g').call(brush);
  bg.select('.overlay').style('cursor', 'pointer');
  svg.on('mousemove', (e) => {
   const [px, py] = d3.pointer(e, el);
   const d = data.find((r) => r.month === monthAt(d3.pointer(e, svg.node())[0]));
   if (!d) return;
   const rb = dash.data('routinebym');
   const items = rb.status === 'ok' ? rb.data.filter((r) => r.month === d.month).map((r) => `  · ${r.label} ${gb.won(r.amt)}`) : [];
   tip.style('display', null).selectAll('div').data([gb.monthLabel(d.month) + (gb.partial(d) ? ` (${Number(d.last.slice(8, 10))}일까지 기록)` : ''), `지출 ${gb.won(d.spend)}`, `정기 지출 ${gb.won(d.routine)}`, ...items, `수입 ${gb.won(d.income)}`]).join('div').text((t) => t).style('white-space', 'pre');
   const tw = tip.node().offsetWidth, th = tip.node().offsetHeight;
   tip.style('left', `${Math.min(Math.max(0, px - tw / 2), W - tw)}px`).style('top', `${Math.max(0, py - th - 12)}px`);
  }).on('mouseleave', () => tip.style('display', 'none'));
  tip.raise();
 });

 // Range summary
 const rs = () => { const s = dash.data('rangesum'); return s.status === 'ok' && s.data.length ? s.data[0] : null; };
 dash.draw('rs-title', (el) => { const r = rs(); el.textContent = r ? `${r.custom ? '선택 기간' : '보이는 기간'} · ${gb.monthLabel(r.from)}${r.from !== r.to ? ` ~ ${gb.monthLabel(r.to)}` : ''} (${r.months}개월)` : '—'; });
 const rsDraw = (name, f) => dash.draw(name, (el) => { const r = rs(); el.textContent = r ? gb.won(r[f]) : '—'; el.classList.toggle('gb-up', f === 'net' && r && r.net < 0); });
 rsDraw('rs-spend', 'spend'); rsDraw('rs-income', 'income'); rsDraw('rs-net', 'net'); rsDraw('rs-avg', 'avg_spend');
 dash.draw('rs-note', (el) => { const r = rs(); el.textContent = !r ? '' : (r.partial ? '진행 중인 달이 포함돼 있어요. ' : '') + ''; });

 // Span / range controls
 document.querySelectorAll('.gb-span-btn').forEach((b) => b.addEventListener('click', () => dash.setParams({ span: Number(b.dataset.span), rfrom: null, rto: null })));
 const applyRange = () => {
  const f = document.querySelector('.gb-rfrom'), t = document.querySelector('.gb-rto');
  if (!f || !t || !f.value || !t.value || !f.validity.valid || !t.validity.valid) return;
  const [a, b] = f.value <= t.value ? [f.value, t.value] : [t.value, f.value];
  dash.setParams({ rfrom: a, rto: b });
 };
 document.querySelectorAll('.gb-rfrom, .gb-rto').forEach((i) => i.addEventListener('change', applyRange));
 document.querySelectorAll('.gb-rclear').forEach((b) => b.addEventListener('click', () => dash.setParams({ rfrom: null, rto: null })));
 dash.onData(() => {
  const p = dash.params(), n = gb.span(), mo = dash.data('monthly'), win = mo.status === 'ok' ? gb.window(mo.data) : [], custom = !!(p.rfrom && p.rto);
  const lo = custom ? p.rfrom : win.length ? win[0].month : '', hi = custom ? p.rto : win.length ? win[win.length - 1].month : '';
  document.querySelectorAll('.gb-rclear').forEach((b) => { b.hidden = !custom; });
  document.querySelectorAll('.gb-span-btn').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.span) === n)));
  document.querySelectorAll('.gb-rfrom').forEach((i) => { if (document.activeElement !== i) i.value = lo; });
  document.querySelectorAll('.gb-rto').forEach((i) => { if (document.activeElement !== i) i.value = hi; });
 });

 // Transaction table
 gb.table = (rows, withCat) => {
  const wrap = document.createElement('div'); wrap.className = 'gb-wrap';
  const t = document.createElement('table'); t.className = 'gb-table';
  t.dataset.source = 'tx'; t.dataset.rowKey = 'id';
  const cols = [['date', '날짜'], ...(withCat ? [['cat', '항목']] : []), ['name', '내용'], ['sub', '세부'], ['pay', '결제수단'], ['amt', '금액']];
  const thead = t.createTHead().insertRow();
  cols.forEach(([f, label]) => { const th = document.createElement('th'); th.textContent = label; th.dataset.field = f; if (f === 'amt') th.className = 'num'; thead.appendChild(th); });
  const tb = t.createTBody();
  rows.forEach((r) => {
   const tr = tb.insertRow(); if (!r.cash) tr.dataset.key = r.id;
   cols.forEach(([f]) => {
    const td = tr.insertCell();
    if (f === 'date') td.textContent = `${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))}`;
    else if (f === 'amt') { td.className = 'num' + (Number(r.amt) < 0 ? ' gb-neg' : ''); td.textContent = gb.won(Number(r.amt)); }
    else if (f === 'name') { td.className = 'nm'; td.textContent = r.name; if (r.flag) { const s = document.createElement('span'); s.className = 'gb-flag'; s.textContent = '확인 필요'; td.appendChild(s); } }
    else td.textContent = r[f] || '';
   });
  });
  wrap.appendChild(t); return wrap;
 };

 // Compact list grouped by day (1일 → 말일)
 gb.wd = ['일', '월', '화', '수', '목', '금', '토'];
 gb.isBig = (r) => r.kind === '지출' && Number(r.amt) >= gb.ix(dash.data('edits').data).big; // 강조할 큰 지출. 기준은 관리 › 표시 설정 (edits의 'set' 문서)
 gb.item = (r, meta) => {
  const it = document.createElement('div'); it.className = 'gb-item';
  const nm = document.createElement('div'); nm.className = 'gb-iname';
  const b = document.createElement('b'); b.textContent = r.name + (r.cash ? ' (현금)' : '');
  if (r.flag) { const f = document.createElement('span'); f.className = 'gb-flag'; f.textContent = '확인 필요'; b.appendChild(f); }
  nm.appendChild(b);
  const m = meta.filter(Boolean).join(' · ');
  if (m) { const sm = document.createElement('small'); sm.textContent = m; nm.appendChild(sm); }
  if (r.edited) { const f = document.createElement('span'); f.className = 'gb-edited'; f.textContent = r.edited === 'name' ? '규칙' : '수정됨'; b.appendChild(f); }
  else if (Number(r.review)) { const f = document.createElement('span'); f.className = 'gb-flag'; f.textContent = '검토'; b.appendChild(f); }
  const a = document.createElement('span'); a.className = 'gb-iamt' + (Number(r.amt) < 0 ? ' gb-neg' : ''); if (gb.isBig(r)) it.classList.add('gb-hi'); a.textContent = gb.won(Number(r.amt));
  
  const right = document.createElement('span'); right.className = 'gb-iright'; right.appendChild(a);
  if (!r.cash) {
   const eb = document.createElement('button'); eb.type = 'button'; eb.className = 'gb-editbtn'; eb.textContent = '✎'; eb.setAttribute('aria-label', `${r.name} 분류 수정`);
   eb.addEventListener('click', (ev) => { ev.stopPropagation(); gb.openEditor(it, r); });
   right.appendChild(eb);
  }
  it.append(nm, right); return it;
 };
 gb.editPath = async () => ({ db: GBStore.db, base: 'edits' });
 gb.openEditor = (it, r) => {
  if (it.querySelector('.gb-editor')) return;
  const f = document.createElement('form'); f.className = 'gb-editor';
  const ci = document.createElement('select'); ci.className = 'gb-select'; ci.setAttribute('aria-label', '항목'); ci.required = true;
  const cur = r.kind === '이체' ? '내부 이체' : r.cid, ck = r.kind === '수입' || (r.kind === '이체' && Number(r.amt) < 0) ? '수입' : '지출';
  const opts = [...gb.tax(dash.data('edits').data).list(ck), { id: '내부 이체', name: '내부 이체' }];
  [...opts, ...(opts.some((c) => c.id === cur) ? [] : [{ id: cur, name: r.cat }]), { id: '__new', name: '＋ 새 항목 만들기' }].forEach((c) => { const o = document.createElement('option'); o.value = c.id; o.textContent = c.name; if (c.id === cur) o.selected = true; ci.appendChild(o); });
  const ni = document.createElement('input'); ni.placeholder = '새 항목 이름'; ni.setAttribute('aria-label', '새 항목 이름'); ni.maxLength = 20; ni.hidden = true;
  ci.addEventListener('change', () => { ni.hidden = ci.value !== '__new'; if (!ni.hidden) ni.focus(); });
  const si = document.createElement('input'); si.value = r.kind === '이체' || gb.autoSub(r) ? '' : r.sub || ''; si.placeholder = '메모 (선택)'; si.setAttribute('aria-label', '메모'); si.maxLength = 40;
  const ok = document.createElement('button'); ok.type = 'submit'; ok.className = 'gb-btn'; ok.textContent = '저장';
  const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'gb-linkbtn'; reset.textContent = '원래대로';
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'gb-linkbtn'; cancel.textContent = '취소';
  const msg = document.createElement('span'); msg.className = 'gb-msg'; msg.hidden = true; msg.textContent = '저장되지 않았어요.';
  const allLab = document.createElement('label'); allLab.className = 'gb-check';
  const all = document.createElement('input'); all.type = 'checkbox'; 
  const name0 = gb.baseName(r.name), kind0 = r.kind0 || r.kind, raw = dash.data('tx').data || [], same = gb.applyEdits(raw.filter((x) => x.kind === kind0 && gb.baseName(x.name) === name0), dash.data('edits').data);
  const mixed = new Set(same.map((x) => x.cat)).size > 1 || gb.manyUse.test(name0); // 여러 용도로 쓰는 이름
  all.checked = r.edited === 'name' || (r.edited !== 'one' && !mixed);
  allLab.append(all, ` '${name0}' 전부 적용 (${same.length}건)`);
  if (mixed) allLab.title = '여러 용도로 쓰는 이름이라 이 건만 바꾸도록 해 두었어요';
  const rc = document.createElement('select'); rc.className = 'gb-select'; rc.setAttribute('aria-label', '정기 결제'); [['0', '정기 아님'], ['1', '매달'], ['2', '1년마다']].forEach(([v, t]) => rc.append(new Option(t, v))); const r0 = r.annual ? 2 : r.routine ? 1 : 0; rc.value = String(r0);
  const kept = (dash.data('edits').data || []).find((e) => e && e.id === (r.edited === 'one' ? r.ekey : r.nkey));
  const rt = () => (Number(rc.value) !== r0 ? { routine: Number(rc.value) } : kept && kept.routine != null ? { routine: kept.routine } : {});
  f.append(ci, ni, si, rc, allLab, ok, reset, cancel, msg);
  const key = r.ekey || gb.hkey(r), nkey = r.nkey || gb.ruleKey(r);
  f.addEventListener('submit', async (e) => { e.preventDefault(); let cat = ci.value; if (!cat) return;
   msg.textContent = '저장되지 않았어요.';
   try {
    const { db, base } = await gb.editPath();
    if (cat === '__new') {
     const nm = ni.value.trim(), has = gb.tax(dash.data('edits').data).list(ck).find((c) => c.name === nm);
     if (!nm || ['내부 이체', '전체'].includes(nm) || dash.data('edits').status !== 'ok') { msg.textContent = '새 항목 이름을 적어 주세요.'; msg.hidden = false; return; }
     cat = has ? has.id : await gb.addCat([], ck, nm);
    }
    if (all.checked) { await db.doc(`${base}/${nkey}`).set({ type: 'name', kind: kind0, name: name0, cat, sub: si.value.trim(), ts: Date.now(), ...rt() }); try { await db.doc(`${base}/${key}`).delete(); } catch {} }
    else await db.doc(`${base}/${key}`).set({ src: `${r.date}|${Number(r.amt)}|${r.name}`, cat, sub: si.value.trim(), ts: Date.now(), ...rt() });
    f.remove();
   } catch { msg.hidden = false; } });
  reset.addEventListener('click', async () => { try { const { db, base } = await gb.editPath(); await db.doc(`${base}/${key}`).delete(); if (r.edited === 'name') await db.doc(`${base}/${nkey}`).delete();
   const x = gb.ix(dash.data('edits').data), p1 = x.rowPack.has(key), p2 = r.edited === 'name' && x.namePack.has(`${kind0}|${name0}`); // '항목 정리'에서 옮긴 것도 취소
   if (p1 || p2) await db.doc(`${base}/p${Date.now().toString(36)}r`).set({ type: 'pack', kind: kind0, to: '', names: JSON.stringify(p2 ? [[kind0, name0]] : []), rows: JSON.stringify(p1 ? [key] : []), ts: Date.now() });
   f.remove(); } catch { msg.hidden = false; } });
  cancel.addEventListener('click', () => f.remove());
  f.addEventListener('click', (e) => e.stopPropagation());
  it.appendChild(f); ci.focus();
 };
 { // 표시 설정: 폰과 컴퓨터가 같이 쓰도록 직접 고친 내용과 함께 저장
  const on = document.querySelector('.gb-bigon'), v = document.querySelector('.gb-bigv'), msg = document.getElementById('pref-msg'), say = (t) => { msg.textContent = t; msg.hidden = !t; };
  const cur = () => (dash.data('edits').data || []).find((e) => e && e.id === 'set') || {};
  const show = () => { const c = cur(); on.checked = !c.bigOff; v.disabled = !!c.bigOff; if (document.activeElement !== v) v.value = String((Number(c.big) || 1e5) / 1e4); };
  const save = async () => {
   const n = Math.round(Number(v.value)); if (!(n >= 1 && n <= 1e5)) { say('1 이상의 숫자를 적어 주세요.'); return; }
   try { if (dash.data('edits').status !== 'ok') throw 0; const { db, base } = await gb.editPath(); await db.doc(`${base}/set`).set({ type: 'set', big: n * 1e4, bigOff: !on.checked, ts: Date.now() }); say(''); } catch { say('저장되지 않았어요. 다시 시도해 주세요.'); show(); }
  };
  on.addEventListener('change', save); v.addEventListener('change', save); v.addEventListener('keydown', (e) => { if (e.key === 'Enter') v.blur(); });
  dash.onData(show);
 }
 gb.linesOpen = new Set(); gb.voidOpen = new Set();
 gb.splitVoid = (rows) => { // 결제하고 같은 금액으로 취소한 짝 찾기
  const used = new Set(), voids = [];
  rows.filter((r) => Number(r.amt) < 0).forEach((n) => {
   const p = rows.filter((r) => !used.has(r) && Number(r.amt) === -Number(n.amt) && r.name === n.name && r.date <= n.date).sort((a, b) => d3.descending(a.date, b.date))[0];
   if (p) { used.add(p); used.add(n); voids.push(p, n); }
  });
  return { live: rows.filter((r) => !used.has(r)), voids };
 };
 gb.dayList = (rows, withCat) => {
  const box = document.createElement('div'), body = document.createElement('div'); body.className = 'gb-lines';
  const byTime = (a, b) => d3.ascending(a.date, b.date) || d3.ascending(a.time || '', b.time || '');
  const { live, voids } = gb.splitVoid(rows), g = document.querySelector('.gb'), max = g && g.clientWidth < 700 ? 20 : 40;
  const key = `${dash.params().month}|${withCat}|${rows.length}|${rows.length ? rows[0].cat : ''}`;
  const line = (r) => {
   const it = gb.item(r, [withCat ? r.cat : '', gb.memo(r), r.pay]);
   it.addEventListener('click', (e) => { if (!e.target.closest('button, form')) it.classList.toggle('full'); });
   return it;
  };
  const dl = (d) => { const dt = new Date(`${d}T00:00:00Z`); return `${dt.getUTCMonth() + 1}/${dt.getUTCDate()} (${gb.wd[dt.getUTCDay()]})`; };
  const fill = () => {
   const sorted = [...live].sort(byTime), list = gb.linesOpen.has(key) || sorted.length <= max + 5 ? sorted : sorted.slice(0, max);
   body.replaceChildren(...d3.groups(list, (r) => r.date).map(([date, items]) => {
    const day = document.createElement('div'); day.className = 'gb-lday';
    const h = document.createElement('div'); h.className = 'gb-ldate';
    const l = document.createElement('span'); l.textContent = dl(date); h.appendChild(l);
    const whole = live.filter((r) => r.date === date);
    if (whole.length > 1) { const t = document.createElement('span'); t.textContent = `${whole.length}건 ${gb.won(d3.sum(whole, (r) => Number(r.amt)))}`; h.appendChild(t); }
    day.append(h, ...items.map(line)); return day;
   }));
   more.hidden = list.length === sorted.length; more.textContent = `${sorted.length - list.length}건 더 보기`;
  };
  const more = document.createElement('button'); more.type = 'button'; more.className = 'gb-morebtn';
  more.addEventListener('click', () => { gb.linesOpen.add(key); fill(); });
  fill(); box.append(body, more);
  if (voids.length) {
   const d = document.createElement('details'); d.className = 'gb-voids'; d.open = gb.voidOpen.has(key);
   const sm = document.createElement('summary'); sm.textContent = `결제했다가 취소한 ${voids.length / 2}건 (합계 0원)`;
   const w = document.createElement('div'); w.className = 'gb-lines';
   w.append(...voids.map((r) => { const it = line(r); const b = it.querySelector('b'); if (b) b.prepend(`${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))} `); return it; }));
   d.append(sm, w); d.addEventListener('toggle', () => { if (d.open) gb.voidOpen.add(key); else gb.voidOpen.delete(key); });
   box.appendChild(d);
  }
  return box;
 };
 gb.rankList = (rows) => {
  const box = document.createElement('div'); box.className = 'gb-review';
  const yr = dash.params().rv === 'all';
  rows.forEach((r) => {
   const it = gb.item(r, [`${yr ? `${r.date.slice(2, 4)}년 ` : ''}${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))}`, r.cat, gb.memo(r)]);
   const why = document.createElement('small'); why.className = 'gb-why'; why.textContent = gb.whyReview(r);
   const nm = it.querySelector('.gb-iname'); if (nm) { nm.querySelectorAll('.gb-flag').forEach((f) => f.remove()); if (why.textContent) nm.appendChild(why); }
   const inc = r.kind === '수입', am = it.querySelector('.gb-iamt'), tag = document.createElement('span'); tag.className = 'gb-kind' + (inc ? ' in' : ''); tag.textContent = inc ? '수입' : Number(r.amt) < 0 ? '환불' : '지출';
   if (am) { am.before(tag); if (inc) am.classList.add('gb-inc'); }
   it.addEventListener('click', (e) => { if (e.target.closest('button, form')) return; const f = it.querySelector('.gb-editor'); if (f) f.remove(); else gb.openEditor(it, r); });
   box.appendChild(it);
  });
  return box;
 };

 // Category lists (spend / income / transfers)
 gb.catList = (el, calcId, kind) => {
  const c = dash.data(calcId), t = dash.data('tx'), sc = dash.data('subcat');
  if (!gb.status(el, c, '항목별 합계')) return;
  const month = dash.params().month, min = Number(dash.params().min) || 0, open = gb.open[kind];
  const max = d3.max(c.data, (r) => r.amt) || 1;
  if (!c.data.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = '이 달에는 내역이 없어요.'; el.replaceChildren(p); return; }
  el.replaceChildren(...c.data.map((row) => {
   const det = document.createElement('details'); det.className = 'gb-cat'; det.id = `${kind}-${row.cat}`.replace(/[^\w가-힣-]/g, '_');
   const sum = document.createElement('summary');
   const nm = document.createElement('span'); nm.className = 'gb-cname'; nm.textContent = row.cat;
   const track = document.createElement('div'); track.className = 'gb-track';
   const fill = document.createElement('div'); fill.className = 'gb-fill';
   fill.style.width = `${Math.max(0, (row.amt / max) * 100)}%`; fill.style.background = dash.colors[0]; track.appendChild(fill);
   const amt = document.createElement('div'); amt.className = 'gb-camt';
   const where = `cat=${encodeURIComponent(row.cat)}`;
   const a = document.createElement('span'); a.textContent = gb.won(row.amt); 
   const small = document.createElement('small');
   const n = document.createElement('span'); n.textContent = row.n; 
   small.append(n, '건');
   if (kind === '지출') { const sh = document.createElement('span'); sh.textContent = row.share;  small.append(' · ', sh, '%'); }
   amt.append(a, small);
   sum.append(nm, track, amt);
   const body = document.createElement('div'); body.className = 'gb-body';
   const fillBody = () => {
    const subs = sc.status === 'ok' ? sc.data.filter((r) => r.kind === kind && r.cat === row.cat && r.sub) : [];
    const chips = document.createElement('div'); chips.className = 'gb-chips';
    subs.forEach((s) => {
     const ch = document.createElement('span'); ch.className = 'gb-chip';
     const v = document.createElement('span'); v.textContent = gb.won(s.amt);
     
     ch.append(`${s.sub} `, v); chips.appendChild(ch);
    });
    const rows = t.status === 'ok' ? gb.merge(t.data, dash.data('cash').data, dash.data('edits').data).filter((r) => r.kind === kind && r.month === month && r.cat === row.cat && Math.abs(Number(r.amt)) >= min) : [];
    const parts = subs.length ? [chips] : [];
    if (rows.length) parts.push(gb.dayList(rows, false));
    else { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = t.status === 'ok' ? `금액 필터(${gb.won(min)} 이상)에 맞는 내역이 없어요.` : '내역을 불러오는 중이에요.'; parts.push(p); }
    body.replaceChildren(...parts);
   };
   det.append(sum, body);
   if (open.has(row.cat)) { det.open = true; fillBody(); }
   det.addEventListener('toggle', () => { if (det.open) { open.add(row.cat); fillBody(); } else open.delete(row.cat); });
   return det;
  }));
 };
 dash.draw('cat-whole', (el) => { // 항목이 아니라 그 달 전부를 날짜별로 보는 버튼
  const c = dash.data('bycat'), k = dash.data('kpi');
  if (c.status !== 'ok' || k.status !== 'ok' || !k.data[0]) { el.replaceChildren(); return; }
  const mk = (cls, ...kids) => { const e = document.createElement('span'); e.className = cls; e.append(...kids); return e; };
  const v = d3.select(document.createElementNS('http://www.w3.org/2000/svg', 'svg')).attr('viewBox', '0 0 24 24').attr('aria-hidden', 'true'); v.append('path').attr('d', 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01');
  const b = document.createElement('button'), on = gb.isAll(); b.type = 'button'; b.className = 'gb-whole'; b.setAttribute('aria-pressed', String(on));
  b.append(mk('t', v.node(), '전체 보기'), mk('a', gb.num(k.data[0].spend, 'kpi', 'spend')), mk('s', `${d3.sum(c.data, (r) => r.n)}건 · 날짜별`));
  b.addEventListener('click', () => dash.setParams({ all: !on })); el.replaceChildren(b);
 });
 dash.draw('cat-tiles', (el) => {
  const c = dash.data('bycat');
  if (!gb.status(el, c, '항목별 합계')) return;
  if (!c.data.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = '이 달에는 지출이 없어요.'; el.replaceChildren(p); return; }
  const sel = gb.isAll() ? [] : gb.sel();
  const keep = el.scrollLeft;
  el.replaceChildren(...c.data.map((row) => {
   const i = sel.indexOf(row.cat);
   const b = document.createElement('button'); b.type = 'button'; b.className = 'gb-tile';
   b.setAttribute('aria-pressed', String(i >= 0));
   const pend = row.cat === '확인 필요', rank = pend ? 99 : c.data.indexOf(row);
   if (pend) b.classList.add('gb-pend');
   b.style.borderLeftColor = i >= 0 ? (gb.isSum() ? 'var(--gb-accent)' : dash.colors[i]) : rank < 3 ? `color-mix(in srgb, var(--gb-accent) ${[100, 65, 38][rank]}%, var(--color-panel))` : 'var(--color-border-line)';
   if (rank < 3) b.classList.add('gb-top');
   const where = `cat=${encodeURIComponent(row.cat)}`;
   const n = document.createElement('span'); n.className = 'gb-tn'; n.textContent = row.cat;
   const a = document.createElement('span'); a.className = 'gb-ta'; a.textContent = gb.won(row.amt); 
   const s = document.createElement('span'); s.className = 'gb-ts';
   const sh = document.createElement('span'); sh.textContent = row.share; 
   const ct = document.createElement('span'); ct.textContent = row.n; 
   s.append(sh, '% · ', ct, '건');
   b.append(n, a, s);
   const cg = dash.data('catchg'), ch = cg.status === 'ok' ? cg.data.find((x) => x.cat === row.cat) : null;
   if (ch && ch.diff && !pend) {
    const t = document.createElement('span'); t.className = 'gb-delta';
        const w = document.createElement('span'); w.className = 'gb-dv ' + (ch.diff > 0 ? 'gb-up' : 'gb-down');
    const v = document.createElement('span'); v.textContent = gb.won(ch.diff_abs);
    
    w.append(ch.diff > 0 ? '▲ ' : '▼ ', v); t.append(w);
    b.appendChild(t);
   }
   b.addEventListener('click', () => gb.pickCat(row.cat));
   const peek = (on) => { clearTimeout(gb.peekT); gb.peekT = setTimeout(() => { const w = b.closest('.gb-catwrap'); gb.peek = on && w && b.isConnected ? { cat: row.cat, x: b.getBoundingClientRect().left - w.getBoundingClientRect().left, w: w.clientWidth } : null; dash.draw('cat-pop'); }, on ? 180 : 60); };
   b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') peek(true); });
   b.addEventListener('pointerleave', () => peek(false));
   b.addEventListener('focus', () => { if (b.matches(':focus-visible')) peek(true); });
   b.addEventListener('blur', () => peek(false));
   return b;
  }));
  // 한 줄이 넘치면 옆으로 넘긴다. 고른 항목이 가려져 있으면 보이는 곳까지 옮긴다
  const edge = () => { el.classList.toggle('more-r', el.scrollLeft + el.clientWidth < el.scrollWidth - 4); el.classList.toggle('more-l', el.scrollLeft > 4); };
  el.scrollLeft = keep; el.onscroll = edge;
  const on = el.querySelector('[aria-pressed="true"]');
  if (on && sel.length === 1) { const l = on.offsetLeft - el.offsetLeft, r = l + on.offsetWidth; if (l < el.scrollLeft) el.scrollLeft = l - 24; else if (r > el.scrollLeft + el.clientWidth) el.scrollLeft = r - el.clientWidth + 24; }
  edge();
 });

 gb.ramp = (i, base) => `color-mix(in srgb, ${base || 'var(--gb-accent)'} ${[100, 72, 52, 37, 25, 15][Math.min(i, 5)]}%, var(--color-panel))`;
 gb.donut = (el, src, colorOf, pick) => {
  const s = dash.data(src);
  if (!gb.status(el, s, '비중')) return;
  const rows = s.data;
  if (!rows.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = gb.sel().length ? '이 달에는 지출이 없어요.' : '항목을 골라 주세요.'; el.replaceChildren(p); return; }
  const S = 116, R0 = S / 2, box = document.createElement('div'); box.className = 'gb-donutpie';
  const list = document.createElement('ul'); list.className = 'gb-donutlist';
  const sel = gb.sel(), mark = (i) => { arcs.style('opacity', (_, j) => (i == null || i === j ? 1 : 0.3)); [...list.children].forEach((li, j) => li.classList.toggle('dim', i != null && i !== j)); };
  const svg = d3.select(box).append('svg').attr('viewBox', `${-R0} ${-R0} ${S} ${S}`).attr('width', S).attr('height', S).attr('role', 'img').attr('aria-label', rows.map((r) => `${r.label} ${r.share}%`).join(', '));
  const arcs = svg.append('g').selectAll('path').data(d3.pie().sort(null).value((r) => r.amt)(rows)).join('path')
   .attr('d', d3.arc().innerRadius(R0 * 0.62).outerRadius((d) => (pick && !gb.isAll() && sel.includes(d.data.label) ? R0 - 1 : R0 - 4))).style('fill', (d, i) => colorOf(d.data, i)).style('stroke', 'var(--color-panel)').style('stroke-width', rows.length > 1 ? 1.5 : 0)
   .style('cursor', (d) => (pick && !d.data.rest ? 'pointer' : null)).on('mouseenter', (e, d) => { mark(d.index); mid(d.data); }).on('mouseleave', () => { mark(null); mid(null); })
   .on('click', (e, d) => { if (pick && !d.data.rest) gb.pickCat(d.data.label); });
  const t1 = svg.append('text').attr('text-anchor', 'middle').attr('y', -4).style('font-size', '11px').style('fill', 'var(--color-fg-muted)');
  const t2 = svg.append('text').attr('text-anchor', 'middle').attr('y', 13).style('font-size', '13px').style('font-weight', 700).style('fill', 'var(--color-fg)');
  const short = (v) => (v >= 1e4 ? `${Math.round(v / 1e4).toLocaleString('ko-KR')}만` : gb.won(v));
  const mid = (r) => { t1.text(r ? `${r.share}%` : '합계'); t2.text(short(r ? r.amt : d3.sum(rows, (x) => x.amt))); };
  mid(null);
  rows.forEach((r, i) => {
   const li = document.createElement('li'), can = pick && !r.rest, row = document.createElement(can ? 'button' : 'span'); row.className = 'gb-donutrow' + (pick && !gb.isAll() && sel.includes(r.label) ? ' on' : '');
   const dot = document.createElement('i'); dot.style.background = colorOf(r, i);
   const n = document.createElement('span'); n.className = 'gb-donutname'; n.textContent = r.label;
   const v = document.createElement('b'); v.textContent = `${r.share}%`; 
   row.append(dot, n, v); li.appendChild(row);
   if (can) { row.type = 'button'; row.addEventListener('click', () => gb.pickCat(r.label)); }
   li.addEventListener('mouseenter', () => { mark(i); mid(r); }); li.addEventListener('mouseleave', () => { mark(null); mid(null); });
   list.appendChild(li);
  });
  el.replaceChildren(box, list);
 };
 dash.draw('donut-all', (el) => gb.donut(el, 'catshare', (r, i) => (r.rest ? 'color-mix(in srgb, var(--color-fg) 14%, var(--color-panel))' : r.label === '확인 필요' ? 'color-mix(in srgb, var(--color-warn) 45%, var(--color-panel))' : gb.ramp(i)), true));
 dash.draw('donut-sel-title', (el) => { const sel = gb.sel(); el.textContent = gb.isAll() ? '많이 쓴 곳' : sel.length === 1 ? `${sel[0]} 안에서` : sel.length ? `고른 ${sel.length}개끼리` : '고른 항목 비중'; });
 dash.draw('donut-sel', (el) => {
  const sel = gb.sel(), many = sel.length > 1;
  gb.donut(el, 'selshare', (r, i) => (r.rest ? 'color-mix(in srgb, var(--color-fg) 14%, var(--color-panel))' : many && !gb.isSum() ? dash.colors[sel.indexOf(r.label)] : gb.ramp(i)), false);
 });

 gb.peek = null;
 dash.draw('cat-pop', (el) => {
  const p = gb.peek, t = dash.data('tx');
  if (!p || t.status !== 'ok') { el.replaceChildren(); return; }
  const all = gb.merge(t.data, dash.data('cash').data, dash.data('edits').data).filter((r) => r.kind === '지출' && r.month === dash.params().month && r.cat === p.cat);
  const live = gb.splitVoid(all).live.sort((a, b) => Number(b.amt) - Number(a.amt)), N = 8, list = live.length <= N + 1 ? live : live.slice(0, N);
  if (!list.length) { el.replaceChildren(); return; }
  const mk = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
  const card = mk('div', 'gb-catpopcard', mk('h4', '', `${p.cat} · 큰 금액순`), ...list.map((r) => mk('div', 'gb-poprow', mk('span', 'd', `${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))}`), mk('span', 'n', r.name, ...(gb.memo(r) ? [mk('small', '', ` ${gb.memo(r)}`)] : [])), mk('b', '', gb.won(Number(r.amt))))));
  if (live.length > list.length) card.append(mk('div', 'gb-dmore', `외 ${live.length - list.length}건 ${gb.won(d3.sum(live.slice(list.length), (r) => Number(r.amt)))}`));
  const w = Math.min(320, p.w); card.style.width = `${w}px`; card.style.left = `${Math.max(0, Math.min(p.x, p.w - w))}px`;
  el.replaceChildren(card);
 });

 dash.draw('cat-legend', (el) => {
  const sel = gb.sel();
  if (gb.isSum()) {
   const s = document.createElement('span'); const dot = document.createElement('i'); dot.style.background = 'var(--gb-accent)';
   s.append(dot, gb.isAll() ? '전체 지출' : sel.length ? `합산 ${sel.length}개: ${sel.join(', ')}` : '항목을 골라 주세요');
   el.replaceChildren(s); return;
  }
  const parts = sel.map((c, i) => { const s = document.createElement('span'); const dot = document.createElement('i'); dot.style.background = dash.colors[i]; s.append(dot, c); return s; });
  if (dash.params().csum && sel.length > 1 && gb.cmp() > 1) { const s = document.createElement('span'); const dot = document.createElement('i'); dot.style.background = 'var(--color-fg)'; s.append(dot, '선택 항목 합계'); parts.push(s); }
  el.replaceChildren(...parts);
 });

 dash.draw('cat-trend', (el) => {
  const s = dash.data('catbym'), mo = dash.data('monthly');
  if (!gb.status(el, s, '항목별 월 지출')) return;
  const sel = gb.sel();
  el.replaceChildren();
  if (!sel.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = '위에서 항목을 골라 주세요.'; el.appendChild(p); return; }
  const months = mo.status === 'ok' ? mo.data.map((r) => r.month) : [...new Set(s.data.map((r) => r.month))].sort();
  const val = (m, c) => { const r = s.data.find((d) => d.month === m && d.cat === c); return r ? r.amt : 0; };
  const sumPts = months.map((m) => ({ month: m, amt: d3.sum(sel, (c) => val(m, c)) }));
  const series = gb.isSum() ? [{ cat: gb.isAll() ? '전체' : `합산 ${sel.length}개`, total: true, pts: sumPts }] : sel.map((c) => ({ cat: c, pts: months.map((m) => ({ month: m, amt: val(m, c) })) }));
  const withSum = !gb.isSum() && !!dash.params().csum && sel.length > 1 && gb.cmp() > 1;
  if (withSum) series.push({ cat: '합계', sum: true, pts: months.map((m) => ({ month: m, amt: d3.sum(sel, (c) => val(m, c)) })) });
  const W = Math.max(280, el.clientWidth), H = 238, m = { t: 26, r: 14, b: 42, l: 52 };
  const x = d3.scalePoint().domain(months).range([m.l, W - m.r]).padding(0.5);
  const y = d3.scaleLinear().domain([Math.min(0, d3.min(series, (sr) => d3.min(sr.pts, (p) => p.amt))), d3.max(series, (sr) => d3.max(sr.pts, (p) => p.amt)) || 1]).nice().range([H - m.b, m.t]);
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', `${sel.join(', ')} 월별 지출 비교 선 그래프`);
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat((v) => (Math.abs(v) >= 1e4 ? `${v / 1e4}만` : v)))
   .call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').attr('x2', W - m.l - m.r).style('stroke', 'var(--cds-chart-grid)'));
  const step = W < 480 ? 2 : 1, shown = months.filter((_, i) => i % step === 0);
  svg.append('g').attr('transform', `translate(0,${H - m.b})`)
   .call(d3.axisBottom(x).tickValues(shown).tickFormat((v) => `${Number(v.slice(5))}월`).tickSize(0).tickPadding(8)).call(gb.yearTicks, shown)
   .call((g) => g.select('.domain').style('stroke', 'var(--cds-chart-axis)'));
  const cur = dash.params().month;
  if (x(cur) != null) svg.append('rect').attr('x', x(cur) - x.step() / 2).attr('width', x.step()).attr('y', m.t).attr('height', H - m.t - m.b).style('fill', 'var(--cds-chart-grid)').style('opacity', 0.5);
  series.forEach((sr, i) => {
   const col = sr.total ? 'var(--gb-accent)' : sr.sum ? 'var(--color-fg)' : dash.colors[i];
   if (sr.total) svg.append('path').datum(sr.pts).attr('d', d3.area().x((p) => x(p.month)).y0(y(0)).y1((p) => y(Math.max(0, p.amt)))).style('fill', 'var(--gb-accent)').style('opacity', 0.1);
   svg.append('path').datum(sr.pts).attr('d', d3.line().x((p) => x(p.month)).y((p) => y(p.amt))).style('fill', 'none').style('stroke', col).style('stroke-width', sr.sum ? 2.5 : 2).style('stroke-dasharray', sr.sum ? '6 4' : null);
   svg.append('g').selectAll('circle').data(sr.pts).join('circle').attr('cx', (p) => x(p.month)).attr('cy', (p) => y(p.amt)).attr('r', sr.sum ? 3.5 : 3).style('fill', col);
  });
  // 점마다 금액. 겹치면 위·아래로 옮기고, 자리가 없으면 뺀다 (고른 달을 먼저)
  const boxes = [], lab = svg.append('g');
  const lcol = (i) => (series.length === 1 ? 'var(--color-fg)' : series[i].sum ? 'var(--color-fg)' : dash.colors[i]);
  d3.cross(series.map((_, i) => i), d3.range(months.length)).sort((a, b) => (months[b[1]] === cur) - (months[a[1]] === cur) || b[1] - a[1]).forEach(([i, k]) => {
   const p = series[i].pts[k]; if (series.length > 1 && p.month !== cur && p !== d3.greatest(series[i].pts, (q) => q.amt)) return; // 여러 항목 비교 때는 고른 달과 최고액만
   const t = lab.append('text').attr('text-anchor', 'middle').text(Math.abs(p.amt) < 5000 ? '0' : `${Math.round(p.amt / 1e4).toLocaleString('ko-KR')}만`).style('font-size', '11.5px').style('fill', lcol(i)).style('font-weight', p.month === cur ? 700 : 500)
    .style('font-variant-numeric', 'tabular-nums').style('paint-order', 'stroke').style('stroke', 'var(--color-panel)').style('stroke-width', '3px').style('pointer-events', 'none');
   const w = t.node().getComputedTextLength() / 2 + 1, cx = Math.min(W - w, x(p.month));
   const spot = [-8, 17, -21, 30].map((d) => y(p.amt) + d).find((yy) => yy > 10 && yy < H - m.b - 2 && !boxes.some((b) => Math.abs(b.x - cx) < b.w + w && Math.abs(b.y - yy) < 12));
   if (spot == null) { t.remove(); return; }
   boxes.push({ x: cx, y: spot, w }); t.attr('x', cx).attr('y', spot);
  });
  const tip = d3.select(el).append('div').attr('class', 'gb-tip').style('display', 'none');
  const guide = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-reference)').style('display', 'none');
  svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).style('fill', 'transparent')
   .on('mousemove', (e) => {
    const [px, py] = d3.pointer(e, el);
    const mm = months.reduce((a, b) => (Math.abs(x(b) - px) < Math.abs(x(a) - px) ? b : a));
    guide.attr('x1', x(mm)).attr('x2', x(mm)).style('display', null);
    const ct = dash.data('cattop'), tops = ct.status === 'ok' ? ct.data.filter((r) => r.month === mm && sel.includes(r.cat)).sort((a, b) => b.amt - a.amt).slice(0, 3) : [];
    const heads = gb.isSum() ? [`${gb.isAll() ? '전체' : '합산'} ${gb.won(d3.sum(sel, (c) => val(mm, c)))}`] : series.map((sr) => `${sr.cat} ${gb.won(sr.sum ? d3.sum(sel, (c) => val(mm, c)) : val(mm, sr.cat))}`);
    const lines = [{ t: gb.monthLabel(mm), c: 'gb-tiph' }, ...heads.map((t) => ({ t })), ...(tops.length ? [{ t: '큰 지출', c: 'gb-tips' }] : []), ...tops.map((r) => ({ t: `${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))} ${((x) => (x.length > 22 ? `${x.slice(0, 21)}…` : x))(r.sub ? `${r.name} · ${r.sub}` : r.name)}`, a: gb.won(r.amt) }))];
    tip.style('display', null).selectAll('div').data(lines).join('div').attr('class', (d) => d.c || (d.a ? 'gb-tipr' : null)).each(function (d) { d3.select(this).selectAll('span').data(d.a ? [d.t, d.a] : [d.t]).join('span').text((t) => t); });
    const tw = tip.node().offsetWidth, th = tip.node().offsetHeight;
    tip.style('left', `${px + 14 + tw <= W ? px + 14 : Math.max(0, px - tw - 14)}px`).style('top', `${Math.max(-20, Math.min(py - 40, H - th))}px`);
   })
   .on('mouseleave', () => { tip.style('display', 'none'); guide.style('display', 'none'); })
   .on('click', (e) => { const [px] = d3.pointer(e, el); const mm = months.reduce((a, b) => (Math.abs(x(b) - px) < Math.abs(x(a) - px) ? b : a)); gb.goMonth(mm); });
 });

 dash.draw('cat-table', (el) => {
  const t = dash.data('tx');
  if (!gb.status(el, t, '거래 내역')) return;
  const sel = gb.sel(), month = dash.params().month, min = Number(dash.params().min) || 0;
  const rows = gb.merge(t.data, dash.data('cash').data, dash.data('edits').data).filter((r) => r.kind === '지출' && r.month === month && sel.includes(r.cat) && Math.abs(Number(r.amt)) >= min);
  if (!rows.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = sel.length ? (min ? `금액 필터(${gb.won(min)} 이상)에 맞는 내역이 없어요.` : '이 달에는 내역이 없어요.') : '위에서 항목을 골라 주세요.'; el.replaceChildren(p); return; }
  el.replaceChildren(gb.dayList(rows, sel.length > 1));
 });
 gb.pick = { 수입: null, 이체: null };
 gb.simpleTiles = (el, calcId, kind, detail) => {
  const c = dash.data(calcId);
  if (!gb.status(el, c, '항목별 합계')) return;
  if (!c.data.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = '이 달에는 내역이 없어요.'; el.replaceChildren(p); return; }
  if (gb.pick[kind] && !c.data.some((r) => r.cat === gb.pick[kind])) gb.pick[kind] = null;
  el.replaceChildren(...c.data.map((row) => {
   const on = gb.pick[kind] === row.cat;
   const b = document.createElement('button'); b.type = 'button'; b.className = 'gb-tile'; b.setAttribute('aria-pressed', String(on));
   b.style.borderLeftColor = on ? (kind === '수입' ? 'var(--color-ok)' : 'var(--color-fg-muted)') : 'var(--color-border-line)';
   const where = `cat=${encodeURIComponent(row.cat)}`;
   const n = document.createElement('span'); n.className = 'gb-tn'; n.textContent = row.cat;
   const a = document.createElement('span'); a.className = 'gb-ta'; a.textContent = gb.won(row.amt); 
   const st = document.createElement('span'); st.className = 'gb-ts';
   const ct = document.createElement('span'); ct.textContent = row.n; 
   st.append(ct, '건');
   b.append(n, a, st);
   b.addEventListener('click', () => { gb.pick[kind] = on ? null : row.cat; dash.draw(el.dataset.draw); dash.draw(detail); });
   return b;
  }));
 };
 gb.simpleDetail = (el, kind) => {
  const t = dash.data('tx');
  if (!gb.status(el, t, '거래 내역')) return;
  const month = dash.params().month, min = Number(dash.params().min) || 0, pk = gb.pick[kind];
  const rows = gb.merge(t.data, kind === '이체' ? [] : dash.data('cash').data, dash.data('edits').data)
   .filter((r) => r.kind === kind && r.month === month && (!pk || r.cat === pk) && Math.abs(Number(r.amt)) >= min);
  if (!rows.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = min ? `금액 필터(${gb.won(min)} 이상)에 맞는 내역이 없어요.` : '이 달에는 내역이 없어요.'; el.replaceChildren(p); return; }
  el.replaceChildren(gb.dayList(rows, !pk));
 };
 dash.draw('xfer-tiles', (el) => gb.simpleTiles(el, 'xfercat', '이체', 'xfer-detail'));
 dash.draw('xfer-detail', (el) => gb.simpleDetail(el, '이체'));

 // Calendar
 gb.day = null; gb.range = null; gb.rm = false; gb.rgOnly = false; // range: {a, b} 끝을 아직 안 골랐으면 b가 null, rm: '기간' 버튼으로 켠 상태
 gb.calDraw = () => { ['cal', 'cal-detail', 'cal-hint'].forEach((n) => dash.draw(n)); document.querySelectorAll('.gb-rm').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.rm === '1') === !!(gb.rm || gb.range)))); };
 gb.setDay = (d) => { gb.day = d; gb.range = null; gb.rm = false; gb.calDraw(); };
 gb.setRange = (a, b) => { gb.day = null; gb.range = b && b < a ? { a: b, b: a } : { a, b }; gb.calDraw(); };
 gb.rgRows = (a, b) => gb.merge(dash.data('tx').data || [], dash.data('cash').data || [], dash.data('edits').data || []).filter((r) => r.date >= a && r.date <= b && (r.kind === '지출' || r.kind === '수입'));
 gb.md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
 const mark = (g, a, b) => { g.classList.toggle('ranged', !!a); g.querySelectorAll('.gb-cell').forEach((c) => { const d = c.dataset.date, on = !!a && d >= a && d <= (b || a); c.classList.toggle('inr', on); c.classList.toggle('edge', on && (d === a || d === (b || a))); }); };
 document.querySelectorAll('.gb-rm').forEach((b) => b.addEventListener('click', () => { gb.rm = b.dataset.rm === '1'; gb.day = null; if (!gb.rm) gb.range = null; gb.calDraw(); }));
 dash.draw('cal-hint', (el) => {
  const g = gb.dragR;
  if (g) { const v = gb.rgRows(g.a, g.b), t = (k) => gb.won(d3.sum(v.filter((r) => r.kind === k), (r) => Number(r.amt))); el.textContent = `${gb.md(g.a)} ~ ${gb.md(g.b)} · 지출 ${t('지출')} · 수입 ${t('수입')}`; return; }
  el.textContent = gb.range && !gb.range.b ? '끝나는 날을 누르세요.' : gb.rm && !gb.range ? '시작하는 날을 누르거나 끌어서 고르세요.' : '';
 });
 dash.draw('cal', (el) => {
  const s = dash.data('byday'), t = dash.data('tx');
  el.classList.toggle('dash-skeleton', s.status === 'loading' || t.status === 'loading');
  if (t.status !== 'ok') { gb.status(el, t, '거래 내역'); return; }
  const m = dash.params().month, y = +m.slice(0, 4), mo = +m.slice(5, 7);
  const first = new Date(Date.UTC(y, mo - 1, 1)), last = new Date(Date.UTC(y, mo, 0));
  const start = new Date(first); start.setUTCDate(1 - first.getUTCDay());
  const end = new Date(last); end.setUTCDate(last.getUTCDate() + (6 - last.getUTCDay()));
  const iso = (d) => d.toISOString().slice(0, 10);
  const lo = iso(start), hi = iso(end);
  const all = gb.merge(t.data, dash.data('cash').data, dash.data('edits').data).filter((r) => r.date >= lo && r.date <= hi && (r.kind === '지출' || r.kind === '수입'));
  const rowsOf = d3.group(all, (r) => r.date);
  const spendOf = (d) => d3.sum((rowsOf.get(d) || []).filter((r) => r.kind === '지출'), (r) => Number(r.amt));
  const incOf = (d) => d3.sum((rowsOf.get(d) || []).filter((r) => r.kind === '수입'), (r) => Number(r.amt));
  const max = d3.max([...rowsOf.keys()].filter((d) => d.slice(0, 7) === m), spendOf) || 1;
  const small = el.clientWidth < 600;
  const grid = document.createElement('div'); grid.className = 'gb-cal' + (el.clientWidth >= 820 ? ' wide' : '');
  gb.wd.forEach((w) => { const h = document.createElement('div'); h.className = 'gb-calh'; h.textContent = w; grid.appendChild(h); });
  for (let d = new Date(start), k = 0; d <= end; d.setUTCDate(d.getUTCDate() + 1), k++) {
   const date = iso(d), other = date.slice(0, 7) !== m;
   const c = document.createElement('button'); c.type = 'button'; c.className = 'gb-cell' + (other ? ' other' : ''); c.dataset.date = date;
   if (k % 7 >= 4) c.classList.add('right');
   c.setAttribute('aria-pressed', String(gb.day === date));
   const dn = document.createElement('span'); dn.className = 'dn'; dn.textContent = other ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}` : d.getUTCDate(); c.appendChild(dn);
   const spd = spendOf(date), inc = incOf(date);
   if (spd > 0 && !other) c.style.background = `color-mix(in srgb, ${dash.colors[0]} ${Math.round(5 + 45 * Math.sqrt(Math.min(1, spd / max)))}%, transparent)`;
   if (date === gb.today()) c.classList.add('today');
   if (spd) { const e = document.createElement('span'); e.className = spd > 0 ? 'sp' : 'in'; e.textContent = small ? (spd > 0 ? gb.man2(spd) : `+${gb.man2(-spd)}`) : spd > 0 ? `−${gb.won(spd)}` : `환불 +${gb.won(-spd)}`; c.appendChild(e); }
   if (inc) { const e = document.createElement('span'); e.className = 'in'; e.textContent = small ? gb.man2(inc) : `+${gb.won(inc)}`; c.appendChild(e); }
   const list = rowsOf.get(date) || [];
   if (list.length) {
    const sp = list.filter((x) => x.kind === '지출').sort((a, b) => Number(b.amt) - Number(a.amt));
    const ic = list.filter((x) => x.kind === '수입').sort((a, b) => Number(b.amt) - Number(a.amt));
    const nIn = Math.min(ic.length, Math.max(sp.length ? 3 : 10, 10 - sp.length)), nSp = Math.min(sp.length, 10 - nIn);
    const pop = document.createElement('div'); pop.className = 'gb-dpop' + (sp.length && ic.length ? ' two' : '');
    const col = (title, arr, n, cls) => {
     if (!arr.length) return;
     const box = document.createElement('div'); box.className = 'gb-dcol';
     const h = document.createElement('h4'); h.textContent = `${title} ${arr.length}건`; box.appendChild(h);
     arr.slice(0, n).forEach((x) => { const row = document.createElement('div'); row.className = 'gb-drow'; const a = document.createElement('span'); a.textContent = x.name; const b = document.createElement('span'); b.className = cls; if (gb.isBig(x)) row.classList.add('gb-hi'); b.textContent = `${gb.won(Number(x.amt))}원`; row.append(a, b); box.appendChild(row); });
     if (arr.length > n) { const more = document.createElement('div'); more.className = 'gb-dmore'; more.textContent = `외 ${arr.length - n}건`; box.appendChild(more); }
     pop.appendChild(box);
    };
    col('지출', sp, nSp, ''); col('수입', ic, nIn, 'gb-inc');
    c.appendChild(pop);
   }
   c.addEventListener('click', (e) => {
    if (gb.dragSkip) return;
    const r = gb.range;
    if (e.shiftKey && gb.day) { gb.setRange(gb.day, date); return; }
    if (gb.rm) { if (r && !r.b) gb.setRange(r.a, date); else gb.setRange(date, null); return; }
    if (other) { gb.day = date; gb.range = null; gb.goMonth(date.slice(0, 7)); gb.calDraw(); return; }
    gb.setDay(gb.day === date ? null : date);
   });
   c.addEventListener('pointerdown', (e0) => { // 끌어서 기간 고르기. 손가락은 '기간'을 켰을 때만 (평소에는 화면 넘기기)
    if (e0.pointerType === 'mouse' ? e0.button !== 0 : !gb.rm) return;
    let to = date;
    const move = (e) => {
     if (e.pointerId !== e0.pointerId) return;
     const h = document.elementFromPoint(e.clientX, e.clientY), q = h && h.closest('.gb-cell'); if (!q || !q.dataset.date || q.dataset.date === to) return;
     to = q.dataset.date; e.preventDefault(); grid.classList.add('dragging');
     const a = to < date ? to : date, b = to < date ? date : to; gb.dragR = { a, b }; mark(grid, a, b); dash.draw('cal-hint');
    };
    const end = (e, ok) => {
     ['pointermove', 'pointerup', 'pointercancel', 'keydown'].forEach((n) => window.removeEventListener(n, on[n]));
     if (!gb.dragR) return;
     gb.dragR = null; gb.dragSkip = true; setTimeout(() => { gb.dragSkip = false; }, 0);
     if (ok && to !== date) gb.setRange(date, to); else gb.calDraw();
    };
    const on = { pointermove: move, pointerup: (e) => end(e, true), pointercancel: (e) => end(e, false), keydown: (e) => { if (e.key === 'Escape') end(e, false); } };
    Object.keys(on).forEach((n) => window.addEventListener(n, on[n], n === 'pointermove' ? { passive: false } : undefined));
   });
   grid.appendChild(c);
  }
  if (gb.rm) grid.classList.add('rm');
  if (gb.range) { mark(grid, gb.range.a, gb.range.b); grid.querySelectorAll('.inr').forEach((c) => c.setAttribute('aria-pressed', 'true')); }
  el.replaceChildren(grid);
 });

 dash.draw('lg-cum', (el) => { el.style.background = dash.colors[0]; });
 dash.draw('cumflow', (el) => {
  const s = dash.data('cumday');
  if (!gb.status(el, s, '누적 지출')) return;
  el.replaceChildren();
  const rows = s.data, cur = rows.filter((r) => r.cum != null), prev = rows.filter((r) => r.prev_cum != null);
  if (!cur.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = '이 달에는 지출이 없어요.'; el.appendChild(p); return; }
  const W = Math.max(240, el.clientWidth), H = 140, m = { t: 20, r: 16, b: 22, l: 56 };
  const x = d3.scaleLinear().domain([1, rows.length]).range([m.l, W - m.r]);
  const y = d3.scaleLinear().domain([Math.min(0, d3.min(cur, (r) => r.cum)), Math.max(1, d3.max(rows, (r) => Math.max(r.cum || 0, r.prev_cum || 0)))]).nice(3).range([H - m.b, m.t]);
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', '1일부터 말일까지 쌓인 지출, 지난달과 비교한 선 그래프');
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(3).tickFormat((v) => (v >= 1e4 ? `${(v / 1e4).toLocaleString('ko-KR')}만` : v)))
   .call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').attr('x2', W - m.l - m.r).style('stroke', 'var(--cds-chart-grid)'));
  svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues([1, 10, 20, rows.length]).tickFormat((v) => `${v}일`).tickSize(0).tickPadding(7))
   .call((g) => g.select('.domain').style('stroke', 'var(--cds-chart-axis)'));
  const line = (k) => d3.line().x((r) => x(r.day)).y((r) => y(r[k])).curve(d3.curveStepAfter);
  svg.append('path').datum(prev).attr('d', line('prev_cum')).style('fill', 'none').style('stroke', 'var(--color-fg-muted)').style('stroke-width', 1.5).style('stroke-dasharray', '4 3').style('opacity', 0.6);
  svg.append('path').datum(cur).attr('d', d3.area().x((r) => x(r.day)).y0(y(0)).y1((r) => y(r.cum)).curve(d3.curveStepAfter)).style('fill', dash.colors[0]).style('opacity', 0.1);
  svg.append('path').datum(cur).attr('d', line('cum')).style('fill', 'none').style('stroke', dash.colors[0]).style('stroke-width', 2.2);
  const end = cur[cur.length - 1];
  svg.append('circle').attr('cx', x(end.day)).attr('cy', y(end.cum)).attr('r', 3.5).style('fill', dash.colors[0]);
  svg.append('text').attr('x', x(end.day)).attr('y', y(end.cum) - 8).attr('text-anchor', end.day > rows.length - 4 ? 'end' : 'middle').style('font-weight', 650).style('fill', 'var(--color-fg)')
   .style('paint-order', 'stroke').style('stroke', 'var(--color-panel)').style('stroke-width', '4px').text(`${Math.round(end.cum / 1e4).toLocaleString('ko-KR')}만`);
  const tip = d3.select(el).append('div').attr('class', 'gb-tip').style('display', 'none');
  const guide = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-reference)').style('display', 'none');
  svg.append('rect').attr('x', m.l).attr('y', 0).attr('width', W - m.l - m.r).attr('height', H - m.b).style('fill', 'transparent')
   .on('mousemove', (e) => {
    const [px, py] = d3.pointer(e, el), r = rows[Math.min(rows.length, Math.max(1, Math.round(x.invert(px)))) - 1];
    guide.attr('x1', x(r.day)).attr('x2', x(r.day)).style('display', null);
    tip.style('display', null).selectAll('div').data([`${r.day}일까지`, ...(r.cum != null ? [`이 달 ${gb.won(r.cum)}`, `그날 쓴 돈 ${gb.won(r.spend)}`] : []), ...(r.prev_cum != null ? [`지난달 ${gb.won(r.prev_cum)}`] : [])]).join('div').text((t) => t);
    const tw = tip.node().offsetWidth;
    tip.style('left', `${px + 12 + tw > W ? Math.max(0, px - tw - 12) : px + 12}px`).style('top', `${Math.max(0, py - 40)}px`);
   }).on('mouseleave', () => { tip.style('display', 'none'); guide.style('display', 'none'); });
 });
 dash.draw('topdays', (el) => {
  const s = dash.data('topdays');
  if (!gb.status(el, s, '많이 쓴 날')) return;
  const max = d3.max(s.data, (r) => r.spend) || 1;
  el.replaceChildren(...s.data.map((r) => {
   const mk = (c, t) => { const e = document.createElement('span'); e.className = c; e.textContent = t; return e; };
   const b = document.createElement('button'); b.type = 'button'; b.className = 'gb-topday';
   const bar = mk('gb-tdbar', ''), fill = document.createElement('i'); fill.style.width = `${Math.max(2, (r.spend / max) * 100)}%`; fill.style.background = dash.colors[0]; bar.appendChild(fill);
   const v = mk('gb-tdamt', gb.won(r.spend)); 
   b.append(mk('gb-tdday', `${Number(r.date.slice(8, 10))}일 (${gb.wd[new Date(`${r.date}T00:00:00Z`).getUTCDay()]})`), mk('gb-tdname', r.n > 1 ? `${r.name} 외 ${r.n - 1}건` : r.name), v, bar);
   b.addEventListener('click', () => gb.setDay(r.date));
   return b;
  }));
 });

 dash.draw('cal-detail', (el) => {
  const t = dash.data('tx'), g = gb.range;
  if (g && g.b && t.status === 'ok' && g.a.slice(0, 7) <= dash.params().month && g.b.slice(0, 7) >= dash.params().month) { // 고른 기간
   const mk = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
   const rows = gb.rgRows(g.a, g.b), sp = rows.filter((r) => r.kind === '지출'), ic = rows.filter((r) => r.kind === '수입'), sum = (v) => d3.sum(v, (r) => Number(r.amt)), only = gb.rgOnly;
   const days = (x, y) => Math.round((Date.parse(y) - Date.parse(x)) / 864e5) + 1, td = gb.today(), past = Math.max(1, days(g.a, g.b > td && g.a <= td ? td : g.b));
   const inp = (k, name) => { const i = mk('input', 'cm-in'); i.type = 'date'; i.min = '2020-01-01'; i.max = '2035-12-31'; i.value = g[k]; i.setAttribute('aria-label', name); i.addEventListener('change', () => { if (!i.value || !i.validity.valid) return; const n = { ...g, [k]: i.value }, m = dash.params().month; gb.setRange(n.a, n.b); const r = gb.range; if (r.a.slice(0, 7) > m || r.b.slice(0, 7) < m) { gb.goMonth(r.b.slice(0, 7)); gb.calDraw(); } }); return i; };
   const chk = mk('input'); chk.type = 'checkbox'; chk.checked = only; chk.addEventListener('change', () => { gb.rgOnly = chk.checked; dash.draw('cal-detail'); });
   const back = mk('button', 'gb-linkbtn', '하루씩 보기'); back.type = 'button'; back.addEventListener('click', () => gb.setDay(null));
   const box = (n, v, sub, cls) => mk('div', '', mk('small', '', n), mk('b', cls || '', v), ...(sub ? [mk('small', '', sub)] : []));
   const net = sum(ic) - sum(sp), kids = [mk('div', 'gb-rgh', mk('h3', '', `${gb.md(g.a)} ~ ${gb.md(g.b)} (${days(g.a, g.b)}일)`), mk('span', 'gb-rgd', inp('a', '시작하는 날'), '~', inp('b', '끝나는 날')), mk('label', 'gb-check', chk, ' 지출만 보기'), back),
    mk('div', 'gb-rgsum', box('지출', gb.won(sum(sp)), `${sp.length}건`), ...(only ? [] : [box('수입', gb.won(sum(ic)), `${ic.length}건`, 'gb-inc'), box('수입 − 지출', (net < 0 ? '−' : '') + gb.won(Math.abs(net)), '')]), box('하루 평균 지출', gb.won(sum(sp) / past), past < days(g.a, g.b) ? `오늘까지 ${past}일` : ''))];
   if (!sp.length && (only || !ic.length)) kids.push(mk('p', 'gb-empty', '이 기간에는 내역이 없어요.'));
   if (sp.length) { if (!only && ic.length) kids.push(mk('h3', 'gb-rgk', '지출')); kids.push(gb.dayList(sp, true)); }
   if (!only && ic.length) { const l = gb.dayList(ic, true); l.querySelectorAll('.gb-iamt').forEach((x) => x.classList.add('gb-inc')); kids.push(mk('h3', 'gb-rgk', '수입'), l); }
   el.replaceChildren(...kids); return;
  }
  if (!gb.day || t.status !== 'ok' || gb.day.slice(0, 7) !== dash.params().month) { el.replaceChildren(); return; }
  const rows = gb.merge(t.data, dash.data('cash').data, dash.data('edits').data).filter((r) => r.date === gb.day && (r.kind === '지출' || r.kind === '수입'));
  const dt = new Date(`${gb.day}T00:00:00Z`);
  const head = document.createElement('div'); head.className = 'gb-sechead';
  const h = document.createElement('h3'); h.textContent = `${dt.getUTCMonth() + 1}월 ${dt.getUTCDate()}일 (${gb.wd[dt.getUTCDay()]}) 내역`;
  const close = document.createElement('button'); close.type = 'button'; close.className = 'gb-linkbtn'; close.textContent = '닫기';
  close.addEventListener('click', () => gb.setDay(null));
  head.append(h, close);
  const cols = document.createElement('div'); cols.className = 'gb-cols2';
  for (const kind of ['지출', '수입']) {
   const list = rows.filter((r) => r.kind === kind).sort((a, b) => Number(b.amt) - Number(a.amt));
   const card = document.createElement('div'); card.className = 'gb-daycard';
   const hh = document.createElement('div'); hh.className = 'gb-dayh';
   const a = document.createElement('span'); a.textContent = kind; const b = document.createElement('span'); b.textContent = `${list.length}건 · ${gb.won(d3.sum(list, (r) => Number(r.amt)))}`;
   hh.append(a, b); card.appendChild(hh);
   if (!list.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.style.padding = '6px 10px'; p.textContent = `${kind} 없음`; card.appendChild(p); }
   list.forEach((r) => card.appendChild(gb.item(r, [r.cat, gb.memo(r), r.pay])));
   cols.appendChild(card);
  }
  el.replaceChildren(head, cols);
 });

 // Tabs
 gb.setTab = (t) => {
  document.querySelectorAll('.gb-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  document.querySelectorAll('.gb-pane').forEach((p) => { const off = p.dataset.pane !== t; p.classList.toggle('gb-off', off); p.setAttribute('aria-hidden', String(off)); });
  if (t === 'manage' && gb.cmDraw) gb.cmDraw();
  if (t === 'search') { const q = document.querySelector('.gb-q'); if (q) q.focus({ preventScroll: true }); return; } // 다음에 열 때는 보던 탭으로
  try { localStorage.setItem('gb-tab', t); } catch {}
 };

 // 검색
 gb.q = ''; gb.sk = ''; gb.sPay = false; // 카드 이름까지 찾으면 '쿠팡 카드'로 산 다른 가게도 섞여서 따로 고르게 한다
 gb.sMore = 0;
 const flat = (t) => String(t ?? '').toLowerCase().replace(/\s+/g, '');
 gb.find = (rows, q, kind) => {
  const words = q.trim().split(/\s+/).map((w) => { const t = flat(w), n = t.replace(/[,원]/g, ''); return { t, n: /^\d+$/.test(n) ? Number(n) : null }; }).filter((w) => w.t);
  if (!words.length) return [];
  return rows.filter((r) => {
   if (kind && r.kind !== kind) return false;
   const hay = [r.name, r.sub, r.cat, r.routine, gb.sPay ? r.pay : ''].map(flat).join('|');
   return words.every((w) => hay.includes(w.t) || (w.n != null && Math.abs(Number(r.amt)) === w.n));
  }).sort((a, b) => d3.descending(a.date, b.date) || d3.descending(a.time || '', b.time || ''));
 };
 dash.draw('search', (el) => {
  const s = dash.data('tx'), c = dash.data('cash'), ed = dash.data('edits');
  if (!gb.status(el, s, '내역')) return;
  if (!gb.q.trim()) { el.replaceChildren(); return; }
  const rows = gb.find(gb.merge(s.data, c.status === 'ok' ? c.data : [], ed.status === 'ok' ? ed.data : []), gb.q, gb.sk);
  const mk = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
  if (!rows.length) { el.replaceChildren(mk('p', 'gb-empty', '찾는 내역이 없어요. 가게 이름의 일부만 넣어 보세요.')); return; }
  const sum = (v) => d3.sum(v, (r) => Number(r.amt)), of = (k) => rows.filter((r) => r.kind === k);
  const sums = mk('div', 'gb-sums', ...[['지출', '지출'], ['수입', '수입'], ['이체', '내부 이체']].filter(([k]) => of(k).length).map(([k, t]) => mk('span', '', `${t} `, mk('b', '', gb.won(sum(of(k)))), '원 ', mk('small', '', `${of(k).length}건`))),
   mk('small', '', `${gb.monthLabel(rows[rows.length - 1].month)}${rows[0].month === rows[rows.length - 1].month ? '' : ` ~ ${gb.monthLabel(rows[0].month)}`}`));
  const max = 60 + gb.sMore, list = rows.slice(0, max), body = mk('div', 'gb-lines');
  body.append(...d3.groups(list, (r) => r.month).map(([m, items]) => {
   const all = rows.filter((r) => r.month === m), sp = all.filter((r) => r.kind === '지출'), kinds = new Set(all.map((r) => r.kind));
   const tot = kinds.size === 1 ? `${all.length}건 ${gb.won(sum(all))}` : sp.length ? `지출 ${sp.length}건 ${gb.won(sum(sp))}` : `${all.length}건`;
   return mk('div', 'gb-lday', mk('div', 'gb-ldate', mk('span', '', gb.monthLabel(m)), mk('span', '', tot)), ...items.map((r) => {
    const it = gb.item(r, [r.kind === '이체' ? `내부 이체 · ${r.cat}` : r.cat, gb.memo(r), r.pay]), b = it.querySelector('b'), a = it.querySelector('.gb-iamt');
    if (b) b.prepend(`${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))} `);
    if (a && r.kind === '수입') a.classList.add('gb-inc');
    it.addEventListener('click', (e) => { if (!e.target.closest('button, form')) it.classList.toggle('full'); });
    return it;
   }));
  }));
  const more = mk('button', 'gb-morebtn', `${rows.length - list.length}건 더 보기`); more.type = 'button'; more.hidden = rows.length <= max;
  more.addEventListener('click', () => { gb.sMore += 200; dash.draw('search'); });
  el.replaceChildren(sums, body, more);
 });
 document.querySelectorAll('.gb-q').forEach((i) => i.addEventListener('input', () => { clearTimeout(gb.qT); gb.qT = setTimeout(() => { gb.q = i.value; gb.sMore = 0; dash.draw('search'); }, 150); }));
 document.querySelectorAll('.gb-spay').forEach((c) => c.addEventListener('change', () => { gb.sPay = c.checked; gb.sMore = 0; dash.draw('search'); }));
 document.querySelectorAll('.gb-sk-btn').forEach((b) => b.addEventListener('click', () => {
  gb.sk = b.dataset.sk; gb.sMore = 0; document.querySelectorAll('.gb-sk-btn').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); dash.draw('search');
 }));
 document.querySelectorAll('.gb-tab').forEach((b) => b.addEventListener('click', () => gb.setTab(b.dataset.tab)));
 try { const t = localStorage.getItem('gb-tab'); if (t && !matchMedia('(max-width: 560px)').matches && document.querySelector(`.gb-pane[data-pane="${t}"]`)) gb.setTab(t); } catch {}
 // Review list
 document.querySelectorAll('.gb-rv-btn').forEach((b) => b.addEventListener('click', () => dash.setParams({ rv: b.dataset.rv })));
 dash.onData(() => { const v = dash.params().rv === 'all' ? 'all' : 'month'; document.querySelectorAll('.gb-rv-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.rv === v))); });
 dash.draw('rv-count', (el) => { const s = dash.data(dash.params().rv === 'all' ? 'reviewall' : 'reviewmonth'); el.textContent = s.status === 'ok' ? `${s.data.length}건` : '—'; });
 dash.draw('rv-list', (el) => {
  const s = dash.data(dash.params().rv === 'all' ? 'reviewall' : 'reviewmonth');
  if (!gb.status(el, s, '검토 목록')) return;
  if (!s.data.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = '검토할 내역이 없어요.'; el.replaceChildren(p); return; }
  el.replaceChildren(gb.rankList(s.data));
 });

 // 정기 지출 그래프: 묶음별로 쌓은 막대
 dash.draw('routine-legend', (el) => {
  const s = dash.data('routinegrp'), used = new Set(s.status === 'ok' ? s.data.map((r) => r.group) : []);
  el.replaceChildren(...gb.RGROUPS.filter((g) => used.has(g)).map((g) => { const e = document.createElement('span'), i = document.createElement('i'); i.style.background = dash.colors[gb.RGROUPS.indexOf(g) % dash.colors.length]; e.append(i, g); return e; }));
 });
 dash.draw('routine-trend', (el) => {
  const s = dash.data('routinegrp'), mo = dash.data('monthly');
  if (!gb.status(el, s, '정기 지출')) return;
  el.replaceChildren();
  if (mo.status !== 'ok') return;
  const months = gb.window(mo.data).map((r) => r.month), cur = dash.params().month;
  const at = (m, g) => { const r = s.data.find((x) => x.month === m && x.group === g); return r ? Math.max(0, r.amt) : 0; };
  const rows = months.map((m) => { const o = { month: m }; gb.RGROUPS.forEach((g) => { o[g] = at(m, g); }); o.total = d3.sum(gb.RGROUPS, (g) => o[g]); return o; });
  const W = Math.max(260, el.clientWidth), H = 220, m = { t: 22, r: 8, b: 42, l: 52 };
  const x = d3.scaleBand().domain(months).range([m.l, W - m.r]).padding(0.3), y = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.total) || 1]).nice(4).range([H - m.b, m.t]);
  const bw = Math.min(56, x.bandwidth()), bx = (v) => x(v) + (x.bandwidth() - bw) / 2;
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', '달마다 나간 정기 지출을 묶음별로 쌓은 막대 그래프');
  if (x(cur) != null) svg.append('rect').attr('x', x(cur) - x.step() * 0.12).attr('width', x.bandwidth() + x.step() * 0.24).attr('y', m.t - 16).attr('height', H - m.b - m.t + 16).attr('rx', 6).style('fill', 'var(--cds-chart-grid)').style('opacity', 0.5);
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat((v) => (v >= 1e4 ? `${(v / 1e4).toLocaleString('ko-KR')}만` : v)))
   .call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').attr('x2', W - m.l - m.r).style('stroke', 'var(--cds-chart-grid)'));
  const step = W < 480 && months.length > 6 ? 2 : 1, shown = months.filter((_, i) => i % step === 0);
  svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues(shown).tickFormat((v) => `${Number(v.slice(5))}월`).tickSize(0).tickPadding(8)).call(gb.yearTicks, shown)
   .call((g) => g.select('.domain').style('stroke', 'var(--cds-chart-axis)'));
  d3.stack().keys(gb.RGROUPS)(rows).forEach((layer, i) => svg.append('g').selectAll('rect').data(layer).join('rect').attr('x', (d) => bx(d.data.month)).attr('width', bw)
   .attr('y', (d) => y(d[1])).attr('height', (d) => Math.max(0, y(d[0]) - y(d[1]))).style('fill', dash.colors[i % dash.colors.length]).style('stroke', 'var(--color-panel)').style('stroke-width', 1));
  svg.append('g').selectAll('text').data(rows.filter((r) => r.total > 0)).join('text').attr('x', (r) => bx(r.month) + bw / 2).attr('y', (r) => y(r.total) - 5).attr('text-anchor', 'middle')
   .style('font-size', W < 480 ? '10px' : null).style('font-weight', (r) => (r.month === cur ? 700 : 500)).style('font-variant-numeric', 'tabular-nums').text((r) => `${Math.round(r.total / 1e4).toLocaleString('ko-KR')}${W < 560 ? '' : '만'}`);
  const tip = d3.select(el).append('div').attr('class', 'gb-tip').style('display', 'none'), rb = dash.data('routineview');
  svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', (r) => x(r.month) - x.step() * 0.15).attr('width', x.step()).attr('y', 0).attr('height', H).style('fill', 'transparent').style('cursor', 'pointer')
   .on('mousemove', (e, r) => {
    const [px, py] = d3.pointer(e, el), items = rb.status === 'ok' ? rb.data.filter((i) => i.month === r.month && i.amt) : [];
    const lines = [{ t: gb.monthLabel(r.month), a: gb.won(r.total), c: 'gb-tiph gb-tipr' }, ...items.slice(0, 10).map((i) => ({ t: i.label, a: gb.won(i.amt), c: 'gb-tipr' })), ...(items.length > 10 ? [{ t: `외 ${items.length - 10}건` }] : [])];
    tip.style('display', null).selectAll('div').data(lines).join('div').attr('class', (d) => d.c || null).each(function (d) { d3.select(this).selectAll('span').data(d.a ? [d.t, d.a] : [d.t]).join('span').text((t) => t); });
    const tw = tip.node().offsetWidth;
    tip.style('left', `${px + 14 + tw <= W ? px + 14 : Math.max(0, px - tw - 14)}px`).style('top', `${Math.max(-10, py - 40)}px`);
   }).on('mouseleave', () => tip.style('display', 'none')).on('click', (e, r) => gb.goMonth(r.month));
 });

 // 연간 구독을 나눠 볼지. 이 브라우저에 기억한다
 document.querySelectorAll('.gb-spread').forEach((c) => c.addEventListener('change', () => { try { localStorage.setItem('gb-spread', c.checked ? '1' : ''); } catch {} dash.setParams({ spread: c.checked }); }));
 dash.onData(() => { document.querySelectorAll('.gb-spread').forEach((c) => { c.checked = !!dash.params().spread; }); });
 try { if (localStorage.getItem('gb-spread') === '1' && !dash.params().spread) dash.setParams({ spread: true }); } catch {}

 // 연간 구독
 dash.draw('annual', (el) => {
  const s = dash.data('annual');
  if (!gb.status(el, s, '연간 구독')) return;
  if (!s.data.length) { const p = document.createElement('p'); p.className = 'gb-empty'; p.textContent = '연간 구독이 없어요. 내역의 ✎에서 \'1년마다\'를 고르면 여기에 모여요.'; el.replaceChildren(p); return; }
  const mk = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
  const day = (d) => `${d.slice(0, 4)}. ${Number(d.slice(5, 7))}. ${Number(d.slice(8, 10))}.`;
  const left = (d) => Math.round((Date.parse(d) - Date.parse(gb.today())) / 864e5);
  const num = (v, field, label) => { const e = mk('span', '', gb.won(v));  return e; };
  const t = d3.sum(s.data, (r) => r.amt);
  const card = mk('div', 'gb-annual', ...s.data.map((r) => { const n = left(r.next); return mk('div', 'gb-arow',
   mk('b', '', r.label), mk('b', 'gb-aamt', num(r.amt, 'amt', r.label)),
   mk('small', n <= 30 ? 'soon' : '', `다음 ${day(r.next)} `, n > 0 ? `(${n}일 남음)` : n === 0 ? '(오늘)' : '(날짜 지남)'), mk('small', 'gb-aamt', '한 달 ', num(r.monthly, 'monthly', r.label))); }),
   mk('div', 'gb-arow gb-atotal', mk('span', '', `${s.data.length}개 합계`), mk('b', 'gb-aamt', gb.won(t)), mk('small', '', ''), mk('small', 'gb-aamt', `한 달 ${gb.won(t / 12)}`)));
  el.replaceChildren(card);
 });

 // Routine table
 dash.draw('routine', (el) => {
  const s = dash.data('routine');
  if (!gb.status(el, s, '정기 입출금')) return;
  const cg = dash.data('routinechg'), chg = new Map(cg.status === 'ok' ? cg.data.map((x) => [x.label, x]) : []);
  const order = ['주거·통신', '차량·할부', '구독', '학자금', '기타 정기 지출', '저축', '카드대금 (합계 제외)'];
  const groups = d3.groups(s.data.filter((r) => r.kind !== '수입' && !r.annual), gb.routineGroup).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  const box = document.createElement('div'); box.className = 'gb-days gb-rgrid';
  for (const [title, list] of groups) {
   const card = document.createElement('div'); card.className = 'gb-daycard';
   const h = document.createElement('div'); h.className = 'gb-dayh';
   const a = document.createElement('span'); a.textContent = title;
   const b = document.createElement('span'); b.textContent = `${Number(dash.params().month.slice(5))}월 ${gb.won(d3.sum(list, (r) => r.this_month))}`;
   h.append(a, b); card.appendChild(h);
   list.forEach((r) => {
    const it = document.createElement('div'); it.className = 'gb-item';
    const nm = document.createElement('div'); nm.className = 'gb-iname';
    const t = document.createElement('b'); t.textContent = r.label;
    const sm = document.createElement('small'); sm.textContent = [r.day ? `매월 ${r.day}일경` : '', `보통 ${gb.won(r.typical)}`].filter(Boolean).join(' · ');
    const x = chg.get(r.label);
    if (x) {
     sm.textContent = r.day ? `매월 ${r.day}일경` : '';
     const w = document.createElement('small'); w.className = `gb-chg ${x.diff > 0 ? 'up' : 'down'}`; w.textContent = `${gb.won(x.before)} → ${gb.won(x.now)}원 (${Number(x.since.slice(5))}월부터 바뀜)`;
     nm.append(t, sm, w);
    } else nm.append(t, sm);
    const v = document.createElement('span'); v.className = 'gb-iamt' + (r.this_month ? '' : ' gb-muted');
    v.textContent = r.this_month ? gb.won(r.this_month) : '없음';
    
    it.append(nm, v); card.appendChild(it);
   });
   box.appendChild(card);
  }
  el.replaceChildren(box);
 });
}
