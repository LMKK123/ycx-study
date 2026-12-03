-- ============================================================
-- 习题练习 / 错题集模块
-- 在 Supabase SQL Editor 中运行一次。所有语句均可重复执行。
-- ============================================================

create table if not exists public.exercise_sets (
  id           text primary key,
  user_id      text not null default 'ycx',
  name         text not null,
  description  text,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  constraint exercise_sets_user_name_unique unique (user_id, name)
);

create table if not exists public.exercise_questions (
  id              text primary key,
  user_id         text not null default 'ycx',
  set_id          text not null references public.exercise_sets(id) on delete cascade,
  question_type   text not null default 'choice' check (question_type in ('choice', 'fill')),
  stem            text not null,
  options         jsonb not null,
  correct_option  int check (correct_option between 0 and 4),
  text_answer     text,
  explanation     text,
  source_order    int not null default 0,
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  constraint exercise_question_set_stem_unique unique (set_id, stem)
);

-- 兼容旧版题库：选择题保留 correct_option，填空题使用 text_answer。
alter table public.exercise_questions alter column correct_option drop not null;
alter table public.exercise_questions add column if not exists question_type text not null default 'choice';
alter table public.exercise_questions add column if not exists text_answer text;

-- 图片预学卡与题目共用 source_order 排序；target_question_id 指向它后面要检测的题。
create table if not exists public.exercise_study_cards (
  id                  text primary key,
  user_id             text not null default 'ycx',
  set_id              text not null references public.exercise_sets(id) on delete cascade,
  image_url           text,
  word_pairs          jsonb not null default '[]'::jsonb,
  caption             text,
  target_question_id  text references public.exercise_questions(id) on delete set null,
  source_order        int not null default 0,
  active              boolean not null default true,
  created_at          timestamptz not null default now()
);

-- 兼容已经运行过旧版脚本的数据库：图片改为可选，并增加最多 5 组单词变化。
alter table public.exercise_study_cards alter column image_url drop not null;
alter table public.exercise_study_cards add column if not exists word_pairs jsonb not null default '[]'::jsonb;

create table if not exists public.exercise_attempts (
  id               text primary key,
  learner_id       text not null default 'ycx',
  question_id      text not null references public.exercise_questions(id) on delete cascade,
  set_id           text not null references public.exercise_sets(id) on delete cascade,
  mode             text not null default 'practice' check (mode in ('practice', 'mistakes')),
  attempt_date     text not null,
  selected_option  int check (selected_option between 0 and 4),
  text_answer      text,
  is_correct       boolean not null,
  answered_at      timestamptz not null default now()
);

alter table public.exercise_attempts alter column selected_option drop not null;
alter table public.exercise_attempts add column if not exists text_answer text;

create index if not exists exercise_sets_user_idx
  on public.exercise_sets (user_id, active, created_at);
create index if not exists exercise_questions_set_idx
  on public.exercise_questions (user_id, set_id, active, source_order);
create index if not exists exercise_study_cards_set_idx
  on public.exercise_study_cards (user_id, set_id, active, source_order);
create index if not exists exercise_attempts_question_idx
  on public.exercise_attempts (learner_id, question_id, answered_at);
create index if not exists exercise_attempts_day_idx
  on public.exercise_attempts (learner_id, attempt_date, answered_at);

alter table public.exercise_sets enable row level security;
alter table public.exercise_questions enable row level security;
alter table public.exercise_study_cards enable row level security;
alter table public.exercise_attempts enable row level security;

drop policy if exists "anon_all_exercise_sets" on public.exercise_sets;
create policy "anon_all_exercise_sets" on public.exercise_sets
  for all to anon using (true) with check (true);
drop policy if exists "anon_all_exercise_questions" on public.exercise_questions;
create policy "anon_all_exercise_questions" on public.exercise_questions
  for all to anon using (true) with check (true);
drop policy if exists "anon_all_exercise_study_cards" on public.exercise_study_cards;
create policy "anon_all_exercise_study_cards" on public.exercise_study_cards
  for all to anon using (true) with check (true);
drop policy if exists "anon_all_exercise_attempts" on public.exercise_attempts;
create policy "anon_all_exercise_attempts" on public.exercise_attempts
  for all to anon using (true) with check (true);

-- DDL 执行后立即刷新 Supabase REST schema cache。
notify pgrst, 'reload schema';
