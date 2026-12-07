# stock-brief

개인용 주식 감시·브리핑 봇. GitHub Actions(공개 저장소라 무료)에서 3시간마다 돌아가요.
보유 종목·원칙·토큰은 저장소에 없고 GitHub 비밀값(Secrets)에만 있어요. 자동 주문 기능 없음.

- `policy.js`: 정책 방향 엔진. 금리·관세·반도체 통제·AI 투자·에너지·방산·약가·가상자산·빅테크 규제·재정 10개 주제의 최근 7일 뉴스와 트럼프 글을 "강화/완화" 단어로 세서, 최근 2일과 이전 5일을 비교해 방향·가속·전환을 판단. 방향이 뚜렷한 주제의 수혜·피해 종목, 내 보유 종목 영향, 원칙(추격금지·20일선)에 맞는 관심 후보까지 뽑아요.
- `monitor.js`: 3시간마다 지표(VIX, 10년물 금리, 달러, 비트코인, 유가, 지수)·내 종목·큰 사고 뉴스·트럼프 글·경제 일정·정책 방향 전환 감시. 큰 변화만 카톡 (평일 10~14시, 밤 0~7시엔 아주 큰 것만)
- `briefing.js`: 한국 07:30, 22:30 정책 방향 브리핑 (움직이는 정책 → 근거 → 수혜/피해 → 관심 후보 → 내 종목 판정)
- `kakao-setup.js`: 카카오 "나에게 보내기" 처음 연결

비밀값: PORTFOLIO_JSON, PRINCIPLES_MD, KAKAO_REST_KEY, KAKAO_CLIENT_SECRET, KAKAO_REFRESH_TOKEN.
형식 예시는 `portfolio.example.json`.

## 카카오 토큰 자동 유지

카카오 리프레시 토큰은 2달짜리이고 만료 1달 전부터 새로 나와요. 새 토큰은 클라이언트 시크릿으로 만든 열쇠로 암호화(AES-256-GCM)해서
GitHub 캐시와 저장소의 `kakao.enc` 두 곳에 저장해요. 열쇠는 Secrets에만 있어서 공개된 암호문만으로는 못 풀어요.
이 커밋이 한 달에 한 번쯤 생겨서 "60일 무활동이면 예약 실행 정지" 규칙도 피하고, 매월 1일엔 워크플로 유지 신호도 따로 보내요.

## 카카오 다시 연결 (실행이 "카카오 토큰 갱신 실패"로 빨간불일 때만)

1. 브라우저에서 `https://kauth.kakao.com/oauth/authorize?client_id=<REST키>&redirect_uri=https%3A%2F%2Fdevelopers.kakao.com%2Foauth&response_type=code&scope=talk_message` 열고 전체 동의
2. 넘어간 주소의 `code=` 값으로 토큰 받기 (`kakao-setup.js` 참고, redirect_uri는 위 주소)
3. 받은 refresh_token을 Secrets의 KAKAO_REFRESH_TOKEN에 덮어쓰기
