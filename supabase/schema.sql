-- Todo 앱 v2: 로그인 사용자별 할 일 + RLS
-- Supabase 대시보드 → SQL Editor → New query 에 통째로 붙여 넣고 Run.
-- 여러 번 실행해도 안전합니다.
--
-- 예전(v1) schema.sql 로 만든 표가 있으면: 비어 있을 때만 지우고 새로 만듭니다.
-- 예전 표에 데이터가 하나라도 있으면 아무것도 지우지 않고 오류를 내며 멈춥니다.

do $$
declare
  has_rows boolean := false;
begin
  if to_regclass('public.todos') is not null and not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'todos' and column_name = 'user_id'
  ) then
    execute 'select exists (select 1 from public.todos)' into has_rows;
    if not has_rows and to_regclass('public.tags') is not null then
      execute 'select exists (select 1 from public.tags)' into has_rows;
    end if;
    if has_rows then
      raise exception '예전(v1) 표에 데이터가 있어 멈춥니다. 데이터를 옮기거나 지운 뒤 다시 실행하세요.';
    end if;
    drop table if exists public.todo_tags;
    drop table if exists public.tags;
    drop table if exists public.todos;
  end if;
end $$;

-- ── 표 ─────────────────────────────────────────────────────────
-- user_id 는 넣지 않아도 로그인한 사용자(auth.uid())로 자동 기록됩니다.

create table if not exists public.todos (
  id           bigint      generated always as identity primary key,
  user_id      uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  title        text        not null check (length(btrim(title)) between 1 and 200),
  memo         text        check (memo is null or length(memo) <= 2000),
  is_done      boolean     not null default false,
  due_date     date,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.tags (
  id         bigint      generated always as identity primary key,
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  name       text        not null check (length(btrim(name)) between 1 and 30),
  color      text,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
-- 같은 사용자 안에서만 태그 이름 중복 금지 (대소문자 무시)
create unique index if not exists tags_user_name_key on public.tags (user_id, lower(name));

-- 연결 표: 할 일·태그·연결의 주인이 모두 같아야만 연결됩니다 (복합 FK).
create table if not exists public.todo_tags (
  todo_id bigint not null,
  tag_id  bigint not null,
  user_id uuid   not null default auth.uid() references auth.users(id) on delete cascade,
  primary key (todo_id, tag_id),
  foreign key (todo_id, user_id) references public.todos (id, user_id) on delete cascade,
  foreign key (tag_id,  user_id) references public.tags  (id, user_id) on delete cascade
);

create index if not exists todos_user_due_idx on public.todos (user_id, due_date);
create index if not exists todos_user_done_idx on public.todos (user_id, is_done);
create index if not exists tags_user_idx on public.tags (user_id);
create index if not exists todo_tags_tag_idx on public.todo_tags (tag_id);
create index if not exists todo_tags_user_idx on public.todo_tags (user_id);

-- 수정할 때 updated_at 자동 갱신
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists todos_set_updated_at on public.todos;
create trigger todos_set_updated_at
  before update on public.todos
  for each row execute function public.set_updated_at();

-- ── 권한 ───────────────────────────────────────────────────────
-- 로그인 안 한 사용자(anon): 아무 권한 없음. 로그인 사용자(authenticated): 기본 권한만 주고
-- 실제로 어떤 행을 다룰 수 있는지는 아래 RLS 정책이 정합니다.
revoke all on table public.todos, public.tags, public.todo_tags from anon, public;
grant select, insert, update, delete on table public.todos, public.tags, public.todo_tags to authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- ── RLS 정책: 자기 행만 조회·추가·수정·삭제 ──────────────────────
alter table public.todos     enable row level security;
alter table public.tags      enable row level security;
alter table public.todo_tags enable row level security;

drop policy if exists "todos: 자기 것만 조회" on public.todos;
drop policy if exists "todos: 자기 것만 추가" on public.todos;
drop policy if exists "todos: 자기 것만 수정" on public.todos;
drop policy if exists "todos: 자기 것만 삭제" on public.todos;
create policy "todos: 자기 것만 조회" on public.todos for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "todos: 자기 것만 추가" on public.todos for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "todos: 자기 것만 수정" on public.todos for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "todos: 자기 것만 삭제" on public.todos for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "tags: 자기 것만 조회" on public.tags;
drop policy if exists "tags: 자기 것만 추가" on public.tags;
drop policy if exists "tags: 자기 것만 수정" on public.tags;
drop policy if exists "tags: 자기 것만 삭제" on public.tags;
create policy "tags: 자기 것만 조회" on public.tags for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "tags: 자기 것만 추가" on public.tags for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "tags: 자기 것만 수정" on public.tags for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "tags: 자기 것만 삭제" on public.tags for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "todo_tags: 자기 것만 조회" on public.todo_tags;
drop policy if exists "todo_tags: 자기 것만 추가" on public.todo_tags;
drop policy if exists "todo_tags: 자기 것만 삭제" on public.todo_tags;
create policy "todo_tags: 자기 것만 조회" on public.todo_tags for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "todo_tags: 자기 것만 추가" on public.todo_tags for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "todo_tags: 자기 것만 삭제" on public.todo_tags for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ── 함수 (백엔드가 호출) ─────────────────────────────────────────
-- 모두 SECURITY INVOKER: 호출한 사용자의 권한으로 실행되므로 RLS 가 그대로 적용됩니다.

-- 할 일 한 줄 + 태그 목록을 JSON 으로
create or replace function public.todo_json(t public.todos)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select (to_jsonb(t) - 'user_id') || jsonb_build_object(
    'tags',
    coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'color', g.color)
                       order by lower(g.name))
        from public.todo_tags tt
        join public.tags g on g.id = tt.tag_id
       where tt.todo_id = t.id
    ), '[]'::jsonb)
  );
$$;

-- 목록: p_view = 'all' | 'today', p_today = 사용자 기준 오늘 날짜, p_q = 검색어, p_tag = 태그 이름
create or replace function public.list_todos(
  p_view  text default 'all',
  p_today date default null,
  p_q     text default '',
  p_tag   text default ''
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select coalesce(p_today, current_date) as today,
           '%' || replace(replace(replace(coalesce(p_q, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
  )
  select coalesce(
           jsonb_agg(public.todo_json(t)
                     order by t.is_done, t.due_date nulls last, t.created_at desc, t.id desc),
           '[]'::jsonb)
    from public.todos t, params p
   where (coalesce(p_view, 'all') <> 'today'
          or t.due_date = p.today
          or (t.due_date < p.today and not t.is_done))
     and (coalesce(p_q, '') = ''
          or t.title ilike p.pattern
          or t.memo  ilike p.pattern)
     and (coalesce(p_tag, '') = ''
          or exists (select 1
                       from public.todo_tags tt
                       join public.tags g on g.id = tt.tag_id
                      where tt.todo_id = t.id
                        and lower(g.name) = lower(btrim(p_tag))));
$$;

-- 할 일의 태그를 통째로 바꿈 (없는 태그는 새로 만듦)
create or replace function public.set_todo_tags(p_todo_id bigint, p_tags text[])
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_todo public.todos;
  v_name text;
begin
  select * into v_todo from public.todos where id = p_todo_id; -- RLS: 남의 할 일은 보이지 않음
  if not found then
    raise exception 'todo not found' using errcode = 'P0002';
  end if;

  delete from public.todo_tags where todo_id = p_todo_id;

  foreach v_name in array coalesce(p_tags, '{}'::text[]) loop
    v_name := btrim(v_name);
    continue when v_name = '';
    insert into public.tags (name) values (v_name)
      on conflict (user_id, lower(name)) do nothing;
    insert into public.todo_tags (todo_id, tag_id)
      select p_todo_id, g.id from public.tags g where lower(g.name) = lower(v_name)
      on conflict do nothing;
  end loop;

  return public.todo_json(v_todo);
end;
$$;

-- 할 일 추가 (+ 태그) 를 한 번에
create or replace function public.create_todo(
  p_title    text,
  p_memo     text   default null,
  p_due_date date   default null,
  p_tags     text[] default '{}'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id bigint;
begin
  insert into public.todos (title, memo, due_date)
  values (btrim(p_title), nullif(btrim(p_memo), ''), p_due_date)
  returning id into v_id;
  return public.set_todo_tags(v_id, p_tags);
end;
$$;

-- 할 일 수정: p_patch 에 들어 있는 항목만 바꿈. 예) {"is_done": true}, {"tags": ["집"]}
create or replace function public.update_todo(p_id bigint, p_patch jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_todo public.todos;
begin
  update public.todos set
    title        = case when p_patch ? 'title'    then btrim(p_patch ->> 'title') else title end,
    memo         = case when p_patch ? 'memo'     then nullif(btrim(p_patch ->> 'memo'), '') else memo end,
    due_date     = case when p_patch ? 'due_date' then (p_patch ->> 'due_date')::date else due_date end,
    is_done      = case when p_patch ? 'is_done'  then (p_patch ->> 'is_done')::boolean else is_done end,
    completed_at = case when p_patch ? 'is_done'
                        then case when (p_patch ->> 'is_done')::boolean then now() else null end
                        else completed_at end
  where id = p_id
  returning * into v_todo;

  if not found then
    raise exception 'todo not found' using errcode = 'P0002';
  end if;

  if p_patch ? 'tags' then
    return public.set_todo_tags(
      p_id, array(select jsonb_array_elements_text(p_patch -> 'tags')));
  end if;
  return public.todo_json(v_todo);
end;
$$;

-- 태그 목록 + 각 태그가 붙은 할 일 개수
create or replace function public.list_tags()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
           jsonb_agg(jsonb_build_object(
                       'id', g.id, 'name', g.name, 'color', g.color,
                       'todo_count', (select count(*) from public.todo_tags tt where tt.tag_id = g.id))
                     order by lower(g.name)),
           '[]'::jsonb)
    from public.tags g;
$$;

-- 함수 실행 권한: 로그인 사용자만
revoke execute on function public.todo_json(public.todos)                 from public, anon;
revoke execute on function public.list_todos(text, date, text, text)      from public, anon;
revoke execute on function public.set_todo_tags(bigint, text[])           from public, anon;
revoke execute on function public.create_todo(text, text, date, text[])   from public, anon;
revoke execute on function public.update_todo(bigint, jsonb)              from public, anon;
revoke execute on function public.list_tags()                             from public, anon;
grant  execute on function public.todo_json(public.todos)                 to authenticated;
grant  execute on function public.list_todos(text, date, text, text)      to authenticated;
grant  execute on function public.set_todo_tags(bigint, text[])           to authenticated;
grant  execute on function public.create_todo(text, text, date, text[])   to authenticated;
grant  execute on function public.update_todo(bigint, jsonb)              to authenticated;
grant  execute on function public.list_tags()                             to authenticated;
