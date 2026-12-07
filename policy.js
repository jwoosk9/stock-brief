// 정책 방향 엔진: 뉴스를 나열하지 않고 "정책이 어느 쪽으로 움직이는지"를 숫자로 잡아서
// 수혜·피해 종목과 내 보유 종목 영향, 관심 후보까지 이어 줘요.
// 방법: 주제별로 최근 7일 뉴스 제목(+트럼프 글)을 모아 "강화(+) 단어"와 "완화(-) 단어"를 세고,
//       최근 2일과 그 전 5일을 비교해 방향이 바뀌는지(가속·전환) 봐요. 판단 보조용, 자동 주문 없음.

// dir: + 쪽 이름 / - 쪽 이름, up/down: 그 쪽을 뜻하는 단어, plus/minus: 그 쪽으로 갈 때 수혜 종목(야후 기호)
const THEMES = [
  { id: 'rates', tags: ['연준', '금리', '긴축', 'FOMC', '파월', '유동성', 'Fed'], name: '연준 금리', q: ['Federal Reserve rate', '연준 금리'],
    dir: ['인하 쪽', '동결·인상 쪽'],
    up: ['rate cut', 'cuts rates', 'cut rates', 'dovish', 'easing', 'lower rates', '금리 인하', '인하 기대', '완화적'],
    down: ['rate hike', 'raise rates', 'hawkish', 'hold rates', 'higher for longer', 'sticky inflation', '금리 인상', '동결', '매파'],
    plus: ['QQQ', 'IWM', 'XBI', 'VNQ'], minus: ['KBE', 'XLF'] },
  { id: 'tariff', tags: ['관세', '무역', '수출입'], name: '관세·무역', q: ['tariffs Trump', '관세 트럼프'],
    dir: ['강화 쪽', '완화 쪽'],
    up: ['new tariffs', 'raise tariffs', 'tariff hike', 'impose tariffs', 'tariffs on', 'trade war', 'retaliat*', '관세 부과', '관세 인상', '보복 관세'],
    down: ['trade deal', 'tariff pause', 'exemption', 'lower tariffs', 'tariff cut', 'truce', 'agreement', '관세 유예', '관세 인하', '무역 합의', '면제'],
    plus: ['NUE', 'STLD', 'CAT'], minus: ['AAPL', 'NKE', 'WMT', 'EWY'] },
  { id: 'chips', tags: ['반도체', '수출 통제', '엔비디아', '칩'], name: '반도체 수출통제', q: ['chip export controls China', '반도체 수출 통제'],
    dir: ['강화 쪽', '완화 쪽'],
    up: ['export control', 'export ban', 'restrict*', 'blacklist', 'entity list', 'crackdown', 'smuggl*', 'hearing', 'subpoena', '수출 통제', '수출 금지', '제재', '청문회'],
    down: ['allow sales', 'approve sales', 'license granted', 'ease restrictions', 'lift ban', 'resume sales', '수출 허용', '규제 완화'],
    plus: ['INTC', 'MU'], minus: ['NVDA', 'AMD', 'ASML', 'SMH'] },
  { id: 'ai', tags: ['AI', '인공지능', '데이터센터', '빅테크 투자'], name: 'AI·데이터센터 투자', q: ['AI data center investment', 'AI 데이터센터 투자'],
    dir: ['확대 쪽', '둔화 쪽'],
    up: ['data center', 'capex', 'investment', 'stargate', 'expand', 'billion', 'gigawatt', '투자 확대', '데이터센터'],
    down: ['ai bubble', 'cut capex', 'slowdown', 'overbuild', 'cancel', 'delay', 'moratorium', 'data center ban', 'permit denied', '거품', '투자 축소', '인허가 중단'],
    plus: ['NVDA', 'AVGO', 'VRT', 'ANET', 'CEG'], minus: [] },
  { id: 'energy', tags: ['유가', '기름값', '원전', '에너지', 'LNG'], name: '에너지·원전', q: ['energy policy nuclear oil drilling', '원전 정책 에너지'],
    dir: ['화석·원전 확대 쪽', '재생에너지 우대 쪽'],
    up: ['nuclear', 'smr', 'drilling', 'lng export', 'oil leasing', 'coal', 'energy dominance', '원전', '원자력'],
    down: ['renewable', 'solar credit', 'wind project', 'clean energy credit', 'climate rule', '재생에너지', '태양광'],
    plus: ['CEG', 'CCJ', 'XOM', 'LNG'], minus: ['ENPH', 'TAN'] },
  { id: 'defense', tags: ['전쟁', '방산', '지정학', '휴전'], name: '방산·지정학', q: ['defense spending war ceasefire', '국방비 전쟁 휴전'],
    dir: ['긴장 고조 쪽', '긴장 완화 쪽'],
    up: ['defense spending', 'military aid', 'missile', 'escalat*', 'attack', 'invasion', 'war', '국방비', '공습', '확전'],
    down: ['ceasefire', 'peace talks', 'peace deal', 'truce', 'de-escalat*', '휴전', '평화 협상', '종전'],
    plus: ['LMT', 'RTX', 'NOC', 'ITA'], minus: [] },
  { id: 'drug', tags: ['약가', '제약', '헬스케어'], name: '약가·헬스케어', q: ['drug prices Trump pharma', '약가 인하 제약'],
    dir: ['약가 압박 쪽', '압박 완화 쪽'],
    up: ['drug price', 'most favored nation', 'price cut', 'pharma tariff', 'medicare negotiation', '약가 인하'],
    down: ['deal with pharma', 'exempt', 'delay', 'pharma deal', '약가 합의'],
    plus: [], minus: ['LLY', 'PFE', 'MRK', 'XLV'] },
  { id: 'crypto', tags: ['비트코인', '코인', '암호화폐', '가상자산', '스테이블'], name: '가상자산 규제', q: ['crypto regulation bill SEC', '가상자산 규제 법안'],
    dir: ['완화(친코인) 쪽', '강화 쪽'],
    up: ['stablecoin bill', 'crypto bill', 'strategic reserve', 'approve etf', 'clarity act', 'pro-crypto', '스테이블코인 법', '비트코인 비축'],
    down: ['crackdown', 'lawsuit', 'ban', 'enforcement', 'sec sues', 'warren', '규제 강화', '단속', '워런'],
    plus: ['COIN', 'MSTR', 'HOOD'], minus: [] },
  { id: 'bigtech', tags: ['반독점', '빅테크 규제', '구글', '애플', '메타'], name: '빅테크 규제', q: ['antitrust Google Meta Apple', '빅테크 반독점'],
    dir: ['강화 쪽', '완화 쪽'],
    up: ['antitrust', 'breakup', 'divest', 'monopoly ruling', 'lawsuit', '반독점', '분할', '과징금'],
    down: ['dismiss', 'settle', 'wins appeal', 'ruling favor', 'drops case', '기각', '승소'],
    plus: [], minus: ['GOOGL', 'META', 'AAPL', 'AMZN'] },
  { id: 'fiscal', tags: ['셧다운', '재정', '감세', '국채', '부채'], name: '재정·감세', q: ['tax cut budget shutdown Congress', '감세 예산 셧다운'],
    dir: ['부양 쪽', '긴축·마비 쪽'],
    up: ['tax cut', 'stimulus', 'spending bill', 'budget passed', 'rebate', '감세', '부양책', '예산 통과'],
    down: ['shutdown', 'debt ceiling', 'spending cut', 'default', 'doge cut', '셧다운', '부채한도', '지출 삭감'],
    plus: ['IWM', 'XHB', 'SPY'], minus: [] },
];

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
  return { id: th.id, name: th.name, state, change, lean, n, recent: r, prior: p, heat, evidence: best ? best.title : '',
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
      pool.push({ sym, theme: t.name, side: t.state, v, why, rank: (v === '분할 1차 가능' ? 3 : v === '관심' ? 2 : v === '눌림 대기' ? 1 : 0) + t.heat / 100 });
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
  return THEMES.filter(t => (t.tags || []).some(w => low.includes(w.toLowerCase()))).map(t => t.name);
}

module.exports = { tagThemes, THEMES, scoreTheme, analyzePolicy, exposure, candidates };
