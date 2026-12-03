-- CloudBase PostgreSQL: only authenticated classmates can read these collection-only projections.
CREATE OR REPLACE FUNCTION public.get_collection_room(p_user text,p_token text,p_target text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE viewer text := coalesce(p_target,p_user); room text; result jsonb;
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  IF viewer<>p_user AND NOT EXISTS(SELECT 1 FROM public.app_users WHERE username=p_user AND is_admin) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
  END IF;
  room := public.study_room_for(viewer);
  SELECT jsonb_build_object('members',coalesce(jsonb_agg(jsonb_build_object(
    'username',m.username,'avatar',p.avatar,'collection',jsonb_build_object(
      'inventory',coalesce(g.data->'inventory','{}'::jsonb),
      'slots',coalesce(g.data->'slots','{}'::jsonb),
      'seasonSlots',coalesce(g.data->'seasonSlots','{}'::jsonb),
      'lights',coalesce(g.data->'lights','{}'::jsonb))) ORDER BY m.username),'[]'::jsonb)) INTO result
    FROM public.study_room_members m LEFT JOIN public.study_profiles p ON p.username=m.username
    LEFT JOIN public.study_growth g ON g.user_id=m.username
    WHERE m.room_id=room;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.get_collection_room(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_collection_room(text,text,text) TO anon,authenticated;
