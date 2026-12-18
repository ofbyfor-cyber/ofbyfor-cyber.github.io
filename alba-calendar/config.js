/* ============================================================
 * 알바 캘린더 · 설정 파일
 *
 * 1) supabase.com 에서 프로젝트를 만드세요. (무료)
 * 2) Supabase 대시보드 → Project Settings → API 에서
 *    - Project URL        → supabaseUrl
 *    - anon public key    → supabaseAnonKey
 *    값을 복사해 아래 따옴표 안에 붙여넣고 저장하세요.
 * 3) 이 파일은 공개되어도 괜찮습니다. (anon key 는 공개용 키이고,
 *    실제 데이터는 supabase/schema.sql 의 RLS 정책이 보호합니다.)
 *
 * 값이 비어 있으면 앱은 안내 화면과 '데모(체험) 모드'로만 동작합니다.
 * ============================================================ */
window.ALBA_CONFIG = {
  supabaseUrl: "https://qgxqrzatfyboiadkxlmm.supabase.co",      // alba-calendar 프로젝트 (Northeast Asia · Seoul)
  supabaseAnonKey: "sb_publishable__coPfvVNOS9XGlazNJ5Jmw_IyVd-tyH",  // Publishable key (프론트엔드 공개용 · RLS로 보호)

  // 알바생이 '아이디'만 입력했을 때 뒤에 붙는 이메일 도메인
  // 예) 아이디 minji → minji@alba.local 로 로그인
  loginDomain: "alba.local"
};
