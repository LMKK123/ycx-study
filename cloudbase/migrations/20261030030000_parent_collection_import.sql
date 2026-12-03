-- Parent consoles may expand only their own student's pool; global scope remains admin-only.
CREATE OR REPLACE FUNCTION public.authorize_collection_import(p_user text,p_token text,p_targets jsonb DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE admin_actor boolean;
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  SELECT u.is_admin INTO admin_actor
    FROM public.study_growth_sessions s JOIN public.app_users u ON u.username=s.username AND u.password_hash=s.password_version
    WHERE s.token_hash=encode(extensions.digest(p_token,'sha256'),'hex') AND s.expires_at>now() AND u.username=p_user;
  IF admin_actor IS NULL THEN RAISE EXCEPTION '登录账号不匹配，请重新登录' USING ERRCODE='42501'; END IF;
  IF NOT admin_actor AND p_targets IS DISTINCT FROM jsonb_build_array(p_user)
  THEN RAISE EXCEPTION '当前后台只能为本账号添加奖池，管理其他学生需要总管理员身份' USING ERRCODE='42501'; END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.authorize_collection_import(text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.authorize_collection_import(text,text,jsonb) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.publish_collection_item(p_user text,p_token text,p_item jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE saved jsonb; target jsonb; object_prefix text; url_prefix text := 'https://ycx-d0gvm56pa0e15ba9d.api.tcloudbasegateway.com/v1/storages/object/public/collectibles/';
BEGIN
  PERFORM public.authorize_collection_import(p_user,p_token,p_item->'targets');
  IF jsonb_typeof(p_item) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_item->'name') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_item->'description') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_item->'season') IS DISTINCT FROM 'number'
    OR coalesce(p_item->>'id','') !~ '^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR length(btrim(coalesce(p_item->>'name',''))) NOT BETWEEN 1 AND 80
    OR coalesce(p_item->>'quality','') NOT IN ('white','green','blue','gold','red')
    OR coalesce(p_item->>'season','') !~ '^[1-9][0-9]{0,3}$'
    OR length(coalesce(p_item->>'description',''))>500
  THEN RAISE EXCEPTION '藏品参数无效' USING ERRCODE='22023'; END IF;
  object_prefix := p_user||'/'||(p_item->>'id');
  -- Retain compatibility with already published administrator imports from the previous client.
  IF p_item->>'modelUrl'=url_prefix||(p_item->>'id')||'.glb' THEN
    PERFORM public.verify_collection_admin(p_user,p_token);
    object_prefix := p_item->>'id';
  END IF;
  IF p_item->>'modelUrl' IS DISTINCT FROM url_prefix||object_prefix||'.glb'
    OR p_item->>'imageUrl' IS DISTINCT FROM url_prefix||object_prefix||'.png'
  THEN RAISE EXCEPTION '模型文件必须属于当前上传账号' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='collectibles' AND name=object_prefix||'.glb')
    OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='collectibles' AND name=object_prefix||'.png')
  THEN RAISE EXCEPTION '模型文件尚未上传完成，请重试' USING ERRCODE='22023'; END IF;
  IF p_item->'targets' IS NOT NULL AND p_item->'targets'<>'null'::jsonb THEN
    IF jsonb_typeof(p_item->'targets')<>'array' THEN RAISE EXCEPTION '学生范围无效' USING ERRCODE='22023'; END IF;
    IF jsonb_array_length(p_item->'targets') NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '请选择学生' USING ERRCODE='22023'; END IF;
    FOR target IN SELECT * FROM jsonb_array_elements(p_item->'targets') LOOP
      IF jsonb_typeof(target)<>'string' OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE username=target#>>'{}' AND NOT is_admin)
      THEN RAISE EXCEPTION '学生不存在' USING ERRCODE='22023'; END IF;
    END LOOP;
  END IF;
  INSERT INTO public.collection_catalog(id,definition,created_by) VALUES(p_item->>'id',p_item,p_user) ON CONFLICT DO NOTHING;
  SELECT definition INTO saved FROM public.collection_catalog WHERE id=p_item->>'id';
  IF saved IS DISTINCT FROM p_item THEN RAISE EXCEPTION '此导入已经保存，请刷新核对奖池' USING ERRCODE='23505'; END IF;
  RETURN saved;
END $$;

CREATE OR REPLACE FUNCTION public.collection_model_write_allowed(object_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT object_key ~ '^([a-z0-9_-]{1,32}/)?custom-[0-9a-f-]{36}\.(glb|png)$'
    AND (coalesce((identity->>'admin')::boolean,false)
      OR (identity->>'username' IS NOT NULL AND split_part(object_key,'/',1)=identity->>'username'))
  FROM (SELECT public.study_request_identity() AS identity) caller;
$$;
REVOKE ALL ON FUNCTION public.collection_model_write_allowed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.collection_model_write_allowed(text) TO anon,authenticated;
ALTER POLICY collection_models_insert ON storage.objects
  WITH CHECK(bucket_id='collectibles' AND public.collection_model_write_allowed(name));
ALTER POLICY collection_models_update ON storage.objects
  USING(bucket_id='collectibles' AND public.collection_model_write_allowed(name))
  WITH CHECK(bucket_id='collectibles' AND public.collection_model_write_allowed(name));
NOTIFY pgrst,'reload schema';
