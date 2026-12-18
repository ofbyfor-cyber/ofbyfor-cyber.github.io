/* ============================================================
 * 알바 캘린더 · 데이터 계층
 *  - SupabaseBackend : Supabase Auth + Postgres(RLS) 연결
 *  - DemoBackend     : Supabase 설정 전에도 화면을 미리 써볼 수 있는
 *                      브라우저 저장소(localStorage) 기반 체험 모드
 * 두 백엔드는 같은 메서드 모양을 가진다.
 * ============================================================ */
(function (root) {
  'use strict';

  var Calc = root.AlbaCalc;

  /* ---------- 공통 ---------- */
  function isConfigReady(cfg) {
    if (!cfg) return false;
    var url = String(cfg.supabaseUrl || '').trim();
    var key = String(cfg.supabaseAnonKey || '').trim();
    if (!url || !key) return false;
    if (/(YOUR_|your-|xxxx|example\.com|여기에)/i.test(url + ' ' + key)) return false;
    if (!/^https?:\/\//i.test(url)) return false;
    return true;
  }

  function userError(message, code) {
    var e = new Error(message);
    if (code) e.code = code;
    return e;
  }

  /** Supabase(영문) 오류를 사용자에게 보여줄 한국어 문장으로 */
  function friendlyError(err) {
    if (!err) return '알 수 없는 문제가 생겼어요.';
    var msg = err.message ? String(err.message) : String(err);
    var code = err.code ? String(err.code) : '';
    if (/[가-힣]/.test(msg)) return msg;
    if (/Invalid login credentials/i.test(msg)) return '아이디 또는 비밀번호가 올바르지 않아요.';
    if (/Email not confirmed/i.test(msg)) return '아직 이메일 확인이 안 된 계정이에요. 관리자에게 문의해 주세요.';
    if (/User already registered|already been registered/i.test(msg)) return '이미 가입된 이메일이에요.';
    if (/duplicate key|unique constraint/i.test(msg) || code === '23505') return '이미 같은 날짜에 일정이 있어요.';
    if (/row-level security|permission denied/i.test(msg) || code === '42501') return '권한이 없어 이 작업을 할 수 없어요.';
    if (/JWT expired|invalid JWT|Refresh Token|not authenticated/i.test(msg)) return '로그인이 만료됐어요. 다시 로그인해 주세요.';
    if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(msg)) return '인터넷 연결을 확인해 주세요.';
    if (/relation .* does not exist|schema cache/i.test(msg)) return 'Supabase 테이블이 아직 만들어지지 않았어요. README의 schema.sql을 먼저 실행해 주세요.';
    return '문제가 생겼어요: ' + msg;
  }

  /* ============================================================
   * Supabase 백엔드
   * ============================================================ */
  function createSupabaseBackend(sb, cfg) {
    var loginDomain = (cfg && cfg.loginDomain) || 'alba.local';

    function fail(error) {
      var e = new Error(error && error.message ? error.message : 'Supabase 요청 실패');
      if (error && error.code) e.code = error.code;
      if (error && error.details) e.details = error.details;
      throw e;
    }

    return {
      isDemo: false,

      async getSession() {
        var res = await sb.auth.getSession();
        if (res.error) fail(res.error);
        var s = res.data && res.data.session;
        return s && s.user ? { userId: s.user.id, email: s.user.email || '' } : null;
      },

      async signIn(loginId, password) {
        var email = Calc.normalizeLoginId(loginId, loginDomain);
        if (!email) throw userError('아이디를 입력해 주세요.');
        if (!password) throw userError('비밀번호를 입력해 주세요.');
        var res = await sb.auth.signInWithPassword({ email: email, password: password });
        if (res.error) fail(res.error);
        var s = res.data && res.data.session;
        return { userId: s && s.user ? s.user.id : res.data.user.id, email: email };
      },

      async signOut() {
        try { await sb.auth.signOut(); } catch (e) { /* 이미 로그아웃 상태여도 무시 */ }
      },

      async getProfile(userId) {
        var res = await sb.from('profiles').select('id,name,role,created_at').eq('id', userId).maybeSingle();
        if (res.error) fail(res.error);
        return res.data || null;
      },

      async listProfiles() {
        var res = await sb.from('profiles').select('id,name,role,created_at').order('created_at', { ascending: true });
        if (res.error) fail(res.error);
        return res.data || [];
      },

      async listSchedules(from, to) {
        var res = await sb.from('work_schedules')
          .select('id,worker_id,work_date,status,created_by,updated_at')
          .gte('work_date', from).lte('work_date', to)
          .order('work_date', { ascending: true });
        if (res.error) fail(res.error);
        return res.data || [];
      },

      async listSettlements() {
        var res = await sb.from('weekly_settlements')
          .select('id,worker_id,week_start,week_end,pay_date,worked_days,daily_rate,amount,status,confirmed_at,paid_at')
          .order('week_start', { ascending: false });
        if (res.error) fail(res.error);
        return res.data || [];
      },

      // 알바생: 본인 '출근 예정' 추가 (이미 있는 날짜는 건너뜀)
      async addPlanned(workerId, dates, createdBy) {
        if (!dates.length) return { added: 0 };
        // 법정 공휴일은 자동 휴무 — 저장 단계에서도 차단한다 (DB 트리거는 관리자 휴무일만 안다)
        var pubBlocked = dates.filter(function (d) { return !!Calc.getPublicHoliday(d); });
        if (pubBlocked.length) {
          throw userError('공휴일(' + Calc.getPublicHoliday(pubBlocked[0]) + ')이라 출근 예정으로 등록할 수 없어요. (' + Calc.formatDateKo(pubBlocked[0]) + ')', 'PUBLIC_HOLIDAY');
        }
        var rows = dates.map(function (d) {
          return { worker_id: workerId, work_date: d, status: 'planned', created_by: createdBy };
        });
        var res = await sb.from('work_schedules')
          .upsert(rows, { onConflict: 'worker_id,work_date', ignoreDuplicates: true })
          .select('id');
        if (res.error) fail(res.error);
        return { added: res.data ? res.data.length : 0 };
      },

      // 알바생: 본인 '출근 예정' 취소
      async deletePlanned(workerId, dates) {
        if (!dates.length) return { removed: 0 };
        var res = await sb.from('work_schedules')
          .delete()
          .eq('worker_id', workerId)
          .eq('status', 'planned')
          .in('work_date', dates)
          .select('id');
        if (res.error) fail(res.error);
        var n = res.data ? res.data.length : 0;
        if (n === 0) throw userError('취소할 수 있는 ‘출근 예정’ 일정이 없어요. 새로고침 후 다시 시도해 주세요.');
        return { removed: n };
      },

      // 관리자: 상태 변경
      async setStatus(id, status) {
        var res = await sb.from('work_schedules').update({ status: status }).eq('id', id).select('id');
        if (res.error) fail(res.error);
        if (!res.data || res.data.length === 0) throw userError('일정을 바꿀 수 없어요. 새로고침 후 다시 시도해 주세요.');
      },

      // 관리자: 일정 삭제
      async deleteSchedule(id) {
        var res = await sb.from('work_schedules').delete().eq('id', id).select('id');
        if (res.error) fail(res.error);
        if (!res.data || res.data.length === 0) throw userError('이미 삭제됐거나 지울 수 없는 일정이에요.');
      },

      // 관리자: 예정에 없던 출근 추가
      async addSchedule(workerId, workDate, status, createdBy) {
        var res = await sb.from('work_schedules')
          .insert({ worker_id: workerId, work_date: workDate, status: status, created_by: createdBy })
          .select('id');
        if (res.error) fail(res.error);
      },

      // 관리자: 정산 확정 (스냅샷 행 여러 개 한 번에)
      async confirmSettlements(rows) {
        var res = await sb.from('weekly_settlements').insert(rows).select('id');
        if (res.error) fail(res.error);
      },

      // 관리자: 지급 완료
      async markPaid(id) {
        var res = await sb.from('weekly_settlements')
          .update({ status: 'paid', paid_at: new Date().toISOString() })
          .eq('id', id).eq('status', 'confirmed').select('id');
        if (res.error) fail(res.error);
        if (!res.data || res.data.length === 0) throw userError('이미 지급 완료로 바뀐 정산이에요.');
      },

      // 관리자: 프로필 이름 변경
      async renameProfile(id, name) {
        var res = await sb.from('profiles').update({ name: name }).eq('id', id).select('id');
        if (res.error) fail(res.error);
        if (!res.data || res.data.length === 0) throw userError('이름을 바꿀 수 없어요.');
      },

      // 휴무일: 로그인한 모든 구성원 조회 가능
      async listHolidays(from, to) {
        var res = await sb.from('holidays')
          .select('date,reason,created_at')
          .gte('date', from).lte('date', to)
          .order('date', { ascending: true });
        if (res.error) fail(res.error);
        return res.data || [];
      },

      // 관리자: 휴무일 지정(같은 날짜면 이유 갱신)
      async addHoliday(date, reason) {
        var row = { date: date };
        if (reason != null && String(reason).trim()) row.reason = String(reason).trim();
        var res = await sb.from('holidays').upsert(row, { onConflict: 'date' }).select('date,reason,created_at');
        if (res.error) fail(res.error);
        return res.data && res.data[0];
      },

      // 관리자: 휴무일 해제
      async removeHoliday(date) {
        var res = await sb.from('holidays').delete().eq('date', date).select('date');
        if (res.error) fail(res.error);
        return { removed: res.data ? res.data.length : 0 };
      },

      // 공지사항: 로그인한 구성원 조회 (알바생은 RLS로 active=true만 내려옴)
      async listNotices() {
        var res = await sb.from('notices')
          .select('id,content,author_id,created_at,updated_at,active')
          .order('created_at', { ascending: false });
        if (res.error) fail(res.error);
        return res.data || [];
      },

      // 관리자: 공지 작성
      async addNotice(content, authorId) {
        var res = await sb.from('notices')
          .insert({ content: content, author_id: authorId || null, active: true })
          .select('id,content,author_id,created_at,updated_at,active');
        if (res.error) fail(res.error);
        return res.data && res.data[0];
      },

      // 관리자: 공지 내용 수정
      async updateNotice(id, content) {
        var res = await sb.from('notices')
          .update({ content: content })
          .eq('id', id)
          .select('id,content,author_id,created_at,updated_at,active');
        if (res.error) fail(res.error);
        return res.data && res.data[0];
      },

      // 관리자: 공지 공개/숨김
      async setNoticeActive(id, active) {
        var res = await sb.from('notices')
          .update({ active: !!active })
          .eq('id', id)
          .select('id,content,author_id,created_at,updated_at,active');
        if (res.error) fail(res.error);
        return res.data && res.data[0];
      }
    };
  }

  /* ============================================================
   * 데모(체험) 백엔드 — localStorage 저장, 실제 서비스 데이터 아님
   * ============================================================ */
  function createDemoBackend() {
    var STORE_KEY = 'alba_demo_v3';
    var DEMO_ACCOUNTS = [
      { loginId: 'admin', password: '1234', userId: 'demo-admin', label: '관리자' },
      { loginId: 'minji', password: '1234', userId: 'demo-w1', label: '알바생' },
      { loginId: 'seojun', password: '1234', userId: 'demo-w2', label: '알바생' }
    ];
    var seq = 0;
    function uid(prefix) { seq += 1; return prefix + '-' + Date.now().toString(36) + '-' + seq; }
    function nowIso() { return new Date().toISOString(); }

    function demoProfiles() {
      return [
        { id: 'demo-admin', name: '김대장', role: 'admin', created_at: '2026-01-01T00:00:00Z' },
        { id: 'demo-w1', name: '김민지', role: 'worker', created_at: '2026-01-02T00:00:00Z' },
        { id: 'demo-w2', name: '이서준', role: 'worker', created_at: '2026-01-03T00:00:00Z' },
        { id: 'demo-w3', name: '박지호', role: 'worker', created_at: '2026-01-04T00:00:00Z' }
      ];
    }

    function seedData() {
      var today = Calc.todayStr();
      var mon = Calc.getMonday(today);
      var prevMon = Calc.addDays(mon, -7);
      var prev2Mon = Calc.addDays(mon, -14);
      var days = [0, 1, 2, 3, 4].map(function (i) { return Calc.addDays(mon, i); })
        .filter(function (d) { return !Calc.getPublicHoliday(d); });
      var past = days.filter(function (d) { return d < today; });
      var future = days.filter(function (d) { return d >= today; });
      var schedules = [];
      var settlements = [];
      var id = 1;

      function addS(workerId, date, status, createdBy) {
        schedules.push({
          id: 'demo-s' + (id++), worker_id: workerId, work_date: date, status: status,
          created_by: createdBy || 'demo-admin', updated_at: nowIso()
        });
      }
      function addSettled(workerId, weekMon, workedDays, status) {
        var row = Calc.buildSettlementRow(workerId, weekMon, workedDays);
        row.id = 'demo-st' + (id++);
        row.confirmed_at = Calc.addDays(weekMon, 9) + 'T01:00:00Z';
        row.status = status;
        row.paid_at = status === 'paid' ? Calc.addDays(weekMon, 9) + 'T05:00:00Z' : null;
        settlements.push(row);
      }

      // ---- 이번 주 ----
      // 김민지: 지난 날 최대 2일 완료 + 오늘 이후 최대 2일 예정
      past.slice(0, 2).forEach(function (d) { addS('demo-w1', d, 'completed', 'demo-admin'); });
      future.slice(0, 2).forEach(function (d) { addS('demo-w1', d, 'planned', 'demo-w1'); });
      // 이서준: 지난 날 최대 4일 완료 → 4일이면 일당 5만원 + 다음 1일 예정
      past.slice(0, 4).forEach(function (d) { addS('demo-w2', d, 'completed', 'demo-admin'); });
      if (future.length > 0) addS('demo-w2', future[0], 'planned', 'demo-w2');
      // 박지호: 예정만 2일 (또는 주말이면 완료 1일)
      if (future.length > 0) {
        future.slice(0, 2).forEach(function (d) { addS('demo-w3', d, 'planned', 'demo-w3'); });
        if (past.length >= 3) addS('demo-w3', past[2], 'absent', 'demo-admin');
      } else {
        addS('demo-w3', days[3], 'completed', 'demo-admin');
      }

      // ---- 지난 주 ----
      [0, 1, 2].forEach(function (i) { addS('demo-w1', Calc.addDays(prevMon, i), 'completed'); });
      [0, 1, 2, 3, 4].forEach(function (i) { addS('demo-w2', Calc.addDays(prevMon, i), 'completed'); });
      addS('demo-w3', Calc.addDays(prevMon, 3), 'completed');
      addS('demo-w3', Calc.addDays(prevMon, 4), 'absent');
      addSettled('demo-w1', prevMon, 3, 'confirmed');   // 정산 확정 (지급 전)
      addSettled('demo-w2', prevMon, 5, 'paid');        // 지급 완료
      // 박지호 지난 주는 미확정 → 화면에서 '정산 대기'로 계산되어 보임

      // ---- 지지난 주 (모두 지급 완료) ----
      [0, 1, 2].forEach(function (i) { addS('demo-w1', Calc.addDays(prev2Mon, i), 'completed'); });
      [0, 1, 2, 3, 4].forEach(function (i) { addS('demo-w2', Calc.addDays(prev2Mon, i), 'completed'); });
      addS('demo-w3', Calc.addDays(prev2Mon, 1), 'completed');
      addS('demo-w3', Calc.addDays(prev2Mon, 2), 'completed');
      addSettled('demo-w1', prev2Mon, 3, 'paid');
      addSettled('demo-w2', prev2Mon, 5, 'paid');
      addSettled('demo-w3', prev2Mon, 2, 'paid');

      // ---- 휴무일 (이번 달에 보이는 평일 하루) ----
      var holidays = [];
      var todayMonth = Calc.getMonthKey(today);
      var weekFri = Calc.addDays(mon, 4);
      var grid = Calc.getMonthGrid(todayMonth);
      for (var gi = 0; gi < grid.weeks.length && !holidays.length; gi++) {
        for (var di = 0; di < grid.weeks[gi].length; di++) {
          var hd = grid.weeks[gi][di];
          if (Calc.getMonthKey(hd) === todayMonth && Calc.isWeekday(hd) && hd >= today && hd > weekFri && !Calc.getPublicHoliday(hd)) {
            holidays.push({ date: hd, reason: '데모 휴무일', created_at: nowIso() });
            break;
          }
        }
      }
      if (!holidays.length) {
        for (var gj = grid.weeks.length - 1; gj >= 0 && !holidays.length; gj--) {
          for (var dj = grid.weeks[gj].length - 1; dj >= 0; dj--) {
            var hd2 = grid.weeks[gj][dj];
            if (Calc.getMonthKey(hd2) === todayMonth && Calc.isWeekday(hd2) && hd2 < Calc.addDays(prev2Mon, 0) && !Calc.getPublicHoliday(hd2)) {
              holidays.push({ date: hd2, reason: '데모 휴무일', created_at: nowIso() });
              break;
            }
          }
        }
      }

      // ---- 공지사항 (최신 1건) ----
      var notices = [
        {
          id: 'demo-n1',
          content: '휴무일에는 출근 예정을 등록할 수 없어요. 캘린더에서 휴무 표시를 꼭 확인해 주세요!',
          author_id: 'demo-admin',
          created_at: nowIso(),
          updated_at: nowIso(),
          active: true
        }
      ];

      return { profiles: demoProfiles(), schedules: schedules, settlements: settlements, holidays: holidays, notices: notices, session: null };
    }

    function load() {
      try {
        var raw = root.localStorage.getItem(STORE_KEY);
        if (raw) {
          var data = JSON.parse(raw);
          if (data && data.profiles && data.schedules && data.settlements) {
            if (!Array.isArray(data.holidays)) data.holidays = [];
            if (!Array.isArray(data.notices)) data.notices = [];
            return data;
          }
        }
      } catch (e) { /* 깨진 저장값이면 새로 만든다 */ }
      var fresh = seedData();
      save(fresh);
      return fresh;
    }
    function save(data) {
      try { root.localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) { /* 저장 불가 환경 무시 */ }
    }
    function me(data) {
      if (!data.session) return null;
      return data.profiles.find(function (p) { return p.id === data.session.userId; }) || null;
    }
    function isAdmin(data) {
      var p = me(data);
      return !!p && p.role === 'admin';
    }

    var data = load();

    return {
      isDemo: true,
      DEMO_ACCOUNTS: DEMO_ACCOUNTS,

      async getSession() {
        data = load();
        if (!data.session || !me(data)) return null;
        return { userId: data.session.userId };
      },

      async signIn(loginId, password) {
        data = load();
        var id = String(loginId || '').trim().toLowerCase();
        if (id.indexOf('@') !== -1) id = id.split('@')[0];
        var acc = DEMO_ACCOUNTS.find(function (a) { return a.loginId === id && a.password === String(password || ''); });
        if (!acc) throw userError('아이디 또는 비밀번호가 올바르지 않아요. (데모 계정 안내를 확인해 주세요)');
        data.session = { userId: acc.userId };
        save(data);
        return { userId: acc.userId };
      },

      async signOut() {
        data = load();
        data.session = null;
        save(data);
      },

      async getProfile(userId) {
        data = load();
        return data.profiles.find(function (p) { return p.id === userId; }) || null;
      },

      async listProfiles() {
        data = load();
        if (isAdmin(data)) return data.profiles.slice();
        var p = me(data);
        return p ? [p] : [];
      },

      async listSchedules(from, to) {
        data = load();
        var admin = isAdmin(data);
        var myId = data.session && data.session.userId;
        return data.schedules
          .filter(function (s) { return s.work_date >= from && s.work_date <= to && (admin || s.worker_id === myId); })
          .sort(function (a, b) { return a.work_date < b.work_date ? -1 : a.work_date > b.work_date ? 1 : 0; });
      },

      async listSettlements() {
        data = load();
        var admin = isAdmin(data);
        var myId = data.session && data.session.userId;
        return data.settlements
          .filter(function (s) { return admin || s.worker_id === myId; })
          .sort(function (a, b) { return a.week_start < b.week_start ? 1 : -1; });
      },

      async addPlanned(workerId, dates, createdBy) {
        data = load();
        var myId = data.session && data.session.userId;
        if (myId !== workerId) throw userError('본인 일정만 등록할 수 있어요.');
        var pubBlocked = (dates || []).filter(function (d) { return !!Calc.getPublicHoliday(d); });
        if (pubBlocked.length) {
          throw userError('공휴일(' + Calc.getPublicHoliday(pubBlocked[0]) + ')이라 출근 예정으로 등록할 수 없어요. (' + Calc.formatDateKo(pubBlocked[0]) + ')', 'PUBLIC_HOLIDAY');
        }
        var blocked = (dates || []).filter(function (d) {
          return data.holidays.some(function (h) { return h.date === d; });
        });
        if (blocked.length) {
          throw userError('휴무일로 지정된 날은 출근 예정으로 등록할 수 없어요. (' + Calc.formatDateKo(blocked[0]) + ')', 'HOLIDAY');
        }
        var weekend = (dates || []).filter(function (d) { return !Calc.isWeekday(d); });
        if (weekend.length) throw userError('출근일은 월요일~금요일만 고를 수 있어요.');
        var added = 0;
        (dates || []).forEach(function (d) {
          var exists = data.schedules.some(function (s) { return s.worker_id === workerId && s.work_date === d; });
          if (!exists) {
            data.schedules.push({ id: uid('demo-s'), worker_id: workerId, work_date: d, status: 'planned', created_by: createdBy || myId, updated_at: nowIso() });
            added++;
          }
        });
        save(data);
        return { added: added };
      },

      async deletePlanned(workerId, dates) {
        data = load();
        var myId = data.session && data.session.userId;
        if (myId !== workerId) throw userError('본인 일정만 취소할 수 있어요.');
        var before = data.schedules.length;
        data.schedules = data.schedules.filter(function (s) {
          return !(s.worker_id === workerId && dates.indexOf(s.work_date) !== -1 && s.status === 'planned');
        });
        var removed = before - data.schedules.length;
        if (removed === 0) throw userError('취소할 수 있는 ‘출근 예정’ 일정이 없어요. 새로고침 후 다시 시도해 주세요.');
        save(data);
        return { removed: removed };
      },

      async setStatus(id, status) {
        data = load();
        if (!isAdmin(data)) throw userError('관리자만 출근 상태를 바꿀 수 있어요.');
        var row = data.schedules.find(function (s) { return s.id === id; });
        if (!row) throw userError('일정을 찾을 수 없어요. 새로고침 후 다시 시도해 주세요.');
        row.status = status;
        row.updated_at = nowIso();
        save(data);
      },

      async deleteSchedule(id) {
        data = load();
        if (!isAdmin(data)) throw userError('관리자만 일정을 삭제할 수 있어요.');
        data.schedules = data.schedules.filter(function (s) { return s.id !== id; });
        save(data);
      },

      async addSchedule(workerId, workDate, status, createdBy) {
        data = load();
        if (!isAdmin(data)) throw userError('관리자만 출근을 추가할 수 있어요.');
        if (!Calc.isWeekday(workDate)) throw userError('출근일은 월요일~금요일만 넣을 수 있어요.');
        var exists = data.schedules.some(function (s) { return s.worker_id === workerId && s.work_date === workDate; });
        if (exists) throw userError('이미 같은 날짜에 일정이 있어요.');
        data.schedules.push({ id: uid('demo-s'), worker_id: workerId, work_date: workDate, status: status, created_by: createdBy || 'demo-admin', updated_at: nowIso() });
        save(data);
      },

      async confirmSettlements(rows) {
        data = load();
        if (!isAdmin(data)) throw userError('관리자만 정산을 확정할 수 있어요.');
        (rows || []).forEach(function (r) {
          var dup = data.settlements.some(function (s) { return s.worker_id === r.worker_id && s.week_start === r.week_start; });
          if (dup) throw userError('이미 확정된 정산이 있어요. 새로고침 후 다시 확인해 주세요.');
        });
        (rows || []).forEach(function (r) {
          var copy = {};
          Object.keys(r).forEach(function (k) { copy[k] = r[k]; });
          copy.id = uid('demo-st');
          data.settlements.push(copy);
        });
        save(data);
      },

      async markPaid(id) {
        data = load();
        if (!isAdmin(data)) throw userError('관리자만 지급 완료로 바꿀 수 있어요.');
        var row = data.settlements.find(function (s) { return s.id === id; });
        if (!row) throw userError('정산 기록을 찾을 수 없어요.');
        if (row.status !== 'confirmed') throw userError('이미 지급 완료로 바뀐 정산이에요.');
        row.status = 'paid';
        row.paid_at = nowIso();
        save(data);
      },

      async renameProfile(id, name) {
        data = load();
        if (!isAdmin(data)) throw userError('관리자만 이름을 바꿀 수 있어요.');
        var p = data.profiles.find(function (x) { return x.id === id; });
        if (!p) throw userError('구성원을 찾을 수 없어요.');
        p.name = name;
        save(data);
      },

      /* ---------- 휴무일 (데모) ---------- */
      async listHolidays(from, to) {
        data = load();
        return data.holidays
          .filter(function (h) { return h.date >= from && h.date <= to; })
          .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      },

      async addHoliday(date, reason) {
        data = load();
        if (!isAdmin(data)) throw userError('관리자만 휴무일을 지정할 수 있어요.');
        Calc.getISODow(date); // 날짜 형식 검증
        var text = reason == null ? null : String(reason).trim();
        var found = data.holidays.find(function (h) { return h.date === date; });
        if (found) {
          if (text !== null) found.reason = text || null;
        } else {
          data.holidays.push({ date: date, reason: text ? text : null, created_at: nowIso() });
        }
        save(data);
        return { date: date };
      },

      async removeHoliday(date) {
        data = load();
        if (!isAdmin(data)) throw userError('관리자만 휴무일을 해제할 수 있어요.');
        var before = data.holidays.length;
        data.holidays = data.holidays.filter(function (h) { return h.date !== date; });
        save(data);
        return { removed: before - data.holidays.length };
      },

      /* ---------- 공지사항 (데모) ---------- */
      async listNotices() {
        data = load();
        var admin = isAdmin(data);
        return data.notices
          .filter(function (n) { return admin || n.active; })
          .slice()
          .sort(function (a, b) {
            if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
            return a.id < b.id ? 1 : -1;
          });
      },

      async addNotice(content, authorId) {
        data = load();
        if (!isAdmin(data)) throw userError('관리자만 공지를 쓸 수 있어요.');
        var text = String(content == null ? '' : content).trim();
        if (!text) throw userError('공지 내용을 입력해 주세요.');
        if (text.length > 500) throw userError('공지는 500자 이하로 입력해 주세요.');
        var row = {
          id: uid('demo-n'),
          content: text,
          author_id: authorId || (data.session && data.session.userId) || null,
          created_at: nowIso(),
          updated_at: nowIso(),
          active: true
        };
        data.notices.push(row);
        save(data);
        return row;
      },

      async updateNotice(id, content) {
        data = load();
        if (!isAdmin(data)) throw userError('관리자만 공지를 고칠 수 있어요.');
        var text = String(content == null ? '' : content).trim();
        if (!text) throw userError('공지 내용을 입력해 주세요.');
        if (text.length > 500) throw userError('공지는 500자 이하로 입력해 주세요.');
        var row = data.notices.find(function (n) { return n.id === id; });
        if (!row) throw userError('공지를 찾을 수 없어요. 새로고침 후 다시 시도해 주세요.');
        row.content = text;
        row.updated_at = nowIso();
        save(data);
        return row;
      },

      async setNoticeActive(id, active) {
        data = load();
        if (!isAdmin(data)) throw userError('관리자만 공지를 바꿀 수 있어요.');
        var row = data.notices.find(function (n) { return n.id === id; });
        if (!row) throw userError('공지를 찾을 수 없어요. 새로고침 후 다시 시도해 주세요.');
        row.active = !!active;
        row.updated_at = nowIso();
        save(data);
        return row;
      },

      /** 데모 데이터를 처음 상태로 되돌리기 (체험 모드 전용) */
      resetDemo() {
        data = seedData();
        save(data);
      }
    };
  }

  root.AlbaStore = {
    isConfigReady: isConfigReady,
    friendlyError: friendlyError,
    createSupabaseBackend: createSupabaseBackend,
    createDemoBackend: createDemoBackend
  };
})(typeof window !== 'undefined' ? window : globalThis);
