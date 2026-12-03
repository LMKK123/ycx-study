CREATE SCHEMA IF NOT EXISTS study_security;
REVOKE ALL ON SCHEMA study_security FROM PUBLIC,anon,authenticated;
CREATE TABLE study_security.media_owners(object_key text NOT NULL, owner_name text, PRIMARY KEY(object_key));
ALTER TABLE study_security.media_owners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study_security.media_owners FROM PUBLIC,anon,authenticated;
INSERT INTO study_security.media_owners(object_key,owner_name) VALUES
('1785509213374-aix069-1785509401011.jpg',NULL),
('1785509213374-aix069-1785511146980-0.jpg',NULL),
('1785509213374-aix069-1785511169288-0.jpg',NULL),
('1785509213374-aix069-1785511173470-1.jpg',NULL),
('1785509213374-aix069-1785512267656-0.jpg',NULL),
('1785509213374-aix069-1785512274173-1.jpg',NULL),
('1785509213374-aix069-1785512411135-0.jpg',NULL),
('1785509213374-aix069-1785512415531-1.jpg',NULL),
('1785509309740-x9dopx-1785511188452-0.jpg','ycx'),
('1785509345300-kk0ifj-1785511217986-0.jpg','ycx'),
('1785509345300-kk0ifj-1785511225142-1.jpg','ycx'),
('1785585789675-ne66w9-d2-1785652990817-0.jpeg',NULL),
('1785585789675-ne66w9-d2-1785652991752-1.jpeg',NULL),
('1785585789675-ne66w9-d2-1785652992263-2.jpeg',NULL),
('1785585789675-ne66w9-d2-1785654246874-0.jpeg',NULL),
('1785585789675-ne66w9-d2-1785654248024-1.jpeg',NULL),
('1786310034512-msub09-1786310071780-0.jpg','ycx'),
('1786310038141-n7s7x5-1786310079349-0.jpg','ycx'),
('lzh/exercise-study-1786759232846-1786759232846-0.png','lzh'),
('lzh/exercise-study-1786759276223-1786759276223-0.png','lzh'),
('lzh/exercise-study-1786759308176-1786759308176-0.png','lzh'),
('lzh/exercise-study-1786760697622-1786760697622-0.png','lzh'),
('lzh/exercise-study-1786761330184-1786761330186-0.png','lzh'),
('new-1785928887142-1785928887142-0.png',NULL),
('ycj/1791630685191-n8jou9-1791652010990-0.jpeg','ycj'),
('ycj/1791630685191-n8jou9-1791652014628-1.jpeg','ycj'),
('ycx/1791545926846-4wpgzq-d2-1791652400628-0.jpeg','ycx'),
('ycx/1791545926846-4wpgzq-d2-1791652402118-1.jpeg','ycx'),
('ycx/1791629514970-42twzs-1791652391448-0.jpeg','ycx'),
('ycx/1791629514970-42twzs-1791652392967-1.jpeg','ycx'),
('ycx/exercise-study-1786759170790-1786759170790-0.png','ycx');
CREATE OR REPLACE FUNCTION public.study_private_media_allowed(object_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((public.study_request_identity()->>'admin')::boolean,false)
 OR (
  public.study_request_identity()->>'username' IS NOT NULL AND
  (split_part(object_key,'/',1)=(public.study_request_identity()->>'username')
   OR EXISTS (SELECT 1 FROM study_security.media_owners m WHERE m.object_key=study_private_media_allowed.object_key AND m.owner_name=(public.study_request_identity()->>'username')))
 );
$$;
REVOKE ALL ON FUNCTION public.study_private_media_allowed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.study_private_media_allowed(text) TO anon,authenticated,service_role;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('study-private','study-private',false,52428800,ARRAY['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/webm','audio/mpeg','audio/mp4','application/pdf']);
CREATE POLICY private_media_read ON storage.objects FOR SELECT TO anon,authenticated
USING(bucket_id='study-private' AND public.study_private_media_allowed(name));
CREATE POLICY private_media_insert ON storage.objects FOR INSERT TO anon,authenticated
WITH CHECK(bucket_id='study-private' AND public.study_private_media_allowed(name));
CREATE POLICY private_media_update ON storage.objects FOR UPDATE TO anon,authenticated
USING(bucket_id='study-private' AND public.study_private_media_allowed(name))
WITH CHECK(bucket_id='study-private' AND public.study_private_media_allowed(name));
CREATE POLICY private_media_delete ON storage.objects FOR DELETE TO anon,authenticated
USING(bucket_id='study-private' AND public.study_private_media_allowed(name));
NOTIFY pgrst,'reload schema';
