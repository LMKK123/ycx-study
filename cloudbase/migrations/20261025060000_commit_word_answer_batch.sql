-- One CAS-protected transaction for a bounded answer batch. Existing clients
-- keep their old RPCs. Rollback: DROP FUNCTION public.commit_word_answer_batch(text,text,integer,jsonb,jsonb,jsonb);
CREATE OR REPLACE FUNCTION public.commit_word_answer_batch(
  p_user text, p_token text, p_revision integer,
  p_changes jsonb, p_answers jsonb, p_completed jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  current_revision integer; profile jsonb; change jsonb; path text[];
  item jsonb; q jsonb; event jsonb; completion jsonb;
  question public.word_quiz_questions; memory public.learner_word_states;
  review public.word_review_logs;
BEGIN
  PERFORM public.require_growth_session(p_user, p_token);
  IF p_revision IS NULL OR p_revision < 0
    OR jsonb_typeof(p_changes) IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_answers) IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_completed) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid answer batch' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_answers) NOT BETWEEN 1 AND 32
    OR jsonb_array_length(p_completed) > 32 OR jsonb_array_length(p_changes) > 20000 THEN
    RAISE EXCEPTION 'Answer batch too large' USING ERRCODE='22023';
  END IF;
  SELECT revision, data INTO current_revision, profile FROM public.study_growth WHERE user_id=p_user FOR UPDATE;
  IF coalesce(current_revision,0) <> p_revision THEN RETURN false; END IF;
  profile := coalesce(profile,'{}'::jsonb);
  FOR change IN SELECT value FROM jsonb_array_elements(p_changes) LOOP
    IF jsonb_typeof(change->'path') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Invalid change path' USING ERRCODE='22023';
    END IF;
    SELECT array_agg(value ORDER BY ordinality) INTO path FROM jsonb_array_elements_text(change->'path') WITH ORDINALITY;
    IF coalesce(cardinality(path),0) NOT BETWEEN 1 AND 32 THEN
      RAISE EXCEPTION 'Invalid change path' USING ERRCODE='22023';
    END IF;
    IF change->>'remove'='true' THEN profile := profile #- path;
    ELSIF change ? 'value' THEN profile := jsonb_set(profile,path,change->'value',true);
    ELSE RAISE EXCEPTION 'Missing change value' USING ERRCODE='22023'; END IF;
  END LOOP;
  -- The existing writer authenticates again and atomically handles revision 0.
  IF NOT public.save_study_growth_secure(p_user,p_token,p_revision,profile) THEN RETURN false; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_answers) LOOP
    event := nullif(item->'event','null'::jsonb);
    q := coalesce(nullif(item->'question','null'::jsonb),
      (event->'log') || jsonb_build_object('id',event->'log'->>'question_id'));
    IF q IS NULL OR NOT EXISTS (SELECT 1 FROM public.word_quiz_sessions s
      WHERE s.id=q->>'session_id' AND s.learner_id=p_user) THEN
      RAISE EXCEPTION 'Question session is not owned by learner' USING ERRCODE='42501';
    END IF;
    -- Retry questions exist locally first; insert them inside this transaction.
    IF q->>'retry'='true' THEN
      IF q->>'id' !~ '^(recognition|cloze)-retry-' THEN
        RAISE EXCEPTION 'Invalid retry question' USING ERRCODE='22023';
      END IF;
      INSERT INTO public.word_quiz_questions(id,session_id,word_id,position,options,correct_option)
        VALUES(q->>'id',q->>'session_id',q->>'word_id',(q->>'position')::integer,q->'options',(q->>'correct_option')::integer)
        ON CONFLICT(id) DO NOTHING;
    END IF;
    SELECT * INTO question FROM public.word_quiz_questions WHERE id=coalesce(q->>'id',q->>'question_id');
    IF question.id IS NULL OR question.session_id IS DISTINCT FROM q->>'session_id'
      OR question.word_id IS DISTINCT FROM q->>'word_id' THEN
      RAISE EXCEPTION 'Question does not match answer' USING ERRCODE='42501';
    END IF;
    IF event IS NOT NULL THEN
      SELECT * INTO memory FROM jsonb_populate_record(NULL::public.learner_word_states,event->'state');
      SELECT * INTO review FROM jsonb_populate_record(NULL::public.word_review_logs,event->'log');
      IF memory.learner_id IS DISTINCT FROM p_user OR review.learner_id IS DISTINCT FROM p_user
        OR memory.word_id IS DISTINCT FROM question.word_id OR review.word_id IS DISTINCT FROM question.word_id
        OR review.question_id IS DISTINCT FROM question.id OR review.session_id IS DISTINCT FROM question.session_id
        OR memory.last_review_at IS NULL OR review.answered_at IS NULL THEN
        RAISE EXCEPTION 'Answer owner or timestamp mismatch' USING ERRCODE='42501';
      END IF;
      INSERT INTO public.word_review_logs(id,question_id,session_id,learner_id,word_id,mode,review_date,options,
        correct_option,selected_option,is_correct,state_before,state_after,algorithm_version,answered_at)
        VALUES(review.id,review.question_id,review.session_id,review.learner_id,review.word_id,review.mode,review.review_date,review.options,
          review.correct_option,review.selected_option,review.is_correct,review.state_before,review.state_after,review.algorithm_version,review.answered_at)
        ON CONFLICT(question_id) DO NOTHING;
      -- Timestamp predicate executes under the row lock, protecting newer devices.
      INSERT INTO public.learner_word_states AS saved(learner_id,word_id,status,difficulty,halflife_days,last_review_at,
        next_review_date,review_count,lapse_count,first_learned_at,algorithm_version,updated_at)
        VALUES(memory.learner_id,memory.word_id,memory.status,memory.difficulty,memory.halflife_days,memory.last_review_at,
          memory.next_review_date,memory.review_count,memory.lapse_count,memory.first_learned_at,memory.algorithm_version,memory.updated_at)
        ON CONFLICT(learner_id,word_id) DO UPDATE SET status=excluded.status,difficulty=excluded.difficulty,
          halflife_days=excluded.halflife_days,last_review_at=excluded.last_review_at,next_review_date=excluded.next_review_date,
          review_count=excluded.review_count,lapse_count=excluded.lapse_count,first_learned_at=excluded.first_learned_at,
          algorithm_version=excluded.algorithm_version,updated_at=excluded.updated_at
        WHERE saved.last_review_at IS NULL OR saved.last_review_at < excluded.last_review_at;
    END IF;
    UPDATE public.word_quiz_questions SET selected_option=(q->>'selected_option')::integer,
      is_correct=(q->>'is_correct')::boolean,answered_at=(q->>'answered_at')::timestamptz
      WHERE id=question.id AND selected_option IS NULL;
  END LOOP;
  FOR completion IN SELECT value FROM jsonb_array_elements(p_completed) LOOP
    -- Derive completion from the committed profile, including skipped passed words.
    UPDATE public.word_quiz_sessions s SET status='completed',completed_at=(completion->>'at')::timestamptz
      WHERE s.id=completion->>'id' AND s.learner_id=p_user AND s.status <> 'completed'
        AND EXISTS(SELECT 1 FROM public.word_quiz_questions q WHERE q.session_id=s.id)
        AND NOT EXISTS(SELECT 1 FROM public.word_quiz_questions q WHERE q.session_id=s.id
          AND NOT coalesce((profile #>> ARRAY['days',s.session_date,'wordProgress',q.word_id,'passed'])::boolean,
            (profile #> ARRAY['days',s.session_date,'wordResults',q.word_id]) IS NOT NULL));
  END LOOP;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.commit_word_answer_batch(text,text,integer,jsonb,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commit_word_answer_batch(text,text,integer,jsonb,jsonb,jsonb) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
