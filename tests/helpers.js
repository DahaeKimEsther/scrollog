// 테스트 공통 도구
// 실제 Claude API 대신 가짜 응답을 돌려줘서, 비용 없이 매번 같은 결과로 테스트해요.

/** 가짜 Claude: replies 배열을 차례로 돌려주고, 받은 요청을 requests 에 모아요. */
async function mockClaude(page, replies) {
  const requests = [];
  let i = 0;
  await page.route('https://api.anthropic.com/**', route => {
    const req = route.request();
    if (req.url().includes('/v1/models/')) {
      return route.fulfill({ json: { id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', type: 'model', created_at: '2026-01-01T00:00:00Z' } });
    }
    const body = req.postDataJSON();
    requests.push(body);
    const r = typeof replies === 'function' ? replies(body, i) : replies[Math.min(i, replies.length - 1)];
    i++;
    const { _usage, ...rest } = r;   // _usage: 이 응답의 토큰 수 (요금 테스트용)
    const data = { reply: '네', quick_replies: [], mood: null, minutes: null, apps: [], note: null, done: false, ...rest };
    return route.fulfill({
      json: {
        id: `msg_${i}`, type: 'message', role: 'assistant', model: body.model,
        stop_reason: 'end_turn', stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify(data) }],
        usage: _usage || { input_tokens: 1, output_tokens: 1 },
      },
    });
  });
  return requests;
}

/** 앱을 열기 전에 API 키를 넣어둬요 (설정 화면에서 넣은 것과 같아요) */
async function withApiKey(page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem('scrollog.settings.v1')) {
      localStorage.setItem('scrollog.settings.v1', JSON.stringify({ apiKey: 'sk-ant-test', model: 'claude-opus-5-5' }));
    }
  });
}

/** 답을 기다리는 중이 아닐 때까지 기다려요 */
async function idle(page) {
  await page.waitForFunction(() => document.querySelector('.msg') && !document.querySelector('.typing'));
}

/** 메시지를 보내고 답이 올 때까지 기다려요 */
async function send(page, text) {
  await idle(page);
  const before = await page.locator('.msg.bot, .msg.sys').count();
  await page.fill('#chat-input', text);
  await page.click('#chat-send');   // 아이폰에서는 ↑ 버튼으로 보내요
  await page.waitForFunction(n => document.querySelectorAll('.msg.bot, .msg.sys').length > n && !document.querySelector('.typing'), before);
}

/** 사용자처럼 대화 내용을 눌러 키보드를 내려요 (입력 중에는 탭바가 숨어 있어요) */
async function dismissKeyboard(page) {
  if (await page.evaluate(() => document.body.classList.contains('typing-mode'))) {
    if (await page.locator('#chat-log').isVisible()) await page.locator('#chat-log').click({ position: { x: 5, y: 5 } });
    else await page.evaluate(() => document.activeElement.blur());   // 직접 입력 화면: 입력칸 밖을 누른 것처럼
    await page.waitForFunction(() => !document.body.classList.contains('typing-mode'));
  }
}

/** 하단 탭으로 이동해요 (입력 중이면 먼저 키보드를 내려요) */
async function openTab(page, name) {
  await dismissKeyboard(page);
  await page.click(`.tabbar button[data-tab="${name}"]`);
}

/** 저장된 기록 하나를 읽어요 */
async function savedEntry(page) {
  return page.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('scrollog.entries.v1') || '{}');
    const e = Object.values(all)[0];
    if (e) delete e.updatedAt;
    return e || null;
  });
}

module.exports = { mockClaude, withApiKey, idle, send, savedEntry, dismissKeyboard, openTab };
