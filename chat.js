'use strict';

// ───────── 대화로 기록하기 ─────────
// API 키가 있으면 Claude 와 대화하고(ai), 없으면 정해진 질문을 차례로 건네요(script).
// 오늘 대화는 localStorage 에 저장돼서 앱을 껐다 켜도 이어져요.
const CHAT_KEY = 'scrollog.chat.v1';

const Chat = (() => {
  let st = null;      // 오늘 대화 상태
  let busy = false;   // AI 응답 기다리는 중

  const emptyDraft = () => ({ mood: null, minutes: null, apps: [], note: '' });
  const persistChat = () => localStorage.setItem(CHAT_KEY, JSON.stringify(st));

  function loadChat() {
    try {
      const s = JSON.parse(localStorage.getItem(CHAT_KEY));
      if (s && s.date === today()) return s;
      if (s) finalizePast(s);
    } catch { /* 새로 시작 */ }
    return null;
  }

  // 지난 날 대화하고 저장하지 않았다면, 그날 나온 것만이라도 그날 기록으로 자동 저장해요.
  // 감정을 말했으면 기분을, 사용 시간을 말했으면 시간을, 이야기는 메모로 남겨요 (빠진 항목은 비워 둬요).
  function finalizePast(s) {
    if (s.saved || entries[s.date]) return;   // 저장한 날은 이미 자동 저장으로 반영돼 있어요
    const d = s.draft || {};
    const said = (s.log || []).filter(m => m.who === 'me').map(m => m.text);
    let note = (d.note || '').trim();
    // Claude 가 정리한 메모가 없으면, 사용자가 한 말 중 버튼 답(기분·건너뛰기 등)을 뺀 문장을 모아요
    if (!note) note = said.filter(t => !MOOD_CHIPS.includes(t) && !SKIP.test(t) && !(t.length <= 12 && parseDuration(t) != null)).join('\n');
    const apps = d.apps || [];
    if (!d.mood && d.minutes == null && !apps.length && !note) return;   // 남길 게 없으면 저장하지 않아요
    saveEntry(s.date, { mood: d.mood || null, minutes: d.minutes ?? null, apps, note, auto: true });
  }

  function newChat() {
    const saved = entries[today()];
    st = {
      date: today(),
      engine: AI.hasKey() ? 'ai' : 'script',
      log: [],          // 화면에 보이는 말풍선 [{who:'bot'|'me'|'sys', text, kind?}]
      api: [],          // Claude 에 보내는 대화 [{role, content}]
      draft: saved ? { mood: saved.mood, minutes: saved.minutes, apps: saved.apps || [], note: saved.note || '' } : emptyDraft(),
      asked: {},        // 정해진 질문 모드: 이미 물어본 항목
      step: null,       // 정해진 질문 모드: 지금 답을 기다리는 항목
      chips: [],
      saved: !!saved,
      pending: null,    // 실패해서 다시 보낼 메시지
    };
  }

  // ───── 화면 ─────
  function bubble(m) {
    const el = document.createElement('div');
    el.className = `msg ${m.who}${m.kind ? ' ' + m.kind : ''}`;
    if (m.kind === 'summary') el.append(summaryCard(m.data));
    else el.textContent = m.text;
    return el;
  }

  function summaryCard(d) {
    const box = document.createElement('div');
    box.className = 'summary';
    const title = document.createElement('div');
    title.className = 'summary-title';
    title.textContent = `${prettyDate(st.date)} 기록`;
    const rows = [
      ['기분', d.mood ? `${MOODS[d.mood]} ${MOOD_LABEL[d.mood]}` : '–'],
      ['사용 시간', fmtMin(d.minutes)],
      ['많이 쓴 앱', d.apps && d.apps.length ? d.apps.map(a => `${a.name} ${fmtMin(a.minutes)}`).join(', ') : '–'],
      ['메모', d.note || '–'],
    ];
    const dl = document.createElement('dl');
    rows.forEach(([k, v]) => {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      dl.append(dt, dd);
    });
    const actions = document.createElement('div');
    actions.className = 'row';
    const save = document.createElement('button');
    save.type = 'button'; save.className = 'primary inline'; save.textContent = st.saved ? '다시 저장' : '저장';
    save.addEventListener('click', () => doSave(d));
    const edit = document.createElement('button');
    edit.type = 'button'; edit.className = 'ghost'; edit.textContent = '직접 고치기';
    edit.addEventListener('click', () => openForm(d));
    actions.append(save, edit);
    box.append(title, dl, actions);
    return box;
  }

  function render() {
    $('#chat-date').textContent = `${prettyDate(st.date)}`;
    $('#chat-engine').textContent = st.engine === 'ai' ? 'Claude' : '기본 질문';
    $('#chat-engine').title = st.engine === 'ai' ? 'Claude API 로 대화 중' : '설정에서 API 키를 넣으면 Claude 와 대화할 수 있어요';
    const log = $('#chat-log');
    log.innerHTML = '';
    st.log.forEach(m => log.append(bubble(m)));
    if (busy) {
      const t = document.createElement('div');
      t.className = 'msg bot typing'; t.setAttribute('aria-label', '입력 중');
      t.innerHTML = '<i></i><i></i><i></i>';
      log.append(t);
    }
    const chips = $('#chat-chips');
    chips.innerHTML = '';
    if (!busy) st.chips.forEach(c => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chip'; b.textContent = c;
      b.addEventListener('click', () => onUser(c));
      chips.append(b);
    });
    $('#chat-send').disabled = busy;
    requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
  }

  const say = (text, kind) => st.log.push({ who: 'bot', text, kind });
  const showSummary = () => st.log.push({ who: 'bot', kind: 'summary', data: JSON.parse(JSON.stringify(st.draft)) });

  // ───── 저장 / 직접 고치기 ─────
  function doSave(d) {
    if (!d.mood) { toast('기분이 있어야 저장할 수 있어요'); return; }
    saveEntry(st.date, { mood: d.mood, minutes: d.minutes ?? null, apps: d.apps || [], note: d.note || '' });
    st.saved = true;
    say('저장했어요! 더 하고 싶은 이야기가 있으면 편하게 적어주세요. 들을게요. 🙂');
    st.chips = [];
    persistChat(); render();
    toast('저장했어요');
  }

  function openForm(d) {
    fillForm(st.date);
    setMood(d.mood);
    $('#hours').value = d.minutes != null ? Math.floor(d.minutes / 60) : '';
    $('#minutes').value = d.minutes != null ? d.minutes % 60 : '';
    $('#note').value = d.note || '';
    $('#apps').innerHTML = '';
    (d.apps && d.apps.length ? d.apps : [{ name: '', minutes: '' }]).forEach(a => appRow(a.name, a.minutes));
    setMode('form');
    window.scrollTo(0, 0);
  }

  // ───── 사용자 입력 ─────
  function onUser(text) {
    text = text.trim();
    if (!text || busy) return;
    if (text === '처음부터 다시 기록') { restart(false); return; }
    if (text === '💾 저장') { doSave(st.draft); return; }
    if (text === '정해진 질문으로 할게요') { switchToScript(); return; }
    if (text === '다시 시도' && st.pending) { const p = st.pending; st.pending = null; st.log.pop(); askAI(p, true); return; }
    st.log.push({ who: 'me', text });
    st.chips = [];
    if (st.engine === 'ai') askAI(text);
    else scriptAnswer(text);
  }

  // ───── Claude 모드 ─────
  async function askAI(text, retry) {
    if (!retry) st.pending = null;
    st.api.push({ role: 'user', content: text });
    busy = true; persistChat(); render();
    try {
      const { data, raw } = await AI.chat(st.api, {
        date: st.date, saved: entries[st.date] || null, draft: st.draft, recent: recentSummary(st.date),
      });
      st.api.push({ role: 'assistant', content: raw });
      mergeDraft(data);
      say(data.reply);
      st.chips = (data.quick_replies || []).slice(0, 5);
      if (st.saved) autoSave();                                   // 저장 후: 카드 없이 조용히 반영
      else if (data.done && st.draft.mood) upsertSummary();       // 저장 전: 카드는 하나만
    } catch (e) {
      st.api.pop();   // 실패한 메시지는 대화 기록에서 빼고, 다시 보낼 수 있게 보관
      st.pending = text;
      st.log.push({ who: 'sys', text: e.message, kind: 'error' });
      st.chips = e.kind === 'auth' || e.kind === 'nokey' ? ['정해진 질문으로 할게요'] : ['다시 시도', '정해진 질문으로 할게요'];
    } finally {
      busy = false; persistChat(); render();
    }
  }

  // 정리 카드가 이미 있으면 새로 띄우지 않고 그 카드 내용만 고쳐요
  function upsertSummary() {
    const card = st.log.find(m => m.kind === 'summary');
    if (card) card.data = JSON.parse(JSON.stringify(st.draft));
    else showSummary();
    st.chips = ['💾 저장', ...st.chips.filter(c => c !== '💾 저장')].slice(0, 5);
  }

  // 저장한 뒤에 바뀐 내용은 자동으로 저장해요. 메모만 바뀌면 조용히, 기분·시간·앱이 바뀌면 한 줄로 알려줘요.
  function autoSave() {
    if (!changedSinceSave()) return;
    const before = entries[st.date];
    saveEntry(st.date, { mood: st.draft.mood, minutes: st.draft.minutes ?? null, apps: st.draft.apps || [], note: st.draft.note || '' });
    const changes = [];
    if (before.mood !== st.draft.mood) changes.push(`기분 ${MOODS[before.mood]} → ${MOODS[st.draft.mood]}`);
    if ((before.minutes ?? null) !== (st.draft.minutes ?? null)) changes.push(`사용 시간 ${fmtMin(before.minutes)} → ${fmtMin(st.draft.minutes)}`);
    if (JSON.stringify(before.apps || []) !== JSON.stringify(st.draft.apps || [])) changes.push('많이 쓴 앱');
    if (changes.length) st.log.push({ who: 'sys', kind: 'note', text: `기록을 고쳤어요: ${changes.join(', ')}` });
  }

  // 직접 입력에서 저장·삭제하면 대화 쪽 내용도 맞춰요 (안 그러면 자동 저장이 예전 내용으로 덮어써요)
  function syncFromSaved(date) {
    if (!st || st.date !== date) return;
    const e = entries[date];
    if (e) {
      st.draft = { mood: e.mood, minutes: e.minutes ?? null, apps: e.apps || [], note: e.note || '' };
      st.saved = true;
      st.log.forEach(m => { if (m.kind === 'summary') m.data = JSON.parse(JSON.stringify(st.draft)); });
      st.log.push({ who: 'sys', kind: 'note', text: '직접 입력에서 고친 내용을 반영했어요.' });
    } else {
      st.saved = false;
      st.log.push({ who: 'sys', kind: 'note', text: '오늘 기록이 삭제됐어요.' });
    }
    st.chips = st.chips.filter(c => c !== '💾 저장');
    persistChat();
    if (!$('#chat-view').hidden) render();
  }

  function changedSinceSave() {
    const e = entries[st.date];
    if (!e) return true;
    const pick = x => JSON.stringify([x.mood, x.minutes ?? null, x.apps || [], x.note || '']);
    return pick(st.draft) !== pick(e);
  }

  function mergeDraft(d) {
    if (d.mood != null) st.draft.mood = d.mood;
    if (d.minutes != null) st.draft.minutes = d.minutes;
    if (Array.isArray(d.apps) && d.apps.length) st.draft.apps = d.apps.filter(a => a.name);
    if (d.note) st.draft.note = d.note;
  }

  function startAI() {
    st.api = [];
    askAI('(사용자가 앱을 열었어요. 오늘 날짜의 대화를 시작해 주세요. 이미 저장된 기록이 있다면 그걸 알고 있다는 걸 짧게 언급하세요.)');
    // 시작 신호는 화면에 보이지 않게 해요
  }

  // ───── 정해진 질문 모드 ─────
  const MOOD_CHIPS = ['😄 아주 좋음', '🙂 좋음', '😐 보통', '😕 나쁨', '😫 아주 나쁨'];
  // 저장 뒤 이야기에 대한 반응: 말에 담긴 느낌에 따라 고르고, 같은 말을 연달아 하지 않아요
  const LISTEN = [
    { test: /외로|슬프|슬펐|우울|힘들|지치|지쳤|피곤|짜증|화나|화가|불안|걱정|속상|후회|싫|울었|눈물/,
      replies: ['그런 마음이 들었군요. 많이 힘들었겠어요.', '속상했겠어요. 이렇게 꺼내놓은 것만으로도 충분해요.',
        '혼자 견디느라 애썼어요.', '그럴 땐 잠깐 쉬어가도 괜찮아요.', '그 마음 충분히 이해돼요. 조금 더 이야기해 줄래요?'] },
    { test: /좋았|좋아|행복|신나|재밌|재미있|뿌듯|고마|기뻐|기뻤|웃었|설레|맛있|즐거|최고|다행|편했|편안/,
      replies: ['듣기만 해도 기분이 좋아지네요! 😊', '뿌듯했겠어요.', '그런 순간이 있어서 다행이에요.', '좋은 일은 기록해 두면 나중에 힘이 돼요.'] },
    { test: /폰|유튜브|인스타|쇼츠|릴스|틱톡|sns|게임|스크롤|넷플/i,
      replies: ['폰을 쓰면서 그런 생각이 들었군요.', '스크롤하다 보면 시간이 금방 가죠.', '그걸 알아챈 것만으로도 의미 있어요.', '그때 폰을 내려놓고 싶었던 마음도 있었어요?'] },
    { test: /\?$|할까|어떡|어떻게|모르겠/,
      replies: ['어떤 쪽이 더 마음이 가요?', '고민될 땐 작게 시작해 보는 것도 방법이에요.', '정답이 없는 고민이라 더 어렵죠. 지금 마음은 어때요?'] },
    { test: /./,
      replies: ['그랬군요. 더 이야기해 줄래요?', '듣고 있어요.', '그때 어떤 기분이 들었어요?', '그렇군요. 계속 이야기해 주세요.'] },
  ];
  function listenReply(text) {
    const group = LISTEN.find(g => g.test.test(text)).replies;
    st.listenCount = (st.listenCount || 0) + 1;
    let r = group[st.listenCount % group.length];
    if (r === st.lastListen) r = group[(st.listenCount + 1) % group.length];
    st.lastListen = r;
    // 처음 한 번만 메모에 남긴다고 알려줘요
    return st.listenCount === 1 ? `${r}\n(이야기는 오늘 메모에 덧붙여 둘게요 ✍️)` : r;
  }
  const SKIP = /^(건너뛰기|건너뛸게요|없어요|없음|패스|skip|몰라요|모르겠어요|잘 모르겠어요|-)$/i;

  function parseMood(t) {
    for (const [v, e] of Object.entries(MOODS)) if (t.includes(e)) return Number(v);
    const n = t.match(/^[1-5]$/); if (n) return Number(n[0]);
    if (/아주\s*좋|최고|행복|신나/.test(t)) return 5;
    if (/아주\s*나쁨|아주\s*나빠|최악|끔찍/.test(t)) return 1;
    if (/나쁨|나빠|별로|우울|힘들|짜증|슬퍼/.test(t)) return 2;
    if (/보통|그냥|무난|그럭저럭|평범/.test(t)) return 3;
    if (/좋/.test(t)) return 4;
    return null;
  }

  // "3시간 20분", "3h20m", "3:20", "200분", "2.5시간", "3" → 분
  function parseDuration(t) {
    const s = t.replace(/\s+/g, '').toLowerCase();
    let m = s.match(/^(\d{1,2}):(\d{1,2})$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    const h = s.match(/(\d+(?:\.\d+)?)(시간|h|hr|hours?)/);
    const mm = s.match(/(\d+)(분|m|min|mins|minutes?)(?![a-z])/);
    if (h || mm) {
      let total = (h ? Math.round(parseFloat(h[1]) * 60) : 0) + (mm ? Number(mm[1]) : 0);
      if (h && !mm && /반/.test(s)) total += 30;
      return total;
    }
    m = s.match(/^(\d+(?:\.\d+)?)$/);
    if (m) { const v = parseFloat(m[1]); return v <= 24 ? Math.round(v * 60) : Math.round(v); }
    return null;
  }

  // "유튜브 1시간, 인스타 30분" → [{name, minutes}]
  function parseApps(t) {
    return t.split(/[,，\n]|그리고|랑|하고/).map(x => x.trim()).filter(Boolean).map(part => {
      const m = part.match(/^(.*?)\s*((?:\d[\d.:]*\s*(?:시간|h|hr|분|m|min)?\s*)+반?)$/i);
      if (m && m[1].trim()) return { name: m[1].trim(), minutes: parseDuration(m[2]) ?? 0 };
      return { name: part, minutes: 0 };
    });
  }

  function moodReaction(v) {
    return { 1: '많이 힘든 하루였네요. 😢', 2: '그런 날도 있죠.', 3: '무난한 하루였군요.', 4: '좋은 하루였네요!', 5: '최고의 하루였네요! 🎉' }[v];
  }
  function timeReaction(min) {
    if (min == null) return '괜찮아요, 나중에 직접 입력 탭에서 넣어도 돼요.';
    const r = recentSummary(st.date);
    if (r.avgMinutes != null) {
      const diff = min - r.avgMinutes;
      if (diff >= 30) return `${fmtMin(min)}! 최근 평균(${fmtMin(r.avgMinutes)})보다 ${fmtMin(diff)} 더 썼네요.`;
      if (diff <= -30) return `${fmtMin(min)}, 최근 평균보다 ${fmtMin(-diff)} 덜 썼어요 👏`;
      return `${fmtMin(min)}, 평소와 비슷하네요.`;
    }
    return `${fmtMin(min)} 썼군요.`;
  }

  // 아직 안 물어본 다음 질문
  function scriptNext() {
    const d = st.draft, a = st.asked;
    if (!d.mood) {
      st.step = 'mood';
      say('오늘 하루 기분은 어땠어요?');
      st.chips = MOOD_CHIPS;
    } else if (!a.minutes && d.minutes == null) {
      st.step = 'minutes';
      say('오늘 폰은 얼마나 썼어요? 설정 › 스크린 타임에서 볼 수 있어요. (예: 3시간 20분)');
      st.chips = ['1시간', '2시간', '3시간', '4시간', '5시간 이상', '잘 모르겠어요'];
    } else if (!a.apps && !(d.apps && d.apps.length)) {
      st.step = 'apps';
      say('가장 많이 쓴 앱은 뭐였어요? (예: 유튜브 1시간, 인스타 30분)');
      st.chips = ['건너뛰기'];
    } else if (!a.note && !d.note) {
      st.step = 'note';
      say(d.mood <= 2 ? '무슨 일이 있었는지 한 줄로 남겨볼까요? 털어놓기만 해도 조금 나아질 수 있어요.'
        : '오늘 있었던 일이나 폰을 쓰며 든 생각을 한 줄로 남겨볼까요?');
      st.chips = ['건너뛰기'];
    } else {
      st.step = 'done';
      say('오늘 기록을 정리했어요. 확인하고 저장해 주세요.');
      showSummary();
      st.chips = [];
    }
  }

  function scriptAnswer(text) {
    const d = st.draft;
    switch (st.step) {
      case 'mood': {
        const v = parseMood(text);
        if (!v) { say('아래 버튼에서 가장 가까운 기분을 골라주세요.'); st.chips = MOOD_CHIPS; break; }
        d.mood = v; st.asked.mood = true;
        say(moodReaction(v)); scriptNext(); break;
      }
      case 'minutes': {
        let v = SKIP.test(text) ? null : text.includes('이상') ? parseDuration(text.replace('이상', '')) : parseDuration(text);
        if (v == null && !SKIP.test(text)) { say('시간을 이해하지 못했어요. "3시간 20분"이나 "200분"처럼 적어주세요.'); st.chips = ['잘 모르겠어요']; break; }
        d.minutes = v; st.asked.minutes = true;
        say(timeReaction(v)); scriptNext(); break;
      }
      case 'apps': {
        st.asked.apps = true;
        if (!SKIP.test(text)) {
          d.apps = parseApps(text);
          if (d.apps.length) say(`${d.apps[0].name}을(를) 많이 썼군요.`);
        }
        scriptNext(); break;
      }
      case 'note': {
        st.asked.note = true;
        if (!SKIP.test(text)) { d.note = text; say('적어둘게요. ✍️'); }
        scriptNext(); break;
      }
      default: {
        // 기록을 정리한 뒤에 하는 이야기는 그날 메모에 덧붙여요
        d.note = d.note ? `${d.note}\n${text}` : text;
        if (st.saved) {
          const e = entries[st.date];
          saveEntry(st.date, { ...e, note: e.note ? `${e.note}\n${text}` : text });
          say(listenReply(text));
        } else {
          say('메모에 덧붙였어요. 아래 카드에서 저장해 주세요.');
          showSummary();
        }
        st.chips = [];
      }
    }
    persistChat(); render();
  }

  function startScript() {
    if (st.saved) {
      say('오늘 기록이 이미 저장되어 있어요. 다시 기록할까요?');
      showSummary();
      st.step = 'done';
      st.chips = ['처음부터 다시 기록'];
    } else {
      const h = new Date().getHours();
      say(h < 12 ? '좋은 아침이에요! ☀️' : h < 18 ? '안녕하세요! 오늘 하루 어떻게 보내고 있어요?' : '오늘 하루도 수고했어요. 🌙');
      scriptNext();
    }
    persistChat(); render();
  }

  function switchToScript() {
    st.engine = 'script'; st.pending = null; st.userChoseScript = true;
    say('알겠어요. 정해진 질문으로 이어갈게요.');
    scriptNext();
    persistChat(); render();
  }

  // ───── 시작 / 초기화 ─────
  function begin() {
    if (st.engine === 'ai') { busy = false; render(); startAI(); }
    else startScript();
  }

  function restart(confirmFirst = true) {
    if (confirmFirst && st.log.length > 1 && !confirm('오늘 대화를 처음부터 다시 시작할까요? (저장된 기록은 지워지지 않아요)')) return;
    newChat();
    if (st.saved) { st.draft = emptyDraft(); st.saved = false; } // 다시 기록: 빈 상태에서 시작
    begin();
  }

  function show() {
    if (!st || st.date !== today()) {
      st = loadChat();
      if (!st) { newChat(); begin(); return; }
    }
    engineChanged(false);   // 키 상태가 대화 방식과 다르면 맞춰요 (예: 대화 시작 후 키를 넣은 경우)
    render();
  }

  // 정해진 질문으로 나눈 대화를 Claude 가 이어받을 수 있게 대화 기록(api)으로 바꿔요
  function logToApi() {
    const api = [{ role: 'user', content: '(앞부분은 앱의 정해진 질문으로 나눈 대화예요. 이어서 대화해 주세요.)' }];
    st.log.forEach(m => {
      if (m.who === 'sys' || m.kind === 'summary') return;
      const role = m.who === 'me' ? 'user' : 'assistant';
      const last = api[api.length - 1];
      if (last.role === role) last.content += `\n${m.text}`;   // 같은 쪽 말은 하나로 합쳐요
      else api.push({ role, content: m.text });
    });
    if (api[api.length - 1].role === 'user') api.pop();          // 다음 사용자 메시지가 이어 붙도록 assistant 로 끝내요
    return api;
  }

  // 설정에서 키를 넣거나 지우면, 진행 중인 대화도 바로 그 방식으로 이어가요
  // fromSettings=false: 앱을 다시 열 때 호출. 사용자가 직접 "정해진 질문으로 할게요"를 골랐으면 그대로 둬요.
  function engineChanged(fromSettings = true) {
    const want = AI.hasKey() ? 'ai' : 'script';
    if (!st || st.engine === want) return;
    if (!fromSettings && st.userChoseScript) return;
    st.userChoseScript = false;
    const userTurns = st.log.filter(m => m.who === 'me').length;
    if (userTurns === 0) { newChat(); begin(); return; }
    st.pending = null;
    if (want === 'ai') {
      st.engine = 'ai';
      st.api = logToApi();
      st.log.push({ who: 'sys', text: '이제부터 Claude가 대화를 이어받아요.', kind: 'note' });
      st.chips = [];
    } else {
      st.engine = 'script';
      st.log.push({ who: 'sys', text: 'API 키가 없어서 정해진 질문으로 이어가요.', kind: 'note' });
      scriptNext();
    }
    persistChat(); render();
  }

  // ───── 입력창 ─────
  const input = $('#chat-input');
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; };
  input.addEventListener('input', grow);
  // 터치 화면(아이폰 등)에서는 Enter 가 줄바꿈이고, 전송은 ↑ 버튼으로 해요.
  // 키보드가 있는 컴퓨터에서는 Enter 로 전송, Shift+Enter 로 줄바꿈이에요.
  const touchOnly = window.matchMedia('(pointer: coarse)').matches;
  input.setAttribute('enterkeyhint', touchOnly ? 'enter' : 'send');
  input.addEventListener('keydown', e => {
    if (touchOnly) return;
    // 한글 조합 중 Enter 는 무시 (안 그러면 마지막 글자가 두 번 보내져요)
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault(); $('#chat-form').requestSubmit();
    }
  });
  $('#chat-form').addEventListener('submit', e => {
    e.preventDefault();
    if (busy) { toast('답을 기다리는 중이에요'); return; }   // 입력한 글은 지우지 않고 그대로 둬요
    const t = input.value; input.value = ''; grow();
    onUser(t);
  });
  $('#chat-reset').addEventListener('click', () => restart(true));

  // 아이폰 키보드에는 '내리기' 버튼이 없어서, 대화 내용을 누르면 키보드를 내려요 (메신저 앱처럼)
  $('#chat-log').addEventListener('click', e => {
    if (document.activeElement === input && !e.target.closest('button')) input.blur();
  });

  // ↑ 버튼이나 빠른 답 버튼을 눌러도 입력칸 포커스(=키보드)를 유지해요.
  // 안 그러면 누르는 순간 키보드가 내려가고 탭바가 다시 나타나서, 버튼이 손가락 아래에서 밀려나요.
  $('.dock').addEventListener('mousedown', e => {
    if (e.target.closest('button') && document.activeElement === input) e.preventDefault();
  });

  // 오늘 대화가 시작됐으면 날짜와 작성 중인 내용을 알려줘요 (지난 기록 탭에서 사용)
  function inProgress() {
    if (!st || st.date !== today() || !st.log.length) return null;
    return { date: st.date, draft: st.draft };
  }

  return { show, engineChanged, syncFromSaved, inProgress, _parse: { parseDuration, parseApps, parseMood } };
})();

window.Chat = Chat; // app.js, ai.js 에서 window.Chat 으로 찾아요
Chat.show();
