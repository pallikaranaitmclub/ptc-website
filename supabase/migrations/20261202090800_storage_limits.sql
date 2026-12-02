-- PTC website: limits on the two storage buckets.
-- Storage itself refuses any upload to public-media or private-media that is
-- not a JPEG, WebP or PDF file, or that is larger than 10 MB. This holds even
-- for a signed upload URL, which works for anyone holding it until it
-- expires. The app checks smaller limits (stored pictures 5 MB) on top.
--
-- The buckets already exist on the live project (20261202090400_storage.sql),
-- so this only updates them and is safe to apply again. Other buckets are
-- not touched.

set local lock_timeout = '10s';

do $$
declare
  v_count integer;
begin
  update storage.buckets
     set allowed_mime_types = array['image/jpeg', 'image/webp', 'application/pdf'],
         file_size_limit = 10485760
   where id in ('public-media', 'private-media');
  get diagnostics v_count = row_count;
  if v_count <> 2 then
    raise exception 'ptc_buckets_missing'
      using detail = 'Expected the buckets public-media and private-media (20261202090400_storage.sql).';
  end if;
end;
$$;
