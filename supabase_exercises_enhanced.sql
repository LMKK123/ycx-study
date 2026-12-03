-- ============================================================
-- 习题错题增强 - 增加错题统计与智能推荐功能
-- 在 Supabase SQL Editor 中运行一次。所有语句均可重复执行。
-- ============================================================

-- 为题目表添加错题统计相关字段
ALTER TABLE public.exercise_questions 
ADD COLUMN IF NOT EXISTS mistake_count int not null default 0,
ADD COLUMN IF NOT EXISTS correct_count int not null default 0,
ADD COLUMN IF NOT EXISTS last_mistake_date text,
ADD COLUMN IF NOT EXISTS enable_auto_review boolean not null default true;

-- 创建每日习题记录表（用于查看前一天答题情况）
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

-- 创建每日复习计划表（自动安排错题复习）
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

-- 创建索引提高查询性能
create index if not exists exercise_daily_records_date_idx
  on public.exercise_daily_records (learner_id, attempt_date, answered_at);
create index if not exists exercise_daily_records_question_idx
  on public.exercise_daily_records (question_id);
create index if not exists exercise_daily_reviews_date_idx
  on public.exercise_daily_reviews (learner_id, review_date, completed);

-- 触发器：更新题目统计表时的辅助函数（可在后台定时任务中调用）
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

-- 权限设置
alter table public.exercise_daily_records enable row level security;
alter table public.exercise_daily_reviews enable row level security;

drop policy if exists "anon_all_exercise_daily_records" on public.exercise_daily_records;
create policy "anon_all_exercise_daily_records" on public.exercise_daily_records
  for all to anon using (true) with check (true);

drop policy if exists "anon_all_exercise_daily_reviews" on public.exercise_daily_reviews;
create policy "anon_all_exercise_daily_reviews" on public.exercise_daily_reviews
  for all to anon using (true) with check (true);

-- DDL 执行后立即刷新 Supabase REST schema cache。
notify pgrst, 'reload schema';
