-- Apply after supabase_setup.sql and supabase_growth.sql.
-- Adds bounded daily reads and an atomic, retry-safe group transaction.
begin;
create schema if not exists study_word_private;
revoke all on schema study_word_private from public;
grant usage on schema study_word_private to anon;

create index if not exists words_active_user_order_idx
  on public.words (user_id, source_order, id) where active;
create index if not exists learner_word_review_cap_idx
  on public.learner_word_states (learner_id, last_review_at) where status = 'review';

create or replace function study_word_private.word_payload(w public.words)
returns jsonb language sql immutable security invoker set search_path = '' as $$
  select jsonb_build_object('id', w.id, 'book_id', w.book_id, 'spelling', w.spelling,
    'chinese', w.chinese, 'part_of_speech', w.part_of_speech, 'phonetic', w.phonetic,
    'audio_url', w.audio_url, 'source_order', w.source_order);
$$;

create or replace function study_word_private.daily_candidates(p_user text, p_token text, p_date text, p_ids text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  perform public.require_growth_session(p_user, p_token);
  if p_date is null or p_date !~ '^\d{4}-\d{2}-\d{2}$'
     or to_char(p_date::date, 'YYYY-MM-DD') <> p_date or coalesce(cardinality(p_ids), 0) > 110 then
    raise exception 'Invalid daily word request' using errcode = '22023';
  end if;
  with active_words as materialized (
    select w.* from public.words w join public.word_books b on b.id = w.book_id
    where w.user_id = p_user and b.user_id = p_user and w.active and b.active
  ), due as materialized (
    select w.id, w.source_order,
      least(s.next_review_date::date, (s.last_review_at at time zone 'Asia/Shanghai')::date + 999) as due_date,
      case when s.last_review_at is null or s.review_count = 0 then 0
        else least(100, floor(1000 * ln(1 + greatest(0, s.halflife_days)) / ln(31::double precision) + 0.5) / 10) end as familiarity,
      greatest(0.01, least(0.99, power(2::double precision,
        -greatest(0, coalesce(extract(epoch from (now() - s.last_review_at)) / 86400, 0)) /
        greatest(0.2, least(3650, case when s.halflife_days = 0 then 1 else s.halflife_days end))))) as recall
    from active_words w join public.learner_word_states s on s.word_id = w.id and s.learner_id = p_user
    where s.status = 'review' and s.next_review_date is not null
      and (s.next_review_date <= p_date or s.last_review_at < ((p_date::date - 998)::timestamp at time zone 'Asia/Shanghai'))
      and least(s.next_review_date::date, (s.last_review_at at time zone 'Asia/Shanghai')::date + 999) <= p_date::date
  ), reviews as materialized (
    select id, row_number() over (order by familiarity, recall, due_date, source_order, id) as rank
    from (select * from due order by familiarity, recall, due_date, source_order, id limit 55) limited
  ), new_words as materialized (
    select w.id, row_number() over (order by w.source_order, w.id) as rank
    from (select w.* from active_words w left join public.learner_word_states s
      on s.word_id = w.id and s.learner_id = p_user
      where s.word_id is null or s.status = 'new' order by w.source_order, w.id limit 55) w
  ), logs as materialized (
    select distinct l.word_id, l.mode, l.is_correct from public.word_review_logs l
    join active_words w on w.id = l.word_id
    where l.learner_id = p_user and l.review_date = p_date
  ), required as (
    select id from reviews union select id from new_words union select unnest(p_ids)
    union select jsonb_array_elements_text(coalesce(g.data #> array['days', p_date, 'wordPlan', 'ids'], '[]'::jsonb))
      from public.study_growth g where g.user_id = p_user
    union select word_id from logs
  )
  select jsonb_build_object(
    'words', coalesce((select jsonb_agg(study_word_private.word_payload(w) order by w.source_order, w.id)
      from active_words w where w.id in (select id from required)), '[]'::jsonb),
    'new_ids', coalesce((select jsonb_agg(id order by rank) from new_words), '[]'::jsonb),
    'review_ids', coalesce((select jsonb_agg(id order by rank) from reviews), '[]'::jsonb),
    'review_total', (select count(*) from due),
    'logs', coalesce((select jsonb_agg(to_jsonb(l)) from logs l), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

create or replace function study_word_private.session_payload(p_user text, p_session text, p_profile jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'mode', s.mode, 'date', s.session_date, 'status', s.status,
    'questions', coalesce((select jsonb_agg(jsonb_build_object(
      'id', q.id, 'sessionId', q.session_id, 'wordId', q.word_id, 'position', q.position,
      'options', q.options, 'correctIndex', q.correct_option, 'selectedIndex', q.selected_option,
      'isCorrect', q.is_correct, 'answeredAt', q.answered_at,
      'word', jsonb_build_object('id', w.id, 'bookId', w.book_id, 'spelling', w.spelling,
        'chinese', w.chinese, 'partOfSpeech', coalesce(w.part_of_speech, ''),
        'phonetic', coalesce(w.phonetic, ''), 'audioUrl', coalesce(w.audio_url, ''),
        'sourceOrder', w.source_order) || coalesce(p_profile #> array['wordExamples', w.id], '{}'::jsonb)
      ) order by q.position) from public.word_quiz_questions q join public.words w on w.id = q.word_id
      where q.session_id = s.id and w.user_id = p_user), '[]'::jsonb),
    'memoryStates', coalesce((select jsonb_object_agg(m.word_id, to_jsonb(m)) from public.learner_word_states m
      where m.learner_id = p_user and exists (select 1 from public.word_quiz_questions q
        where q.session_id = s.id and q.word_id = m.word_id)), '{}'::jsonb))
  from public.word_quiz_sessions s where s.id = p_session and s.learner_id = p_user;
$$;

create or replace function study_word_private.start_group(
  p_user text, p_token text, p_date text, p_group integer, p_ids text[], p_questions jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  profile public.study_growth%rowtype;
  day jsonb;
  plan jsonb;
  groups jsonb;
  expected text[];
  session_id text;
  q jsonb;
  choices jsonb;
  position_count integer;
begin
  perform public.require_growth_session(p_user, p_token);
  if p_date is null or p_date <> to_char((now() at time zone 'Asia/Shanghai') - interval '4 hours', 'YYYY-MM-DD')
     or p_group is null or p_group < 0 or p_group > 4 then
    raise exception 'Only today can be studied' using errcode = '22023';
  end if;
  -- Row lock and revision increment coordinate with save_study_growth_secure.
  select * into profile from public.study_growth where user_id = p_user for update;
  if not found then raise exception 'Daily plan missing' using errcode = '40001'; end if;
  day := profile.data #> array['days', p_date];
  plan := day->'wordPlan';
  select array_agg(id order by n) into expected from jsonb_array_elements_text(plan->'ids') with ordinality e(id, n)
    where n > p_group * 11 and n <= (p_group + 1) * 11;
  if expected is null or p_ids is distinct from expected then
    raise exception 'Daily plan changed; refresh before starting' using errcode = '40001';
  end if;
  session_id := plan #>> array['groups', p_group::text];
  if session_id is null then
    if p_questions is null or jsonb_typeof(p_questions) <> 'array'
       or jsonb_array_length(p_questions) < 1 or jsonb_array_length(p_questions) > 22 then
      raise exception 'Invalid questions' using errcode = '22023';
    end if;
    session_id := p_questions->0->>'session_id';
    if session_id is null or session_id !~ '^daily-[a-f0-9-]{36}$' then
      raise exception 'Invalid session identifier' using errcode = '22023';
    end if;
    choices := coalesce(day->'wordChoices', '{}'::jsonb);
    for q in select value from jsonb_array_elements(p_questions) loop
      if q->>'session_id' is distinct from session_id or not (q->>'word_id' = any(expected))
         or q->>'id' is null or (q->>'position') is null
         or jsonb_typeof(q->'options') is distinct from 'array'
         or jsonb_array_length(q->'options') < 1 or jsonb_array_length(q->'options') > 4
         or (q->>'correct_option') is null or (q->>'correct_option')::integer < 0
         or (q->>'correct_option')::integer >= jsonb_array_length(q->'options') then
        raise exception 'Invalid question payload' using errcode = '22023';
      end if;
      if not exists (select 1 from public.words w join public.word_books b on b.id = w.book_id
        where w.id = q->>'word_id' and w.user_id = p_user and b.user_id = p_user and w.active and b.active
          and lower(trim(q->'options'->>((q->>'correct_option')::integer))) = lower(trim(
            case when q->>'id' like 'cloze-%' then w.spelling else w.chinese end))) then
        raise exception 'Word missing, inactive or not owned by learner' using errcode = '22023';
      end if;
      if q->>'id' like 'cloze-%' then
        if q->'choice'->'options' is distinct from q->'options'
           or (q->'choice'->>'correctIndex') is distinct from (q->>'correct_option')
           or q->'choice'->>'promptType' is distinct from 'chinese_sentence_english_choice' then
          raise exception 'Invalid sentence choice' using errcode = '22023';
        end if;
        choices := choices || jsonb_build_object(q->>'id', q->'choice');
      end if;
    end loop;
    -- One recognition per word; accept the former two-probe client during rollout.
    if exists (select 1 from jsonb_array_elements(p_questions) e group by e->>'word_id'
      having not ((count(*) = 1 and count(*) filter (where e->>'id' like 'cloze-%') = 0)
        or (count(*) = 2 and count(*) filter (where e->>'id' like 'cloze-%') = 1))) then
      raise exception 'One recognition question is required for each word' using errcode = '22023';
    end if;
    select count(distinct (value->>'position')::integer) into position_count from jsonb_array_elements(p_questions);
    if position_count <> jsonb_array_length(p_questions) or exists (
      select 1 from jsonb_array_elements(p_questions) e
      where (e->>'position')::integer < 0 or (e->>'position')::integer >= position_count) then
      raise exception 'Invalid question positions' using errcode = '22023';
    end if;
    insert into public.word_quiz_sessions(id, learner_id, mode, session_date, status)
      values (session_id, p_user, 'review', p_date, 'open');
    insert into public.word_quiz_questions(id, session_id, word_id, position, options, correct_option)
      select e->>'id', session_id, e->>'word_id', (e->>'position')::integer, e->'options', (e->>'correct_option')::integer
      from jsonb_array_elements(p_questions) e;
    groups := coalesce(plan->'groups', '[]'::jsonb);
    while jsonb_array_length(groups) <= p_group loop groups := groups || 'null'::jsonb; end loop;
    groups := jsonb_set(groups, array[p_group::text], to_jsonb(session_id));
    plan := jsonb_set(plan, '{groups}', groups);
    day := day || jsonb_build_object('wordPlan', plan, 'wordChoices', choices);
    update public.study_growth set data = jsonb_set(data, array['days', p_date], day),
      revision = revision + 1, updated_at = now() where user_id = p_user returning * into profile;
  end if;
  return jsonb_build_object('session', study_word_private.session_payload(p_user, session_id, profile.data),
    'growth', jsonb_build_object('data', profile.data, 'revision', profile.revision));
end;
$$;

-- Public entry points use invoker privileges; privileged bodies stay private and
-- authenticate the existing password-version-bound session before any access.
create or replace function public.get_daily_word_candidates(p_user text, p_token text, p_date text, p_ids text[] default '{}')
returns jsonb language sql security invoker set search_path = '' as $$
  select study_word_private.daily_candidates(p_user, p_token, p_date, p_ids);
$$;
create or replace function public.start_daily_word_group(
  p_user text, p_token text, p_date text, p_group integer, p_ids text[], p_questions jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select study_word_private.start_group(p_user, p_token, p_date, p_group, p_ids, p_questions);
$$;
revoke all on all functions in schema study_word_private from public, anon, authenticated;
grant execute on function study_word_private.daily_candidates(text, text, text, text[]) to anon;
grant execute on function study_word_private.start_group(text, text, text, integer, text[], jsonb) to anon;
revoke all on function public.get_daily_word_candidates(text, text, text, text[]) from public, anon, authenticated;
revoke all on function public.start_daily_word_group(text, text, text, integer, text[], jsonb) from public, anon, authenticated;
grant execute on function public.get_daily_word_candidates(text, text, text, text[]) to anon;
grant execute on function public.start_daily_word_group(text, text, text, integer, text[], jsonb) to anon;
notify pgrst, 'reload schema';
commit;
