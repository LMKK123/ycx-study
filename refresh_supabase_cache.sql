-- =============================================
-- 刷新 Supabase REST schema cache
-- =============================================
SELECT pg_notify('pgrst', 'reload schema');

-- 验证表结构
\d exercise_questions
\d exercise_attempts
