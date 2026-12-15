// 로컬 모드: 내 컴퓨터의 SQLite 파일(todo.db)에 저장, 로그인 없음.
// 실행: npm run start:local  →  http://localhost:3101
import { STARTED_AT } from './src/env.js'; // 반드시 맨 먼저: .env 로드
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './src/db.js';
import {
  parseId, cleanTitle, cleanMemo, cleanDueDate, cleanTags, readPatch,
  sameOriginJsonOnly, errorHandler,
} from './src/validate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.LOCAL_PORT) || 3101;
const HOST = '127.0.0.1'; // 내 컴퓨터에서만 접속 가능

const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', sameOriginJsonOnly(PORT));

// 화면이 로그인 상태를 물어보면 "로컬 모드"라고 답함 (로그인 없이 바로 사용)
app.get('/api/auth/me', (req, res) => res.json({ email: null, mode: 'local', started_at: STARTED_AT }));
app.post('/api/auth/logout', (req, res) => res.status(204).end());

// GET /api/todos?view=all|today&q=검색어&tag=태그이름
app.get('/api/todos', (req, res) => {
  const view = req.query.view === 'today' ? 'today' : 'all';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const tag = typeof req.query.tag === 'string' ? req.query.tag.trim() : '';
  res.json(store.listTodos({ view, q, tag }));
});

app.post('/api/todos', (req, res) => {
  const body = req.body ?? {};
  res.status(201).json(
    store.createTodo({
      title: cleanTitle(body.title),
      memo: cleanMemo(body.memo),
      due_date: cleanDueDate(body.due_date),
      tags: cleanTags(body.tags),
    })
  );
});

app.patch('/api/todos/:id', (req, res) => {
  const todo = store.updateTodo(parseId(req.params.id), readPatch(req.body ?? {}));
  if (!todo) return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  res.json(todo);
});

app.delete('/api/todos/:id', (req, res) => {
  if (!store.deleteTodo(parseId(req.params.id))) {
    return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  }
  res.status(204).end();
});

app.get('/api/tags', (req, res) => res.json(store.listTags()));

app.delete('/api/tags/:id', (req, res) => {
  if (!store.deleteTag(parseId(req.params.id))) {
    return res.status(404).json({ error: '태그를 찾을 수 없습니다.' });
  }
  res.status(204).end();
});

app.use('/api', (req, res) => res.status(404).json({ error: '없는 API 입니다.' }));
app.use(errorHandler);

const server = app.listen(PORT, HOST, (err) => {
  if (err) {
    console.error(
      err.code === 'EADDRINUSE'
        ? `[server] 포트 ${PORT} 를 다른 프로그램이 쓰고 있습니다. .env 의 LOCAL_PORT 를 바꾸거나 그 프로그램을 끄세요.`
        : `[server] 서버를 시작하지 못했습니다: ${err.message}`
    );
    store.closeDb();
    process.exit(1);
  }
  console.log(`[로컬 SQLite 모드] Todo 앱 실행 중 → http://localhost:${PORT}  (끄려면 Ctrl+C)`);
});

// Ctrl+C·터미널 창 닫기 등으로 끌 때 DB 를 깔끔하게 닫습니다.
let shuttingDown = false;
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.on(sig, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[server] ${sig} 받음, 종료합니다...`);
    server.close();
    server.closeAllConnections();
    store.closeDb();
    process.exit(0);
  });
}
