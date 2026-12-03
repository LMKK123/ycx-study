-- Edit metadata on the existing permanent collectible ID; no growth rows are changed.
CREATE OR REPLACE FUNCTION public.update_collection_item(p_user text,p_token text,p_item_id text,p_expected jsonb,p_changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE saved jsonb; next_item jsonb; target jsonb;
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  SELECT definition INTO saved FROM public.collection_catalog WHERE id=p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '这件自定义藏品不存在，请刷新奖池' USING ERRCODE='22023'; END IF;
  PERFORM public.authorize_collection_import(p_user,p_token,saved->'targets');
  IF jsonb_typeof(p_expected) IS DISTINCT FROM 'object' OR jsonb_typeof(p_changes) IS DISTINCT FROM 'object'
  THEN RAISE EXCEPTION '藏品编辑参数无效' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_changes) AS field(key) WHERE key NOT IN ('name','description','quality','season','targets'))
  THEN RAISE EXCEPTION '只能编辑名称、介绍、品质、赛季和适用学生' USING ERRCODE='22023'; END IF;
  next_item := p_expected || p_changes;
  IF jsonb_typeof(next_item->'name') IS DISTINCT FROM 'string'
    OR length(btrim(coalesce(next_item->>'name',''))) NOT BETWEEN 1 AND 80
    OR next_item->>'name' ~ '^[[:space:]]*$'
    OR jsonb_typeof(next_item->'description') IS DISTINCT FROM 'string'
    OR length(next_item->>'description')>500
    OR coalesce(next_item->>'quality','') NOT IN ('white','green','blue','gold','red')
    OR jsonb_typeof(next_item->'season') IS DISTINCT FROM 'number'
    OR coalesce(next_item->>'season','') !~ '^[1-9][0-9]{0,3}$'
  THEN RAISE EXCEPTION '请检查名称、介绍、品质和赛季' USING ERRCODE='22023'; END IF;
  next_item := jsonb_set(next_item,'{name}',to_jsonb(btrim(next_item->>'name')));
  PERFORM public.authorize_collection_import(p_user,p_token,next_item->'targets');
  IF next_item->'targets' IS NOT NULL AND next_item->'targets'<>'null'::jsonb THEN
    IF jsonb_typeof(next_item->'targets')<>'array' THEN RAISE EXCEPTION '学生范围无效' USING ERRCODE='22023'; END IF;
    IF jsonb_array_length(next_item->'targets') NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '请选择适用学生' USING ERRCODE='22023'; END IF;
    FOR target IN SELECT * FROM jsonb_array_elements(next_item->'targets') LOOP
      IF jsonb_typeof(target)<>'string' OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE username=target#>>'{}' AND NOT is_admin)
      THEN RAISE EXCEPTION '适用学生不存在' USING ERRCODE='22023'; END IF;
    END LOOP;
  END IF;
  -- A repeated request after a lost receipt succeeds only if the exact edit is already saved.
  IF saved IS DISTINCT FROM p_expected AND saved IS DISTINCT FROM next_item
  THEN RAISE EXCEPTION '藏品信息已被其他页面修改，请刷新奖池后重新编辑' USING ERRCODE='40001'; END IF;
  IF saved=next_item THEN RETURN saved; END IF;
  UPDATE public.collection_catalog SET definition=next_item WHERE id=p_item_id;
  RETURN next_item;
END $$;
REVOKE ALL ON FUNCTION public.update_collection_item(text,text,text,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_collection_item(text,text,text,jsonb,jsonb) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
