// Supabase 접속 설정. 이 파일과 src/auth.js 는 백엔드에서만 쓰입니다 (화면 코드는 /api 로만 요청).
import { createClient } from '@supabase/supabase-js';

// 대시보드에서 .../rest/v1/ 까지 복사해 와도 되도록 뒷부분은 떼어 냅니다.
export const SUPABASE_URL = (process.env.SUPABASE_URL || '')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/rest\/v1$/i, '');
export const SUPABASE_KEY = (process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();

// 시작할 때 설정 점검: 값이 없거나, RLS 를 우회하는 비밀 키가 들어 있으면 서버를 켜지 않습니다.
export function checkConfig() {
  const problems = [];
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(SUPABASE_URL)) {
    problems.push('SUPABASE_URL 이 비어 있거나 형식이 다릅니다. (예: https://abcd1234.supabase.co)');
  }
  if (!SUPABASE_KEY) {
    problems.push('SUPABASE_PUBLISHABLE_KEY 가 비어 있습니다.');
  } else if (SUPABASE_KEY.startsWith('sb_secret_') || jwtRole(SUPABASE_KEY) === 'service_role') {
    problems.push('SUPABASE_PUBLISHABLE_KEY 에 Secret/service_role 키가 들어 있습니다. RLS 를 우회하므로 쓰지 않습니다. Publishable key 로 바꾸세요.');
  }
  return problems;
}

function jwtRole(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).role;
  } catch {
    return undefined;
  }
}

const baseOptions = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

// 로그인·회원가입·토큰 갱신용. 요청마다 새로 만들어 사용자끼리 상태가 섞이지 않게 합니다.
export function authClient() {
  return createClient(SUPABASE_URL, SUPABASE_KEY, baseOptions);
}

// 할 일 읽기·쓰기용: 로그인한 사용자의 토큰을 실어 보내므로 DB 에서 RLS 가 그 사용자 기준으로 적용됩니다.
export function userClient(accessToken) {
  return createClient(SUPABASE_URL, SUPABASE_KEY, {
    ...baseOptions,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}
