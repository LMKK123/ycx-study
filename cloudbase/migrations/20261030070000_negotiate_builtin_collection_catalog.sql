-- New clients opt into built-in deletion metadata. Keep old clients' additive
-- custom-only catalog unchanged while frontend rollout awaits approval.
CREATE OR REPLACE FUNCTION public.get_collection_catalog(p_user text,p_token text,p_include_deleted boolean,p_include_builtin boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  RETURN coalesce((SELECT jsonb_agg(definition ORDER BY id) FROM (
    SELECT id,definition FROM public.collection_catalog
    UNION ALL SELECT id,definition FROM public.collection_builtin_catalog WHERE p_include_builtin
  ) items WHERE p_include_deleted OR definition->'deleted' IS DISTINCT FROM 'true'::jsonb),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.get_collection_catalog(text,text,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_collection_catalog(text,text,boolean,boolean) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.get_collection_catalog(p_user text,p_token text,p_include_deleted boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT public.get_collection_catalog(p_user,p_token,p_include_deleted,false);
$$;
NOTIFY pgrst,'reload schema';
