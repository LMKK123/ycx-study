-- 学习小助手：单账号 -> 多账号升级
-- 在 Supabase Dashboard -> SQL Editor 中完整运行一次。

begin;

create extension if not exists pgcrypto with schema extensions;

-- 原有数据全部归到 ycx，新账号从空数据开始。
alter table public.tasks
  add column if not exists user_id text not null default 'ycx';
alter table public.knowledge_points
  add column if not exists user_id text not null default 'ycx';
alter table public.word_books
  add column if not exists user_id text not null default 'ycx';
alter table public.words
  add column if not exists user_id text not null default 'ycx';
alter table public.word_import_jobs
  add column if not exists user_id text not null default 'ycx';

-- 小红花由“每天一朵”改为“每个账号每天一朵”。
alter table public.flowers
  add column if not exists user_id text not null default 'ycx';
alter table public.flowers drop constraint if exists flowers_pkey;
alter table public.flowers add primary key (user_id, date);

-- 原单词模块使用 default 作为学习者编号，迁移为 ycx。
-- 若数据库里已经存在少量 ycx 记录，优先保留它们，避免主键冲突。
delete from public.learner_word_states old_state
using public.learner_word_states ycx_state
where old_state.learner_id = 'default'
  and ycx_state.learner_id = 'ycx'
  and old_state.word_id = ycx_state.word_id;

update public.learner_word_states
set learner_id = 'ycx'
where learner_id = 'default';
update public.word_quiz_sessions
set learner_id = 'ycx'
where learner_id = 'default';
update public.word_review_logs
set learner_id = 'ycx'
where learner_id = 'default';

alter table public.learner_word_states alter column learner_id set default 'ycx';
alter table public.word_quiz_sessions alter column learner_id set default 'ycx';
alter table public.word_review_logs alter column learner_id set default 'ycx';

create index if not exists tasks_user_date_idx
  on public.tasks (user_id, date);
create index if not exists knowledge_points_user_idx
  on public.knowledge_points (user_id, created_at desc);
create index if not exists word_books_user_idx
  on public.word_books (user_id, created_at desc);
create index if not exists words_user_book_idx
  on public.words (user_id, book_id, source_order);
create index if not exists word_import_jobs_user_idx
  on public.word_import_jobs (user_id, created_at desc);

-- 登录账号表：密码只存 bcrypt 哈希，匿名客户端不能读取。
create table if not exists public.app_users (
  username      text primary key,
  password_hash text not null,
  created_at    timestamptz not null default now(),
  constraint app_users_username_format check (username ~ '^[a-z0-9_-]{1,32}$')
);

alter table public.app_users enable row level security;
revoke all on table public.app_users from anon, authenticated;

-- 保留 ycx 当前正在使用的密码。
insert into public.app_users (username, password_hash)
select 'ycx', password_hash
from public.app_secret
where id = 1
on conflict (username) do nothing;

-- 新账号：lzh / 123。重复运行不会覆盖之后手动修改的新密码。
insert into public.app_users (username, password_hash)
values ('lzh', crypt('123', gen_salt('bf')))
on conflict (username) do nothing;

create or replace function public.verify_login(
  candidate_username text,
  candidate_password text
)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  select exists (
    select 1
    from public.app_users
    where username = lower(trim(candidate_username))
      and password_hash = crypt(candidate_password, password_hash)
  );
$$;

revoke all on function public.verify_login(text, text) from public;
grant execute on function public.verify_login(text, text) to anon;

-- 兼容仍在缓存中的旧版页面。
create or replace function public.verify_password(candidate text)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  select public.verify_login('ycx', candidate);
$$;

revoke all on function public.verify_password(text) from public;
grant execute on function public.verify_password(text) to anon;

notify pgrst, 'reload schema';

commit;
