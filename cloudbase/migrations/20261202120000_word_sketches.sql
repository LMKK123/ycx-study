-- Per learner, per word hand drawn memory images.
CREATE TABLE IF NOT EXISTS public.learner_word_sketches (
  learner_id text NOT NULL DEFAULT 'ycx',
  word_id text NOT NULL REFERENCES public.words(id) ON DELETE CASCADE,
  sketch_data text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (learner_id, word_id),
  CONSTRAINT learner_word_sketches_data_url_check CHECK (
    length(sketch_data) <= 65536
    AND sketch_data ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
  )
);

CREATE INDEX IF NOT EXISTS learner_word_sketches_word_idx
  ON public.learner_word_sketches (learner_id, updated_at);

ALTER TABLE public.learner_word_sketches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS anon_all_learner_word_sketches ON public.learner_word_sketches;
DROP POLICY IF EXISTS app_session_owner ON public.learner_word_sketches;
CREATE POLICY app_session_owner ON public.learner_word_sketches
  FOR ALL TO anon, authenticated
  USING (
    learner_id = (SELECT public.study_request_identity()->>'username')
    OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean, false))
  )
  WITH CHECK (
    learner_id = (SELECT public.study_request_identity()->>'username')
    OR (SELECT coalesce((public.study_request_identity()->>'admin')::boolean, false))
  );

GRANT SELECT, INSERT, UPDATE ON public.learner_word_sketches TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
