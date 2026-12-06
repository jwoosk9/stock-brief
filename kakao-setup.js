// 카카오 처음 연결할 때 한 번만 써요. 리프레시 토큰(약 2달짜리 열쇠)을 받아요.
//   1) node stock/kakao-setup.js REST키           → 로그인 주소가 나와요. 브라우저로 열고 동의
//   2) 주소창이 https://localhost/?code=XXXX 로 바뀌면 XXXX를 복사
//   3) node stock/kakao-setup.js REST키 XXXX      → refresh_token이 나와요. GitHub 비밀값 KAKAO_REFRESH_TOKEN에 넣기
const [key, code, secret] = process.argv.slice(2);
const REDIRECT = 'https://localhost';
if (!key) { console.log('사용법: node stock/kakao-setup.js REST키 [code]'); process.exit(1); }
if (!code) {
  console.log('아래 주소를 브라우저에 붙여넣고 동의하세요:\n');
  console.log(`https://kauth.kakao.com/oauth/authorize?client_id=${key}&redirect_uri=${encodeURIComponent(REDIRECT)}&response_type=code&scope=talk_message`);
  process.exit(0);
}
(async () => {
  const body = new URLSearchParams({ grant_type: 'authorization_code', client_id: key, redirect_uri: REDIRECT, code });
  if (secret) body.set('client_secret', secret);
  const j = await (await fetch('https://kauth.kakao.com/oauth/token', { method: 'POST', body })).json();
  if (!j.refresh_token) { console.log('실패:', j); process.exit(1); }
  console.log('\nKAKAO_REFRESH_TOKEN 에 넣을 값:\n' + j.refresh_token);
  const t = { object_type: 'text', text: '✅ 주식 브리핑 카톡 연결 성공', link: { web_url: 'https://github.com', mobile_web_url: 'https://github.com' } };
  const r = await fetch('https://kapi.kakao.com/v2/api/talk/memo/default/send', { method: 'POST', headers: { Authorization: 'Bearer ' + j.access_token }, body: new URLSearchParams({ template_object: JSON.stringify(t) }) });
  console.log(r.ok ? '카톡 나와의 채팅에 테스트 메시지 보냈어요.' : '테스트 전송 실패: ' + await r.text());
})();
