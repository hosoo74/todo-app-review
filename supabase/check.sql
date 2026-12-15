-- schema.sql 실행 뒤 확인용.
-- 세 줄 모두 rls_on = true, anon_can_read = false, policy_count 가 todos 4 / tags 4 / todo_tags 3 이면 정상.
select c.relname                                    as table_name,
       c.relrowsecurity                             as rls_on,
       has_table_privilege('anon', c.oid, 'select') as anon_can_read,
       (select count(*) from pg_policies p
         where p.schemaname = 'public' and p.tablename = c.relname) as policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('todos', 'tags', 'todo_tags')
order by c.relname;
