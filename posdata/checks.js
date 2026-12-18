'use strict';
// 기준정보 점검 목록 (POS DATA 정리 페이지 안에 표시)
function el(tag, content, cls){ const e = document.createElement(tag); if (content != null) e.textContent = content; if (cls) e.className = cls; return e; }
const pctOf = (a, b) => b ? (a / b * 100).toFixed(1) + '%' : '-';
const period = o => o.d1 === o.d2 ? o.d1 : `${o.d1} ~ ${o.d2}`;
const SUM = ['행 수', '판매수량', '판매금액', '기간'], sumCells = o => [o.rows, o.q, o.a, period(o)];
// 같은 채널에서 이어진 날짜는 한 줄로 묶기
function dateRuns(m){
  const by = new Map();
  for (const o of m.values()){ const k = chanKey(o.chan); if (!by.has(k)) by.set(k, []); by.get(k).push(o); }
  const out = [];
  for (const l of by.values()){
    l.sort((a, b) => a.date < b.date ? -1 : 1);
    let cur = null;
    for (const o of l){
      const next = cur && new Date(new Date(cur.d2 + 'T00:00:00Z').getTime() + 864e5).toISOString().slice(0, 10);
      if (cur && o.date === next){ cur.d2 = o.date; cur.rows += o.rows; cur.q += o.q; cur.a += o.a; }
      else { cur = {chan: o.chan, d1: o.date, d2: o.date, rows: o.rows, q: o.q, a: o.a}; out.push(cur); }
    }
  }
  return out;
}
function section(box0, title, desc, heads, rows, numCols, count){
  const card = el('div', null, 'card'), h = el('h2', title);
  h.append(el('span', rows.length ? `${fmt(count == null ? rows.length : count)}건` : '없음 ✔', 'badge ' + (rows.length ? 'warn' : 'ok')));
  card.append(h, el('p', desc, 'need'));
  if (rows.length){
    const copy = el('button', '이 목록 복사', 'sec'), msg = el('span', null, 'sub');
    copy.onclick = async () => {
      const tsv = [heads, ...rows].map(r => r.map(v => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\r\n') + '\r\n';
      window.lastCopy = tsv;
      try { await navigator.clipboard.writeText(tsv); msg.textContent = ` ${fmt(rows.length)}건 복사했어요.`; } catch (e) { msg.textContent = ' 복사하지 못했어요.'; }
    };
    card.append(copy, msg);
    const box = el('div', null, 'tbl'), t = el('table'), hr = el('tr');
    heads.forEach((x, i) => hr.append(el('th', x, numCols.has(i) ? 'n' : '')));
    const th = el('thead'); th.append(hr); const tb = el('tbody');
    for (const r of rows.slice(0, 500)){ const tr = el('tr'); r.forEach((v, i) => tr.append(el('td', numCols.has(i) && typeof v === 'number' ? fmt(Math.round(v)) : v, numCols.has(i) ? 'n' : ''))); tb.append(tr); }
    if (rows.length > 500){ const tr = el('tr'), td = el('td', `… 500건까지 표시 (복사에는 ${fmt(rows.length)}건 모두)`); td.colSpan = heads.length; tr.append(td); tb.append(tr); }
    t.append(th, tb); box.append(t); card.append(box);
  }
  box0.append(card);
}
function renderChecks(o, st, stats, list, note){
  stats.replaceChildren(); list.replaceChildren();
  const I = o.issues, byA = (a, b) => b.a - a.a;
  const stat = (l, v) => { const d = el('div', null, 'stat'); d.append(el('span', l), el('b', v)); return d; };
  stats.append(stat('POS 판매금액 (제외코드 뺌)', fmt(o.tot)), stat('기준정보 연결률', pctOf(o.okMap, o.tot)), stat('분류 연결률', pctOf(o.okCat, o.tot)), stat('행사차수 연결률', pctOf(o.okPromo, o.tot)));
  const missing = [!st.base && '기준정보', !st.prod && '제품기준', !st.promo && '행사차수'].filter(Boolean);
  note.textContent = missing.length ? `아직 안 올린 기준표: ${missing.join(', ')} — 올리기 전에는 해당 항목이 모두 누락으로 나와요.` : '판매금액이 큰 순서로 보여줘요. 목록마다 복사할 수 있어요.';
  const N = s => new Set(s);
  section(list, '1. 기준정보에 없는 88코드', 'POS RAW의 채널 + 88코드가 기준정보(채널 + EAN코드)에 없어요. 기준정보에 추가해 주세요.',
    ['채널', '88코드', 'POS 제품명', ...SUM], [...I.noMap.values()].sort(byA).map(x => [x.chan, x.ean, x.name, ...sumCells(x)]), N([3, 4, 5]));
  section(list, '2. 기준정보 빈칸 (제품코드 · 전환수량)', '기준정보에는 있지만 제품코드나 전환수량이 비었거나 0이에요. 환산수량이 빈칸이 돼요.',
    ['채널', '88코드', 'POS 제품명', '제품코드', '전환수량', ...SUM], [...I.blankConv.values()].sort(byA).map(x => [x.chan, x.ean, x.name, x.prod, x.conv, ...sumCells(x)]), N([5, 6, 7]));
  section(list, '3. 제품기준에 없는 제품코드', '기준정보의 제품코드가 제품기준(제품번호)에 없어요. 대CAT · 소CAT · 세분류가 빈칸이 돼요.',
    ['제품코드', '제품명 (기준정보)', '팔린 채널', '88코드', 'POS 제품명', ...SUM], (() => { const v = [...I.noProd.values()], g = new Map(); v.forEach(x => g.set(x.prod, (g.get(x.prod) || 0) + x.a)); return v.sort((a, b) => g.get(b.prod) - g.get(a.prod) || String(a.prod).localeCompare(String(b.prod)) || b.a - a.a); })().map(x => [x.prod, x.name, x.chan, x.ean, x.posName, ...sumCells(x)]), N([5, 6, 7]));
  section(list, '4. 제품기준 분류 빈칸', '제품기준에 제품번호는 있지만 대cat · 소cat · 세분류 중 빈칸이 있어요.',
    ['제품번호', '제품번호 Name', '대cat', '소cat', '세분류', ...SUM], [...I.blankCat.values()].sort(byA).map(x => [x.prod, x.name, x.c1, x.c2, x.c3, ...sumCells(x)]), N([5, 6, 7]));
  section(list, '5. 행사차수가 없는 채널', '행사차수 기준표에 이 채널이 없어요.',
    ['채널', ...SUM], [...I.noPromoChan.values()].sort(byA).map(x => [x.chan, ...sumCells(x)]), N([1, 2, 3]));
  section(list, '6. 행사차수 기간에 없는 날짜', '채널은 있지만 이 날짜가 어느 차수의 시작일 ~ 종료일에도 들어가지 않아요 (이어진 날짜는 한 줄로 묶음).',
    ['채널', '날짜', '행 수', '판매수량', '판매금액'], dateRuns(I.noPromo).sort(byA).map(x => [x.chan, x.d1 === x.d2 ? x.d1 : `${x.d1} ~ ${x.d2}`, x.rows, x.q, x.a]), N([2, 3, 4]));
  section(list, '7. 기준정보 중복 중 전환수량 · 분류가 다른 경우', `같은 채널 + EAN코드에 제품코드가 여러 개인데 전환수량이나 대CAT · 소CAT · 세분류가 달라요. 정리에는 먼저 나온 줄을 썼어요 (자동으로 지우거나 합치지 않아요). 공장별 코드처럼 전환수량 · 분류가 같은 중복 ${fmt(I.dupOk.size)}건은 정상으로 보고 목록에서 뺐어요.`,
    ['채널', 'EAN코드', '제품코드', '제품명', '전환수량', '사용'], [...I.dup.values()].flatMap(d => d.list.map((x, i) => [d.chan, d.ean, x.prod, x.name, x.conv, i ? '' : '사용 중'])), N([]), I.dup.size);
  section(list, '8. 매익률 채널인데 환산 판매금액을 못 구한 품목', '매익률 표에 있는 채널(판매금액이 납품가 기준)인데 매익률(같은 소CAT 평균도 없음)이나 과세 · 면세를 찾지 못해 환산 판매금액이 빈칸이에요. 매익률은 채널 + 88바코드, 없으면 채널 + 제품코드로 찾아요.',
    ['채널', '88코드', 'POS 제품명', '제품코드', '이유', ...SUM], [...I.noMargin.values()].sort(byA).map(x => [x.chan, x.ean, x.name, x.prod, x.why, ...sumCells(x)]), N([5, 6, 7]));
  section(list, '8-1. 매익률을 임시로 넣은 품목 (같은 채널 · 같은 소CAT 평균)', '매익률 표에 없어서 같은 채널 · 같은 소CAT 품목들의 평균 매익률로 환산했어요. 매익률 표에 실제 값을 넣어 주세요.',
    ['채널', '88코드', 'POS 제품명', '제품코드', '소CAT', '임시 매익률', '평균 낸 품목 수', ...SUM], [...I.tmpMargin.values()].sort(byA).map(x => [x.chan, x.ean, x.name, x.prod, x.cat, (x.m * 100).toFixed(1) + '%', x.n, ...sumCells(x)]), N([7, 8, 9]));
  if (I.unusedMarginChans.length) section(list, '9. POS RAW 채널과 연결 안 된 매익률 채널', '매익률 표의 채널 이름이 POS RAW 채널과 달라요. 4-2. 매익률 칸에서 POS 채널을 골라 연결해 주세요.',
    ['매익률 표 채널'], I.unusedMarginChans.map(x => [x]), N([]));
  if (I.badPromo.length) section(list, '10. 날짜를 읽지 못한 행사차수 줄', '행사시작일 · 행사종료일을 읽지 못했어요 (년 · 월 열과 01/14 같은 날짜가 필요해요).',
    SET.promo.cols, I.badPromo, N([]));
}
