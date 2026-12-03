-- Replace permissive anonymous policies with verified application-session ownership.
-- Browser usernames/roles never authorize a request; study_request_identity verifies the random token hash and expiry.
DROP POLICY IF EXISTS anon_all_word_books ON public.word_books;
CREATE POLICY app_session_owner ON public.word_books FOR ALL TO anon,authenticated USING ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_words ON public.words;
CREATE POLICY app_session_owner ON public.words FOR ALL TO anon,authenticated USING ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_word_import_jobs ON public.word_import_jobs;
CREATE POLICY app_session_owner ON public.word_import_jobs FOR ALL TO anon,authenticated USING ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_tasks ON public.tasks;
CREATE POLICY app_session_owner ON public.tasks FOR ALL TO anon,authenticated USING ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_flowers ON public.flowers;
CREATE POLICY app_session_owner ON public.flowers FOR ALL TO anon,authenticated USING ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_knowledge_points ON public.knowledge_points;
CREATE POLICY app_session_owner ON public.knowledge_points FOR ALL TO anon,authenticated USING ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_exercise_sets ON public.exercise_sets;
CREATE POLICY app_session_owner ON public.exercise_sets FOR ALL TO anon,authenticated USING ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_exercise_questions ON public.exercise_questions;
CREATE POLICY app_session_owner ON public.exercise_questions FOR ALL TO anon,authenticated USING ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_exercise_study_cards ON public.exercise_study_cards;
CREATE POLICY app_session_owner ON public.exercise_study_cards FOR ALL TO anon,authenticated USING ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((user_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_learner_word_states ON public.learner_word_states;
CREATE POLICY app_session_owner ON public.learner_word_states FOR ALL TO anon,authenticated USING ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_word_quiz_sessions ON public.word_quiz_sessions;
CREATE POLICY app_session_owner ON public.word_quiz_sessions FOR ALL TO anon,authenticated USING ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_word_review_logs ON public.word_review_logs;
CREATE POLICY app_session_owner ON public.word_review_logs FOR ALL TO anon,authenticated USING ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_exercise_attempts ON public.exercise_attempts;
CREATE POLICY app_session_owner ON public.exercise_attempts FOR ALL TO anon,authenticated USING ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_exercise_daily_records ON public.exercise_daily_records;
CREATE POLICY app_session_owner ON public.exercise_daily_records FOR ALL TO anon,authenticated USING ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_exercise_daily_reviews ON public.exercise_daily_reviews;
CREATE POLICY app_session_owner ON public.exercise_daily_reviews FOR ALL TO anon,authenticated USING ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)))) WITH CHECK ((learner_id = (SELECT public.study_request_identity()->>'username') OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))));
DROP POLICY IF EXISTS anon_all_word_quiz_questions ON public.word_quiz_questions;
CREATE POLICY app_session_owner ON public.word_quiz_questions FOR ALL TO anon,authenticated
USING (EXISTS (SELECT 1 FROM public.word_quiz_sessions s WHERE s.id=word_quiz_questions.session_id))
WITH CHECK (EXISTS (SELECT 1 FROM public.word_quiz_sessions s WHERE s.id=word_quiz_questions.session_id));
REVOKE TRUNCATE,REFERENCES,TRIGGER ON ALL TABLES IN SCHEMA public FROM anon,authenticated;
REVOKE ALL ON public.app_users,public.app_secret,public.study_growth_sessions FROM anon,authenticated;
REVOKE CREATE ON SCHEMA public FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.list_app_users()
RETURNS TABLE(username text,is_admin boolean,created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT coalesce((public.study_request_identity()->>'admin')::boolean,false) THEN
  RAISE EXCEPTION 'Administrator session required' USING errcode='42501';
 END IF;
 RETURN QUERY SELECT u.username,u.is_admin,u.created_at FROM public.app_users u ORDER BY u.is_admin DESC,u.created_at ASC;
END $$;
REVOKE EXECUTE ON FUNCTION public.study_checkin_streak(text,text),public.study_room_for(text),public.join_initial_study_room(),public.update_question_stats() FROM PUBLIC,anon,authenticated;
DROP POLICY IF EXISTS anon_media_all ON storage.objects;
CREATE POLICY media_scoped_read ON storage.objects FOR SELECT TO anon,authenticated
USING (bucket_id='media' AND (
 split_part(name,'/',1) IN ('raz-reader','web-assets','tts') OR
 split_part(name,'/',1)=(SELECT public.study_request_identity()->>'username') OR
 (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))
));
CREATE POLICY media_scoped_insert ON storage.objects FOR INSERT TO anon,authenticated
WITH CHECK (bucket_id='media' AND split_part(name,'/',1) NOT IN ('raz-reader','web-assets','tts') AND (
 split_part(name,'/',1)=(SELECT public.study_request_identity()->>'username') OR
 (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))
));
CREATE POLICY media_scoped_update ON storage.objects FOR UPDATE TO anon,authenticated
USING (bucket_id='media' AND (
 split_part(name,'/',1)=(SELECT public.study_request_identity()->>'username') OR
 (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))
))
WITH CHECK (bucket_id='media' AND (
 split_part(name,'/',1)=(SELECT public.study_request_identity()->>'username') OR
 (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))
));
CREATE POLICY media_scoped_delete ON storage.objects FOR DELETE TO anon,authenticated
USING (bucket_id='media' AND (
 split_part(name,'/',1)=(SELECT public.study_request_identity()->>'username') OR
 (SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false))
));
REVOKE TRUNCATE,REFERENCES,TRIGGER ON ALL TABLES IN SCHEMA storage FROM anon,authenticated;
UPDATE storage.buckets SET file_size_limit=52428800 WHERE id='media';
NOTIFY pgrst,'reload schema';

