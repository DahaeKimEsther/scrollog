// 지난 기록 탭: 오늘 대화를 시작하면 저장 전에도 오늘 날짜 항목이 "작성 중"으로 보여요
const { test, expect } = require('@playwright/test');
const { idle, send } = require('./helpers');

test('오늘 대화를 시작하면 지난 기록에 "작성 중" 항목이 생기고, 저장하면 일반 기록이 된다', async ({ page }) => {
  await page.goto('/');
  await idle(page);

  // 대화만 시작한 상태
  await page.click('.tabbar button[data-tab="history"]');
  const live = page.locator('#history button.live');
  await expect(live).toHaveCount(1);
  await expect(live).toContainText('작성 중');
  await expect(page.locator('#history-empty')).toBeHidden();

  // 기분과 시간을 말하면 작성 중 항목에도 반영
  await page.click('.tabbar button[data-tab="today"]');
  await page.locator('.chip', { hasText: '🙂 좋음' }).click();
  await send(page, '3시간');
  await page.click('.tabbar button[data-tab="history"]');
  await expect(live).toContainText('🙂');
  await expect(live).toContainText('3시간');

  // 저장 전 내용은 통계에 들어가지 않음
  await page.click('.tabbar button[data-tab="stats"]');
  await expect(page.locator('#stats')).toContainText('기록이 없어요');

  // 작성 중 항목을 누르면 대화로 돌아감
  await page.click('.tabbar button[data-tab="history"]');
  await live.click();
  await expect(page.locator('#chat-view')).toBeVisible();

  // 저장하면 작성 중 표시가 사라지고 일반 기록 하나만 남음
  await send(page, '건너뛰기');
  await send(page, '건너뛰기');
  await page.locator('.summary button', { hasText: '저장' }).click();
  await page.click('.tabbar button[data-tab="history"]');
  await expect(page.locator('#history button.live')).toHaveCount(0);
  await expect(page.locator('#history button')).toHaveCount(1);
  await expect(page.locator('#history button')).toContainText('3시간');
});
