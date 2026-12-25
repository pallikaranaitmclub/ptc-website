-- PTC website: the member role report for the VPE (admin only).
--
-- One new function, no table, no column, and no existing function is
-- replaced. Roles are counted from private.person_history, so the report
-- always agrees with "My history" and "Club history", also when that
-- function learns a new source (the imported T360 history).
--
-- public.admin_role_report() (SECURITY DEFINER, admins only), jsonb:
--   today, three_from, six_from: India dates; a period runs from its first
--     date up to and including today.
--   members: every person of kind 'member' by name: id, name, last_role_on
--     (their newest role of any age, or null) and roles (meeting_date and
--     kind, one entry for each role since six_from).
--   meetings: the published meetings since six_from whose date has come:
--     number, meeting_date and has_roles (whether the website knows who took
--     any role there), so the page can say how complete the counts are.
--   unlinked: booked T360 roles since six_from that are linked to nobody
--     (t360_name, meeting_date), on dates without a website-booked meeting.
--     Retention clears t360_name after 3 months, so it may be null.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: create or replace.

set local lock_timeout = '3s';

create or replace function public.admin_role_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (pg_catalog.now() at time zone 'Asia/Kolkata')::date;
  v_three date := (v_today - interval '3 months')::date;
  v_six date := (v_today - interval '6 months')::date;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return pg_catalog.jsonb_build_object(
    'today', v_today, 'three_from', v_three, 'six_from', v_six,
    'members', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', p.id, 'name', p.full_name, 'last_role_on', h.last_on, 'roles', h.roles)
               order by pg_catalog.lower(p.full_name), p.id)
        from public.people p
        cross join lateral (
          select pg_catalog.max((r ->> 'meeting_date')::date) as last_on,
                 coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('meeting_date', r -> 'meeting_date', 'kind', r -> 'kind'))
                            filter (where (r ->> 'meeting_date')::date >= v_six), '[]'::jsonb) as roles
            from pg_catalog.jsonb_array_elements(private.person_history(p.id) -> 'roles') r) h
       where p.kind = 'member'), '[]'::jsonb),
    'meetings', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'number', m.number, 'meeting_date', d.on_date,
               'has_roles', case when m.role_booking = 'site'
                 then exists (select 1 from public.meeting_role_slots s
                               where s.meeting_id = m.id and (s.person_id is not null or s.guest_name is not null))
                 else exists (select 1 from public.t360_meetings t
                                join public.meeting_roles r on r.t360_meeting_id = t.t360_meeting_id
                               where t.meeting_date = d.on_date and r.status = 'booked') end)
               order by m.starts_at desc, m.number desc)
        from public.meetings m
        cross join lateral (select (m.starts_at at time zone 'Asia/Kolkata')::date as on_date) d
       where m.status = 'published' and d.on_date between v_six and v_today), '[]'::jsonb),
    'unlinked', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('t360_name', r.t360_name, 'meeting_date', t.meeting_date)
               order by t.meeting_date desc, pg_catalog.lower(r.t360_name), r.role_name)
        from public.meeting_roles r
        join public.t360_meetings t on t.t360_meeting_id = r.t360_meeting_id
       where r.status = 'booked' and r.person_id is null
         and t.meeting_date between v_six and v_today
         and not exists (select 1 from public.meetings m
                          where m.status = 'published' and m.role_booking = 'site'
                            and (m.starts_at at time zone 'Asia/Kolkata')::date = t.meeting_date)), '[]'::jsonb));
end;
$$;
revoke all on function public.admin_role_report() from public, anon, authenticated;
grant execute on function public.admin_role_report() to authenticated;
