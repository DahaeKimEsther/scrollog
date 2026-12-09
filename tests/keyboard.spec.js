// 입력 중에는 하단 탭바를 숨기고, 입력창이 화면 맨 아래에 붙어요 (메신저 앱처럼)
const { test, expect } = require('@playwright/test');
const { idle } = require('./helpers');

test('입력칸을 누르면 탭바가 숨고, 입력이 끝나면 다시 보인다', async ({ page }) => {
  await page.goto('/');
  await idle(page);
  const tabbar = page.locator('.tabbar');
  await expect(tabbar).toBeVisible();

  await page.locator('#chat-input').click();
  await expect(tabbar).toBeHidden();

  // ↑ 버튼으로 보내도 입력 상태가 유지된다 (키보드가 내려가지 않음)
  await page.keyboard.type('안녕');
  await page.click('#chat-send');
  await expect(page.locator('.msg.me').last()).toHaveText('안녕');
  await expect(page.locator('#chat-input')).toBeFocused();
  await expect(tabbar).toBeHidden();

  // 입력칸 밖(대화 내용)을 누르면 다시 보인다
  await page.locator('#chat-log').click({ position: { x: 10, y: 10 } });
  await expect(tabbar).toBeVisible();
});

test('설정의 API 키 입력칸에서도 탭바가 숨는다', async ({ page }) => {
  await page.goto('/');
  await page.click('.tabbar button[data-tab="settings"]');
  await page.locator('#api-key').click();
  await expect(page.locator('.tabbar')).toBeHidden();
  // 모델 고르기(선택 상자)는 키보드가 아니라서 탭바가 숨지 않아도 되지만, 입력칸에서 옮겨가면 다시 보인다
  await page.locator('h1#h-settings').click();
  await expect(page.locator('.tabbar')).toBeVisible();
});
