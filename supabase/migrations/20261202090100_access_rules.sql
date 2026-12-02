-- PTC website: access rules.
-- anon gets nothing on any table. A logged-in user gets table access
-- only through RLS policies that require a row in admin_users.
-- Visitors use the SECURITY DEFINER "doors" in later migrations.

-- New tables and functions in public start with no API access, so a
-- future migration cannot expose something by forgetting a revoke.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

-- Table privileges and RLS on every table.
do $$
declare t text;
begin
  foreach t in array array[
    'site_settings', 'people', 'admin_users', 'officer_terms', 'meetings', 'meeting_guests',
    'awards', 'photos', 'milestones', 'testimonials', 'newsletters', 'faqs',
    'guestbook_entries', 'guest_registrations', 'rsvps', 'contact_messages', 'audit_log'] loop
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

alter table private.form_rate_limits enable row level security;
alter table private.app_secrets enable row level security;
revoke all on table private.form_rate_limits, private.app_secrets from public;

-- Is the caller an admin? Used by every admin policy.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_users a where a.user_id = (select auth.uid())
  );
$$;
revoke all on function public.is_admin() from public, anon, authenticated;
grant execute on function public.is_admin() to authenticated, service_role;

-- Admin CRUD on the managed tables.
do $$
declare t text;
begin
  foreach t in array array[
    'site_settings', 'people', 'officer_terms', 'meetings', 'meeting_guests',
    'awards', 'photos', 'milestones', 'testimonials', 'newsletters', 'faqs',
    'guestbook_entries', 'guest_registrations', 'rsvps', 'contact_messages'] loop
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format(
      'create policy admin_all on public.%I for all to authenticated
         using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end;
$$;

-- admin_users: admins read, add and remove admins (no in-place edits).
grant select, insert, delete on table public.admin_users to authenticated;
create policy admin_select on public.admin_users for select to authenticated
  using ((select public.is_admin()));
create policy admin_insert on public.admin_users for insert to authenticated
  with check ((select public.is_admin()));
create policy admin_delete on public.admin_users for delete to authenticated
  using ((select public.is_admin()));

-- audit_log: admins read; only triggers write.
grant select on table public.audit_log to authenticated;
create policy admin_select on public.audit_log for select to authenticated
  using ((select public.is_admin()));

-- The last admin cannot be removed. The lock serialises concurrent
-- removals; the check runs after the statement with a fresh snapshot.
create or replace function private.admin_users_lock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.admin_users'));
  return null;
end;
$$;
revoke all on function private.admin_users_lock() from public;

create or replace function private.admin_users_keep_one()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.admin_users) then
    raise exception 'last_admin'
      using errcode = 'P0001', detail = 'At least one admin must remain. Add another admin first.';
  end if;
  return null;
end;
$$;
revoke all on function private.admin_users_keep_one() from public;

create trigger admin_users_lock before delete on public.admin_users
  for each statement execute function private.admin_users_lock();
create trigger admin_users_keep_one after delete on public.admin_users
  for each statement execute function private.admin_users_keep_one();

-- Guestbook review: record who changed the status and when.
create or replace function private.guestbook_set_reviewer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.reviewed_by := auth.uid();
    new.reviewed_at := pg_catalog.now();
  end if;
  return new;
end;
$$;
revoke all on function private.guestbook_set_reviewer() from public;

create trigger guestbook_set_reviewer before update of status on public.guestbook_entries
  for each row execute function private.guestbook_set_reviewer();

-- Audit: one row per changed row, with column names but never values.
-- insert: columns given a value; update: columns whose value changed
-- (no-op updates are skipped); delete: columns that held a value.
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_j jsonb;
  old_j jsonb;
  row_j jsonb;
  cols  text[];
begin
  if tg_op <> 'DELETE' then new_j := pg_catalog.to_jsonb(new); end if;
  if tg_op <> 'INSERT' then old_j := pg_catalog.to_jsonb(old); end if;
  row_j := coalesce(new_j, old_j);

  select coalesce(array_agg(a.attname::text order by a.attnum), '{}')
    into cols
    from pg_catalog.pg_attribute a
   where a.attrelid = tg_relid
     and a.attnum > 0
     and not a.attisdropped
     and a.attname not in ('created_at', 'updated_at')
     and case tg_op
           when 'INSERT' then new_j -> a.attname <> 'null'::jsonb
           when 'UPDATE' then (new_j -> a.attname) is distinct from (old_j -> a.attname)
           else old_j -> a.attname <> 'null'::jsonb
         end;

  if tg_op = 'UPDATE' and cols = '{}' then
    return null;
  end if;

  insert into public.audit_log (actor, table_name, row_id, action, changed_columns)
  values (
    auth.uid(),
    tg_table_name,
    coalesce(row_j ->> 'id', row_j ->> 'user_id', row_j ->> 'key'),
    pg_catalog.lower(tg_op),
    cols
  );
  return null;
end;
$$;
revoke all on function private.audit_row_change() from public;

do $$
declare t text;
begin
  foreach t in array array[
    'site_settings', 'people', 'admin_users', 'officer_terms', 'meetings', 'meeting_guests',
    'awards', 'photos', 'milestones', 'testimonials', 'newsletters', 'faqs',
    'guestbook_entries', 'guest_registrations', 'rsvps', 'contact_messages'] loop
    execute format(
      'create trigger audit_row_change after insert or update or delete on public.%I
         for each row execute function private.audit_row_change()', t);
  end loop;
end;
$$;
