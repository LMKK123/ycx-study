-- Run once in Supabase SQL Editor after supabase_setup.sql,
-- supabase_exercises_full.sql, supabase_admin_migration.sql, and supabase_growth.sql.
begin;

create table if not exists public.study_profiles (
  username text primary key references public.app_users(username) on delete cascade,
  avatar text,
  constraint avatar_size check (avatar is null or (length(avatar) <= 120000 and avatar like 'data:image/%;base64,%'))
);
create table if not exists public.study_room_members (
  room_id text not null,
  username text not null references public.app_users(username) on delete cascade,
  primary key (room_id, username)
);
create table if not exists public.study_room_messages (
  id bigint generated always as identity primary key,
  room_id text not null,
  author text not null references public.app_users(username) on delete cascade,
  teacher boolean not null default false,
  body text not null check (length(trim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists study_room_messages_room_id_idx on public.study_room_messages(room_id, id desc);
create table if not exists public.study_room_reads (
  room_id text not null,
  username text not null references public.app_users(username) on delete cascade,
  last_id bigint not null default 0,
  primary key (room_id, username)
);
insert into public.study_room_members(room_id, username)
select 'classmates-1', username from public.app_users where username in ('ycx', 'ycj', 'lzh')
on conflict do nothing;
create or replace function public.join_initial_study_room()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.username in ('ycx', 'ycj', 'lzh') then
    insert into public.study_room_members(room_id, username) values ('classmates-1', new.username) on conflict do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists join_initial_study_room on public.app_users;
create trigger join_initial_study_room after insert on public.app_users for each row execute function public.join_initial_study_room();

alter table public.study_profiles enable row level security;
alter table public.study_room_members enable row level security;
alter table public.study_room_messages enable row level security;
alter table public.study_room_reads enable row level security;
revoke all on public.study_profiles, public.study_room_members, public.study_room_messages, public.study_room_reads from anon, authenticated;

create or replace function public.study_room_for(p_user text)
returns text language sql stable security definer set search_path = public as $$
  select room_id from public.study_room_members where username = p_user order by room_id limit 1
$$;

create or replace function public.study_checkin_streak(p_user text, p_day text)
returns integer language plpgsql stable security definer set search_path = public as $$
declare target_day date := p_day::date; days date[]; streak integer := 0; d date;
begin
  select array_agg(activity_day order by activity_day desc) into days from (
    select distinct review_date::date as activity_day from public.word_review_logs where learner_id = p_user and review_date <= p_day
    union select distinct attempt_date::date from public.exercise_attempts where learner_id = p_user and attempt_date <= p_day
    union select distinct date::date from public.tasks where user_id = p_user and completed and date <= p_day
  ) x;
  if days is null then return 0; end if;
  if days[1] < target_day - 1 then return 0; end if;
  target_day := days[1];
  foreach d in array days loop
    exit when d <> target_day;
    streak := streak + 1;
    target_day := target_day - 1;
  end loop;
  return streak;
end;
$$;

create or replace function public.get_study_room(p_user text, p_token text, p_day text, p_target text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  room text;
  result jsonb;
  viewer text;
begin
  perform public.require_growth_session(p_user, p_token);
  if p_day !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Invalid study date'; end if;
  viewer := coalesce(p_target, p_user);
  if viewer <> p_user and not exists (select 1 from public.app_users where username = p_user and is_admin) then raise exception 'Access denied' using errcode = '28000'; end if;
  room := public.study_room_for(viewer);
  if room is null then return jsonb_build_object('members', '[]'::jsonb, 'messages', '[]'::jsonb, 'unread', 0, 'teacher_unread', false); end if;
  select jsonb_build_object(
    'members', coalesce((select jsonb_agg(jsonb_build_object(
      'username', m.username, 'avatar', p.avatar,
      'words_today', (select count(distinct word_id) from public.word_review_logs where learner_id = m.username and review_date = p_day),
      'words_total', (select count(distinct word_id) from public.word_review_logs where learner_id = m.username),
      'exercises_today', (select count(distinct question_id) from public.exercise_attempts where learner_id = m.username and attempt_date = p_day),
      'word_target', jsonb_array_length(coalesce(g.data #> array['days', p_day, 'wordPlan', 'ids'], '[]'::jsonb)),
      'word_completed', (select count(*) from jsonb_array_elements_text(coalesce(g.data #> array['days', p_day, 'wordPlan', 'ids'], '[]'::jsonb)) plan(id)
        where exists (select 1 from public.word_review_logs log where log.learner_id = m.username and log.review_date = p_day and log.word_id::text = plan.id)),
      'exercise_target', jsonb_array_length(coalesce(g.data #> array['days', p_day, 'exercisePlan', 'ids'], '[]'::jsonb)),
      'exercise_completed', (select count(*) from jsonb_array_elements_text(coalesce(g.data #> array['days', p_day, 'exercisePlan', 'ids'], '[]'::jsonb)) plan(id)
        where exists (select 1 from public.exercise_attempts attempt where attempt.learner_id = m.username and attempt.attempt_date = p_day and attempt.mode = 'practice' and attempt.question_id::text = plan.id)),
      'checkin_days', public.study_checkin_streak(m.username, p_day),
      'tasks_total', (select count(*) from public.tasks where user_id = m.username and date = p_day),
      'tasks_done', (select count(*) from public.tasks where user_id = m.username and date = p_day and completed)
    ) order by m.username) from public.study_room_members m
      left join public.study_profiles p on p.username = m.username
      left join public.study_growth g on g.user_id = m.username
      where m.room_id = room), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(to_jsonb(msg) order by msg.id) from (
      select id, author, teacher, body, created_at from public.study_room_messages
      where room_id = room order by id desc limit 100
    ) msg), '[]'::jsonb),
    'unread', (select count(*) from public.study_room_messages x where x.room_id = room and x.author <> viewer and x.id > coalesce((select last_id from public.study_room_reads where room_id = room and username = viewer), 0)),
    'teacher_unread', exists(select 1 from public.study_room_messages x where x.room_id = room and x.author <> viewer and x.teacher and x.id > coalesce((select last_id from public.study_room_reads where room_id = room and username = viewer), 0))
  ) into result;
  return result;
end;
$$;

create or replace function public.set_study_avatar(p_user text, p_token text, p_avatar text, p_target text default null)
returns void language plpgsql security definer set search_path = public as $$
declare target_user text := coalesce(p_target, p_user);
begin
  perform public.require_growth_session(p_user, p_token);
  if target_user <> p_user and not exists (select 1 from public.app_users where username = p_user and is_admin) then raise exception 'Access denied' using errcode = '28000'; end if;
  if p_avatar is not null and (length(p_avatar) > 120000 or p_avatar !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$') then
    raise exception 'Invalid avatar';
  end if;
  insert into public.study_profiles(username, avatar) values (target_user, p_avatar)
  on conflict (username) do update set avatar = excluded.avatar;
end;
$$;

create or replace function public.get_study_avatar(p_user text, p_token text, p_target text default null)
returns text language plpgsql security definer set search_path = public as $$
declare target_user text := coalesce(p_target, p_user);
begin
  perform public.require_growth_session(p_user, p_token);
  if target_user <> p_user and not exists (select 1 from public.app_users where username = p_user and is_admin) then raise exception 'Access denied' using errcode = '28000'; end if;
  return (select avatar from public.study_profiles where username = target_user);
end;
$$;

create or replace function public.post_study_message(p_user text, p_token text, p_body text, p_teacher boolean default false, p_password text default null, p_target text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare room text; new_id bigint;
begin
  perform public.require_growth_session(p_user, p_token);
  if p_target is not null and p_target <> p_user then
    if not exists (select 1 from public.app_users where username = p_user and is_admin) then raise exception 'Access denied' using errcode = '28000'; end if;
    room := public.study_room_for(p_target);
  else room := public.study_room_for(p_user);
  end if;
  if room is null then raise exception 'No study room'; end if;
  if p_body is null or length(trim(p_body)) not between 1 and 500 then raise exception 'Message must be 1–500 characters'; end if;
  if p_teacher and (p_password is null or (case when p_target is not null and p_target <> p_user then not public.check_admin(p_user, p_password) else not public.verify_login(p_user, p_password) end)) then
    raise exception 'Teacher identity verification failed' using errcode = '28000';
  end if;
  insert into public.study_room_messages(room_id, author, teacher, body)
  values (room, p_user, p_teacher, trim(p_body)) returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.read_study_room(p_user text, p_token text, p_last_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare room text;
begin
  perform public.require_growth_session(p_user, p_token);
  room := public.study_room_for(p_user);
  if room is null then return; end if;
  insert into public.study_room_reads(room_id, username, last_id)
  values (room, p_user, least(greatest(coalesce(p_last_id, 0), 0), coalesce((select max(id) from public.study_room_messages where room_id = room), 0)))
  on conflict (room_id, username) do update set last_id = greatest(public.study_room_reads.last_id, excluded.last_id);
end;
$$;

revoke all on function public.join_initial_study_room(), public.study_room_for(text), public.study_checkin_streak(text,text), public.get_study_room(text,text,text,text), public.set_study_avatar(text,text,text,text), public.get_study_avatar(text,text,text), public.post_study_message(text,text,text,boolean,text,text), public.read_study_room(text,text,bigint) from public, anon, authenticated;
grant execute on function public.get_study_room(text,text,text,text), public.set_study_avatar(text,text,text,text), public.get_study_avatar(text,text,text), public.post_study_message(text,text,text,boolean,text,text), public.read_study_room(text,text,bigint) to anon;
notify pgrst, 'reload schema';
commit;
