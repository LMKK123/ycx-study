-- ============================================================
-- 学习小助手 · Supabase 初始化脚本
-- 在 Supabase 控制台 -> SQL Editor 里粘贴运行一次即可。
-- ============================================================

-- 1) 任务表
create table if not exists public.tasks (
  id              text primary key,
  date            text not null,           -- YYYY-MM-DD
  title           text not null,
  note            text default '',
  completed       boolean default false,
  media_url       text,
  media_type      text,                     -- 'image' | 'video'
  memory_enabled  boolean default false,    -- 是否开启记忆曲线
  is_review       boolean default false,    -- 是否为复习任务
  memory_group_id text,                      -- 同一记忆曲线组共享的 id
  memory_day      int default 1,            -- 记忆曲线的第几天(1/2/4/7/15)
  created_at      timestamptz default now()
);

create index if not exists tasks_date_idx on public.tasks (date);
create index if not exists tasks_group_idx on public.tasks (memory_group_id);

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
-- 背词模块
-- ============================================================

-- 5) 单词表（生词本 = 所有已添加单词）
create table if not exists public.words (
  id         text primary key,
  en         text not null,   -- 带 {编号:文字} 标记的英文句
  cn         text not null,   -- 带 {编号:文字} 标记的中文句
  word       text not null,   -- 目标英文词（去标记后）
  created_at timestamptz default now() -- 单词模块中同时作为第一天背诵日期
);

alter table public.words enable row level security;
drop policy if exists "anon_all_words" on public.words;
create policy "anon_all_words" on public.words
  for all to anon
  using (true) with check (true);

-- 6) 考试统计（每个单词一条：是否考过、通过、错误次数）
create table if not exists public.word_exam (
  word_id     text primary key,
  attempted   boolean default false,
  passed      boolean default false,
  error_count int default 0,
  updated_at  timestamptz default now()
);

alter table public.word_exam enable row level security;
drop policy if exists "anon_all_word_exam" on public.word_exam;
create policy "anon_all_word_exam" on public.word_exam
  for all to anon
  using (true) with check (true);
