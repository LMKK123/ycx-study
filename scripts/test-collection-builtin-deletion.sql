-- Exercise the real RPC with temporary identities; roll back every deletion.
DO $test$
DECLARE
  suffix text := substr(replace(gen_random_uuid()::text,'-',''),1,10);
  parent_name text; admin_name text; parent_token text; admin_token text;
  item jsonb; retired jsonb; before_items jsonb; after_items jsonb; item_count integer;
BEGIN
  parent_name := 'sec_builtin_p_'||suffix; admin_name := 'sec_builtin_a_'||suffix;
  parent_token := gen_random_uuid()::text; admin_token := gen_random_uuid()::text;
  SELECT jsonb_agg(definition ORDER BY id),count(*) INTO before_items,item_count FROM public.collection_builtin_catalog;
  IF item_count<>30 THEN RAISE EXCEPTION 'Unexpected built-in catalog size'; END IF;
  BEGIN
    INSERT INTO public.app_users(username,password_hash,is_admin) VALUES(parent_name,'isolated-'||suffix,false),(admin_name,'isolated-'||suffix,true);
    INSERT INTO public.study_growth_sessions(token_hash,username,password_version,expires_at)
      VALUES(encode(extensions.digest(parent_token,'sha256'),'hex'),parent_name,'isolated-'||suffix,now()+interval '5 minutes'),
            (encode(extensions.digest(admin_token,'sha256'),'hex'),admin_name,'isolated-'||suffix,now()+interval '5 minutes');
    FOR item IN SELECT definition FROM public.collection_builtin_catalog ORDER BY id LOOP
      IF item->'deleted'='true'::jsonb THEN RAISE EXCEPTION 'Probe requires active baseline'; END IF;
      BEGIN
        PERFORM public.delete_collection_item(admin_name,'invalid',item->>'id',item);
        RAISE EXCEPTION 'Invalid session accepted';
      EXCEPTION WHEN SQLSTATE '28000' THEN NULL; END;
      BEGIN
        PERFORM public.delete_collection_item(parent_name,parent_token,item->>'id',item||jsonb_build_object('targets',jsonb_build_array(parent_name),'builtin',false));
        RAISE EXCEPTION 'Parent deleted shared built-in using forged metadata';
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
      BEGIN
        PERFORM public.delete_collection_item(admin_name,parent_token,item->>'id',item);
        RAISE EXCEPTION 'Parent token impersonated administrator';
      EXCEPTION WHEN SQLSTATE '28000' OR insufficient_privilege THEN NULL; END;
      BEGIN
        PERFORM public.delete_collection_item(admin_name,admin_token,item->>'id',item||jsonb_build_object('name','stale'));
        RAISE EXCEPTION 'Stale confirmation accepted';
      EXCEPTION WHEN serialization_failure THEN NULL; END;
      retired := public.delete_collection_item(admin_name,admin_token,item->>'id',item);
      IF retired->'deleted' IS DISTINCT FROM 'true'::jsonb OR retired->>'deletedBy'<>admin_name
        OR (retired-ARRAY['deleted','deletedAt','deletedBy']) IS DISTINCT FROM item
      THEN RAISE EXCEPTION 'Original built-in metadata changed'; END IF;
      IF public.delete_collection_item(admin_name,admin_token,item->>'id',item) IS DISTINCT FROM retired
      THEN RAISE EXCEPTION 'Retry is not idempotent'; END IF;
      IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.get_collection_catalog(parent_name,parent_token,false,true)) entry WHERE entry->>'id'=item->>'id')
      THEN RAISE EXCEPTION 'Deleted built-in remains eligible'; END IF;
      IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.get_collection_catalog(parent_name,parent_token,true,true)) entry WHERE entry=retired)
      THEN RAISE EXCEPTION 'Owned built-in definition was lost'; END IF;
    END LOOP;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.get_collection_catalog(parent_name,parent_token)) entry WHERE entry->'builtin'='true'::jsonb)
    THEN RAISE EXCEPTION 'Legacy catalog duplicated hard-coded models'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.get_collection_catalog(parent_name,parent_token,true)) entry WHERE entry->'builtin'='true'::jsonb)
    THEN RAISE EXCEPTION 'Three-parameter legacy catalog duplicated hard-coded models'; END IF;
    IF EXISTS(SELECT 1 FROM public.study_growth WHERE user_id IN(parent_name,admin_name))
    THEN RAISE EXCEPTION 'Deletion wrote growth data'; END IF;
    RAISE EXCEPTION USING ERRCODE='ZR001',MESSAGE='Rollback successful built-in checks';
  EXCEPTION WHEN SQLSTATE 'ZR001' THEN NULL;
  END;
  SELECT jsonb_agg(definition ORDER BY id) INTO after_items FROM public.collection_builtin_catalog;
  IF before_items IS DISTINCT FROM after_items THEN RAISE EXCEPTION 'Built-in mutations were not rolled back'; END IF;
  IF EXISTS(SELECT 1 FROM public.app_users WHERE username IN(parent_name,admin_name))
  THEN RAISE EXCEPTION 'Synthetic accounts were not rolled back'; END IF;
END $test$;
