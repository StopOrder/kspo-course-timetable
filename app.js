/* 내 시간표로 고르는 강좌 — 서버 없이 브라우저 안에서만 계산한다. */
(function () {
  'use strict';
  var K = window.KSPO, C = K.courses, M = K.meta;
  var DAYS = ['월', '화', '수', '목', '금', '토', '일'];
  var CN = M.centers.map(function (c) { return c.name; });
  var Y = +M.month.slice(0, 4), MO = +M.month.slice(5, 7);
  var NDAYS = new Date(Y, MO, 0).getDate();
  // 수업이 없는 날 (기관 누리집 공지·FAQ, 2026-11-30 조회)
  //  12-13 둘째 일요일 정기휴관(세 센터 공통), 12-25 성탄절 강습 없음
  var NOCLASS = { 13: '정기휴관', 25: '성탄절' };
  // 기관 누리집 「실시간등록현황」 주소 (센터 순서: 수영장·일산·분당)
  var STATUS = [
    'https://www.ksponco.or.kr/spm/reservationStatus/waitList.do?scId=6',
    'https://www.ksponco.or.kr/spm/reservationStatus/waitList.do?scId=5',
    'https://www.ksponco.or.kr/spm/reservationStatus/waitList.do?scId=3'
  ];
  var WHO = {
    all: { label: '전체', tg: null },
    m: { label: '성인 남성', tg: ['성인남여', '성인남여및청소년'] },
    f: { label: '성인 여성', tg: ['성인남여', '성인여성', '성인남여및청소년'] },
    teen: { label: '청소년', tg: ['청소년', '성인남여및청소년'] },
    kid: { label: '어린이(초등)', tg: ['어린이'], kid: 1 },
    baby: { label: '유아', tg: ['유아'] }
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function hm(v) { return ('0' + Math.floor(v / 60)).slice(-2) + ':' + ('0' + v % 60).slice(-2); }
  function won(v) { return Math.round(v).toLocaleString('ko-KR') + '원'; }
  function mins(s) { if (!s) return null; var p = s.split(':'); return +p[0] * 60 + +p[1]; }
  function dow(d) { return (new Date(Y, MO - 1, d).getDay() + 6) % 7; }   // 월=0
  function daysTxt(a) { return a.map(function (i) { return DAYS[i]; }).join(''); }
  function opts(sel, list, keep) {
    var cur = keep ? sel.value : null;
    sel.innerHTML = list.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('');
    if (cur != null && list.some(function (o) { return String(o[0]) === cur; })) sel.value = cur;
  }
  function centerOpts(all) {
    var l = CN.map(function (n, i) { return [i, n]; });
    return all ? [['all', '세 센터 전체']].concat(l) : l;
  }
  function sportsOf(list) {
    var m = {};
    list.forEach(function (c) { m[c.sp] = (m[c.sp] || 0) + 1; });
    return Object.keys(m).sort(function (a, b) { return m[b] - m[a]; }).map(function (s) { return [s, s + ' (' + m[s] + ')']; });
  }
  function inCenter(v) { return function (c) { return v === 'all' || c.c === +v; }; }

  /* 그 달에 그 반이 열리는 날짜들 */
  function lessonDates(c, skip) {
    var out = [];
    for (var d = 1; d <= NDAYS; d++) {
      var w = dow(d);
      if (c.d.indexOf(w) < 0) continue;
      if (c.wk && c.wk.indexOf(Math.ceil(d / 7)) < 0) continue;
      if (skip && NOCLASS[d]) continue;
      out.push(d);
    }
    return out;
  }
  function badges(c) {
    var b = [];
    if (c.b === 'name') b.push('<span class="badge w" title="요일 칸: ' + daysTxt(c.cd) + '">강습 요일은 강좌명 기준</span>');
    if (c.b === 'week') b.push('<span class="badge w">' + c.wk.join('·') + '째 주만</span>');
    if (c.free) b.push('<span class="badge">자유이용형</span>');
    if (c.od.length) b.push('<span class="badge" title="요일 칸에 괄호로 적힌 요일. 횟수 계산에서 뺐습니다.">(' + daysTxt(c.od) + ') 제외</span>');
    if (c.new) b.push('<span class="badge g">신설 표기</span>');
    if (c.reonly) b.push('<span class="badge w">재등록만 표기</span>');
    if (c.closed) b.push('<span class="badge w">폐강 표기</span>');
    return b.join('');
  }
  function courseCell(c) {
    return '<div class="nm">' + esc(c.nm) + '</div><div class="meta">' + esc(CN[c.c]) + ' · ' + esc(c.sp) + ' · ' + esc(c.tg) + ' · 정원 ' + c.cap + '명</div>' + badges(c);
  }

  /* ───────── ① 갈 수 있는 횟수 ───────── */
  var weekState = DAYS.map(function (_, i) { return i < 5 ? { on: true, f: '19:00', t: '22:00' } : { on: true, f: '09:00', t: '18:00' }; });
  var shiftWin = { '주': ['18:30', '22:00'], '야': ['10:00', '16:00'], '비': ['13:00', '22:00'], '휴': ['06:00', '22:00'] };

  function drawWeek() {
    $('a-week').innerHTML = '<div class="dayrow">' + weekState.map(function (s, i) {
      return '<div class="daycell' + (s.on ? '' : ' off') + '"><b><input type="checkbox" data-i="' + i + '" data-k="on"' + (s.on ? ' checked' : '') + '>' + DAYS[i] + '요일</b>' +
        '<input type="time" aria-label="' + DAYS[i] + '요일 가능 시작" data-i="' + i + '" data-k="f" value="' + s.f + '">' +
        '<input type="time" aria-label="' + DAYS[i] + '요일 가능 끝" data-i="' + i + '" data-k="t" value="' + s.t + '"></div>';
    }).join('') + '</div>';
  }
  function tokens() { return $('a-pattern').value.split(/[,\s·]+/).filter(Boolean); }
  function drawShift() {
    var seen = {}, html = '';
    tokens().forEach(function (t) {
      if (seen[t]) return; seen[t] = 1;
      if (!shiftWin[t]) shiftWin[t] = ['', ''];
      html += '<div class="shiftrow"><span class="tok">' + esc(t) + '</span> 인 날 갈 수 있는 시간 ' +
        '<input type="time" data-tok="' + esc(t) + '" data-k="0" value="' + shiftWin[t][0] + '"> 부터 ' +
        '<input type="time" data-tok="' + esc(t) + '" data-k="1" value="' + shiftWin[t][1] + '"> 까지</div>';
    });
    $('a-shiftwin').innerHTML = html;
  }
  function mode() { return document.querySelector('input[name="a-mode"]:checked').value; }
  /* 날짜 d에 갈 수 있는 시간대 [시작, 끝, 표시] 또는 null */
  function windowOf(d) {
    if (mode() === 'week') {
      var s = weekState[dow(d)];
      if (!s.on || !s.f || !s.t) return null;
      return [mins(s.f), mins(s.t), ''];
    }
    var tk = tokens(); if (!tk.length) return null;
    var st = $('a-pstart').value.split('-');
    var diff = Math.round((new Date(Y, MO - 1, d) - new Date(+st[0], +st[1] - 1, +st[2])) / 864e5);
    var t = tk[((diff % tk.length) + tk.length) % tk.length], w = shiftWin[t];
    if (!w || !w[0] || !w[1]) return [null, null, t];
    return [mins(w[0]), mins(w[1]), t];
  }
  function canGo(c, w) {
    if (!w || w[0] == null) return false;
    if (c.free) return Math.min(w[1], c.e) - Math.max(w[0], c.s) >= 60;   // 자유이용형: 60분 이상 겹치면
    return w[0] <= c.s && c.e <= w[1];
  }
  function runA() {
    var skip = $('a-hol').checked, hide = $('a-hide').checked;
    var who = WHO[$('a-who').value], cen = $('a-center').value, sp = $('a-sport').value;
    var wins = [];
    for (var d = 1; d <= NDAYS; d++) wins[d] = windowOf(d);
    // 달력 띠
    var cal = '';
    for (d = 1; d <= NDAYS; d++) {
      var w = wins[d], on = w && w[0] != null, hol = skip && NOCLASS[d];
      cal += '<div class="d' + (hol ? ' hol' : on ? ' on' : '') + (dow(d) > 4 ? ' we' : '') + '" title="' + (hol ? NOCLASS[d] : on ? hm(w[0]) + '~' + hm(w[1]) : '못 가는 날') + '"><b>' + d + '</b>' +
        DAYS[dow(d)] + (w && w[2] ? '<br>' + esc(w[2]) : '') + '</div>';
    }
    $('a-cal').innerHTML = cal;
    var pool = C.filter(inCenter(cen)).filter(function (c) {
      return (!who.tg || who.tg.indexOf(c.tg) >= 0 || (who.kid && c.kid && c.tg !== '유아')) && (sp === 'all' || c.sp === sp);
    });
    var nofree = $('a-free').checked, freeHidden = 0;
    var fixed = pool.filter(function (c) { return c.fix; }).length;
    var hidden = 0, rows = [];
    pool.forEach(function (c) {
      if (c.fix) return;
      if (hide && (c.closed || c.reonly)) { hidden++; return; }
      if (nofree && c.free) { freeHidden++; return; }
      var all = lessonDates(c, skip), go = all.filter(function (d) { return canGo(c, wins[d]); });
      if (!all.length) return;
      rows.push({ c: c, N: all.length, n: go.length, go: go, nominal: c.fee / all.length, real: go.length ? c.fee / go.length : Infinity });
    });
    var ok = rows.filter(function (r) { return r.n > 0; });
    var sort = $('a-sort').value;
    ok.sort(function (a, b) {
      if (sort === 'n') return b.n - a.n || a.real - b.real;
      if (sort === 'rate') return b.n / b.N - a.n / a.N || a.real - b.real;
      return a.real - b.real || b.n - a.n;
    });
    var full = ok.filter(function (r) { return r.n === r.N; }).length;
    var best = ok.slice().sort(function (a, b) { return a.real - b.real; })[0];
    $('a-sum').innerHTML =
      card('조건에 든 반', rows.length + '개', '대상·센터·종목 기준') +
      card('한 번이라도 갈 수 있는 반', ok.length + '개', '그중 수업일 전부 가능 ' + full + '개') +
      card('한 번도 못 가는 반', (rows.length - ok.length) + '개', '내 시간과 겹치지 않음') +
      card('회당 실제 비용 최저', best ? won(best.real) : '–', best ? esc(best.c.nm) : '');
    var SHOW = 60;
    $('a-table').innerHTML = '<thead><tr><th>반</th><th>요일·시간</th><th class="num">월 수강료</th><th class="num">수업일</th><th>갈 수 있는 날</th><th class="num">다 갈 때 회당</th><th class="num">회당 실제 비용</th></tr></thead><tbody>' +
      (ok.length ? ok.slice(0, SHOW).map(function (r) {
        var c = r.c;
        return '<tr><td>' + courseCell(c) + '</td><td>' + daysTxt(c.d) + '<br>' + hm(c.s) + '~' + hm(c.e) + '</td><td class="num">' + won(c.fee) + '</td><td class="num">' + r.N + '일</td>' +
          '<td><span class="bar"><i style="width:' + Math.round(r.n / r.N * 100) + '%"></i></span><b>' + r.n + '</b> / ' + r.N + '일<div class="dates">' + r.go.join(', ') + '일</div></td>' +
          '<td class="num">' + won(r.nominal) + '</td><td class="num strong">' + won(r.real) + '</td></tr>';
      }).join('') : '<tr><td colspan="7"><div class="empty">입력한 시간에 갈 수 있는 반이 없습니다. 시간대를 넓혀 보세요.</div></td></tr>') + '</tbody>';
    $('a-note').innerHTML = (ok.length > SHOW ? '회당 실제 비용 기준 위에서 ' + SHOW + '개만 보여 줍니다(전체 ' + ok.length + '개). ' : '') +
      '수업일은 ' + M.month.replace('-', '년 ') + '월 달력에서 강습 요일을 센 것입니다' + (skip ? '(13일 둘째 일요일 정기휴관, 25일 성탄절 제외 — 기관 누리집 공지·FAQ 기준)' : '(휴관일·공휴일 미반영)') + '. ' +
      '올림픽수영장 파일의 요일 칸에 괄호로 적힌 (토)는 횟수에서 뺐습니다. 강좌명에 「N회」가 적힌 횟수제 ' + fixed + '개는 요일을 알 수 없어 계산에서 뺐습니다' + (hidden ? ', 폐강·재등록만 표기 ' + hidden + '개는 숨겼습니다' : '') + (freeHidden ? ', 자유이용형 ' + freeHidden + '개는 숨겼습니다' : '') + '. 자유이용형은 내 시간과 60분 이상 겹치는 날을 갈 수 있는 날로 셉니다. 실제 휴강 일정은 센터 공지를 따릅니다.';
  }
  function card(k, v, s) { return '<div class="card"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + (s || '') + '</div></div>'; }

  /* ───────── ② 가족 동시 수강 ───────── */
  var KIDTG = ['어린이', '청소년', '유아'];
  function fillF() {
    var cen = +$('f-center').value, list = C.filter(function (c) { return c.c === cen && !c.fix && !c.closed; });
    var tgs = KIDTG.filter(function (t) { return list.some(function (c) { return c.tg === t; }); });
    opts($('f-ctg'), [['any', '아이가 들을 수 있는 반 전체']].concat(tgs.map(function (t) { return [t, '대상 값: ' + t]; })).concat([['name', '강좌명에 초등·어린이·출생연도']]), true);
    var kids = list.filter(isKid($('f-ctg').value));
    opts($('f-csp'), [['all', '전체']].concat(sportsOf(kids)), true);
    var ad = list.filter(function (c) { return WHO[$('f-who').value].tg.indexOf(c.tg) >= 0; });
    opts($('f-asp'), [['all', '전체']].concat(sportsOf(ad)), true);
  }
  function isKid(v) {
    return function (c) {
      if (v === 'name') return !!c.kid;
      if (v === 'any') return KIDTG.indexOf(c.tg) >= 0 || !!c.kid;
      return c.tg === v;
    };
  }
  function runF() {
    var cen = +$('f-center').value, gap = +$('f-gap').value, who = WHO[$('f-who').value];
    var list = C.filter(function (c) { return c.c === cen && !c.fix && !c.closed; });
    var withFree = $('f-free').checked;
    var kids = list.filter(isKid($('f-ctg').value)).filter(function (c) { return ($('f-csp').value === 'all' || c.sp === $('f-csp').value) && !c.free; });
    var adults = list.filter(function (c) { return who.tg.indexOf(c.tg) >= 0 && ($('f-asp').value === 'all' || c.sp === $('f-asp').value) && (withFree || !c.free); });
    var matched = 0, pairs = 0, html = '';
    kids.sort(function (a, b) { return a.s - b.s || a.nm.localeCompare(b.nm, 'ko'); }).forEach(function (k) {
      var ms = [];
      adults.forEach(function (a) {
        if (a === k) return;
        var common = a.d.filter(function (d) { return k.d.indexOf(d) >= 0; });
        if (!common.length) return;
        var fit = a.free ? (Math.min(a.e, k.e) - Math.max(a.s, k.s) >= Math.min(50, k.e - k.s))   // 자유이용형은 아이 수업 시간을 덮으면
          : (a.s >= k.s - gap && a.e <= k.e + gap);
        if (fit) ms.push({ a: a, common: common });
      });
      if (!ms.length) return;
      matched++; pairs += ms.length;
      ms.sort(function (x, y) { return y.common.length - x.common.length || x.a.fee - y.a.fee; });
      html += '<div class="pair"><h4>' + esc(k.nm) + '</h4><div class="meta">아이 반 · ' + esc(k.sp) + ' · ' + esc(k.tg) + ' · ' + daysTxt(k.d) + ' ' + hm(k.s) + '~' + hm(k.e) + ' · ' + won(k.fee) + '</div><ul>' +
        ms.slice(0, 6).map(function (m) {
          var a = m.a;
          return '<li><span class="t">' + hm(a.s) + '~' + hm(a.e) + '</span><span><b>' + esc(a.nm) + '</b> <span class="meta">' + esc(a.sp) + ' · ' + esc(a.tg) + '</span>' + (a.free ? ' <span class="badge">자유이용형</span>' : '') + '</span>' +
            '<span class="r">같이 가는 요일 ' + daysTxt(m.common) + ' · 둘 합쳐 월 ' + won(k.fee + a.fee) + '</span></li>';
        }).join('') + (ms.length > 6 ? '<li><span class="meta">외 ' + (ms.length - 6) + '개 반</span></li>' : '') + '</ul></div>';
    });
    $('f-sum').innerHTML = card('아이 반', kids.length + '개', esc(CN[cen]) + ' · ' + esc($('f-ctg').selectedOptions[0].textContent)) +
      card('보호자 반과 시간이 맞는 아이 반', matched + '개', kids.length ? '아이 반의 ' + Math.round(matched / kids.length * 100) + '%' : '') +
      card('맞는 조합', pairs + '쌍', '보호자: ' + who.label);
    $('f-list').innerHTML = html || '<div class="empty"><b>없음</b> — 이 센터의 ' + M.month.slice(5) + '월 편성에는 조건에 맞는 조합이 없습니다. 시차 허용을 넓히거나 다른 센터를 골라 보세요.</div>';
  }

  /* ───────── ③ 처음 시작하는 반 ───────── */
  function runB() {
    var cen = $('b-center').value, low = $('b-low').checked;
    var base = C.filter(inCenter(cen)).filter(function (c) { return (c.beg || (low && c.lv === '초급')) && !c.closed && !c.fix; });
    opts($('b-sport'), [['all', '전체']].concat(sportsOf(base)), true);
    var sp = $('b-sport').value;
    var list = base.filter(function (c) { return sp === 'all' || c.sp === sp; })
      .sort(function (a, b) { return a.c - b.c || a.sp.localeCompare(b.sp, 'ko') || a.s - b.s; });
    var every = list.filter(function (c) { return c.h.indexOf('0') < 0; }).length;
    $('b-sum').innerHTML = card('처음 시작하는 반', list.length + '개', M.month.slice(5) + '월 편성 · 강좌명 낱말 기준') +
      card('올해 열두 달 내내 파일에 있던 반', every + '개', '1~12월 모두 표시된 반') +
      card('정원 합계', list.reduce(function (s, c) { return s + c.cap; }, 0).toLocaleString('ko-KR') + '명', '모집 정원이며 접수 인원이 아닙니다');
    $('b-table').innerHTML = '<thead><tr><th>반</th><th>요일·시간</th><th class="num">정원</th><th class="num">월 수강료</th><th>올해 1~12월</th><th>다음 걸음</th></tr></thead><tbody>' +
      (list.length ? list.map(function (c) {
        var n = c.h.split('1').length - 1;
        var intro = K.intro[c.sp] ? K.intro[c.sp][0] : null;
        return '<tr><td>' + courseCell(c) + (c.beg ? '<span class="badge g">' + esc(c.beg) + '</span>' : '<span class="badge">초급</span>') +
          (intro ? '<div class="meta" style="margin-top:4px">' + esc(intro.text.slice(0, 70)) + '…</div>' : '') + '</td>' +
          '<td>' + daysTxt(c.d) + '<br>' + hm(c.s) + '~' + hm(c.e) + '</td><td class="num">' + c.cap + '명</td><td class="num">' + won(c.fee) + '</td>' +
          '<td><span class="strip">' + c.h.split('').map(function (v, i) { return '<i class="' + (v === '1' ? 'on' : '') + '">' + (i + 1) + '</i>'; }).join('') + '</span><div class="meta">' + n + ' / 12달</div></td>' +
          '<td><a class="btn sm" target="_blank" rel="noopener" href="' + STATUS[c.c] + '">기관 「실시간등록현황」에서 확인</a></td></tr>';
      }).join('') : '<tr><td colspan="6"><div class="empty"><b>없음</b> — 이 조건의 ' + M.month.slice(5) + '월 파일에는 강좌명에 기초·입문·신규·초보가 든 반이 없습니다.' + (low ? '' : ' 「초급」 반도 함께 보기를 켜 보세요.') + '</div></td></tr>') + '</tbody>';
    $('b-note').textContent = '열두 칸은 그 달 파일에 같은 강좌번호 또는 같은 이름·시간의 반이 있었는지를 뜻합니다. 파일 자체에 행이 적은 달(일산 2026-09, 분당 2026-08)은 비어 보일 수 있습니다. 신규 접수 시작일은 센터마다 다르므로(기관 누리집 회원등록안내) 접수 전에 후보를 정해 두고 접수 화면에서 확인하세요.';
  }

  /* ───────── ④ 편성 격자 ───────── */
  var gSel = null;
  function gridOf(cen, tg, sp) {
    var g = {}, list = C.filter(function (c) { return c.c === cen && !c.fix && !c.closed && (tg === 'all' || c.tg === tg) && (sp === 'all' || c.sp === sp); });
    list.forEach(function (c) {
      var h = Math.floor(c.s / 60);
      c.d.forEach(function (d) { var k = h + '-' + d; (g[k] = g[k] || []).push(c); });
    });
    return { g: g, n: list.length };
  }
  function shade(v, max) {
    if (!v) return ['var(--h0)', ''];
    var r = v / max, i = r > .8 ? 5 : r > .55 ? 4 : r > .35 ? 3 : r > .15 ? 2 : 1;
    return ['var(--h' + i + ')', i >= 4 ? '#fff' : 'var(--ink)'];
  }
  function runG() {
    var a = +$('g-center').value, bv = $('g-other').value, b = bv === 'none' ? null : +bv;
    if (b === a) b = null;
    var both = C.filter(function (c) { return c.c === a || c.c === b; });
    var tgs = {}; both.forEach(function (c) { tgs[c.tg] = 1; });
    opts($('g-tg'), [['all', '전체 대상']].concat(Object.keys(tgs).sort().map(function (t) { return [t, t]; })), true);
    opts($('g-sp'), [['all', '전체 종목']].concat(sportsOf(both)), true);
    var tg = $('g-tg').value, sp = $('g-sp').value;
    var A = gridOf(a, tg, sp), B = b == null ? null : gridOf(b, tg, sp);
    var max = 1, hours = [];
    [A, B].forEach(function (G) { if (G) Object.keys(G.g).forEach(function (k) { max = Math.max(max, G.g[k].length); }); });
    for (var h = 6; h <= 21; h++) hours.push(h);
    function onlyCount(X, O) { var n = 0; hours.forEach(function (h) { for (var d = 0; d < 7; d++) { var k = h + '-' + d; if (X.g[k] && !O.g[k]) n++; } }); return n; }
    function draw(G, O, cen, side) {
      var t = '<div class="heat"><h4>' + esc(CN[cen]) + ' <span class="meta">' + G.n + '개 반</span></h4><table><thead><tr><th></th>' + DAYS.map(function (d) { return '<th>' + d + '</th>'; }).join('') + '</tr></thead><tbody>';
      hours.forEach(function (h) {
        t += '<tr><th>' + ('0' + h).slice(-2) + '시</th>';
        for (var d = 0; d < 7; d++) {
          var k = h + '-' + d, v = (G.g[k] || []).length, s = shade(v, max);
          var only = O && v && !O.g[k];
          t += '<td class="' + (v ? '' : 'z') + (only ? ' only' : '') + (gSel === side + k ? ' sel' : '') + '" data-side="' + side + '" data-k="' + k + '" style="background:' + s[0] + ';color:' + s[1] + '">' + (v || '·') + '</td>';
        }
        t += '</tr>';
      });
      return t + '</tbody></table><div class="legend">칸 = 그 시각에 시작하는 반 수 <span style="background:var(--h1)"></span>적음 <span style="background:var(--h5)"></span>많음' + (O ? ' <span style="border:2px solid #d9480f;background:#fff"></span>이 센터에만 있음' : '') + '</div></div>';
    }
    var empty = 0; hours.forEach(function (h) { for (var d = 0; d < 7; d++) if (!A.g[h + '-' + d]) empty++; });
    $('g-sum').innerHTML = card(esc(CN[a]) + ' 반 수', A.n + '개', '조건: ' + esc(tg === 'all' ? '전체 대상' : tg) + ' · ' + esc(sp === 'all' ? '전체 종목' : sp)) +
      card('반이 하나도 없는 칸', empty + ' / ' + hours.length * 7 + '칸', '06~21시 × 7요일') +
      (B ? card(esc(CN[a]) + '에만 있는 칸', onlyCount(A, B) + '칸', esc(CN[b]) + '에는 없음') + card(esc(CN[b]) + '에만 있는 칸', onlyCount(B, A) + '칸', esc(CN[a]) + '에는 없음') : '');
    $('g-heat').innerHTML = draw(A, B, a, 'A') + (B ? draw(B, A, b, 'B') : '');
    var det = '';
    if (gSel) {
      var G = gSel[0] === 'A' ? A : B, k = gSel.slice(1), l = G && G.g[k];
      if (l) {
        var p = k.split('-');
        det = '<h3>' + esc(CN[gSel[0] === 'A' ? a : b]) + ' · ' + DAYS[+p[1]] + '요일 ' + p[0] + '시에 시작하는 반 ' + l.length + '개</h3><div class="tablewrap"><table class="grid"><tbody>' +
          l.map(function (c) { return '<tr><td>' + courseCell(c) + '</td><td>' + daysTxt(c.d) + ' ' + hm(c.s) + '~' + hm(c.e) + '</td><td class="num">' + won(c.fee) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      }
    }
    $('g-detail').innerHTML = det || '<p class="note">칸을 누르면 그 칸의 반 목록이 아래에 나옵니다.</p>';
  }

  /* ───────── ⑤ 데이터 한 벌 ───────── */
  function drawD() {
    $('d-files').innerHTML = '<thead><tr><th>센터</th><th>포털 파일</th><th class="num">파일 전체 행</th><th>파일에 든 기간</th><th class="num">' + M.month + ' 개설 반</th><th>요일 판정 근거</th><th>표기로 가려낸 것</th></tr></thead><tbody>' +
      M.centers.map(function (c) {
        var f = c.flags;
        return '<tr><td><b>' + esc(c.name) + '</b></td><td>' + esc(c.dataset) + '<div class="meta">data.go.kr/data/' + c.file + ' · 내려받은 날 ' + c.downloaded + '</div></td><td class="num">' + c.rows.toLocaleString('ko-KR') + '</td><td>' + c.first.slice(0, 7) + ' ~ ' + c.last.slice(0, 7) + '</td><td class="num"><b>' + c.month_rows + '</b></td>' +
          '<td>요일 칸 ' + (f.basis_col || 0) + ' · 강좌명 ' + (f.basis_name || 0) + ' · 몇째 주 ' + (f.basis_week || 0) + '</td>' +
          '<td>자유이용형 ' + (f.free || 0) + ' · 처음 시작 낱말 ' + (f.beg || 0) + ' · 횟수제 ' + (f.fix || 0) + ' · 재등록만 ' + (f.reonly || 0) + ' · 폐강 ' + (f.closed || 0) + '</td></tr>';
      }).join('') + '</tbody>';
    var cols = [
      ['종목', '강좌코드명', '강좌코드명', '종목'], ['강좌명', '강좌명', '강좌명', '강좌명'],
      ['시작·종료 시각', '시작종료시간 「07:00~07:50」', '시작종료시간 「07:00~07:50」', '시작종료시간 「07:00-07:50」'],
      ['강습 요일', '요일 「월,수,금,(토)」', '요일 「월,수,금」', '요일 「월,수,금」'],
      ['대상', '강습반', '강습반', '강습반'], ['정원', '정원', '정원', '정원'], ['월 수강료', '강좌금액', '강좌금액', '금액'],
      ['기간', '시작종료일자 「시작~종료」 한 칸', '시작종료일자 「시작~종료」 한 칸', '시작일 · 종료일 두 칸'],
      ['반 식별', '강좌번호 + 강좌서브번호', '강좌번호 + 강좌서브번호', '강좌번호 (서브번호 없음)'],
      ['접수 화면 주소', '링크주소', '링크주소', '(칸 없음)']
    ];
    $('d-cols').innerHTML = '<thead><tr><th>한 벌의 칸</th><th>올림픽수영장 (13칸)</th><th>일산 (13칸)</th><th>분당 (12칸)</th></tr></thead><tbody>' +
      cols.map(function (r) { return '<tr><td><b>' + r[0] + '</b></td><td>' + r[1] + '</td><td>' + r[2] + '</td><td>' + r[3] + '</td></tr>'; }).join('') + '</tbody>';
    var il = M.centers[1];
    $('d-rules').innerHTML = [
      '<b>달 판정은 기간의 시작일로 한다.</b> 그 달 반은 시작일이 그 달 1일이고 종료일이 <code>9999-12-31</code>로 열려 있어 한 달 단위로 본다(올해 이력에서 두 달 이상으로 열린 적이 있는 것은 분당 자유이용형 6개뿐이다). 일산 파일의 <code>시작월</code> 칸은 실제 기간과 어긋나(값이 「2026-12-26」이고 여러 해의 12월이 섞임) 쓰지 않는다. 그 칸으로 세면 ' + (il.start_col || 0).toLocaleString('ko-KR') + '행, 기간으로 세면 ' + il.month_rows + '행이다.',
      '<b>시각은 분 단위 숫자로 바꾼다.</b> 「~」와 「-」 두 표기를 모두 읽는다.',
      '<b>요일 칸의 괄호 요일은 강습 요일에서 뺀다.</b> 올림픽수영장은 모든 행에 「(토)」가 붙어 있고 강좌명에는 「월수금」처럼 적혀 있다.',
      '<b>강좌명에 적힌 요일이 요일 칸의 일부이면 강좌명을 따른다.</b> 일산 골프 ' + ((il.flags.basis_name) || 0) + '개 반은 요일 칸이 「월~일」이지만 강좌명은 「화목」·「월수금」이다. 「2.4주 토요일」처럼 몇째 주가 적힌 ' + ((il.flags.basis_week) || 0) + '개 반은 그 주만 센다. 오리발 요일·자유이용 요일은 강습 요일로 읽지 않는다.',
      '<b>대상은 파일 값 그대로 쓴다</b>(성인남여·성인여성·성인남여및청소년·청소년·어린이·유아). 새 분류를 지어내지 않는다.',
      '<b>강좌명 낱말로 가려낸다.</b> 기초·입문·신규·초보·처음 → 처음 시작하는 반 / 자유 또는 3시간 이상 → 자유이용형 / 「N회」 → 횟수제 / 폐강·재등록만 → 표기하고 추천에서 뺀다.',
      '<b>이력은 강좌번호 또는 이름·시간이 같은 반이 그 달 파일에 있는지로 본다.</b> 여러 달짜리 반은 걸친 달을 모두 센다.',
      '<b>종목 소개문</b>은 「스포츠센터 강좌 정보」 파일(' + M.intro.rows + '행)에서 종목 이름이 같은 것을 붙인다(' + M.intro.matched_sports.length + '개 종목).'
    ].map(function (r) { return '<li>' + r + '</li>'; }).join('');
  }

  /* ───────── 공통 ───────── */
  var runners = [runA, function () { fillF(); runF(); }, runB, runG, drawD];
  function show(i) {
    for (var k = 0; k < 5; k++) $('p' + k).hidden = k !== i;
    [].forEach.call(document.querySelectorAll('.tabs button'), function (b) { b.setAttribute('aria-selected', +b.dataset.tab === i ? 'true' : 'false'); });
    runners[i]();
  }
  function init() {
    var total = C.length;
    $('basis').textContent = '데이터 기준: 공공데이터포털에서 ' + M.centers[0].downloaded + '에 내려받은 파일 · ' + M.month.replace('-', '년 ') + '월 개설 ' + total + '개 반 (' + M.centers.map(function (c) { return c.name + ' ' + c.month_rows; }).join(' · ') + ')';
    $('foot-basis').textContent = '내려받은 날 ' + M.centers[0].downloaded + ', 화면 생성일 ' + M.built + '.';
    opts($('a-who'), Object.keys(WHO).map(function (k) { return [k, WHO[k].label]; })); $('a-who').value = 'm';
    opts($('a-center'), centerOpts(true));
    opts($('a-sport'), [['all', '전체']].concat(sportsOf(C)));
    opts($('f-center'), centerOpts(false)); $('f-center').value = '2';
    opts($('b-center'), centerOpts(true));
    opts($('g-center'), centerOpts(false)); $('g-center').value = '1';
    opts($('g-other'), [['none', '비교 안 함']].concat(centerOpts(false))); $('g-other').value = '2';
    drawWeek(); drawShift();

    document.querySelector('.tabs').addEventListener('click', function (e) { if (e.target.dataset.tab) { location.hash = 't=' + e.target.dataset.tab; show(+e.target.dataset.tab); } });
    $('p0').addEventListener('input', function (e) {
      var t = e.target;
      if (t.dataset.i) { var s = weekState[+t.dataset.i]; if (t.dataset.k === 'on') { s.on = t.checked; t.closest('.daycell').classList.toggle('off', !s.on); } else s[t.dataset.k] = t.value; }
      if (t.dataset.tok) shiftWin[t.dataset.tok][+t.dataset.k] = t.value;
      if (t.name === 'a-mode') { $('a-week').hidden = t.value !== 'week'; $('a-shift').hidden = t.value !== 'shift'; }
      if (t.id === 'a-pattern') drawShift();
      if (t.id === 'a-center') { opts($('a-sport'), [['all', '전체']].concat(sportsOf(C.filter(inCenter(t.value)))), true); }
      runA();
    });
    $('p1').addEventListener('input', function () { fillF(); runF(); });
    $('p2').addEventListener('input', runB);
    $('p3').addEventListener('input', function () { gSel = null; runG(); });
    $('g-heat').addEventListener('click', function (e) { var td = e.target.closest('td[data-k]'); if (!td || td.classList.contains('z')) return; gSel = td.dataset.side + td.dataset.k; runG(); });

    // 주소 뒤 #t=탭번호&shift=1 등으로 화면 상태를 지정할 수 있다(시연·캡처용)
    var q = {}; if (location.hash.indexOf('free=1') >= 0) $('f-free').checked = true; location.hash.replace(/^#/, '').split('&').forEach(function (p) { var kv = p.split('='); if (kv[0]) q[kv[0]] = decodeURIComponent(kv[1] || ''); });
    if (q.shift) { document.querySelector('input[name="a-mode"][value="shift"]').checked = true; $('a-week').hidden = true; $('a-shift').hidden = false; }
    if (q.center) { ['a-center', 'f-center', 'b-center', 'g-center'].forEach(function (id) { $(id).value = q.center; }); opts($('a-sport'), [['all', '전체']].concat(sportsOf(C.filter(inCenter($('a-center').value)))), true); }
    if (q.sport) $('a-sport').value = q.sport;
    if (q.who) $('a-who').value = q.who;
    if (q.cell) gSel = q.cell;
    if (q.bare) document.body.classList.add('bare');
    show(Math.min(4, Math.max(0, +(q.t || 0))));
  }
  init();
})();
