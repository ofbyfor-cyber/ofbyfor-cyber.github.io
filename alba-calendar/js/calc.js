/* ============================================================
 * 알바 캘린더 · 계산/날짜 유틸 (순수 함수 모음)
 * 브라우저에서는 window.AlbaCalc, Node 에서는 module.exports 로 사용.
 * 날짜는 모두 'YYYY-MM-DD' 문자열이며 UTC 기준으로 계산해
 * 시간대/서머타임 문제 없이 하루 단위로 정확히 움직입니다.
 * ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AlbaCalc = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ---------- 주급 규칙 ---------- */
  var DAILY_RATE_LOW = 45000;   // 주 1~3일 출근: 하루 45,000원
  var DAILY_RATE_HIGH = 50000;  // 주 4~5일 출근: 그 주 모든 날 하루 50,000원
  var MAX_WORK_DAYS = 5;        // 월~금
  var WITHHOLDING_RATE = 0.033; // 원천징수 3.3% (총 지급액에서 한 번만 계산)

  var STATUS_META = {
    planned:   { label: '출근 예정', short: '예정',   tone: 'planned' },
    completed: { label: '출근 완료', short: '완료',   tone: 'completed' },
    absent:    { label: '미출근',   short: '미출근', tone: 'absent' }
  };

  var SETTLEMENT_STATUS_META = {
    pending:   { label: '정산 대기', tone: 'pending' },
    confirmed: { label: '정산 확정', tone: 'confirmed' },
    paid:      { label: '지급 완료', tone: 'paid' }
  };

  // getWeekdayKo 는 ISO 요일(월=1 ... 일=7) 기준이므로 월요일 시작 배열을 유지한다.
  var WEEKDAY_KO = ['월', '화', '수', '목', '금', '토', '일'];
  // 월간 캘린더 요일 헤더(일요일 시작) 표시용.
  var WEEKDAY_KO_SUN = ['일', '월', '화', '수', '목', '금', '토'];

  function assertWorkDays(days) {
    if (typeof days !== 'number' || !isFinite(days) || Math.floor(days) !== days) {
      throw new TypeError('출근 일수는 정수여야 해요: ' + days);
    }
    if (days < 0 || days > MAX_WORK_DAYS) {
      throw new RangeError('출근 일수는 0~5일 사이여야 해요: ' + days);
    }
  }

  /** 하루 일당: 0일 0원 / 1~3일 45,000원 / 4~5일 50,000원 */
  function calcDailyRate(workedDays) {
    assertWorkDays(workedDays);
    if (workedDays === 0) return 0;
    return workedDays <= 3 ? DAILY_RATE_LOW : DAILY_RATE_HIGH;
  }

  /**
   * 3.3% 원천징수: 총 지급액(gross)에서 한 번만 계산한다.
   * withholding = round(gross * 0.033), net = gross - withholding (원 단위 정수)
   */
  function calcWithholding(gross) {
    var g = Math.max(0, Math.round(Number(gross) || 0));
    var withholding = Math.round(g * WITHHOLDING_RATE);
    return {
      gross: g,
      withholding: withholding,
      net: g - withholding,
      rate: WITHHOLDING_RATE
    };
  }

  /** 주급: {workedDays, dailyRate, amount, gross, withholding, net} */
  function calcWeeklyPay(workedDays) {
    assertWorkDays(workedDays);
    var dailyRate = calcDailyRate(workedDays);
    var amount = workedDays * dailyRate;
    var tax = calcWithholding(amount);
    return {
      workedDays: workedDays,
      dailyRate: dailyRate,
      amount: amount,           // 기존 호환·DB 스냅샷용 = 총 지급액(세전)
      gross: tax.gross,         // 총 지급액(세전)
      withholding: tax.withholding, // 3.3% 공제액
      net: tax.net              // 실입금액(세후)
    };
  }

  /**
   * 한 알바생의 한 주 기록 [{status:'planned'|'completed'|'absent'}]을 요약.
   * - current : '출근 완료'만 반영한 금액 (현재 출근 기준 금액)
   * - expected: '출근 완료' + '출근 예정'이 모두 출근한다고 했을 때 금액 (예상 주급)
   * - '미출근'은 어느 쪽에도 포함하지 않음.
   */
  function summarizeWeek(records) {
    var completed = 0, planned = 0, absent = 0;
    (records || []).forEach(function (r) {
      var s = r && (typeof r === 'string' ? r : r.status);
      if (s === 'completed') completed++;
      else if (s === 'planned') planned++;
      else if (s === 'absent') absent++;
    });
    var expectedDays = completed + planned;
    var current = calcWeeklyPay(completed);
    var expected = calcWeeklyPay(expectedDays);
    return {
      completedDays: completed,
      plannedDays: planned,
      absentDays: absent,
      expectedDays: expectedDays,
      current: current,
      expected: expected
    };
  }

  /** 확정 스냅샷 행 만들기 (weekly_settlements 한 줄) */
  function buildSettlementRow(workerId, weekStart, workedDays) {
    var week = getWeekInfo(weekStart);
    var pay = calcWeeklyPay(workedDays);
    return {
      worker_id: workerId,
      week_start: week.weekStart,
      week_end: week.weekEnd,
      pay_date: week.payDate,
      worked_days: pay.workedDays,
      daily_rate: pay.dailyRate,
      amount: pay.amount,
      status: 'confirmed'
    };
  }

  /* ---------- 날짜 유틸 (UTC 기준, 'YYYY-MM-DD') ---------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function toUTCDate(dateStr) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr == null ? '' : dateStr).trim());
    if (!m) throw new TypeError('날짜 형식이 올바르지 않아요 (YYYY-MM-DD): ' + dateStr);
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
      throw new RangeError('존재하지 않는 날짜예요: ' + dateStr);
    }
    return dt;
  }

  function fromUTCDate(dt) {
    return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }

  /** 오늘 날짜(기기 시간대 기준) 'YYYY-MM-DD' */
  function todayStr(now) {
    var n = now instanceof Date ? now : new Date();
    return n.getFullYear() + '-' + pad2(n.getMonth() + 1) + '-' + pad2(n.getDate());
  }

  function addDays(dateStr, days) {
    var dt = toUTCDate(dateStr);
    dt.setUTCDate(dt.getUTCDate() + days);
    return fromUTCDate(dt);
  }

  /** a → b 까지의 일수 (b - a) */
  function diffDays(a, b) {
    return Math.round((toUTCDate(b).getTime() - toUTCDate(a).getTime()) / 86400000);
  }

  /** ISO 요일: 월=1 ... 일=7 */
  function getISODow(dateStr) {
    var dow = toUTCDate(dateStr).getUTCDay();
    return dow === 0 ? 7 : dow;
  }

  function getWeekdayKo(dateStr) {
    return WEEKDAY_KO[getISODow(dateStr) - 1];
  }

  function isWeekday(dateStr) {
    var d = getISODow(dateStr);
    return d >= 1 && d <= 5;
  }

  function assertWeekday(dateStr) {
    if (!isWeekday(dateStr)) throw new RangeError('출근일은 월요일~금요일만 고를 수 있어요: ' + dateStr);
    return dateStr;
  }

  /** 어떤 날짜가 속한 주의 월요일 (급여 주 계산용) */
  function getMonday(dateStr) {
    return addDays(dateStr, 1 - getISODow(dateStr));
  }

  /** 어떤 날짜가 속한 주의 일요일 (일요일 시작 월간 그리드용) */
  function getSunday(dateStr) {
    return addDays(dateStr, -(getISODow(dateStr) % 7));
  }

  /** 근무 주(월~금)의 5일 배열 */
  function getWeekDays(dateStr) {
    var mon = getMonday(dateStr);
    return [0, 1, 2, 3, 4].map(function (i) { return addDays(mon, i); });
  }

  /** 지급일(수요일) = 그 주 월요일 + 9일 (다음 주 수요일) */
  function getPayDate(weekStartDate) {
    return addDays(getMonday(weekStartDate), 9);
  }

  /** 근무 주 정보: {weekStart(월), weekEnd(금), payDate(다음 주 수요일)} */
  function getWeekInfo(dateStr) {
    var weekStart = getMonday(dateStr);
    var weekEnd = addDays(weekStart, 4);
    var payDate = addDays(weekStart, 9);
    return { weekStart: weekStart, weekEnd: weekEnd, payDate: payDate };
  }

  /** 지급일(수요일)이 결제하는 근무 주 정보 */
  function getWeekForPayDate(payDateStr) {
    var payDate = String(payDateStr).trim();
    return {
      weekStart: addDays(payDate, -9),
      weekEnd: addDays(payDate, -5),
      payDate: payDate
    };
  }

  function isWednesday(dateStr) {
    return getISODow(dateStr) === 3;
  }

  /** 오늘(포함) 이후 가장 가까운 수요일 */
  function getNextPayDate(today) {
    var t = today || todayStr();
    var dow = getISODow(t);
    var diff = (3 - dow + 7) % 7; // Wed(3)
    return addDays(t, diff);
  }

  /** 오늘 기준 '다음 지급일'과 그 지급일의 근무 기간 */
  function getNextSettlement(today) {
    var payDate = getNextPayDate(today);
    var w = getWeekForPayDate(payDate);
    return { payDate: payDate, weekStart: w.weekStart, weekEnd: w.weekEnd };
  }

  /** 오늘이 속한 주(월요일 시작) 기준 상대 라벨 */
  function getRelativeWeekLabel(weekStart, today) {
    var t = today || todayStr();
    var thisMon = getMonday(t);
    var diff = diffDays(thisMon, getMonday(weekStart));
    if (diff === 0) return '이번 주';
    if (diff === 7) return '다음 주';
    if (diff === -7) return '지난 주';
    return '';
  }

  /** 오늘이 속한 달(YYYY-MM) 기준 상대 라벨 */
  function getRelativeMonthLabel(monthValue, today) {
    var t = today || todayStr();
    var thisKey = getMonthKey(t);
    var key = normalizeMonthKey(monthValue);
    if (key === thisKey) return '이번 달';
    if (key === shiftMonth(thisKey, 1)) return '다음 달';
    if (key === shiftMonth(thisKey, -1)) return '지난 달';
    return '';
  }

  /* ---------- 월간 캘린더 유틸 ---------- */
  /** 'YYYY-MM-DD' → 'YYYY-MM' */
  function getMonthKey(dateStr) {
    var dt = toUTCDate(dateStr);
    return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1);
  }

  /** 'YYYY-MM' (또는 'YYYY-MM-DD')을 검증해 'YYYY-MM' 으로 */
  function normalizeMonthKey(value) {
    var s = String(value == null ? '' : value).trim();
    var m = /^(\d{4})-(\d{2})$/.exec(s);
    if (m) {
      var mo = Number(m[2]);
      if (mo < 1 || mo > 12) throw new RangeError('존재하지 않는 월이에요: ' + value);
      return s;
    }
    if (/^(\d{4})-(\d{2})-(\d{2})$/.test(s)) return getMonthKey(s);
    throw new TypeError('월 형식이 올바르지 않아요 (YYYY-MM): ' + value);
  }

  /** 한 달 정보: {key, year, month, daysCount, monthStart, monthEnd} */
  function getMonthInfo(value) {
    var key = normalizeMonthKey(value);
    var year = Number(key.slice(0, 4));
    var month = Number(key.slice(5, 7));
    var lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      key: key,
      year: year,
      month: month,
      daysCount: lastDay,
      monthStart: key + '-01',
      monthEnd: key + '-' + pad2(lastDay)
    };
  }

  /** 달 이동: shiftMonth('2026-12', 1) → '2027-01' */
  function shiftMonth(value, delta) {
    var info = getMonthInfo(value);
    var idx = info.year * 12 + (info.month - 1) + Number(delta || 0);
    var y = Math.floor(idx / 12);
    var m = idx % 12;
    if (m < 0) { m += 12; y -= 1; }
    return y + '-' + pad2(m + 1);
  }

  /**
   * 이 달이 걸친 급여 주(월~금)들의 월요일 배열 — 주급 계산·주별 요약 카드용.
   * 캘린더 그리드 행(일요일 시작)과는 별개이며, 이 함수는 기존 월~금 주급 로직 그대로다.
   */
  function getMonthWeeks(value) {
    var info = getMonthInfo(value);
    var lastMon = getMonday(info.monthEnd);
    var weeks = [];
    var cur = getMonday(info.monthStart);
    while (cur <= lastMon) {
      weeks.push(cur);
      cur = addDays(cur, 7);
    }
    return weeks;
  }

  /**
   * 월간 캘린더 그리드 (일요일 시작, 7열) — 화면 표시 전용.
   * 각 행은 [일요일, 월요일, ..., 토요일] 7일이며, 이 달의 1일이 포함된 주의 일요일부터
   * 말일이 포함된 주의 토요일까지다.
   * weekStarts[i] = 그 행의 월요일 = 그 행에 표시된 월~금의 급여 주 시작(월요일).
   * 주급은 이와 별개로 getMonthWeeks(월요일 시작) 기준 월~금으로 계산한다.
   * { key, year, month, monthStart, monthEnd, start, end,
   *   weekStarts: [...], weeks: [[일요일...토요일]...] }
   */
  function getMonthGrid(value) {
    var info = getMonthInfo(value);
    var firstSunday = getSunday(info.monthStart);
    var lastSaturday = addDays(getSunday(info.monthEnd), 6);
    var weeks = [];
    var weekStarts = [];
    var cur = firstSunday;
    while (cur <= lastSaturday) {
      weeks.push([0, 1, 2, 3, 4, 5, 6].map(function (i) { return addDays(cur, i); }));
      weekStarts.push(addDays(cur, 1));
      cur = addDays(cur, 7);
    }
    return {
      key: info.key,
      year: info.year,
      month: info.month,
      monthStart: info.monthStart,
      monthEnd: info.monthEnd,
      start: firstSunday,
      end: lastSaturday,
      weekStarts: weekStarts,
      weeks: weeks
    };
  }

  function isSameMonth(dateStr, monthValue) {
    return getMonthKey(dateStr) === normalizeMonthKey(monthValue);
  }

  function formatMonthKo(value) {
    var info = getMonthInfo(value);
    return info.year + '년 ' + info.month + '월';
  }

  /* ---------- 표시용 포맷 ---------- */
  function formatWon(n) {
    var num = Number(n || 0);
    var neg = num < 0;
    var s = String(Math.abs(Math.round(num)));
    s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + s + '원';
  }

  function formatDateKo(dateStr) {
    var dt = toUTCDate(dateStr);
    return (dt.getUTCMonth() + 1) + '월 ' + dt.getUTCDate() + '일 (' + getWeekdayKo(dateStr) + ')';
  }

  function formatDateKoLong(dateStr) {
    var dt = toUTCDate(dateStr);
    return dt.getUTCFullYear() + '년 ' + (dt.getUTCMonth() + 1) + '월 ' + dt.getUTCDate() + '일 (' + getWeekdayKo(dateStr) + ')';
  }

  function formatDateShort(dateStr) {
    var dt = toUTCDate(dateStr);
    return (dt.getUTCMonth() + 1) + '/' + dt.getUTCDate() + ' (' + getWeekdayKo(dateStr) + ')';
  }

  /** '3월 2일(월) ~ 3월 6일(금)' (해를 넘기면 양쪽에 연도 표시) */
  function formatWeekRange(weekStart, weekEnd) {
    var a = toUTCDate(weekStart), b = toUTCDate(weekEnd);
    var left = (a.getUTCMonth() + 1) + '월 ' + a.getUTCDate() + '일(' + getWeekdayKo(weekStart) + ')';
    var right = (b.getUTCMonth() + 1) + '월 ' + b.getUTCDate() + '일(' + getWeekdayKo(weekEnd) + ')';
    if (a.getUTCFullYear() !== b.getUTCFullYear()) {
      left = a.getUTCFullYear() + '년 ' + left;
      right = b.getUTCFullYear() + '년 ' + right;
    }
    return left + ' ~ ' + right;
  }

  /* ---------- 기타 ---------- */
  /** 로그인 아이디: '@'가 없으면 loginDomain 을 붙여 이메일로 바꿈 */
  function normalizeLoginId(raw, loginDomain) {
    var v = String(raw == null ? '' : raw).trim().toLowerCase();
    if (!v) return '';
    if (v.indexOf('@') !== -1) return v;
    var domain = String(loginDomain || 'alba.local').trim().replace(/^@/, '');
    return v + '@' + domain;
  }

  function statusLabel(status) {
    return (STATUS_META[status] && STATUS_META[status].label) || status;
  }

  function settlementStatusLabel(status) {
    return (SETTLEMENT_STATUS_META[status] && SETTLEMENT_STATUS_META[status].label) || '정산 대기';
  }

  return {
    DAILY_RATE_LOW: DAILY_RATE_LOW,
    DAILY_RATE_HIGH: DAILY_RATE_HIGH,
    WITHHOLDING_RATE: WITHHOLDING_RATE,
    STATUS_META: STATUS_META,
    SETTLEMENT_STATUS_META: SETTLEMENT_STATUS_META,
    WEEKDAY_KO: WEEKDAY_KO,
    WEEKDAY_KO_SUN: WEEKDAY_KO_SUN,

    calcDailyRate: calcDailyRate,
    calcWithholding: calcWithholding,
    calcWeeklyPay: calcWeeklyPay,
    summarizeWeek: summarizeWeek,
    buildSettlementRow: buildSettlementRow,

    todayStr: todayStr,
    addDays: addDays,
    diffDays: diffDays,
    getISODow: getISODow,
    getWeekdayKo: getWeekdayKo,
    isWeekday: isWeekday,
    assertWeekday: assertWeekday,
    getMonday: getMonday,
    getSunday: getSunday,
    getWeekDays: getWeekDays,
    getPayDate: getPayDate,
    getWeekInfo: getWeekInfo,
    getWeekForPayDate: getWeekForPayDate,
    isWednesday: isWednesday,
    getNextPayDate: getNextPayDate,
    getNextSettlement: getNextSettlement,
    getRelativeWeekLabel: getRelativeWeekLabel,
    getRelativeMonthLabel: getRelativeMonthLabel,

    getMonthKey: getMonthKey,
    normalizeMonthKey: normalizeMonthKey,
    getMonthInfo: getMonthInfo,
    shiftMonth: shiftMonth,
    getMonthWeeks: getMonthWeeks,
    getMonthGrid: getMonthGrid,
    isSameMonth: isSameMonth,
    formatMonthKo: formatMonthKo,

    formatWon: formatWon,
    formatDateKo: formatDateKo,
    formatDateKoLong: formatDateKoLong,
    formatDateShort: formatDateShort,
    formatWeekRange: formatWeekRange,

    normalizeLoginId: normalizeLoginId,
    statusLabel: statusLabel,
    settlementStatusLabel: settlementStatusLabel
  };
});
