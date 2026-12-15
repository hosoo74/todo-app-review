// 로그인은 직접 만들지 않고 Supabase Auth(공식 라이브러리 supabase-js)를 사용합니다.
// 토큰은 화면 JS 가 읽을 수 없는 httpOnly 쿠키에 두고, 백엔드만 꺼내 씁니다.
import express from 'express';
import { authClient, userClient, SUPABASE_URL, SUPABASE_KEY } from './supabase.js';
import { STARTED_AT } from './env.js';

const ACCESS = 'sb_access';
const REFRESH = 'sb_refresh';
const cookieBase = { httpOnly: true, sameSite: 'lax', secure: false, path: '/' }; // localhost(http) 전용

export function setSessionCookies(res, session) {
  res.cookie(ACCESS, session.access_token, { ...cookieBase, maxAge: session.expires_in * 1000 });
  res.cookie(REFRESH, session.refresh_token, { ...cookieBase, maxAge: 30 * 24 * 3600 * 1000 });
}

export function clearSessionCookies(res) {
  res.clearCookie(ACCESS, cookieBase);
  res.clearCookie(REFRESH, cookieBase);
}

// 토큰 만료 시각만 읽음(검증은 Supabase 가 함). 1분 안에 끝나면 미리 갱신합니다.
function expiresSoon(token) {
  try {
    const { exp } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    return exp * 1000 < Date.now() + 60_000;
  } catch {
    return true;
  }
}

// 화면이 동시에 여러 요청을 보내도 갱신은 한 번만 하도록 묶습니다.
const refreshing = new Map();
function refreshSession(refreshToken) {
  if (!refreshing.has(refreshToken)) {
    const p = authClient()
      .auth.refreshSession({ refresh_token: refreshToken })
      .then(({ data, error }) => (error ? null : data.session))
      .catch(() => null);
    refreshing.set(refreshToken, p);
    setTimeout(() => refreshing.delete(refreshToken), 10_000);
  }
  return refreshing.get(refreshToken);
}

// 로그인이 필요한 API 앞에 붙입니다. 통과하면 req.db = 그 사용자 토큰을 실은 Supabase 클라이언트.
export async function requireUser(req, res, next) {
  let access = req.cookies?.[ACCESS];
  const refresh = req.cookies?.[REFRESH];

  if ((!access || expiresSoon(access)) && refresh) {
    const session = await refreshSession(refresh);
    if (session) {
      setSessionCookies(res, session);
      access = session.access_token;
    } else {
      clearSessionCookies(res);
      access = null;
    }
  }
  if (!access) return res.status(401).json({ error: '로그인이 필요합니다.' });

  req.accessToken = access;
  req.db = userClient(access);
  next();
}

// ---------- 입력 검사 ----------
function readCredentials(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return { error: '올바른 이메일을 입력하세요.' };
  }
  if (password.length < 6 || password.length > 72) {
    return { error: '비밀번호는 6~72자로 입력하세요.' };
  }
  return { email, password };
}

const AUTH_MESSAGES = {
  invalid_credentials: '이메일 또는 비밀번호가 올바르지 않습니다.',
  email_not_confirmed: '이메일 인증을 먼저 완료하세요. 받은 메일의 링크를 눌러 주세요.',
  user_already_exists: '이미 가입된 이메일입니다. 로그인해 주세요.',
  email_exists: '이미 가입된 이메일입니다. 로그인해 주세요.',
  weak_password: '비밀번호가 너무 약합니다. 더 길고 복잡하게 만들어 주세요.',
  over_email_send_rate_limit: '인증 메일을 너무 자주 보냈습니다. 잠시 후 다시 시도하세요.',
  over_request_rate_limit: '요청이 너무 많습니다. 잠시 후 다시 시도하세요.',
  signup_disabled: '이 프로젝트는 회원가입이 꺼져 있습니다.',
};

function authError(res, error, fallback) {
  const msg = AUTH_MESSAGES[error?.code] || `${fallback} (${error?.message || '알 수 없는 오류'})`;
  const status = error?.status >= 400 && error?.status < 500 ? error.status : 502;
  return res.status(status).json({ error: msg });
}

// ---------- /api/auth ----------
export const authRouter = express.Router();

authRouter.post('/signup', async (req, res) => {
  const cred = readCredentials(req.body);
  if (cred.error) return res.status(400).json({ error: cred.error });
  const { data, error } = await authClient().auth.signUp({
    email: cred.email,
    password: cred.password,
    options: { emailRedirectTo: `http://localhost:${process.env.PORT || 3100}/` },
  });
  if (error) return authError(res, error, '회원가입에 실패했습니다.');
  if (data.session) {
    setSessionCookies(res, data.session);
    return res.status(201).json({ email: data.user.email });
  }
  // 이메일 인증이 켜져 있으면 세션 없이 끝납니다.
  return res.status(202).json({ needsConfirmation: true, email: cred.email });
});

authRouter.post('/login', async (req, res) => {
  const cred = readCredentials(req.body);
  if (cred.error) return res.status(400).json({ error: cred.error });
  const { data, error } = await authClient().auth.signInWithPassword(cred);
  if (error) return authError(res, error, '로그인에 실패했습니다.');
  setSessionCookies(res, data.session);
  res.json({ email: data.user.email });
});

authRouter.post('/logout', async (req, res) => {
  const access = req.cookies?.[ACCESS];
  if (access) {
    // Supabase 쪽 세션도 끝냄 (실패해도 쿠키는 지움)
    await fetch(`${SUPABASE_URL}/auth/v1/logout?scope=local`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${access}` },
    }).catch(() => {});
  }
  clearSessionCookies(res);
  res.status(204).end();
});

// 현재 로그인한 사용자 (토큰을 Supabase Auth 에 확인받음)
authRouter.get('/me', requireUser, async (req, res) => {
  const { data, error } = await authClient().auth.getUser(req.accessToken);
  if (error || !data.user) {
    clearSessionCookies(res);
    return res.status(401).json({ error: '로그인이 필요합니다.' });
  }
  res.json({ email: data.user.email, mode: 'supabase', started_at: STARTED_AT });
});
