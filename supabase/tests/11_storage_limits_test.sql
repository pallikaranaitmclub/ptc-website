-- DB14 Storage bucket limits (20261202090800_storage_limits.sql). Both
-- buckets accept only JPEG, WebP and PDF files of at most 10 MB, so a
-- signed upload URL cannot be used to store anything else. The columns
-- are the real Supabase ones: allowed_mime_types text[], file_size_limit bigint.

-- (a) The columns exist with Supabase's names and types.
select tests.ok(
  (select pg_catalog.format_type(a.atttypid, a.atttypmod) from pg_catalog.pg_attribute a
    where a.attrelid = 'storage.buckets'::regclass and a.attname = 'allowed_mime_types' and not a.attisdropped) = 'text[]',
  'DB14 storage.buckets.allowed_mime_types is text[]');
select tests.ok(
  (select pg_catalog.format_type(a.atttypid, a.atttypmod) from pg_catalog.pg_attribute a
    where a.attrelid = 'storage.buckets'::regclass and a.attname = 'file_size_limit' and not a.attisdropped) = 'bigint',
  'DB14 storage.buckets.file_size_limit is bigint');

-- (b) After the migrations both buckets have the limits.
do $$
declare
  b text;
  r record;
begin
  foreach b in array array['public-media', 'private-media'] loop
    execute 'select allowed_mime_types::text as types, file_size_limit::text as size from storage.buckets where id = $1'
      into r using b;
    perform tests.ok(r.types = '{image/jpeg,image/webp,application/pdf}',
                     'DB14 ' || b || ' allows only image/jpeg, image/webp and application/pdf', coalesce(r.types, 'null'));
    perform tests.ok(r.size = '10485760', 'DB14 ' || b || ' allows files of at most 10 MB', coalesce(r.size, 'null'));
  end loop;
end $$;

-- (c) Applying the migration again (as on the live project, where the
-- buckets already exist, maybe without limits) sets the same values and
-- leaves other buckets alone.
begin;
insert into storage.buckets (id, name, public) values ('other-bucket', 'other-bucket', false);
do $$ begin
  execute 'update storage.buckets set allowed_mime_types = null, file_size_limit = null';
end $$;
set local role ptc_migrator;
\ir ../migrations/20261202090800_storage_limits.sql
reset role;
select tests.ok(
  (select count(*) from storage.buckets
    where id in ('public-media', 'private-media')
      and allowed_mime_types = array['image/jpeg', 'image/webp', 'application/pdf']
      and file_size_limit = 10485760) = 2,
  'DB14 the migration sets the limits on buckets that already exist');
\ir ../migrations/20261202090800_storage_limits.sql
select tests.ok(
  (select count(*) from storage.buckets
    where id in ('public-media', 'private-media')
      and allowed_mime_types = array['image/jpeg', 'image/webp', 'application/pdf']
      and file_size_limit = 10485760) = 2,
  'DB14 applying the migration twice gives the same limits (idempotent)');
select tests.ok(
  (select allowed_mime_types is null and file_size_limit is null from storage.buckets where id = 'other-bucket'),
  'DB14 the migration does not change other buckets');
rollback;
