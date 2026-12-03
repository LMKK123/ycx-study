-- Runs on the real CloudBase PG engine. The enclosing subtransaction rolls
-- back every fixture and test write, including successful answer commits.
DO $test$
DECLARE
  u text := 'syncprobe_' || substr(md5(random()::text),1,12);
  token text := encode(extensions.gen_random_bytes(32),'hex');
  sid text; wid text; qid text; event jsonb; answer jsonb; changes jsonb; rev integer;
BEGIN
  BEGIN
    sid:=u||'_s'; wid:=u||'_w'; qid:=u||'_q';
    INSERT INTO public.app_users(username,password_hash) VALUES(u,'test-only-not-a-login-hash');
    INSERT INTO public.study_growth_sessions(token_hash,username,password_version,expires_at)
      VALUES(encode(extensions.digest(token,'sha256'),'hex'),u,'test-only-not-a-login-hash',now()+interval '5 minutes');
    INSERT INTO public.word_books(id,name,user_id) VALUES(u||'_b','Sync transaction fixture',u);
    INSERT INTO public.words(id,book_id,spelling,normalized_spelling,chinese,user_id)
      VALUES(wid,u||'_b','syncfixture','syncfixture','test',u);
    INSERT INTO public.word_quiz_sessions(id,learner_id,mode,session_date) VALUES(sid,u,'learn','2026-10-25');
    INSERT INTO public.word_quiz_questions(id,session_id,word_id,position,options,correct_option)
      VALUES(qid,sid,wid,0,'["yes","no"]',0);
    event:=jsonb_build_object('state',jsonb_build_object('learner_id',u,'word_id',wid,'status','review',
      'difficulty',5,'halflife_days',1,'last_review_at','2026-10-25T01:00:00Z','next_review_date','2026-10-26',
      'review_count',1,'lapse_count',0,'first_learned_at','2026-10-25T01:00:00Z','algorithm_version','test',
      'updated_at','2026-10-25T01:00:00Z'),
      'log',jsonb_build_object('id',u||'_l','question_id',qid,'session_id',sid,'learner_id',u,'word_id',wid,
      'mode','learn','review_date','2026-10-25','options','["yes","no"]'::jsonb,'correct_option',0,
      'selected_option',0,'is_correct',true,'answered_at','2026-10-25T01:00:00Z'));
    answer:=jsonb_build_object('event',event);
    changes:=jsonb_build_array(jsonb_build_object('path',ARRAY['days'],'value',jsonb_build_object('2026-10-25',
      jsonb_build_object('wordProgress',jsonb_build_object(wid,jsonb_build_object('passed',true))))));
    -- Authentication must fail even on a stale revision.
    BEGIN
      PERFORM public.commit_word_answer_batch(u,'forged',99,'[]',jsonb_build_array(answer),'[]');
      RAISE EXCEPTION 'Forged session accepted';
    EXCEPTION WHEN SQLSTATE '28000' THEN NULL; END;
    EXECUTE 'SET LOCAL ROLE anon';
    IF NOT public.commit_word_answer_batch(u,token,0,changes,jsonb_build_array(answer),
      jsonb_build_array(jsonb_build_object('id',sid,'at','2026-10-25T01:00:00Z'))) THEN RAISE EXCEPTION 'Initial commit failed'; END IF;
    EXECUTE 'RESET ROLE';
    IF (SELECT count(*) FROM public.word_review_logs WHERE learner_id=u)<>1 THEN RAISE EXCEPTION 'Missing log'; END IF;
    IF (SELECT selected_option FROM public.word_quiz_questions WHERE id=qid)<>0 THEN RAISE EXCEPTION 'Missing answer'; END IF;
    IF (SELECT status FROM public.word_quiz_sessions WHERE id=sid)<>'completed' THEN RAISE EXCEPTION 'Missing completion'; END IF;
    IF public.commit_word_answer_batch(u,token,0,changes,jsonb_build_array(answer),'[]') THEN RAISE EXCEPTION 'Stale revision accepted'; END IF;
    -- A replay after a lost response cannot double-count or replace equal-time memory.
    IF NOT public.commit_word_answer_batch(u,token,1,'[]',jsonb_build_array(jsonb_set(answer,'{event,state,review_count}','99')),'[]') THEN RAISE EXCEPTION 'Replay failed'; END IF;
    IF (SELECT review_count FROM public.learner_word_states WHERE learner_id=u)<>1 THEN RAISE EXCEPTION 'Replay counted twice'; END IF;
    -- Older projections cannot replace a newer word state.
    UPDATE public.learner_word_states SET last_review_at='2026-10-26T01:00:00Z',review_count=2 WHERE learner_id=u;
    IF NOT public.commit_word_answer_batch(u,token,2,'[]',jsonb_build_array(answer),'[]') THEN RAISE EXCEPTION 'Old projection failed'; END IF;
    IF (SELECT review_count FROM public.learner_word_states WHERE learner_id=u)<>2 THEN RAISE EXCEPTION 'Newer device overwritten'; END IF;
    -- One invalid item rolls back profile, log, memory and question together.
    SELECT revision INTO rev FROM public.study_growth WHERE user_id=u;
    IF public.get_study_growth_since(u,token,rev) ? 'data' THEN RAISE EXCEPTION 'Unchanged profile was downloaded'; END IF;
    IF NOT (public.get_study_growth_since(u,token,rev-1) ? 'data') THEN RAISE EXCEPTION 'Changed profile was not downloaded'; END IF;
    IF NOT public.save_study_growth_changes(u,token,rev,'[{"path":["inventory"],"value":{"kept":1}}]') THEN RAISE EXCEPTION 'Delta save failed'; END IF;
    IF public.save_study_growth_changes(u,token,rev,'[]') THEN RAISE EXCEPTION 'Stale delta save accepted'; END IF;
    SELECT revision INTO rev FROM public.study_growth WHERE user_id=u;
    BEGIN
      PERFORM public.commit_word_answer_batch(u,token,rev,
        '[{"path":["mustRollback"],"value":true}]',jsonb_build_array(answer,
          jsonb_set(answer,'{event,log,session_id}','"another-user-session"')),'[]');
      RAISE EXCEPTION 'Foreign session accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    IF (SELECT revision FROM public.study_growth WHERE user_id=u)<>rev
      OR (SELECT data ? 'mustRollback' FROM public.study_growth WHERE user_id=u) THEN RAISE EXCEPTION 'Partial transaction persisted'; END IF;
    IF (SELECT count(*) FROM public.word_review_logs WHERE learner_id=u)<>1 THEN RAISE EXCEPTION 'Duplicate log'; END IF;
    RAISE EXCEPTION 'rollback_successful_sync_test' USING ERRCODE='ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN
    IF SQLERRM <> 'rollback_successful_sync_test' THEN RAISE; END IF;
  END;
  IF EXISTS(SELECT 1 FROM public.app_users WHERE username=u) THEN RAISE EXCEPTION 'Fixture leaked'; END IF;
  RAISE NOTICE 'PASS: anon session, transaction, completion, CAS, lost response replay, newer-device protection, cross-session rollback; all fixtures rolled back';
END $test$;
