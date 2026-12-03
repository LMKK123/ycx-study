-- ============================================================
-- 习题模块增量升级：预学单词 + 填空题
-- 适用于已经运行过旧版 supabase_exercises.sql 的数据库。
-- 不会删除习题、预学卡或作答记录。
-- ============================================================

begin;

-- 预学卡：图片改为可选，并允许保存最多 5 组单词变化。
alter table public.exercise_study_cards
  alter column image_url drop not null;
alter table public.exercise_study_cards
  add column if not exists word_pairs jsonb not null default '[]'::jsonb;

-- 题目：增加填空题类型和文字标准答案。
alter table public.exercise_questions
  alter column correct_option drop not null;
alter table public.exercise_questions
  add column if not exists question_type text not null default 'choice';
alter table public.exercise_questions
  add column if not exists text_answer text;

-- 作答记录：填空题保存孩子实际填写的文字。
alter table public.exercise_attempts
  alter column selected_option drop not null;
alter table public.exercise_attempts
  add column if not exists text_answer text;

commit;

-- 让 Supabase REST API 立即重新读取数据库结构。
notify pgrst, 'reload schema';

-- 运行后应返回 word_pairs、question_type 和两个 text_answer 字段。
select table_name, column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and (
    (table_name = 'exercise_study_cards' and column_name = 'word_pairs')
    or (table_name = 'exercise_questions' and column_name in ('question_type', 'text_answer'))
    or (table_name = 'exercise_attempts' and column_name = 'text_answer')
  )
order by table_name, column_name;

