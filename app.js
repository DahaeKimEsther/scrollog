'use strict';

// ───────── 저장소 ─────────
// 모든 기록은 이 기기(브라우저)의 localStorage 에만 저장돼요.
// 형태: { "2026-12-08": { mood: 1~5, minutes: 192, apps: [{name, minutes}], note: "", updatedAt } }
const KEY = 'scrollog.entries.v1';
const MOODS = { 1: '😫', 2: '😕', 3: '😐', 4: '🙂', 5: '😄' };
const MOOD_LABEL = { 1: '아주 나쁨', 2: '나쁨', 3: '보통', 4: '좋음', 5: '아주 좋음' };

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function persist(all) { localStorage.setItem(KEY, JSON.stringify(all)); }
let entries = load();

// 홈 화면 앱으로 쓸 때 저장 공간이 지워지지 않도록 요청
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ───────── 날짜 도우미 ─────────
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => ymd(new Date());
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const prettyDate = s => { const d = parse(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`; };
const shortDate = s => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const fmtMin = m => {
  if (m == null) return '–';
  const h = Math.floor(m / 60), r = Math.round(m % 60);
  return h ? (r ? `${h}시간 ${r}분` : `${h}시간`) : `${r}분`;
};

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1800);
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ───────── 탭 ─────────
function showTab(name) {
  $$('.tab').forEach(t => t.classList.toggle('active', t.id === `tab-${name}`));
  $$('.tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  hideTip();
  if (name === 'history') renderHistory();
  if (name === 'stats') renderStats();
  if (name === 'settings' && typeof renderUsage === 'function') renderUsage();
  if (name === 'today' && !$('#chat-view').hidden && window.Chat) Chat.show();
  window.scrollTo(0, 0);
}
$$('.tabbar button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

// 기록 탭 안의 '대화 / 직접 입력' 전환
function setMode(mode) {
  $('#chat-view').hidden = mode !== 'chat';
  $('#form-view').hidden = mode !== 'form';
  $$('#tab-today .seg button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  if (mode === 'chat' && window.Chat) Chat.show();
}
$$('#tab-today .seg button').forEach(b => b.addEventListener('click', () => {
  if (b.dataset.mode === 'form') fillForm($('#date').value || today());
  setMode(b.dataset.mode);
}));

// 대화 화면에서도 쓰는 저장 함수
function saveEntry(date, data) {
  entries[date] = { ...data, updatedAt: Date.now() };
  persist(entries);
}

// 최근 7일 요약 (대화에서 참고하는 정보)
function recentSummary(excludeDate) {
  const days = daysBack(8).filter(d => d !== excludeDate).slice(-7);
  const rows = days.map(d => entries[d]).filter(Boolean);
  const mins = rows.filter(r => r.minutes != null).map(r => r.minutes);
  const moods = rows.map(r => r.mood).filter(Boolean);
  const y = new Date(); y.setDate(y.getDate() - 1);
  return {
    days: rows.length,
    avgMinutes: mins.length ? Math.round(avg(mins)) : null,
    avgMood: moods.length ? Math.round(avg(moods) * 10) / 10 : null,
    yesterday: entries[ymd(y)] || null,
  };
}

// ───────── 기록하기 ─────────
let mood = null;
function setMood(v) {
  mood = v;
  $$('.moods button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.mood) === v)));
}
$$('.moods button').forEach(b => b.addEventListener('click', () => setMood(Number(b.dataset.mood))));

function appRow(name = '', minutes = '') {
  const row = document.createElement('div');
  row.className = 'app-row';
  row.innerHTML = `
    <input type="text" class="app-name" placeholder="앱 이름 (예: 인스타그램)" value="${esc(name)}">
    <span class="min"><input type="number" class="app-min" inputmode="numeric" min="0" placeholder="0" value="${esc(minutes)}"></span>
    <button type="button" class="x" aria-label="이 앱 지우기">×</button>`;
  row.querySelector('.x').addEventListener('click', () => row.remove());
  $('#apps').append(row);
}
$('#add-app').addEventListener('click', () => { appRow(); $('#apps .app-row:last-child .app-name').focus(); });

function fillForm(date) {
  $('#date').value = date;
  const e = entries[date];
  setMood(e ? e.mood : null);
  $('#hours').value = e && e.minutes != null ? Math.floor(e.minutes / 60) : '';
  $('#minutes').value = e && e.minutes != null ? e.minutes % 60 : '';
  $('#note').value = e ? e.note || '' : '';
  $('#apps').innerHTML = '';
  (e && e.apps && e.apps.length ? e.apps : []).forEach(a => appRow(a.name, a.minutes));
  if (!e || !e.apps || !e.apps.length) appRow();
  $('#delete').hidden = !e;
  $('#save').textContent = e ? '수정 저장' : '저장';
}
$('#date').addEventListener('change', () => fillForm($('#date').value || today()));

$('#save').addEventListener('click', () => {
  const date = $('#date').value || today();
  if (!mood) { toast('기분을 먼저 골라주세요'); return; }
  const h = parseInt($('#hours').value, 10), m = parseInt($('#minutes').value, 10);
  const minutes = isNaN(h) && isNaN(m) ? null : (h || 0) * 60 + (m || 0);
  const apps = $$('#apps .app-row').map(r => ({
    name: r.querySelector('.app-name').value.trim(),
    minutes: parseInt(r.querySelector('.app-min').value, 10) || 0,
  })).filter(a => a.name);
  saveEntry(date, { mood, minutes, apps, note: $('#note').value.trim() });
  if (window.Chat) Chat.syncFromSaved(date);
  fillForm(date);
  toast('저장했어요');
});

$('#delete').addEventListener('click', () => {
  const date = $('#date').value;
  if (!entries[date] || !confirm(`${prettyDate(date)} 기록을 삭제할까요?`)) return;
  delete entries[date];
  persist(entries);
  if (window.Chat) Chat.syncFromSaved(date);
  fillForm(date);
  toast('삭제했어요');
});

// ───────── 지난 기록 ─────────
const MISSING_DAYS = 7;   // 최근 며칠 동안 기록이 빠진 날을 보여줄지

function renderHistory() {
  const items = [];
  // 오늘 대화를 시작했는데 아직 저장 전이면 "작성 중" 항목으로 보여줘요 (통계에는 들어가지 않아요)
  const live = window.Chat && Chat.inProgress();
  if (live && !entries[live.date]) items.push({ date: live.date, kind: 'live', draft: live.draft });
  Object.keys(entries).forEach(d => items.push({ date: d, kind: 'entry' }));
  // 처음 기록한 날 이후, 최근 며칠 중 기록이 없는 날 (오늘은 기록하기 탭에서 하니까 빼요)
  const first = items.map(i => i.date).sort()[0];
  if (first) {
    daysBack(MISSING_DAYS + 1).forEach(d => {
      if (d < today() && d >= first && !items.some(i => i.date === d)) items.push({ date: d, kind: 'missing' });
    });
  }
  items.sort((a, b) => b.date.localeCompare(a.date));

  $('#history-empty').hidden = items.length > 0;
  $('#history').innerHTML = items.map(historyItem).join('');
  $$('#history button').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.kind === 'live') { showTab('today'); setMode('chat'); return; }
    fillForm(b.dataset.date); showTab('today'); setMode('form');
  }));
}

function historyItem({ date, kind, draft }) {
  const row = (cls, emo, label, tag, sub, t) => `<li><button type="button" class="${cls}" data-date="${date}" data-kind="${kind}">
      <span class="emo" aria-label="${label}">${emo}</span>
      <span><span class="d">${prettyDate(date)}${tag ? ` <span class="tag">${tag}</span>` : ''}</span><span class="n">${esc(sub)}</span></span>
      <span class="t">${t}</span></button></li>`;
  const face = (mood, fallback) => (mood ? [MOODS[mood], MOOD_LABEL[mood]] : [fallback, '기분 기록 없음']);
  if (kind === 'live') return row('live', ...face(draft.mood, '💬'), '작성 중', '눌러서 대화 이어가기', fmtMin(draft.minutes));
  if (kind === 'missing') return row('missing', '＋', '기록 없음', '', '기록 없음 · 눌러서 기록하기', '');
  const e = entries[date];
  const sub = e.note || (e.apps && e.apps.length ? e.apps.map(a => a.name).join(', ') : '');
  // 대화만 하고 저장하지 않은 날은 다음에 앱을 열 때 자동으로 저장돼요 (chat.js 의 finalizePast)
  return row(e.auto ? 'auto' : '', ...face(e.mood, '📝'), e.auto ? '자동 저장' : '', sub, fmtMin(e.minutes));
}

// 목록에 없는 더 예전 날짜도 기록할 수 있게, 날짜를 골라 직접 입력으로 가요
$('#history-other').addEventListener('click', () => {
  const y = new Date(); y.setDate(y.getDate() - 1);
  fillForm(ymd(y));
  showTab('today'); setMode('form');
  const input = $('#date');
  input.focus();
  try { input.showPicker(); } catch { /* 지원하지 않으면 날짜 칸만 강조돼요 */ }
});

// ───────── 통계 ─────────
let range = 7;
let showTable = false;
$$('.seg button').forEach(b => b.addEventListener('click', () => {
  range = Number(b.dataset.range);
  $$('.seg button').forEach(x => x.classList.toggle('on', x === b));
  renderStats();
}));

function daysBack(n) {
  const out = [], d = new Date();
  for (let i = n - 1; i >= 0; i--) { const x = new Date(d); x.setDate(d.getDate() - i); out.push(ymd(x)); }
  return out;
}
const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

function renderStats() {
  const days = daysBack(range);
  const rows = days.map(d => ({ date: d, ...(entries[d] || {}) }));
  const logged = rows.filter(r => r.mood);
  const withTime = rows.filter(r => r.minutes != null);
  const el = $('#stats');

  if (!logged.length) {
    el.innerHTML = `<p class="empty">최근 ${range}일 동안 기록이 없어요.</p>`;
    return;
  }

  const avgMin = avg(withTime.map(r => r.minutes));
  const avgMood = avg(logged.map(r => r.mood));

  // 사용 시간이 많은 날 vs 적은 날의 기분 비교 (중앙값 기준)
  let insight = '';
  const both = rows.filter(r => r.mood && r.minutes != null);
  if (both.length >= 4) {
    const sorted = [...both].sort((a, b) => a.minutes - b.minutes);
    const half = Math.floor(sorted.length / 2);
    const low = sorted.slice(0, half), high = sorted.slice(sorted.length - half);
    const lm = avg(low.map(r => r.mood)), hm = avg(high.map(r => r.mood));
    const diff = hm - lm;
    const verdict = Math.abs(diff) < 0.3 ? '큰 차이가 없어요.'
      : diff < 0 ? '폰을 많이 쓴 날 기분이 더 낮았어요.' : '폰을 많이 쓴 날 기분이 더 높았어요.';
    insight = `<div class="card insight">
      <h2>사용 시간과 기분</h2>
      적게 쓴 날(평균 ${fmtMin(avg(low.map(r => r.minutes)))}) 기분 <b>${lm.toFixed(1)}</b> ·
      많이 쓴 날(평균 ${fmtMin(avg(high.map(r => r.minutes)))}) 기분 <b>${hm.toFixed(1)}</b><br>${verdict}
      <p class="hint" style="margin:6px 0 0">기분은 1(아주 나쁨)~5(아주 좋음). 기록 ${both.length}일 기준.</p></div>`;
  } else {
    insight = `<div class="card insight"><h2>사용 시간과 기분</h2>
      사용 시간과 기분을 함께 기록한 날이 4일 이상 모이면 비교해 드릴게요. (지금 ${both.length}일)</div>`;
  }

  // 앱별 합계
  const appSum = {};
  rows.forEach(r => (r.apps || []).forEach(a => { appSum[a.name] = (appSum[a.name] || 0) + a.minutes; }));
  const topApps = Object.entries(appSum).sort((a, b) => b[1] - a[1]).slice(0, 5);

  el.innerHTML = `
    <div class="tiles">
      <div class="tile"><div class="label">하루 평균 사용</div><div class="value">${fmtMin(avgMin == null ? null : Math.round(avgMin))}</div></div>
      <div class="tile"><div class="label">평균 기분</div><div class="value">${MOODS[Math.round(avgMood)]} ${avgMood.toFixed(1)}</div></div>
    </div>
    ${insight}
    <div class="card">
      <div class="chart-head"><h2>하루 사용 시간</h2><span class="key"><i style="background:var(--series-1)"></i>사용 시간</span></div>
      <div id="chart-time"></div>
    </div>
    <div class="card">
      <div class="chart-head"><h2>기분</h2><span class="key"><i style="background:var(--series-2);border-radius:50%"></i>기분</span></div>
      <div id="chart-mood"></div>
      <button type="button" class="linkish" id="toggle-table">${showTable ? '표 숨기기' : '표로 보기'}</button>
      <div id="table"></div>
    </div>
    ${topApps.length ? `<div class="card"><h2>많이 쓴 앱 (최근 ${range}일 합계)</h2><ul class="applist">
      ${topApps.map(([n, m]) => `<li><span>${esc(n)}</span><span class="v">${fmtMin(m)}</span></li>`).join('')}</ul></div>` : ''}`;

  drawTimeChart($('#chart-time'), rows);
  drawMoodChart($('#chart-mood'), rows);
  $('#toggle-table').addEventListener('click', () => { showTable = !showTable; renderStats(); });
  if (showTable) {
    $('#table').innerHTML = `<table class="data"><thead><tr><th>날짜</th><th>사용 시간</th><th>기분</th></tr></thead><tbody>
      ${rows.slice().reverse().map(r => `<tr><td>${shortDate(r.date)} (${WEEK[parse(r.date).getDay()]})</td>
        <td>${fmtMin(r.minutes)}</td><td>${r.mood ? `${MOODS[r.mood]} ${r.mood}` : '–'}</td></tr>`).join('')}
      </tbody></table>`;
  }
}

// ───────── 차트 (SVG) ─────────
// 두 값의 단위가 달라서 하나의 차트에 축 두 개를 쓰지 않고, 날짜 축을 맞춘 두 개의 차트로 나눴어요.
const W = 340, PAD_L = 34, PAD_R = 6;
const NS = 'http://www.w3.org/2000/svg';

function xScale(n) {
  const inner = W - PAD_L - PAD_R, step = inner / n;
  return { step, x: i => PAD_L + step * i + step / 2 };
}
function xLabels(rows, sx, y) {
  const every = rows.length <= 7 ? 1 : 5;
  return rows.map((r, i) => {
    const show = rows.length <= 7 || (rows.length - 1 - i) % every === 0;
    if (!show) return '';
    const lbl = rows.length <= 7 ? `${WEEK[parse(r.date).getDay()]}` : shortDate(r.date);
    return `<text x="${sx.x(i)}" y="${y}" text-anchor="middle">${lbl}</text>`;
  }).join('');
}
function niceMax(v) {
  const hours = Math.max(1, Math.ceil(v / 60));
  const step = hours <= 4 ? 1 : hours <= 8 ? 2 : 4;
  return Math.ceil(hours / step) * step * 60;
}

function hitLayer(svg, rows, sx, top, bottom) {
  const hl = document.createElementNS(NS, 'rect');
  hl.setAttribute('class', 'hl'); hl.setAttribute('y', top); hl.setAttribute('height', bottom - top);
  hl.setAttribute('width', sx.step); hl.setAttribute('rx', 4); hl.style.display = 'none';
  svg.insertBefore(hl, svg.firstChild);
  const pick = ev => {
    const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    const i = Math.floor((p.x - PAD_L) / sx.step);
    if (i < 0 || i >= rows.length) { hl.style.display = 'none'; hideTip(); return; }
    hl.style.display = ''; hl.setAttribute('x', PAD_L + sx.step * i);
    showTip(rows[i], ev.clientX, ev.clientY);
  };
  svg.addEventListener('pointermove', pick);
  svg.addEventListener('pointerdown', pick);
  svg.addEventListener('pointerleave', () => { hl.style.display = 'none'; hideTip(); });
}

function drawTimeChart(host, rows) {
  const H = 170, top = 8, bottom = H - 22;
  const sx = xScale(rows.length);
  const max = niceMax(Math.max(60, ...rows.map(r => r.minutes || 0)));
  const y = v => bottom - (v / max) * (bottom - top);
  const tickStep = max / 60 <= 4 ? 60 : max / 60 <= 8 ? 120 : 240;
  let grid = '';
  for (let v = tickStep; v <= max; v += tickStep) {
    grid += `<line class="grid" x1="${PAD_L}" x2="${W - PAD_R}" y1="${y(v)}" y2="${y(v)}"/>
             <text x="${PAD_L - 6}" y="${y(v) + 4}" text-anchor="end">${v / 60}h</text>`;
  }
  const bw = Math.max(3, Math.min(28, sx.step - 2)); // 막대 사이 2px 간격
  const bars = rows.map((r, i) => {
    if (r.minutes == null || r.minutes <= 0) return '';
    const x0 = sx.x(i) - bw / 2, y0 = y(r.minutes), h = bottom - y0, rr = Math.min(4, bw / 2, h);
    // 위쪽만 둥근 막대 (바닥은 기준선에 붙음)
    return `<path fill="var(--series-1)" d="M${x0},${bottom} V${y0 + rr} Q${x0},${y0} ${x0 + rr},${y0}
      H${x0 + bw - rr} Q${x0 + bw},${y0} ${x0 + bw},${y0 + rr} V${bottom} Z"/>`;
  }).join('');
  // 가장 많이 쓴 날 하나에만 값 표시
  let peak = -1; rows.forEach((r, i) => { if (r.minutes != null && (peak < 0 || r.minutes > rows[peak].minutes)) peak = i; });
  const peakLbl = peak >= 0 && rows[peak].minutes > 0
    ? `<text x="${sx.x(peak)}" y="${y(rows[peak].minutes) - 5}" text-anchor="middle" style="fill:var(--text-primary);font-weight:600">${fmtMin(rows[peak].minutes)}</text>` : '';
  host.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="날짜별 사용 시간 막대 차트">
    ${grid}<line class="base" x1="${PAD_L}" x2="${W - PAD_R}" y1="${bottom}" y2="${bottom}"/>
    ${bars}${peakLbl}${xLabels(rows, sx, H - 6)}</svg>`;
  hitLayer(host.querySelector('svg'), rows, sx, top, bottom);
}

function drawMoodChart(host, rows) {
  const H = 150, top = 10, bottom = H - 22;
  const sx = xScale(rows.length);
  const y = v => bottom - ((v - 1) / 4) * (bottom - top);
  let grid = '';
  for (let v = 1; v <= 5; v++) {
    grid += `<line class="grid" x1="${PAD_L}" x2="${W - PAD_R}" y1="${y(v)}" y2="${y(v)}"/>
             <text x="${PAD_L - 6}" y="${y(v) + 4}" text-anchor="end" style="font-size:13px">${MOODS[v]}</text>`;
  }
  // 기록이 없는 날은 선을 끊어요
  let d = '', pen = false;
  rows.forEach((r, i) => {
    if (r.mood) { d += `${pen ? 'L' : 'M'}${sx.x(i)},${y(r.mood)} `; pen = true; } else pen = false;
  });
  const r = rows.length > 14 ? 4 : 5;
  const dots = rows.map((row, i) => row.mood
    ? `<circle cx="${sx.x(i)}" cy="${y(row.mood)}" r="${r}" fill="var(--series-2)" stroke="var(--surface-1)" stroke-width="2"/>` : '').join('');
  host.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="날짜별 기분 차트">
    ${grid}<path d="${d}" fill="none" stroke="var(--series-2)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}${xLabels(rows, sx, H - 6)}</svg>`;
  hitLayer(host.querySelector('svg'), rows, sx, top, bottom);
}

// ───────── 툴팁 ─────────
function showTip(row, cx, cy) {
  const t = $('#tip');
  t.innerHTML = `<div style="font-weight:600;margin-bottom:2px">${prettyDate(row.date)}</div>
    <div class="r"><i style="background:var(--series-1)"></i>사용 시간 ${fmtMin(row.minutes)}</div>
    <div class="r"><i style="background:var(--series-2);border-radius:50%"></i>기분 ${row.mood ? `${MOODS[row.mood]} ${MOOD_LABEL[row.mood]}` : '–'}</div>`;
  t.hidden = false;
  const w = t.offsetWidth, h = t.offsetHeight;
  let left = cx - w / 2;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  let topPos = cy - h - 16; if (topPos < 8) topPos = cy + 16;
  t.style.left = `${left}px`; t.style.top = `${topPos}px`;
}
function hideTip() { $('#tip').hidden = true; }
window.addEventListener('scroll', hideTip, { passive: true });

// ───────── 키보드가 올라오면 하단 탭바 숨기기 ─────────
// 메신저 앱들처럼, 글을 입력하는 동안에는 탭바를 숨기고 입력창이 키보드 바로 위에 붙게 해요.
const isTyping = el => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'file', 'button'].includes(el.type)));
document.addEventListener('focusin', e => { if (isTyping(e.target)) document.body.classList.add('typing-mode'); });
document.addEventListener('focusout', () => {
  // 다른 입력칸으로 바로 옮겨가는 경우엔 깜빡이지 않도록 잠깐 기다렸다 확인해요
  setTimeout(() => { if (!isTyping(document.activeElement)) document.body.classList.remove('typing-mode'); }, 50);
});

// ───────── 백업 ─────────
$('#export').addEventListener('click', async () => {
  const blob = new Blob([JSON.stringify({ app: 'scrollog', version: 1, entries }, null, 2)], { type: 'application/json' });
  const name = `scrollog-backup-${today()}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Scrollog 백업' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#import').addEventListener('change', async ev => {
  const f = ev.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const incoming = data.entries || data;
    const n = Object.keys(incoming).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k)).length;
    if (!n) throw new Error('empty');
    if (!confirm(`${n}일치 기록을 불러올까요? 같은 날짜는 백업 내용으로 바뀌어요.`)) return;
    for (const [k, v] of Object.entries(incoming)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v && (v.mood || v.note || v.minutes != null)) entries[k] = v;
    persist(entries); renderStats(); toast('불러왔어요');
    if (window.Chat && incoming[today()]) Chat.syncFromSaved(today());
  } catch { toast('백업 파일을 읽지 못했어요'); }
  ev.target.value = '';
});

// ───────── 시작 ─────────
fillForm(today());
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
