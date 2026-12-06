# stock-brief

개인용 주식 감시·브리핑 봇. GitHub Actions(공개 저장소라 무료)에서 3시간마다 돌아가요.
보유 종목·원칙·토큰은 저장소에 없고 GitHub 비밀값(Secrets)에만 있어요. 자동 주문 기능 없음.

- `monitor.js`: 3시간마다 지표(VIX, 10년물 금리, 달러, 비트코인, 유가, 지수)·내 종목·뉴스·트럼프 글·경제 일정 감시. 큰 변화만 카톡 (평일 10~14시, 밤 0~7시엔 아주 큰 것만)
- `briefing.js`: 한국 07:30, 22:30 전체 브리핑 (종목별 원칙 판단 + 이벤트 점수)
- `kakao-setup.js`: 카카오 "나에게 보내기" 처음 연결

비밀값: PORTFOLIO_JSON, PRINCIPLES_MD, KAKAO_REST_KEY, KAKAO_REFRESH_TOKEN, (KAKAO_CLIENT_SECRET). 카카오 새 리프레시 토큰은 클라이언트 시크릿으로 암호화해 캐시에 저장(GH_PAT 불필요)
형식 예시는 `portfolio.example.json`.
