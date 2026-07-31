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
  kp_id           text,                      -- 关联的知识点 id（知识点复习任务）
  created_at      timestamptz default now()
);

-- 【已有表升级】如果 tasks 表已存在，单独运行一次：
alter table public.tasks add column if not exists kp_id text;

create index if not exists tasks_date_idx on public.tasks (date);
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
  date       text primary key,          -- YYYY-MM-DD
  created_at timestamptz default now()
);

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

-- 6.5) 知识点表（复习进度由 tasks 表中 kp_id 关联的复习任务统计得出）
create table if not exists public.knowledge_points (
  id           text primary key,
  title        text not null,
  created_at   timestamptz default now()
);

alter table public.knowledge_points enable row level security;
drop policy if exists "anon_all_knowledge_points" on public.knowledge_points;
create policy "anon_all_knowledge_points" on public.knowledge_points
  for all to anon
  using (true) with check (true);

-- ============================================================
-- 登录密码（后端校验）
-- 密码以哈希存在 app_secret 表，匿名(publishable)密钥无法读写该表；
-- 前端只能调用 verify_password() 函数做校验，密码不会出现在前端代码里。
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

-- 【修改密码】把下面的 '你的新密码' 换成想要的密码，单独运行一次：
-- update public.app_secret set password_hash = crypt('你的新密码', gen_salt('bf')) where id = 1;

