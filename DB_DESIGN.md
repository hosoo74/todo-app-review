# DB 설계 — 로컬 Todo 앱 (SQLite)

PRD.md 기준. DB 파일 하나(`todo.db`)로 내 컴퓨터에 저장 → 껐다 켜도 데이터 유지.
로그인이 없으므로 `users` 표는 두지 않음 (나중에 로그인을 넣으면 검증된 라이브러리 + `users` 표 + `todos.user_id` 추가).

## 구조도 (ERD)

```mermaid
erDiagram
  TODOS ||--o{ TODO_TAGS : "가진다"
  TAGS  ||--o{ TODO_TAGS : "붙는다"
  TODOS {
    INTEGER id PK
    TEXT title "필수"
    TEXT memo "선택"
    INTEGER is_done "0 또는 1"
    TEXT due_date "YYYY-MM-DD, 선택"
    TEXT completed_at "완료 시각"
    TEXT created_at
    TEXT updated_at
  }
  TAGS {
    INTEGER id PK
    TEXT name UK "대소문자 무시"
    TEXT color "선택"
    TEXT created_at
  }
  TODO_TAGS {
    INTEGER todo_id PK,FK
    INTEGER tag_id PK,FK
  }
```

- 할 일 1개에 태그 여러 개, 태그 1개도 여러 할 일에 → **다대다(N:M)** 이라 중간 표 `todo_tags`로 연결.
- 할 일을 지우면 연결(`todo_tags`)도 같이 지워짐(CASCADE). 태그 자체는 남음.

## 표 설명

| 표 | 역할 | PRD 기능 |
|---|---|---|
| `todos` | 할 일 본체 | 추가 / 목록 / 완료 표시 / 삭제, 마감일 |
| `tags` | 카테고리(태그) 목록 | 카테고리(태그) |
| `todo_tags` | 할 일 ↔ 태그 연결 | 태그로 거르기 |

## 기능 ↔ 쿼리 매핑

| 기능 | 방법 |
|---|---|
| 마감일 표시 | `todos.due_date` (날짜만, `YYYY-MM-DD` 문자열) |
| 오늘 할 일만 보기 | `WHERE due_date = date('now','localtime') AND is_done = 0` (지난 마감도 포함하려면 `<=`) |
| 검색 | `WHERE title LIKE '%키워드%' OR memo LIKE '%키워드%'` (데이터가 많아지면 SQLite FTS5로 확장) |
| 태그로 거르기 | `todo_tags` JOIN `tags` `WHERE tags.name = ?` |
| 완료 표시 | `UPDATE todos SET is_done = 1, completed_at = datetime('now','localtime')` |

## 테이블 생성 SQL (DDL)

```sql
PRAGMA foreign_keys = ON;  -- SQLite는 연결할 때마다 켜야 FK/CASCADE가 동작함

CREATE TABLE todos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT    NOT NULL CHECK (length(trim(title)) > 0),
  memo         TEXT,
  is_done      INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
  due_date     TEXT,   -- 'YYYY-MM-DD'
  completed_at TEXT,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE tags (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  color      TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE todo_tags (
  todo_id INTEGER NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
  tag_id  INTEGER NOT NULL REFERENCES tags(id)  ON DELETE CASCADE,
  PRIMARY KEY (todo_id, tag_id)
);

CREATE INDEX idx_todos_due_date ON todos(due_date);
CREATE INDEX idx_todos_is_done  ON todos(is_done);
CREATE INDEX idx_todo_tags_tag  ON todo_tags(tag_id);
```

## 비밀값 / 설정
- DB 파일 경로 같은 설정은 `.env`에 (`DATABASE_PATH=./data/todo.db`), `.env`는 git에 올리지 않음.
- SQLite는 비밀번호가 없어 현재 비밀값은 없음.
