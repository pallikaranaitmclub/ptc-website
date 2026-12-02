-- PTC website: newsletter files stay private until the issue is published.
-- Club decision: a draft issue's PDF and cover live in private-media.
-- Publishing moves them to public-media; unpublishing moves them back.
--
-- 1. A draft issue cannot point at public-media (check constraint), so the
--    storage policies of 20261202090400_storage.sql, which accept a
--    public-media file only while a newsletter row points at it, now accept
--    it only for a published issue.
-- 2. Like people and photos, a published issue cannot be unpublished, change
--    a file path or be deleted while a public-media file it points at still
--    exists: PT409 move_or_delete_public_file_first.
--
-- Order for the admin app:
--   publish:   1. save the row published, with 'public-media/<name>' paths
--              2. move the files from private-media to those names
--   unpublish: 1. move the files to private-media (or delete them)
--              2. then unpublish, change the paths or delete the row

set local lock_timeout = '10s';

alter table public.newsletters
  add constraint newsletters_public_needs_published
  check (published
         or ((pdf_path is null or pdf_path like 'private-media/%')
             and (cover_path is null or cover_path like 'private-media/%')));

-- Reads storage.objects with the owner's rights (the storage migration
-- checked that this role sees every file).
create or replace function private.guard_newsletter_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paths text[];
  v_path  text;
begin
  if tg_op = 'DELETE' or (old.published and not new.published) then
    v_paths := array[old.pdf_path, old.cover_path];
  else
    v_paths := array[
      case when new.pdf_path is distinct from old.pdf_path then old.pdf_path end,
      case when new.cover_path is distinct from old.cover_path then old.cover_path end];
  end if;

  foreach v_path in array v_paths
  loop
    if v_path like 'public-media/%' and exists (
         select 1 from storage.objects o
          where o.bucket_id = 'public-media' and o.name = pg_catalog.substr(v_path, 14)) then
      raise exception 'move_or_delete_public_file_first'
        using errcode = 'PT409',
              detail = 'This issue''s file is still in public-media.',
              hint = 'Move the file to private-media or delete it, then change or delete the issue.';
    end if;
  end loop;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_newsletter_files() from public;

create trigger guard_newsletter_files before update or delete on public.newsletters
  for each row execute function private.guard_newsletter_files();
