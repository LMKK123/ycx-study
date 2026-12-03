-- Group changes by their object parents. Rebuilding an 8 MB document once per
-- scalar field made a batch slow even after network calls were combined.
CREATE OR REPLACE FUNCTION public.study_apply_growth_changes(p_data jsonb,p_changes jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE branch record; direct jsonb; nested jsonb; edits jsonb:='{}'; removed text[]:='{}'; item jsonb;
BEGIN
  IF jsonb_typeof(p_changes) IS DISTINCT FROM 'array' OR jsonb_array_length(p_changes)>20000 THEN
    RAISE EXCEPTION 'Invalid changes' USING ERRCODE='22023';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_changes) LOOP
    IF jsonb_typeof(item->'path') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid change path' USING ERRCODE='22023'; END IF;
    IF jsonb_array_length(item->'path') NOT BETWEEN 1 AND 32 OR jsonb_typeof(item->'path'->0) IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Invalid change path' USING ERRCODE='22023';
    END IF;
  END LOOP;
  IF jsonb_array_length(p_changes)=0 THEN RETURN p_data; END IF;
  IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Change parent must be an object' USING ERRCODE='22023'; END IF;
  FOR branch IN SELECT value->'path'->>0 AS key,jsonb_agg(value) AS items FROM jsonb_array_elements(p_changes) GROUP BY value->'path'->>0 LOOP
    SELECT value INTO direct FROM jsonb_array_elements(branch.items) WHERE jsonb_array_length(value->'path')=1 LIMIT 1;
    IF direct IS NOT NULL THEN
      IF jsonb_array_length(branch.items)<>1 THEN RAISE EXCEPTION 'Overlapping changes' USING ERRCODE='22023'; END IF;
      IF direct->>'remove'='true' THEN removed:=array_append(removed,branch.key);
      ELSIF direct ? 'value' THEN edits:=edits||jsonb_build_object(branch.key,direct->'value');
      ELSE RAISE EXCEPTION 'Missing change value' USING ERRCODE='22023'; END IF;
    ELSE
      SELECT jsonb_agg(jsonb_set(value,'{path}',(value->'path')-0)) INTO nested FROM jsonb_array_elements(branch.items);
      edits:=edits||jsonb_build_object(branch.key,public.study_apply_growth_changes(coalesce(p_data->branch.key,'{}'::jsonb),nested));
    END IF;
  END LOOP;
  RETURN (p_data-removed)||edits;
END $$;
REVOKE ALL ON FUNCTION public.study_apply_growth_changes(jsonb,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.get_study_growth_since(p_user text,p_token text,p_revision integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  SELECT CASE WHEN revision=p_revision THEN jsonb_build_object('revision',revision,'unchanged',true)
    ELSE jsonb_build_object('revision',revision,'data',data) END INTO result FROM public.study_growth WHERE user_id=p_user;
  RETURN coalesce(result,jsonb_build_object('revision',0,'data','{}'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.get_study_growth_since(text,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_study_growth_since(text,text,integer) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.save_study_growth_changes(p_user text,p_token text,p_revision integer,p_changes jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE current_revision integer; profile jsonb;
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  IF p_revision IS NULL OR p_revision<0 THEN RAISE EXCEPTION 'Invalid revision' USING ERRCODE='22023'; END IF;
  SELECT revision,data INTO current_revision,profile FROM public.study_growth WHERE user_id=p_user FOR UPDATE;
  IF coalesce(current_revision,0)<>p_revision THEN RETURN false; END IF;
  profile:=public.study_apply_growth_changes(coalesce(profile,'{}'::jsonb),p_changes);
  RETURN public.save_study_growth_secure(p_user,p_token,p_revision,profile);
END $$;
REVOKE ALL ON FUNCTION public.save_study_growth_changes(text,text,integer,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_study_growth_changes(text,text,integer,jsonb) TO anon,authenticated;

-- Replace the existing loop while keeping the validated answer transaction.
DO $migration$
DECLARE definition text; start_at integer; end_at integer;
BEGIN
  definition:=pg_get_functiondef('public.commit_word_answer_batch(text,text,integer,jsonb,jsonb,jsonb)'::regprocedure);
  start_at:=strpos(definition,'  FOR change IN SELECT value FROM jsonb_array_elements(p_changes) LOOP');
  end_at:=strpos(definition,'  -- The existing writer authenticates again');
  IF start_at=0 OR end_at<=start_at THEN RAISE EXCEPTION 'Unexpected batch function baseline'; END IF;
  definition:=substr(definition,1,start_at-1)||'  profile := public.study_apply_growth_changes(profile,p_changes);'||chr(10)||substr(definition,end_at);
  EXECUTE definition;
END $migration$;
NOTIFY pgrst,'reload schema';
