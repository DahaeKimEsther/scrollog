// 문제: Claude 와 대화할 때마다 메모가 조금씩 고쳐지면서, 요약 카드가 대화 내역에 계속 새로 떴어요.
// 기대: 저장 전에는 카드가 하나만 있고 그 자리에서 내용이 바뀌어요. 저장 후에는 카드 없이 자동 저장돼요.
const { test, expect } = require('@playwright/test');
const { mockClaude, withApiKey, idle, send, savedEntry } = require('./helpers');

// 실제 Claude 처럼 매번 done=true 를 주면서 메모를 조금씩 고쳐 쓰는 응답
const notes = ['평범한 하루', '평범했지만 조금 외로웠던 하루', '외로웠고 친구 생각이 난 하루', '외로웠지만 산책하며 마음을 달랜 하루', '산책 후 조금 나아진 하루'];
const replies = [
  { reply: '안녕하세요! 오늘 하루 어땠어요?', quick_replies: ['😐 보통'] },
  ...notes.map((note, i) => ({ reply: `그랬군요 (${i + 1})`, quick_replies: ['응'], mood: 3, minutes: 120, note, done: true })),
];

test('대화할 때마다 메모가 바뀌어도 요약 카드는 하나만 뜬다', async ({ page }) => {
  await withApiKey(page);
  await mockClaude(page, replies);
  await page.goto('/');
  await idle(page);
  await expect(page.locator('#chat-engine')).toHaveText('Claude');

  await send(page, '보통이었고 2시간 썼어');
  await send(page, '좀 외로웠어');
  await send(page, '친구 생각이 났어');

  // 저장 전: 카드는 하나, 내용은 최신 메모
  await expect(page.locator('.msg.summary')).toHaveCount(1);
  await expect(page.locator('.summary dd').nth(3)).toHaveText(notes[2]);
  await expect(page.locator('.chip', { hasText: '💾 저장' })).toBeVisible();

  await page.locator('.chip', { hasText: '💾 저장' }).click();
  expect((await savedEntry(page)).note).toBe(notes[2]);

  // 저장 후: 메모가 또 바뀌어도 새 카드가 뜨지 않고, 자동 저장된다
  await send(page, '산책했어');
  await send(page, '좀 나아졌어');
  await expect(page.locator('.msg.summary')).toHaveCount(1);
  expect((await savedEntry(page)).note).toBe(notes[4]);
  // 메모만 바뀐 경우에는 "기록을 고쳤어요" 안내도 뜨지 않는다
  await expect(page.locator('.msg.sys', { hasText: '기록을 고쳤어요' })).toHaveCount(0);
});

test('저장 후 기분이나 시간이 바뀌면 한 줄로 알려주고 자동 저장한다', async ({ page }) => {
  await withApiKey(page);
  await mockClaude(page, [
    { reply: '오늘 어땠어요?' },
    { reply: '정리했어요', mood: 3, minutes: 120, note: '평범', done: true },
    { reply: '사실 더 힘들었군요', mood: 2, minutes: 150, note: '평범했지만 사실 힘들었음', done: true },
  ]);
  await page.goto('/');
  await send(page, '보통, 2시간');
  await page.locator('.chip', { hasText: '💾 저장' }).click();
  await send(page, '사실 더 힘들었고 2시간 반 썼어');

  await expect(page.locator('.msg.summary')).toHaveCount(1);
  await expect(page.locator('.msg.sys', { hasText: '기록을 고쳤어요' })).toContainText('기분 😐 → 😕');
  expect(await savedEntry(page)).toEqual({ mood: 2, minutes: 150, apps: [], note: '평범했지만 사실 힘들었음' });
});
