import './src/env.js'; // 반드시 맨 먼저: .env 로드
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkConfig } from './src/supabase.js';
import { authRouter, requireUser, clearSessionCookies } from './src/auth.js';
import {
  parseId, cleanTitle, cleanMemo, cleanDueDate, cleanTags, readPatch,
  sameOriginJsonOnly, errorHandler,
} from './src/validate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3100;
const HOST = '127.0.0.1'; // 내 컴퓨터에서만 접속 가능

const problems = checkConfig();
if (problems.length) {
  console.error('[설정 오류] .env 를 확인하세요:\n - ' + problems.join('\n - '));
  process.exit(1);
}

const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

// 다른 사이트가 로그인 쿠키를 이용해 이 API 를 부르지 못하게:
// 읽기 외의 요청은 같은 주소에서 온 JSON 요청만 받습니다.
app.use('/api', sameOriginJsonOnly(PORT));

app.use('/api/auth', authRouter);

// 이 컴퓨터 기준 오늘 날짜 (Supabase 서버는 UTC 라서 여기서 계산해 넘깁니다)
function localToday() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Supabase(PostgREST) 오류 → HTTP 응답
function sendDbError(res, error, status) {
  if (status === 401 || ['PGRST301', 'PGRST302', 'PGRST303'].includes(error?.code)) {
    clearSessionCookies(res);
    return res.status(401).json({ error: '로그인이 만료되었습니다. 다시 로그인하세요.' });
  }
  if (error?.code === 'P0002') return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  if (error?.code === '42501') return res.status(403).json({ error: '권한이 없습니다.' });
  if (['23502', '23505', '23514', '22007', '22008', '22P02'].includes(error?.code)) {
    return res.status(400).json({ error: '입력값이 올바르지 않습니다.' });
  }
  console.error('[supabase]', status, error);
  return res.status(502).json({ error: 'DB 요청에 실패했습니다.' });
}

// ---------- 할 일 API (로그인 필요, 모든 DB 호출은 사용자 토큰으로 → RLS 적용) ----------
const api = express.Router();
api.use(requireUser);

// GET /api/todos?view=all|today&q=검색어&tag=태그이름
api.get('/todos', async (req, res) => {
  const { data, error, status } = await req.db.rpc('list_todos', {
    p_view: req.query.view === 'today' ? 'today' : 'all',
    p_today: localToday(),
    p_q: typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '',
    p_tag: typeof req.query.tag === 'string' ? req.query.tag.trim() : '',
  });
  if (error) return sendDbError(res, error, status);
  res.json(data);
});

api.post('/todos', async (req, res) => {
  const body = req.body ?? {};
  const { data, error, status } = await req.db.rpc('create_todo', {
    p_title: cleanTitle(body.title),
    p_memo: cleanMemo(body.memo),
    p_due_date: cleanDueDate(body.due_date),
    p_tags: cleanTags(body.tags),
  });
  if (error) return sendDbError(res, error, status);
  res.status(201).json(data);
});

// 보낸 항목만 바뀝니다. 예: { "is_done": true }
api.patch('/todos/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const patch = readPatch(req.body ?? {});
  const { data, error, status } = await req.db.rpc('update_todo', { p_id: id, p_patch: patch });
  if (error) return sendDbError(res, error, status);
  res.json(data);
});

api.delete('/todos/:id', async (req, res) => {
  const { data, error, status } = await req.db
    .from('todos').delete().eq('id', parseId(req.params.id)).select('id');
  if (error) return sendDbError(res, error, status);
  if (data.length === 0) return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  res.status(204).end();
});

api.get('/tags', async (req, res) => {
  const { data, error, status } = await req.db.rpc('list_tags');
  if (error) return sendDbError(res, error, status);
  res.json(data);
});

api.delete('/tags/:id', async (req, res) => {
  const { data, error, status } = await req.db
    .from('tags').delete().eq('id', parseId(req.params.id)).select('id');
  if (error) return sendDbError(res, error, status);
  if (data.length === 0) return res.status(404).json({ error: '태그를 찾을 수 없습니다.' });
  res.status(204).end();
});

app.use('/api', api);

// ---------- 오류 처리 ----------
app.use('/api', (req, res) => res.status(404).json({ error: '없는 API 입니다.' }));

app.use(errorHandler);

const server = app.listen(PORT, HOST, (err) => {
  if (err) {
    console.error(
      err.code === 'EADDRINUSE'
        ? `[server] 포트 ${PORT} 를 다른 프로그램이 쓰고 있습니다. .env 의 PORT 를 바꾸거나 그 프로그램을 끄세요.`
        : `[server] 서버를 시작하지 못했습니다: ${err.message}`
    );
    process.exit(1);
  }
  console.log(`Todo 앱 실행 중 → http://localhost:${PORT}  (끄려면 Ctrl+C)`);
});

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.on(sig, () => {
    console.log(`\n[server] ${sig} 받음, 종료합니다.`);
    server.close();
    server.closeAllConnections();
    process.exit(0);
  });
}
