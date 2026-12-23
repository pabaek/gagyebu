// 파일 풀기 · 분류 · 정기 지출 감지. 모두 브라우저 안에서만 실행됩니다.
window.GBCore = (() => {
  const err = (code, message) => Object.assign(new Error(message), { code });

  /* ---------- ZIP ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  function listZip(b) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let e = -1;
    for (let i = b.length - 22; i >= 0 && i > b.length - 66000; i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw err('format', '열 수 없는 파일이에요. 뱅크샐러드에서 받은 zip이나 엑셀(.xlsx) 파일인지 확인해 주세요.');
    const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
    const out = [];
    for (let i = 0; i < n; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), flags = v.getUint16(p + 8, true);
      const nb = b.subarray(p + 46, p + 46 + nl);
      const it = { flags, method: v.getUint16(p + 10, true), time: v.getUint16(p + 12, true), crc: v.getUint32(p + 16, true), csize: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), off: v.getUint32(p + 42, true) };
      it.name = new TextDecoder(flags & 0x800 ? 'utf-8' : 'euc-kr').decode(nb);
      for (let x = p + 46 + nl, end = x + xl; x + 4 <= end;) {
        const id = v.getUint16(x, true), sz = v.getUint16(x + 2, true);
        if (id === 0x9901) { it.aes = b[x + 8]; it.aesVer = v.getUint16(x + 4, true); it.method = v.getUint16(x + 9, true); }
        x += 4 + sz;
      }
      it.start = it.off + 30 + v.getUint16(it.off + 26, true) + v.getUint16(it.off + 28, true);
      out.push(it); p += 46 + nl + xl + cl;
    }
    return out;
  }

  // 일반 zip 암호 (ZipCrypto)
  function zipCrypto(data, pw, it) {
    let a = 0x12345678, b = 0x23456789, c = 0x34567890;
    const upd = (x) => { a = (CRC[(a ^ x) & 255] ^ (a >>> 8)) >>> 0; b = (Math.imul((b + (a & 255)) >>> 0, 134775813) + 1) >>> 0; c = (CRC[(c ^ (b >>> 24)) & 255] ^ (c >>> 8)) >>> 0; };
    for (const x of pw) upd(x);
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) { const t = (c | 2) & 0xffff; const k = (Math.imul(t, t ^ 1) >>> 8) & 255; const x = data[i] ^ k; upd(x); out[i] = x; }
    const chk = it.flags & 8 ? it.time >>> 8 : it.crc >>> 24;
    if (out[11] !== chk) throw err('password', '비밀번호가 맞지 않아요.');
    return out.subarray(12);
  }

  // AES zip 암호 (WinZip 방식)
  const SBOX = (() => { const s = new Uint8Array(256); let p = 1, q = 1; do { p = (p ^ (p << 1) ^ (p & 0x80 ? 0x11b : 0)) & 255; q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 0x80) q ^= 0x09; const r = (x, n) => ((x << n) | (x >>> (8 - n))) & 255; s[p] = q ^ r(q, 1) ^ r(q, 2) ^ r(q, 3) ^ r(q, 4) ^ 0x63; } while (p !== 1); s[0] = 0x63; return s; })();
  function aesBlock(key) {
    const nk = key.length / 4, nr = nk + 6, w = new Uint8Array(16 * (nr + 1)); w.set(key);
    let rc = 1;
    for (let i = nk; i < 4 * (nr + 1); i++) {
      let t = [w[4 * i - 4], w[4 * i - 3], w[4 * i - 2], w[4 * i - 1]];
      if (i % nk === 0) { t = [SBOX[t[1]] ^ rc, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]]; rc = ((rc << 1) ^ (rc & 0x80 ? 0x11b : 0)) & 255; }
      else if (nk > 6 && i % nk === 4) t = t.map((x) => SBOX[x]);
      for (let j = 0; j < 4; j++) w[4 * i + j] = w[4 * (i - nk) + j] ^ t[j];
    }
    const x2 = (x) => ((x << 1) ^ (x & 0x80 ? 0x1b : 0)) & 255;
    return (inp) => {
      let s = new Uint8Array(16); for (let i = 0; i < 16; i++) s[i] = inp[i] ^ w[i];
      for (let r = 1; r <= nr; r++) {
        const t = new Uint8Array(16);
        for (let c = 0; c < 4; c++) for (let j = 0; j < 4; j++) t[4 * c + j] = SBOX[s[4 * ((c + j) % 4) + j]];
        if (r < nr) for (let c = 0; c < 16; c += 4) { const [a, b, d, e] = [t[c], t[c + 1], t[c + 2], t[c + 3]], m = a ^ b ^ d ^ e; t[c] = a ^ m ^ x2(a ^ b); t[c + 1] = b ^ m ^ x2(b ^ d); t[c + 2] = d ^ m ^ x2(d ^ e); t[c + 3] = e ^ m ^ x2(e ^ a); }
        for (let i = 0; i < 16; i++) t[i] ^= w[16 * r + i];
        s = t;
      }
      return s;
    };
  }
  async function zipAes(data, pw, it) {
    const kl = [0, 16, 24, 32][it.aes], sl = kl / 2;
    if (!kl) throw err('format', '지원하지 않는 암호 방식이에요.');
    const base = await crypto.subtle.importKey('raw', pw, 'PBKDF2', false, ['deriveBits']);
    const d = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-1', salt: data.slice(0, sl), iterations: 1000 }, base, (2 * kl + 2) * 8));
    if (d[2 * kl] !== data[sl] || d[2 * kl + 1] !== data[sl + 1]) throw err('password', '비밀번호가 맞지 않아요.');
    const body = data.slice(sl + 2, data.length - 10), mac = data.slice(data.length - 10);
    const hk = await crypto.subtle.importKey('raw', d.slice(kl, 2 * kl), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', hk, body));
    if (mac.some((x, i) => x !== sig[i])) throw err('password', '비밀번호가 맞지 않거나 파일이 손상됐어요.');
    const enc = aesBlock(d.slice(0, kl)), ctr = new Uint8Array(16), out = new Uint8Array(body.length);
    for (let i = 0; i < body.length; i += 16) {
      for (let j = 0; j < 16; j++) { if (++ctr[j] <= 255 && ctr[j] !== 0) break; }
      const k = enc(ctr); for (let j = 0; j < 16 && i + j < body.length; j++) out[i + j] = body[i + j] ^ k[j];
    }
    return out;
  }

  async function unzipOne(b, it, password) {
    let d = b.subarray(it.start, it.start + it.csize);
    if (it.flags & 1) {
      if (!password) throw err('need-password', '비밀번호가 걸린 파일이에요. 내보내기할 때 정한 비밀번호를 넣어 주세요.');
      const pw = new TextEncoder().encode(password);
      d = it.aes ? await zipAes(d, pw, it) : zipCrypto(d, pw, it);
    }
    if (it.size > 200e6) throw err('format', '파일이 너무 커요.');
    let out;
    try { out = it.method === 8 ? pako.inflateRaw(d) : it.method === 0 ? d.slice() : null; } catch { out = undefined; }
    const bad = !out || (!(it.aes && it.aesVer === 2) && crc32(out) !== it.crc);
    if (bad) throw it.flags & 1 ? err('password', '비밀번호가 맞지 않아요.') : err('format', '파일이 손상돼 열 수 없어요.');
    return out;
  }

  /* ---------- XLSX ---------- */
  const kids = (el, name) => [...el.children].filter((c) => c.localName === name);
  const all = (doc, name) => [...doc.getElementsByTagNameNS('*', name)];
  const colNo = (ref) => { let n = 0; for (const ch of ref) { const c = ch.charCodeAt(0); if (c < 65 || c > 90) break; n = n * 26 + c - 64; } return n - 1; };

  async function readXlsx(b, entries) {
    const get = async (p) => { const it = entries.find((e) => e.name.toLowerCase() === p.toLowerCase()); return it ? new DOMParser().parseFromString(new TextDecoder().decode(await unzipOne(b, it)), 'application/xml') : null; };
    const wb = await get('xl/workbook.xml'), rels = await get('xl/_rels/workbook.xml.rels'), ss = await get('xl/sharedStrings.xml');
    if (!wb || !rels) throw err('format', '엑셀 내용을 읽지 못했어요.');
    const text = (el) => all(el, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
    const strings = ss ? all(ss, 'si').map(text) : [];
    const target = new Map(all(rels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
    const sheets = all(wb, 'sheet').map((s) => ({ name: s.getAttribute('name') || '', id: [...s.attributes].find((a) => a.localName === 'id' && a.name !== 'sheetId')?.value }));
    sheets.sort((x, y) => y.name.includes('가계부') - x.name.includes('가계부'));
    for (const s of sheets) {
      const t = target.get(s.id); if (!t) continue;
      const doc = await get(t.startsWith('/') ? t.slice(1) : `xl/${t}`); if (!doc) continue;
      const rows = all(doc, 'row').map((r) => {
        const out = []; let k = 0;
        for (const c of kids(r, 'c')) {
          const ref = c.getAttribute('r'); if (ref) k = colNo(ref);
          const ty = c.getAttribute('t'), v = kids(c, 'v')[0]?.textContent;
          out[k++] = ty === 's' ? strings[+v] : ty === 'inlineStr' ? text(c) : ty === 'str' || ty === 'd' ? v : v == null || v === '' ? '' : Number(v);
        }
        return out;
      });
      const recs = toRecords(rows); if (recs) return recs;
    }
    throw err('sheet', "'가계부 내역' 시트를 찾지 못했어요. 뱅크샐러드의 '데이터 내보내기'로 받은 파일인지 확인해 주세요.");
  }

  const pad = (n) => String(n).padStart(2, '0');
  function toDate(v) {
    if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((Math.floor(v) - 25569) * 864e5)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }
    const m = String(v ?? '').match(/(\d{4})\D{1,2}(\d{1,2})\D{1,2}(\d{1,2})/); return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : '';
  }
  function toTime(v) {
    if (typeof v === 'number') { const s = Math.round((v % 1) * 1440); return `${pad(Math.floor(s / 60) % 24)}:${pad(s % 60)}`; }
    const m = String(v ?? '').match(/(\d{1,2}):(\d{2})/); return m ? `${pad(m[1])}:${m[2]}` : '';
  }
  function toRecords(rows) {
    const h = rows.slice(0, 30).findIndex((r) => ['날짜', '내용', '금액'].every((k) => r.some((c) => String(c ?? '').trim() === k)));
    if (h < 0) return null;
    const at = (k) => rows[h].findIndex((c) => String(c ?? '').trim() === k);
    const ix = Object.fromEntries(['날짜', '시간', '타입', '대분류', '소분류', '내용', '금액', '화폐', '결제수단'].map((k) => [k, at(k)]));
    const s = (r, k) => (ix[k] < 0 ? '' : String(r[ix[k]] ?? '').trim());
    return rows.slice(h + 1).map((r) => ({
      date: toDate(r[ix.날짜]), time: toTime(ix.시간 < 0 ? r[ix.날짜] : r[ix.시간]), type: s(r, '타입'), bs: s(r, '대분류'), bs2: s(r, '소분류'),
      name: s(r, '내용') || '(내용 없음)', amt: Math.round(Number(s(r, '금액').replace(/[,\s원]/g, ''))), cur: s(r, '화폐'), pay: s(r, '결제수단'),
    })).filter((r) => r.date && Number.isFinite(r.amt) && r.amt !== 0);
  }

  async function readFile(buf, password) {
    const b = new Uint8Array(buf);
    if (b[0] === 0xd0 && b[1] === 0xcf) throw err('format', '엑셀 자체에 비밀번호가 걸려 있어요. 엑셀에서 비밀번호를 해제해 저장한 뒤 다시 넣어 주세요.');
    const es = listZip(b);
    if (es.some((e) => e.name === 'xl/workbook.xml')) return readXlsx(b, es);
    const x = es.find((e) => /\.xlsx$/i.test(e.name) && !e.name.startsWith('__MACOSX'));
    if (!x) throw err('format', 'zip 안에 엑셀(.xlsx) 파일이 없어요.');
    const inner = await unzipOne(b, x, password);
    if (inner[0] === 0xd0) throw err('format', '엑셀 자체에 비밀번호가 걸려 있어요. 엑셀에서 비밀번호를 해제해 저장한 뒤 다시 넣어 주세요.');
    return readXlsx(inner, listZip(inner));
  }

  // 새 파일이 다루는 기간은 새 파일 내용으로 바꾸고, 그 밖의 기간은 그대로 둔다.
  // keep: 새 파일에 없지만 남겨 둘 결제수단 이름들
  const rangeOf = (rows) => { let lo = rows[0].date, hi = lo; for (const r of rows) { if (r.date < lo) lo = r.date; if (r.date > hi) hi = r.date; } return [lo, hi]; };
  function mergeRaw(old, add, keep = []) {
    if (!add.length) return old;
    const [lo, hi] = rangeOf(add), k = new Set(keep), at = (v) => v.filter((r) => r.date === lo);
    // 새 파일 첫날이 일부만 들어 있으면 그날은 이전 내역을 쓴다
    if (at(old).length > at(add).length && at(add).length < add.length) return [...old.filter((r) => r.date <= lo || r.date > hi || k.has(r.pay)), ...add.filter((r) => r.date !== lo)];
    return [...old.filter((r) => r.date < lo || r.date > hi || k.has(r.pay)), ...add];
  }
  // 이전 내역 끝과 새 파일 시작 사이가 비면 이전 내역의 마지막 날을 돌려준다
  function gapBefore(old, add) {
    if (!old.length || !add.length) return '';
    const lo = rangeOf(add)[0], past = old.map((r) => r.date).filter((d) => d < lo).sort().pop();
    return past && !old.some((r) => r.date >= lo) && Date.parse(lo) - Date.parse(past) > 864e5 * 3 ? past : '';
  }
  // 새 파일을 넣으면 내역이 크게 줄거나 결제수단이 통째로 사라지는지 미리 본다.
  function mergeLoss(old, add) {
    if (!old.length || !add.length) return null;
    const [lo, hi] = rangeOf(add), was = old.filter((r) => r.date >= lo && r.date <= hi), now = new Set(add.map((r) => r.pay)), n = new Map();
    was.forEach((r) => { if (r.pay && !now.has(r.pay)) n.set(r.pay, (n.get(r.pay) || 0) + 1); });
    const gone = [...n].filter(([, c]) => c >= 3).map(([pay, count]) => ({ pay, count })), drop = was.length - add.length;
    return gone.length || (drop >= 10 && drop > was.length * 0.1) ? { before: was.length, after: add.length, gone } : null;
  }

  /* ---------- 분류 ---------- */
  const SPEND = ['식비', '주거·고정비', '취미', '생활·쇼핑', '교통·차량', '의복·미용', '여가·여행', '건강·교육', '기타', '확인 필요'];
  const ACCOUNT = /통장|예금|계좌|입출금|적금/;
  // 뱅크샐러드 대분류 → [항목, 세부]
  const BS = {
    식비: ['식비', '식사'], 식사: ['식비', '식사'], '카페/간식': ['식비', '카페·간식'], '술/유흥': ['식비', '술·유흥'],
    생활: ['생활·쇼핑', '생활'], 온라인쇼핑: ['생활·쇼핑', '온라인쇼핑'], '패션/쇼핑': ['의복·미용', '패션'], '의복/미용': ['의복·미용', ''], '뷰티/미용': ['의복·미용', '미용'],
    교통: ['교통·차량', '교통'], 자동차: ['교통·차량', '자동차'], '주거/통신': ['주거·고정비', '주거·통신'], 대출: ['주거·고정비', '대출'], 금융: ['주거·고정비', '금융·보험'],
    '의료/건강': ['건강·교육', '의료·건강'], 교육: ['건강·교육', '교육'], '교육/학습': ['건강·교육', '교육'],
    '문화/여가': ['여가·여행', '문화·여가'], '여행/숙박': ['여가·여행', '여행·숙박'], 취미관련: ['취미', ''], 취미: ['취미', ''],
    '자녀/육아': ['생활·쇼핑', '육아'], 반려동물: ['생활·쇼핑', '반려동물'], 경조사: ['기타', '경조사'], '경조/선물': ['기타', '경조·선물'], 용돈: ['기타', '용돈'], 이체: ['기타', '송금'],
  };
  const RE = {
    gateway: /이니시스|인터넷상거래|^KCP|NICE|나이스페이|다날|토스페이먼츠|섹타나인|키오스크|퀵계좌이체|결제대행/i,
    shop: /쿠팡(?!이츠|.*와우)|G마켓|지마켓|11번가|옥션|SSG|aliexpress|알리익스프레스|네이버쇼핑|타오바오|taobao|티몰|tmall/i,
    sub: /구독|멤버십|넷플릭스|netflix|유튜브|youtube|spotify|스포티파이|멜론|지니뮤직|티빙|웨이브|왓챠|디즈니|disney|anthropic|claude|openai|chatgpt|icloud|google one/i,
    home: /통신요금|인터넷요금|도시가스|서울가스|한국전력|전기요금|수도요금|관리비|월세/,
    fine: /경찰|과태료|범칙금/, student: /장학재단|학자금/,
    interest: /이자/, tax: /세무서|국세|지방세.*환급|환급금/, refund: /환불|캐시백|취소|보상/,
    card: /카드\s*(대금|출금|결제대금)|^[가-힣A-Za-z]{2,6}카드(\(주\))?$/,
    save: /청약|적금|저축/, savePay: /도약계좌|적금|청약|정기예금/, payName: /^(네이버|카카오|스마일|쿠팡)\s*페이$|^(PAYCO|페이코)(\s*결제)?$/i, sent: /^송금\s*내역$|^토스\s+[가-힣]{2,5}$/, invest: /증권|투자/,
    charge: /페이\s*(머니)?\s*충전|포인트\s*충전|충전\s*내역/,
    surname: /^[김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용][가-힣*]{1,2}$/,
    person: /^(?:토스 |토뱅 |카카오 )?([가-힣*]{2,4})(?:[_(].*)?$/,
  };
  // 매달 번호만 바뀌는 이름(보험료 등)은 번호를 떼고 같은 이름으로 본다
  const baseName = (n) => { const m = /^(\D{2,}?)\d{4,}$/.exec(String(n)); return m ? m[1] : String(n); };
  // 여러 용도로 쓰여 '전부 적용'을 기본으로 켜면 안 되는 이름
  const shared = (n) => /송금 내역|쿠팡|카카오|네이버페이|토스/.test(n) || RE.gateway.test(n) || RE.shop.test(n);
  const hash = (k, pre) => { let h = 2166136261; for (const ch of k) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return `${pre}${h.toString(36)}${k.length.toString(36)}`; };

  function ownTest(nameText) {
    const names = String(nameText || '').split(/[,，/]/).map((s) => s.trim().replace(/\s+/g, ' ')).filter((s) => s.length >= 2);
    if (!names.length) return () => false;
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pats = names.flatMap((n) => { const p = [esc(n)]; if (/^[가-힣]{3,}$/.test(n)) p.push(esc(n[0] + '*'.repeat(n.length - 2) + n[n.length - 1])); return p; });
    const re = new RegExp(`^(?:(?:토스|토뱅|카카오|카뱅|케이뱅크)\\s*)?(?:${pats.join('|')})(?![가-힣A-Za-z])`, 'i');
    return (s) => re.test(s);
  }

  function classify(raw, { name = '', edits = [], askMin = 50000 } = {}) {
    const own = ownTest(name), em = new Map(edits.filter((e) => e.cat).map((e) => [e.id, e]));
    // '항목 정리'에서 한꺼번에 옮긴 것. 한 건(rows)과 이름(names) 중 나중에 한 쪽을 따른다
    const rowPack = new Map(), namePack = new Map(), ts = (e) => (e ? Number(e.ts) || 0 : -1), late = (p, e) => (p && p.ts >= ts(e) ? (p.cat ? p : null) : e || null);
    edits.filter((e) => e.type === 'pack').sort((a, b) => ts(a) - ts(b)).forEach((e) => { const v = { cat: e.to || '', ts: ts(e) }; JSON.parse(e.rows).forEach((k) => rowPack.set(k, v)); JSON.parse(e.names).forEach(([k, n]) => namePack.set(`${k}|${n}`, v)); });
    const rows = raw.map((r, i) => {
      const n = r.name, a = r.amt, x = { id: `t${i}`, date: r.date, time: r.time, month: r.date.slice(0, 7), name: n, pay: r.pay, bs_cat: r.bs, kind: '', cat: '', cat0: '', sub: '', routine: '', flag: '', review: 0, amt: 0 };
      const transfer = r.type === '이체';
      let internal = '';
      if ((r.bs === '카드대금' && !RE.gateway.test(n)) || (transfer && RE.card.test(n))) internal = '카드대금';
      else if (r.bs === '내계좌이체' || own(n)) internal = '본인 계좌';
      else if (r.bs === '저축' || (r.type !== '수입' && (RE.save.test(n) || (transfer && RE.savePay.test(r.pay))) && !RE.interest.test(n))) internal = '저축';
      else if (r.bs === '투자' || (transfer && RE.invest.test(n))) internal = '투자';
      else if (RE.charge.test(n) || (r.type !== '수입' && RE.payName.test(n) && ACCOUNT.test(r.pay))) internal = '페이 충전';
      else if (transfer && r.bs === '현금') internal = '현금 인출';
      if (internal) return Object.assign(x, { kind: '이체', cat: internal, cat0: internal, amt: -a, nameOnly: internal === '본인 계좌' && r.bs !== '내계좌이체' });
      if (r.type === '수입' || (transfer && a > 0)) {
        x.kind = '수입'; x.amt = a;
        x.cat = r.bs === '급여' || r.bs === '사업수입' || /급여|월급|상여/.test(n) ? '근로소득' : r.bs === '금융수입' || RE.interest.test(n) ? '이자' : RE.tax.test(n) ? '세금 환급' : RE.refund.test(n) ? '환불·캐시백' : '개인 입금';
        if (x.cat === '개인 입금' && a >= 500000) x.flag = '확인 필요';
        x.cat0 = x.cat; return x;
      }
      x.kind = '지출'; x.amt = -a;
      const set = (c, s, c0) => { x.cat = c; x.sub = s || ''; x.cat0 = c0 || s || c; };
      const ask = (s) => { set('확인 필요', s); x.flag = '확인 필요'; };
      const p = n.match(RE.person), none = !r.bs || r.bs === '미분류' || r.bs === '이체';
      if (r.cur && r.cur !== 'KRW') ask(`외화 ${r.cur}`);
      else if (RE.sub.test(n)) set('주거·고정비', '구독', '구독');
      else if (RE.home.test(n)) set('주거·고정비', '주거·통신', '주거·통신');
      else if (RE.fine.test(n)) set('주거·고정비', '공과금·과태료');
      else if (RE.student.test(n)) set('주거·고정비', '학자금', '학자금');
      else if (none && RE.shop.test(n)) set('생활·쇼핑', '온라인쇼핑');
      else if (none && RE.gateway.test(n)) ask('결제대행사 이름');
      else if (none && RE.sent.test(n)) { if (Math.abs(a) < askMin) set('기타', '소액 송금'); else ask('개인 송금'); }
      else if (none && p && (transfer || (!/카드/.test(r.pay) && RE.surname.test(p[1])))) { if (Math.abs(a) < askMin) set('기타', '소액 송금'); else ask('개인 송금'); }
      else if (!none && BS[r.bs]) { set(...BS[r.bs]); if (x.amt >= 100000) x.review = 1; }
      else ask(none ? '' : r.bs);
      // 기준 금액보다 적은 모르는 결제는 하나하나 확인하지 않도록 기타로 둔다 (관리 탭에서 바꿈)
      if (x.cat === '확인 필요' && x.amt > 0 && x.amt < askMin && (!r.cur || r.cur === 'KRW')) { set('기타', x.sub || '용도 미확인'); x.flag = ''; }
      if (x.amt < 0) { x.sub = x.sub || '환불·취소'; x.flag = ''; }
      return x;
    });
    dropDouble(rows);
    pairOwn(rows);
    judgeOwn(rows);
    checkCharges(rows);
    detectRoutine(rows);
    // 직접 고친 분류 적용
    return rows.map((r) => {
      const ekey = hash(`${r.date}|${r.kind}|${r.amt}|${r.name}`, 'e'), key1 = hash(`${r.kind}|${baseName(r.name)}`, 'n'), key0 = hash(`${r.kind}|${r.name}`, 'n'), nkey = em.has(key1) || !em.has(key0) ? key1 : key0;
      let byName = em.get(nkey); if (byName && byName.own && (r.amt % 10000 || em.has(ekey))) byName = null; // '내 계좌' 규칙은 만 원 단위이고 한 건씩 고른 적이 없을 때만. 공과금처럼 끝자리가 있으면 다시 묻는다
      const one = em.get(ekey), o = { ...r, ekey, nkey, kind0: r.kind, rawcat: r.cat, subauto: r.sub ? 1 : 0, own1: one ? 1 : 0 };
      const a = late(rowPack.get(ekey), one), b = late(namePack.get(`${r.kind}|${baseName(r.name)}`), byName), win = a && b ? (ts(b) > ts(a) ? b : a) : a || b;
      if (!win) return o;
      const e = { ...(one || byName || {}), cat: win.cat };
      Object.assign(o, { flag: '', review: 0, unsure: 0, edited: win === a ? 'one' : 'name', sub: e.sub || (e.cat === r.cat || (e.cat === '내부 이체' && r.kind === '이체') ? r.sub : ''), subauto: e.sub ? 0 : 1 });
      if (e.cat === '내부 이체') { if (r.unsure) { o.cat = o.cat0 = '본인 계좌'; o.sub = '내 계좌로 고름'; } if (r.kind !== '이체') Object.assign(o, { kind: '이체', cat: '직접 지정', amt: r.kind === '수입' ? -r.amt : r.amt }); }
      else { if (r.kind === '이체') Object.assign(o, r.amt >= 0 ? { kind: '지출' } : { kind: '수입', amt: -r.amt }); o.cat = e.cat; if (e.cat !== r.cat) o.cat0 = e.cat; }
      if (e.routine === 1 || e.routine === 2) { o.routine = r.routine || baseName(r.name); o.annual = e.routine === 2 ? 1 : 0; } else if (e.routine === 0) { o.routine = ''; o.annual = 0; }
      return o;
    }).filter((r) => !r.dup).sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));
  }

  // 같은 결제가 '카카오페이 간편결제'(쓴 곳)와 '카카오페이 머니'(돈이 빠진 기록)로 두 번 찍히면 머니 쪽을 뺀다
  function dropDouble(rows) {
    const key = (r) => `${r.date}|${r.time}|${r.amt}|${r.name}`, left = new Map();
    for (const r of rows) if (r.kind === '지출' && r.amt > 0 && r.pay === '카카오페이 간편결제') left.set(key(r), (left.get(key(r)) || 0) + 1);
    for (const r of rows) { const n = left.get(key(r)); if (n && r.amt > 0 && r.pay === '카카오페이 머니' && r.bs_cat === '카드대금') { r.dup = 1; r.kind = '중복'; left.set(key(r), n - 1); } }
  }
  /* ---------- AI로 상품명 붙이기: 날짜·금액 목록을 내보내고, AI가 돌려준 줄을 결제에 맞춘다 ---------- */
  const SHOPS = {
    coupang: { title: '쿠팡', where: '쿠팡 주문목록', test: (r) => /쿠팡|쿠페이/.test(r.name) && !/이츠|와우|멤버십/.test(r.name) },
    naver: { title: '네이버페이', where: '네이버페이 결제내역', test: (r) => /네이버\s*(페이|쇼핑)|npay/i.test(`${r.name} ${r.pay}`) },
    gmarket: { title: 'G마켓·옥션·11번가', where: 'G마켓, 옥션, 11번가 주문내역', test: (r) => /G마켓|지마켓|gmarket|옥션|auction|11번가|십일번가/i.test(r.name) },
    ali: { title: '알리익스프레스', where: '알리익스프레스 주문목록', abroad: true, test: (r) => /ali\s*express|알리\s*익스프레스/i.test(r.name) },
    taobao: { title: '타오바오', where: '타오바오 주문목록', abroad: true, test: (r) => /taobao|타오바오|tmall|티몰|alipay|알리페이/i.test(r.name) && !/ali\s*express/i.test(r.name) },
  };
  // 쓰는 사람이 더한 곳: 내역에 찍힌 이름의 일부로 찾는다
  const flat = (v) => String(v).toLowerCase().replace(/\s+/g, '');
  const siteOf = ({ word, where, abroad }) => ({ title: word, where: where || `${word} 주문내역`, abroad: !!abroad, test: (r) => flat(`${r.name} ${r.pay}`).includes(flat(word)) });
  const labelTargets = (rows, site) => rows.filter((r) => r.kind === '지출' && r.amt > 0 && !r.own1 && site.test(r)).slice(0, 300);
  // 무엇을 샀는지 알기 어려운 이름을 금액이 큰 순서로. 사람에게 보낸 돈은 뺀다
  function hardNames(rows, sites = []) {
    const known = [...Object.values(SHOPS), ...sites.map(siteOf)], m = new Map();
    for (const r of rows) {
      if (r.kind !== '지출' || r.amt <= 0 || r.edited || /송금/.test(r.sub) || known.some((k) => k.test(r))) continue;
      if (!(r.cat === '확인 필요' || r.sub === '용도 미확인' || r.sub === '결제대행사 이름' || RE.gateway.test(r.name) || RE.shop.test(r.name))) continue;
      const n = baseName(r.name), o = m.get(n) || { name: n, n: 0, amt: 0 }; o.n++; o.amt += r.amt; m.set(n, o);
    }
    return [...m.values()].sort((a, b) => b.amt - a.amt).slice(0, 30);
  }
  function labelPrompt(list, { title, where, abroad }, cats = SPEND) {
    const how = abroad
      ? "- 아래 금액은 카드에 찍힌 원화라 주문목록의 외화 금액과 달라. 주문한 날의 환율로 바꿔서 차이가 5% 안이고 날짜 차이가 5일 안이면 같은 결제로 봐. 비슷한 주문이 여러 개라 헷갈리면 빼."
      : "- 금액이 같고 날짜 차이가 3일 안이면 같은 결제로 봐. 쿠폰이나 포인트를 써서 실제 결제 금액이 상품 가격보다 적을 수 있고, 할부면 나눠 낸 금액일 수 있어.";
    return `아래는 내 가계부에 있는 ${title} 결제 목록이야. ${where}을 보고 결제마다 무엇을 샀는지 적어 줘.

- ${where}은 내가 캡처나 복사한 글로 줄게. 네가 브라우저를 쓸 수 있으면 내가 로그인해 둔 페이지에서 읽어도 돼. 읽기만 하고 주문, 취소, 결제, 정보 입력은 하지 마.
${how}
- 여러 상품을 한 번에 샀으면 합계 금액으로 맞추고 '대표 상품 외 2개'처럼 적어.
- 확실하지 않은 줄은 빼. 지어내지 마.
- 상품명은 한국어로 30자 안으로 짧게.
- 항목은 이 중에서 하나만: ${cats.filter((c) => c !== '확인 필요').join(', ')}
- 날짜와 금액은 아래 목록에 있는 그대로 적어.
- 설명 없이 한 줄에 하나씩, 이 형식으로만 답해: 날짜|금액|상품명|항목
- 예: 2026-01-15|23900|주방세제 외 1개|생활·쇼핑

결제 목록 (날짜|금액)
${list.map((r) => `${r.date}|${r.amt}`).join('\n')}`;
  }
  function readLabels(text, list, cats = SPEND) {
    const left = new Map(), hits = [], miss = []; list.forEach((r) => { const k = `${r.date}|${r.amt}`; if (!left.has(k)) left.set(k, []); left.get(k).push(r); });
    for (const line of String(text || '').split(/\r?\n/)) {
      const c = line.trim().replace(/^[-*•]\s+/, '').replace(/^\||\|$/g, '').split(/\s*[|\t]\s*/).map((s) => s.trim()), date = toDate(c[0]), amt = Number(String(c[1] ?? '').replace(/[,\s원₩]/g, ''));
      if (c.length < 3 || !date || !(amt > 0)) continue; // 설명이나 표 머리글
      const sub = c[2].slice(0, 40), r = sub && (left.get(`${date}|${amt}`) || []).shift();
      if (r) hits.push({ row: r, sub, cat: cats.includes(c[3]) && c[3] !== '확인 필요' ? c[3] : '' }); else miss.push(line.trim());
    }
    // 날짜·금액·이름이 모두 같은 결제는 고친 내용을 함께 쓰므로 상품명을 나란히 적는다
    const same = new Map(); hits.forEach((h) => { const v = same.get(h.row.ekey) || []; if (!v.includes(h.sub)) v.push(h.sub); same.set(h.row.ekey, v); });
    hits.forEach((h) => { h.sub = same.get(h.row.ekey).join(' / ').slice(0, 40); h.cat = hits.find((x) => x.row.ekey === h.row.ekey).cat; });
    return { hits, miss };
  }

  // 한 통장에서 나간 돈이 5분 안에 다른 내 통장으로 같은 금액 들어왔으면 내부 이체 (이름 대신 계좌번호만 찍혀도 잡힌다)
  function pairOwn(rows) {
    const min = (r) => +r.time.slice(0, 2) * 60 + +r.time.slice(3, 5), ins = new Map();
    for (const r of rows) if (r.time && ACCOUNT.test(r.pay) && ((r.kind === '수입' && r.cat === '개인 입금') || (r.kind === '이체' && r.amt < 0))) { const k = `${r.date}|${Math.abs(r.amt)}`; if (!ins.has(k)) ins.set(k, []); ins.get(k).push(r); }
    for (const o of rows) {
      if (!o.time || o.amt <= 0 || !ACCOUNT.test(o.pay) || !(o.kind === '지출' || o.cat === '본인 계좌')) continue;
      const v = ins.get(`${o.date}|${o.amt}`), i = v ? v.findIndex((r) => r.pay !== o.pay && Math.abs(min(r) - min(o)) <= 5) : -1; if (i < 0) continue;
      const [r] = v.splice(i, 1), cat = RE.savePay.test(r.pay) ? '저축' : '본인 계좌';
      Object.assign(o, { kind: '이체', cat, cat0: cat, sub: '내 통장 입금 확인', flag: '', review: 0, nameOnly: false });
      if (r.kind === '수입') Object.assign(r, { kind: '이체', cat: '본인 계좌', cat0: '본인 계좌', amt: -r.amt, flag: '' });
    }
  }

  // 본인 이름으로 보냈지만 내 계좌로 들어온 것이 보이지 않는 돈. 과태료·공과금도 본인 이름으로 낼 수 있어 이름만으로 정하지 않는다.
  function judgeOwn(rows) {
    const list = rows.filter((r) => r.nameOnly && r.amt > 0), n = new Map(), key = (r) => `${r.date}|${r.amt}|${r.name}`;
    list.forEach((r) => n.set(key(r), (n.get(key(r)) || 0) + 1));
    for (const r of rows) if (r.nameOnly && r.amt < 0) r.sub = '본인 이름으로 들어온 돈';
    for (const r of list) {
      if (n.get(key(r)) >= 2 && r.amt >= 100000) r.sub = '같은 날 나눠 보낸 이체로 봄';
      else if (r.amt >= 1000000 && r.amt % 100000 === 0) r.sub = '큰 금액이라 이체로 봄';
      else Object.assign(r, { cat: '확인 안 된 이체', cat0: '확인 안 된 이체', sub: '본인 이름만 같음', unsure: 1 });
    }
  }
  // 이름을 비워 뒀을 때: 내 통장끼리 옮긴 돈의 입금자 이름이 본인 이름이다.
  function guessName(raw) {
    const min = (r) => +r.time.slice(0, 2) * 60 + +r.time.slice(3, 5), outs = new Map(), hit = new Map(), base = (s) => (s.match(RE.person) || [])[1];
    raw.forEach((r) => { if (r.amt < 0 && r.time) { const k = `${r.date}|${-r.amt}`; if (!outs.has(k)) outs.set(k, []); outs.get(k).push(r); } });
    for (const r of raw) {
      if (r.amt <= 0 || !r.time || !(ACCOUNT.test(r.pay) || /머니/.test(r.pay))) continue;
      const b = base(r.name); if (!b || !RE.surname.test(b)) continue;
      if ((outs.get(`${r.date}|${r.amt}`) || []).some((o) => o.pay !== r.pay && ACCOUNT.test(o.pay) && Math.abs(min(o) - min(r)) <= 5)) hit.set(b, (hit.get(b) || 0) + 1);
    }
    const full = new Set(raw.map((r) => base(r.name)).filter((s) => s && !s.includes('*'))), sum = new Map();
    for (const [b, c] of hit) { const f = b.includes('*') ? [...full].filter((s) => new RegExp(`^${b.replace(/\*/g, '.')}$`).test(s)) : [b]; if (f.length === 1) sum.set(f[0], (sum.get(f[0]) || 0) + c); }
    const top = [...sum].sort((a, b) => b[1] - a[1])[0]; return top && top[1] >= 2 ? top[0] : '';
  }

  // 충전만 있고 그 페이로 쓴 내역이 (거의) 없으면 쓴 돈이 합계에서 빠진 것이므로 검토 목록에 올린다.
  const PAYS = [['네이버페이', /네이버\s*페이|npay/i], ['카카오페이', /카카오\s*페이/i], ['토스페이', /토스\s*(페이(?!먼츠)|간편결제)/], ['페이코', /페이코|payco/i], ['쿠팡페이', /쿠팡\s*페이|쿠페이/], ['스마일페이', /스마일\s*페이/], ['SSG페이', /SSG\s*페이|쓱페이/i], ['L페이', /L\.?\s*페이|엘페이/i]];
  function checkCharges(rows) {
    const list = rows.filter((r) => r.cat === '페이 충전' && r.kind === '이체' && r.amt > 0); if (!list.length) return;
    const by = new Map(); list.forEach((r) => { const p = PAYS.find(([, re]) => re.test(r.name)), k = p ? p[0] : ''; if (!by.has(k)) by.set(k, { re: p && p[1], rows: [] }); by.get(k).rows.push(r); });
    for (const { re, rows: l } of by.values()) {
      const used = re ? rows.reduce((s, r) => s + (r.kind === '지출' && r.amt > 0 && re.test(r.pay) ? r.amt : 0), 0) : 0;
      if (used < l.reduce((s, r) => s + r.amt, 0) * 0.5) l.forEach((r) => { r.flag = '확인 필요'; r.sub = '쓴 내역을 못 찾은 충전'; });
    }
  }

  // 대금은 나갔는데 그 카드로 쓴 내역이 없는 카드 (뱅크샐러드에 연결하지 않은 카드일 수 있음)
  const CARDS = [['신한', /신한/], ['KB국민', /KB|국민/i], ['현대', /현대|스마일카드/], ['삼성', /삼성/], ['롯데', /롯데/], ['하나', /하나|외환/], ['우리', /우리/], ['BC', /BC|비씨/i], ['NH농협', /NH|농협/i], ['씨티', /씨티/], ['IBK기업', /IBK|기업/i], ['카카오뱅크', /카카오뱅크/], ['토스', /토스/]];
  function unlinkedCards(rows, ok = []) {
    const spend = new Map(), out = new Map();
    for (const r of rows) if (r.kind === '지출' && r.pay && !ACCOUNT.test(r.pay) && !/간편결제|머니|포인트/.test(r.pay)) spend.set(r.pay, (spend.get(r.pay) || 0) + r.amt);
    const pays = [...spend.keys()];
    for (const r of rows) {
      if (r.kind !== '이체' || r.cat !== '카드대금' || r.amt <= 0 || r.edited || ok.includes(r.name)) continue;
      const c = CARDS.find(([, re]) => re.test(r.name)); if (!c || pays.some((p) => c[1].test(p))) continue;
      const o = out.get(r.name) || { name: r.name, card: c[0], n: 0, amt: 0, nkey: r.nkey }; o.n++; o.amt += r.amt; out.set(r.name, o);
    }
    const other = pays.filter((p) => !CARDS.some(([, re]) => re.test(p)) && !PAYS.some(([, re]) => re.test(p)));
    // 결제수단에 카드사 이름 없이 상품명만 찍히는 카드가 많아, 이름으로 못 찾으면 대금 합계와 사용 합계가 비슷한 카드와 짝짓는다.
    const left = new Set(other), pairs = [], cand = [];
    for (const o of out.values()) for (const p of other) { const q = o.amt / spend.get(p); if (q >= 0.4 && q <= 2.5) cand.push([Math.abs(Math.log(q)), o.name, p]); }
    cand.sort((a, b) => a[0] - b[0]).forEach(([, n, p]) => { if (out.has(n) && left.has(p)) { pairs.push({ name: n, pay: p }); out.delete(n); left.delete(p); } });
    return { missing: [...out.values()].map((o) => ({ ...o, other: [...left] })), pairs };
  }

  /* ---------- 정기 지출 감지: 3개월 이상, 한 달에 한 번, 비슷한 날짜·금액 ---------- */
  const med = (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const mno = (m) => +m.slice(0, 4) * 12 + +m.slice(5, 7);
  // 3번 이상 같은 금액이다가 한 번 바뀌어 그대로 이어지는 결제(요금 인상·인하). 두 배 넘게 달라지면 다른 결제로 본다.
  function stepped(list) {
    const v = [...list].sort((a, b) => (a.date < b.date ? -1 : 1)).map((r) => Math.abs(r.amt)), i = v.findIndex((x) => x !== v[0]);
    return i >= 3 && v.slice(i).every((x) => x === v[i]) && v[i] <= v[0] * 2 && v[i] >= v[0] / 2;
  }
  function regular(list, tol) {
    const months = [...new Set(list.map((r) => r.month))].sort();
    if (months.length < 3 || list.length > months.length * 1.25) return false;
    const span = mno(months[months.length - 1]) - mno(months[0]) + 1;
    if (months.length / span < 0.75) return false;
    const days = list.map((r) => +r.date.slice(8)), md = med(days);
    const near = days.filter((d) => { const g = Math.abs(d - md); return Math.min(g, 30.5 - g) <= 4; }).length;
    const m = med(list.map((r) => Math.abs(r.amt)));
    const same = list.filter((r) => Math.abs(Math.abs(r.amt) - m) <= m * tol).length;
    return near / list.length >= 0.75 && (same / list.length >= 0.75 || stepped(list));
  }
  function detectRoutine(rows) {
    const groups = new Map();
    for (const r of rows) {
      if (r.kind === '이체' && !['카드대금', '저축', '투자'].includes(r.cat)) continue;
      if (r.kind === '수입' ? r.cat !== '근로소득' : r.amt <= 0) continue;
      if (r.cat === '교통·차량' && r.amt < 10000) continue; // 통행료·버스
      const k = r.bs_cat === '급여' ? '급여' : `${r.kind}|${baseName(r.name)}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r);
    }
    for (const list of groups.values()) {
      const { kind, cat0 } = list[0], name = list[0].bs_cat === '급여' ? '급여' : baseName(list[0].name);
      const loose = kind !== '지출' || ['주거·통신', '금융·보험', '대출'].includes(cat0) ? 9 : cat0 === '구독' ? 0.35 : 0.1;
      if (regular(list, loose)) { list.forEach((r) => { r.routine = name; }); continue; }
      const byAmt = new Map(); list.forEach((r) => { if (!byAmt.has(r.amt)) byAmt.set(r.amt, []); byAmt.get(r.amt).push(r); });
      for (const [amt, l] of byAmt) if (kind === '지출' && regular(l, 0)) l.forEach((r) => { r.routine = `${name} ${amt.toLocaleString('ko-KR')}`; });
    }
    for (const r of rows) if (r.routine && r.kind === '지출') r.review = 0;
  }

  /* ---------- 견본 (모두 지어낸 거래) ---------- */
  function sample(today = new Date()) {
    let seed = 20261222; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pick = (v) => v[Math.floor(rnd() * v.length)], won = (a, b, u = 100) => Math.round((a + rnd() * (b - a)) / u) * u;
    const out = [], iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, end = iso(today);
    const CARD = '견본 신용카드', BANK = '견본 입출금통장';
    const add = (y, m, d, h, type, bs, name, amt, pay) => { const last = new Date(y, m + 1, 0).getDate(), date = iso(new Date(y, m, Math.min(d, last))); if (date <= end) out.push({ date, time: `${pad(h)}:${pad(Math.floor(rnd() * 60))}`, type, bs, bs2: '', name, amt, cur: 'KRW', pay }); };
    const shops = [['식비', ['동네국밥', '초록분식', '달빛파스타', '우리동네마트', '한그릇덮밥'], 7000, 32000], ['카페/간식', ['모퉁이커피', '구름베이커리'], 3500, 12000], ['교통', ['지하철·버스', '한빛택시'], 1500, 16000], ['생활', ['새벽마트', '하얀세탁소', '반짝생활용품'], 5000, 48000], ['문화/여가', ['별빛영화관', '작은서점'], 9000, 35000], ['의료/건강', ['튼튼의원', '초록약국'], 4500, 38000], ['취미관련', ['색연필화방', '주말클라이밍'], 15000, 80000], ['의복/미용', ['단정헤어', '느린옷장'], 18000, 95000], ['술/유흥', ['골목맥주'], 22000, 60000]];
    const wt = [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 5, 6, 7, 8];
    for (let i = 11; i >= 0; i--) {
      const b = new Date(today.getFullYear(), today.getMonth() - i, 1), y = b.getFullYear(), m = b.getMonth();
      add(y, m, 10, 9, '수입', '급여', '견본회사 급여', 3150000, BANK);
      add(y, m, 1, 8, '지출', '주거/통신', '월세', -550000, BANK);
      add(y, m, 10, 7, '지출', '주거/통신', '휴대폰 통신요금', -won(41000, 52000, 10), CARD);
      add(y, m, 17, 7, '지출', '주거/통신', '도시가스 요금', -(m < 3 || m > 10 ? won(58000, 94000, 10) : won(9000, 26000, 10)), BANK);
      add(y, m, 7, 6, '지출', '미분류', '음악 스트리밍 구독', -10900, CARD);
      add(y, m, 21, 6, '지출', '미분류', '영상 멤버십', i < 2 ? -17000 : -13500, CARD);
      if (i < 7) add(y, m, 3, 10, '지출', '의료/건강', '주민체육센터', -45000, CARD);
      add(y, m, 14, 11, '이체', '카드대금', '견본카드 대금', -won(820000, 1350000, 10), BANK);
      add(y, m, 26, 10, '이체', '이체', '토스 홍길동', -300000, BANK);
      add(y, m, 5, 9, '이체', '이체', '내일적금', -200000, BANK);
      if (i % 4 === 0) add(y, m, 9, 11, '이체', '이체', '홍길동', i ? -38400 : -40000, BANK);
      if (rnd() < 0.6) { add(y, m, 12, 13, '이체', '미분류', '네이버페이 충전', -50000, BANK); add(y, m, 13, 15, '지출', '생활', '온라인 문구점', -won(28000, 49000), '네이버페이 머니'); }
      add(y, m, 27, 4, '수입', '금융수입', '예금 이자', won(800, 4200, 1), BANK);
      for (let k = 0, n = 30 + Math.floor(rnd() * 10); k < n; k++) { const [bs, names, lo, hi] = shops[pick(wt)]; add(y, m, 1 + Math.floor(rnd() * 28), 8 + Math.floor(rnd() * 14), '지출', bs, pick(names), -won(lo, hi), CARD); }
      if (rnd() < 0.7) add(y, m, 19, 20, '이체', '이체', pick(['성춘향', '이몽룡']), -won(8000, 42000, 1000), BANK);
      if (rnd() < 0.5) add(y, m, 20, 21, '지출', '미분류', 'KCP_온라인결제', -won(24000, 130000), CARD);
      if (rnd() < 0.4) add(y, m, 23, 19, '이체', '이체', '심청이', won(15000, 60000, 1000), BANK);
    }
    const at = (back, d) => { const b = new Date(today.getFullYear(), today.getMonth() - back, 1); return [b.getFullYear(), b.getMonth(), d]; };
    add(...at(4, 9), 11, '지출', '여행/숙박', '파도소리펜션', -240000, CARD); add(...at(4, 10), 15, '지출', '교통', '바다행 기차', -86000, CARD);
    add(...at(3, 15), 10, '지출', '미분류', '클라우드 저장공간 1년권', -120000, CARD);
    add(...at(2, 18), 14, '지출', '미분류', '이니시스_온라인몰', -329000, CARD); add(...at(1, 6), 16, '이체', '이체', '변학도', 520000, BANK);
    add(...at(0, 5), 13, '지출', '의복/미용', '겨울코트상점', -268000, CARD); add(...at(0, 8), 13, '지출', '의복/미용', '느린옷장', 39000, CARD);
    add(...at(0, 11), 18, '이체', '이체', '이몽룡', -70000, BANK); add(...at(0, 12), 19, '지출', '경조사', '친구 결혼 축의금', -100000, BANK);
    return out;
  }

  return { SHOPS, siteOf, hardNames, labelTargets, labelPrompt, readLabels, baseName, shared, gapBefore, guessName, readFile, mergeRaw, mergeLoss, unlinkedCards, classify, sample, SPEND, crc32 };
})();
