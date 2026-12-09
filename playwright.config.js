// Playwright 설정: 아이폰 13 화면의 사파리 엔진(WebKit)으로 앱을 띄워 테스트해요.
// 실행: npm test   /  결과 보기: npm run report
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  timeout: 30_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    // BASE_URL 을 주면 다른 곳에 띄운 버전(예: 예전 커밋)을 테스트해요
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:8799/',
    // 결과 보고서에서 단계별 화면을 볼 수 있도록 모두 기록해요
    trace: 'on',
    video: 'on',
    screenshot: 'on',
    // 서비스 워커가 있으면 가짜 API 응답이 적용되지 않아서 꺼둬요
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'iPhone 13', use: { ...devices['iPhone 13'] } },
  ],
  webServer: process.env.BASE_URL ? undefined : {
    // 테스트 전용 포트(8799)에서 매번 새 서버를 띄워요. 서버 설명은 tests/server.js 를 보세요.
    command: 'node tests/server.js 8799',
    url: 'http://127.0.0.1:8799/',
    reuseExistingServer: false,
    stderr: 'ignore',   // 서버 접속 기록은 숨겨요
  },
});
