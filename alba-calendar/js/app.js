/* ============================================================
 * 알바 캘린더 · 화면/이벤트 (바닐라 JS, 빌드 없음)
 * ============================================================ */
(function () {
  'use strict';

  var Calc = window.AlbaCalc;
  var Store = window.AlbaStore;

  /* ---------------- 브랜드 아이콘 (SVG) ---------------- */
  var LOGO_SVG = '<svg viewBox="0 0 48 48" aria-hidden="true">' +
    '<rect x="15.5" y="5" width="4.5" height="10" rx="2.25" fill="#ffffff" opacity=".92"/>' +
    '<rect x="28" y="5" width="4.5" height="10" rx="2.25" fill="#ffffff" opacity=".92"/>' +
    '<rect x="7" y="11" width="34" height="29" rx="7" fill="#fff"/>' +
    '<path d="M7 18.5h34" stroke="#d6e8ff" stroke-width="3"/>' +
    '<circle cx="15.5" cy="25" r="2.6" fill="#b9d9ff"/>' +
    '<circle cx="24" cy="25" r="2.6" fill="#b9d9ff"/>' +
    '<circle cx="32.5" cy="25" r="2.6" fill="#b9d9ff"/>' +
    '<circle cx="15.5" cy="32.5" r="2.6" fill="#b9d9ff"/>' +
    '<path d="M21.6 32.4l2.7 2.7 5.3-5.4" fill="none" stroke="#3182f6" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>' +
  '</svg>';
  var ICON_CALENDAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="3" y="4.5" width="18" height="16" rx="3.5"/>' +
    '<path d="M3 9.5h18"/>' +
    '<path d="M8 2.5v4M16 2.5v4"/>' +
    '<path d="M8 13.5h2.2M13.8 13.5H16M8 17h2.2"/>' +
  '</svg>';
  var ICON_WON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="9"/>' +
    '<path d="M6.8 8.8l2.3 6.6 2.9-6.6 2.9 6.6 2.3-6.6"/>' +
    '<path d="M8.3 12.8h7.4"/>' +
  '</svg>';
  var ICON_MEGAPHONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M4 9.5v5h3.5L13 18V6L7.5 9.5H4z"/>' +
    '<path d="M16.5 9c1 1 1 5 0 6"/>' +
    '<path d="M19 6.5c2.2 2.2 2.2 8.8 0 11"/>' +
  '</svg>';

  /* ---------------- 상태 ---------------- */
  var state = {
    mode: 'boot',           // boot | setup | login | app
    demo: false,
    backend: null,
    config: {},
    setupNotice: '',
    me: null,               // 내 프로필 {id, name, role}
    tab: 'calendar',        // calendar | settlements
    month: null,            // 보고 있는 달 'YYYY-MM'
    scheduleMap: new Map(), // 'workerId|YYYY-MM-DD' → row
    scheduleById: new Map(),// id → row
    settlements: [],
    profiles: [],
    holidays: new Map(),    // 'YYYY-MM-DD' → holiday row
    holidayFrom: null,
    holidayTo: null,
    notices: [],            // 공지사항 (최신순)
    fetchedFrom: null,
    fetchedTo: null,
    pastWeeks: 8,
    selection: new Set(),   // 알바생: 출근 예정으로 두고 싶은 날짜들 (달력 토글)
    holidayMode: false,     // 관리자: 휴무일 관리 모드
    sheet: null,            // { type: 'day', date } | { type: 'members' } | { type: 'notices' }
    addPick: { workerId: null, status: 'completed' },
    modal: null,
    loginError: '',
    lastLoginId: '',
    busy: false
  };
  var lastSheetKey = null;

  /* ---------------- 작은 도우미 ---------------- */
  function byId(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function keyOf(workerId, date) { return workerId + '|' + date; }
  function initialOf(name) { var s = String(name || '').trim(); return s ? s.charAt(0) : '?'; }
  function dayNum(date) { return Number(date.slice(8, 10)); }
  function isoToLocalYMD(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return Calc.todayStr(d);
  }
  function formatRangeShort(ws, we) {
    var am = Number(ws.slice(5, 7)), ad = Number(ws.slice(8, 10));
    var bm = Number(we.slice(5, 7)), bd = Number(we.slice(8, 10));
    if (am === bm) return am + '/' + ad + '~' + bd;
    return am + '/' + ad + '~' + bm + '/' + bd;
  }
  function paydayLabel(payDate, today) {
    if (payDate === today) return '오늘 지급일';
    if (payDate === Calc.addDays(today, 1)) return '내일 지급일';
    return '다음 지급일';
  }
  function workerProfiles() {
    return state.profiles.filter(function (p) { return p.role === 'worker'; });
  }
  function profileName(id) {
    if (state.me && state.me.id === id) return state.me.name;
    var p = state.profiles.find(function (x) { return x.id === id; });
    return p ? p.name : '알바생';
  }
  // 휴무 처리되는 날 = 관리자가 지정한 휴무일 또는 대한민국 법정 공휴일(자동 휴무)
  function isHoliday(date) { return state.holidays.has(date) || !!Calc.getPublicHoliday(date); }
  function holidayOf(date) { return state.holidays.get(date) || null; }
  function publicHolidayOf(date) { return Calc.getPublicHoliday(date); }
  // 셀 태그 HTML: 공휴일은 공휴일 이름, 관리자 지정 휴무일은 '휴무'
  function holidayTagHtml(date) {
    var pub = publicHolidayOf(date);
    if (pub) {
      var shortName = Calc.getPublicHolidayShort(date) || pub;
      return '<span class="cal-tag hol pub" title="' + esc('공휴일 · ' + pub) + '">' + esc(shortName) + '</span>';
    }
    return '<span class="cal-tag hol">휴무</span>';
  }
  function holidayAriaSuffix(date) {
    var pub = publicHolidayOf(date);
    if (pub) return ' 공휴일 ' + pub;
    return state.holidays.has(date) ? ' 휴무' : '';
  }
  function activeNotices() {
    return state.notices.filter(function (n) { return n.active !== false; });
  }

  /* ---------------- 토스트 ---------------- */
  function toast(message, type, ms) {
    var root = byId('toast-root');
    if (!root) return;
    var t = document.createElement('div');
    t.className = 'toast' + (type === 'error' ? ' error' : '');
    t.textContent = message;
    root.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('show'); });
    setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 260);
    }, ms || 2600);
  }

  /* ---------------- 클립보드 ---------------- */
  function getShareUrl() {
    return window.location.origin + window.location.pathname;
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select(); ta.setSelectionRange(0, ta.value.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function copyShareLink() {
    var url = getShareUrl();
    copyText(url).then(function (ok) {
      if (ok) toast('공유 링크를 복사했어요! 카톡으로 알바생에게 보내보세요 🎉');
      else toast('복사가 안 됐어요. 주소를 길게 눌러 복사해 주세요: ' + url, 'error', 6000);
    });
  }
  function copyInviteText() {
    var text = '📅 알바 캘린더에서 출근 일정을 등록해 주세요!\n\n' +
      '1) 아래 링크를 휴대폰 브라우저에서 여세요.\n' + getShareUrl() + '\n' +
      '2) 관리자에게 받은 아이디와 비밀번호로 로그인하세요.\n' +
      '3) 캘린더에서 출근 가능한 날(월~금)을 눌러 등록하면 돼요.\n' +
      '근무한 주의 주급은 다음 주 수요일에 정산돼요.';
    copyText(text).then(function (ok) {
      if (ok) toast('초대 문구를 복사했어요. 카톡에 붙여넣어 보내보세요.');
      else toast('복사가 안 됐어요. 잠시 후 다시 시도해 주세요.', 'error');
    });
  }

  /* ---------------- 데이터 ---------------- */
  function setScheduleRows(rows) {
    state.scheduleMap = new Map();
    state.scheduleById = new Map();
    (rows || []).forEach(function (r) {
      state.scheduleMap.set(keyOf(r.worker_id, r.work_date), r);
      state.scheduleById.set(r.id, r);
    });
  }
  function setHolidayRows(rows) {
    state.holidays = new Map();
    (rows || []).forEach(function (h) { state.holidays.set(h.date, h); });
  }
  function applyData(schedules, settlements, profiles) {
    setScheduleRows(schedules);
    state.settlements = settlements || [];
    state.profiles = profiles || [];
  }
  function initialRange() {
    var today = Calc.todayStr();
    var thisMon = Calc.getMonday(today);
    var grid = Calc.getMonthGrid(state.month || Calc.getMonthKey(today));
    var from = Calc.addDays(thisMon, -7 * (state.pastWeeks + 1));
    if (grid.start < from) from = grid.start;
    var to = Calc.addDays(thisMon, 7 * 2 + 4);
    if (grid.end > to) to = grid.end;
    return { from: from, to: to };
  }
  async function loadAll() {
    var range = initialRange();
    var res = await Promise.all([
      state.backend.listSchedules(range.from, range.to),
      state.backend.listSettlements(),
      state.backend.listProfiles(),
      state.backend.listHolidays(range.from, range.to),
      state.backend.listNotices()
    ]);
    state.fetchedFrom = range.from;
    state.fetchedTo = range.to;
    state.holidayFrom = range.from;
    state.holidayTo = range.to;
    applyData(res[0], res[1], res[2]);
    setHolidayRows(res[3]);
    state.notices = res[4] || [];
  }
  async function refreshData() {
    var hFrom = state.holidayFrom || state.fetchedFrom;
    var hTo = state.holidayTo || state.fetchedTo;
    var res = await Promise.all([
      state.backend.listSchedules(state.fetchedFrom, state.fetchedTo),
      state.backend.listSettlements(),
      state.backend.listProfiles(),
      state.backend.listHolidays(hFrom, hTo),
      state.backend.listNotices()
    ]);
    applyData(res[0], res[1], res[2]);
    setHolidayRows(res[3]);
    state.notices = res[4] || [];
  }
  async function ensureRange(from, to) {
    if (state.fetchedFrom && state.fetchedTo && from >= state.fetchedFrom && to <= state.fetchedTo) return;
    var f = state.fetchedFrom && state.fetchedFrom < from ? state.fetchedFrom : from;
    var t = state.fetchedTo && state.fetchedTo > to ? state.fetchedTo : to;
    var rows = await state.backend.listSchedules(f, t);
    state.fetchedFrom = f;
    state.fetchedTo = t;
    setScheduleRows(rows);
  }
  async function ensureHolidayRange(from, to) {
    if (state.holidayFrom && state.holidayTo && from >= state.holidayFrom && to <= state.holidayTo) return;
    var f = state.holidayFrom && state.holidayFrom < from ? state.holidayFrom : from;
    var t = state.holidayTo && state.holidayTo > to ? state.holidayTo : to;
    var rows = await state.backend.listHolidays(f, t);
    state.holidayFrom = f;
    state.holidayTo = t;
    setHolidayRows(rows);
  }

  function resetSelection() {
    state.selection = new Set();
    if (!state.me || state.me.role !== 'worker') return;
    state.scheduleMap.forEach(function (r, key) {
      if (r.worker_id === state.me.id && r.status === 'planned') state.selection.add(r.work_date);
    });
  }
  function sanitizeSelection() {
    // 그사이 관리자가 확정(완료/미출근)했거나 휴무일로 바꾼 날은 선택에서 뺀다
    state.selection.forEach(function (d) {
      var r = state.scheduleMap.get(keyOf(state.me.id, d));
      if ((r && (r.status === 'completed' || r.status === 'absent')) || isHoliday(d)) state.selection.delete(d);
    });
  }

  function getWorkerWeekSummary(workerId, weekStart) {
    var records = [];
    Calc.getWeekDays(weekStart).forEach(function (d) {
      var r = state.scheduleMap.get(keyOf(workerId, d));
      if (r) records.push(r);
    });
    return Calc.summarizeWeek(records);
  }

  /* ============================================================
   * 부트 / 인증
   * ============================================================ */
  var DEMO_FLAG_KEY = 'alba_demo_mode';
  function readDemoFlag() {
    try { return window.localStorage.getItem(DEMO_FLAG_KEY) === '1'; } catch (e) { return false; }
  }
  function writeDemoFlag(on) {
    try {
      if (on) window.localStorage.setItem(DEMO_FLAG_KEY, '1');
      else window.localStorage.removeItem(DEMO_FLAG_KEY);
    } catch (e) { /* 저장 불가 환경 무시 */ }
  }

  async function boot() {
    var cfg = window.ALBA_CONFIG || {};
    state.config = cfg;
    if (!Store.isConfigReady(cfg)) {
      // 데모(체험) 모드로 보고 있는 중이면 새로고침해도 데모를 이어간다
      if (readDemoFlag()) { await startDemo(); return; }
      state.mode = 'setup';
      render('top');
      return;
    }
    if (typeof window.supabase === 'undefined' || !window.supabase.createClient) {
      state.mode = 'setup';
      state.setupNotice = 'Supabase 라이브러리(CDN)를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 새로고침해 주세요.';
      render('top');
      return;
    }
    try {
      var sb = window.supabase.createClient(String(cfg.supabaseUrl).trim(), String(cfg.supabaseAnonKey).trim(), {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      });
      state.backend = Store.createSupabaseBackend(sb, cfg);
    } catch (err) {
      state.mode = 'setup';
      state.setupNotice = 'Supabase 연결 설정을 확인해 주세요. ' + Store.friendlyError(err);
      render('top');
      return;
    }
    try {
      var session = await state.backend.getSession();
      if (session) await enterApp(session.userId);
      else { state.mode = 'login'; render('top'); }
    } catch (err) {
      state.mode = 'login';
      state.loginError = Store.friendlyError(err);
      render('top');
    }
  }

  async function startDemo() {
    state.demo = true;
    writeDemoFlag(true);
    state.backend = Store.createDemoBackend();
    state.config = Object.assign({}, window.ALBA_CONFIG || {}, { loginDomain: 'alba.local' });
    state.mode = 'boot';
    render('top');
    try {
      var session = await state.backend.getSession();
      if (session) await enterApp(session.userId);
      else { state.mode = 'login'; state.loginError = ''; render('top'); }
    } catch (err) {
      state.mode = 'login';
      state.loginError = Store.friendlyError(err);
      render('top');
    }
  }

  async function enterApp(userId) {
    try {
      var profile = await state.backend.getProfile(userId);
      if (!profile) {
        await state.backend.signOut();
        state.mode = 'login';
        state.loginError = '계정 정보(프로필)를 찾을 수 없어요. 관리자에게 문의해 주세요.';
        render('top');
        return;
      }
      state.me = profile;
      state.tab = 'calendar';
      state.month = Calc.getMonthKey(Calc.todayStr());
      state.pastWeeks = 8;
      state.fetchedFrom = null;
      state.fetchedTo = null;
      state.holidayFrom = null;
      state.holidayTo = null;
      state.holidays = new Map();
      state.notices = [];
      state.holidayMode = false;
      state.sheet = null;
      state.modal = null;
      state.addPick = { workerId: null, status: 'completed' };
      state.loginError = '';
      await loadAll();
      resetSelection();
      sanitizeSelection();
      state.mode = 'app';
      renderSheet();
      renderModal();
      render('top');
    } catch (err) {
      state.mode = 'login';
      state.loginError = Store.friendlyError(err);
      render('top');
    }
  }

  async function doLogin() {
    if (state.busy) return;
    var idEl = byId('login-id');
    var pwEl = byId('login-pw');
    var id = idEl ? idEl.value : '';
    var pw = pwEl ? pwEl.value : '';
    state.lastLoginId = id.trim();
    if (!id.trim() || !pw) {
      state.loginError = '아이디와 비밀번호를 모두 입력해 주세요.';
      render('keep');
      return;
    }
    state.busy = true;
    state.loginError = '';
    var btn = document.querySelector('#login-form button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = '로그인 중…'; }
    try {
      var session = await state.backend.signIn(id, pw);
      state.busy = false;
      await enterApp(session.userId);
    } catch (err) {
      state.busy = false;
      state.loginError = Store.friendlyError(err);
      render('keep');
    }
  }

  async function doLogout() {
    try { await state.backend.signOut(); } catch (e) { /* 무시 */ }
    state.me = null;
    state.mode = 'login';
    state.tab = 'calendar';
    state.sheet = null;
    state.modal = null;
    state.selection = new Set();
    state.holidayMode = false;
    state.loginError = '';
    closeSheetState();
    renderModal();
    render('top');
    toast('로그아웃했어요.');
  }

  /* ============================================================
   * 렌더
   * ============================================================ */
  var lastMode = null;
  var lastTab = null;

  function render(scrollMode) {
    var y = window.scrollY;
    var app = byId('app');
    if (state.mode === 'boot') app.innerHTML = viewBoot();
    else if (state.mode === 'setup') app.innerHTML = viewSetup();
    else if (state.mode === 'login') app.innerHTML = viewLogin();
    else app.innerHTML = viewAppShell();

    var changed = lastMode !== state.mode || lastTab !== state.tab;
    lastMode = state.mode;
    lastTab = state.tab;
    if (scrollMode === 'top' || changed) window.scrollTo(0, 0);
    else window.scrollTo(0, y);
  }

  function viewBoot() {
    return '<div class="screen boot-screen"><div class="hero-brand"><div class="logo">' + LOGO_SVG + '</div><h1>알바 캘린더</h1><p>불러오는 중…</p></div></div>';
  }

  function brandHero() {
    return '<div class="hero-brand"><div class="logo">' + LOGO_SVG + '</div><h1>알바 캘린더</h1><p>출근 등록부터 주급 정산까지 한 번에</p></div>';
  }

  function viewSetup() {
    return '<div class="screen setup-screen">' + brandHero() +
      '<div class="card">' +
        '<h2 class="card-h">Supabase 연결만 하면 바로 쓸 수 있어요</h2>' +
        (state.setupNotice ? '<div class="form-error">' + esc(state.setupNotice) + '</div>' : '') +
        '<ol class="setup-steps">' +
          '<li><b>Supabase 프로젝트 만들기</b><span>supabase.com → New project (무료)</span></li>' +
          '<li><b>테이블·권한 만들기</b><span>SQL Editor에 <code>supabase/schema.sql</code> 전체를 붙여넣고 Run</span></li>' +
          '<li><b>주소와 키 복사</b><span>Project Settings → API 의 Project URL, anon public key</span></li>' +
          '<li><b>config.js에 붙여넣기</b><span>supabaseUrl · supabaseAnonKey 칸을 채우고 저장(다시 배포)</span></li>' +
        '</ol>' +
        '<pre class="code-sample">window.ALBA_CONFIG = {\n  supabaseUrl: "https://내프로젝트.supabase.co",\n  supabaseAnonKey: "eyJhbGci..."\n};</pre>' +
      '</div>' +
      '<button class="btn primary big block" data-action="start-demo">데모로 먼저 화면 둘러보기</button>' +
      '<p class="hint center">설정 순서는 README.md에 그대로 적어 두었어요.</p>' +
    '</div>';
  }

  function viewLogin() {
    var html = '<div class="screen login-screen">' + brandHero() +
      '<form id="login-form" class="card login-card" novalidate>' +
        '<label class="field"><span>아이디 또는 이메일</span>' +
          '<input id="login-id" name="loginId" type="text" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="예: minji 또는 minji@alba.local" value="' + esc(state.lastLoginId) + '">' +
        '</label>' +
        '<label class="field"><span>비밀번호</span>' +
          '<input id="login-pw" name="password" type="password" autocomplete="current-password" placeholder="비밀번호">' +
        '</label>' +
        (state.loginError ? '<div class="form-error" role="alert">' + esc(state.loginError) + '</div>' : '') +
        '<button type="submit" class="btn primary big block">로그인</button>' +
      '</form>';
    if (state.demo && state.backend && state.backend.DEMO_ACCOUNTS) {
      html += '<div class="card demo-accounts">' +
        '<h2 class="card-h">데모 계정으로 체험해 보세요</h2>' +
        '<p class="hint">누르면 바로 로그인돼요. 비밀번호는 모두 <code>1234</code></p>' +
        '<div class="demo-chips">' +
        state.backend.DEMO_ACCOUNTS.map(function (a) {
          return '<button type="button" class="demo-chip" data-action="fill-demo" data-id="' + esc(a.loginId) + '" data-pw="' + esc(a.password) + '">' +
            '<span class="demo-role">' + esc(a.label) + '</span><b>' + esc(a.loginId) + '</b><span>/ ' + esc(a.password) + '</span></button>';
        }).join('') +
        '</div></div>';
    }
    html += '<div class="card guide-card">' +
      '<h2 class="card-h">계정 안내</h2>' +
      '<ul class="guide-list">' +
        '<li><b>알바생</b><span>관리자(사장님)가 만들어 준 아이디와 비밀번호로 로그인해요. 아직 계정이 없으면 관리자에게 요청하세요.</span></li>' +
        '<li><b>관리자</b><span>모든 알바생의 일정과 정산을 관리하고, <b>공유 링크 복사</b>로 알바생에게 앱 주소를 보낼 수 있어요.</span></li>' +
        '<li><b>계정 만들기</b><span>계정은 관리자가 Supabase 대시보드에서 추가해요. 자세한 순서는 README.md의 “계정 만들기”에 있어요.</span></li>' +
      '</ul>' +
    '</div>';
    html += '</div>';
    return html;
  }

  function viewAppShell() {
    var me = state.me;
    var isAdmin = me.role === 'admin';
    var html = '<div class="shell">';
    html += '<header class="topbar">' +
      '<div class="topbar-brand"><span class="logo-sm">' + LOGO_SVG + '</span><span>알바 캘린더</span></div>' +
      '<div class="topbar-user">' +
        '<span class="user-name">' + esc(me.name) + '</span>' +
        '<span class="badge role-' + me.role + '">' + (isAdmin ? '관리자' : '알바생') + '</span>' +
        '<button class="btn ghost tiny" data-action="logout">로그아웃</button>' +
      '</div>' +
    '</header>';
    if (state.demo) {
      html += '<div class="demo-banner"><span>🧪 데모(체험) 모드예요. 이 브라우저에만 저장되고 실제 데이터가 아니에요.</span>' +
        '<span class="demo-banner-btns"><button class="link-btn" data-action="demo-reset">초기화</button>' +
        '<button class="link-btn" data-action="exit-demo">데모 종료</button></span></div>';
    }
    if (isAdmin) {
      html += '<div class="admin-tools">' +
        '<button class="tool-btn" data-action="share-link"><span class="tool-ico">🔗</span>공유 링크 복사</button>' +
        '<button class="tool-btn" data-action="open-members"><span class="tool-ico">👥</span>알바생 관리</button>' +
      '</div>';
    }
    html += '<main class="main">' + (state.tab === 'calendar' ? viewCalendarTab() : viewSettlementTab()) + '</main>';
    html += '<nav class="tabbar" aria-label="주요 메뉴">' +
      '<button class="tab-btn' + (state.tab === 'calendar' ? ' active' : '') + '" data-action="switch-tab" data-tab="calendar"><span class="tab-ico">' + ICON_CALENDAR + '</span><span>캘린더</span></button>' +
      '<button class="tab-btn' + (state.tab === 'settlements' ? ' active' : '') + '" data-action="switch-tab" data-tab="settlements"><span class="tab-ico">' + ICON_WON + '</span><span>정산</span></button>' +
    '</nav>';
    html += '</div>';
    return html;
  }

  /* ---------------- 캘린더 탭 ---------------- */
  function viewCalendarTab() {
    var isAdmin = state.me.role === 'admin';
    var html = viewNoticeCard() + viewMonthNav() + viewMonthCalendar() + viewLegend();
    if (isAdmin) html += viewAdminMonthSummary();
    else html += viewWorkerRegister() + viewWorkerMonthSummary();
    return html;
  }

  /* ---------------- 공지사항 (짧은 메모) ---------------- */
  function viewNoticeCard() {
    var isAdmin = state.me.role === 'admin';
    var active = activeNotices();
    if (!isAdmin && !active.length) return '';
    if (isAdmin) {
      var preview;
      if (active.length) {
        preview = '<span class="notice-line clamp">' + esc(active[0].content) + '</span>' +
          (active.length > 1 ? '<span class="notice-more">외 ' + (active.length - 1) + '건</span>' : '');
      } else if (state.notices.length) {
        preview = '<span class="notice-line placeholder">숨긴 공지 ' + state.notices.length + '개가 있어요 · 탭해서 관리</span>';
      } else {
        preview = '<span class="notice-line placeholder">공지사항을 남겨보세요 · 탭해서 작성</span>';
      }
      return '<button type="button" class="notice-card admin" data-action="open-notices" aria-label="공지사항 관리">' +
        '<span class="notice-icon">' + ICON_MEGAPHONE + '</span>' +
        '<span class="notice-body"><span class="notice-label">공지</span>' + preview + '</span>' +
        '<span class="notice-edit">편집</span>' +
      '</button>';
    }
    var lines = active.slice(0, 2).map(function (n) {
      return '<span class="notice-line clamp">' + esc(n.content) + '</span>';
    }).join('');
    return '<div class="notice-card" role="note" aria-label="공지사항">' +
      '<span class="notice-icon">' + ICON_MEGAPHONE + '</span>' +
      '<span class="notice-body"><span class="notice-label">공지</span>' + lines + '</span>' +
    '</div>';
  }

  /* ---------------- 월간 내비 ---------------- */
  function viewMonthNav() {
    var today = Calc.todayStr();
    var thisKey = Calc.getMonthKey(today);
    var key = state.month;
    var info = Calc.getMonthInfo(key);
    var rel = Calc.getRelativeMonthLabel(key, today);
    var isAdmin = state.me.role === 'admin';
    var html = '<section class="card month-nav">' +
      '<div class="month-switch">' +
        '<button type="button" class="nav-arrow" data-action="month-move" data-delta="-1" aria-label="이전 달">‹</button>' +
        '<div class="month-title-wrap">' +
          '<div class="month-title">' + esc(Calc.formatMonthKo(key)) + '</div>' +
          '<div class="month-sub">' +
            (rel ? '<span class="chip-rel">' + rel + '</span>' : '<span class="chip-rel muted">' + info.year + '년</span>') +
            '<span>월~금 기준 · 주급은 다음 주 수요일 정산</span>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="nav-arrow" data-action="month-move" data-delta="1" aria-label="다음 달">›</button>' +
      '</div>' +
      '<div class="month-quick">' +
        '<div class="seg month-seg" role="group" aria-label="달 빠른 이동">' +
          '<button type="button" class="' + (key === thisKey ? 'active' : '') + '" data-action="month-goto" data-offset="0">이번 달</button>' +
          '<button type="button" class="' + (key === Calc.shiftMonth(thisKey, 1) ? 'active' : '') + '" data-action="month-goto" data-offset="1">다음 달</button>' +
        '</div>' +
        (isAdmin ? '<button type="button" class="holiday-mode-btn' + (state.holidayMode ? ' active' : '') + '" data-action="toggle-holiday-mode" aria-pressed="' + (state.holidayMode ? 'true' : 'false') + '">' +
          '<span class="hm-dot"></span>휴무일 관리</button>' : '') +
      '</div>' +
    '</section>';
    if (isAdmin && state.holidayMode) {
      html += '<div class="holiday-mode-banner" role="status">' +
        '<b>휴무일 관리 모드</b>' +
        '<span>날짜를 탭하면 휴무일로 지정하거나 해제해요. 법정 공휴일은 자동 휴무이고, 알바생은 휴무일·공휴일을 출근 예정으로 등록할 수 없어요.</span>' +
      '</div>';
    }
    return html;
  }

  /* ---------------- 월간 캘린더 ---------------- */
  function getEntriesForDate(date) {
    var out = [];
    if (state.me.role === 'admin') {
      state.profiles.forEach(function (p) {
        var r = state.scheduleMap.get(keyOf(p.id, date));
        if (r) out.push({ row: r, worker: p });
      });
      out.sort(function (a, b) { return String(a.worker.name).localeCompare(String(b.worker.name), 'ko'); });
    } else {
      var r = state.scheduleMap.get(keyOf(state.me.id, date));
      if (r) out.push({ row: r, worker: state.me });
    }
    return out;
  }

  function weekTotals(weekStart) {
    var ids = state.me.role === 'admin'
      ? workerProfiles().map(function (w) { return w.id; })
      : [state.me.id];
    var cur = 0, exp = 0, curNet = 0, expNet = 0, curTax = 0, expTax = 0, rec = 0;
    ids.forEach(function (id) {
      var s = getWorkerWeekSummary(id, weekStart);
      cur += s.current.amount;
      exp += s.expected.amount;
      curNet += s.current.net;
      expNet += s.expected.net;
      curTax += s.current.withholding;
      expTax += s.expected.withholding;
      rec += s.expectedDays + s.absentDays;
    });
    return {
      current: cur, expected: exp,
      currentNet: curNet, expectedNet: expNet,
      currentWithholding: curTax, expectedWithholding: expTax,
      recordDays: rec
    };
  }

  function viewWeekPayBar(weekStart) {
    var info = Calc.getWeekInfo(weekStart);
    var t = weekTotals(weekStart);
    var rel = Calc.getRelativeWeekLabel(weekStart, Calc.todayStr());
    return '<div class="cal-week-pay' + (rel === '이번 주' ? ' this-week' : '') + '">' +
      '<div class="cwp-row">' +
        '<span class="cwp-range">' + formatRangeShort(info.weekStart, info.weekEnd) + (rel ? ' · ' + rel : '') + '</span>' +
        '<span class="cwp-exp">예상 실입금 <b>' + Calc.formatWon(t.expectedNet) + '</b></span>' +
      '</div>' +
      '<div class="cwp-row sub">' +
        '<span>현재 실입금 <b>' + Calc.formatWon(t.currentNet) + '</b></span>' +
        '<span>총 지급액 ' + Calc.formatWon(t.expected) + ' · 3.3% 공제 ' + Calc.formatWon(t.expectedWithholding) + '</span>' +
      '</div>' +
    '</div>';
  }

  function viewCalendarCell(date, today) {
    var isAdmin = state.me.role === 'admin';
    var info = Calc.getMonthInfo(state.month);
    var inMonth = date >= info.monthStart && date <= info.monthEnd;
    var dow = Calc.getISODow(date);
    var weekend = dow >= 6;
    var hol = isHoliday(date);
    var isPubHol = !!publicHolidayOf(date);
    var cls = ['cal-cell'];
    if (!inMonth) cls.push('other-month');
    if (weekend) cls.push('weekend'); else cls.push('weekday');
    if (date === today) cls.push('today');
    if (hol) cls.push('holiday');
    if (isPubHol) cls.push('pub-holiday');
    var mark = '';
    if (isAdmin) {
      var entries = getEntriesForDate(date);
      if (entries.length) cls.push('has-entries');
      if (hol) {
        mark = holidayTagHtml(date);
      } else if (entries.length) {
        var counts = { completed: 0, planned: 0, absent: 0 };
        entries.forEach(function (e) { counts[e.row.status] = (counts[e.row.status] || 0) + 1; });
        var dots = '';
        ['completed', 'planned', 'absent'].forEach(function (st) {
          var n = Math.min(counts[st], 2);
          for (var i = 0; i < n; i++) dots += '<i class="cal-dot st-' + st + '"></i>';
        });
        if (entries.length > 2) dots += '<em>+' + (entries.length - 2) + '</em>';
        mark = '<span class="cal-dots">' + dots + '</span>';
      }
    } else {
      var row = state.scheduleMap.get(keyOf(state.me.id, date));
      var locked = !!row && (row.status === 'completed' || row.status === 'absent');
      var selected = state.selection.has(date);
      if (hol) {
        mark = holidayTagHtml(date);
      } else if (locked) {
        cls.push('locked', 'st-' + row.status);
        mark = '<span class="cal-tag st-' + row.status + '">' + (row.status === 'completed' ? '완료' : '미출근') + '</span>';
      } else if (!weekend) {
        if (row && row.status === 'planned' && selected) {
          cls.push('selected', 'st-planned');
          mark = '<span class="cal-tag st-planned">예정</span>';
        } else if (row && row.status === 'planned' && !selected) {
          cls.push('will-cancel');
          mark = '<span class="cal-tag cancel">취소</span>';
        } else if (selected) {
          cls.push('selected');
          mark = '<span class="cal-tag sel">선택</span>';
        }
      }
    }
    return '<button type="button" class="' + cls.join(' ') + '" data-action="day-tap" data-date="' + date + '" aria-label="' + esc(Calc.formatDateKoLong(date) + holidayAriaSuffix(date)) + '">' +
      '<span class="cal-dnum">' + dayNum(date) + '</span>' + mark +
    '</button>';
  }

  function viewMonthCalendar() {
    var grid = Calc.getMonthGrid(state.month);
    var today = Calc.todayStr();
    var isAdmin = state.me.role === 'admin';
    var html = '<section class="card month-card' + (isAdmin && state.holidayMode ? ' holiday-mode' : '') + '" aria-label="월간 출근 현황">' +
      '<div class="cal-dow-row">' +
        Calc.WEEKDAY_KO_SUN.map(function (w, i) { return '<span class="' + (i === 0 || i === 6 ? 'weekend' : '') + '">' + w + '</span>'; }).join('') +
      '</div>' +
      '<div class="month-grid">';
    grid.weeks.forEach(function (week, wi) {
      // 행은 일요일~토요일 7일. 주급 요약 바는 이 행에 표시된 월~금(행의 월요일 시작) 기준.
      var weekMon = grid.weekStarts[wi];
      html += '<div class="cal-week" data-week="' + weekMon + '" data-sunday="' + week[0] + '">' +
        '<div class="cal-cells">' +
          week.map(function (d) { return viewCalendarCell(d, today); }).join('') +
        '</div>' +
        viewWeekPayBar(weekMon) +
      '</div>';
    });
    html += '</div></section>';
    return html;
  }

  function viewLegend() {
    return '<div class="legend">' +
      '<span class="legend-item"><i class="dot st-planned"></i>출근 예정</span>' +
      '<span class="legend-item"><i class="dot st-completed"></i>출근 완료</span>' +
      '<span class="legend-item"><i class="dot st-absent"></i>미출근</span>' +
      '<span class="legend-item"><i class="dot hol"></i>휴무·공휴일</span>' +
    '</div>';
  }

  /* ---------------- 알바생 캘린더 ---------------- */
  function workerPlanDiff() {
    var meId = state.me.id;
    var toAdd = [];
    var toRemove = [];
    state.selection.forEach(function (d) {
      var row = state.scheduleMap.get(keyOf(meId, d));
      if (!row) toAdd.push(d);
    });
    state.scheduleMap.forEach(function (r) {
      if (r.worker_id === meId && r.status === 'planned' && !state.selection.has(r.work_date)) toRemove.push(r.work_date);
    });
    toAdd.sort();
    toRemove.sort();
    return { toAdd: toAdd, toRemove: toRemove };
  }

  function viewWorkerRegister() {
    var diff = workerPlanDiff();
    var toAdd = diff.toAdd.filter(function (d) { return !isHoliday(d); });
    var toRemove = diff.toRemove;
    var html = '<section class="card register-card">' +
      '<div class="card-head"><h2>출근 예정 등록</h2><span class="hint">캘린더에서 날짜를 눌러 선택</span></div>' +
      '<p class="desc">출근할 수 있는 날(월~금)을 캘린더에서 눌러 선택하세요. <b>휴무일·공휴일</b>과 관리자가 확정한 날은 선택할 수 없어요.</p>';
    if (toAdd.length || toRemove.length) {
      html += '<div class="pending-chips">' +
        toAdd.map(function (d) { return '<span class="pchip add">+' + esc(Calc.formatDateShort(d)) + ' 예정</span>'; }).join('') +
        toRemove.map(function (d) { return '<span class="pchip remove">−' + esc(Calc.formatDateShort(d)) + ' 취소</span>'; }).join('') +
      '</div>';
    }
    var btnLabel, disabled = false;
    if (toAdd.length && toRemove.length) btnLabel = '변경 저장 (등록 ' + toAdd.length + '일 · 취소 ' + toRemove.length + '일)';
    else if (toAdd.length) btnLabel = toAdd.length + '일 출근 예정 등록하기';
    else if (toRemove.length) btnLabel = '출근 예정 ' + toRemove.length + '일 취소하기';
    else { btnLabel = '저장할 변경 사항이 없어요'; disabled = true; }

    html += '<button type="button" class="btn primary big block" data-action="save-plan"' + (disabled ? ' disabled' : '') + '>' + btnLabel + '</button>' +
      '<p class="hint center">‘출근 완료’·‘미출근’은 관리자가 확정한 기록이라 바꿀 수 없어요. · 휴무일·공휴일은 선택 불가</p>' +
    '</section>';
    return html;
  }

  function payTiles(summary) {
    var cur = summary.current;
    var exp = summary.expected;
    var subCur = '출근 완료 ' + summary.completedDays + '일' + (summary.completedDays ? ' · 일당 ' + Calc.formatWon(cur.dailyRate) : '');
    var subExp;
    if (summary.plannedDays > 0) subExp = '완료 ' + summary.completedDays + '일 + 예정 ' + summary.plannedDays + '일 = ' + summary.expectedDays + '일';
    else subExp = '예정된 출근 없음';
    return '<div class="pay-two">' +
      '<div class="pay-tile current">' +
        '<span class="pay-label">현재 출근 기준 금액 (세전)</span>' +
        '<strong class="pay-amount">' + Calc.formatWon(cur.amount) + '</strong>' +
        '<span class="pay-tax">3.3% 공제 ' + Calc.formatWon(cur.withholding) + '</span>' +
        '<span class="pay-net">실입금 <b>' + Calc.formatWon(cur.net) + '</b></span>' +
        '<span class="pay-sub">' + subCur + '</span>' +
      '</div>' +
      '<div class="pay-tile expected">' +
        '<span class="pay-label">예상 주급 (세전)</span>' +
        '<strong class="pay-amount">' + Calc.formatWon(exp.amount) + '</strong>' +
        '<span class="pay-tax">3.3% 공제 ' + Calc.formatWon(exp.withholding) + '</span>' +
        '<span class="pay-net">실입금 <b>' + Calc.formatWon(exp.net) + '</b></span>' +
        '<span class="pay-sub">' + subExp + '</span>' +
      '</div>' +
    '</div>';
  }

  function viewWorkerMonthSummary() {
    var weekMons = Calc.getMonthWeeks(state.month);
    var today = Calc.todayStr();
    var thisMon = Calc.getMonday(today);
    var html = '<section class="card summary-card">' +
      '<div class="card-head"><h2>주별 주급 요약</h2><span class="hint">' + esc(Calc.formatMonthKo(state.month)) + ' · 월~금 기준</span></div>' +
      '<div class="week-sum-list">';
    weekMons.forEach(function (mon) {
      var s = getWorkerWeekSummary(state.me.id, mon);
      var info = Calc.getWeekInfo(mon);
      var rel = Calc.getRelativeWeekLabel(mon, today);
      html += '<div class="ws-item' + (mon === thisMon ? ' this-week' : '') + '" data-week="' + mon + '">' +
        '<div class="ws-head">' +
          '<div class="ws-title"><b>' + esc(Calc.formatWeekRange(info.weekStart, info.weekEnd)) + '</b>' +
            (rel ? '<span class="chip-rel">' + rel + '</span>' : '') + '</div>' +
          '<span class="ws-payday">' + esc(Calc.formatDateShort(info.payDate)) + ' 지급</span>' +
        '</div>' +
        payTiles(s) +
        (s.absentDays ? '<p class="absent-note">미출근 ' + s.absentDays + '일은 금액에 포함되지 않아요.</p>' : '') +
        (s.expectedDays === 4 && s.completedDays < 4 ? '<p class="bonus-note">4일째부터는 하루 50,000원! 예정대로 출근하면 이 주 전체가 일당 50,000원으로 계산돼요.</p>' : '') +
      '</div>';
    });
    html += '</div>' +
      '<div class="tier-note">주 1~3일 출근 → 하루 45,000원 · 주 4~5일 출근 → 그 주 모든 날 하루 50,000원 · 지급일은 다음 주 수요일 · 주급은 3.3% 원천징수 공제 후 입금</div>' +
    '</section>';
    return html;
  }

  /* ---------------- 관리자 캘린더 ---------------- */
  function viewAdminMonthSummary() {
    var workers = workerProfiles();
    if (!workers.length) {
      return '<section class="card admin-summary"><div class="card-head"><h2>주별 주급 요약</h2></div>' +
        '<p class="empty-msg">아직 알바생 계정이 없어요. 위의 <b>알바생 관리</b>에서 계정 추가 방법을 확인하세요.</p></section>';
    }
    var weeks = Calc.getMonthWeeks(state.month);
    var today = Calc.todayStr();
    var thisMon = Calc.getMonday(today);
    var html = '<div class="sec-title">주별 주급 요약</div><div class="admin-month-summary">';
    weeks.forEach(function (mon) {
      var info = Calc.getWeekInfo(mon);
      var rel = Calc.getRelativeWeekLabel(mon, today);
      var totCur = 0, totExp = 0, totCurNet = 0, totExpNet = 0, totCurTax = 0, totExpTax = 0;
      var rows = workers.map(function (w) {
        var s = getWorkerWeekSummary(w.id, mon);
        totCur += s.current.amount;
        totExp += s.expected.amount;
        totCurNet += s.current.net;
        totExpNet += s.expected.net;
        totCurTax += s.current.withholding;
        totExpTax += s.expected.withholding;
        return '<div class="mt-row">' +
          '<span class="mt-name">' + esc(w.name) + '</span>' +
          '<span class="mt-count"><b>' + s.completedDays + '</b> / ' + s.plannedDays + (s.absentDays ? ' <small>(미출근 ' + s.absentDays + ')</small>' : '') + '</span>' +
          '<span class="mt-money">' + Calc.formatWon(s.current.amount) + '<small>실입금 ' + Calc.formatWon(s.current.net) + '</small></span>' +
          '<span class="mt-money">' + Calc.formatWon(s.expected.amount) + '<small>실입금 ' + Calc.formatWon(s.expected.net) + '</small></span>' +
        '</div>';
      }).join('');
      html += '<section class="card admin-summary admin-week-card' + (mon === thisMon ? ' this-week' : '') + '" data-week="' + mon + '">' +
        '<div class="card-head">' +
          '<h2>' + esc(Calc.formatWeekRange(info.weekStart, info.weekEnd)) + (rel ? ' <span class="chip-rel">' + rel + '</span>' : '') + '</h2>' +
          '<span class="hint">' + esc(Calc.formatDateShort(info.payDate)) + ' 지급</span>' +
        '</div>' +
        '<div class="mini-table">' +
          '<div class="mt-row mt-head"><span>알바생</span><span>완료 / 예정</span><span>현재 기준(세전)</span><span>예상 주급(세전)</span></div>' +
          rows +
          '<div class="mt-row mt-total"><span>합계</span><span></span>' +
            '<span class="mt-money">' + Calc.formatWon(totCur) + '<small>실입금 ' + Calc.formatWon(totCurNet) + '</small></span>' +
            '<span class="mt-money">' + Calc.formatWon(totExp) + '<small>실입금 ' + Calc.formatWon(totExpNet) + '</small></span></div>' +
        '</div>' +
        '<p class="aw-tax">3.3% 공제 — 현재 기준 ' + Calc.formatWon(totCurTax) + ' · 예상 기준 ' + Calc.formatWon(totExpTax) + '</p>' +
      '</section>';
    });
    html += '</div>';
    return html;
  }

  /* ============================================================
   * 정산 탭
   * ============================================================ */
  function buildPayRow(worker, weekStart) {
    var live = getWorkerWeekSummary(worker.id, weekStart);
    var st = null;
    for (var i = 0; i < state.settlements.length; i++) {
      var s = state.settlements[i];
      if (s.worker_id === worker.id && s.week_start === weekStart) { st = s; break; }
    }
    var row;
    if (st) {
      row = {
        worker: worker, hasSettlement: true, settlementId: st.id,
        workedDays: st.worked_days, dailyRate: st.daily_rate, amount: st.amount,
        status: st.status, confirmedAt: st.confirmed_at, paidAt: st.paid_at, live: live
      };
    } else {
      row = {
        worker: worker, hasSettlement: false, settlementId: null,
        workedDays: live.completedDays, dailyRate: live.current.dailyRate, amount: live.current.amount,
        status: 'pending', confirmedAt: null, paidAt: null, live: live
      };
    }
    row.include = row.hasSettlement || live.completedDays > 0 || live.plannedDays > 0 || live.absentDays > 0;
    return row;
  }

  function buildPaydays() {
    var today = Calc.todayStr();
    var thisMon = Calc.getMonday(today);
    var isAdmin = state.me.role === 'admin';
    var upcoming = [], past = [];
    for (var i = state.pastWeeks; i >= 0; i--) {
      var ws = Calc.addDays(thisMon, -7 * i);
      var info = Calc.getWeekInfo(ws);
      var rows;
      if (isAdmin) {
        rows = workerProfiles().map(function (w) { return buildPayRow(w, ws); });
      } else {
        rows = [buildPayRow(state.me, ws)];
      }
      var isUpcoming = info.payDate >= today;
      var payload = {
        weekStart: info.weekStart, weekEnd: info.weekEnd, payDate: info.payDate,
        rows: isAdmin ? rows.filter(function (r) { return r.include; }) : rows
      };
      payload.total = payload.rows.reduce(function (sum, r) { return sum + r.amount; }, 0);
      payload.pendingRows = payload.rows.filter(function (r) { return !r.hasSettlement && r.live.completedDays > 0; });
      payload.confirmedRows = payload.rows.filter(function (r) { return r.status === 'confirmed'; });
      var hasValue = payload.rows.some(function (r) { return r.hasSettlement || r.live.completedDays > 0; });
      if (isUpcoming) upcoming.push(payload);
      else if (hasValue) past.push(payload);
    }
    upcoming.sort(function (a, b) { return a.payDate < b.payDate ? -1 : 1; });
    past.sort(function (a, b) { return a.payDate > b.payDate ? -1 : 1; });
    return { upcoming: upcoming, past: past };
  }

  function settleBadge(status) {
    return '<span class="badge settle-' + status + '">' + Calc.settlementStatusLabel(status) + '</span>';
  }

  function viewSettlementTab() {
    return state.me.role === 'admin' ? viewAdminSettlements() : viewWorkerSettlements();
  }

  /* ---------------- 알바생 정산 화면 ---------------- */
  function viewWorkerSettlements() {
    var data = buildPaydays();
    var today = Calc.todayStr();
    var html = '';
    if (data.upcoming.length) {
      html += viewWorkerPayCard(data.upcoming[0], true, today);
      if (data.upcoming.length > 1) {
        html += '<h2 class="sec-title">그다음 지급일</h2>';
        data.upcoming.slice(1).forEach(function (p) { html += viewWorkerPayCard(p, false, today); });
      }
    }
    html += '<h2 class="sec-title">지난 정산 내역</h2>';
    if (!data.past.length) {
      html += '<div class="card empty-card">아직 지난 정산 내역이 없어요.</div>';
    } else {
      html += '<div class="hist-list">' + data.past.map(function (p) { return viewWorkerHistItem(p.rows[0], p); }).join('') + '</div>';
    }
    html += '<div class="card rule-card">' +
      '<b>주급 계산 규칙</b>' +
      '<p>월~금 중 ‘출근 완료’ 일수로 계산해요. 주 1~3일은 하루 45,000원, 주 4~5일은 그 주 모든 날 하루 50,000원이에요. ‘출근 예정’은 예상 주급에만 포함돼요.</p>' +
      '<p>한 주 근무분은 다음 주 수요일에 정산돼요. (예: 3월 2일~6일 근무 → 3월 11일 수요일)</p>' +
      '<p>주급(총 지급액)에서 3.3% 원천징수 공제 후 입금돼요. (예: 총 225,000원 → 공제 7,425원 → 실입금 217,575원)</p>' +
    '</div>';
    return html;
  }

  function viewWorkerPayCard(p, isHero, today) {
    var row = p.rows[0];
    var live = row.live;
    var status = row.status;
    var label = isHero ? paydayLabel(p.payDate, today) : '그다음 지급일';
    if (status === 'paid') label = isHero ? '지급 완료' : '그다음 지급일 · 지급 완료';
    var body;
    if (status === 'pending') {
      body = payTiles(live);
      if (live.absentDays) body += '<p class="absent-note">미출근 ' + live.absentDays + '일은 금액에 포함되지 않아요.</p>';
    } else {
      var tax = Calc.calcWithholding(row.amount);
      body = '<div class="pay-single">' +
        '<span class="pay-label">' + (status === 'paid' ? '지급한 총 금액 (세전)' : '확정된 총 지급액 (세전)') + '</span>' +
        '<strong class="pay-amount">' + Calc.formatWon(row.amount) + '</strong>' +
        '<span class="pay-tax">3.3% 공제 ' + Calc.formatWon(tax.withholding) + '</span>' +
        '<span class="pay-net">실입금 <b>' + Calc.formatWon(tax.net) + '</b></span>' +
        '<span class="pay-sub">출근 완료 ' + row.workedDays + '일 · 일당 ' + Calc.formatWon(row.dailyRate) + '</span>' +
      '</div>';
    }
    var note = '';
    if (status === 'confirmed') {
      var cd = isoToLocalYMD(row.confirmedAt);
      note = '<p class="pay-note">✅ ' + (cd ? esc(Calc.formatDateKo(cd)) : '') + ' 관리자가 정산을 확정했어요. 이제 금액이 바뀌지 않아요.</p>';
    } else if (status === 'paid') {
      var pd = isoToLocalYMD(row.paidAt);
      note = '<p class="pay-note">🎉 ' + (pd ? esc(Calc.formatDateKo(pd)) : '') + ' 지급 완료됐어요.</p>';
    } else {
      note = '<p class="pay-note">관리자가 출근 내역을 확인한 뒤 ‘정산 확정’을 누르면 금액이 확정돼요.</p>';
    }
    return '<section class="card pay-card' + (isHero ? ' hero' : '') + '">' +
      '<div class="pay-card-head">' +
        '<div><div class="hero-label">' + label + '</div><div class="hero-date">' + esc(Calc.formatDateKo(p.payDate)) + '</div></div>' +
        settleBadge(status) +
      '</div>' +
      '<div class="hero-sub">근무 기간 · <b>' + esc(Calc.formatWeekRange(p.weekStart, p.weekEnd)) + '</b></div>' +
      '<div class="hero-sub">내 출근 일수 · 출근 완료 <b>' + live.completedDays + '일</b>' + (live.plannedDays ? ' <span class="muted">(예정 ' + live.plannedDays + '일)</span>' : '') + '</div>' +
      body + note +
    '</section>';
  }

  function viewWorkerHistItem(row, p) {
    var pending = row.status === 'pending';
    var note = '';
    if (pending) {
      note = '<p class="hist-note">아직 관리자가 확정하지 않았어요. 출근 완료 기준 금액이에요.' +
        (row.live.plannedDays ? ' (예정 ' + row.live.plannedDays + '일은 미포함)' : '') + '</p>';
    } else if (row.status === 'confirmed') {
      note = '<p class="hist-note">정산 확정됨 · 아직 지급 전이에요.</p>';
    }
    var histTax = Calc.calcWithholding(row.amount);
    return '<div class="card hist-item">' +
      '<div class="hist-top">' +
        '<div><span class="hist-date">' + esc(Calc.formatDateKo(p.payDate)) + ' 지급</span>' +
        '<span class="hist-week">근무 기간 ' + esc(Calc.formatWeekRange(p.weekStart, p.weekEnd)) + '</span></div>' +
        settleBadge(row.status) +
      '</div>' +
      '<div class="hist-figures">' +
        '<span>출근 <b>' + row.workedDays + '일</b></span>' +
        '<span>일당 <b>' + Calc.formatWon(row.dailyRate) + '</b></span>' +
        '<strong class="hist-amount">' + Calc.formatWon(row.amount) + '</strong>' +
      '</div>' +
      '<div class="hist-net">총 지급액(세전) ' + Calc.formatWon(histTax.gross) + ' · 3.3% 공제 ' + Calc.formatWon(histTax.withholding) + ' → 실입금 <b>' + Calc.formatWon(histTax.net) + '</b></div>' +
      note +
    '</div>';
  }

  /* ---------------- 관리자 정산 화면 ---------------- */
  function viewAdminSettlements() {
    var data = buildPaydays();
    var html = '';
    if (data.upcoming.length) {
      html += '<h2 class="sec-title">정산할 지급일</h2>';
      data.upcoming.forEach(function (p) { html += viewAdminPaydayCard(p); });
    }
    html += '<h2 class="sec-title">지난 지급일</h2>';
    if (!data.past.length) {
      html += '<div class="card empty-card">아직 지난 정산 내역이 없어요.</div>';
    } else {
      html += data.past.map(function (p) { return viewAdminPaydayCard(p); }).join('');
    }
    if (state.pastWeeks < 52) {
      html += '<button type="button" class="btn ghost block" data-action="more-history">이전 지급일 더 보기</button>';
    }
    html += '<div class="card rule-card">' +
      '<b>정산 규칙</b>' +
      '<p>‘출근 완료’ 일수로만 계산해요. 주 1~3일은 하루 45,000원, 주 4~5일은 그 주 모든 날 하루 50,000원이에요. ‘출근 예정’은 확정 전 예상에만 보여요.</p>' +
      '<p>한 주(월~금) 근무분은 다음 주 수요일에 지급해요. ‘정산 확정’을 누르면 그 금액이 기록으로 남고, 이후 출근 기록을 바꿔도 금액은 변하지 않아요.</p>' +
      '<p>주급(총 지급액)에서 3.3% 원천징수 공제 후 입금돼요. (예: 총 225,000원 → 공제 7,425원 → 실입금 217,575원)</p>' +
    '</div>';
    return html;
  }

  function viewAdminPaydayCard(p) {
    var payTax = Calc.calcWithholding(p.total);
    var html = '<section class="card payday-card">' +
      '<div class="pd-head">' +
        '<div><div class="pd-date">' + esc(Calc.formatDateKo(p.payDate)) + '</div>' +
        '<div class="pd-range">근무 기간 · ' + esc(Calc.formatWeekRange(p.weekStart, p.weekEnd)) + '</div></div>' +
      '</div>' +
      '<div class="pay-summary-row">' +
        '<div class="ps-item"><span>총 지급액 (세전)</span><strong>' + Calc.formatWon(payTax.gross) + '</strong></div>' +
        '<div class="ps-item tax"><span>3.3% 공제</span><strong>-' + Calc.formatWon(payTax.withholding) + '</strong></div>' +
        '<div class="ps-item net"><span>실입금액</span><strong>' + Calc.formatWon(payTax.net) + '</strong></div>' +
      '</div>';
    if (!p.rows.length) {
      html += '<p class="empty-msg">이 주에는 아직 등록된 출근 일정이 없어요.</p>';
    } else {
      html += p.rows.map(function (r) { return viewAdminSettleRow(r, p); }).join('');
    }
    if (p.pendingRows.length) {
      var n = p.pendingRows.length;
      var sum = p.pendingRows.reduce(function (s, r) { return s + r.amount; }, 0);
      html += '<div class="pd-actions">' +
        '<button type="button" class="btn primary block" data-action="confirm-settlement" data-week="' + p.weekStart + '">' +
          (n > 1 ? n + '명 ' : '') + '정산 확정하기 · ' + Calc.formatWon(sum) +
        '</button>' +
        '<p class="hint center">출근 완료 기준 총 지급액(세전)이에요. 확정하면 기록으로 남고 이후 출근 기록이 바뀌어도 금액은 그대로예요. 실입금은 3.3% 공제 후 금액이에요.</p>' +
      '</div>';
    }
    html += '</section>';
    return html;
  }

  function viewAdminSettleRow(r, p) {
    var st = r.status;
    var rowTax = Calc.calcWithholding(r.amount);
    var html = '<div class="settle-row st-' + st + '">' +
      '<div class="sr-top"><span class="sr-name">' + esc(r.worker.name) + '</span>' + settleBadge(st) + '</div>' +
      '<div class="sr-grid">' +
        '<div><span class="sr-l">근무 기간</span><span class="sr-v">' + formatRangeShort(p.weekStart, p.weekEnd) + '</span></div>' +
        '<div><span class="sr-l">실제 출근</span><span class="sr-v">' + r.workedDays + '일</span></div>' +
        '<div><span class="sr-l">적용 일당</span><span class="sr-v">' + Calc.formatWon(r.dailyRate) + '</span></div>' +
        '<div><span class="sr-l">총 지급액(세전)</span><span class="sr-v sr-amount">' + Calc.formatWon(r.amount) + '</span></div>' +
      '</div>' +
      '<div class="sr-net">3.3% 공제 ' + Calc.formatWon(rowTax.withholding) + ' → 실입금 <b>' + Calc.formatWon(rowTax.net) + '</b></div>';
    if (st === 'pending') {
      if (r.live.plannedDays) html += '<div class="sr-note">예정 ' + r.live.plannedDays + '일은 아직 미포함 (출근 완료 기준)</div>';
      if (r.live.absentDays) html += '<div class="sr-note">미출근 ' + r.live.absentDays + '일</div>';
    } else if (st === 'confirmed') {
      var cd = isoToLocalYMD(r.confirmedAt);
      html += '<div class="sr-confirm-line">' + (cd ? esc(Calc.formatDateKo(cd)) + ' 확정 · ' : '') +
        '<button type="button" class="btn small primary" data-action="mark-paid" data-id="' + esc(r.settlementId) + '" data-name="' + esc(r.worker.name) + '" data-amount="' + r.amount + '">지급 완료로 표시</button></div>';
    } else if (st === 'paid') {
      var pd = isoToLocalYMD(r.paidAt);
      html += '<div class="sr-paid">✓ ' + (pd ? esc(Calc.formatDateKo(pd)) + ' ' : '') + '지급 완료</div>';
    }
    html += '</div>';
    return html;
  }

  /* ============================================================
   * 바텀 시트 (날짜 상세 / 알바생 관리)
   * ============================================================ */
  function openSheet(sheet) {
    state.sheet = sheet;
    state.addPick = { workerId: null, status: 'completed' };
    lastSheetKey = null;
    renderSheet();
    document.body.classList.add('no-scroll');
  }
  function closeSheetState() {
    state.sheet = null;
    lastSheetKey = null;
    document.body.classList.remove('no-scroll');
    var root = byId('sheet-root');
    if (root) root.innerHTML = '';
  }
  function closeSheet() {
    closeSheetState();
  }

  function renderSheet() {
    var root = byId('sheet-root');
    if (!root) return;
    if (!state.sheet) { root.innerHTML = ''; return; }
    // 추가 선택이 이미 그 날 일정이 있는 알바생이면 해제
    if (state.sheet.type === 'day' && state.addPick.workerId) {
      if (state.scheduleMap.get(keyOf(state.addPick.workerId, state.sheet.date))) state.addPick.workerId = null;
    }
    var key = state.sheet.type + ':' + (state.sheet.date || '');
    var same = key === lastSheetKey;
    lastSheetKey = key;
    var inner;
    if (state.sheet.type === 'day') inner = viewDaySheet(state.sheet.date);
    else if (state.sheet.type === 'notices') inner = viewNoticesSheet();
    else inner = viewMembersSheet();
    root.innerHTML = '<div class="overlay' + (same ? ' no-anim' : '') + '" data-overlay="sheet"></div>' +
      '<div class="sheet' + (same ? ' no-anim' : '') + '" role="dialog" aria-modal="true">' + inner + '</div>';
  }

  function segStatusBtn(id, status, label, current) {
    var active = current === status;
    return '<button type="button" class="' + (active ? 'active' : '') + '" data-action="set-status" data-id="' + esc(id) + '" data-status="' + status + '" aria-pressed="' + (active ? 'true' : 'false') + '">' + label + '</button>';
  }

  function viewDaySheet(date) {
    var isAdmin = state.me.role === 'admin';
    var today = Calc.todayStr();
    var html = '<div class="sheet-grab"></div>' +
      '<div class="sheet-head">' +
        '<div><h2>' + esc(Calc.formatDateKo(date)) + '</h2>' +
        '<span class="hint">' + date.slice(0, 4) + '년' + (date === today ? ' · 오늘' : (date < today ? ' · 지난 날' : '')) + '</span></div>' +
        '<button type="button" class="icon-btn" data-action="close-sheet" aria-label="닫기">✕</button>' +
      '</div>';

    var holRow = holidayOf(date);
    var pubHol = publicHolidayOf(date);
    if (pubHol) {
      html += '<div class="sheet-holiday-banner pub"><b>공휴일</b><span>이 날은 공휴일(' + esc(pubHol) + ')이라 자동으로 휴무예요. 알바생은 출근 예정을 등록할 수 없어요.' +
        (holRow && holRow.reason ? ' · ' + esc(holRow.reason) : '') + '</span></div>';
    } else if (holRow) {
      html += '<div class="sheet-holiday-banner"><b>휴무</b><span>이 날은 휴무일로 지정돼 있어요' + (holRow.reason ? ' · ' + esc(holRow.reason) : '') + '</span></div>';
    }

    if (!isAdmin) {
      var row = state.scheduleMap.get(keyOf(state.me.id, date));
      if (pubHol) {
        html += '<p class="empty-msg">공휴일(' + esc(pubHol) + ')에는 출근 예정을 등록할 수 없어요.</p>';
        return html;
      }
      if (holRow) {
        html += '<p class="empty-msg">휴무일에는 출근 예정을 등록할 수 없어요.</p>';
        return html;
      }
      if (!row) {
        html += '<p class="empty-msg">이 날은 아직 등록한 일정이 없어요.<br>캘린더의 <b>출근 예정 등록</b>에서 선택할 수 있어요.</p>';
      } else {
        var st = row.status;
        html += '<div class="day-detail st-' + st + '">' +
          '<div class="dd-top"><span class="dd-name">' + esc(state.me.name) + '</span><span class="badge st-' + st + '">' + Calc.statusLabel(st) + '</span></div>' +
          (st === 'planned'
            ? '<p class="dd-desc">관리자가 출근을 확정하기 전이에요. 아직 바꿀 수 있어요.</p>' +
              '<button type="button" class="btn danger-ghost block" data-action="cancel-my-plan" data-date="' + date + '">출근 예정 취소하기</button>'
            : '<p class="dd-desc">관리자가 확정한 기록이에요. 바꿀 수 없어요.</p>') +
        '</div>';
      }
      return html;
    }

    var entries = getEntriesForDate(date);
    if (!entries.length) {
      html += '<p class="empty-msg">아직 이 날 등록된 일정이 없어요.</p>';
    } else {
      html += '<ul class="day-entries">';
      entries.forEach(function (e) {
        var st = e.row.status;
        html += '<li class="day-entry st-' + st + '">' +
          '<div class="de-top"><span class="de-name">' + esc(e.worker.name) + '</span><span class="badge st-' + st + '">' + Calc.statusLabel(st) + '</span></div>' +
          '<div class="de-bottom">' +
            '<div class="seg status-seg" role="group" aria-label="' + esc(e.worker.name) + ' 출근 상태">' +
              segStatusBtn(e.row.id, 'planned', '출근 예정', st) +
              segStatusBtn(e.row.id, 'completed', '출근 완료', st) +
              segStatusBtn(e.row.id, 'absent', '미출근', st) +
            '</div>' +
            '<button type="button" class="icon-btn danger" data-action="delete-schedule" data-id="' + esc(e.row.id) + '" data-name="' + esc(e.worker.name) + '" aria-label="' + esc(e.worker.name) + ' 일정 삭제">🗑</button>' +
          '</div>' +
        '</li>';
      });
      html += '</ul>';
    }

    var allWorkers = workerProfiles();
    var scheduledIds = entries.map(function (e) { return e.row.worker_id; });
    var available = allWorkers.filter(function (w) { return scheduledIds.indexOf(w.id) === -1; });
    html += '<div class="add-box">' +
      '<h3>예정에 없던 출근 추가</h3>';
    if (!allWorkers.length) {
      html += '<p class="empty-msg">아직 알바생 계정이 없어요. <b>알바생 관리</b>에서 계정 추가 방법을 확인하세요.</p>';
    } else if (!available.length) {
      html += '<p class="empty-msg">이 날은 모든 알바생이 이미 등록돼 있어요.</p>';
    } else {
      html += '<div class="worker-picks">' + available.map(function (w) {
        var on = state.addPick.workerId === w.id;
        return '<button type="button" class="wchip' + (on ? ' on' : '') + '" data-action="add-pick-worker" data-id="' + esc(w.id) + '">' + esc(w.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="seg add-status" role="group" aria-label="추가할 상태">' +
        '<button type="button" class="' + (state.addPick.status === 'completed' ? 'active' : '') + '" data-action="add-pick-status" data-status="completed">출근 완료로 추가</button>' +
        '<button type="button" class="' + (state.addPick.status === 'planned' ? 'active' : '') + '" data-action="add-pick-status" data-status="planned">출근 예정으로 추가</button>' +
      '</div>' +
      '<button type="button" class="btn primary block" data-action="add-schedule" data-date="' + date + '"' + (state.addPick.workerId ? '' : ' disabled') + '>출근 추가하기</button>';
    }
    html += '</div>';

    if (pubHol) {
      // 법정 공휴일은 자동 휴무 — 해제 버튼 없이 안내만 하고, 관리자의 출근 기록은 그대로 남길 수 있어요.
      html += '<div class="holiday-box on pub">' +
        '<div class="hb-info"><b>공휴일 · ' + esc(pubHol) + '</b>' +
          '<span>법정 공휴일이라 자동으로 휴무 처리돼요. 해제할 수 없지만 필요하면 출근 기록은 남길 수 있어요.</span></div>' +
      '</div>';
    } else {
      html += '<div class="holiday-box' + (holRow ? ' on' : '') + '">' +
        '<div class="hb-info"><b>' + (holRow ? '휴무일로 지정됨' : '휴무일로 지정') + '</b>' +
          '<span>' + (holRow ? '해제하면 알바생이 다시 이 날을 출근 예정으로 선택할 수 있어요.' : '지정하면 이 날의 출근 예정은 취소되고, 알바생은 이 날을 선택할 수 없어요.') + '</span></div>' +
        '<button type="button" class="btn ' + (holRow ? 'ghost' : 'soft') + ' small" data-action="toggle-holiday" data-date="' + date + '">' + (holRow ? '휴무일 해제' : '휴무일로 지정') + '</button>' +
      '</div>';
    }
    return html;
  }

  function viewNoticesSheet() {
    var notices = state.notices.slice().sort(function (a, b) {
      if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });
    var html = '<div class="sheet-grab"></div>' +
      '<div class="sheet-head">' +
        '<div><h2>공지사항</h2><span class="hint">캘린더 맨 위에 최신 공개 공지 최대 2건이 보여요</span></div>' +
        '<button type="button" class="icon-btn" data-action="close-sheet" aria-label="닫기">✕</button>' +
      '</div>';
    html += '<button type="button" class="btn primary block big" data-action="notice-new">+ 새 공지 작성</button>';
    html += '<ul class="notice-list">';
    if (!notices.length) {
      html += '<li class="notice-empty">아직 공지가 없어요. 위의 <b>새 공지 작성</b>으로 첫 공지를 남겨보세요.</li>';
    } else {
      notices.forEach(function (n) {
        var dt = isoToLocalYMD(n.updated_at || n.created_at);
        html += '<li class="notice-item' + (n.active ? '' : ' off') + '">' +
          '<div class="ni-top"><span class="badge ' + (n.active ? 'ni-on' : 'ni-off') + '">' + (n.active ? '공개 중' : '숨김') + '</span>' +
            '<span class="ni-date">' + (dt ? esc(Calc.formatDateKo(dt)) : '') + '</span></div>' +
          '<p class="ni-content">' + esc(n.content) + '</p>' +
          '<div class="ni-actions">' +
            '<button type="button" class="btn ghost tiny" data-action="notice-edit" data-id="' + esc(n.id) + '">수정</button>' +
            '<button type="button" class="btn ' + (n.active ? 'ghost' : 'soft') + ' tiny" data-action="notice-toggle-active" data-id="' + esc(n.id) + '" data-active="' + (n.active ? '0' : '1') + '">' + (n.active ? '숨기기' : '다시 공개') + '</button>' +
          '</div>' +
        '</li>';
      });
    }
    html += '</ul>';
    return html;
  }

  function viewMembersSheet() {
    var order = { admin: 0, worker: 1 };
    var profiles = state.profiles.slice().sort(function (a, b) {
      if (a.role !== b.role) return order[a.role] - order[b.role];
      return String(a.created_at).localeCompare(String(b.created_at));
    });
    var workers = profiles.filter(function (p) { return p.role === 'worker'; });
    var html = '<div class="sheet-grab"></div>' +
      '<div class="sheet-head">' +
        '<div><h2>알바생 관리</h2><span class="hint">구성원 ' + profiles.length + '명 · 알바생 ' + workers.length + '명</span></div>' +
        '<button type="button" class="icon-btn" data-action="close-sheet" aria-label="닫기">✕</button>' +
      '</div>';
    html += '<ul class="member-list">' + profiles.map(function (p) {
      return '<li>' +
        '<span class="avatar">' + esc(initialOf(p.name)) + '</span>' +
        '<div class="mem-info"><strong>' + esc(p.name) + '</strong><span class="badge role-' + p.role + '">' + (p.role === 'admin' ? '관리자' : '알바생') + '</span></div>' +
        '<button type="button" class="btn ghost tiny" data-action="rename-profile" data-id="' + esc(p.id) + '" data-name="' + esc(p.name) + '">이름 변경</button>' +
      '</li>';
    }).join('') + '</ul>';
    html += '<div class="invite-guide">' +
      '<h3>새 알바생 계정 추가하는 법</h3>' +
      '<ol>' +
        '<li><span class="step-n">1</span><div class="step-t"><b>Supabase 대시보드</b> 접속 → 왼쪽 <b>Authentication</b> → <b>Users</b></div></li>' +
        '<li><span class="step-n">2</span><div class="step-t"><b>Add user</b> → <b>Create new user</b> 클릭</div></li>' +
        '<li><span class="step-n">3</span><div class="step-t">이메일 칸에 <code>아이디@alba.local</code> (예: <code>minji@alba.local</code>), 비밀번호를 정하고 <b>Auto Confirm User</b>를 켠 뒤 <b>Create user</b></div></li>' +
        '<li><span class="step-n">4</span><div class="step-t">알바생은 앱 로그인 화면에서 아이디 <code>minji</code> 와 비밀번호만 입력하면 돼요</div></li>' +
        '<li><span class="step-n">5</span><div class="step-t">이름이 영문이면 위 목록의 <b>이름 변경</b>으로 한글 이름으로 바꿔 주세요</div></li>' +
      '</ol>' +
      '<button type="button" class="btn ghost block" data-action="copy-invite">📋 초대 문구 + 링크 복사</button>' +
      '<p class="hint">앱 주소는 화면 위의 <b>공유 링크 복사</b> 버튼으로도 복사할 수 있어요.</p>' +
    '</div>';
    return html;
  }

  /* ============================================================
   * 모달 (확인 / 입력)
   * ============================================================ */
  function openModal(opts) {
    state.modal = Object.assign({ kind: 'confirm', busy: false }, opts);
    renderModal();
  }
  function openPrompt(opts) {
    state.modal = Object.assign({ kind: 'prompt', busy: false }, opts);
    renderModal();
  }
  function closeModal() {
    state.modal = null;
    renderModal();
  }
  function renderModal() {
    var root = byId('modal-root');
    if (!root) return;
    var m = state.modal;
    if (!m) { root.innerHTML = ''; return; }
    var inner;
    if (m.kind === 'prompt') {
      var fieldHtml;
      if (m.multiline) {
        fieldHtml = '<textarea id="prompt-input" rows="4" maxlength="' + (m.maxlength || 200) + '" placeholder="' + esc(m.placeholder || '') + '">' + esc(m.value || '') + '</textarea>';
      } else {
        fieldHtml = '<input id="prompt-input" type="text" maxlength="' + (m.maxlength || 40) + '" autocomplete="off" value="' + esc(m.value || '') + '" placeholder="' + esc(m.placeholder || '') + '">';
      }
      inner = '<form id="prompt-form" novalidate>' +
        '<h3 class="modal-title">' + esc(m.title) + '</h3>' +
        '<label class="field"><span>' + esc(m.label || '') + '</span>' + fieldHtml +
        '</label>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn ghost" data-action="confirm-cancel">취소</button>' +
          '<button type="submit" class="btn primary"' + (m.busy ? ' disabled' : '') + '>' + esc(m.confirmText || '확인') + '</button>' +
        '</div>' +
      '</form>';
    } else {
      inner = '<h3 class="modal-title">' + esc(m.title) + '</h3>' +
        '<div class="modal-body">' + (m.html || '') + '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn ghost" data-action="confirm-cancel">' + esc(m.cancelText || '취소') + '</button>' +
          '<button type="button" class="btn ' + (m.danger ? 'danger' : 'primary') + '" data-action="confirm-ok"' + (m.busy ? ' disabled' : '') + '>' + esc(m.confirmText || '확인') + '</button>' +
        '</div>';
    }
    root.innerHTML = '<div class="overlay modal-overlay" data-overlay="modal"><div class="modal" role="dialog" aria-modal="true">' + inner + '</div></div>';
  }
  async function doConfirmOk() {
    var m = state.modal;
    if (!m || m.busy) return;
    m.busy = true;
    renderModal();
    try {
      await m.onConfirm();
      state.modal = null;
      renderModal();
    } catch (err) {
      m.busy = false;
      renderModal();
      toast(Store.friendlyError(err), 'error');
      // 다른 사람이 먼저 바꾼 경우 등 → 최신 상태로 새로고침
      try { await refreshData(); render('keep'); renderSheet(); } catch (e2) { /* 무시 */ }
    }
  }
  async function doPromptSubmit() {
    var m = state.modal;
    if (!m || m.kind !== 'prompt' || m.busy) return;
    var input = byId('prompt-input');
    var val = input ? input.value : '';
    m.value = val;
    m.busy = true;
    renderModal();
    try {
      var ok = await m.onSubmit(val);
      if (ok === false) {
        m.busy = false;
        renderModal();
        var again = byId('prompt-input');
        if (again) { again.focus(); }
        return;
      }
      state.modal = null;
      renderModal();
    } catch (err) {
      m.busy = false;
      renderModal();
      toast(Store.friendlyError(err), 'error');
    }
  }

  /* ============================================================
   * 동작들
   * ============================================================ */
  function safe(p) {
    Promise.resolve(p).catch(function (err) {
      console.error(err);
      toast(Store.friendlyError(err), 'error');
    });
  }

  async function gotoMonth(monthKey) {
    var key = Calc.normalizeMonthKey(monthKey);
    state.month = key;
    var grid = Calc.getMonthGrid(key);
    try {
      await Promise.all([
        ensureRange(grid.start, grid.end),
        ensureHolidayRange(grid.start, grid.end)
      ]);
    } catch (err) {
      toast(Store.friendlyError(err), 'error');
    }
    resetSelection();
    sanitizeSelection();
    render('top');
  }

  function switchTab(tab) {
    if (state.tab === tab) return;
    state.tab = tab;
    render('top');
  }

  async function savePlan(el) {
    if (state.me.role !== 'worker') return;
    var diff = workerPlanDiff();
    var toAdd = diff.toAdd.slice();
    var toRemove = diff.toRemove.slice();
    if (!toAdd.length && !toRemove.length) return;
    // 휴무일·공휴일은 저장 단계에서도 막는다 (혹시 그사이 휴무일로 바뀐 경우, 공휴일로 선택된 경우)
    var holidayAdds = toAdd.filter(function (d) { return isHoliday(d); });
    if (holidayAdds.length) {
      holidayAdds.forEach(function (d) { state.selection.delete(d); });
      render('keep');
      var blockedDate = holidayAdds[0];
      var blockedPub = publicHolidayOf(blockedDate);
      if (blockedPub) {
        toast('공휴일(' + blockedPub + ')이라 출근 예정으로 등록할 수 없어요. (' + Calc.formatDateKo(blockedDate) + ')', 'error', 3600);
      } else {
        toast('휴무일로 지정된 날은 출근 예정으로 등록할 수 없어요. (' + Calc.formatDateKo(blockedDate) + ')', 'error', 3600);
      }
      return;
    }
    var meId = state.me.id;
    if (el) { el.disabled = true; el.textContent = '저장 중…'; }
    try {
      if (toAdd.length) await state.backend.addPlanned(meId, toAdd, meId);
      if (toRemove.length) await state.backend.deletePlanned(meId, toRemove);
      await refreshData();
      sanitizeSelection();
      resetSelection();
      render('keep');
      var msg;
      if (toAdd.length && toRemove.length) msg = toAdd.length + '일 추가하고 ' + toRemove.length + '일 취소했어요.';
      else if (toAdd.length) msg = toAdd.length + '일을 출근 예정으로 등록했어요. 🎉';
      else msg = toRemove.length + '일 출근 예정을 취소했어요.';
      toast(msg);
    } catch (err) {
      try { await refreshData(); resetSelection(); } catch (e2) { /* 무시 */ }
      render('keep');
      toast(Store.friendlyError(err), 'error');
    }
  }

  async function handleDayTap(date) {
    var isAdmin = state.me.role === 'admin';
    if (isAdmin) {
      if (state.holidayMode) { await doToggleHoliday(date); return; }
      openSheet({ type: 'day', date: date });
      return;
    }
    if (isHoliday(date)) {
      var pubHol = publicHolidayOf(date);
      if (pubHol) toast('공휴일(' + pubHol + ')이라 출근 예정으로 선택할 수 없어요.', 'error', 3200);
      else toast('휴무일로 지정된 날은 출근 예정으로 선택할 수 없어요.', 'error');
      return;
    }
    if (Calc.getISODow(date) >= 6) {
      toast('출근일은 월요일~금요일만 선택할 수 있어요.', 'error');
      return;
    }
    var row = state.scheduleMap.get(keyOf(state.me.id, date));
    if (row && (row.status === 'completed' || row.status === 'absent')) {
      toast('관리자가 ‘' + Calc.statusLabel(row.status) + '’로 확정한 날은 바꿀 수 없어요.', 'error');
      return;
    }
    if (state.selection.has(date)) state.selection.delete(date);
    else state.selection.add(date);
    render('keep');
  }

  function toggleHolidayMode() {
    if (state.me.role !== 'admin') return;
    state.holidayMode = !state.holidayMode;
    render('keep');
    toast(state.holidayMode ? '휴무일 관리 모드를 켰어요. 날짜를 탭해 보세요.' : '휴무일 관리 모드를 껐어요.');
  }

  async function doToastThenRender(message) {
    render('keep');
    renderSheet();
    toast(message);
  }

  async function doToggleHoliday(date) {
    if (state.me.role !== 'admin') return;
    // 법정 공휴일은 자동 휴무라 수동 휴무일로 지정/해제할 대상이 아니다
    var pub = publicHolidayOf(date);
    var hol = state.holidays.has(date);
    if (pub && !hol) {
      toast('공휴일(' + pub + ')은 자동 휴무라 따로 지정하거나 해제할 필요가 없어요.', 'error', 3200);
      return;
    }
    if (hol) {
      await state.backend.removeHoliday(date);
      await refreshData();
      await doToastThenRender(Calc.formatDateKo(date) + ' 휴무일을 해제했어요.');
      return;
    }
    // 그 날의 '출근 예정'은 자동 취소 (완료/미출근 기록은 유지)
    var plannedRows = [];
    state.profiles.forEach(function (p) {
      var r = state.scheduleMap.get(keyOf(p.id, date));
      if (r && r.status === 'planned') plannedRows.push(r);
    });
    await state.backend.addHoliday(date, '');
    for (var i = 0; i < plannedRows.length; i++) {
      try { await state.backend.deleteSchedule(plannedRows[i].id); } catch (e) { /* 이미 지워졌으면 무시 */ }
    }
    await refreshData();
    sanitizeSelection();
    await doToastThenRender(Calc.formatDateKo(date) + ' 휴무일로 지정했어요.' +
      (plannedRows.length ? ' 출근 예정 ' + plannedRows.length + '건은 취소했어요.' : ''));
  }

  function openNotices() { openSheet({ type: 'notices' }); }

  function openNoticeNewPrompt() {
    openPrompt({
      title: '새 공지 작성',
      label: '공지 내용 (최대 200자)',
      multiline: true,
      maxlength: 200,
      value: '',
      placeholder: '예: 이번 주 금요일은 휴무일이에요.',
      confirmText: '공지 올리기',
      onSubmit: async function (val) {
        var text = String(val || '').trim();
        if (!text) { toast('공지 내용을 입력해 주세요.', 'error'); return false; }
        if (text.length > 500) { toast('공지는 500자 이하로 입력해 주세요.', 'error'); return false; }
        await state.backend.addNotice(text, state.me.id);
        await refreshData();
        render('keep');
        renderSheet();
        toast('공지를 올렸어요.');
        return true;
      }
    });
  }

  function openNoticeEditPrompt(id) {
    var n = state.notices.find(function (x) { return x.id === id; });
    if (!n) { toast('공지를 찾을 수 없어요. 새로고침 후 다시 시도해 주세요.', 'error'); return; }
    openPrompt({
      title: '공지 수정',
      label: '공지 내용 (최대 200자)',
      multiline: true,
      maxlength: 200,
      value: n.content,
      placeholder: '공지 내용을 입력하세요.',
      confirmText: '수정 저장',
      onSubmit: async function (val) {
        var text = String(val || '').trim();
        if (!text) { toast('공지 내용을 입력해 주세요.', 'error'); return false; }
        if (text.length > 500) { toast('공지는 500자 이하로 입력해 주세요.', 'error'); return false; }
        await state.backend.updateNotice(id, text);
        await refreshData();
        render('keep');
        renderSheet();
        toast('공지를 고쳤어요.');
        return true;
      }
    });
  }

  async function doNoticeToggleActive(el) {
    var id = el.dataset.id;
    var active = el.dataset.active === '1';
    el.disabled = true;
    try {
      await state.backend.setNoticeActive(id, active);
      await refreshData();
      render('keep');
      renderSheet();
      toast(active ? '공지를 다시 공개했어요.' : '공지를 숨겼어요. 알바생 화면에는 보이지 않아요.');
    } catch (err) {
      renderSheet();
      toast(Store.friendlyError(err), 'error');
    }
  }

  async function cancelMyPlan(date) {
    await state.backend.deletePlanned(state.me.id, [date]);
    await refreshData();
    resetSelection();
    closeSheet();
    render('keep');
    toast(Calc.formatDateKo(date) + ' 출근 예정을 취소했어요.');
  }

  async function doSetStatus(el) {
    var id = el.dataset.id;
    var status = el.dataset.status;
    var row = state.scheduleById.get(id);
    if (!row) return;
    if (row.status === status) return;
    el.disabled = true;
    try {
      await state.backend.setStatus(id, status);
      await refreshData();
      render('keep');
      renderSheet();
      toast(profileName(row.worker_id) + ' · ' + Calc.formatDateKo(row.work_date) + ' → ' + Calc.statusLabel(status));
    } catch (err) {
      renderSheet();
      render('keep');
      toast(Store.friendlyError(err), 'error');
    }
  }

  function askDeleteSchedule(el) {
    var id = el.dataset.id;
    var name = el.dataset.name;
    var row = state.scheduleById.get(id);
    var dateLabel = row ? Calc.formatDateKo(row.work_date) : '';
    openModal({
      title: '일정 삭제',
      html: '<p><b>' + esc(name) + '</b>님의 <b>' + esc(dateLabel) + '</b> 일정을 삭제할까요?</p>' +
        '<p class="hint">삭제하면 되돌릴 수 없어요.</p>',
      confirmText: '삭제하기', cancelText: '취소', danger: true,
      onConfirm: async function () {
        await state.backend.deleteSchedule(id);
        await refreshData();
        render('keep');
        renderSheet();
        toast('일정을 삭제했어요.');
      }
    });
  }

  async function doAddSchedule(el) {
    var date = el.dataset.date;
    var workerId = state.addPick.workerId;
    if (!workerId) return;
    var status = state.addPick.status || 'completed';
    el.disabled = true;
    el.textContent = '추가 중…';
    try {
      await state.backend.addSchedule(workerId, date, status, state.me.id);
      await refreshData();
      var wname = profileName(workerId);
      state.addPick = { workerId: null, status: 'completed' };
      render('keep');
      renderSheet();
      toast(wname + ' · ' + Calc.formatDateKo(date) + ' ' + Calc.statusLabel(status) + '로 추가했어요.');
    } catch (err) {
      renderSheet();
      render('keep');
      toast(Store.friendlyError(err), 'error');
    }
  }

  function askConfirmSettlement(weekStart) {
    var info = Calc.getWeekInfo(weekStart);
    var workers = workerProfiles();
    var rows = workers.map(function (w) { return buildPayRow(w, weekStart); })
      .filter(function (r) { return !r.hasSettlement && r.live.completedDays > 0; });
    if (!rows.length) { toast('확정할 알바생이 없어요.', 'error'); return; }
    var total = rows.reduce(function (s, r) { return s + r.amount; }, 0);
    var totalTax = Calc.calcWithholding(total);
    var listHtml = rows.map(function (r) {
      return '<div class="confirm-row"><span>' + esc(r.worker.name) + ' · ' + r.workedDays + '일 × ' + Calc.formatWon(r.dailyRate) + '</span><b>' + Calc.formatWon(r.amount) + '</b></div>';
    }).join('');
    openModal({
      title: Calc.formatDateKo(info.payDate) + ' 정산 확정',
      html: '<p>근무 기간 ' + esc(Calc.formatWeekRange(info.weekStart, info.weekEnd)) + '</p>' +
        '<div class="confirm-list">' + listHtml +
          '<div class="confirm-row total"><span>총 지급액 (세전)</span><b>' + Calc.formatWon(total) + '</b></div>' +
          '<div class="confirm-row"><span>3.3% 공제</span><b>-' + Calc.formatWon(totalTax.withholding) + '</b></div>' +
          '<div class="confirm-row total net"><span>실입금액</span><b>' + Calc.formatWon(totalTax.net) + '</b></div>' +
        '</div>' +
        '<p class="hint">확정하면 총 지급액(세전)이 기록으로 남고, 이후 출근 기록을 바꿔도 금액은 변하지 않아요. 주급에서 3.3% 원천징수 공제 후 입금돼요.</p>',
      confirmText: '정산 확정하기', cancelText: '취소',
      onConfirm: async function () {
        var nowIso = new Date().toISOString();
        var inserts = rows.map(function (r) {
          var sr = Calc.buildSettlementRow(r.worker.id, info.weekStart, r.live.completedDays);
          sr.confirmed_at = nowIso;
          return sr;
        });
        await state.backend.confirmSettlements(inserts);
        await refreshData();
        render('keep');
        toast(inserts.length + '명 정산을 확정했어요.');
      }
    });
  }

  function askMarkPaid(el) {
    var id = el.dataset.id;
    var name = el.dataset.name;
    var amount = Number(el.dataset.amount || 0);
    openModal({
      title: '지급 완료 처리',
      html: '<p><b>' + esc(name) + '</b>님에게 <b>' + Calc.formatWon(amount) + '</b> 지급을 완료했나요?</p>' +
        '<p class="hint">지급 완료로 바꾸면 내역에 ‘지급 완료’로 남고, 되돌릴 수 없어요.</p>',
      confirmText: '지급 완료로 표시', cancelText: '취소',
      onConfirm: async function () {
        await state.backend.markPaid(id);
        await refreshData();
        render('keep');
        toast(name + '님 ' + Calc.formatWon(amount) + ' 지급 완료로 표시했어요.');
      }
    });
  }

  async function loadMoreHistory() {
    state.pastWeeks += 8;
    var thisMon = Calc.getMonday(Calc.todayStr());
    try {
      await ensureRange(Calc.addDays(thisMon, -7 * (state.pastWeeks + 1)), state.fetchedTo);
    } catch (err) {
      toast(Store.friendlyError(err), 'error');
    }
    render('keep');
  }

  function openRenamePrompt(id, currentName) {
    openPrompt({
      title: '이름 변경',
      label: '표시할 이름',
      value: currentName,
      placeholder: '예: 김민지',
      confirmText: '저장',
      onSubmit: async function (val) {
        var name = String(val || '').trim();
        if (!name) { toast('이름을 입력해 주세요.', 'error'); return false; }
        if (name.length > 20) { toast('이름은 20자 이하로 입력해 주세요.', 'error'); return false; }
        await state.backend.renameProfile(id, name);
        await refreshData();
        render('keep');
        renderSheet();
        toast('이름을 바꿨어요.');
        return true;
      }
    });
  }

  async function doDemoReset() {
    if (!state.backend || !state.backend.resetDemo) return;
    state.backend.resetDemo();
    await state.backend.signOut();
    state.me = null;
    state.mode = 'login';
    state.loginError = '';
    closeSheetState();
    state.modal = null;
    renderModal();
    render('top');
    toast('데모 데이터를 처음 상태로 되돌렸어요.');
  }

  async function reloadAfterReset() {
    await refreshData();
    resetSelection();
    render('keep');
    renderSheet();
  }

  function exitDemo() {
    writeDemoFlag(false);
    try { window.localStorage.removeItem('alba_demo_v3'); } catch (e) { /* 무시 */ }
    state.demo = false;
    state.backend = null;
    state.me = null;
    state.sheet = null;
    state.modal = null;
    state.selection = new Set();
    state.loginError = '';
    state.mode = 'setup';
    closeSheetState();
    renderModal();
    render('top');
    toast('데모를 끝냈어요.');
  }

  /* ---------------- 이벤트 위임 ---------------- */
  var actions = {
    'start-demo': function () { safe(startDemo()); },
    'fill-demo': function (el) {
      var idEl = byId('login-id'); var pwEl = byId('login-pw');
      if (idEl) idEl.value = el.dataset.id;
      if (pwEl) pwEl.value = el.dataset.pw;
      state.lastLoginId = el.dataset.id;
      safe(doLogin());
    },
    'logout': function () { safe(doLogout()); },
    'demo-reset': function () { safe(doDemoReset()); },
    'exit-demo': function () { exitDemo(); },
    'reload-data': function () { safe(reloadAfterReset()); },
    'share-link': function () { copyShareLink(); },
    'open-members': function () { openSheet({ type: 'members' }); },
    'close-sheet': function () { closeSheet(); },
    'switch-tab': function (el) { switchTab(el.dataset.tab); },
    'month-goto': function (el) { safe(gotoMonth(Calc.shiftMonth(Calc.getMonthKey(Calc.todayStr()), Number(el.dataset.offset)))); },
    'month-move': function (el) { safe(gotoMonth(Calc.shiftMonth(state.month, Number(el.dataset.delta)))); },
    'day-tap': function (el) { safe(handleDayTap(el.dataset.date)); },
    'toggle-holiday-mode': function () { toggleHolidayMode(); },
    'toggle-holiday': function (el) { safe(doToggleHoliday(el.dataset.date)); },
    'open-notices': function () { openNotices(); },
    'notice-new': function () { openNoticeNewPrompt(); },
    'notice-edit': function (el) { openNoticeEditPrompt(el.dataset.id); },
    'notice-toggle-active': function (el) { safe(doNoticeToggleActive(el)); },
    'save-plan': function (el) { safe(savePlan(el)); },
    'cancel-my-plan': function (el) { safe(cancelMyPlan(el.dataset.date)); },
    'set-status': function (el) { safe(doSetStatus(el)); },
    'delete-schedule': function (el) { askDeleteSchedule(el); },
    'add-pick-worker': function (el) {
      state.addPick.workerId = state.addPick.workerId === el.dataset.id ? null : el.dataset.id;
      renderSheet();
      render('keep');
    },
    'add-pick-status': function (el) {
      state.addPick.status = el.dataset.status;
      renderSheet();
      render('keep');
    },
    'add-schedule': function (el) { safe(doAddSchedule(el)); },
    'confirm-settlement': function (el) { askConfirmSettlement(el.dataset.week); },
    'mark-paid': function (el) { askMarkPaid(el); },
    'more-history': function () { safe(loadMoreHistory()); },
    'rename-profile': function (el) { openRenamePrompt(el.dataset.id, el.dataset.name); },
    'copy-invite': function () { copyInviteText(); },
    'confirm-ok': function () { safe(doConfirmOk()); },
    'confirm-cancel': function () { closeModal(); }
  };

  document.addEventListener('click', function (e) {
    var overlay = e.target.closest ? e.target.closest('[data-overlay]') : null;
    if (overlay && e.target === overlay) {
      if (overlay.dataset.overlay === 'sheet') closeSheet();
      else if (overlay.dataset.overlay === 'modal') closeModal();
      return;
    }
    var el = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!el) return;
    if (el.disabled) return;
    var name = el.dataset.action;
    var handler = actions[name];
    if (!handler) return;
    e.preventDefault();
    try {
      handler(el, e);
    } catch (err) {
      console.error(err);
      toast(Store.friendlyError(err), 'error');
    }
  });

  document.addEventListener('submit', function (e) {
    if (!e.target) return;
    if (e.target.id === 'login-form') { e.preventDefault(); safe(doLogin()); }
    else if (e.target.id === 'prompt-form') { e.preventDefault(); safe(doPromptSubmit()); }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (state.modal) closeModal();
    else if (state.sheet) closeSheet();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    if (state.mode !== 'app' || !state.me || !state.backend || state.busy) return;
    refreshData().then(function () {
      sanitizeSelection();
      render('keep');
      renderSheet();
    }).catch(function () { /* 조용히 무시 */ });
  });

  /* ---------------- 시작 ---------------- */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
