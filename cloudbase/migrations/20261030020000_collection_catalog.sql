-- Catalog entries expand eligibility only. No student growth/inventory rows are written.
CREATE TABLE public.collection_catalog (
  id text PRIMARY KEY CHECK (id ~ '^custom-[0-9a-f-]{36}$'),
  definition jsonb NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.collection_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.collection_catalog FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.verify_collection_admin(p_user text,p_token text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.study_growth_sessions s JOIN public.app_users u ON u.username=s.username AND u.password_hash=s.password_version
    WHERE s.token_hash=encode(extensions.digest(p_token,'sha256'),'hex') AND s.expires_at>now() AND u.username=p_user AND u.is_admin
  ) THEN RAISE EXCEPTION '只有管理员可以新增奖池藏品' USING ERRCODE='42501'; END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.get_collection_catalog(p_user text,p_token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  -- Classmates also need each other's models when visiting collection rooms.
  RETURN coalesce((SELECT jsonb_agg(definition ORDER BY created_at,id) FROM public.collection_catalog),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.publish_collection_item(p_user text,p_token text,p_item jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE saved jsonb; target jsonb;
BEGIN
  PERFORM public.verify_collection_admin(p_user,p_token);
  IF jsonb_typeof(p_item) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_item->'name') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_item->'description') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_item->'season') IS DISTINCT FROM 'number'
    OR coalesce(p_item->>'id','') !~ '^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR length(btrim(coalesce(p_item->>'name',''))) NOT BETWEEN 1 AND 80
    OR coalesce(p_item->>'quality','') NOT IN ('white','green','blue','gold','red')
    OR coalesce(p_item->>'season','') !~ '^[1-9][0-9]{0,3}$'
    OR length(coalesce(p_item->>'description',''))>500
    OR (p_item->>'modelUrl') IS DISTINCT FROM ('https://ycx-d0gvm56pa0e15ba9d.api.tcloudbasegateway.com/v1/storages/object/public/collectibles/'||(p_item->>'id')||'.glb')
    OR (p_item->>'imageUrl') IS DISTINCT FROM ('https://ycx-d0gvm56pa0e15ba9d.api.tcloudbasegateway.com/v1/storages/object/public/collectibles/'||(p_item->>'id')||'.png')
  THEN RAISE EXCEPTION '藏品参数无效' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='collectibles' AND name=(p_item->>'id')||'.glb')
    OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='collectibles' AND name=(p_item->>'id')||'.png')
  THEN RAISE EXCEPTION '模型文件尚未上传完成，请重试' USING ERRCODE='22023'; END IF;
  IF p_item->'targets' IS NOT NULL AND p_item->'targets'<>'null'::jsonb THEN
    IF jsonb_typeof(p_item->'targets')<>'array' THEN RAISE EXCEPTION '学生范围无效' USING ERRCODE='22023'; END IF;
    IF jsonb_array_length(p_item->'targets') NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '请选择学生' USING ERRCODE='22023'; END IF;
    FOR target IN SELECT * FROM jsonb_array_elements(p_item->'targets') LOOP
      IF jsonb_typeof(target)<>'string' OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE username=target#>>'{}' AND NOT is_admin)
      THEN RAISE EXCEPTION '学生不存在' USING ERRCODE='22023'; END IF;
    END LOOP;
  END IF;
  -- Immutable definitions and stable UUIDs prevent duplicate publication after a lost response.
  INSERT INTO public.collection_catalog(id,definition,created_by) VALUES(p_item->>'id',p_item,p_user) ON CONFLICT DO NOTHING;
  SELECT definition INTO saved FROM public.collection_catalog WHERE id=p_item->>'id';
  IF saved IS DISTINCT FROM p_item THEN RAISE EXCEPTION '此导入已经保存，请刷新核对奖池' USING ERRCODE='23505'; END IF;
  RETURN saved;
END $$;
REVOKE ALL ON FUNCTION public.verify_collection_admin(text,text),public.get_collection_catalog(text,text),public.publish_collection_item(text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_collection_admin(text,text),public.get_collection_catalog(text,text),public.publish_collection_item(text,text,jsonb) TO anon,authenticated;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('collectibles','collectibles',true,52428800,ARRAY['model/gltf-binary','image/png']) ON CONFLICT(id) DO NOTHING;
CREATE POLICY collection_models_read ON storage.objects FOR SELECT TO anon,authenticated USING(bucket_id='collectibles');
CREATE POLICY collection_models_insert ON storage.objects FOR INSERT TO anon,authenticated
  WITH CHECK(bucket_id='collectibles' AND coalesce((public.study_request_identity()->>'admin')::boolean,false) AND name ~ '^custom-[0-9a-f-]{36}\.(glb|png)$');
CREATE POLICY collection_models_update ON storage.objects FOR UPDATE TO anon,authenticated
  USING(bucket_id='collectibles' AND coalesce((public.study_request_identity()->>'admin')::boolean,false))
  WITH CHECK(bucket_id='collectibles' AND coalesce((public.study_request_identity()->>'admin')::boolean,false) AND name ~ '^custom-[0-9a-f-]{36}\.(glb|png)$');
NOTIFY pgrst,'reload schema';
