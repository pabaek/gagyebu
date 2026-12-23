// 내역 분류와 이어 붙이기. 사람 이름이나 단골 규칙은 여기에 적지 않고, 잠긴 자료 안의 rules로만 받는다.
window.GBRules = (() => {
  // 뱅크샐러드 대분류 → [항목, 세부]
  const BS = { 식사: ['식비', '식비'], '카페/간식': ['식비', '카페·간식'], '술/유흥': ['식비', '술·유흥'], 교통: ['교통·차량', '교통'], 자동차: ['교통·차량', '자동차'], 생활: ['생활·쇼핑', '생활'], 온라인쇼핑: ['생활·쇼핑', '쇼핑'], '패션/쇼핑': ['의복·미용', '의복·미용'], '의복/미용': ['의복·미용', '의복·미용'], '뷰티/미용': ['의복·미용', '의복·미용'], '문화/여가': ['여가·여행', '문화·여가'], 취미관련: ['여가·여행', '취미'], '여행/숙박': ['여가·여행', '여행·숙박'], '의료/건강': ['건강·교육', '의료·건강'], 교육: ['건강·교육', '교육'], '교육/학습': ['건강·교육', '교육'], 경조사: ['기타', '경조사'], '경조/선물': ['기타', '경조사'], '주거/통신': ['주거·고정비', '주거·통신'], 용돈: ['여가·여행', '문화·여가'], 이체: ['기타', '기타 송금'] };
  const GATEWAY = /이니시스|인터넷상거래|^KCP_|^KCP결제|NICE|다날|토스페이먼츠|섹타나인|키오스크|퀵계좌이체/, SHOP = /쿠팡|G마켓|aliexpress|삼성닷컴/i;
  const PERSON = /^(?:토스 |토뱅 )?([가-힣*]{2,4})(?:[_(].*)?$/, ACCOUNT = /통장|예금|계좌|입출금|적금/, SAVE = /도약계좌|적금|청약|정기예금/;
  const PAYS = [/네이버\s*페이/i, /카카오\s*페이/i, /토스\s*(페이(?!먼츠)|간편결제)/i, /페이코|payco/i, /NOL|놀유니버스/i];
  const MINE = '본인 계좌·증권', WHY = { 카드대금: '쓴 내역이 따로 찍히는 카드의 대금', '페이 충전': '쓴 내역은 지출에 따로 잡힘', 저축: '저축 납입' };
  const re = new Map(), rx = (s) => { if (!re.has(s)) { try { re.set(s, new RegExp(s, 'i')); } catch { re.set(s, /$^/); } } return re.get(s); };
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 규칙 하나: { on, n:이름, bs:분류, pay:결제수단, amt:[금액], sign:1|-1(들어옴|나감), ... }
  const hit = (u, r) => (!u.n || rx(u.n).test(r.name)) && (!u.bs || u.bs === r.bs) && (!u.pay || rx(u.pay).test(r.pay)) && (!u.amt || u.amt.includes(Math.abs(r.amt))) && (!u.sign || Math.sign(r.amt) === u.sign) && (!u.min || Math.abs(r.amt) >= u.min);
  const find = (rules, on, r) => (rules.list || []).find((u) => u.on === on && hit(u, r));
  const ownTest = (rules) => { const v = (rules.own || []).flatMap((n) => [esc(n), ...(n.length > 2 ? [esc(n[0] + '*'.repeat(n.length - 2) + n[n.length - 1])] : [])]); return v.length ? rx(`^(?:(?:토스|토뱅|카카오|카뱅|케이뱅크)\\s*)?(?:${v.join('|')})(?![가-힣A-Za-z])`) : /$^/; };
  const signed = (x) => (x.kind === '수입' ? Number(x.amt) : -Number(x.amt)), keyOf = (d, a, n) => `${d}|${a}|${n}`;

  // 내보내기에서 쓰지 않는 줄을 빼고, 알아보기 쉬운 이름으로 바꾼다
  function prepare(recs, rules) {
    return recs.filter((r) => r.name !== '*****' && r.amt && !find(rules, 'skip', r)).map((r) => { const u = find(rules, 'rename', r); return u ? { ...r, name: u.to, was: r.name } : r; });
  }
  const who = (r) => (String(r.name).match(PERSON) || [])[1] || '';
  // 전에 이 사람에게 보낸(받은) 돈을 어떤 항목으로 두었는지. 가장 많이 쓴 항목을 따른다
  function peopleOf(old) {
    const m = new Map();
    for (const r of old) { const p = who(r); if (!p || r.kind === '이체') continue; const q = `${r.kind}|${p}`; if (!m.has(q)) m.set(q, new Map()); if (r.flag || r.cat === '확인 필요' || r.amt <= 0) continue; const g = m.get(q), k = `${r.cat}|${r.cat0}|${r.sub}`; g.set(k, (g.get(k) || 0) + 1); }
    return new Map([...m].map(([q, g]) => { const top = [...g].sort((a, b) => b[1] - a[1])[0]; return [q, top ? top[0].split('|') : null]; }));
  }
  function one(r, rules, own, people) {
    const x = { date: r.date, time: r.time, month: r.date.slice(0, 7), kind: '', cat: '', cat0: '', sub: '', name: r.name, amt: 0, pay: r.pay, routine: '', flag: '', review: 0, bs_cat: r.bs, unsure: 0 };
    const p0 = who(r) || '?', mv = find(rules, 'move', r) || (own.test(r.name) || r.bs === '내계좌이체' ? { cat: MINE } : null) || common(r, rules);
    if (mv) return Object.assign(x, { kind: '이체', cat: mv.cat, cat0: mv.cat, amt: -r.amt, routine: mv.routine || '', sub: WHY[mv.cat] || (own.test(r.name) ? '' : '내 증권 계좌') });
    if (r.type === '수입' || (r.type === '이체' && r.amt > 0)) {
      const u = find(rules, 'income', r); Object.assign(x, { kind: '수입', amt: r.amt });
      x.cat = u ? u.cat : r.bs === '급여' ? '근로소득' : /^\d\d\.\d\d~|이자/.test(r.name) ? '이자' : /세무서|지방세.*환급/.test(r.name) ? '세금 환급' : /환불|캐시백|보상비/.test(r.name) ? '환불·캐시백' : '개인 입금';
      if (x.cat === '개인 입금' && r.amt >= 500000 && !people.has(`수입|${p0}`)) x.flag = '확인 필요';
      if (!u && x.cat === '개인 입금' && people.get(`수입|${p0}`)) x.cat = people.get(`수입|${p0}`)[0];
      if (r.bs === '급여') x.routine = '급여';
      x.cat0 = x.cat; return x;
    }
    x.kind = '지출'; x.amt = -r.amt; let auto = false;
    const set = (cat, cat0, sub = '') => { x.cat = cat; x.cat0 = cat0; x.sub = sub; }, ask = (sub) => { set('확인 필요', '확인 필요', sub); x.flag = '확인 필요'; };
    const u = find(rules, 'spend', r), p = (r.name.match(PERSON) || [])[1], none = !r.bs || r.bs === '미분류', sent = p && (none || r.bs === '이체') && !/카드/.test(r.pay);
    if (r.cur && r.cur !== 'KRW') ask(`외화 ${r.cur}`);
    else if (u) { set(u.cat, u.cat0 || u.cat, u.sub); x.routine = u.routine || ''; if (u.annual) x.annual = 1; if (u.cat === '확인 필요') x.flag = '확인 필요'; }
    else if (/쿠팡/.test(r.name) && !/와우|이츠/.test(r.name)) ask('쿠팡 상품 미확인');
    else if (/경찰/.test(r.name)) set('주거·고정비', '공과금·과태료');
    else if (none && SHOP.test(r.name)) set('생활·쇼핑', '쇼핑');
    else if (none && GATEWAY.test(r.name)) ask('결제대행사 이름');
    // 사람에게 보낸 돈은 '확인 필요'로 쌓지 않는다. 전에 정한 항목이 있으면 그대로, 없으면 기타에 두고 큰 것만 settle에서 사람마다 한 번 묻는다
    else if (sent && people.get(`지출|${p}`)) set(...people.get(`지출|${p}`));
    else if (sent) set('기타', '기타 송금', Math.abs(r.amt) < 50000 ? '소액 송금' : '개인 송금');
    else if (!none && BS[r.bs]) { set(...BS[r.bs]); auto = true; }
    else ask('');
    if (!x.sub && x.amt < 0 && !x.flag) x.sub = '환불·취소';
    if (x.amt < 0) x.routine = '';
    if (!x.sub && x.cat0 !== x.cat) x.sub = x.cat0;
    if (x.cat === '확인 필요' && Math.abs(x.amt) < 50000 && !x.sub.startsWith('외화')) { set('기타', '기타', '용도 미확인'); x.flag = ''; } // 5만 원보다 적은 모르는 결제는 묻지 않는다
    if (auto && x.amt >= 100000) x.review = 1;
    return x;
  }
  // 내 규칙이 없어도 되는 것: 카드대금과 페이 충전은 쓴 내역이 따로 찍히므로 지출로 두 번 세지 않는다
  function common(r, rules) {
    if (r.amt >= 0 || !ACCOUNT.test(r.pay) || find(rules, 'spend', r)) return null;
    if (r.bs === '카드대금' && /카드/.test(r.name)) return { cat: '카드대금' };
    if (/^(네이버페이|토스페이|카카오페이|포인트)\s*충전$|^충전 내역$/.test(r.name)) return { cat: '페이 충전' };
    return null;
  }
  // 처음 보는 사람에게 보낸 돈이 모두 30만 원 이상이면, 가장 큰 한 건만 묻는다
  function askOnce(rows, people) {
    const by = new Map();
    for (const r of rows) { const p = who(r); if (r.kind !== '지출' || r.cat0 !== '기타 송금' || !p || r.amt <= 0 || people.has(`지출|${p}`)) continue; const g = by.get(p) || { sum: 0, top: r }; g.sum += r.amt; if (r.amt > g.top.amt) g.top = r; by.set(p, g); }
    for (const g of by.values()) if (g.sum >= 300000) g.top.flag = '확인 필요';
  }
  const mins = (r) => +r.time.slice(0, 2) * 60 + +r.time.slice(3, 5);
  // 새로 들어온 줄(add)만 고친다. 이미 있던 줄(all의 나머지)은 견줄 때만 본다
  function settle(add, all, own) {
    // 같은 결제가 카카오페이 간편결제(쓴 곳)와 카카오페이 머니(돈이 빠진 기록)로 두 번 찍히면 머니 쪽을 뺀다
    const k = (r) => `${r.date}|${r.time}|${r.amt}|${r.name}`, simple = new Set(all.filter((r) => r.kind === '지출' && r.pay === '카카오페이 간편결제').map(k));
    const drop = new Set(add.filter((r) => r.kind === '지출' && r.amt > 0 && r.pay === '카카오페이 머니' && r.bs_cat === '카드대금' && simple.has(k(r)))), rows = add.filter((r) => !drop.has(r));
    // 5분 안에 다른 내 통장으로 같은 금액이 들어오면 내부 이체
    const ins = new Map(), paired = new Set();
    for (const r of rows) if (r.time && ACCOUNT.test(r.pay) && ((r.kind === '수입' && r.cat === '개인 입금') || (r.kind === '이체' && r.amt < 0))) { const q = `${r.date}|${Math.abs(r.amt)}`; if (!ins.has(q)) ins.set(q, []); ins.get(q).push(r); }
    for (const o of rows) {
      if (!o.time || o.amt <= 0 || !ACCOUNT.test(o.pay) || !(o.kind === '지출' || o.cat === MINE)) continue;
      const v = ins.get(`${o.date}|${o.amt}`) || [], i = v.findIndex((r) => r.pay !== o.pay && Math.abs(mins(r) - mins(o)) <= 5); if (i < 0) continue;
      const [m] = v.splice(i, 1), cat = SAVE.test(m.pay) ? '저축' : MINE;
      Object.assign(o, { kind: '이체', cat, cat0: cat, sub: '내 통장 입금 확인', flag: '', review: 0, routine: '' }); paired.add(o);
      if (m.kind === '수입') Object.assign(m, { kind: '이체', cat: MINE, cat0: MINE, amt: -m.amt, flag: '' });
      m.sub = '내 통장에서 온 돈 확인'; paired.add(m);
    }
    // 본인 이름만으로는 내부 이체로 정하지 않는다. 과태료·공과금도 본인 이름으로 낼 수 있다
    const list = rows.filter((r) => r.kind === '이체' && r.cat === MINE && own.test(r.name) && !paired.has(r)), n = new Map(), q = (r) => keyOf(r.date, r.amt, r.name);
    list.forEach((r) => n.set(q(r), (n.get(q(r)) || 0) + 1));
    for (const r of list) {
      if (r.amt < 0) r.sub = '본인 이름으로 들어온 돈';
      else if (n.get(q(r)) >= 2 && r.amt >= 100000) r.sub = '같은 날 나눠 보낸 이체로 봄';
      else if (r.amt >= 1000000 && r.amt % 100000 === 0) r.sub = '큰 금액이라 이체로 봄';
      else Object.assign(r, { cat: '확인 안 된 이체', cat0: '확인 안 된 이체', sub: '본인 이름만 같음', unsure: 1 });
    }
    // 충전한 돈의 절반도 쓴 내역이 없으면 검토 목록에 올린다
    const whole = [...all.filter((r) => !drop.has(r))], by = new Map(), grp = (r) => { const i = PAYS.findIndex((p) => p.test(r.name)); return i >= 0 ? i : /^네이버페이/.test(r.pay) ? 0 : r.name; };
    whole.filter((r) => r.kind === '이체' && r.cat === '페이 충전').forEach((r) => { const g = grp(r); by.set(g, (by.get(g) || 0) + r.amt); });
    for (const r of rows) if (r.kind === '이체' && r.cat === '페이 충전' && r.amt > 0) { const g = grp(r), used = typeof g === 'number' ? whole.reduce((s, x) => s + (x.kind === '지출' && x.amt > 0 && PAYS[g].test(x.pay) ? x.amt : 0), 0) : 0; if (by.get(g) > 0 && used < by.get(g) * 0.5) { r.flag = '확인 필요'; r.sub = '쓴 내역을 못 찾은 충전'; } }
    return { rows, drop };
  }
  const sort = (v) => v.sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : a.date + a.time > b.date + b.time ? -1 : 0));
  // 새 파일이 다루는 기간만 바꾸되, 이미 있던 거래는 지금 분류를 그대로 두고 처음 보는 거래만 분류한다
  function merge(old, recs, rules = {}, keep = []) {
    let add = prepare(recs, rules); if (!add.length) return { rows: old, added: [], gone: 0 };
    let lo = add[0].date, hi = lo; for (const r of add) { if (r.date < lo) lo = r.date; if (r.date > hi) hi = r.date; }
    const onDay = (v) => v.filter((r) => r.date === lo).length; let from = lo;
    if (onDay(old) > onDay(add) && onDay(add) < add.length) { add = add.filter((r) => r.date !== lo); from = add.reduce((m, r) => (r.date < m ? r.date : m), hi); } // 새 파일 첫날이 일부만 들어 있으면 그날은 이전 내역을 쓴다
    const inn = (r) => r.date > lo && r.date <= hi || (r.date === lo && from === lo), k = new Set(keep), rest = old.filter((r) => !inn(r)), mine = new Map();
    old.filter(inn).forEach((r) => { const q = keyOf(r.date, signed(r), r.name); if (!mine.has(q)) mine.set(q, []); mine.get(q).push(r); });
    const same = [], fresh = [];
    for (const r of add) { const v = mine.get(keyOf(r.date, r.amt, r.name)); if (!v || !v.length) { fresh.push(r); continue; } let i = v.findIndex((x) => x.time === r.time && x.pay === r.pay); if (i < 0) i = v.findIndex((x) => x.pay === r.pay); if (i < 0) i = 0; same.push(v.splice(i, 1)[0]); }
    const left = [...mine.values()].flat(), kept = left.filter((r) => k.has(r.pay)), own = ownTest(rules), people = peopleOf(old), made = fresh.map((r) => one(r, rules, own, people)), base = [...rest, ...same, ...kept], s = settle(made, [...base, ...made], own); askOnce(s.rows, people);
    return { rows: sort([...base, ...s.rows]), added: s.rows, gone: left.length - kept.length };
  }
  // 대금은 나갔는데 쓴 내역이 없는 카드, 규칙에 없는 카드대금 (최근 석 달)
  function cardCheck(rows, rules = {}) {
    if (!rows.length || !rules.cards) return []; const back = (m, n) => { const t = +m.slice(0, 4) * 12 + +m.slice(5) - 1 - n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
    const last = rows.reduce((m, r) => (r.month > m ? r.month : m), ''), out = [];
    for (const r of rows) {
      if (r.month < back(last, 2) || r.amt <= 0 || r.kind === '수입') continue; const c = rules.cards[r.name];
      if (c && c.pay) { const ms = [back(r.month, 1), back(r.month, 2)]; if (!rows.some((w) => ms.includes(w.month) && w.kind === '지출' && rx(c.pay).test(w.pay))) out.push({ why: 'nouse', r }); }
      else if (!c && r.bs_cat === '카드대금' && r.kind === '이체') out.push({ why: 'new', r });
    }
    return out;
  }
  return { merge, prepare, cardCheck, signed };
})();
