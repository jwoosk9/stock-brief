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
  ['^VIX', '공포지수 VIX', { pct: 15, level: 25 }, 'pt'],
  ['^TNX', '미국 10년물 금리', { abs: 0.12 }, '%'],
  ['DX-Y.NYB', '달러지수', { pct: 0.8 }, ''],
  ['BTC-USD', '비트코인', { pct: 6 }, '$'],
  ['CL=F', '유가(WTI)', { pct: 5 }, '$'],
  ['^IXIC', '나스닥', { pct: 2 }, ''],
  ['^GSPC', 'S&P500', { pct: 1.5 }, ''],
  ['KRW=X', '원달러', { pct: 1 }, '원'],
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
  for (const [sym, name, th] of GAUGES) {
    const c = await chart(sym, '1mo');
    if (!c || c.length < 2) continue;
    gaugeOk++;
    const px = c.at(-1), prev = c.at(-2), d = pct(px, prev), dAbs = px - prev;
    let hit = false;
    if (th.pct && Math.abs(d) >= th.pct) hit = true;
    if (th.abs && Math.abs(dAbs) >= th.abs) hit = true;
    if (th.level && px >= th.level && prev < th.level) hit = true;
    if (hit) add(th.level && px >= th.level ? 4 : 3, `g:${sym}:${day}:${Math.sign(d)}`,
      `📉 ${name} ${px.toFixed(2)} (${th.abs ? (dAbs >= 0 ? '+' : '') + dAbs.toFixed(2) + 'p' : sgn(d)})`);
  }

  // 2) 내 종목 급변 (지난 확인 대비 ±7% 또는 하루 ±10%)
  for (const h of cfg.holdings) {
    const c = await chart(h.sym, '1mo');
    if (!c || c.length < 2) continue;
    const px = c.at(-1), d1 = pct(px, c.at(-2)), prev = state.last[hk(h.sym)];
    if (Math.abs(d1) >= 10) add(4, `h:${h.sym}:${day}`, `⚠️ ${h.name} 하루 ${sgn(d1)}`);
    else if (prev && Math.abs(pct(px, prev.px)) >= 7) add(3, `h7:${h.sym}:${day}`, `⚠️ ${h.name} 지난 확인 대비 ${sgn(pct(px, prev.px))}`);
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
    if (items.length >= 4) add(items.length >= 8 ? 5 : 3, `n:${w}:${day}`, `📰 "${w}" 기사 ${items.length}건: ${items[0].title.slice(0, 80)}`);
  }
  const { scored } = scoreItems(uniq);
  scored.filter(x => x.mine && x.s <= -3).slice(0, 2).forEach(x => add(3, `m:${x.link}`, `📰 ${x.mine} 악재 [${x.s}] ${x.title.slice(0, 80)}`));

  // 4) 트럼프 새 글
  const tpRaw = await trumpPosts(), tpN = tpRaw.length;
  const tp = scoreItems(tpRaw);
  tp.scored.filter(t => !state.seen.includes(t.link) && Math.abs(t.s) >= 3)
    .forEach(t => add(Math.abs(t.s) >= 5 ? 5 : 3, `t:${t.link}`, `🇺🇸 트럼프 [${t.s}] ${t.title.slice(0, 90)}`));

  // 4-2) 정책 방향 전환: 7일 뉴스로 본 정책 쏠림이 뒤집히면 경보 (주제마다 3일에 한 번)
  const themes = await P.analyzePolicy({ fetchNews: B.newsDays, trump: await trumpPosts(168) });
  state.policy = state.policy || {};
  for (const t of themes) {
    const before = state.policy[t.id];
    if (t.change === '방향 전환' || (before && t.state !== '팽팽함' && before !== '팽팽함' && before !== t.state)) {
      const mine = cfg.holdings.filter(h => t.winners.includes(h.sym) || t.losers.includes(h.sym)).map(h => `${h.name}${t.winners.includes(h.sym) ? ' 수혜' : ' 피해'}`);
      add(mine.length ? 5 : 4, `p:${t.id}:${t.state}:${Math.floor(Date.now() / (3 * 864e5))}`,
        `🧭 ${t.name} 방향 전환 → ${t.state}. 수혜 ${t.winners.join('·') || '-'} / 피해 ${t.losers.join('·') || '-'}${mine.length ? '. 내 종목: ' + mine.join(', ') : ''}`);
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
        add(3, `y:${v.link}`, `▶ ${ch} 새 영상: ${v.title.slice(0, 70)}${tags.length ? ' [' + tags.join('·') + ']' : ''}\n${v.link}`);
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
      const kst = new Date(e.t + 9 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');
      add(3, `c:${e.title}:${e.t}`, `🗓 ${kst} ${e.title} (예상 ${e.forecast || '-'}, 이전 ${e.previous || '-'})`);
    }
  }

  // ---------- 보낼지 결정 ----------
  const night = hour < 7;   // 자는 시간엔 정말 큰 것만
  const need = classTime || night ? 5 : 3;
  const go = alerts.filter(a => a.pts >= need).sort((a, b) => b.pts - a.pts);
  const held = alerts.filter(a => a.pts < need);
  if (go.length) {
    await send([`⚡ ${hhmm} 큰 변화 ${go.length}건`, ...go.slice(0, 8).map(a => a.text),
      '자세한 건 다음 브리핑·메일 분석에서. 바로 매매하지 말기.']);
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
