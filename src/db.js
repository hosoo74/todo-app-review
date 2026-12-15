// 로컬 모드(server-local.js) 전용: SQLite 파일 하나(todo.db)에 저장합니다.
// DB 접근 코드는 이 파일(백엔드)에만 있고, 화면 코드는 /api 로만 요청합니다.
// SQLite 는 Node 에 내장된 node:sqlite 를 사용합니다 (별도 설치 불필요, 무료).
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const dbPath = path.resolve(process.env.DATABASE_PATH || './todo.db');
export const db = new DatabaseSync(dbPath);

// 연결할 때마다 켜야 FK/CASCADE 가 동작합니다.
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS todos (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    title        TEXT    NOT NULL CHECK (length(trim(title)) > 0),
    memo         TEXT,
    is_done      INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
    due_date     TEXT,
    completed_at TEXT,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS tags (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color      TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS todo_tags (
    todo_id INTEGER NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
    tag_id  INTEGER NOT NULL REFERENCES tags(id)  ON DELETE CASCADE,
    PRIMARY KEY (todo_id, tag_id)
  );

  CREATE INDEX IF NOT EXISTS idx_todos_due_date ON todos(due_date);
  CREATE INDEX IF NOT EXISTS idx_todos_is_done  ON todos(is_done);
  CREATE INDEX IF NOT EXISTS idx_todo_tags_tag  ON todo_tags(tag_id);
`);

console.log(`[db] SQLite 파일: ${dbPath}`);

// WAL 방식은 새 내용을 먼저 todo.db-wal 에 적습니다.
// 쓸 때마다 본 파일(todo.db)로 옮겨 두면, 서버가 강제로 꺼져도 todo.db 하나에 데이터가 다 들어 있습니다.
function checkpoint() {
  db.exec('PRAGMA wal_checkpoint(PASSIVE)');
}
checkpoint();

// 서버를 끌 때: 남은 내용을 모두 옮기고 보조 파일을 비운 뒤 DB 를 닫습니다.
export function closeDb() {
  if (!db.isOpen) return;
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close(); // 마지막 연결이 닫히면 SQLite 가 todo.db-wal / -shm 파일을 지웁니다.
  console.log('[db] 저장을 마치고 DB 를 닫았습니다.');
}

function inTransaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    checkpoint();
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function write(sql, ...params) {
  const result = db.prepare(sql).run(...params);
  checkpoint();
  return result;
}

// 태그 이름 목록을 받아 할 일에 연결(기존 연결은 교체). 없는 태그는 새로 만듭니다.
function setTodoTags(todoId, tagNames) {
  db.prepare('DELETE FROM todo_tags WHERE todo_id = ?').run(todoId);
  const insertTag = db.prepare('INSERT INTO tags (name) VALUES (?) ON CONFLICT(name) DO NOTHING');
  const findTag = db.prepare('SELECT id FROM tags WHERE name = ?');
  const link = db.prepare('INSERT OR IGNORE INTO todo_tags (todo_id, tag_id) VALUES (?, ?)');
  for (const name of tagNames) {
    insertTag.run(name);
    const { id } = findTag.get(name);
    link.run(todoId, id);
  }
}

function attachTags(todos) {
  if (todos.length === 0) return todos;
  const ids = todos.map((t) => t.id);
  const rows = db
    .prepare(
      `SELECT tt.todo_id, t.id, t.name, t.color
         FROM todo_tags tt JOIN tags t ON t.id = tt.tag_id
        WHERE tt.todo_id IN (${ids.map(() => '?').join(',')})
        ORDER BY t.name COLLATE NOCASE`
    )
    .all(...ids);
  const byTodo = new Map(ids.map((id) => [id, []]));
  for (const r of rows) byTodo.get(r.todo_id).push({ id: r.id, name: r.name, color: r.color });
  return todos.map((t) => ({ ...t, is_done: t.is_done === 1, tags: byTodo.get(t.id) }));
}

// view: 'all' | 'today'   q: 검색어   tag: 태그 이름
export function listTodos({ view = 'all', q = '', tag = '' } = {}) {
  const where = [];
  const params = [];

  if (view === 'today') {
    // 오늘 마감 + 지났는데 아직 안 끝낸 할 일
    where.push(`(due_date = date('now','localtime')
                 OR (due_date < date('now','localtime') AND is_done = 0))`);
  }
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    where.push(`(title LIKE ? ESCAPE '\\' OR memo LIKE ? ESCAPE '\\')`);
    params.push(like, like);
  }
  if (tag) {
    where.push(`EXISTS (SELECT 1 FROM todo_tags tt JOIN tags t ON t.id = tt.tag_id
                         WHERE tt.todo_id = todos.id AND t.name = ?)`);
    params.push(tag);
  }

  const sql = `
    SELECT * FROM todos
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY is_done ASC,
             due_date IS NULL ASC, due_date ASC,
             created_at DESC, id DESC`;
  return attachTags(db.prepare(sql).all(...params));
}

export function getTodo(id) {
  const row = db.prepare('SELECT * FROM todos WHERE id = ?').get(id);
  return row ? attachTags([row])[0] : null;
}

export function createTodo({ title, memo = null, due_date = null, tags = [] }) {
  const id = inTransaction(() => {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO todos (title, memo, due_date) VALUES (?, ?, ?)')
      .run(title, memo, due_date);
    setTodoTags(Number(lastInsertRowid), tags);
    return Number(lastInsertRowid);
  });
  return getTodo(id);
}

// patch 에 들어 있는 항목만 바꿉니다.
export function updateTodo(id, patch) {
  const found = inTransaction(() => {
    if (!db.prepare('SELECT 1 FROM todos WHERE id = ?').get(id)) return false;
    const sets = [];
    const params = [];
    for (const key of ['title', 'memo', 'due_date']) {
      if (key in patch) {
        sets.push(`${key} = ?`);
        params.push(patch[key]);
      }
    }
    if ('is_done' in patch) {
      sets.push('is_done = ?', `completed_at = ${patch.is_done ? "datetime('now','localtime')" : 'NULL'}`);
      params.push(patch.is_done ? 1 : 0);
    }
    sets.push(`updated_at = datetime('now','localtime')`);
    db.prepare(`UPDATE todos SET ${sets.join(', ')} WHERE id = ?`).run(...params, id);
    if ('tags' in patch) setTodoTags(id, patch.tags);
    return true;
  });
  return found ? getTodo(id) : null;
}

export function deleteTodo(id) {
  return write('DELETE FROM todos WHERE id = ?', id).changes > 0;
}

// 태그 목록 + 각 태그가 붙은 할 일 개수
export function listTags() {
  return db
    .prepare(
      `SELECT t.id, t.name, t.color, COUNT(tt.todo_id) AS todo_count
         FROM tags t LEFT JOIN todo_tags tt ON tt.tag_id = t.id
        GROUP BY t.id
        ORDER BY t.name COLLATE NOCASE`
    )
    .all();
}

export function deleteTag(id) {
  return write('DELETE FROM tags WHERE id = ?', id).changes > 0;
}
