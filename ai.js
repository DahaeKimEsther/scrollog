'use strict';

// ───────── AI 설정 (API 키, 모델) ─────────
// 키는 이 기기의 localStorage 에만 저장되고, 대화할 때 Anthropic API 로만 전송돼요.
const SETTINGS_KEY = 'scrollog.settings.v1';
const DEFAULT_MODEL = 'claude-opus-5-5';
const SDK_URL = 'https://esm.sh/@anthropic-ai/sdk@1.18.0';

function loadSettings() {
  try { return { model: DEFAULT_MODEL, apiKey: '', ...JSON.parse(localStorage.getItem(SETTINGS_KEY)) }; }
  catch { return { model: DEFAULT_MODEL, apiKey: '' }; }
}
function saveSettings(s) { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); }

// ───────── 사용 요금 (추정) ─────────
// Claude 가 답할 때 알려주는 토큰 수에 단가를 곱해서 계산해요. 이 기기에서 쓴 것만 세는 추정치예요.
// 형태: { "2026-12-09": { calls: 3, cost: 0.042, input: 6000, output: 900 } }
const USAGE_KEY = 'scrollog.usage.v1';
const KRW_PER_USD = 1400;   // 원화 표시용 대략적인 환율 (실제 청구는 달러)
// 100만 토큰당 달러 (입력, 출력, 캐시 읽기). 단가가 바뀌면 여기를 고쳐요.
const PRICES = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.20 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.10 },
  'claude-haiku-5-5': { input: 0.10, output: 0.50, cacheRead: 0.01 },
};

function loadUsage() {
  try { return JSON.parse(localStorage.getItem(USAGE_KEY)) || {}; } catch { return {}; }
}

function recordUsage(model, usage) {
  if (!usage) return;
  const p = PRICES[model] || PRICES[DEFAULT_MODEL];
  const input = usage.input_tokens || 0, output = usage.output_tokens || 0;
  const cacheWrite = usage.cache_creation_input_tokens || 0, cacheRead = usage.cache_read_input_tokens || 0;
  const cost = (input * p.input + cacheWrite * p.input * 1.25 + cacheRead * p.cacheRead + output * p.output) / 1e6;
  const all = loadUsage();
  const d = today();
  const day = all[d] || { calls: 0, cost: 0, input: 0, output: 0 };
  day.calls += 1; day.cost += cost; day.input += input + cacheWrite + cacheRead; day.output += output;
  all[d] = day;
  localStorage.setItem(USAGE_KEY, JSON.stringify(all));
}

const fmtUsd = v => v === 0 ? '$0' : v < 0.01 ? `$${v.toFixed(3)}` : `$${v.toFixed(2)}`;
const fmtKrw = v => `약 ${Math.round(v * KRW_PER_USD).toLocaleString('ko-KR')}원`;

function renderUsage() {
  const all = loadUsage();
  const now = new Date();
  const monthPrefix = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const monthDays = Object.entries(all).filter(([d]) => d.startsWith(monthPrefix));
  const month = monthDays.reduce((a, [, v]) => ({ cost: a.cost + v.cost, calls: a.calls + v.calls }), { cost: 0, calls: 0 });
  const todayUse = all[today()] || { cost: 0, calls: 0 };
  const perDay = monthDays.length ? month.cost / monthDays.length : 0;

  const days = daysBack(14);
  const max = Math.max(0.001, ...days.map(d => (all[d] ? all[d].cost : 0)));
  const W = 300, H = 70, gap = 2, bw = W / days.length - gap;
  const bars = days.map((d, i) => {
    const v = all[d] ? all[d].cost : 0;
    const h = v ? Math.max(2, (v / max) * (H - 14)) : 0;
    const x = i * (W / days.length);
    return `<g><title>${prettyDate(d)}: ${fmtUsd(v)}</title>
      <rect x="${x}" y="0" width="${W / days.length}" height="${H}" fill="transparent"/>
      ${h ? `<rect x="${x + gap / 2}" y="${H - h}" width="${bw}" height="${h}" rx="2" fill="var(--series-1)"/>` : ''}</g>`;
  }).join('');

  $('#usage').innerHTML = `
    <div class="tiles">
      <div class="tile"><div class="label">이번 달</div><div class="value">${fmtUsd(month.cost)}</div><div class="label">${fmtKrw(month.cost)} · 응답 ${month.calls}번</div></div>
      <div class="tile"><div class="label">오늘</div><div class="value">${fmtUsd(todayUse.cost)}</div><div class="label">${fmtKrw(todayUse.cost)} · 응답 ${todayUse.calls}번</div></div>
    </div>
    <p class="hint" style="margin:10px 0 6px">쓴 날 하루 평균 ${fmtUsd(perDay)} (${fmtKrw(perDay)}) · 최근 14일</p>
    <svg class="chart" viewBox="0 0 ${W} ${H + 16}" role="img" aria-label="최근 14일 날짜별 AI 사용 요금">
      <line class="base" x1="0" x2="${W}" y1="${H}" y2="${H}"/>${bars}
      <text x="0" y="${H + 13}">${shortDate(days[0])}</text>
      <text x="${W / 2}" y="${H + 13}" text-anchor="middle">${shortDate(days[7])}</text>
      <text x="${W}" y="${H + 13}" text-anchor="end">오늘</text>
    </svg>`;
}

const AI = (() => {
  let Anthropic = null;
  let client = null, clientKey = null;

  // SDK 는 키가 있을 때만 불러와요 (키가 없으면 인터넷 없이도 앱이 동작)
  async function getClient() {
    const { apiKey } = loadSettings();
    if (!apiKey) throw Object.assign(new Error('API 키가 없어요'), { kind: 'nokey' });
    if (!Anthropic) Anthropic = (await import(SDK_URL)).default;
    if (!client || clientKey !== apiKey) {
      // 브라우저에서 직접 부르는 건 사용자가 자기 기기에 자기 키를 넣는 경우에만 괜찮아요.
      client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
      clientKey = apiKey;
    }
    return client;
  }

  function friendlyError(err) {
    if (err.kind) return err;
    let kind = 'other', message = err.message || '알 수 없는 오류';
    if (Anthropic && err instanceof Anthropic.AuthenticationError) { kind = 'auth'; message = 'API 키가 올바르지 않아요. 설정에서 확인해 주세요.'; }
    else if (Anthropic && err instanceof Anthropic.PermissionDeniedError) { kind = 'auth'; message = '이 키로는 사용할 수 없는 모델이에요. 설정에서 다른 모델을 골라보세요.'; }
    else if (Anthropic && err instanceof Anthropic.RateLimitError) { kind = 'rate'; message = '요청이 많아 잠시 쉬어야 해요. 조금 뒤에 다시 시도해 주세요.'; }
    else if (Anthropic && err instanceof Anthropic.BadRequestError) { kind = 'bad'; message = `요청 오류: ${err.message}`; }
    else if (Anthropic && err instanceof Anthropic.APIConnectionError) { kind = 'network'; message = '인터넷 연결을 확인해 주세요.'; }
    else if (Anthropic && err instanceof Anthropic.APIError) { kind = 'api'; message = `API 오류 (${err.status}): ${err.message}`; }
    else if (err instanceof TypeError) { kind = 'network'; message = 'AI 모듈을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'; }
    return Object.assign(new Error(message), { kind });
  }

  // Claude 가 매 턴 돌려주는 형식: 답장 + 지금까지 파악한 오늘 기록
  const SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
      reply: { type: 'string', description: '사용자에게 보여줄 답장 (한국어, 1~3문장)' },
      quick_replies: { type: 'array', items: { type: 'string' }, description: '사용자가 누를 수 있는 짧은 답 후보 0~5개' },
      mood: { anyOf: [{ type: 'integer', enum: [1, 2, 3, 4, 5] }, { type: 'null' }] },
      minutes: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
      apps: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false,
          properties: { name: { type: 'string' }, minutes: { type: 'integer' } },
          required: ['name', 'minutes'],
        },
      },
      note: { anyOf: [{ type: 'string' }, { type: 'null' }] },
      done: { type: 'boolean' },
    },
    required: ['reply', 'quick_replies', 'mood', 'minutes', 'apps', 'note', 'done'],
  };

  const SYSTEM = `당신은 "Scrollog" 앱 안에서 사용자의 하루를 함께 돌아보는 다정한 대화 상대예요.
사용자는 스마트폰 사용 시간과 그날의 기분을 기록하려고 해요. 대화를 통해 아래 정보를 자연스럽게 알아내세요.

- mood: 오늘 기분 1~5 (1 아주 나쁨, 2 나쁨, 3 보통, 4 좋음, 5 아주 좋음)
- minutes: 오늘 스마트폰 총 사용 시간(분). 아이폰 설정 › 스크린 타임에서 확인할 수 있다고 알려줘도 좋아요.
- apps: 많이 쓴 앱과 앱별 사용 시간(분). 모르면 빈 배열.
- note: 오늘 있었던 일이나 폰을 쓰며 든 생각을 사용자의 말투를 살려 한두 문장으로 정리한 메모.

대화 원칙:
- 한 번에 하나만 물어보세요. 답장은 짧게 1~3문장, 반말 말고 부드러운 존댓말.
- 사용자의 감정에 먼저 공감하고, 폰을 많이 썼다고 훈계하거나 조언을 늘어놓지 마세요.
- 사용자가 먼저 여러 정보를 말하면 한꺼번에 받아들이고, 빠진 것만 물어보세요.
- 기분이 숫자로 안 나오면 사용자의 표현에서 가장 가까운 단계를 추측하세요. 애매하면 확인하세요.
- 시간 표현("세 시간 반", "3h20m", "200분")은 분으로 바꾸세요.
- 앱 정보와 메모는 사용자가 원하지 않으면 건너뛰어도 돼요.
- 참고 정보(최근 기록)가 있으면 "어제보다 덜 쓰셨네요"처럼 가볍게 활용해도 좋아요.
- quick_replies 에는 사용자가 다음에 누를 만한 짧은 답을 넣으세요. 기분을 물을 땐 "😄 아주 좋음" 같은 다섯 단계를 넣으세요.

출력 규칙:
- 사용자는 앱의 직접 입력 화면에서 기록을 고칠 수 있어요. 참고 정보의 "지금까지 파악한 값"이 앞선 대화 내용과 다르면 참고 정보가 최신이에요. 그 값을 기준으로 이어가세요.
- mood, minutes, apps, note 에는 대화 전체에서 지금까지 알아낸 오늘의 값을 매번 모두 다시 채우세요. 모르는 값은 null(apps 는 빈 배열).
- mood 와 minutes 를 알아냈고 앱·메모까지 물어봤다면(또는 사용자가 건너뛰었다면) done 을 true 로 하고, reply 에서 기록을 정리했다고 짧게 말하며 마무리하세요.
- 참고 정보에 "이미 저장된 기록"이 있으면 오늘 기록은 저장된 상태예요. 이때 사용자가 더 이야기하면 기록을 다시 묻지 말고 이야기를 들어주세요. 공감하고, 궁금한 걸 하나 물어보며 대화를 이어가세요. 대화를 끝내자고 하지 마세요.
- 저장 후 나온 이야기 중 기록할 만한 내용은 note 에 자연스럽게 덧붙이세요. 저장 후 바뀐 값은 앱이 자동으로 저장하니, "저장해 주세요" 같은 말은 하지 마세요.
- note 는 이미 정리한 문장을 매번 새로 고쳐 쓰지 말고, 새로 나온 내용만 덧붙이세요.
- 사용 시간이나 앱을 아직 묻지 못했더라도, 사용자가 오늘 일이나 감정을 이야기했다면 note 에 바로 요약해 두세요. 감정이 드러났다면 mood 도 바로 채우세요. 사용자가 중간에 앱을 닫아도 이 값들이 그날 기록으로 자동 저장돼요.`;

  function contextBlock(ctx) {
    const lines = [`오늘 날짜: ${ctx.date}`];
    if (ctx.saved) lines.push(`이 날짜에 이미 저장된 기록: ${JSON.stringify(ctx.saved)}`);
    lines.push(`지금까지 파악한 값: ${JSON.stringify(ctx.draft)}`);
    const r = ctx.recent;
    if (r && r.days) {
      lines.push(`최근 7일 중 ${r.days}일 기록 · 하루 평균 사용 ${r.avgMinutes ?? '정보 없음'}분 · 평균 기분 ${r.avgMood ?? '정보 없음'}`);
      if (r.yesterday) lines.push(`어제: 기분 ${r.yesterday.mood ?? '정보 없음'}, 사용 ${r.yesterday.minutes ?? '정보 없음'}분${r.yesterday.note ? `, 메모 "${r.yesterday.note}"` : ''}`);
    }
    return `참고 정보 (사용자에게 그대로 읽어주지 마세요)\n${lines.join('\n')}`;
  }

  // messages: [{role:'user'|'assistant', content:string}] — user 로 끝나야 해요
  async function chat(messages, ctx) {
    const c = await getClient().catch(e => { throw friendlyError(e); });
    const { model } = loadSettings();
    const params = {
      model,
      max_tokens: 16000,
      system: [{ type: 'text', text: SYSTEM }, { type: 'text', text: contextBlock(ctx) }],
      messages,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    };
    let res;
    try {
      // Opus/Sonnet 은 안전 필터가 거절하면 다른 모델로 이어서 답하도록 설정
      res = model === 'claude-haiku-5-5'
        ? await c.messages.create(params)
        : await c.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    } catch (e) { throw friendlyError(e); }

    recordUsage(model, res.usage);   // 거절되거나 끊긴 응답도 요금이 나가므로 먼저 기록해요
    if (res.stop_reason === 'refusal') throw Object.assign(new Error('이 내용에는 답하기 어렵다고 해요. 다르게 말해 볼까요?'), { kind: 'refusal' });
    if (res.stop_reason === 'max_tokens') throw Object.assign(new Error('답이 너무 길어 중간에 끊겼어요. 다시 시도해 주세요.'), { kind: 'other' });
    const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
    let data;
    try { data = JSON.parse(text); } catch { throw Object.assign(new Error('AI 답을 읽지 못했어요. 다시 시도해 주세요.'), { kind: 'other' }); }
    return { data, raw: text };
  }

  // 토큰을 쓰지 않는 연결 확인
  async function test() {
    try {
      const c = await getClient();
      const m = await c.models.retrieve(loadSettings().model);
      return m.display_name || m.id;
    } catch (e) { throw friendlyError(e); }
  }

  const hasKey = () => !!loadSettings().apiKey;
  return { chat, test, hasKey };
})();

// ───────── 설정 화면 ─────────
(() => {
  const s = loadSettings();
  $('#api-key').value = s.apiKey;
  $('#model').value = s.model;
  const status = msg => { $('#key-status').textContent = msg; };
  status(s.apiKey ? 'API 키가 저장되어 있어요. 대화에 Claude를 써요.' : 'API 키가 없어서 정해진 질문으로 대화해요.');

  $('#key-toggle').addEventListener('click', () => {
    const i = $('#api-key'); const show = i.type === 'password';
    i.type = show ? 'text' : 'password'; $('#key-toggle').textContent = show ? '숨기기' : '보기';
  });
  $('#key-save').addEventListener('click', () => {
    saveSettings({ apiKey: $('#api-key').value.trim(), model: $('#model').value });
    status(AI.hasKey() ? '저장했어요. 이제 대화에 Claude를 써요.' : '키를 비웠어요. 정해진 질문으로 대화해요.');
    toast('설정을 저장했어요');
    if (window.Chat) Chat.engineChanged();
  });
  $('#model').addEventListener('change', () => {
    saveSettings({ ...loadSettings(), model: $('#model').value });
    toast('모델을 바꿨어요');
  });
  $('#key-test').addEventListener('click', async () => {
    saveSettings({ apiKey: $('#api-key').value.trim(), model: $('#model').value });
    if (!AI.hasKey()) { status('먼저 API 키를 입력해 주세요.'); return; }
    status('확인하는 중…');
    try { status(`연결됐어요 ✓ (${await AI.test()})`); if (window.Chat) Chat.engineChanged(); }
    catch (e) { status(`연결 실패: ${e.message}`); }
  });
  $('#key-clear').addEventListener('click', () => {
    if (!confirm('API 키를 지울까요?')) return;
    saveSettings({ ...loadSettings(), apiKey: '' });
    $('#api-key').value = '';
    status('키를 지웠어요. 정해진 질문으로 대화해요.');
    if (window.Chat) Chat.engineChanged();
  });
})();
