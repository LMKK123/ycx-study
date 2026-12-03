-- ============================================================
-- 习题练习 / 错题集模块 - 完整版 (含增强功能)
-- 直接在 Supabase SQL Editor 中运行一次即可
-- 包含基础表结构和错题增强功能
-- ============================================================

/* ========================================
   第一部分：基础表结构
   ======================================== */

-- 习题集表
create table if not exists public.exercise_sets (
  id           text primary key,
  user_id      text not null default 'ycx',
  name         text not null,
  description  text,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  constraint exercise_sets_user_name_unique unique (user_id, name)
);

-- 习题题目表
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

-- 兼容旧版题库
alter table public.exercise_questions alter column correct_option drop not null;
alter table public.exercise_questions add column if not exists question_type text not null default 'choice';
alter table public.exercise_questions add column if not exists text_answer text;

-- 图片预学卡表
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

-- 兼容已经运行过旧版脚本
alter table public.exercise_study_cards alter column image_url drop not null;
alter table public.exercise_study_cards add column if not exists word_pairs jsonb not null default '[]'::jsonb;

-- 答题记录表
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

/* ========================================
   第二部分：错题增强功能
   ======================================== */

-- 为题目表添加错题统计相关字段
ALTER TABLE public.exercise_questions 
ADD COLUMN IF NOT EXISTS mistake_count int not null default 0,
ADD COLUMN IF NOT EXISTS correct_count int not null default 0,
ADD COLUMN IF NOT EXISTS last_mistake_date text,
ADD COLUMN IF NOT EXISTS enable_auto_review boolean not null default true;

-- 每日答题记录表（用于查看前一天答题情况）
create table if not exists public.exercise_daily_records (
  id               text primary key,
  learner_id       text not null default 'ycx',
  attempt_date     text not null,
  question_id      text not null references public.exercise_questions(id) on delete cascade,
  set_id           text not null references public.exercise_sets(id) on delete cascade,
  is_correct       boolean not null,
  mode             text not null default 'practice' check (mode in ('practice', 'mistakes')),
  selected_option  int check (selected_option between 0 and 4),
  text_answer      text,
  answered_at      timestamptz not null default now()
);

-- 每日复习计划表（自动安排错题复习）
create table if not exists public.exercise_daily_reviews (
  id               text primary key,
  learner_id       text not null default 'ycx',
  review_date      text not null,
  question_id      text not null references public.exercise_questions(id) on delete cascade,
  reason           text not null check (reason in ('scheduled', 'teacher_selected', 'manual')),
  created_at       timestamptz not null default now(),
  completed        boolean not null default false,
  constraint exercise_daily_review_learner_date_unique unique (learner_id, review_date, question_id)
);

/* ========================================
   第三部分：索引创建
   ======================================== */

-- 基础索引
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

-- 增强功能索引
create index if not exists exercise_daily_records_date_idx
  on public.exercise_daily_records (learner_id, attempt_date, answered_at);
create index if not exists exercise_daily_records_question_idx
  on public.exercise_daily_records (question_id);
create index if not exists exercise_daily_reviews_date_idx
  on public.exercise_daily_reviews (learner_id, review_date, completed);

/* ========================================
   第四部分：触发器和函数
   ======================================== */

-- 创建更新题目统计的函数
CREATE OR REPLACE FUNCTION update_question_stats()
RETURNS TRIGGER AS $$
BEGIN
  -- 答对时增加正确计数
  IF NEW.is_correct = true THEN
    UPDATE exercise_questions 
    SET correct_count = COALESCE(correct_count, 0) + 1
    WHERE id = NEW.question_id;
  ELSE
    -- 答错时增加错误计数并记录最后错题日期
    UPDATE exercise_questions 
    SET mistake_count = COALESCE(mistake_count, 0) + 1,
        last_mistake_date = NEW.attempt_date
    WHERE id = NEW.question_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 创建触发器自动维护统计数据
DROP TRIGGER IF EXISTS track_question_stats ON public.exercise_attempts;
CREATE TRIGGER track_question_stats
  AFTER INSERT ON public.exercise_attempts
  FOR EACH ROW EXECUTE FUNCTION update_question_stats();

/* ========================================
   第五部分：权限设置
   ======================================== */

alter table public.exercise_sets enable row level security;
alter table public.exercise_questions enable row level security;
alter table public.exercise_study_cards enable row level security;
alter table public.exercise_attempts enable row level security;
alter table public.exercise_daily_records enable row level security;
alter table public.exercise_daily_reviews enable row level security;

-- 基础表策略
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

-- 增强功能表策略
drop policy if exists "anon_all_exercise_daily_records" on public.exercise_daily_records;
create policy "anon_all_exercise_daily_records" on public.exercise_daily_records
  for all to anon using (true) with check (true);

drop policy if exists "anon_all_exercise_daily_reviews" on public.exercise_daily_reviews;
create policy "anon_all_exercise_daily_reviews" on public.exercise_daily_reviews
  for all to anon using (true) with check (true);

/* ========================================
   第六部分：刷新缓存
   ======================================== */

-- DDL 执行后立即刷新 Supabase REST schema cache
notify pgrst, 'reload schema';
