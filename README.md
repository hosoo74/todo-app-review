# 내 Todo 앱 — 로컬 SQLite → Supabase 전환

할 일을 추가·조회·완료·삭제하는 Todo 앱입니다.
처음에는 **내 컴퓨터의 SQLite 파일(todo.db)** 에 저장하는 앱으로 만들었고,
그다음 **Supabase(무료 클라우드 PostgreSQL)** 로 전환하면서 로그인과 RLS(행 수준 보안)를 붙였습니다.
기획 문서는 [PRD.md](PRD.md) 에 있습니다.

## 기능
- 할 일 추가 / 목록 / 완료 표시 / 삭제 (CRUD)
- 마감일 표시 (오늘 마감·지난 마감 강조), 태그(카테고리), 오늘 할 일만 보기, 검색(제목·메모)
- 앱을 껐다 켜도 데이터가 남음
- Supabase 모드: 이메일 로그인(Supabase Auth), 할 일마다 소유자 기록, **자기 할 일만** 조회·추가·수정·삭제(RLS)

## 두 가지 실행 모드

| | 로컬 모드 | Supabase 모드 |
|---|---|---|
| 실행 | `npm run start:local` | `npm start` |
| 주소 | `localhost:3101` | `localhost:3100` |
| 저장 위치 | 내 컴퓨터 `todo.db` (SQLite) | Supabase PostgreSQL |
| 로그인 | 없음 | 이메일 + 비밀번호 (Supabase Auth) |
| 화면 표시 | `로컬 SQLite (todo.db)` 배지 | `Supabase 클라우드` 배지 |

> 위 주소는 인터넷 주소가 아니라 **내 컴퓨터에서 서버를 켰을 때만 열리는 주소** 입니다 (`localhost` = 지금 이 컴퓨터).
> 저장소에서 눌러도 열리지 않으며, 아래 [실행 방법](#실행-방법)대로 서버를 켠 뒤 브라우저 주소창에 입력하세요. 실제로 작동한 모습은 [작동 화면](#작동-화면)의 캡처로 확인할 수 있습니다.

## 작동 화면

화면 위쪽 오른편의 **"서버 시작: …"** 시각이 바뀐 것으로 서버를 실제로 껐다 켰음을 알 수 있습니다.
Supabase 화면의 로그인 이메일은 회색 상자로 가렸습니다.

### 로컬 SQLite 모드
| 껐다 켜기 전 (서버 시작 16:15:25) | 껐다 켠 뒤 (서버 시작 16:16:03) | 완료 표시·삭제 |
|---|---|---|
| ![로컬 - 껐다 켜기 전](screenshots/local-1-before-restart.jpg) | ![로컬 - 껐다 켠 뒤](screenshots/local-2-after-restart.jpg) | ![로컬 - 완료·삭제](screenshots/local-3-done-delete.jpg) |

### Supabase 모드
| 껐다 켜기 전 (서버 시작 16:16:42) | 껐다 켠 뒤 (서버 시작 16:17:18) | 완료 표시·삭제 |
|---|---|---|
| ![Supabase - 껐다 켜기 전](screenshots/supabase-1-before-restart.jpg) | ![Supabase - 껐다 켠 뒤](screenshots/supabase-2-after-restart.jpg) | ![Supabase - 완료·삭제](screenshots/supabase-3-done-delete.jpg) |

## 확인 기록

모두 2026-12-15 에 실제로 해 본 결과입니다.

### 1. 로컬 SQLite — 껐다 켜도 남는지
- 16:15:25 에 켠 로컬 서버(3101)에 할 일 6개(남은 것 5개)가 있는 상태를 캡처했습니다.
- 서버를 끄고, 주소에 접속해 응답이 없는 것(`000`)으로 꺼진 것을 확인했습니다.
- 16:16:03 에 다시 켜고 새로고침 → **같은 6개(5개 남음)가 그대로** 나왔습니다.
- `[데모] 발표 자료 만들기` 를 완료 표시(줄 그어짐) → `[데모] 삭제 테스트용 할 일` 을 삭제 → **5개 중 3개 남음** 으로 바뀌었습니다.
- 데이터는 `todo.db` 파일 하나에 저장되며, 이 파일은 `.gitignore` 로 저장소에서 뺐습니다.

### 2. Supabase 로 전환 — 껐다 켜도 남는지
- 같은 화면 코드를 쓰되 서버만 `server.js`(Supabase 모드, 3100)로 바꿨습니다. 화면 위 배지가 `Supabase 클라우드` 로 바뀝니다.
- 이메일로 회원가입 → 확인 메일 → 로그인한 뒤, `[데모]` 할 일 2개를 추가했습니다 (총 4개).
- 16:16:42 서버 → 끄기(접속 `000`) → 16:17:18 다시 켜기 → 새로고침 후 **4개가 그대로** 남아 있었습니다. 데이터가 내 컴퓨터가 아니라 Supabase 클라우드 DB 에 있기 때문입니다.
- `[데모] 발표 자료 만들기` 완료 표시, `[데모] 삭제 테스트용 할 일` 삭제 → **3개 중 2개 남음**.

### 3. RLS(행 수준 보안) 확인
**로그인하지 않은 사람(anon)** 이 공개용 키(Publishable key)만 들고 Supabase 에 직접 요청해 봤습니다 (16:18:37):

```
GET  todos (읽기)        -> 401 42501 permission denied for table todos
GET  tags (읽기)         -> 401 42501 permission denied for table tags
GET  todo_tags (읽기)    -> 401 42501 permission denied for table todo_tags
POST todos (쓰기)        -> 401 42501 permission denied for table todos
RPC  list_todos          -> 401 42501 permission denied for function list_todos
RPC  create_todo         -> 401 42501 permission denied for function create_todo
```

→ 내 할 일이 들어 있는데도, 로그인 없이는 **읽기·쓰기 모두 거부** 됩니다.

내 앱 서버(백엔드)에도 로그인 없이 요청해 봤습니다:

```
앱 /api/auth/me   (쿠키 없이)       -> 401
앱 /api/todos     (쿠키 없이)       -> 401
앱 /api/tags      (쿠키 없이)       -> 401
앱 /api/todos     (가짜 토큰 쿠키)  -> 401 "로그인이 만료되었습니다. 다시 로그인하세요."
```

**다른 사용자가 내 할 일을 건드릴 수 있는지** 는 같은 `schema.sql` 을 테스트용 Postgres(PGlite)에 올리고
사용자 A·B 두 명으로 시험했습니다 → **통과 29 / 실패 0**
- B 는 A 의 할 일·태그가 보이지 않음 (표를 직접 읽어도 0행)
- B 가 A 의 할 일을 수정·삭제하면 0행 (아무것도 안 바뀜)
- B 가 A 이름으로 할 일을 추가하거나, 자기 할 일의 주인을 A 로 바꾸면 RLS 가 거부
- 세 표 모두 `rls_on = true`, `anon_can_read = false`, 정책 수 todos 4 / tags 4 / todo_tags 3

### 4. 키 관리
- 접속 키는 `.env` 에만 넣었고, `.env` 는 `.gitignore` 로 저장소에서 뺐습니다 (`.env.example` 에는 빈 칸만).
- 화면 코드(`public/`)에는 Supabase 주소·키·호출이 없고 백엔드 `/api` 만 부릅니다.
- `.env` 에 Secret(service_role) 키를 넣으면 서버가 켜지지 않는 것을 확인했습니다.

## 실행 방법

1. Node.js 22.13 이상, `npm install`
2. `.env.example` 을 복사해 `.env` 를 만들고 값 채우기 (`.env` 는 git 에 올리지 않음)
3. 로컬 모드: `npm run start:local` → 브라우저에서 `localhost:3101`
4. Supabase 모드 (처음 한 번 준비)
   1. Supabase 대시보드 → SQL Editor 에서 [`supabase/schema.sql`](supabase/schema.sql) 실행
   2. [`supabase/check.sql`](supabase/check.sql) 실행 → 세 표 모두 `rls_on = true`, `anon_can_read = false`
   3. `.env` 의 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`(Publishable key) 채우기
   4. Authentication → URL Configuration → Site URL 을 `http://localhost:3100` 으로
   5. `npm start` → 브라우저에서 `localhost:3100` 을 열고 회원가입·로그인

## 구조와 보안

| 위치 | 역할 |
|---|---|
| `public/` | 화면(HTML/CSS/JS). DB·Supabase 를 직접 부르지 않고 백엔드 `/api` 로만 요청 |
| `server-local.js`, `src/db.js` | 로컬 모드 백엔드. SQLite 접근은 여기에만 있음 |
| `server.js`, `src/auth.js`, `src/supabase.js` | Supabase 모드 백엔드. 로그인과 DB 호출 |
| `src/validate.js` | 두 모드가 함께 쓰는 입력 검사 |
| `supabase/schema.sql` | 표·RLS 정책·함수 |
| `DB_DESIGN.md` | 처음 설계한 DB 구조 (SQLite) |

- 접속 키는 `.env` 에만 두고 백엔드에서만 씁니다. 화면 코드에는 키가 없습니다.
- 백엔드는 **로그인한 사용자의 토큰**으로 Supabase 를 호출하므로 DB 에서 RLS 가 그대로 적용됩니다.
- RLS 를 우회하는 Secret(service_role) 키는 쓰지 않습니다. `.env` 에 넣으면 서버가 켜지지 않습니다.
- 로그인 토큰은 화면 JS 가 읽을 수 없는 httpOnly 쿠키에 보관합니다.
