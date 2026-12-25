-- PTC website: club resources, the links members use to prepare for a role,
-- a speech or a contest (spec "Club resources page", 25 Dec 2026). They
-- replace the Club Resources list in T360.
--
--   public.club_resources: a title, an https link, a group (category), an
--     optional note, draft or shown, and the order inside its group. Links
--     only: Toastmasters material is never re-hosted. Admins read and write
--     (RLS admin_all, audited). No other role has a policy, so members and
--     visitors read no row of the table itself.
--   public.member_club_resources(): the shown ones, for a signed-in login
--     linked to a person. Anyone else signed in gets none; anon may not call it.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

create table if not exists public.club_resources (
  id          uuid primary key default gen_random_uuid(),
  category    text not null
              constraint club_resources_category_check
              check (category in ('speeches', 'meeting_roles', 'evaluation', 'speaking_skills', 'contests', 'other')),
  title       text not null
              constraint club_resources_title_check
              check (char_length(title) <= 150 and btrim(title) <> ''),
  url         text not null
              constraint club_resources_url_check
              check (char_length(url) <= 1000 and url ~ '^https://[^[:space:]/@]+(/[^[:space:]]*)?$'),
  note        text
              constraint club_resources_note_check check (char_length(note) <= 300),
  sort_order  integer not null default 0,
  published   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
revoke all on table public.club_resources from public, anon, authenticated;
alter table public.club_resources enable row level security;
grant select, insert, update, delete on table public.club_resources to authenticated;
drop policy if exists admin_all on public.club_resources;
create policy admin_all on public.club_resources for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.club_resources
  for each row execute function private.set_updated_at();
drop trigger if exists audit_row_change on public.club_resources;
create trigger audit_row_change after insert or update or delete on public.club_resources
  for each row execute function private.audit_row_change();
comment on table public.club_resources is
  'Links for members (videos, forms, guides). Admins; linked members read the shown ones through member_club_resources(). Never public.';

create or replace function public.member_club_resources()
returns table (id uuid, category text, title text, url text, note text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.category, r.title, r.url, r.note
    from public.club_resources r
   where r.published
     and exists (select 1 from public.people p
                  where p.auth_user_id = (select auth.uid())
                    and (select auth.uid()) is not null)
   order by r.sort_order, r.created_at, r.id;
$$;
revoke all on function public.member_club_resources() from public, anon, authenticated;
grant execute on function public.member_club_resources() to authenticated;

-- Assertions: fail loudly if anything above did not land as intended. ---------

do $$
begin
  if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'public.club_resources'::regclass) then
    raise exception 'club_resources_assert: RLS is off';
  end if;
  if (select pg_catalog.count(*) from pg_catalog.pg_policy p where p.polrelid = 'public.club_resources'::regclass) <> 1 then
    raise exception 'club_resources_assert: expected the admin policy only';
  end if;
  if pg_catalog.has_table_privilege('anon', 'public.club_resources', 'select,insert,update,delete,truncate')
     or pg_catalog.has_function_privilege('anon', 'public.member_club_resources()', 'execute') then
    raise exception 'club_resources_assert: anon has rights it must not have';
  end if;
end;
$$;
