-- PTC website: storage buckets and policies.
-- public-media: files anyone can fetch by URL (only consented, publishable files).
-- private-media: files only admins can read (photos awaiting consent, drafts).
-- Only admins upload, change or delete files in either bucket, and only
-- admins can list objects through the API (public URLs still work for
-- public-media without a select policy).

-- storage.objects already exists and may be in use: do not wait long for its lock.
set local lock_timeout = '10s';

insert into storage.buckets (id, name, public)
values ('public-media', 'public-media', true),
       ('private-media', 'private-media', false)
on conflict (id) do update set public = excluded.public;

drop policy if exists ptc_admin_select on storage.objects;
drop policy if exists ptc_admin_insert on storage.objects;
drop policy if exists ptc_admin_update on storage.objects;
drop policy if exists ptc_admin_delete on storage.objects;

create policy ptc_admin_select on storage.objects for select to authenticated
  using (bucket_id in ('public-media', 'private-media') and (select public.is_admin()));

create policy ptc_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('public-media', 'private-media') and (select public.is_admin()));

create policy ptc_admin_update on storage.objects for update to authenticated
  using (bucket_id in ('public-media', 'private-media') and (select public.is_admin()))
  with check (bucket_id in ('public-media', 'private-media') and (select public.is_admin()));

create policy ptc_admin_delete on storage.objects for delete to authenticated
  using (bucket_id in ('public-media', 'private-media') and (select public.is_admin()));
