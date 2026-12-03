-- Retire a custom prize from future draws. Retain metadata/assets for earned inventory.
CREATE OR REPLACE FUNCTION public.get_collection_catalog(p_user text,p_token text,p_include_deleted boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  RETURN coalesce((SELECT jsonb_agg(definition ORDER BY created_at,id) FROM public.collection_catalog
    WHERE p_include_deleted OR definition->'deleted' IS DISTINCT FROM 'true'::jsonb),'[]'::jsonb);
END $$;
-- Older open pages get only active prizes, so they cannot draw retired entries.
CREATE OR REPLACE FUNCTION public.get_collection_catalog(p_user text,p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT public.get_collection_catalog(p_user,p_token,false);
$$;
REVOKE ALL ON FUNCTION public.get_collection_catalog(text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_collection_catalog(text,text,boolean) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.delete_collection_item(p_user text,p_token text,p_item_id text,p_expected jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE saved jsonb; retired jsonb;
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  SELECT definition INTO saved FROM public.collection_catalog WHERE id=p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '这件自定义藏品不存在，请刷新奖池' USING ERRCODE='22023'; END IF;
  PERFORM public.authorize_collection_import(p_user,p_token,saved->'targets');
  IF saved->'deleted'='true'::jsonb THEN RETURN saved; END IF;
  IF saved IS DISTINCT FROM p_expected
  THEN RAISE EXCEPTION '藏品信息已被其他页面修改，请刷新奖池后重新确认删除' USING ERRCODE='40001'; END IF;
  retired := saved || jsonb_build_object('deleted',true,'deletedAt',now(),'deletedBy',p_user);
  UPDATE public.collection_catalog SET definition=retired WHERE id=p_item_id;
  RETURN retired;
END $$;
REVOKE ALL ON FUNCTION public.delete_collection_item(text,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_collection_item(text,text,text,jsonb) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
