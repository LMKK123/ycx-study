-- Preserve the existing application accounts; enforce authentication on the server.
CREATE TABLE study_security.login_attempts (
  username text PRIMARY KEY REFERENCES public.app_users(username) ON DELETE CASCADE,
  window_started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  failed_count integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  locked_until timestamptz
);
ALTER TABLE study_security.login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study_security.login_attempts FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.verify_login(candidate_username text, candidate_password text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  account text := lower(trim(candidate_username));
  stored_hash text;
  attempts study_security.login_attempts%ROWTYPE;
  checked_at timestamptz;
  valid boolean := false;
BEGIN
  IF account IS NULL OR account !~ '^[a-z0-9_-]{1,32}$' THEN RETURN false; END IF;
  SELECT u.password_hash INTO stored_hash FROM public.app_users u WHERE u.username=account;
  IF stored_hash IS NULL THEN RETURN false; END IF;
  -- One row per existing account: arbitrary usernames cannot grow this table.
  INSERT INTO study_security.login_attempts(username) VALUES(account) ON CONFLICT DO NOTHING;
  SELECT a.* INTO attempts FROM study_security.login_attempts a WHERE a.username=account FOR UPDATE;
  checked_at := clock_timestamp();
  IF attempts.locked_until > checked_at THEN RETURN false; END IF;
  IF attempts.window_started_at < checked_at - interval '15 minutes'
     OR attempts.locked_until IS NOT NULL THEN
    attempts.failed_count := 0;
    attempts.window_started_at := checked_at;
  END IF;
  -- bcrypt accepts at most 72 bytes. Reject unbounded inputs before hashing.
  IF candidate_password IS NOT NULL AND octet_length(candidate_password) BETWEEN 1 AND 72 THEN
    valid := coalesce(stored_hash=extensions.crypt(candidate_password,stored_hash),false);
  END IF;
  IF valid THEN
    UPDATE study_security.login_attempts SET failed_count=0,locked_until=NULL,window_started_at=checked_at WHERE username=account;
    RETURN true;
  END IF;
  attempts.failed_count := attempts.failed_count + 1;
  UPDATE study_security.login_attempts
    SET failed_count=attempts.failed_count,window_started_at=attempts.window_started_at,
        locked_until=CASE WHEN attempts.failed_count>=10 THEN checked_at+interval '10 minutes' ELSE NULL END
    WHERE username=account;
  RETURN false;
END $$;

CREATE OR REPLACE FUNCTION public.check_admin(candidate_username text, candidate_password text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.verify_login(candidate_username,candidate_password) THEN RETURN false; END IF;
  RETURN EXISTS(SELECT 1 FROM public.app_users u WHERE u.username=lower(trim(candidate_username)) AND u.is_admin);
END $$;

CREATE OR REPLACE FUNCTION public.create_growth_session(candidate_username text, candidate_password text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE account text:=lower(trim(candidate_username)); secret text; expiry timestamptz;
BEGIN
  -- Return normally on invalid credentials so failed-attempt updates commit.
  -- Raising here would roll back the limiter together with the RPC transaction.
  IF NOT public.verify_login(account,candidate_password) THEN RETURN NULL; END IF;
  SELECT clock_timestamp()+CASE WHEN u.is_admin THEN interval '12 hours' ELSE interval '30 days' END
    INTO expiry FROM public.app_users u WHERE u.username=account;
  secret:=encode(extensions.gen_random_bytes(32),'hex');
  INSERT INTO public.study_growth_sessions(token_hash,username,password_version,expires_at)
    SELECT encode(extensions.digest(secret,'sha256'),'hex'),u.username,u.password_hash,expiry
      FROM public.app_users u WHERE u.username=account;
  RETURN jsonb_build_object('token',secret,'expires_at',expiry);
END $$;

CREATE OR REPLACE FUNCTION public.require_admin(admin_username text, admin_password text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE identity jsonb:=public.study_request_identity();
BEGIN
  -- Password-only mutation RPCs must not become an alternate anonymous oracle.
  IF NOT coalesce((identity->>'admin')::boolean,false)
     OR identity->>'username' IS DISTINCT FROM lower(trim(admin_username)) THEN
    RAISE EXCEPTION 'Administrator session required' USING errcode='42501';
  END IF;
  IF NOT public.check_admin(admin_username,admin_password) THEN
    RAISE EXCEPTION 'Administrator verification failed' USING errcode='28000';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.revoke_study_session(p_token text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
  DELETE FROM public.study_growth_sessions WHERE token_hash=encode(extensions.digest(p_token,'sha256'),'hex');
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.verify_login(text,text),public.check_admin(text,text),
 public.create_growth_session(text,text),public.require_admin(text,text),public.revoke_study_session(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_login(text,text),public.check_admin(text,text),
 public.create_growth_session(text,text),public.revoke_study_session(text) TO anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.require_admin(text,text) FROM anon,authenticated;
GRANT EXECUTE ON FUNCTION public.require_admin(text,text) TO service_role;
NOTIFY pgrst,'reload schema';
