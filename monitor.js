// 시장 상시 감시 → 큰 일 터졌을 때만 카톡
// 3시간마다 돌면서 지표(VIX, 미국 10년물 금리, 달러, 비트코인, 유가, 지수), 내 종목 가격,
// 경제·사회 뉴스, 트럼프 글, 경제 일정을 보고 "평소랑 다른 것"에 점수를 매겨요.
//   점수 3 이상 → 바로 카톡 / 수업·근로 시간(평일 10~14시)과 밤(0~7시)엔 5 이상만 / 그 아래는 다음 아침·밤 브리핑에 합쳐요.
//   node monitor.js --dry   → 카톡 안 보내고 화면에만
const B = require('./briefing.js');
const P = require('./policy.js');
const { hk, chart, rss, trumpPosts, scoreItems, send, kstNow, pct, sgn, cfg, state } = B;
const fs = require('fs');
const path = require('path');

// ---------- 무엇을 볼까 ----------
const GAUGES = [
  // [기호, 이름, 경보 기준(하루 변화), 단위]  pts = 경보 점수
  ['^VIX', '공포지수', { pct: 15, level: 25 }, 'pt', ['공포지수는 시장이 얼마나 겁먹었는지 보여주는 숫자야. 이게 뛰면 주가가 크게 흔들리니 새로 사는 건 쉬어.', '시장이 겁을 덜 먹었다는 뜻이야.']],
  ['^TNX', '미국 장기 금리', { abs: 0.12 }, '%', ['금리가 오르면 기술주, 성장주가 먼저 떨어지는 편이야.', '금리가 내리면 기술주, 성장주에 좋은 편이야.']],
  ['DX-Y.NYB', '달러 가치', { pct: 0.8 }, '', ['달러가 갑자기 세지면 돈이 주식에서 빠져나가는 경우가 많아.', '달러가 약해지면 주식, 코인 쪽으로 돈이 들어오는 경우가 많아.']],
  ['BTC-USD', '비트코인', { pct: 6 }, '$', ['코인 관련 주식도 같이 오르기 쉬워.', '코인 관련 주식도 같이 떨어지기 쉬워.']],
  ['CL=F', '기름값', { pct: 5 }, '$', ['기름값이 크게 오르면 물가가 오를까 봐 시장이 불안해해.', '기름값이 내리면 물가 걱정이 줄어.']],
  ['^IXIC', '나스닥(미국 기술주 지수)', { pct: 2 }, '', ['시장 전체가 크게 움직인 날이야. 따라서 급하게 사지 마.', '시장 전체가 크게 움직인 날이야. 놀라서 바로 팔지 마.']],
  ['^GSPC', '미국 대형주 지수', { pct: 1.5 }, '', ['시장 전체가 크게 움직인 날이야. 따라서 급하게 사지 마.', '시장 전체가 크게 움직인 날이야. 놀라서 바로 팔지 마.']],
  ['KRW=X', '원달러 환율', { pct: 1 }, '원', ['달러가 비싸져서 토스에 보이는 원화 수익률은 올라가 보여.', '달러가 싸져서 토스에 보이는 원화 수익률은 내려가 보여.']],
];
// 한국어·영어로 넓게. 사회 이슈(전쟁, 셧다운, 선거, 재난)도 포함
const QUERIES = [
  ['미국 증시', 'ko'], ['연준 금리', 'ko'], ['미국 고용', 'ko'], ['미국 물가 CPI', 'ko'], ['관세', 'ko'], ['비트코인', 'ko'],
  ['stock market', 'en'], ['Federal Reserve', 'en'], ['jobs report', 'en'], ['inflation CPI', 'en'], ['tariffs', 'en'],
  ['geopolitical', 'en'], ['government shutdown', 'en'],
];
// 큰 일을 뜻하는 단어 (뉴스 여러 개에 같이 나오면 경보)
// surge·soar·war·strike처럼 평소에도 흔한 단어는 뺐어요 (12/7 알림이 너무 잦았던 원인)
const SEVERE = ['속보', '폭락', '급락', '패닉', '전쟁 발발', '공습', '침공', '셧다운', '디폴트', '파산', '서킷브레이커', '사이드카',
  'crash', 'plunge', 'selloff', 'sell-off', 'turmoil', 'invasion', 'shutdown', 'default', 'bankruptcy', 'circuit breaker', 'market rout'];

// 보는 유튜브 채널 (채널 ID는 채널 페이지 주소나 검색으로 확인)
const YT_CHANNELS = [
  ['UChY8VUjXv0aA7RF9hDQ0ISg', '교양이를 부탁해'],
  ['UC7JriZyW6E5phUSKfjoaEPA', '미과장'],
];

// 카톡에 쓸 쉬운 말
const SEVERE_KO = { crash: '폭락', plunge: '급락', selloff: '한꺼번에 팔기', 'sell-off': '한꺼번에 팔기', turmoil: '시장 혼란', invasion: '침공',
  shutdown: '정부 업무 중단', default: '빚을 못 갚는 사태', bankruptcy: '파산', 'circuit breaker': '거래 일시 정지', 'market rout': '폭락',
  '셧다운': '정부 업무 중단', '디폴트': '빚을 못 갚는 사태', '서킷브레이커': '거래 일시 정지', '사이드카': '거래 속도 제한' };
const EVT_KO = [[/cpi/i, '소비자 물가'], [/ppi/i, '생산자 물가'], [/pce/i, '물가'], [/non-?farm|payroll/i, '일자리 수'], [/unemployment/i, '실업률'],
  [/fomc|federal funds|rate decision/i, '금리 결정'], [/gdp/i, '경제 성장률'], [/retail sales/i, '소매 판매'], [/ism|pmi/i, '기업 경기'], [/jolts/i, '구인 건수'],
  [/powell|fed chair/i, '중앙은행 의장 발언'], [/jobless|claims/i, '실업수당 신청']];
const evtKo = t => (EVT_KO.find(([r]) => r.test(t)) || [0, '경제 지표'])[1];
const j = (w, a, b2) => { const c = w.trim().charCodeAt(w.trim().length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? w + a : w + b2; };
const r1 = x => Math.abs(x).toFixed(1).replace(/\.0$/, '');
const nm = n => n.replace(/\(.*\)/, '').trim();

const gnews = (q, lang) => rss(lang === 'ko'
  ? `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:1d')}&hl=ko&gl=KR&ceid=KR:ko`
  : `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:1d')}&hl=en-US&gl=US&ceid=US:en`, 6);

// 미국 주요 경제 일정 (무료 공개 JSON, 이번 주)
async function calendar() {
  try {
    const r = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) return [];
    return (await r.json()).filter(e => e.country === 'USD' && e.impact === 'High')
      .map(e => ({ t: Date.parse(e.date), title: e.title, forecast: e.forecast, previous: e.previous }));
  } catch (e) { return []; }
}

async function main() {
  const DRY = process.argv.includes('--dry');
  const now = kstNow(), hour = now.getUTCHours(), hhmm = now.toISOString().slice(11, 16);
  const classTime = hour >= 10 && hour < 14 && now.getUTCDay() >= 1 && now.getUTCDay() <= 5;
  const alerts = [];   // { pts, text, key }
  const add = (pts, key, text) => { if (!state.alerts[key]) alerts.push({ pts, key, text }); };
  const day = now.toISOString().slice(0, 10);

  // 1) 지표
  let gaugeOk = 0;
  for (const [sym, name, th, , mean] of GAUGES) {
    const c = await chart(sym, '1mo');
    if (!c || c.length < 2) continue;
    gaugeOk++;
    const px = c.at(-1), prev = c.at(-2), d = pct(px, prev), dAbs = px - prev;
    let hit = false;
    if (th.pct && Math.abs(d) >= th.pct) hit = true;
    if (th.abs && Math.abs(dAbs) >= th.abs) hit = true;
    if (th.level && px >= th.level && prev < th.level) hit = true;
    if (hit) add(th.level && px >= th.level ? 4 : 3, `g:${sym}:${day}:${Math.sign(d)}`,
      `${j(name, '이', '가')} 하루에 ${th.abs ? r1(dAbs * 100 / 100) + '%포인트' : r1(d) + '%'} ${d >= 0 ? '올랐어' : '떨어졌어'}. ${mean[d >= 0 ? 0 : 1]}`);
  }

  // 2) 내 종목 급변 (지난 확인 대비 ±7% 또는 하루 ±10%)
  for (const h of cfg.holdings) {
    const c = await chart(h.sym, '1mo');
    if (!c || c.length < 2) continue;
    const px = c.at(-1), d1 = pct(px, c.at(-2)), prev = state.last[hk(h.sym)];
    if (Math.abs(d1) >= 10) add(4, `h:${h.sym}:${day}`, `네 ${j(nm(h.name), '이', '가')} 하루에 ${r1(d1)}% ${d1 >= 0 ? '올랐어' : '떨어졌어'}. 이유는 다음 브리핑에서 볼게. 놀라서 바로 팔지 마.`);
    else if (prev && Math.abs(pct(px, prev.px)) >= 7) add(3, `h7:${h.sym}:${day}`, `네 ${j(nm(h.name), '이', '가')} 몇 시간 사이에 ${r1(pct(px, prev.px))}% ${px >= prev.px ? '올랐어' : '떨어졌어'}. 놀라서 바로 팔지 마.`);
    state.last[hk(h.sym)] = { ...(prev || {}), px };
  }

  // 3) 뉴스: 새 헤드라인 중 큰 일 단어가 여러 매체에 같이 나오면 경보
  const fresh = [];
  for (const [q, lang] of QUERIES) for (const it of await gnews(q, lang)) if (!state.news.includes(it.link)) fresh.push(it);
  for (const h of cfg.holdings) for (const it of await gnews(h.q || h.name, 'ko')) if (!state.news.includes(it.link)) fresh.push({ ...it, mine: h.name });
  const uniq = [...new Map(fresh.map(x => [x.title, x])).values()];
  const bySevere = {};
  for (const it of uniq) {
    const low = it.title.toLowerCase();
    for (const w of SEVERE) if (low.includes(w)) (bySevere[w] = bySevere[w] || []).push(it);
  }
  for (const [w, items] of Object.entries(bySevere)) {
    if (items.length >= 4) add(items.length >= 8 ? 5 : 3, `n:${w}:${day}`, `${SEVERE_KO[w] || w} 관련 기사가 하루에 ${items.length}개나 나왔어. 시장이 크게 흔들릴 수 있으니 오늘은 새로 사지 마. 기사 예시: ${items[0].title.slice(0, 70)}`);
  }
  const { scored } = scoreItems(uniq);
  scored.filter(x => x.mine && x.s <= -3).slice(0, 2).forEach(x => add(3, `m:${x.link}`, `네 ${nm(x.mine)}에 안 좋은 뉴스가 나왔어. ${x.title.slice(0, 80)}`));

  // 4) 트럼프 새 글
  const tpRaw = await trumpPosts(), tpN = tpRaw.length;
  const tp = scoreItems(tpRaw);
  tp.scored.filter(t => !state.seen.includes(t.link) && Math.abs(t.s) >= 3)
    .forEach(t => add(Math.abs(t.s) >= 5 ? 5 : 3, `t:${t.link}`, `트럼프가 주가에 ${t.s > 0 ? '좋은' : '나쁜'} 쪽으로 영향 줄 만한 글을 올렸어. ${t.title.slice(0, 90)}`));

  // 4-2) 정책 방향 전환: 7일 뉴스로 본 정책 쏠림이 뒤집히면 경보 (주제마다 3일에 한 번)
  const themes = await P.analyzePolicy({ fetchNews: B.newsDays, trump: await trumpPosts(168) });
  state.policy = state.policy || {};
  for (const t of themes) {
    const before = state.policy[t.id];
    if (t.change === '방향 전환' || (before && t.state !== '팽팽함' && before !== '팽팽함' && before !== t.state)) {
      const mine = cfg.holdings.filter(h => t.winners.includes(h.sym) || t.losers.includes(h.sym)).map(h => `네 ${nm(h.name)}에는 ${t.winners.includes(h.sym) ? '유리해' : '불리해'}`);
      add(mine.length ? 5 : 4, `p:${t.id}:${t.state}:${Math.floor(Date.now() / (3 * 864e5))}`,
        `${t.easy} 흐름이 바뀌었어. ${t.say}${mine.length ? ' ' + mine.join(', ') + '.' : ''}`);
    }
    if (t.state !== '팽팽함') state.policy[t.id] = t.state;
  }

  // 4-3) 유튜브 새 영상: 제목으로 어느 정책 주제인지 붙여서 알림. 처음 실행 땐 기존 영상만 기억하고 안 보냄
  const firstYt = !state.yt;
  state.yt = state.yt || [];
  let ytN = 0;
  for (const [id, ch] of YT_CHANNELS) {
    const vids = await rss(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, 72);
    ytN += vids.length;
    for (const v of vids) {
      if (state.yt.includes(v.link)) continue;
      if (!firstYt) {
        const tags = P.tagThemes(v.title);
        add(3, `y:${v.link}`, `${ch}에 새 영상이 올라왔어. ${v.title.slice(0, 70)}${tags.length ? '. 주제는 ' + tags.join(', ') + '.' : ''}\n${v.link}`);
      }
      else state.yt.push(v.link);   // 처음엔 기존 영상만 기억. 이후엔 보낸 기록(state.alerts)으로 중복 방지 → 수업 시간에 보류된 것도 다음에 다시 나감
    }
  }
  state.yt = state.yt.slice(-200);

  // 5) 경제 일정: 24시간 안에 나오는 큰 지표 (하루 한 번만)
  const cal = await calendar(), calN = cal.length;
  for (const e of cal) {
    const left = (e.t - Date.now()) / 3600e3;
    if (left > 0 && left <= 24) {
      const k = new Date(e.t + 9 * 3600e3), hh = k.getUTCHours(), mm = k.getUTCMinutes();
      const when = `${k.getUTCDate() === now.getUTCDate() ? '오늘' : '내일'} ${hh < 12 ? '오전' : '오후'} ${hh % 12 || 12}시${mm ? ' ' + mm + '분' : ''}`;
      add(3, `c:${e.title}:${e.t}`, `${when}에 미국 ${evtKo(e.title)} 발표가 있어. 발표 앞뒤로 주가가 크게 흔들리니까 그 전에 새로 사지 마.`);
    }
  }

  // ---------- 보낼지 결정 ----------
  const night = hour < 7;   // 자는 시간엔 정말 큰 것만
  const need = classTime || night ? 5 : 3;
  const go = alerts.filter(a => a.pts >= need).sort((a, b) => b.pts - a.pts);
  const held = alerts.filter(a => a.pts < need);
  if (go.length) {
    await send([`알림: 큰 일 ${go.length}개. 바로 사고팔지 말고 읽어만 둬.`, ...go.slice(0, 6).map(a => a.text)], 2);
    go.forEach(a => { state.alerts[a.key] = Date.now(); });
  }
  // 수업 시간에 보류된 건 다음 실행 때 다시 보도록 표시하지 않음
  console.log(`지표 ${gaugeOk}/${GAUGES.length}개 받음, 새 뉴스 ${uniq.length}건, 트럼프 글 ${tpN}건, 영상 ${ytN}건, 일정 ${calN}건 / 보낸 알림 ${go.length}건, 보류 ${held.length}건`);   // 내용은 공개 로그에 안 찍어요

  // 상태 정리 (오래된 기록은 버림)
  state.news = [...new Set([...uniq.map(x => x.link), ...state.news])].slice(0, 1500);
  state.seen = [...new Set([...tp.scored.map(t => t.link), ...state.seen])].slice(0, 300);
  const week = Date.now() - 7 * 864e5;
  for (const k of Object.keys(state.alerts)) if (state.alerts[k] < week) delete state.alerts[k];
  if (!DRY) { fs.mkdirSync(path.dirname(B.STATE_FILE), { recursive: true }); fs.writeFileSync(B.STATE_FILE, JSON.stringify(state)); }
}

main().catch(e => { console.error(e); process.exit(1); });
