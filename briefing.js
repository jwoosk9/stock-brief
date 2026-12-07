// 내 주식 브리핑 → 카카오톡 "나에게 보내기"
// signals.js(시장 전체 신호)와 따로, "내가 가진 종목"을 내 원칙(PRINCIPLES.md) 숫자 룰로 판단하고
// 뉴스·트럼프 발언을 점수로 바꿔 판단에 넣어요. 자동 주문 기능은 없어요.
//   node stock/briefing.js           → 전체 브리핑 (아침·밤)
//   node stock/briefing.js --watch   → 바뀐 게 있을 때만 짧게 (중간 시간대)
//   node stock/briefing.js --dry     → 카톡 안 보내고 화면에만 출력
const fs = require('fs');
const path = require('path');
const P = require('./policy.js');

const DIR = __dirname;
const UA = 'Mozilla/5.0';
const args = process.argv.slice(2);
const WATCH = args.includes('--watch');
const DRY = args.includes('--dry') || process.env.BRIEF_DRY === '1';
const STATE_FILE = path.join(DIR, '.state', 'state.json');   // GitHub 캐시에 저장 (공개 저장소에 안 올라감)
const REPORT_URL = 'https://finance.yahoo.com/';   // 카톡 버튼 (개인 정보 없는 페이지)

// 공개 저장소라 내 종목·원칙은 GitHub 비밀값(PORTFOLIO_JSON, PRINCIPLES_MD)에서 읽어요. 없으면 파일(테스트용).
// portfolio.enc(카카오 시크릿으로 암호화한 최신 보유 목록)가 있으면 비밀값보다 우선. 클라우드에서도 보유 목록을 고칠 수 있게
function encPortfolio() {
  try {
    const f = path.join(DIR, 'portfolio.enc');
    if (!fs.existsSync(f) || !process.env.KAKAO_CLIENT_SECRET) return '';
    const [iv, tag, e] = fs.readFileSync(f, 'utf8').trim().split('.').map(x => Buffer.from(x, 'base64'));
    const d = require('crypto').createDecipheriv('aes-256-gcm', kkKey(), iv); d.setAuthTag(tag);
    return Buffer.concat([d.update(e), d.final()]).toString('utf8');
  } catch (e) { console.log('portfolio.enc 못 읽음, 비밀값 사용'); return ''; }
}
const cfg = JSON.parse(encPortfolio() || process.env.PORTFOLIO_JSON || fs.readFileSync(path.join(DIR, fs.existsSync(path.join(DIR, 'portfolio.private.json')) ? 'portfolio.private.json' : 'portfolio.example.json'), 'utf8'));
const PRINCIPLES = process.env.PRINCIPLES_MD || (fs.existsSync(path.join(DIR, 'PRINCIPLES.private.md')) ? fs.readFileSync(path.join(DIR, 'PRINCIPLES.private.md'), 'utf8') : '');
const R = cfg.rules;
const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
state.seen = state.seen || []; state.last = state.last || {}; state.news = state.news || []; state.alerts = state.alerts || {};

// ---------- 공통 ----------
const pct = (a, b) => (b ? (a / b - 1) * 100 : 0);
const sgn = v => (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
const isKR = sym => /\.(KS|KQ)$/.test(sym);
const money = (v, sym) => (isKR(sym) ? Math.round(v).toLocaleString('ko-KR') + '원' : '$' + v.toFixed(2));
const kstNow = () => new Date(Date.now() + 9 * 3600e3);
const sleep = ms => new Promise(r => setTimeout(r, ms));
// 캐시에 종목 기호가 그대로 남지 않게 해시로 저장
const hk = sym => require('crypto').createHash('sha256').update('sb:' + sym).digest('hex').slice(0, 16);

async function chart(sym, range = '6mo') {
  for (const host of ['query1', 'query2']) {
    try {
      const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=1d`, { headers: { 'User-Agent': UA } });
      if (!r.ok) continue;
      const res = (await r.json()).chart.result[0];
      const c = res.indicators.quote[0].close.filter(x => x != null && x > 0);
      // 장중이면 마지막 값이 지금 가격
      if (res.meta && res.meta.regularMarketPrice) c[c.length - 1] = res.meta.regularMarketPrice;
      return c;
    } catch (e) { /* 다음 서버 */ }
  }
  return null;
}

function decodeXml(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();
}
async function rss(url, hours = 24) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!r.ok) return [];
    const xml = await r.text(), cut = Date.now() - hours * 3600e3, out = [];
    // RSS(<item>)와 Atom(<entry>, 유튜브) 둘 다
    for (const m of xml.matchAll(/<(?:item|entry)>([\s\S]*?)<\/(?:item|entry)>/g)) {
      const g = tag => { const x = m[1].match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)); return x ? decodeXml(x[1]) : ''; };
      const t = Date.parse(g('pubDate') || g('published'));
      if (t && t < cut) continue;
      out.push({ title: g('title'), desc: g('description'), link: g('link') || g('guid') || ((m[1].match(/<link[^>]*href="([^"]+)"/) || [])[1] || ''), t: t || Date.now() });
    }
    return out;
  } catch (e) { return []; }
}
const news = q => rss(`https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:1d')}&hl=ko&gl=KR&ceid=KR:ko`);
const trumpPosts = (hours = 24) => rss('https://www.trumpstruth.org/feed', hours);
// 정책 방향용: 최근 N일 뉴스 (한글 들어가면 한국판, 아니면 미국판 구글 뉴스)
const newsDays = (q, days) => rss(/[가-힣]/.test(q)
  ? `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:' + days + 'd')}&hl=ko&gl=KR&ceid=KR:ko`
  : `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:' + days + 'd')}&hl=en-US&gl=US&ceid=US:en`, days * 24);

function score(text) {
  const low = text.toLowerCase(); let s = 0; const hits = [];
  for (const [k, v] of Object.entries(cfg.keywords)) {
    // 영어는 단어 경계로 (deal이 dealer에 걸리지 않게), 한글은 포함 여부로
    const hit = /^[a-z ]+$/.test(k) ? new RegExp(`\\b${k}\\b`).test(low) : low.includes(k);
    if (hit) { s += v; hits.push(k); }
  }
  return { s, hits };
}
function scoreItems(items) {
  let total = 0; const scored = [];
  for (const it of items) { const { s, hits } = score(it.title + ' ' + (it.desc || '').slice(0, 400)); if (hits.length) { total += s; scored.push({ ...it, s, hits }); } }
  return { total, scored };
}

// ---------- 룰 판정 ----------
function judgeHolding(h, c, ev, weight, fx) {
  const px = c[c.length - 1], d1 = pct(px, c[c.length - 2]), d5 = pct(px, c[Math.max(0, c.length - 6)]);
  // avgKrw(원화 매입단가)가 있으면 환율까지 포함한 수익률 (토스 화면과 같은 방식)
  const pnl = h.avgKrw ? pct(px * (isKR(h.sym) ? 1 : fx), h.avgKrw) : h.avg ? pct(px, h.avg) : null, why = [];
  let v;
  if (pnl == null) { v = '평단 입력 필요'; }
  else if (pnl <= R.reviewPct && !h.why) { v = '재검토'; why.push(`${sgn(pnl)}로 재검토선 ${R.reviewPct}% 아래. 매수 이유 다시 쓰기`); }
  else if (pnl <= R.reviewPct) { v = '보유(이유 있음)'; why.push(`${sgn(pnl)}. 이유: ${h.why}. 물타기는 이유 다시 확인 후`); }
  else if (pnl >= R.reevalPct) { v = '남은 물량 재평가'; why.push(`${sgn(pnl)} ≥ ${R.reevalPct}%`); }
  else if (pnl >= R.halfTakePct) { v = '반익'; why.push(`${sgn(pnl)} ≥ ${R.halfTakePct}%. 절반 익절 구간`); }
  else { v = '보유'; why.push(`${sgn(pnl)}, 손익 구간 아님`); }
  if (!h.why && v !== '재검토') why.push('매수 이유 칸이 비어 있음 (원칙 1)');
  if (weight > R.maxWeightPct) why.push(`비중 ${weight.toFixed(0)}% > ${R.maxWeightPct}%. 추가매수 금지`);
  if (d1 >= R.chaseDayPct || d5 >= R.chase5dPct) why.push(`단기 급등(1일 ${sgn(d1)}, 5일 ${sgn(d5)}). 불타기 금지`);
  if (ev <= R.eventBlock) why.push(`이벤트 점수 ${ev}. 추가매수 보류`);
  return { ...h, px, d1, d5, pnl, value: px * h.qty, weight, v, why, ev };
}
function judgeWatch(w, c, ev, macro) {
  const px = c[c.length - 1], d1 = pct(px, c[c.length - 2]), d5 = pct(px, c[Math.max(0, c.length - 6)]);
  const ma = c.slice(-R.buyMa).reduce((a, b) => a + b, 0) / Math.min(R.buyMa, c.length);
  const buy = ma * (1 - R.buyDiscountPct / 100), why = [`${R.buyMa}일선 ${money(ma, w.sym)}`];
  let v;
  if (d1 >= R.chaseDayPct || d5 >= R.chase5dPct) { v = '추격금지'; why.push(`1일 ${sgn(d1)}, 5일 ${sgn(d5)}`); }
  else if (ev + macro <= R.eventBlock) { v = '매수 보류'; why.push(`이벤트 점수 종목 ${ev} + 시장 ${macro}`); }
  else if (px <= buy) { v = '예약가 도달'; why.push('원칙상 3번 중 1번분만'); }
  else { v = '대기'; }
  return { ...w, px, d1, buy, v, why, ev };
}

// ---------- 카카오톡 나에게 보내기 ----------
// 카카오 리프레시 토큰은 2달짜리고, 만료 1달 전부터 쓸 때마다 새 토큰이 나와요.
// 새 토큰은 클라이언트 시크릿에서 만든 열쇠로 AES-256-GCM 암호화해서 두 곳에 둬요.
//   1) GitHub 캐시 .state/kakao.enc  2) 저장소의 kakao.enc (워크플로가 커밋 → 캐시가 날아가도 안전, 저장소 활동도 생김)
// 열쇠(시크릿)는 GitHub Secrets에만 있어서, 공개 저장소의 암호문만으로는 못 풀어요.
const KAKAO_FILES = [path.join(DIR, '.state', 'kakao.enc'), path.join(DIR, 'kakao.enc')];
function kkKey() {
  return require('crypto').createHash('sha256').update('kk:' + (process.env.KAKAO_CLIENT_SECRET || '') + ':' + process.env.KAKAO_REST_KEY).digest();
}
function saveRefresh(rt) {
  const c = require('crypto'), iv = c.randomBytes(12), ci = c.createCipheriv('aes-256-gcm', kkKey(), iv);
  const enc = Buffer.concat([ci.update(rt, 'utf8'), ci.final()]);
  const body = JSON.stringify({ at: Date.now(), iv: iv.toString('base64'), tag: ci.getAuthTag().toString('base64'), d: enc.toString('base64') }) + '\n';
  for (const f of KAKAO_FILES) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); }
}
function loadRefresh() {
  // 두 곳 중 더 최근에 저장된 것
  let best = null;
  for (const f of KAKAO_FILES) {
    try {
      const o = JSON.parse(fs.readFileSync(f, 'utf8'));
      const de = require('crypto').createDecipheriv('aes-256-gcm', kkKey(), Buffer.from(o.iv, 'base64'));
      de.setAuthTag(Buffer.from(o.tag, 'base64'));
      const rt = Buffer.concat([de.update(Buffer.from(o.d, 'base64')), de.final()]).toString('utf8');
      if (!best || (o.at || 0) > best.at) best = { at: o.at || 0, rt };
    } catch { /* 없거나 못 풂 */ }
  }
  return best && best.rt;
}
async function refreshWith(key, rt) {
  const body = new URLSearchParams({ grant_type: 'refresh_token', client_id: key, refresh_token: rt });
  if (process.env.KAKAO_CLIENT_SECRET) body.set('client_secret', process.env.KAKAO_CLIENT_SECRET);
  const r = await fetch('https://kauth.kakao.com/oauth/token', { method: 'POST', body });
  return r.json();
}
let _kakaoAccess = null;
async function kakaoToken() {
  if (_kakaoAccess) return _kakaoAccess;
  const key = process.env.KAKAO_REST_KEY, secretRt = process.env.KAKAO_REFRESH_TOKEN;
  if (!key || !secretRt) return null;
  const cached = loadRefresh();
  let j = cached ? await refreshWith(key, cached) : {};
  if (!j.access_token) j = await refreshWith(key, secretRt);
  // 실패하면 실행이 빨간불(실패)로 끝나서 GitHub이 메일로 알려줘요. 그땐 README의 '카카오 다시 연결'대로 동의 한 번 다시.
  if (!j.access_token) throw new Error('카카오 토큰 갱신 실패(재동의 필요): ' + (j.error || '') + ' ' + (j.error_code || ''));
  // 리프레시 토큰은 만료 1달 전부터 새로 나와요. 새로 나오면 암호화해서 캐시에 저장해요.
  if (j.refresh_token) saveRefresh(j.refresh_token);
  _kakaoAccess = j.access_token;
  return j.access_token;
}
function chunk200(lines) {
  // 카카오 텍스트 메시지는 200자 제한이라 줄 단위로 나눠요
  const out = [''];
  for (const l of lines) {
    const line = l.length > 195 ? l.slice(0, 194) + '…' : l;
    if ((out[out.length - 1] + '\n' + line).length > 195) out.push('');
    out[out.length - 1] += (out[out.length - 1] ? '\n' : '') + line;
  }
  return out.filter(Boolean);
}
// 카톡은 메시지 하나에 200자가 한계라 maxParts개까지만 보내요 (중요한 것부터 앞에 둠)
async function send(lines, maxParts = 3) {
  const parts = chunk200(lines);
  const quiet = !!process.env.GITHUB_ACTIONS;   // 공개 로그에 내용 안 남기기
  if (DRY) { parts.forEach((p, i) => console.log(quiet ? `카톡 ${i + 1}/${parts.length} (${p.length}자)` : `--- 카톡 ${i + 1}/${parts.length} (${p.length}자)\n${p}`)); return; }
  const token = await kakaoToken();
  if (!token) { console.log(`[카카오 설정 없음] 보낼 메시지 ${parts.length}개` + (quiet ? '' : '\n' + parts.join('\n---\n'))); return; }
  for (const p of parts.slice(0, maxParts)) {
    const tpl = { object_type: 'text', text: p, link: { web_url: REPORT_URL, mobile_web_url: REPORT_URL }, button_title: '보기' };
    const r = await fetch('https://kapi.kakao.com/v2/api/talk/memo/default/send', {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: new URLSearchParams({ template_object: JSON.stringify(tpl) }),
    });
    if (!r.ok) throw new Error('카톡 전송 실패: HTTP ' + r.status);
    await sleep(800);
  }
  // 보낸 문구 확인용: 공개 로그라 암호화해서 남김 (카카오 시크릿 있는 사람만 풀 수 있음)
  if (quiet) {
    const c = require('crypto'), iv = c.randomBytes(12), ci = c.createCipheriv('aes-256-gcm', kkKey(), iv);
    const e = Buffer.concat([ci.update(parts.slice(0, maxParts).join('\n---\n'), 'utf8'), ci.final()]);
    console.log('SENT ' + [iv, ci.getAuthTag(), e].map(x => x.toString('base64')).join('.'));
  }
}

// ---------- 기존 신호 엔진(signals.js) 결과 같이 보기 ----------
function existingSignals() {
  try {
    const b = JSON.parse(fs.readFileSync(path.join(DIR, 'trades.json'), 'utf8'));
    const open = (b.trades || []).filter(t => t.status === 'open' && t.shown !== false).map(t => t.sym);
    return { open, valueTop: b.valueTop || [], longTop: b.longTop || [] };
  } catch (e) { return null; }
}

// ---------- main ----------
async function main() {
  const now = kstNow(), today = now.toISOString().slice(0, 10), hhmm = now.toISOString().slice(11, 16);

  // 시장
  const MACRO = [['^IXIC', '나스닥'], ['^GSPC', 'S&P500'], ['^KS11', '코스피'], ['KRW=X', '원달러']];
  const macro = [];
  for (const [s, n] of MACRO) { const c = await chart(s, '1mo'); if (c && c.length > 1) macro.push({ n, px: c[c.length - 1], d1: pct(c[c.length - 1], c[c.length - 2]) }); }
  const fx = (macro.find(m => m.n === '원달러') || {}).px || 1400;

  // 이벤트: 트럼프 + 시장 뉴스
  const trump = scoreItems(await trumpPosts());
  const mkt = scoreItems([...(await news('미국 증시')), ...(await news('코스피'))]);
  const macroEv = trump.total + mkt.total;

  // 종목별 뉴스 점수
  const all = [...cfg.holdings, ...cfg.watch];
  const nz = {};
  for (const s of all) nz[s.sym] = { items: await news(s.q || s.name.replace(/\(.*\)/, '')) };
  for (const s of all) Object.assign(nz[s.sym], scoreItems(nz[s.sym].items));

  // 보유
  const prices = {};
  for (const s of all) prices[s.sym] = await chart(s.sym);
  const won = h => (prices[h.sym] ? prices[h.sym].at(-1) * h.qty * (isKR(h.sym) ? 1 : fx) : 0);
  const cashWon = (cfg.cashUsd || 0) * fx;
  const total = (cfg.holdings.reduce((a, h) => a + won(h), 0) + cashWon) || 1;
  const holds = cfg.holdings.filter(h => prices[h.sym]).map(h => judgeHolding(h, prices[h.sym], nz[h.sym].total, won(h) / total * 100, fx));
  const watches = cfg.watch.filter(w => prices[w.sym]).map(w => judgeWatch(w, prices[w.sym], nz[w.sym].total, macroEv));
  const cost = cfg.holdings.reduce((a, h) => a + (h.avgKrw ? h.avgKrw * h.qty : h.avg ? h.avg * h.qty * (isKR(h.sym) ? 1 : fx) : 0), 0);
  const stockWon = total - cashWon;
  const nReview = holds.filter(x => x.v === '재검토').length;
  const cashLine = cfg.cashUsd ? `현금 $${cfg.cashUsd} (${(cashWon / total * 100).toFixed(0)}%). 원칙 8: 넣을 땐 한 번 최대 $${Math.floor(cfg.cashUsd / 3)}` : '';
  const ex = existingSignals();

  // 정책 방향 (전체 브리핑 때만, 7일 뉴스 + 트럼프 글)
  let themes = [], expo = [], cands = [];
  if (!WATCH) {
    themes = await P.analyzePolicy({ fetchNews: newsDays, trump: await trumpPosts(168) });
    expo = P.exposure(themes.filter(t => t.state !== '팽팽함'), cfg.holdings);
    cands = await P.candidates(themes, sym => chart(sym, '3mo'), R, new Set(all.map(x => x.sym)));
  }

  // ----- 정리 페이지 (BRIEFING.md) -----
  const M = [`# 내 주식 브리핑 ${today} ${hhmm} (한국 시간)`, '', '> 판단 보조 자료예요. 매매 결정은 직접 해요. 자동 주문 없음.', ''];
  M.push('## 한 줄 결론', '', [...holds, ...watches].map(x => `**${x.name}: ${x.v}**`).join(' · ') || '종목 없음', '');
  M.push('## 시장', '', macro.map(m => `- ${m.n} ${m.px.toLocaleString('en-US', { maximumFractionDigits: 2 })} (${sgn(m.d1)})`).join('\n'),
    `- 이벤트 점수: 트럼프 ${trump.total} + 시장 뉴스 ${mkt.total} = **${macroEv}** (기준 ${R.eventBlock} 이하면 신규매수 보류)`, '');
  M.push(`## 보유 (주식 평가액 약 ${Math.round(stockWon).toLocaleString('ko-KR')}원${cost ? `, 주식 전체 ${sgn(pct(stockWon, cost))}` : ''})`, '', cashLine, nReview ? `재검토 ${nReview}종목: portfolio.json의 why 칸에 매수 이유를 쓰면 "보유(이유 있음)"으로 바뀌어요. 못 쓰는 종목이 정리 후보예요.` : '', '',
    '| 종목 | 현재가 | 전일비 | 수익률 | 비중 | 뉴스점수 | 결론 | 근거 |', '|---|---|---|---|---|---|---|---|');
  holds.forEach(x => M.push(`| ${x.name} | ${money(x.px, x.sym)} | ${sgn(x.d1)} | ${x.pnl == null ? '-' : sgn(x.pnl)} | ${x.weight.toFixed(0)}% | ${x.ev} | **${x.v}** | ${x.why.join(' / ')} |`));
  if (holds.length < 3) M.push('', `⚠️ 보유 ${holds.length}종목. 원칙 2(최소 3종목) 미달.`);
  if (watches.length) {
    M.push('', '## 관심', '', '| 종목 | 현재가 | 전일비 | 예약매수가 | 결론 | 근거 |', '|---|---|---|---|---|---|');
    watches.forEach(x => M.push(`| ${x.name} | ${money(x.px, x.sym)} | ${sgn(x.d1)} | ${money(x.buy, x.sym)} | **${x.v}** | ${x.why.join(' / ')} |`));
  }
  if (themes.length) {
    M.push('', '## 정책 방향 (최근 2일 vs 이전 5일)', '', '| 정책 | 방향 | 변화 | 최근2일 강:완 | 이전5일 | 근거 | 수혜 | 피해 |', '|---|---|---|---|---|---|---|---|');
    themes.forEach(t => M.push(`| ${t.name} | ${t.state} | ${t.change || '-'} | ${t.recent.up}:${t.recent.down} | ${t.prior.up}:${t.prior.down} | ${t.evidence.slice(0, 80)} | ${t.winners.join(', ')} | ${t.losers.join(', ')} |`));
    if (cands.length) M.push('', '### 관심 후보', '', ...cands.map(c => `- ${c.sym} (${c.theme} ${c.side}): **${c.v}**, ${c.why}`));
  }
  M.push('', '## 트럼프 발언 (24시간, 키워드 걸린 것만)', '');
  if (trump.scored.length) trump.scored.slice(0, 8).forEach(t => M.push(`- [${t.s > 0 ? '+' : ''}${t.s}] ${t.title.slice(0, 160)} (${t.hits.join(', ')}) [원문](${t.link})`));
  else M.push('- 없음');
  M.push('', '## 종목 뉴스', '');
  for (const s of all) {
    M.push(`### ${s.name} (점수 ${nz[s.sym].total})`);
    nz[s.sym].items.slice(0, 4).forEach(it => M.push(`- [${it.title}](${it.link})`));
    if (!nz[s.sym].items.length) M.push('- 24시간 내 뉴스 없음');
  }
  if (ex) {
    const mine = new Set(all.map(s => s.sym));
    M.push('', '## 기존 신호 엔진과 겹치는 것', '',
      `- 단타 신호 보유 중: ${ex.open.join(', ') || '없음'}`, `- 저평가 TOP3: ${ex.valueTop.join(', ') || '-'}`, `- 장기(안전) TOP3: ${ex.longTop.join(', ') || '-'}`,
      `- 내 종목 중 저평가/장기 목록에 있는 것: ${all.filter(s => [...ex.valueTop, ...ex.longTop].includes(s.sym)).map(s => s.name).join(', ') || '없음'}`,
      '- 시장 전체 신호는 [REPORT.md](REPORT.md)');
    void mine;
  }
  M.push('', '## 내 원칙', '', PRINCIPLES.replace(/^# .*\n/, ''));
  // 공개 저장소라 정리 페이지는 커밋하지 않고 실행 로그(Actions 요약)에만 남겨요
  // 공개 저장소는 실행 로그도 누구나 볼 수 있어서, 종목·평단이 들어간 내용은 로그에 절대 안 찍어요 (PC에서 돌릴 때만 파일로)
  if (!process.env.GITHUB_ACTIONS) fs.writeFileSync(path.join(DIR, 'BRIEFING.local.md'), M.join('\n'));

  // ----- 카톡 -----
  const newTrump = trump.scored.filter(t => !state.seen.includes(t.link));
  const L = [];
  const nm = n => n.replace(/\(.*\)/, '').trim();
  // 받침 있으면 a, 없으면 b (이/가, 은/는)
  const j = (w, a, b2) => { const c = w.trim().charCodeAt(w.trim().length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? w + a : w + b2; };
  const r0 = x => Math.abs(Math.round(x));
  if (!WATCH) {
    // 중학생도 알 수 있게: 첫 줄은 오늘 할 일 하나, 그다음 이유 한두 문장, 기호·약어 없이
    const live = themes.filter(t => t.state !== '팽팽함');
    const max = cfg.cashUsd ? Math.floor(cfg.cashUsd / 3) : 0;
    const blocked = macroEv <= R.eventBlock;
    const sell = holds.find(x => x.v === '남은 물량 재평가') || holds.find(x => x.v === '반익');
    // 12/7 사용자 결정: 손실 중인 종목은 전부 정리. exitBelowPct(기본 0%)보다 낮으면 정리 대상
    // 정리 대상 목록은 rules.exitBelowPct를 넣었을 때만 (12/7 사용자가 손실 3종목은 남겨 둠)
    const exits = R.exitBelowPct == null ? [] : holds.filter(x => x.pnl != null && x.pnl < R.exitBelowPct).sort((a, b) => a.pnl - b.pnl);
    const reviews = holds.filter(x => x.v === '재검토');
    // 정책 흐름마다 실제 종목 이름 붙이기
    const who = t => {
      const w = t.winners.slice(0, 3).map(P.ko), l = t.losers.slice(0, 3).map(P.ko);
      return (w.length ? ` 유리한 종목은 ${j(w.join(', '), '이야', '야')}.` : '') + (l.length ? ` 불리한 종목은 ${j(l.join(', '), '이야', '야')}.` : '');
    };
    const wBuy = watches.find(x => x.v === '예약가 도달');
    const cBuy = cands.find(c => c.v === '분할 1차 가능');
    let used = null;
    if (exits.length) {
      L.push(`오늘 할 일: 팔기, 정리하기로 한 ${exits.map(x => nm(x.name)).join(', ')}`);
      L.push('손실 중인 종목은 정리하기로 정했지. 한 번에 팔든 나눠 팔든 괜찮은데, 정한 일은 미루지 않는 게 좋아.');
      if (today.slice(5, 7) === '12') L.push('올해 해외주식으로 번 돈이 있으면 12월 마지막 주 전에 팔아야 그 이익에서 이번 손실이 빠져서 세금이 줄어(손익통산).');
      if (sell) L.push(`그리고 ${j(nm(sell.name), '은', '는')} 산 값보다 ${r0(sell.pnl)}% 올라서 원칙대로 절반 팔 차례야.`);
    } else if (sell) {
      L.push(`오늘 할 일: 팔기, ${nm(sell.name)} 절반`);
      L.push(`산 값보다 ${r0(sell.pnl)}% 올랐어. 네 원칙대로 ${R.halfTakePct}% 넘게 오르면 절반은 팔아서 번 돈을 챙겨 둬.`);
    } else if (!blocked && wBuy && max) {
      L.push(`오늘 할 일: 사기, ${nm(wBuy.name)} 조금, ${max}달러 이하로`);
      L.push(`네가 사고 싶다고 적어 둔 종목이 최근 ${R.buyMa}일 평균 가격보다 ${R.buyDiscountPct}% 넘게 싸졌어. 한 번에 다 사지 말고 세 번에 나눠 사는 것 중 첫 번째야.`);
    } else if (!blocked && cBuy && max) {
      used = live.find(t => t.name === cBuy.theme);
      L.push(`오늘 할 일: 사기, ${P.koLong(cBuy.sym)} 조금, ${max}달러 이하로`);
      L.push(`${used ? used.easy + ' 흐름에서 유리한 쪽이고, ' : ''}최근 20일 평균 가격보다 ${r0(cBuy.gap)}% 싸. 사기 전에 이 회사가 3년 뒤 왜 더 커질지 한 줄 써 보고, 못 쓰면 사지 마.`);
    } else {
      L.push('오늘 할 일: 기다리기. 안 사고 안 팔아도 돼');
      if (blocked) L.push('오늘은 시장에 나쁜 뉴스가 많아. 이런 날 새로 사면 더 떨어질 때 버티기 힘들어서 쉬는 게 원칙이야.');
      else if (live.length) {
        used = live[0];
        const hot = cands.filter(c => c.theme === used.name);
        const high = hot.some(c => c.v === '추격금지' || c.v === '눌림 대기');
        L.push(`${used.say}${who(used)} ${high ? '다만 관련 주식이 이미 많이 올라서 지금 사면 비싸게 사는 거야. 좀 내려올 때까지 기다려.' : '다만 관련 주식이 아직 평소 가격 근처라 싸게 살 자리는 아니야.'}`);
      } else L.push('정책 쪽으로 크게 바뀐 뉴스가 없어. 이런 날은 아무것도 안 하는 게 제일 좋아.');
    }
    if (reviews.length && !exits.length) L.push(`${j(reviews.map(x => nm(x.name)).join(', '), '은', '는')}${reviews.length > 1 ? ' 모두' : ''} 25% 넘게 손실이고 산 이유가 안 적혀 있어. 원칙 5번대로 이유를 다시 써 보고, 못 쓰면 오를 때 조금씩 줄여. 그 전엔 더 사지 마.`);
    // 내 종목에 걸린 정책 (최대 2개)
    expo.slice(0, 2).forEach(e => {
      const good = themes.filter(t => e.plus.includes(t.name)).map(t => t.easy), bad = themes.filter(t => e.minus.includes(t.name)).map(t => t.easy);
      if (good.length) L.push(`네 ${nm(e.name)}에는 요즘 ${good.join(', ')} 흐름이 유리해.`);
      if (bad.length) L.push(`네 ${nm(e.name)}에는 요즘 ${bad.join(', ')} 흐름이 불리해. 당장 팔 일은 아니고 지켜보면 돼.`);
    });
    // 위에서 안 쓴 흐름 하나 더
    const other = live.find(t => t !== used);
    if (other && chunk200([...L, `참고로 ${other.say}${who(other)}`]).length <= 3) L.push(`참고로 ${other.say}${who(other)}`);
    // 마무리 문구 때문에 카톡이 하나 더 늘면 생략 (메시지 적게)
    if (chunk200([...L, '참고용이야. 주문은 네가 직접 판단해서 해.']).length === chunk200(L).length) L.push('참고용이야. 주문은 네가 직접 판단해서 해.');
  } else {
    // 중간 시간대: 바뀐 것만
    for (const x of holds) {
      const prev = state.last[hk(x.sym)];
      if (prev && Math.abs(pct(x.px, prev.px)) >= R.watchMovePct) L.push(`네 ${j(nm(x.name), '이', '가')} 지난번 알림 때보다 ${r0(pct(x.px, prev.px))}% ${x.px > prev.px ? '올랐어' : '떨어졌어'}.`);
    }
    for (const x of watches) { const prev = state.last[hk(x.sym)]; if (prev && prev.v !== x.v && x.v === '예약가 도달') L.push(`사고 싶다고 적어 둔 ${j(nm(x.name), '이', '가')} 살 만한 가격까지 내려왔어.`); }
    newTrump.filter(t => Math.abs(t.s) >= R.watchEventScore).slice(0, 2).forEach(t => L.push(`트럼프가 주가에 ${t.s > 0 ? '좋은' : '나쁜'} 쪽 글을 새로 올렸어. ${t.title.slice(0, 90)}`));
    if (L.length) L.unshift('알림: 바뀐 게 있어. 바로 사고팔지 말고 읽어만 둬.');
  }
  if (L.length) await send(L); else console.log('바뀐 것 없음, 카톡 안 보냄');

  // 상태 저장 (다음 --watch 비교용)
  [...holds, ...watches].forEach(x => { state.last[hk(x.sym)] = { v: x.v, px: x.px }; });
  state.seen = [...new Set([...trump.scored.map(t => t.link), ...state.seen])].slice(0, 200);
  if (!DRY) { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1)); }
}

module.exports = { newsDays, hk, judgeHolding, judgeWatch, score, scoreItems, chunk200, chart, rss, news, trumpPosts, send, kstNow, pct, sgn, cfg, state, STATE_FILE, REPORT_URL };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
