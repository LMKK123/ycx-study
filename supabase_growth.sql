-- Collection storage. Creates no learner profiles and imports no local data.
begin;
create table if not exists public.study_growth (
  user_id text primary key references public.app_users(username) on delete cascade,
  revision integer not null default 1,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.study_growth enable row level security;
drop policy if exists "read_study_growth" on public.study_growth;
revoke all on public.study_growth from anon, authenticated;
create table if not exists public.study_growth_sessions (
  token_hash text primary key,
  username text not null references public.app_users(username) on delete cascade,
  password_version text not null,
  expires_at timestamptz not null
);
alter table public.study_growth_sessions enable row level security;
revoke all on public.study_growth_sessions from anon, authenticated;
create or replace function public.create_growth_session(candidate_username text, candidate_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  account text := lower(trim(candidate_username));
  secret text;
  expiry timestamptz := now() + interval '90 days';
begin
  if not public.verify_login(account, candidate_password) then
    raise exception 'Invalid login' using errcode = '28000';
  end if;
  secret := encode(gen_random_bytes(32), 'hex');
  insert into public.study_growth_sessions(token_hash, username, password_version, expires_at)
    select encode(digest(secret, 'sha256'), 'hex'), username, password_hash, expiry
    from public.app_users where username = account;
  return jsonb_build_object('token', secret, 'expires_at', expiry);
end;
$$;
create or replace function public.require_growth_session(p_user text, p_token text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_user is null or p_token is null or not exists (
    select 1 from public.study_growth_sessions s
    join public.app_users u on u.username = s.username and u.password_hash = s.password_version
    where s.token_hash = encode(digest(p_token, 'sha256'), 'hex')
      and s.expires_at > now() and u.username = p_user
  ) then
    raise exception 'Please sign in again' using errcode = '28000';
  end if;
end;
$$;
create or replace function public.get_study_growth(p_user text, p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.require_growth_session(p_user, p_token);
  return (select jsonb_build_object('data', data, 'revision', revision) from public.study_growth where user_id = p_user);
end;
$$;
create or replace function public.save_study_growth_secure(p_user text, p_token text, p_revision integer, p_data jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare affected integer;
begin
  perform public.require_growth_session(p_user, p_token);
  if p_user !~ '^[a-z0-9_-]{1,32}$' or p_data is null or jsonb_typeof(p_data) <> 'object' or p_revision is null or p_revision < 0 then
    raise exception 'Invalid study profile';
  end if;
  if p_revision = 0 then
    insert into public.study_growth(user_id, revision, data)
    values (p_user, 1, p_data) on conflict do nothing;
  else
    update public.study_growth set data = p_data, revision = revision + 1, updated_at = now()
    where user_id = p_user and revision = p_revision;
  end if;
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;
do $$ begin
  if to_regprocedure('public.save_study_growth(text,integer,jsonb)') is not null then
    execute 'revoke all on function public.save_study_growth(text,integer,jsonb) from public, anon, authenticated';
  end if;
end $$;
revoke all on function public.require_growth_session(text, text) from public, anon, authenticated;
revoke all on function public.create_growth_session(text, text) from public, anon, authenticated;
revoke all on function public.get_study_growth(text, text) from public, anon, authenticated;
revoke all on function public.save_study_growth_secure(text, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.create_growth_session(text, text) to anon;
grant execute on function public.get_study_growth(text, text) to anon;
grant execute on function public.save_study_growth_secure(text, text, integer, jsonb) to anon;
notify pgrst, 'reload schema';
commit;
