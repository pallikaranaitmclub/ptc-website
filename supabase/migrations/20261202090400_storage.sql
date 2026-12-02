-- PTC website: storage buckets, policies, file guards and audit.
-- public-media: files anyone can fetch by URL. A file may be put there
--   only while a row points at it ('public-media/' || name) with consent:
--     people.photo_path   with consent_profile and consent_photo on
--     photos.storage_path with consent_confirmed on
--     newsletters.pdf_path or newsletters.cover_path
-- private-media: files only admins can read (photos awaiting consent, drafts).
-- Only admins upload, change, list or delete files in either bucket
-- (public URLs still work for public-media without a select policy).
--
-- Order for the admin app:
--   publish:  1. save the row with consent on and path 'public-media/<name>'
--             2. upload the file (or move it from private-media) to that name
--   withdraw: 1. move the file to private-media, or delete it
--             2. then remove consent, change the path or delete the row
-- Step 2 of "withdraw" is refused (PT409 move_or_delete_public_file_first)
-- while the file is still in public-media.

-- storage.objects already exists and may be in use: do not wait long for its lock.
set local lock_timeout = '10s';

-- The guards below read storage.objects with the migration role's
-- rights. They must see every file, not only what RLS shows, or they
-- would let rows go while their files stay public. Refuse otherwise.
do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles r where r.rolname = current_user and r.rolbypassrls)
     and not pg_catalog.pg_has_role(current_user,
           (select c.relowner from pg_catalog.pg_class c where c.oid = 'storage.objects'::regclass), 'USAGE') then
    raise exception 'storage_objects_not_fully_visible'
      using detail = 'The migration role needs BYPASSRLS or the rights of the owner of storage.objects.';
  end if;
end;
$$;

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

-- The exists() below runs as the admin, who can read these tables.
create policy ptc_admin_insert on storage.objects for insert to authenticated
  with check (
    (select public.is_admin())
    and (bucket_id = 'private-media'
         or (bucket_id = 'public-media'
             and exists (
               select 1 from public.people p
                where p.photo_path = 'public-media/' || objects.name and p.consent_profile and p.consent_photo
               union all
               select 1 from public.photos ph
                where ph.storage_path = 'public-media/' || objects.name and ph.consent_confirmed
               union all
               select 1 from public.newsletters n
                where 'public-media/' || objects.name in (n.pdf_path, n.cover_path)))));

-- Same rule for the new name and bucket after a rename or move.
create policy ptc_admin_update on storage.objects for update to authenticated
  using (bucket_id in ('public-media', 'private-media') and (select public.is_admin()))
  with check (
    (select public.is_admin())
    and (bucket_id = 'private-media'
         or (bucket_id = 'public-media'
             and exists (
               select 1 from public.people p
                where p.photo_path = 'public-media/' || objects.name and p.consent_profile and p.consent_photo
               union all
               select 1 from public.photos ph
                where ph.storage_path = 'public-media/' || objects.name and ph.consent_confirmed
               union all
               select 1 from public.newsletters n
                where 'public-media/' || objects.name in (n.pdf_path, n.cover_path)))));

create policy ptc_admin_delete on storage.objects for delete to authenticated
  using (bucket_id in ('public-media', 'private-media') and (select public.is_admin()));

-- A row cannot lose consent, change its path or be deleted while the
-- public-media file it points at still exists. Arguments: the path
-- column, then the consent columns that must not go from on to off.
create or replace function private.guard_public_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old  jsonb := pg_catalog.to_jsonb(old);
  v_new  jsonb;
  v_path text  := v_old ->> tg_argv[0];
  v_lost boolean := tg_op = 'DELETE';
  i      integer;
begin
  if tg_op = 'UPDATE' then
    v_new := pg_catalog.to_jsonb(new);
    v_lost := (v_new ->> tg_argv[0]) is distinct from v_path;
    for i in 1 .. tg_nargs - 1 loop
      if (v_old ->> tg_argv[i])::boolean and not coalesce((v_new ->> tg_argv[i])::boolean, false) then
        v_lost := true;
      end if;
    end loop;
  end if;

  if v_lost and v_path like 'public-media/%' and exists (
       select 1 from storage.objects o
        where o.bucket_id = 'public-media' and o.name = pg_catalog.substr(v_path, 14)) then
    raise exception 'move_or_delete_public_file_first'
      using errcode = 'PT409',
            detail = 'This row''s file is still in public-media.',
            hint = 'Move the file to private-media or delete it, then change or delete the row.';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_public_file() from public;

create trigger guard_public_file before update or delete on public.people
  for each row execute function private.guard_public_file('photo_path', 'consent_profile', 'consent_photo');
create trigger guard_public_file before update or delete on public.photos
  for each row execute function private.guard_public_file('storage_path', 'consent_confirmed');

-- Audit uploads, moves and deletes in both buckets. row_id is
-- '<bucket>/<name>' (the new one after a move); no file contents.
create or replace function private.audit_storage_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bucket text;
  v_name   text;
  v_cols   text[] := '{}';
begin
  if tg_op = 'DELETE' then
    v_bucket := old.bucket_id;
    v_name := old.name;
  else
    v_bucket := new.bucket_id;
    v_name := new.name;
  end if;

  if tg_op = 'UPDATE' then
    if not (old.bucket_id in ('public-media', 'private-media') or new.bucket_id in ('public-media', 'private-media')) then
      return null;
    end if;
    if new.bucket_id is distinct from old.bucket_id then v_cols := v_cols || 'bucket_id'::text; end if;
    if new.name is distinct from old.name then v_cols := v_cols || 'name'::text; end if;
    if new.metadata is distinct from old.metadata then v_cols := v_cols || 'metadata'::text; end if;
    if v_cols = '{}' then
      return null;
    end if;
  elsif v_bucket in ('public-media', 'private-media') then
    v_cols := array['bucket_id', 'name'];
  else
    return null;
  end if;

  insert into public.audit_log (actor, table_name, row_id, action, changed_columns)
  values (auth.uid(), 'storage.objects', v_bucket || '/' || v_name, pg_catalog.lower(tg_op), v_cols);
  return null;
end;
$$;
revoke all on function private.audit_storage_change() from public;

drop trigger if exists ptc_audit_storage_change on storage.objects;
create trigger ptc_audit_storage_change after insert or update or delete on storage.objects
  for each row execute function private.audit_storage_change();
