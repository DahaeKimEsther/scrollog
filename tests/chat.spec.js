// 대화 기록의 나머지 흐름: 정해진 질문, 직접 입력 동기화, 키 추가 시 전환, 답 기다리는 중 입력
const { test, expect } = require('@playwright/test');
const { mockClaude, withApiKey, idle, send, savedEntry } = require('./helpers');

test('API 키가 없으면 정해진 질문으로 기록하고 저장한다', async ({ page }) => {
  await page.goto('/');
  await idle(page);
  await expect(page.locator('#chat-engine')).toHaveText('기본 질문');
  await page.locator('.chip', { hasText: '🙂 좋음' }).click();
  await send(page, '3시간 반');
  await send(page, '유튜브 1시간 20분, 인스타 40분');
  await send(page, '퇴근하고 쇼츠만 봤다');
  await page.locator('.summary button', { hasText: '저장' }).click();
  expect(await savedEntry(page)).toEqual({
    mood: 4, minutes: 210,
    apps: [{ name: '유튜브', minutes: 80 }, { name: '인스타', minutes: 40 }],
    note: '퇴근하고 쇼츠만 봤다',
  });

  // 저장 후 이야기는 메모에 덧붙이고, 같은 반응을 반복하지 않는다
  await send(page, '좀 외로웠어');
  await send(page, '힘들다');
  const bots = await page.locator('.msg.bot').allTextContents();
  expect(bots.at(-1)).not.toBe(bots.at(-2));
  expect((await savedEntry(page)).note).toBe('퇴근하고 쇼츠만 봤다\n좀 외로웠어\n힘들다');

  // 새로고침해도 오늘 대화가 남아 있다
  const count = await page.locator('.msg').count();
  await page.reload();
  await expect(page.locator('.msg')).toHaveCount(count);
});

test('직접 입력에서 고친 내용이 다음 대화에서 덮어써지지 않는다', async ({ page }) => {
  await withApiKey(page);
  // 지시를 따르는 Claude: 앱이 보내준 "지금까지 파악한 값"을 그대로 돌려줌
  const requests = await mockClaude(page, (body) => {
    const draft = JSON.parse(body.system[1].text.match(/지금까지 파악한 값: (.*)/)[1]);
    return draft.mood
      ? { reply: '그랬군요', ...draft }
      : { reply: '정리했어요', mood: 3, minutes: 120, note: '평범', done: true };
  });
  await page.goto('/');
  await page.locator('.chip', { hasText: '💾 저장' }).click();

  await page.click('#tab-today .seg button[data-mode="form"]');
  await page.click('.moods button[data-mood="1"]');
  await page.fill('#hours', '6');
  await page.fill('#minutes', '0');
  await page.fill('#note', '직접 고친 메모');
  await page.click('#save');
  await page.click('#tab-today .seg button[data-mode="chat"]');

  await expect(page.locator('.summary dd').nth(0)).toContainText('아주 나쁨');
  await send(page, '고마워');
  expect(requests.at(-1).system[1].text).toContain('"note":"직접 고친 메모"');
  expect(await savedEntry(page)).toEqual({ mood: 1, minutes: 360, apps: [], note: '직접 고친 메모' });
});

test('정해진 질문으로 대화하다가 API 키를 넣으면 Claude 가 이어받는다', async ({ page }) => {
  const requests = await mockClaude(page, [{ reply: '외로운 마음이 들었군요.' }]);
  await page.goto('/');
  await idle(page);
  await page.locator('.chip', { hasText: '😐 보통' }).click();
  await send(page, '2시간');

  await page.evaluate(() => localStorage.setItem('scrollog.settings.v1', JSON.stringify({ apiKey: 'sk-ant-test', model: 'claude-opus-5-5' })));
  await page.reload();
  await expect(page.locator('#chat-engine')).toHaveText('Claude');
  await send(page, '좀 외로웠어');

  await expect(page.locator('.msg.bot').last()).toHaveText('외로운 마음이 들었군요.');
  const roles = requests[0].messages.map(m => m.role);
  expect(roles[0]).toBe('user');
  expect(roles.at(-1)).toBe('user');
  roles.forEach((r, i) => i && expect(r).not.toBe(roles[i - 1]));   // user/assistant 가 번갈아 나온다
});

test('아이폰에서는 Enter 가 줄바꿈이고 ↑ 버튼으로 보낸다', async ({ page }) => {
  await page.goto('/');
  await idle(page);
  const before = await page.locator('.msg.me').count();
  await page.locator('#chat-input').click();
  await page.keyboard.type('첫 줄');
  await page.keyboard.press('Enter');
  await page.keyboard.type('둘째 줄');
  await expect(page.locator('#chat-input')).toHaveValue('첫 줄\n둘째 줄');
  await expect(page.locator('.msg.me')).toHaveCount(before);   // Enter 로는 전송되지 않음
  await page.click('#chat-send');
  await expect(page.locator('.msg.me').last()).toHaveText('첫 줄\n둘째 줄');
});

test('키보드가 있는 컴퓨터에서는 Enter 로 보내고 Shift+Enter 로 줄바꿈한다', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 }, hasTouch: false, isMobile: false, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto('/');
  await idle(page);
  const before = await page.locator('.msg.me').count();
  await page.locator('#chat-input').click();
  await page.keyboard.type('첫 줄');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('둘째 줄');
  await page.keyboard.press('Enter');
  await expect(page.locator('.msg.me')).toHaveCount(before + 1);
  await expect(page.locator('.msg.me').last()).toHaveText('첫 줄\n둘째 줄');
  await ctx.close();
});

test('답을 기다리는 중에 보낸 글은 지워지지 않는다', async ({ page }) => {
  await withApiKey(page);
  let release;
  const gate = new Promise(r => { release = r; });
  await page.route('https://api.anthropic.com/**', async route => {
    await gate;
    await route.fulfill({ json: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', stop_sequence: null,
      content: [{ type: 'text', text: JSON.stringify({ reply: '안녕하세요', quick_replies: [], mood: null, minutes: null, apps: [], note: null, done: false }) }],
      usage: { input_tokens: 1, output_tokens: 1 } } });
  });
  await page.goto('/');
  await expect(page.locator('.typing')).toBeVisible();
  await page.fill('#chat-input', '아직 답 안 왔는데 보내볼게');
  await expect(page.locator('#chat-send')).toBeDisabled();   // 답이 오기 전에는 ↑ 버튼이 꺼져 있음
  await expect(page.locator('#chat-input')).toHaveValue('아직 답 안 왔는데 보내볼게');
  release();
  await idle(page);
  await expect(page.locator('#chat-send')).toBeEnabled();
  await expect(page.locator('#chat-input')).toHaveValue('아직 답 안 왔는데 보내볼게');   // 답이 와도 글은 그대로
});
