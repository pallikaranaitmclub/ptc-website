-- PTC website: the T360 sync also adds upcoming meetings the site is missing.
-- Asked for by Suresh on 15 Dec 2026 (Meeting #105 was in T360 but not on
-- the site, so the home page showed no next meeting).
--
-- t360_apply_snapshot is replaced in place. Everything it did before is
-- unchanged. New step, inside the same transaction: for each meeting in
-- the snapshot with a number and a start time, on an India date from today
-- on, it inserts a published site meeting titled "Meeting #<number>"
-- (kind regular, ends_at from the end time when that is later), unless the
-- site already has a meeting with that number or a meeting of any status
-- on that India date, or the snapshot has two meetings with that number or
-- on that date. It never updates or deletes a site meeting. The insert
-- fires the usual audit trigger (actor null: the sync). The answer gains
-- "created", the number of site meetings added.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again.

set local lock_timeout = '3s';

create or replace function public.t360_apply_snapshot(p_secret text, p_snapshot jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hash     text;
  v_err      text;
  v_meetings integer;
  v_roles    integer;
  v_deleted  integer;
  v_linked   integer;
  v_created  integer;
begin
  -- 1. The sync secret. No hash stored, or a different secret: refused.
  select s.secret_hash into v_hash from private.app_secrets s where s.name = 't360_sync';
  if v_hash is null or p_secret is null or p_secret = ''
     or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_secret, 'UTF8')), 'hex') <> v_hash then
    -- Log at most 30 wrong-secret calls an hour, so the public anon key alone cannot fill the log.
    -- The count and the insert happen under one lock, so calls at the same moment cannot pass
    -- the cap together; a call that finds the lock taken is refused without a log row and
    -- never waits.
    if pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('ptc.t360_unauth_log')) then
      if (select pg_catalog.count(*) from public.t360_sync_runs r
           where r.outcome = 'unauthorized' and r.ran_at > pg_catalog.now() - interval '1 hour') < 30 then
        insert into public.t360_sync_runs (outcome, error_code) values ('unauthorized', 'bad_secret');
      end if;
    end if;
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'bad_secret');
  end if;

  -- One sync at a time.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ptc.t360_apply_snapshot'));

  -- 2. The whole snapshot, before anything is written.
  v_err := private.t360_snapshot_error(p_snapshot);
  if v_err is not null then
    insert into public.t360_sync_runs (outcome, error_code) values ('refused', v_err);
    return pg_catalog.jsonb_build_object('ok', false, 'error', v_err);
  end if;

  -- 3. Apply. Any unexpected error undoes the whole apply and is logged
  --    with a fixed code (never the database's message, which could quote
  --    T360 text).
  begin
    with src as (
      select (m ->> 't360_meeting_id')::uuid as mid,
             (m ->> 'date')::date as meeting_date,
             (m ->> 'number')::integer as num,
             (m ->> 'start_time')::time as start_time,
             (m ->> 'end_time')::time as end_time,
             m ->> 'agenda_url' as agenda_url
        from pg_catalog.jsonb_array_elements(p_snapshot -> 'meetings') m)
    insert into public.t360_meetings as t
           (t360_meeting_id, meeting_date, t360_number, start_time, end_time, agenda_url)
    select s.mid, s.meeting_date, s.num, s.start_time, s.end_time, s.agenda_url from src s
    on conflict (t360_meeting_id) do update
       set meeting_date = excluded.meeting_date, t360_number = excluded.t360_number,
           start_time = excluded.start_time, end_time = excluded.end_time, agenda_url = excluded.agenda_url
     where (t.meeting_date, t.t360_number, t.start_time, t.end_time, t.agenda_url)
           is distinct from
           (excluded.meeting_date, excluded.t360_number, excluded.start_time, excluded.end_time, excluded.agenda_url);
    v_meetings := pg_catalog.jsonb_array_length(p_snapshot -> 'meetings');

    -- Site meetings T360 has and the site does not: an upcoming T360
    -- meeting with a number and a start time, on an India date from today
    -- on, gets a published site meeting "Meeting #<number>", unless the
    -- site already has a meeting with that number or any meeting (draft
    -- or published) on that India date. Never changes or removes a site
    -- meeting. Theme, guests and photos stay with the admins.
    with src as (
      select (m ->> 'date')::date as meeting_date,
             (m ->> 'number')::integer as num,
             (m ->> 'start_time')::time as start_time,
             (m ->> 'end_time')::time as end_time
        from pg_catalog.jsonb_array_elements(p_snapshot -> 'meetings') m),
    todo as (
      select s.num,
             (s.meeting_date + s.start_time) at time zone 'Asia/Kolkata' as starts_at,
             case when s.end_time > s.start_time
                  then (s.meeting_date + s.end_time) at time zone 'Asia/Kolkata' end as ends_at
        from src s
       where s.num is not null
         and s.start_time is not null
         and s.meeting_date >= (pg_catalog.now() at time zone 'Asia/Kolkata')::date
         and not exists (select 1 from public.meetings x where x.number = s.num)
         and not exists (select 1 from public.meetings x
                          where (x.starts_at at time zone 'Asia/Kolkata')::date = s.meeting_date)
         -- two T360 meetings with one number or on one date: create neither
         and (select pg_catalog.count(*) from src s2
               where s2.num = s.num or s2.meeting_date = s.meeting_date) = 1)
    insert into public.meetings (number, title, starts_at, ends_at, status, kind)
    select t.num, 'Meeting #' || t.num, t.starts_at, t.ends_at, 'published', 'regular' from todo t
    on conflict (number) do nothing;
    get diagnostics v_created = row_count;

    -- Roles of the snapshot's meetings that T360 no longer has.
    delete from public.meeting_roles mr
     where mr.t360_meeting_id in (
             select (m ->> 't360_meeting_id')::uuid
               from pg_catalog.jsonb_array_elements(p_snapshot -> 'meetings') m)
       and mr.t360_role_id not in (
             select (r ->> 't360_role_id')::uuid
               from pg_catalog.jsonb_array_elements(p_snapshot -> 'meetings') m,
                    pg_catalog.jsonb_array_elements(m -> 'roles') r);
    get diagnostics v_deleted = row_count;

    with src as (
      select (r ->> 't360_role_id')::uuid as rid,
             (m ->> 't360_meeting_id')::uuid as mid,
             private.t360_clean(r ->> 'role') as role_name,
             nullif(private.t360_clean(r ->> 'classification'), '') as classification,
             r ->> 'status' as status,
             case when r ->> 'status' = 'booked'
                  then nullif(private.t360_clean(r ->> 'assigned_to'), '') end as t360_name
        from pg_catalog.jsonb_array_elements(p_snapshot -> 'meetings') m,
             pg_catalog.jsonb_array_elements(m -> 'roles') r)
    insert into public.meeting_roles as mr
           (t360_role_id, t360_meeting_id, role_name, classification, status, t360_name, person_id)
    select s.rid, s.mid, s.role_name, s.classification, s.status, s.t360_name,
           (select p.id
              from public.people p
             where s.t360_name is not null
               and p.t360_name is not null
               and pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p.t360_name), '\s+', ' ', 'g'))
                 = pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(s.t360_name), '\s+', ' ', 'g')))
      from src s
    on conflict (t360_role_id) do update
       set t360_meeting_id = excluded.t360_meeting_id, role_name = excluded.role_name,
           classification = excluded.classification, status = excluded.status,
           t360_name = excluded.t360_name, person_id = excluded.person_id
     where (mr.t360_meeting_id, mr.role_name, mr.classification, mr.status, mr.t360_name, mr.person_id)
           is distinct from
           (excluded.t360_meeting_id, excluded.role_name, excluded.classification, excluded.status,
            excluded.t360_name, excluded.person_id);

    select pg_catalog.count(*)::integer,
           pg_catalog.count(*) filter (where mr.person_id is not null)::integer
      into v_roles, v_linked
      from public.meeting_roles mr
     where mr.t360_role_id in (
             select (r ->> 't360_role_id')::uuid
               from pg_catalog.jsonb_array_elements(p_snapshot -> 'meetings') m,
                    pg_catalog.jsonb_array_elements(m -> 'roles') r);
  exception when others then
    insert into public.t360_sync_runs (outcome, error_code) values ('refused', 'apply_failed');
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'apply_failed');
  end;

  insert into public.t360_sync_runs (outcome, meetings, roles) values ('ok', v_meetings, v_roles);
  return pg_catalog.jsonb_build_object('ok', true, 'meetings', v_meetings, 'roles', v_roles,
                                       'deleted', v_deleted, 'linked', v_linked, 'created', v_created);
end;
$$;
revoke all on function public.t360_apply_snapshot(text, jsonb) from public, anon, authenticated;
grant execute on function public.t360_apply_snapshot(text, jsonb) to anon, service_role;

