// 지난 기록 탭: 오늘 대화를 시작하면 저장 전에도 오늘 날짜 항목이 "작성 중"으로 보여요
const { test, expect } = require('@playwright/test');
const { idle, send, openTab } = require('./helpers');

test('오늘 대화를 시작하면 지난 기록에 "작성 중" 항목이 생기고, 저장하면 일반 기록이 된다', async ({ page }) => {
  await page.goto('/');
  await idle(page);

  // 대화만 시작한 상태
  await openTab(page, 'history');
  const live = page.locator('#history button.live');
  await expect(live).toHaveCount(1);
  await expect(live).toContainText('작성 중');
  await expect(page.locator('#history-empty')).toBeHidden();

  // 기분과 시간을 말하면 작성 중 항목에도 반영
  await openTab(page, 'today');
  await page.locator('.chip', { hasText: '🙂 좋음' }).click();
  await send(page, '3시간');
  await openTab(page, 'history');
  await expect(live).toContainText('🙂');
  await expect(live).toContainText('3시간');

  // 저장 전 내용은 통계에 들어가지 않음
  await openTab(page, 'stats');
  await expect(page.locator('#stats')).toContainText('기록이 없어요');

  // 작성 중 항목을 누르면 대화로 돌아감
  await openTab(page, 'history');
  await live.click();
  await expect(page.locator('#chat-view')).toBeVisible();

  // 저장하면 작성 중 표시가 사라지고 일반 기록 하나만 남음
  await send(page, '건너뛰기');
  await send(page, '건너뛰기');
  await page.locator('.summary button', { hasText: '저장' }).click();
  await openTab(page, 'history');
  await expect(page.locator('#history button.live')).toHaveCount(0);
  await expect(page.locator('#history button')).toHaveCount(1);
  await expect(page.locator('#history button')).toContainText('3시간');
});

// 테스트용 날짜 (앱과 같은 로컬 날짜 형식)
const ymdAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('어제 대화만 하고 저장하지 않았으면, 사용 시간이 없어도 기분과 메모가 어제 기록으로 자동 저장된다', async ({ page }) => {
  const y = ymdAgo(1);
  await page.addInitScript(([date]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('scrollog.chat.v1', JSON.stringify({
      date, engine: 'ai', saved: false, chips: [], api: [], asked: {}, step: null,
      log: [{ who: 'bot', text: '오늘 어땠어요?' }, { who: 'me', text: '발표가 끝나서 홀가분했어' }],
      draft: { mood: 4, minutes: null, apps: [], note: '발표를 마쳐서 홀가분했다.' },
    }));
  }, [y]);
  await page.goto('/');
  await idle(page);

  const saved = await page.evaluate(d => JSON.parse(localStorage.getItem('scrollog.entries.v1'))[d], y);
  expect(saved).toMatchObject({ mood: 4, minutes: null, note: '발표를 마쳐서 홀가분했다.', auto: true });

  await openTab(page, 'history');
  const item = page.locator(`#history button[data-date="${y}"]`);
  await expect(item).toContainText('자동 저장');
  await expect(item).toContainText('🙂');
  await expect(item).toContainText('홀가분');
});

test('Claude 메모가 없으면 사용자가 한 말을 메모로 남기고, 기분이 없어도 저장된다', async ({ page }) => {
  const y = ymdAgo(1);
  await page.addInitScript(([date]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('scrollog.chat.v1', JSON.stringify({
      date, engine: 'script', saved: false, chips: [], api: [], asked: {}, step: 'mood',
      log: [{ who: 'bot', text: '기분은?' }, { who: 'me', text: '건너뛰기' }, { who: 'me', text: '그냥 하루가 길었어' }],
      draft: { mood: null, minutes: null, apps: [], note: '' },
    }));
  }, [y]);
  await page.goto('/');
  await idle(page);
  const saved = await page.evaluate(d => JSON.parse(localStorage.getItem('scrollog.entries.v1'))[d], y);
  expect(saved).toMatchObject({ mood: null, note: '그냥 하루가 길었어', auto: true });
  await openTab(page, 'history');
  await expect(page.locator(`#history button[data-date="${y}"]`)).toContainText('📝');
});

test('기록이 빠진 날은 지난 기록에 "기록 없음"으로 보이고, 누르면 그 날짜로 기록할 수 있다', async ({ page }) => {
  const d3 = ymdAgo(3), d2 = ymdAgo(2), d1 = ymdAgo(1);
  await page.addInitScript(([date]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('scrollog.entries.v1', JSON.stringify({ [date]: { mood: 3, minutes: 120, apps: [], note: '' } }));
  }, [d3]);
  await page.goto('/');
  await idle(page);
  await openTab(page, 'history');
  await expect(page.locator('#history button.missing')).toHaveCount(2);
  await expect(page.locator(`#history button.missing[data-date="${d2}"]`)).toContainText('기록 없음');

  await page.locator(`#history button[data-date="${d1}"]`).click();
  await expect(page.locator('#form-view')).toBeVisible();
  await expect(page.locator('#date')).toHaveValue(d1);
  await page.locator('.moods button[data-mood="2"]').click();
  await page.fill('#hours', '5');
  await page.click('#save');
  const saved = await page.evaluate(d => JSON.parse(localStorage.getItem('scrollog.entries.v1'))[d], d1);
  expect(saved).toMatchObject({ mood: 2, minutes: 300 });

  await openTab(page, 'history');
  await expect(page.locator('#history button.missing')).toHaveCount(1);
});

test('"다른 날짜 기록하기"로 목록에 없는 날짜도 기록할 수 있다', async ({ page }) => {
  await page.goto('/');
  await idle(page);
  await openTab(page, 'history');
  await page.click('#history-other');
  await expect(page.locator('#form-view')).toBeVisible();
  await expect(page.locator('#date')).toHaveValue(ymdAgo(1));
});
