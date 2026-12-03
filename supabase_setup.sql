-- ============================================================
-- 学习小助手 · Supabase 初始化脚本
-- 在 Supabase 控制台 -> SQL Editor 里粘贴运行一次即可。
-- ============================================================

-- 1) 任务表
create table if not exists public.tasks (
  id              text primary key,
  user_id         text not null default 'ycx', -- 数据所属账号
  date            text not null,           -- YYYY-MM-DD
  title           text not null,
  note            text default '',
  completed       boolean default false,
  media_url       text,                     -- 【旧字段】首个媒体，兼容历史数据
  media_type      text,                     -- 【旧字段】'image' | 'video'
  media           jsonb,                    -- 多媒体列表 [{url, type}, ...]
  memory_enabled  boolean default false,    -- 是否开启记忆曲线
  is_review       boolean default false,    -- 是否为复习任务
  memory_group_id text,                      -- 同一记忆曲线组共享的 id
  memory_day      int default 1,            -- 记忆曲线的第几天(1/2/4/7/15)
  kp_id           text,                      -- 关联的知识点 id（知识点复习任务）
  created_at      timestamptz default now()
);

-- 【已有表升级】如果 tasks 表已存在，单独运行一次：
alter table public.tasks add column if not exists kp_id text;
alter table public.tasks add column if not exists media jsonb;
alter table public.tasks add column if not exists user_id text not null default 'ycx';

create index if not exists tasks_user_date_idx on public.tasks (user_id, date);
create index if not exists tasks_group_idx on public.tasks (memory_group_id);
create index if not exists tasks_kp_idx on public.tasks (kp_id);

-- 2) 开启 RLS 并允许匿名(publishable key)读写（单用户个人应用）
alter table public.tasks enable row level security;

drop policy if exists "anon_all_tasks" on public.tasks;
create policy "anon_all_tasks" on public.tasks
  for all to anon
  using (true) with check (true);

-- 3) 媒体存储桶（公开读取，用于图片/视频）
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

-- 4) 存储对象的匿名读写策略
drop policy if exists "anon_media_all" on storage.objects;
create policy "anon_media_all" on storage.objects
  for all to anon
  using (bucket_id = 'media') with check (bucket_id = 'media');

-- ============================================================
-- 小红花模块
-- ============================================================

-- 5) 小红花表（每天最多一朵，存在记录即表示当天获得小红花）
create table if not exists public.flowers (
  user_id   text not null default 'ycx', -- 数据所属账号
  date       text not null,              -- YYYY-MM-DD
  created_at timestamptz default now(),
  primary key (user_id, date)
);

-- 【已有表升级】把原来的单账号日期主键改为“账号 + 日期”。
alter table public.flowers add column if not exists user_id text not null default 'ycx';
alter table public.flowers drop constraint if exists flowers_pkey;
alter table public.flowers add primary key (user_id, date);

alter table public.flowers enable row level security;
drop policy if exists "anon_all_flowers" on public.flowers;
create policy "anon_all_flowers" on public.flowers
  for all to anon
  using (true) with check (true);

-- 【可选】如果之前建过背单词模块的表，可单独运行一次下面两句清理：
-- drop table if exists public.word_exam;
-- drop table if exists public.words;

-- ============================================================
-- 知识点打卡模块
-- ============================================================

-- 6.5) 知识点表（复习进度直接存在本表，不再依赖 tasks 表）
create table if not exists public.knowledge_points (
  id           text primary key,
  user_id      text not null default 'ycx', -- 数据所属账号
  title        text not null,
  first_day    int not null default 1,     -- 第一次复习间隔（1/2/4/7/15/30/60）
  reviews      int not null default 0,     -- 已完成的复习次数
  start_date   text,                       -- 起算日 YYYY-MM-DD（第1天从这天算）
  media        jsonb,                      -- 知识点附图 [{url, type}, ...]
  details      jsonb,                      -- 每次复习的详情 { "1": {text, media}, ... }（键为曲线天数）
  created_at   timestamptz default now()
);

-- 【已有表升级】如果 knowledge_points 表已存在，单独运行一次：
alter table public.knowledge_points add column if not exists first_day int not null default 1;
alter table public.knowledge_points add column if not exists reviews int not null default 0;
alter table public.knowledge_points add column if not exists start_date text;
alter table public.knowledge_points add column if not exists media jsonb;
alter table public.knowledge_points add column if not exists details jsonb;
alter table public.knowledge_points add column if not exists user_id text not null default 'ycx';

create index if not exists knowledge_points_user_idx
  on public.knowledge_points (user_id, created_at desc);

alter table public.knowledge_points enable row level security;
drop policy if exists "anon_all_knowledge_points" on public.knowledge_points;
create policy "anon_all_knowledge_points" on public.knowledge_points
  for all to anon
  using (true) with check (true);

-- ============================================================
-- 单词学习 / 自适应复习模块
-- ============================================================

-- 7) 单词本
create table if not exists public.word_books (
  id               text primary key,
  user_id          text not null default 'ycx',
  name             text not null,
  daily_new_limit  int not null default 10 check (daily_new_limit between 1 and 100),
  active           boolean not null default true,
  created_at       timestamptz not null default now()
);

-- 8) 单词内容。第一版一个单词直接归属一个单词本，便于家长管理。
create table if not exists public.words (
  id                   text primary key,
  user_id              text not null default 'ycx',
  book_id              text not null references public.word_books(id) on delete cascade,
  spelling             text not null,
  normalized_spelling  text not null,
  chinese              text not null,
  part_of_speech       text,
  phonetic             text,
  audio_url            text,
  tags                 text,
  active               boolean not null default true,
  source_order         int not null default 0,
  created_at           timestamptz not null default now(),
  constraint words_book_spelling_meaning_unique unique (book_id, normalized_spelling, chinese)
);

create index if not exists words_user_book_idx on public.words (user_id, book_id, source_order);
create index if not exists words_normalized_idx on public.words (normalized_spelling);

-- 9) 每个孩子、每个单词各自保存一份 SSP/DHP 记忆状态。
create table if not exists public.learner_word_states (
  learner_id        text not null default 'ycx',
  word_id           text not null references public.words(id) on delete cascade,
  status            text not null default 'new' check (status in ('new', 'review', 'paused', 'mastered')),
  difficulty        double precision not null default 5 check (difficulty between 1 and 18),
  halflife_days     double precision not null default 0,
  last_review_at    timestamptz,
  next_review_date  text,
  review_count      int not null default 0,
  lapse_count       int not null default 0,
  first_learned_at  timestamptz,
  algorithm_version text,
  updated_at        timestamptz not null default now(),
  primary key (learner_id, word_id)
);

create index if not exists learner_word_due_idx
  on public.learner_word_states (learner_id, status, next_review_date);

-- 10) 一次学习或复习会话；未答完时刷新页面仍会回到同一套题。
create table if not exists public.word_quiz_sessions (
  id            text primary key,
  learner_id    text not null default 'ycx',
  mode          text not null check (mode in ('learn', 'review')),
  session_date  text not null,
  status        text not null default 'open' check (status in ('open', 'completed', 'abandoned')),
  created_at    timestamptz not null default now(),
  completed_at  timestamptz
);

create index if not exists word_quiz_session_open_idx
  on public.word_quiz_sessions (learner_id, mode, session_date, status);

-- 11) 每道题在创建会话时就固定选项，避免刷新后换题。
create table if not exists public.word_quiz_questions (
  id               text primary key,
  session_id       text not null references public.word_quiz_sessions(id) on delete cascade,
  word_id          text not null references public.words(id) on delete cascade,
  position         int not null,
  options          jsonb not null,
  correct_option   int not null check (correct_option between 0 and 4),
  selected_option  int check (selected_option between 0 and 4),
  is_correct       boolean,
  answered_at      timestamptz,
  created_at       timestamptz not null default now(),
  constraint word_question_position_unique unique (session_id, position)
);

create index if not exists word_questions_session_idx
  on public.word_quiz_questions (session_id, position);

-- 12) 正式作答日志；保存算法更新前后状态，方便家长统计和问题排查。
create table if not exists public.word_review_logs (
  id                 text primary key,
  question_id        text unique references public.word_quiz_questions(id) on delete set null,
  session_id         text references public.word_quiz_sessions(id) on delete set null,
  learner_id         text not null default 'ycx',
  word_id            text not null references public.words(id) on delete cascade,
  mode               text not null check (mode in ('learn', 'review')),
  review_date        text not null,
  options            jsonb not null,
  correct_option     int not null,
  selected_option    int not null,
  is_correct         boolean not null,
  state_before       jsonb,
  state_after        jsonb,
  algorithm_version  text,
  answered_at        timestamptz not null default now()
);

create index if not exists word_review_logs_day_idx
  on public.word_review_logs (learner_id, review_date, mode);
create index if not exists word_review_logs_word_idx
  on public.word_review_logs (learner_id, word_id, answered_at desc);

-- 13) 导入记录
create table if not exists public.word_import_jobs (
  id              text primary key,
  user_id         text not null default 'ycx',
  book_id         text references public.word_books(id) on delete set null,
  file_name       text,
  total_count     int not null default 0,
  success_count   int not null default 0,
  skipped_count   int not null default 0,
  status          text not null default 'processing' check (status in ('processing', 'completed', 'failed')),
  error_detail    text,
  created_at      timestamptz not null default now(),
  completed_at    timestamptz
);

-- 【已有单词表升级】现有内容和学习记录归到原账号 ycx。
alter table public.word_books add column if not exists user_id text not null default 'ycx';
alter table public.words add column if not exists user_id text not null default 'ycx';
alter table public.word_import_jobs add column if not exists user_id text not null default 'ycx';
alter table public.learner_word_states alter column learner_id set default 'ycx';
alter table public.word_quiz_sessions alter column learner_id set default 'ycx';
alter table public.word_review_logs alter column learner_id set default 'ycx';
update public.learner_word_states set learner_id = 'ycx' where learner_id = 'default';
update public.word_quiz_sessions set learner_id = 'ycx' where learner_id = 'default';
update public.word_review_logs set learner_id = 'ycx' where learner_id = 'default';

create index if not exists word_books_user_idx
  on public.word_books (user_id, created_at desc);
create index if not exists word_import_jobs_user_idx
  on public.word_import_jobs (user_id, created_at desc);

-- 当前项目按登录账号隔离应用数据，客户端只查询当前账号的数据。
alter table public.word_books enable row level security;
alter table public.words enable row level security;
alter table public.learner_word_states enable row level security;
alter table public.word_quiz_sessions enable row level security;
alter table public.word_quiz_questions enable row level security;
alter table public.word_review_logs enable row level security;
alter table public.word_import_jobs enable row level security;

drop policy if exists "anon_all_word_books" on public.word_books;
create policy "anon_all_word_books" on public.word_books for all to anon using (true) with check (true);
drop policy if exists "anon_all_words" on public.words;
create policy "anon_all_words" on public.words for all to anon using (true) with check (true);
drop policy if exists "anon_all_learner_word_states" on public.learner_word_states;
create policy "anon_all_learner_word_states" on public.learner_word_states for all to anon using (true) with check (true);
drop policy if exists "anon_all_word_quiz_sessions" on public.word_quiz_sessions;
create policy "anon_all_word_quiz_sessions" on public.word_quiz_sessions for all to anon using (true) with check (true);
drop policy if exists "anon_all_word_quiz_questions" on public.word_quiz_questions;
create policy "anon_all_word_quiz_questions" on public.word_quiz_questions for all to anon using (true) with check (true);
drop policy if exists "anon_all_word_review_logs" on public.word_review_logs;
create policy "anon_all_word_review_logs" on public.word_review_logs for all to anon using (true) with check (true);
drop policy if exists "anon_all_word_import_jobs" on public.word_import_jobs;
create policy "anon_all_word_import_jobs" on public.word_import_jobs for all to anon using (true) with check (true);

-- ============================================================
-- 多用户登录（后端校验）
-- 密码以哈希存在 app_users 表，匿名(publishable)密钥无法读写该表；
-- 前端只能调用 verify_login() 函数，账号密码不会出现在前端代码里。
-- ============================================================

create extension if not exists pgcrypto with schema extensions;

-- 6) 密码表（只允许一行，存储 bcrypt 哈希）
create table if not exists public.app_secret (
  id            int primary key default 1,
  password_hash text not null,
  constraint app_secret_single_row check (id = 1)
);

-- 开启 RLS 且不为 anon 添加任何策略 => 匿名密钥无法 select/insert/update 该表
alter table public.app_secret enable row level security;

-- 初始密码为 '123'（请尽快修改，见下方修改密码语句）
insert into public.app_secret (id, password_hash)
values (1, crypt('123', gen_salt('bf')))
on conflict (id) do nothing;

-- 7) 校验函数：SECURITY DEFINER 才能读取 app_secret
-- 注意：Supabase 把 pgcrypto 装在 extensions schema，search_path 必须包含它，
-- 否则函数里找不到 crypt()。
create or replace function public.verify_password(candidate text)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  select exists (
    select 1 from public.app_secret
    where id = 1 and password_hash = crypt(candidate, password_hash)
  );
$$;

-- 只开放函数执行权限，不开放表本身
revoke all on function public.verify_password(text) from public;
grant execute on function public.verify_password(text) to anon;

-- 8) 多账号密码表。先把原来的单账号密码完整迁移给 ycx。
create table if not exists public.app_users (
  username      text primary key,
  password_hash text not null,
  created_at    timestamptz not null default now(),
  constraint app_users_username_format check (username ~ '^[a-z0-9_-]{1,32}$')
);

alter table public.app_users enable row level security;

insert into public.app_users (username, password_hash)
select 'ycx', password_hash from public.app_secret where id = 1
on conflict (username) do nothing;

-- 新增账号：lzh / 123
insert into public.app_users (username, password_hash)
values ('lzh', crypt('123', gen_salt('bf')))
on conflict (username) do nothing;

-- 9) 同时校验账号和密码，只返回 true / false。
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
    select 1 from public.app_users
    where username = lower(trim(candidate_username))
      and password_hash = crypt(candidate_password, password_hash)
  );
$$;

revoke all on function public.verify_login(text, text) from public;
grant execute on function public.verify_login(text, text) to anon;

-- 兼容旧前端：verify_password() 继续校验 ycx 的密码。
create or replace function public.verify_password(candidate text)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  select public.verify_login('ycx', candidate);
$$;

-- 【修改密码】示例（请替换账号和密码后单独运行）：
-- update public.app_users
-- set password_hash = crypt('你的新密码', gen_salt('bf'))
-- where username = 'ycx';

-- ============================================================
-- 习题练习 / 错题集模块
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

