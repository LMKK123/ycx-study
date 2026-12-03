-- Existing application sessions are opaque random tokens verified against server-side hashes.
-- No browser-supplied username or role is accepted as authorization.
CREATE OR REPLACE FUNCTION public.study_request_identity()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = '' AS $$
DECLARE headers jsonb; token text; identity jsonb;
BEGIN
  BEGIN headers := coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
  EXCEPTION WHEN others THEN RETURN NULL; END;
  token := coalesce(headers->>'x-study-session',nullif(regexp_replace(coalesce(headers->>'x-csrfcode',''),'^study-v1\\.',''),'') );
  IF token IS NULL OR token !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('username',u.username,'admin',u.is_admin)
    INTO identity FROM public.study_growth_sessions s
    JOIN public.app_users u ON u.username=s.username AND u.password_hash=s.password_version
    WHERE s.token_hash=encode(extensions.digest(token,'sha256'),'hex') AND s.expires_at>now();
  RETURN identity;
END $$;
REVOKE ALL ON FUNCTION public.study_request_identity() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.study_request_identity() TO anon,authenticated,service_role;
NOTIFY pgrst,'reload schema';

