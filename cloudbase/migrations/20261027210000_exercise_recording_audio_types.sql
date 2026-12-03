-- Preserve private access, file size limit and all existing media formats.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY(
  SELECT DISTINCT mime
  FROM unnest(allowed_mime_types || ARRAY['audio/webm','audio/ogg']) AS mime
  ORDER BY mime
)
WHERE id = 'study-private' AND allowed_mime_types IS NOT NULL;
