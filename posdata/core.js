'use strict';
// POS DATA 공통: 자료 정의 · 저장소 · RAW 정리 (브라우저 안에서만 계산)
const text = v => v == null ? '' : String(v).replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
const norm = v => text(v).replace(/\s+/g, '').toLowerCase();
const pad = n => String(n).padStart(2, '0');
const fmt = n => Number(n || 0).toLocaleString('ko-KR');

// 같은 이름이 두 번 나오는 열은 두 번째를 "이름(2)"로 저장
const SETS = [
  {id: 'chan', title: '1-1. 채널기준', cols: ['영업그룹 Name', '고객3레벨', '채널', '채널2']},
  {id: 'prod', title: '1-2. 제품기준', cols: ['제품번호', '제품번호 Name', '대cat', '소cat', '세분류', '과세면세', '과세면세(2)']},
  {id: 'promo', title: '2. 행사차수', cols: ['년', '월', '차수', '행사시작일', '행사종료일', '행사기간', '팀', '채널', '차수(2)']},
  {id: 'pos', title: '3. POS RAW', cols: ['팀', '채널', '날짜', '88코드', '제품명', '판매수량', '판매금액'], append: true},
  {id: 'base', title: '4-1. 기준정보', cols: ['영업그룹 Name', '고객3레벨', '고객3레벨 Name', '부문', '팀', '채널', '채널2', '구분1(SAP)', '구분2(88)', 'EAN코드', 'EAN제품명', '제품코드', '제품명', '계약단가', '전환수량', '경영기획 대'], optional: ['경영기획 대']},
  {id: 'margin', title: '4-2. 매익률 (납품가 채널)', cols: ['채널', '소 CAT', '88바코드', '88바코드명', '제품코드', '제품명', '판매가(VAT+)', '납품가', '매익률']},
];
const SET = Object.fromEntries(SETS.map(s => [s.id, s]));
const col = (id, name) => SET[id].cols.indexOf(name);

// ---------- 저장소 (IndexedDB) ----------
const DB = 'pos-data-v2', STORE = 'sets';
const idb = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function dbGet(k){ const d = await idb(); return new Promise((res, rej) => { const q = d.transaction(STORE).objectStore(STORE).get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); }); }
async function dbPut(k, v){ const d = await idb(); return new Promise((res, rej) => { const t = d.transaction(STORE, 'readwrite'); v == null ? t.objectStore(STORE).delete(k) : t.objectStore(STORE).put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
// 예전 양식으로 저장된 자료는 열 이름으로 새 양식에 맞춰 옮김
const fitCols = (s, r) => { if (!r.cols || r.cols.join('|') === s.cols.join('|')) return r; const ix = s.cols.map(c => r.cols.indexOf(c)); return {...r, cols: s.cols, rows: r.rows.map(x => ix.map(i => i < 0 ? '' : x[i]))}; };
async function loadAll(){ const st = {}; for (const s of SETS){ const r = await dbGet(s.id); if (r) st[s.id] = fitCols(s, r); } st.alias = (await dbGet('alias')) || {}; st.marginMode = (await dbGet('marginMode')) || {}; return st; }

// ---------- 값 다듬기 ----------
const num = v => { const s = text(v).replace(/[,₩원\s]/g, ''); if (s === '' || s === '-') return null; const n = Number(s); return isFinite(n) ? n : null; };
// 88코드·EAN코드: 숫자만, 앞의 0은 무시
const codeKey = v => { const s = text(v); const d = s.replace(/\D/g, ''); return d ? d.replace(/^0+/, '') || '0' : s.toUpperCase(); };
const prodKey = v => { const s = text(v); return /^\d+$/.test(s) ? s.replace(/^0+/, '') || '0' : s.toUpperCase(); };
const chanKey = v => norm(v);
// 매익률 채널 비교용: 앞의 "C1." 같은 구분 기호는 빼고 비교
const catCode = v => { const m = norm(v).match(/^([a-z]*\d+)(?=[.\s(]|$)/); return m ? m[1] : ''; };
const chanCore = v => chanKey(v).replace(/^[a-z]\d+\./, '');
// 비율: "30%" · 30 → 0.3, 0.3 → 0.3
const rate = v => { const s = text(v), n = num(s.replace(/%$/, '')); if (n == null) return null; return /%$/.test(s) || Math.abs(n) >= 1 ? n / 100 : n; };
// 행사 시작·종료일: "01/14(수)", "1/14", "2026-01-14", "1월 14일" → yyyy-mm-dd (년·월 열로 연도 보정)
function promoDate(v, year, month){
  const s = text(v);
  let m = s.match(/^(\d{4})[-./년\s]*(\d{1,2})[-./월\s]*(\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/^(\d{1,2})\s*[/.\-월]\s*(\d{1,2})/);
  if (!m || !year) return '';
  let y = year; const mm = +m[1];
  if (month && mm - month > 6) y--; else if (month && month - mm > 6) y++;
  return `${y}-${pad(mm)}-${pad(m[2])}`;
}

// ---------- RAW 정리 ----------
const OUT_HEADS = ['팀', '채널', '날짜', '행사차수', '88코드', '제품명', '판매수량', '판매금액', 'ASP', '대CAT', '소CAT', '세분류', '환산 ASP', '환산수량', '환산 판매금액'];
function organize(st){
  const P = SET.pos.cols, B = SET.base.cols, R = SET.prod.cols, M = SET.promo.cols;
  const pi = n => P.indexOf(n), bi = n => B.indexOf(n), ri = n => R.indexOf(n), mi = n => M.indexOf(n);
  // 기준정보: 채널 + EAN → 제품코드·전환수량 (처음 나온 줄 사용, 다른 값은 중복으로 표시)
  const base = new Map(), dup = new Map();
  for (const r of (st.base ? st.base.rows : [])){
    const k = chanKey(r[bi('채널')]) + '|' + codeKey(r[bi('EAN코드')]);
    if (!codeKey(r[bi('EAN코드')])) continue;
    const v = {chan: r[bi('채널')], ean: r[bi('EAN코드')], prod: text(r[bi('제품코드')]), name: text(r[bi('제품명')]), conv: text(r[bi('전환수량')])};
    // 우리회사 제품이 아닌 코드: 제품코드 또는 경영기획 대 열에 "제외코드"
    v.excl = norm(v.prod).includes('제외코드') || norm(r[bi('경영기획 대')]).includes('제외코드');
    const o = base.get(k);
    if (!o){ base.set(k, v); continue; }
    if (prodKey(o.prod) !== prodKey(v.prod) || num(o.conv) !== num(v.conv)){
      const d = dup.get(k) || {chan: v.chan, ean: v.ean, list: [o]};
      if (!d.list.some(x => prodKey(x.prod) === prodKey(v.prod) && num(x.conv) === num(v.conv))) d.list.push(v);
      dup.set(k, d);
    }
  }
  // 제품기준: 제품번호 → 분류
  const prod = new Map();
  // 과세면세: 두 번째 열(1.1 / 1) 우선, 없으면 글자(과세 → 1.1, 면세 → 1)
  const taxOf = r => { const f = num(r[ri('과세면세(2)')]); if (f === 1 || f === 1.1) return f; const t = norm(r[ri('과세면세')]); return t.includes('면세') ? 1 : t.includes('과세') ? 1.1 : null; };
  for (const r of (st.prod ? st.prod.rows : [])){ const k = prodKey(r[ri('제품번호')]); if (k && !prod.has(k)) prod.set(k, {name: r[ri('제품번호 Name')], c1: r[ri('대cat')], c2: r[ri('소cat')], c3: r[ri('세분류')], tax: taxOf(r)}); }
  // 매익률: 이 표에 있는 채널은 RAW 판매금액이 납품가 기준 → 소비자 판매가로 환산
  const G = SET.margin.cols, gi = n => G.indexOf(n);
  // 채널 방식: 'all' = 모든 품목이 납품가 (없으면 소CAT 평균 · 점검), 'part' = 매익률 올린 품목만 환산
  const margin = new Map(), marginChans = new Map(), catAvg = new Map(), partChans = new Set();
  for (const r of (st.margin ? st.margin.rows : [])){
    // 매익률 표 채널 이름 → POS RAW 채널 (화면에서 연결한 값, 없으면 이름 그대로)
    const tc = text(r[gi('채널')]), ck = chanCore((st.alias || {})[tc] || tc); if (!ck) continue;
    marginChans.set(ck, tc);
    if ((st.marginMode || {})[tc] === 'part') partChans.add(ck);
    let m = rate(r[gi('매익률')]);
    if (m == null){ const sp = num(r[gi('판매가(VAT+)')]), dp = num(r[gi('납품가')]); if (sp && dp) m = 1 - dp * 1.1 / sp; }
    const v = {m, row: r};
    const e = codeKey(r[gi('88바코드')]), p = prodKey(r[gi('제품코드')]);
    if (e && !margin.has(ck + '|' + e)) margin.set(ck + '|' + e, v);
    if (p && !margin.has(ck + '|P' + p)) margin.set(ck + '|P' + p, v);
    // 소CAT 평균용: 표의 소 CAT, 빈칸이면 제품기준의 소cat
    const pc = p ? prod.get(p) : null, sc = norm(text(r[gi('소 CAT')]) || (pc ? pc.c2 : ''));
    if (m != null && m < 1 && sc){ const k2 = ck + '|' + sc, o = catAvg.get(k2) || {sum: 0, n: 0, seen: new Set()}; const id = p || e; if (!o.seen.has(id)){ o.seen.add(id); o.sum += m; o.n++; } catAvg.set(k2, o); }
  }
  // 소CAT 이름이 조금 달라도("A01" · "A01. 단") 앞의 코드가 같으면 같은 소CAT으로 봄
  for (const [k, o] of [...catAvg]){ const i = k.indexOf('|'), cc = catCode(k.slice(i + 1)); if (!cc) continue; const k2 = k.slice(0, i) + '|#' + cc, t = catAvg.get(k2) || {sum: 0, n: 0, seen: new Set()}; for (const id of o.seen) if (!t.seen.has(id)){ t.seen.add(id); } t.sum += o.sum; t.n += o.n; catAvg.set(k2, t); }
  const usedMarginChans = new Set();
  // 행사차수: 채널별 기간 목록
  const promo = new Map(), badPromo = [];
  for (const r of (st.promo ? st.promo.rows : [])){
    const y = num(r[mi('년')]), mo = num(r[mi('월')]);
    const s = promoDate(r[mi('행사시작일')], y, mo), e = promoDate(r[mi('행사종료일')], y, mo);
    const label = text(r[mi('차수(2)')]) || (mo && text(r[mi('차수')]) ? `${mo}월${text(r[mi('차수')])}` : text(r[mi('차수')]));
    if (!s || !e){ badPromo.push(r); continue; }
    const k = chanKey(r[mi('채널')]);
    if (!promo.has(k)) promo.set(k, []);
    promo.get(k).push({s, e: e < s ? s : e, label});
  }
  // 88코드 1개에 제품코드 여러 개(공장별 코드 등): 전환수량·분류가 같으면 정상, 다르면 점검
  const dupOk = new Map();
  for (const [k, d] of dup){
    const sig = x => { const c = prod.get(prodKey(x.prod)); return [num(x.conv), c ? [c.c1, c.c2, c.c3].map(text).join('|') : '?' + prodKey(x.prod)].join('#'); };
    if (new Set(d.list.map(sig)).size === 1){ dupOk.set(k, d); dup.delete(k); }
  }
  for (const l of promo.values()) l.sort((a, b) => a.s < b.s ? -1 : 1);
  const findRound = (ch, d) => { const l = promo.get(chanKey(ch)); if (!l) return null; for (const x of l) if (x.s <= d && d <= x.e) return x.label; return ''; };

  const rows = [], tmpMargin = new Map(), noMargin = new Map(), noMap = new Map(), blankConv = new Map(), noProd = new Map(), blankCat = new Map(), noPromo = new Map(), noPromoChan = new Map();
  const add = (m, k, init, q, a, d) => { const o = m.get(k) || {...init, rows: 0, q: 0, a: 0, d1: d, d2: d}; o.rows++; o.q += q || 0; o.a += a || 0; if (d < o.d1) o.d1 = d; if (d > o.d2) o.d2 = d; m.set(k, o); };
  let tot = 0, okMap = 0, okCat = 0, okPromo = 0, exclRows = 0, exclAmt = 0;
  for (const r of (st.pos ? st.pos.rows : [])){
    const ch = r[pi('채널')], d = r[pi('날짜')], ean = r[pi('88코드')];
    const q = num(r[pi('판매수량')]), a = num(r[pi('판매금액')]);
    const b = base.get(chanKey(ch) + '|' + codeKey(ean));
    if (b && b.excl){ exclRows++; exclAmt += a || 0; continue; }
    tot += a || 0;
    let c = null, conv = null;
    if (!b) add(noMap, chanKey(ch) + '|' + codeKey(ean), {chan: ch, ean, name: r[pi('제품명')]}, q, a, d);
    else {
      okMap += a || 0;
      conv = num(b.conv);
      if (!conv || !b.prod) add(blankConv, chanKey(ch) + '|' + codeKey(ean), {chan: ch, ean, name: r[pi('제품명')], prod: b.prod, conv: b.conv}, q, a, d);
      if (b.prod){
        c = prod.get(prodKey(b.prod));
        if (!c) add(noProd, prodKey(b.prod) + '|' + chanKey(ch) + '|' + codeKey(ean), {prod: b.prod, name: b.name, chan: ch, ean, posName: r[pi('제품명')]}, q, a, d);
        else if (!text(c.c1) || !text(c.c2) || !text(c.c3)) add(blankCat, prodKey(b.prod), {prod: b.prod, name: c.name, c1: c.c1, c2: c.c2, c3: c.c3}, q, a, d);
        else okCat += a || 0;
      }
    }
    const round = findRound(ch, d);
    if (round === null) add(noPromoChan, chanKey(ch), {chan: ch}, q, a, d);
    else if (!round) add(noPromo, chanKey(ch) + '|' + d, {chan: ch, date: d}, q, a, d);
    else okPromo += a || 0;
    const asp = q ? Math.round(a / q * 100) / 100 : '';
    // 환산 판매금액: 매익률 채널은 판매금액 × 과세(1.1)/면세(1) ÷ (1 − 매익률), 나머지는 판매금액 그대로
    let amt2 = a == null ? '' : a;
    const ck = chanCore(ch);
    if (marginChans.has(ck)){
      usedMarginChans.add(ck);
      let g = margin.get(ck + '|' + codeKey(ean)) || (b && b.prod ? margin.get(ck + '|P' + prodKey(b.prod)) : null);
      const part = partChans.has(ck);
      // 올린 품목만 환산하는 채널: 표에 없는 품목은 판매금액 그대로
      if (part && !g){ /* amt2 = 판매금액 */ }
      else {
      // 매익률이 없으면 같은 채널 · 같은 소CAT 품목들의 평균 매익률을 임시로 사용
      if (!part && (!g || g.m == null) && c && text(c.c2)){
        const av = catAvg.get(ck + '|' + norm(c.c2)) || catAvg.get(ck + '|#' + catCode(c.c2));
        if (av && av.n){ g = {m: av.sum / av.n, tmp: true}; add(tmpMargin, ck + '|' + codeKey(ean), {chan: ch, ean, name: r[pi('제품명')], prod: b ? b.prod : '', cat: c.c2, m: g.m, n: av.n}, q, a, d); }
      }
      const tax = c ? c.tax : null;
      if (g && g.m != null && g.m < 1 && tax && a != null) amt2 = Math.round(a * tax / (1 - g.m) * 100) / 100;
      else {
        amt2 = '';
        const why = !g ? '매익률 표에 없음' : g.m == null || g.m >= 1 ? '매익률 값 확인' : !c ? '제품기준에 없어 과세 · 면세 모름' : '과세면세 빈칸';
        add(noMargin, ck + '|' + codeKey(ean), {chan: ch, ean, name: r[pi('제품명')], prod: b ? b.prod : '', why}, q, a, d);
      }
      }
    }
    const asp2 = q && amt2 !== '' ? Math.round(amt2 / q * 100) / 100 : '';
    rows.push([r[pi('팀')], ch, d, round || '', ean, r[pi('제품명')], q == null ? '' : q, a == null ? '' : a, asp,
      c ? c.c1 : '', c ? c.c2 : '', c ? c.c3 : '', asp2, q != null && conv ? q * conv : '', amt2]);
  }
  return {heads: OUT_HEADS, rows, tot, okMap, okCat, okPromo, exclRows, exclAmt, issues: {noMap, blankConv, noProd, blankCat, noPromo, noPromoChan, dup, dupOk, badPromo, noMargin, tmpMargin, unusedMarginChans: [...marginChans].filter(([k]) => !usedMarginChans.has(k)).map(([, v]) => v)}};
}
