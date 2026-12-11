-- PTC website: the role board. Roles of each meeting, copied from T360.
-- Spec: role board, Phase 1 (decisions confirmed by Suresh on 11 Dec 2026).
--
--   people.t360_name: the person's name as T360 shows it (admin only).
--     Unique ignoring case and extra spaces, so one T360 name links one
--     person. Never returned by a public read door.
--   t360_meetings: one row per T360 meeting (its India date, number,
--     times and agenda link). Admin only.
--   meeting_roles: the roles of each T360 meeting, open or booked, with
--     the raw T360 name of whoever booked it and the linked person, if any.
--     Admin only.
--   t360_sync_runs: one row per call of the write door, good or refused
--     (time, outcome, counts, a short error code; never T360 text or
--     names). A system log: admins may read it, nobody writes it through
--     the API, no audit trigger.
--
-- Write door t360_apply_snapshot(p_secret, p_snapshot): called by the
-- scheduled sync with the anon key and the sync secret (only its sha256
-- hash is stored, in private.app_secrets as 't360_sync'). It checks the
-- secret, validates the whole snapshot, then applies it in its own
-- transaction, or refuses all of it. It never raises for an expected
-- failure, so the run row is always kept.
--
-- Read door public_meeting_roles(p_number): the roles of the T360 meeting
-- on the India date of a published site meeting, only when that date has
-- exactly one published site meeting and exactly one T360 meeting. A name
-- only for a booked role linked to a person with consent_profile.
--
-- Retention (private.run_retention, replaced in place): T360 names are
-- cleared 3 months after the meeting date; sync runs are deleted after
-- 90 days.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

-- people.t360_name ---------------------------------------------------

alter table public.people
  add column if not exists t360_name text
    constraint people_t360_name_check
      check (char_length(t360_name) <= 100 and t360_name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]');

create unique index if not exists people_t360_name_key
  on public.people (lower(regexp_replace(btrim(t360_name), '\s+', ' ', 'g')))
  where t360_name is not null;

comment on column public.people.t360_name is
  'The person''s name as T360 shows it, up to 100 characters. Links their T360 bookings (case and extra spaces ignored). Admin only.';

-- Tables -------------------------------------------------------------

create table if not exists public.t360_meetings (
  t360_meeting_id  uuid primary key,
  meeting_date     date not null,          -- the India date as T360 gives it
  t360_number      integer check (t360_number > 0),
  start_time       time,
  end_time         time,
  agenda_url       text check (agenda_url ~ '^https://app\.t360\.in/weblogin/pallikaranai-toastmasters-club/agenda/[0-9]{1,6}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
-- No unique date: two T360 meetings on one date are kept, and the read
-- door then shows neither.
revoke all on table public.t360_meetings from public, anon, authenticated;
alter table public.t360_meetings enable row level security;
create index if not exists t360_meetings_date_idx on public.t360_meetings (meeting_date);

create table if not exists public.meeting_roles (
  id               uuid primary key default gen_random_uuid(),
  t360_role_id     uuid not null unique,
  t360_meeting_id  uuid not null references public.t360_meetings (t360_meeting_id) on delete cascade,
  role_name        text not null
                   check (char_length(btrim(role_name)) between 1 and 80
                          and role_name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  classification   text
                   check (char_length(classification) <= 80
                          and classification !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  status           text not null check (status in ('open', 'booked')),
  t360_name        text
                   check (char_length(t360_name) <= 100
                          and t360_name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  person_id        uuid references public.people (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint meeting_roles_open_has_no_name check (status = 'booked' or t360_name is null)
);
revoke all on table public.meeting_roles from public, anon, authenticated;
alter table public.meeting_roles enable row level security;
create index if not exists meeting_roles_meeting_idx on public.meeting_roles (t360_meeting_id);
create index if not exists meeting_roles_person_idx on public.meeting_roles (person_id);

create table if not exists public.t360_sync_runs (
  id          bigint generated always as identity primary key,
  ran_at      timestamptz not null default now(),
  outcome     text not null check (outcome in ('ok', 'refused', 'unauthorized')),
  meetings    integer not null default 0,
  roles       integer not null default 0,
  error_code  text check (error_code ~ '^[a-z_]{1,40}$')
);
revoke all on table public.t360_sync_runs from public, anon, authenticated;
alter table public.t360_sync_runs enable row level security;
create index if not exists t360_sync_runs_ran_at_idx on public.t360_sync_runs (ran_at);

comment on table public.t360_meetings is 'T360 meetings copied by the sync (t360_apply_snapshot). Admin only.';
comment on table public.meeting_roles is 'Roles of each T360 meeting, copied by the sync. t360_name is the raw T360 name. Admin only.';
comment on table public.t360_sync_runs is 'One row per sync call: time, outcome, counts, error code. Never names. Admins read only.';

-- Access: admins only, like the other admin tables. --------------------

do $$
declare t text;
begin
  foreach t in array array['t360_meetings', 'meeting_roles'] loop
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format(
      'create policy admin_all on public.%I for all to authenticated
         using ((select public.is_admin())) with check ((select public.is_admin()))', t);
    execute format(
      'create or replace trigger set_updated_at before update on public.%I
         for each row execute function private.set_updated_at()', t);
    execute format(
      'create or replace trigger audit_row_change after insert or update or delete on public.%I
         for each row execute function private.audit_row_change()', t);
  end loop;
end;
$$;

-- The run log: admins read; only the write door writes.
grant select on table public.t360_sync_runs to authenticated;
drop policy if exists admin_select on public.t360_sync_runs;
create policy admin_select on public.t360_sync_runs for select to authenticated
  using ((select public.is_admin()));

-- Audit rows name a T360 meeting by its T360 id (t360_meetings has no
-- column called id). Otherwise the same function as before.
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
    coalesce(row_j ->> 'id', row_j ->> 'user_id', row_j ->> 'key', row_j ->> 't360_meeting_id'),
    pg_catalog.lower(tg_op),
    cols
  );
  return null;
end;
$$;
revoke all on function private.audit_row_change() from public;

-- Helpers (schema private, not callable through the API) -------------

-- T360 text as stored: trimmed, inner whitespace collapsed to one space.
create or replace function private.t360_clean(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.regexp_replace(pg_catalog.btrim(p_value), '\s+', ' ', 'g');
$$;

-- Checks one optional text field of the snapshot. Returns an error code,
-- or null when the field is null or text within p_max characters (after
-- cleaning) with no control characters and none of the format characters
-- that hide or reorder text (zero-width and direction marks U+200B to
-- U+200F, bidi embeddings and overrides U+202A to U+202E, bidi isolates
-- U+2066 to U+2069). p_required: empty is an error.
create or replace function private.t360_text_error(p_value jsonb, p_code text, p_max integer, p_required boolean)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  if p_value is null or pg_catalog.jsonb_typeof(p_value) = 'null' then
    return case when p_required then p_code end;
  end if;
  if pg_catalog.jsonb_typeof(p_value) <> 'string' then
    return p_code;
  end if;
  v := p_value #>> '{}';
  if v ~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]' then
    return 'control_chars';
  end if;
  v := private.t360_clean(v);
  if (p_required and v = '') or pg_catalog.char_length(v) > p_max then
    return p_code;
  end if;
  return null;
end;
$$;

-- Validates a whole snapshot. Returns the first error code found, or null
-- when every meeting and role is valid. Never raises.
create or replace function private.t360_snapshot_error(p_snapshot jsonb)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  uuid_re constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  time_re constant text := '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$';
  url_re  constant text := '^https://app\.t360\.in/weblogin/pallikaranai-toastmasters-club/agenda/[0-9]{1,6}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  m        jsonb;
  r        jsonb;
  k        text;
  v        text;
  err      text;
  d        date;
  dates    date[] := '{}';
  mids     uuid[] := '{}';
  rids     uuid[] := '{}';
  n_roles  integer;
begin
  if p_snapshot is null or pg_catalog.jsonb_typeof(p_snapshot) <> 'object'
     or pg_catalog.jsonb_typeof(p_snapshot -> 'meetings') is distinct from 'array' then
    return 'bad_shape';
  end if;
  if pg_catalog.jsonb_array_length(p_snapshot -> 'meetings') > 10 then
    return 'too_many_meetings';
  end if;

  for m in select e from pg_catalog.jsonb_array_elements(p_snapshot -> 'meetings') e loop
    if pg_catalog.jsonb_typeof(m) <> 'object'
       or pg_catalog.jsonb_typeof(m -> 'roles') is distinct from 'array' then
      return 'bad_shape';
    end if;

    -- id
    if pg_catalog.jsonb_typeof(m -> 't360_meeting_id') is distinct from 'string'
       or (m ->> 't360_meeting_id') !~ uuid_re then
      return 'bad_id';
    end if;
    if (m ->> 't360_meeting_id')::uuid = any (mids) then
      return 'duplicate_meeting_id';
    end if;
    mids := mids || (m ->> 't360_meeting_id')::uuid;

    -- date
    if pg_catalog.jsonb_typeof(m -> 'date') is distinct from 'string'
       or (m ->> 'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      return 'bad_date';
    end if;
    begin
      d := (m ->> 'date')::date;
    exception when others then
      return 'bad_date';
    end;
    if pg_catalog.to_char(d, 'YYYY-MM-DD') <> (m ->> 'date') then
      return 'bad_date';
    end if;
    if d = any (dates) then
      return 'duplicate_date';
    end if;
    dates := dates || d;

    -- number: a positive integer that fits the column, or null
    if coalesce(pg_catalog.jsonb_typeof(m -> 'number'), 'null') <> 'null'
       and (pg_catalog.jsonb_typeof(m -> 'number') <> 'number'
            or (m ->> 'number') !~ '^[0-9]{1,9}$'
            or (m ->> 'number')::integer < 1) then
      return 'bad_number';
    end if;

    -- times
    foreach k in array array['start_time', 'end_time'] loop
      if coalesce(pg_catalog.jsonb_typeof(m -> k), 'null') <> 'null'
         and (pg_catalog.jsonb_typeof(m -> k) <> 'string' or (m ->> k) !~ time_re) then
        return 'bad_time';
      end if;
    end loop;

    -- agenda link
    if coalesce(pg_catalog.jsonb_typeof(m -> 'agenda_url'), 'null') <> 'null'
       and (pg_catalog.jsonb_typeof(m -> 'agenda_url') <> 'string' or (m ->> 'agenda_url') !~ url_re) then
      return 'bad_agenda_url';
    end if;

    -- roles
    n_roles := pg_catalog.jsonb_array_length(m -> 'roles');
    if n_roles = 0 then
      return 'no_roles';
    end if;
    if n_roles > 80 then
      return 'too_many_roles';
    end if;
    for r in select e from pg_catalog.jsonb_array_elements(m -> 'roles') e loop
      if pg_catalog.jsonb_typeof(r) <> 'object' then
        return 'bad_shape';
      end if;
      if pg_catalog.jsonb_typeof(r -> 't360_role_id') is distinct from 'string'
         or (r ->> 't360_role_id') !~ uuid_re then
        return 'bad_id';
      end if;
      if (r ->> 't360_role_id')::uuid = any (rids) then
        return 'duplicate_role_id';
      end if;
      rids := rids || (r ->> 't360_role_id')::uuid;

      err := coalesce(private.t360_text_error(r -> 'role', 'bad_role', 80, true),
                      private.t360_text_error(r -> 'classification', 'bad_classification', 80, false),
                      private.t360_text_error(r -> 'assigned_to', 'bad_assigned_to', 100, false));
      if err is not null then
        return err;
      end if;

      if pg_catalog.jsonb_typeof(r -> 'status') is distinct from 'string'
         or (r ->> 'status') not in ('open', 'booked') then
        return 'bad_status';
      end if;
    end loop;
  end loop;

  return null;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'private.t360_clean(text)', 'private.t360_text_error(jsonb, text, integer, boolean)',
    'private.t360_snapshot_error(jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;

-- Write door ---------------------------------------------------------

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
                                       'deleted', v_deleted, 'linked', v_linked);
end;
$$;
revoke all on function public.t360_apply_snapshot(text, jsonb) from public, anon, authenticated;
grant execute on function public.t360_apply_snapshot(text, jsonb) to anon, service_role;

-- Read door ----------------------------------------------------------

create or replace function public.public_meeting_roles(p_number integer)
returns table (role_name text, classification text, status text, display_name text,
               agenda_url text, last_synced_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with site as (
    select (m.starts_at at time zone 'Asia/Kolkata')::date as india_date
      from public.meetings m
     where m.status = 'published' and m.number = p_number),
  matched as (
    select t.t360_meeting_id, t.agenda_url
      from site s
      join public.t360_meetings t on t.meeting_date = s.india_date
     where (select pg_catalog.count(*) from public.meetings m2
             where m2.status = 'published'
               and (m2.starts_at at time zone 'Asia/Kolkata')::date = s.india_date) = 1
       and (select pg_catalog.count(*) from public.t360_meetings t2
             where t2.meeting_date = s.india_date) = 1)
  select r.role_name,
         r.classification,
         r.status,
         case when r.status = 'booked' and p.consent_profile then p.full_name end,
         mt.agenda_url,
         (select pg_catalog.max(sr.ran_at) from public.t360_sync_runs sr where sr.outcome = 'ok')
    from matched mt
    join public.meeting_roles r on r.t360_meeting_id = mt.t360_meeting_id
    left join public.people p on p.id = r.person_id
   order by r.role_name, r.t360_role_id;
$$;
revoke all on function public.public_meeting_roles(integer) from public, anon, authenticated;
grant execute on function public.public_meeting_roles(integer) to anon, authenticated, service_role;

-- Retention ----------------------------------------------------------
-- As before, plus: T360 names cleared 3 months after the meeting's India
-- date (the role itself and its linked person stay), and sync runs
-- deleted after 90 days.

create or replace function private.run_retention()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_guests    integer;
  v_contacts  integer;
  v_rsvps     integer;
  v_guestbook integer;
  v_audit     integer;
  v_limits    integer;
  v_t360      integer;
  v_runs      integer;
begin
  delete from public.guest_registrations
   where created_at < pg_catalog.now() - interval '12 months';
  get diagnostics v_guests = row_count;

  delete from public.contact_messages
   where created_at < pg_catalog.now() - interval '12 months';
  get diagnostics v_contacts = row_count;

  delete from public.rsvps r
   using public.meetings m
   where m.id = r.meeting_id
     and coalesce(m.ends_at, m.starts_at) < pg_catalog.now() - interval '3 months';
  get diagnostics v_rsvps = row_count;

  delete from public.guestbook_entries
   where status = 'rejected'
     and coalesce(reviewed_at, created_at) < pg_catalog.now() - interval '3 months';
  get diagnostics v_guestbook = row_count;

  delete from public.audit_log
   where at < pg_catalog.now() - interval '24 months';
  get diagnostics v_audit = row_count;

  delete from private.form_rate_limits
   where created_at < pg_catalog.now() - interval '1 day';
  get diagnostics v_limits = row_count;

  update public.meeting_roles r
     set t360_name = null
    from public.t360_meetings t
   where t.t360_meeting_id = r.t360_meeting_id
     and r.t360_name is not null
     and t.meeting_date < (pg_catalog.now() at time zone 'Asia/Kolkata')::date - interval '3 months';
  get diagnostics v_t360 = row_count;

  delete from public.t360_sync_runs
   where ran_at < pg_catalog.now() - interval '90 days';
  get diagnostics v_runs = row_count;

  return pg_catalog.jsonb_build_object(
    'guest_registrations', v_guests, 'contact_messages', v_contacts,
    'rsvps', v_rsvps, 'guestbook_entries', v_guestbook, 'audit_log', v_audit,
    'form_rate_limits', v_limits, 't360_names_cleared', v_t360, 't360_sync_runs', v_runs);
end;
$$;
revoke all on function private.run_retention() from public;
