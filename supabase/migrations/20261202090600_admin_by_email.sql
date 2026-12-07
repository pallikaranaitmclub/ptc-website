-- PTC website: add admins by email, and list admins with their emails.
-- Admins cannot read auth.users through the API, so these two
-- admin-only functions run with the owner's rights. Each one refuses
-- (42501) unless the caller is an admin (public.is_admin()).
--
-- admin_add_by_email(p_email): finds the login whose email matches
-- (any case, spaces trimmed) and has been confirmed, and adds it to
-- admin_users with added_by = the caller. Already an admin: nothing
-- happens. No such confirmed login: PT404 'no_confirmed_user', the
-- same error for an unknown and an unconfirmed email, with no detail.
-- Returns nothing, so it never tells the caller a user id.
--
-- admin_list_admins(): every admin with their email, when they were
-- added and the email of the admin who added them.

create or replace function public.admin_add_by_email(p_email text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  if not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  select pg_catalog.array_agg(u.id)
    into v_ids
    from auth.users u
   where pg_catalog.lower(u.email) = pg_catalog.lower(pg_catalog.btrim(p_email))
     and u.email_confirmed_at is not null;

  if pg_catalog.cardinality(v_ids) is distinct from 1 then
    raise exception 'no_confirmed_user' using errcode = 'PT404';
  end if;

  -- The insert fires the audit trigger (actor = auth.uid(), the caller).
  insert into public.admin_users (user_id, added_by)
  values (v_ids[1], auth.uid())
  on conflict (user_id) do nothing;
end;
$$;
revoke all on function public.admin_add_by_email(text) from public, anon, authenticated;
grant execute on function public.admin_add_by_email(text) to authenticated;

create or replace function public.admin_list_admins()
returns table (user_id uuid, email text, added_at timestamptz, added_by_email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  return query
    select a.user_id, u.email::text, a.created_at, b.email::text
      from public.admin_users a
      left join auth.users u on u.id = a.user_id
      left join auth.users b on b.id = a.added_by
     order by a.created_at, a.user_id;
end;
$$;
revoke all on function public.admin_list_admins() from public, anon, authenticated;
grant execute on function public.admin_list_admins() to authenticated;
