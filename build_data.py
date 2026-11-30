#!/usr/bin/env python3
"""한국체육산업개발 강좌정보 파일 3종을 한 벌로 맞춘다.

입력(공공데이터포털 파일데이터, cp949):
  15101610 올림픽수영장 강좌정보 / 15114776 일산스포츠센터 강좌정보 /
  15118652 분당스포츠센터 강좌정보 / 15147992 스포츠센터 강좌 정보(종목 소개)
출력: poc/data/courses.js (window.KSPO), poc/data/courses.csv, poc/data/build-report.json

사용: python3 poc/build_data.py [원본 폴더=data/raw]
"""
import csv, json, re, sys, os, collections, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'data', 'raw')
OUT = os.path.join(HERE, 'data')
MONTH = '2026-12'                      # 시연 대상 달
HIST = [f'2026-{m:02d}' for m in range(1, 13)]   # 「처음 시작하는 반」 이력 12칸
DAYS = '월화수목금토일'

CENTERS = [
    # 이름, 파일 id, 포털 데이터 이름
    ('올림픽수영장', '15101610', '한국체육산업개발㈜_올림픽수영장 강좌정보'),
    ('일산스포츠센터', '15114776', '한국체육산업개발㈜_일산스포츠센터 강좌정보'),
    ('분당스포츠센터', '15118652', '한국체육산업개발㈜_분당스포츠센터 강좌정보'),
]
INTRO_ID = '15147992'

# 센터마다 다른 칸 이름 → 한 벌의 칸 이름 (맞춤 규칙 1)
COLMAP = {
    '15101610': dict(id='강좌번호', sub='강좌서브번호', sport='강좌코드명', name='강좌명', time='시작종료시간',
                     cap='정원', days='요일', target='강습반', fee='강좌금액', period='시작종료일자', link='링크주소'),
    '15114776': dict(id='강좌번호', sub='강좌서브번호', sport='강좌코드명', name='강좌명', time='시작종료시간',
                     cap='정원', days='요일', target='강습반', fee='강좌금액', period='시작종료일자', link='링크주소'),
    '15118652': dict(id='강좌번호', sub=None, sport='종목', name='강좌명', time='시작종료시간',
                     cap='정원', days='요일', target='강습반', fee='금액', period=('시작일', '종료일'), link=None),
}


def load(fid):
    path = os.path.join(RAW, fid + '.csv')
    with open(path, encoding='cp949', newline='') as f:
        rows = list(csv.DictReader(f))
    mtime = datetime.date.fromtimestamp(os.path.getmtime(path)).isoformat()
    return rows, mtime


def minutes(hhmm):
    h, m = hhmm.split(':')
    return int(h) * 60 + int(m)


def parse_time(s):
    """'07:00~07:50'(수영장·일산) 과 '07:00-07:50'(분당) 을 같은 꼴로."""
    m = re.fullmatch(r'\s*(\d\d:\d\d)\s*[~\-]\s*(\d\d:\d\d)\s*', s)
    if not m:
        return None
    return minutes(m.group(1)), minutes(m.group(2))


def parse_days(s):
    """'월,수,금,(토)' → 강습 요일 [0,2,4], 괄호 요일 [5]."""
    opt = [DAYS.index(ch) for grp in re.findall(r'\(([^)]*)\)', s) for ch in grp if ch in DAYS]
    main = [DAYS.index(ch) for ch in re.sub(r'\([^)]*\)', '', s) if ch in DAYS]
    return sorted(set(main)), sorted(set(opt))


def name_days(name):
    """강좌명에 적힌 강습 요일. 오리발 요일·자유이용 요일·'N주 토요일'은 뺀다."""
    s = re.sub(r'오리발\s*=?\s*[월화수목금토일.,/ ]+', '', name)
    s = re.sub(r'[월화수목금토일.,]*\s*자유(수영|이용)?', '', s)
    s = re.sub(r'\d[\d.,]*주\s*[월화수목금토일]요일', '', s)
    out = set()
    rng = r'([월화수목금토일])\s*[~\-]\s*([월화수목금토일])'
    for a, b in re.findall(rng, s):
        i, j = DAYS.index(a), DAYS.index(b)
        if i < j:
            out |= set(range(i, j + 1))
    s = re.sub(rng, '', s)
    for grp in re.findall(r'(?<![가-힣])([월화수목금토일]{2,})(?![가-힣])', s):
        out |= {DAYS.index(ch) for ch in grp}
    for ch in re.findall(r'[\(\[\s.]([월화수목금토일])[\)\]]', s):
        out.add(DAYS.index(ch))
    return sorted(out)


def week_ordinals(name):
    """'골프 12시(2.4주 토요일)' → ([2,4], 5). 그 달의 몇째 주 무슨 요일만 여는 반."""
    m = re.search(r'(\d(?:[.,]\d)*)주\s*([월화수목금토일])요일', name)
    if not m:
        return None
    return [int(x) for x in re.split(r'[.,]', m.group(1))], DAYS.index(m.group(2))


def norm_name(name):
    s = re.sub(r'^\s*(\([^)]*(신설|재등록만|폐강)[^)]*\)\s*)+', '', name)
    return re.sub(r'\s+', '', s)


BEGIN_WORDS = ['신기초', '왕초보', '처음', '기초', '입문', '신규', '초보']
LEVELS = ['기초', '초급', '중급', '상급', '고급', '연수', '마스터', '교정']


def month_span(start, end):
    """기간이 걸친 달 목록. 종료일이 9999-12-31(열린 기간)이면 시작 달만."""
    a = start[:7]
    if end.startswith('9999') or end[:7] < a:
        return [a]
    out, (y, m) = [], (int(a[:4]), int(a[5:7]))
    while f'{y}-{m:02d}' <= end[:7] and len(out) < 24:
        out.append(f'{y}-{m:02d}')
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    courses, report = [], {'month': MONTH, 'centers': []}
    for ci, (cname, fid, dname) in enumerate(CENTERS):
        rows, mtime = load(fid)
        cm = COLMAP[fid]
        rep = collections.OrderedDict(center=cname, file=fid, dataset=dname, downloaded=mtime, rows=len(rows))
        # 달마다 어떤 강좌번호·강좌명이 있었는지 (이력)
        by_month_id, by_month_nm = collections.defaultdict(set), collections.defaultdict(set)
        norm = []
        for r in rows:
            if isinstance(cm['period'], tuple):
                start, end = r[cm['period'][0]].strip(), r[cm['period'][1]].strip()
            else:
                start, _, end = r[cm['period']].strip().partition('~')
            name = r[cm['name']].strip()
            t = parse_time(r[cm['time']])
            norm.append((r, start, end, name, t))
            for mo in month_span(start, end):
                by_month_id[mo].add(r[cm['id']])
                by_month_nm[mo].add((norm_name(name), r[cm['time']].replace('-', '~')))
        rep['first_start'] = min(n[1] for n in norm if n[1])
        rep['last_start'] = max(n[1] for n in norm if n[1])
        rep['month_rows_by_start_column'] = None
        if '시작월' in rows[0]:
            # 일산은 「시작월」 칸이 실제 기간과 어긋난다. 달 판정에는 쓰지 않고 차이만 기록한다.
            rep['month_rows_by_start_column'] = sum(1 for r in rows if r['시작월'].startswith(MONTH))
        kept = skipped_time = skipped_fee = 0
        flags = collections.Counter()
        for r, start, end, name, t in norm:
            if not start.startswith(MONTH + '-01'):
                continue                      # 맞춤 규칙 2: 달 판정은 기간의 시작일로
            fee = r[cm['fee']].strip()
            if t is None:
                skipped_time += 1
                continue
            if not fee.isdigit() or int(fee) == 0:
                skipped_fee += 1
                continue
            col_days, opt_days = parse_days(r[cm['days']])
            nd = name_days(name)
            wk = week_ordinals(name)
            days, basis = col_days, 'col'
            if wk:
                days, basis = [wk[1]], 'week'          # 몇째 주 무슨 요일
            elif nd and set(nd) < set(col_days):
                days, basis = nd, 'name'               # 강좌명에 적힌 요일이 요일 칸의 일부
            fixed = re.search(r'\((\d+)회\)', name)
            c = dict(
                c=ci, id=r[cm['id']], sub=(r[cm['sub']] if cm['sub'] else ''),
                sp=r[cm['sport']].strip() or '기타', nm=name, s=t[0], e=t[1],
                d=days, cd=col_days, od=opt_days, b=basis, wk=(wk[0] if wk else None),
                cap=int(r[cm['cap']] or 0), tg=r[cm['target']].strip() or '미기재', fee=int(fee),
                lk=(r[cm['link']].strip() if cm['link'] else ''),
            )
            c['beg'] = next((w for w in BEGIN_WORDS if w in name), '')
            c['lv'] = next((w for w in LEVELS if w in name), '')
            c['free'] = 1 if ('자유' in name or (t[1] - t[0]) >= 180) else 0
            c['fix'] = int(fixed.group(1)) if fixed else 0
            c['closed'] = 1 if '폐강' in name else 0
            c['reonly'] = 1 if '재등록만' in name else 0
            c['new'] = 1 if '신설' in name else 0
            # 아이가 들을 수 있다고 강좌명에 적힌 반: 초등·어린이·유아, 또는 출생연도 범위(「19년생~14년생」)
            c['kid'] = 1 if (re.search(r'초등|어린이|유아|키즈|주니어', name) or re.search(r'\d\d\s*(년생|년)?\s*~\s*\d\d\s*년생', name)) else 0
            key = (norm_name(name), r[cm['time']].replace('-', '~'))
            c['h'] = ''.join('1' if (c['id'] in by_month_id[mo] or key in by_month_nm[mo]) else '0' for mo in HIST)
            for k in ('free', 'fix', 'closed', 'reonly', 'new', 'kid'):
                if c[k]:
                    flags[k] += 1
            if c['beg']:
                flags['beg'] += 1
            flags['basis_' + basis] += 1
            if opt_days:
                flags['paren_days'] += 1
            courses.append(c)
            kept += 1
        rep.update(month_rows=kept, skipped_bad_time=skipped_time, skipped_no_fee=skipped_fee, flags=dict(flags),
                   targets=dict(collections.Counter(c['tg'] for c in courses if c['c'] == ci)),
                   sports=dict(collections.Counter(c['sp'] for c in courses if c['c'] == ci).most_common()))
        report['centers'].append(rep)

    # 종목 소개 (센터·종목 이름으로 붙인다)
    intro_rows, intro_mtime = load(INTRO_ID)
    intro = {}
    for r in intro_rows:
        text = re.sub(r'\s+', ' ', r['강좌설명']).strip()
        intro.setdefault(r['강좌명'].strip(), []).append(dict(center=r['스포츠센터'].strip(), text=text[:160], link=r['링크주소'].strip()))
    used = sorted({c['sp'] for c in courses} & set(intro))
    report['intro'] = dict(file=INTRO_ID, rows=len(intro_rows), downloaded=intro_mtime, matched_sports=used)
    report['total'] = len(courses)

    meta = dict(
        month=MONTH, hist=HIST, built=datetime.date.today().isoformat(),
        centers=[dict(name=r['center'], file=r['file'], dataset=r['dataset'], downloaded=r['downloaded'],
                      rows=r['rows'], month_rows=r['month_rows'], first=r['first_start'], last=r['last_start'],
                      flags=r['flags'], start_col=r['month_rows_by_start_column']) for r in report['centers']],
        intro=report['intro'],
    )
    payload = dict(meta=meta, courses=courses, intro={k: intro[k] for k in used})
    with open(os.path.join(OUT, 'courses.js'), 'w', encoding='utf-8') as f:
        f.write('window.KSPO=' + json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + ';\n')
    with open(os.path.join(OUT, 'build-report.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    with open(os.path.join(OUT, 'courses.csv'), 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        w.writerow(['센터', '강좌번호', '강좌서브번호', '종목', '강좌명', '시작시각', '종료시각', '강습요일', '요일판정근거',
                    '요일칸원문요일', '괄호요일', '대상', '정원', '월수강료', '처음시작낱말', '수준', '자유이용형', '횟수제', '폐강표기', '재등록만표기'])
        hm = lambda v: f'{v // 60:02d}:{v % 60:02d}'
        for c in courses:
            w.writerow([CENTERS[c['c']][0], c['id'], c['sub'], c['sp'], c['nm'], hm(c['s']), hm(c['e']),
                        ''.join(DAYS[i] for i in c['d']), {'col': '요일 칸', 'name': '강좌명', 'week': '강좌명(몇째 주)'}[c['b']],
                        ''.join(DAYS[i] for i in c['cd']), ''.join(DAYS[i] for i in c['od']), c['tg'], c['cap'], c['fee'],
                        c['beg'], c['lv'], c['free'], c['fix'], c['closed'], c['reonly']])
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
