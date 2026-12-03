-- 学习小助手：管理员账号升级
-- 在 Supabase Dashboard -> SQL Editor 中完整运行一次。
-- 运行后即可用管理员账号登录，在一个界面里管理所有学生。

begin;

-- 1) 账号表增加管理员标记
alter table public.app_users
  add column if not exists is_admin boolean not null default false;

-- 2) 初始管理员账号：admin / admin123（登录后请尽快修改密码）。
--    若 admin 账号已存在，只补上管理员标记，不覆盖已改过的密码。
insert into public.app_users (username, password_hash, is_admin)
values ('admin', crypt('admin123', gen_salt('bf')), true)
on conflict (username) do update set is_admin = true;

-- 3) 校验管理员身份（前端登录管理员时调用）
create or replace function public.check_admin(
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
      and is_admin = true
      and password_hash = crypt(candidate_password, password_hash)
  );
$$;

revoke all on function public.check_admin(text, text) from public;
grant execute on function public.check_admin(text, text) to anon;

-- 4) 学生列表（不含密码哈希，管理员控制台使用）
create or replace function public.list_app_users()
returns table (username text, is_admin boolean, created_at timestamptz)
language sql
security definer
set search_path = public, extensions
as $$
  select u.username, u.is_admin, u.created_at
  from public.app_users u
  order by u.is_admin desc, u.created_at asc;
$$;

revoke all on function public.list_app_users() from public;
grant execute on function public.list_app_users() to anon;

-- 5) 管理员统一校验：所有管理操作都要先验证管理员账号密码
create or replace function public.require_admin(
  admin_username text,
  admin_password text
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not public.check_admin(admin_username, admin_password) then
    raise exception '管理员身份验证失败';
  end if;
end;
$$;

revoke all on function public.require_admin(text, text) from public;
grant execute on function public.require_admin(text, text) to anon;

-- 6) 新建学生账号
create or replace function public.create_app_user(
  admin_username text,
  admin_password text,
  new_username text,
  new_password text
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  clean_username text := lower(trim(new_username));
begin
  perform public.require_admin(admin_username, admin_password);

  if clean_username !~ '^[a-z0-9_-]{1,32}$' then
    raise exception '新账号格式不正确（仅限小写字母、数字、下划线、中划线，最多 32 位）';
  end if;
  if new_password is null or length(new_password) < 1 then
    raise exception '新账号密码不能为空';
  end if;
  if exists (select 1 from public.app_users where username = clean_username) then
    raise exception '账号 % 已存在', clean_username;
  end if;

  insert into public.app_users (username, password_hash, is_admin)
  values (clean_username, crypt(new_password, gen_salt('bf')), false);
end;
$$;

revoke all on function public.create_app_user(text, text, text, text) from public;
grant execute on function public.create_app_user(text, text, text, text) to anon;

-- 7) 重置某个账号的密码
create or replace function public.set_app_password(
  admin_username text,
  admin_password text,
  target_username text,
  new_password text
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  clean_target text := lower(trim(target_username));
begin
  perform public.require_admin(admin_username, admin_password);

  if new_password is null or length(new_password) < 1 then
    raise exception '新密码不能为空';
  end if;
  if not exists (select 1 from public.app_users where username = clean_target) then
    raise exception '账号 % 不存在', clean_target;
  end if;

  update public.app_users
  set password_hash = crypt(new_password, gen_salt('bf'))
  where username = clean_target;
end;
$$;

revoke all on function public.set_app_password(text, text, text, text) from public;
grant execute on function public.set_app_password(text, text, text, text) to anon;

-- 8) 删除学生账号及其全部学习数据
create or replace function public.delete_app_user(
  admin_username text,
  admin_password text,
  target_username text
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  clean_target text := lower(trim(target_username));
begin
  perform public.require_admin(admin_username, admin_password);

  if not exists (select 1 from public.app_users where username = clean_target) then
    raise exception '账号 % 不存在', clean_target;
  end if;
  if exists (
    select 1 from public.app_users
    where username = clean_target and is_admin = true
  ) then
    raise exception '不能删除管理员账号';
  end if;

  delete from public.exercise_attempts where learner_id = clean_target;
  delete from public.exercise_study_cards where user_id = clean_target;
  delete from public.exercise_questions where user_id = clean_target;
  delete from public.exercise_sets where user_id = clean_target;
  delete from public.word_review_logs where learner_id = clean_target;
  delete from public.word_quiz_sessions where learner_id = clean_target;
  delete from public.learner_word_states where learner_id = clean_target;
  delete from public.word_import_jobs where user_id = clean_target;
  delete from public.words where user_id = clean_target;
  delete from public.word_books where user_id = clean_target;
  delete from public.knowledge_points where user_id = clean_target;
  delete from public.flowers where user_id = clean_target;
  delete from public.tasks where user_id = clean_target;
  delete from public.app_users where username = clean_target;
end;
$$;

revoke all on function public.delete_app_user(text, text, text) from public;
grant execute on function public.delete_app_user(text, text, text) to anon;

notify pgrst, 'reload schema';

commit;
