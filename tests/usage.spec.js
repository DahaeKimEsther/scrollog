// 설정 탭의 AI 사용 요금 카드: Claude 응답의 토큰 수로 요금을 계산해서 보여줘요
const { test, expect } = require('@playwright/test');
const { mockClaude, withApiKey, idle, send } = require('./helpers');

test('Claude 응답마다 토큰 수로 요금을 계산해 설정 탭에 보여준다', async ({ page }) => {
  await withApiKey(page);   // 기본 모델: Opus 5.5 (입력 $4, 출력 $20 / 100만 토큰)
  // 응답 1: 입력 2,000 · 출력 300 → $0.008 + $0.006 = $0.014
  // 응답 2: 입력 3,000 · 출력 200 → $0.012 + $0.004 = $0.016
  await mockClaude(page, [
    { reply: '안녕하세요', _usage: { input_tokens: 2000, output_tokens: 300 } },
    { reply: '그랬군요', _usage: { input_tokens: 3000, output_tokens: 200 } },
  ]);
  await page.goto('/');
  await idle(page);
  await send(page, '오늘 좀 피곤했어');

  await page.click('.tabbar button[data-tab="settings"]');
  const tiles = page.locator('#usage .tile');
  // 합계 $0.030 → 약 42원 (1달러 ≈ 1,400원)
  await expect(tiles.nth(0)).toContainText('$0.03');
  await expect(tiles.nth(0)).toContainText('약 42원');
  await expect(tiles.nth(0)).toContainText('응답 2번');
  await expect(tiles.nth(1)).toContainText('$0.03');
  await expect(page.locator('#usage svg rect[rx]')).toHaveCount(1);   // 오늘 막대 하나
});

test('API 키 없이 쓰면 요금이 $0 으로 보인다', async ({ page }) => {
  await page.goto('/');
  await idle(page);
  await page.click('.tabbar button[data-tab="settings"]');
  await expect(page.locator('#usage .tile').nth(0)).toContainText('$0');
  await expect(page.locator('#usage .tile').nth(0)).toContainText('응답 0번');
});
