// 정책 방향 엔진: 뉴스를 나열하지 않고 "정책이 어느 쪽으로 움직이는지"를 숫자로 잡아서
// 수혜·피해 종목과 내 보유 종목 영향, 관심 후보까지 이어 줘요.
// 방법: 주제별로 최근 7일 뉴스 제목(+트럼프 글)을 모아 "강화(+) 단어"와 "완화(-) 단어"를 세고,
//       최근 2일과 그 전 5일을 비교해 방향이 바뀌는지(가속·전환) 봐요. 판단 보조용, 자동 주문 없음.

// dir: + 쪽 이름 / - 쪽 이름, up/down: 그 쪽을 뜻하는 단어, plus/minus: 그 쪽으로 갈 때 수혜 종목(야후 기호)
const THEMES = [
  { id: 'rates', easy: '미국 금리', say: ['미국 중앙은행이 금리를 내릴 거라는 뉴스가 늘었어. 금리가 내려가면 돈 빌리기가 쉬워져서 기술주와 작은 회사 주식이 보통 올라.', '미국 중앙은행이 금리를 안 내리거나 올릴 거라는 뉴스가 늘었어. 이러면 아직 돈을 많이 못 버는 성장주가 먼저 떨어져.'], tags: ['연준', '금리', '긴축', 'FOMC', '파월', '유동성', 'Fed'], name: '연준 금리', q: ['Federal Reserve rate', '연준 금리'],
    dir: ['인하 쪽', '동결·인상 쪽'],
    up: ['rate cut', 'cuts rates', 'cut rates', 'dovish', 'easing', 'lower rates', '금리 인하', '인하 기대', '완화적'],
    down: ['rate hike', 'raise rates', 'hawkish', 'hold rates', 'higher for longer', 'sticky inflation', '금리 인상', '동결', '매파'],
    plus: ['QQQ', 'IWM', 'XBI', 'VNQ'], minus: ['KBE', 'XLF'] },
  { id: 'tariff', easy: '관세', say: ['트럼프 정부가 수입품에 세금(관세)을 더 매기려는 뉴스가 늘었어. 미국 철강·기계 회사는 유리하고, 해외에서 만들어 들여오는 회사는 불리해.', '수입품에 붙는 세금(관세)을 낮추거나 미루는 합의 뉴스가 늘었어. 해외 공장이 많은 애플, 나이키 같은 회사에 좋아.'], tags: ['관세', '무역', '수출입'], name: '관세·무역', q: ['tariffs Trump', '관세 트럼프'],
    dir: ['강화 쪽', '완화 쪽'],
    up: ['new tariffs', 'raise tariffs', 'tariff hike', 'impose tariffs', 'tariffs on', 'trade war', 'retaliat*', '관세 부과', '관세 인상', '보복 관세'],
    down: ['trade deal', 'tariff pause', 'exemption', 'lower tariffs', 'tariff cut', 'truce', 'agreement', '관세 유예', '관세 인하', '무역 합의', '면제'],
    plus: ['NUE', 'STLD', 'CAT'], minus: ['AAPL', 'NKE', 'WMT', 'EWY'] },
  { id: 'chips', easy: '반도체 중국 수출', say: ['미국이 중국에 반도체 파는 걸 더 막으려는 뉴스가 늘었어. 중국에 많이 파는 엔비디아 같은 회사는 불리하고, 미국에서 만드는 인텔과 마이크론은 상대적으로 나아.', '중국에 반도체 파는 걸 다시 허용하는 뉴스가 늘었어. 엔비디아, AMD처럼 중국에 많이 팔던 회사에 좋아.'], tags: ['반도체', '수출 통제', '엔비디아', '칩'], name: '반도체 수출통제', q: ['chip export controls China', '반도체 수출 통제'],
    dir: ['강화 쪽', '완화 쪽'],
    up: ['export control', 'export ban', 'restrict*', 'blacklist', 'entity list', 'crackdown', 'smuggl*', 'hearing', 'subpoena', '수출 통제', '수출 금지', '제재', '청문회'],
    down: ['allow sales', 'approve sales', 'license granted', 'ease restrictions', 'lift ban', 'resume sales', '수출 허용', '규제 완화'],
    plus: ['INTC', 'MU'], minus: ['NVDA', 'AMD', 'ASML', 'SMH'] },
  { id: 'ai', easy: 'AI 투자', say: ['큰 회사들이 AI용 데이터센터(컴퓨터 서버를 모아 둔 건물)에 돈을 더 쓴다는 뉴스가 늘었어. 거기에 칩, 장비, 전기를 대는 회사가 돈을 벌어.', 'AI 투자가 줄거나 데이터센터 짓는 허가가 막힌다는 뉴스가 늘었어. AI 주식은 그동안 많이 올라서 이런 뉴스에 크게 떨어질 수 있어.'], tags: ['AI', '인공지능', '데이터센터', '빅테크 투자'], name: 'AI·데이터센터 투자', q: ['AI data center investment', 'AI 데이터센터 투자'],
    dir: ['확대 쪽', '둔화 쪽'],
    up: ['data center', 'capex', 'investment', 'stargate', 'expand', 'billion', 'gigawatt', '투자 확대', '데이터센터'],
    down: ['ai bubble', 'cut capex', 'slowdown', 'overbuild', 'cancel', 'delay', 'moratorium', 'data center ban', 'permit denied', '거품', '투자 축소', '인허가 중단'],
    plus: ['NVDA', 'AVGO', 'VRT', 'ANET', 'CEG'], minus: [] },
  { id: 'energy', easy: '원전·에너지', say: ['정부가 원자력 발전과 석유, 가스를 밀어준다는 뉴스가 늘었어. 원전 회사와 우라늄, 석유 회사에 유리해.', '태양광, 풍력 같은 친환경 에너지를 지원하는 뉴스가 늘었어. 태양광 회사에 유리해.'], tags: ['유가', '기름값', '원전', '에너지', 'LNG'], name: '에너지·원전', q: ['energy policy nuclear oil drilling', '원전 정책 에너지'],
    dir: ['화석·원전 확대 쪽', '재생에너지 우대 쪽'],
    up: ['nuclear', 'smr', 'drilling', 'lng export', 'oil leasing', 'coal', 'energy dominance', '원전', '원자력'],
    down: ['renewable', 'solar credit', 'wind project', 'clean energy credit', 'climate rule', '재생에너지', '태양광'],
    plus: ['CEG', 'CCJ', 'XOM', 'LNG'], minus: ['ENPH', 'TAN'] },
  { id: 'defense', easy: '전쟁·안보', say: ['전쟁이나 군사 충돌 쪽 뉴스가 늘었어. 무기 만드는 회사 주가가 보통 올라.', '휴전이나 평화 협상 뉴스가 늘었어. 시장 전체엔 좋은 소식이고 무기 회사엔 덜 좋아.'], tags: ['전쟁', '방산', '지정학', '휴전'], name: '방산·지정학', q: ['defense spending war ceasefire', '국방비 전쟁 휴전'],
    dir: ['긴장 고조 쪽', '긴장 완화 쪽'],
    up: ['defense spending', 'military aid', 'missile', 'escalat*', 'attack', 'invasion', 'war', '국방비', '공습', '확전'],
    down: ['ceasefire', 'peace talks', 'peace deal', 'truce', 'de-escalat*', '휴전', '평화 협상', '종전'],
    plus: ['LMT', 'RTX', 'NOC', 'ITA'], minus: [] },
  { id: 'drug', easy: '약값', say: ['정부가 약값을 내리라고 제약회사를 압박하는 뉴스가 늘었어. 큰 제약회사 이익이 줄 수 있어.', '약값 압박이 누그러지는 뉴스가 늘었어. 큰 제약회사에 숨통이 트여.'], tags: ['약가', '제약', '헬스케어'], name: '약가·헬스케어', q: ['drug prices Trump pharma', '약가 인하 제약'],
    dir: ['약가 압박 쪽', '압박 완화 쪽'],
    up: ['drug price', 'most favored nation', 'price cut', 'pharma tariff', 'medicare negotiation', '약가 인하'],
    down: ['deal with pharma', 'exempt', 'delay', 'pharma deal', '약가 합의'],
    plus: [], minus: ['LLY', 'PFE', 'MRK', 'XLV'] },
  { id: 'crypto', easy: '코인 규제', say: ['코인을 정식 제도로 받아들이는 법과 정책 뉴스가 늘었어. 코인 거래소와 비트코인을 많이 가진 회사에 유리해.', '코인 단속이나 규제를 세게 하자는 뉴스가 늘었어. 코인 관련 주식은 이런 뉴스에 크게 흔들려.'], tags: ['비트코인', '코인', '암호화폐', '가상자산', '스테이블'], name: '가상자산 규제', q: ['crypto regulation bill SEC', '가상자산 규제 법안'],
    dir: ['완화(친코인) 쪽', '강화 쪽'],
    up: ['stablecoin bill', 'crypto bill', 'strategic reserve', 'approve etf', 'clarity act', 'pro-crypto', '스테이블코인 법', '비트코인 비축'],
    down: ['crackdown', 'lawsuit', 'ban', 'enforcement', 'sec sues', 'warren', '규제 강화', '단속', '워런'],
    plus: ['COIN', 'MSTR', 'HOOD'], minus: [] },
  { id: 'bigtech', easy: '빅테크 규제', say: ['정부가 구글, 애플, 메타 같은 큰 기술회사를 쪼개거나 벌금을 매기려는 뉴스가 늘었어. 이 회사들 주가엔 부담이야.', '큰 기술회사 재판이 회사 쪽에 유리하게 끝나는 뉴스가 늘었어. 구글, 애플 주가에 좋은 소식이야.'], tags: ['반독점', '빅테크 규제', '구글', '애플', '메타'], name: '빅테크 규제', q: ['antitrust Google Meta Apple', '빅테크 반독점'],
    dir: ['강화 쪽', '완화 쪽'],
    up: ['antitrust', 'breakup', 'divest', 'monopoly ruling', 'lawsuit', '반독점', '분할', '과징금'],
    down: ['dismiss', 'settle', 'wins appeal', 'ruling favor', 'drops case', '기각', '승소'],
    plus: [], minus: ['GOOGL', 'META', 'AAPL', 'AMZN'] },
  { id: 'fiscal', easy: '정부 예산', say: ['정부가 세금을 깎거나 돈을 더 푸는 뉴스가 늘었어. 미국 안에서 장사하는 회사들에 보통 좋아.', '예산이 통과 안 돼서 정부 일이 멈추거나(셧다운) 지출을 줄인다는 뉴스가 늘었어. 시장 전체가 잠깐 흔들릴 수 있어.'], tags: ['셧다운', '재정', '감세', '국채', '부채'], name: '재정·감세', q: ['tax cut budget shutdown Congress', '감세 예산 셧다운'],
    dir: ['부양 쪽', '긴축·마비 쪽'],
    up: ['tax cut', 'stimulus', 'spending bill', 'budget passed', 'rebate', '감세', '부양책', '예산 통과'],
    down: ['shutdown', 'debt ceiling', 'spending cut', 'default', 'doge cut', '셧다운', '부채한도', '지출 삭감'],
    plus: ['IWM', 'XHB', 'SPY'], minus: [] },
];

// 카톡에서 기호 대신 쓰는 한글 이름 (묶음 = 여러 종목을 한 번에 사는 상품, ETF)
const KO = {
  QQQ: '나스닥 100 묶음', IWM: '미국 중소형주 묶음', XBI: '바이오주 묶음', VNQ: '부동산주 묶음', KBE: '은행주 묶음', XLF: '금융주 묶음',
  NUE: '뉴코어', STLD: '스틸 다이내믹스', CAT: '캐터필러', AAPL: '애플', NKE: '나이키', WMT: '월마트', EWY: '한국 주식 묶음',
  INTC: '인텔', MU: '마이크론', NVDA: '엔비디아', AMD: 'AMD', ASML: 'ASML', SMH: '반도체 묶음',
  AVGO: '브로드컴', VRT: '버티브', ANET: '아리스타', CEG: '컨스텔레이션 에너지', CCJ: '카메코', XOM: '엑손모빌', LNG: '셰니어 에너지',
  ENPH: '엔페이즈', TAN: '태양광 묶음', LMT: '록히드마틴', RTX: '레이시온', NOC: '노스롭 그루먼', ITA: '방산주 묶음',
  LLY: '일라이 릴리', PFE: '화이자', MRK: '머크', XLV: '헬스케어 묶음', COIN: '코인베이스', MSTR: '스트래티지', HOOD: '로빈후드',
  GOOGL: '알파벳', META: '메타', AMZN: '아마존', XHB: '주택건설주 묶음', SPY: '미국 대형주 500 묶음',
};
const WHAT = {
  NUE: '미국 철강 회사', STLD: '미국 철강 회사', CAT: '미국 건설기계 회사', INTC: '미국 반도체 회사', MU: '미국 메모리 반도체 회사',
  NVDA: 'AI 칩 회사', AVGO: '반도체 회사', VRT: '데이터센터 냉각·전력 장비 회사', ANET: '데이터센터 네트워크 장비 회사',
  CEG: '미국 원전 발전 회사', CCJ: '우라늄 회사', XOM: '석유 회사', LNG: '천연가스 수출 회사', ENPH: '태양광 부품 회사',
  LMT: '무기 회사', RTX: '무기 회사', NOC: '무기 회사', COIN: '코인 거래소', MSTR: '비트코인을 많이 가진 회사', HOOD: '주식·코인 앱 회사',
};
const ko = sym => KO[sym] || sym;
// 처음 보는 종목은 무슨 회사인지 괄호로
const koLong = sym => WHAT[sym] ? `${ko(sym)}(${WHAT[sym]})` : ko(sym);

// 영어는 단어 단위로 (war가 warning에 안 걸리게). 끝에 *가 붙은 건 어간 (escalat* → escalate, escalation)
const has = (low, w) => /^[a-z *-]+$/.test(w) ? new RegExp(`\\b${w.endsWith('*') ? w.slice(0, -1) : w + '\\b'}`).test(low) : low.includes(w);

// items: [{title, desc, t}] → 주제별 집계
function scoreTheme(th, items, now = Date.now()) {
  const recentCut = now - 2 * 864e5;
  const r = { up: 0, down: 0 }, p = { up: 0, down: 0 }, ev = [];
  for (const it of items) {
    const low = (it.title + ' ' + (it.desc || '').slice(0, 300)).toLowerCase();
    const u = th.up.filter(w => has(low, w)).length, d = th.down.filter(w => has(low, w)).length;
    if (!u && !d) continue;
    const side = u > d ? 'up' : d > u ? 'down' : null;
    if (!side) continue;
    const bucket = it.t >= recentCut ? r : p;
    bucket[side]++;
    if (it.t >= recentCut) ev.push({ side, title: it.title, t: it.t });
  }
  // 방향 = 최근 2일 기울기, 모멘텀 = 최근 2일 하루 평균 - 이전 5일 하루 평균
  const net = (b) => b.up - b.down;
  const recentNet = net(r) / 2, priorNet = net(p) / 5;
  const n = r.up + r.down;
  const lean = n ? (r.up - r.down) / n : 0;          // -1 ~ +1
  const mom = recentNet - priorNet;
  // 기사 2건 이상이 한쪽으로 쏠리거나(70%), 3건 이상에서 65% 이상이면 방향 있음
  const clear = (n >= 2 && Math.abs(lean) >= 0.7) || (n >= 3 && Math.abs(lean) >= 0.3);
  let state = '팽팽함';
  if (clear) state = lean > 0 ? th.dir[0] : th.dir[1];
  let change = '';
  if (clear && Math.sign(recentNet) !== Math.sign(priorNet) && Math.abs(priorNet) >= 0.4) change = '방향 전환';
  else if (clear && Math.sign(mom) === Math.sign(lean) && Math.abs(mom) >= 1) change = '가속';
  const heat = n + Math.abs(mom) * 2 + (change === '방향 전환' ? 4 : 0);
  ev.sort((a, b) => b.t - a.t);
  const best = ev.find(e => (lean >= 0 ? e.side === 'up' : e.side === 'down')) || ev[0];
  return { id: th.id, name: th.name, easy: th.easy, say: !clear ? '' : lean > 0 ? th.say[0] : th.say[1], state, change, lean, n, recent: r, prior: p, heat, evidence: best ? best.title : '',
    winners: !clear ? [] : lean > 0 ? th.plus : th.minus, losers: !clear ? [] : lean > 0 ? th.minus : th.plus };
}

// fetchNews(query, days) → items, trump: 최근 7일 트럼프 글(모든 주제에 같이 넣음)
async function analyzePolicy({ fetchNews, trump = [], now = Date.now() }) {
  const out = [];
  for (const th of THEMES) {
    let items = [];
    for (const q of th.q) items.push(...await fetchNews(q, 7));
    const seen = new Set();
    items = [...items, ...trump].filter(it => { const k = it.title.slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; });
    out.push(scoreTheme(th, items, now));
  }
  return out.sort((a, b) => b.heat - a.heat);
}

// 내 보유 종목이 어느 정책의 수혜/피해 쪽에 걸리는지
function exposure(themes, holdings) {
  const res = [];
  for (const h of holdings) {
    const plus = themes.filter(t => t.winners.includes(h.sym)).map(t => t.name);
    const minus = themes.filter(t => t.losers.includes(h.sym)).map(t => t.name);
    if (plus.length || minus.length) res.push({ sym: h.sym, name: h.name, plus, minus });
  }
  return res;
}

// 관심 후보: 방향이 뚜렷한 주제의 수혜 종목 중 원칙(추격금지·20일선)에 맞는 것
// chartOf(sym) → 종가 배열. R = portfolio rules
async function candidates(themes, chartOf, R, mine = new Set(), max = 3) {
  const pct = (a, b) => (b ? (a / b - 1) * 100 : 0);
  const pool = [];
  for (const t of themes.filter(x => x.state !== '팽팽함' && x.winners.length).slice(0, 4)) {
    for (const sym of t.winners) {
      if (mine.has(sym) || pool.some(p => p.sym === sym)) continue;
      const c = await chartOf(sym);
      if (!c || c.length < 25) continue;
      const px = c.at(-1), d1 = pct(px, c.at(-2)), d5 = pct(px, c.at(-6));
      const ma20 = c.slice(-20).reduce((a, b) => a + b, 0) / 20, gap = pct(px, ma20);
      let v, why;
      if (d1 >= R.chaseDayPct || d5 >= R.chase5dPct) { v = '추격금지'; why = `5일 ${d5.toFixed(1)}% 급등`; }
      else if (gap <= -R.buyDiscountPct) { v = '분할 1차 가능'; why = `20일선 ${gap.toFixed(1)}% 아래`; }
      else if (gap < 6) { v = '관심'; why = `20일선 근처(${gap >= 0 ? '+' : ''}${gap.toFixed(1)}%)`; }
      else { v = '눌림 대기'; why = `20일선보다 ${gap.toFixed(1)}% 위`; }
      pool.push({ sym, gap, theme: t.name, side: t.state, v, why, rank: (v === '분할 1차 가능' ? 3 : v === '관심' ? 2 : v === '눌림 대기' ? 1 : 0) + t.heat / 100 });
    }
  }
  // 주제마다 제일 나은 것 하나씩 먼저, 남는 자리는 점수순
  pool.sort((a, b) => b.rank - a.rank);
  const pick = [], used = new Set();
  for (const c of pool) if (!used.has(c.theme) && pick.length < max) { pick.push(c); used.add(c.theme); }
  for (const c of pool) if (!pick.includes(c) && pick.length < max) pick.push(c);
  return pick;
}

// 영상 제목처럼 짧은 글이 어느 정책 주제에 걸리는지 (유튜브 새 영상 알림용)
function tagThemes(text) {
  const low = text.toLowerCase();
  return THEMES.filter(t => (t.tags || []).some(w => low.includes(w.toLowerCase()))).map(t => t.easy);
}

module.exports = { ko, koLong, KO, tagThemes, THEMES, scoreTheme, analyzePolicy, exposure, candidates };
