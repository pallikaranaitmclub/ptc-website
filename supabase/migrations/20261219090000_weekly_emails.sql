-- PTC website: weekly announcement cycle.
-- Spec "Weekly announcement cycle" (17 Dec 2026). Once a day (Vercel cron,
-- 6:30 PM India time) the server job src/app/api/cron/weekly/route.ts
-- emails members about each meeting booked on the website: "Roles
-- open" 6 days before, "Still open" 4 days before, "Add your speech
-- details" 2 days before, the final agenda 1 day before. Nothing is sent
-- until an admin turns the master switch on.
--
--   people.weekly_emails: on by default. Off when the member uses the stop
--     link in an email or turns it off on My profile. Audited (people
--     already has the audit trigger).
--   private.email_tokens: one stop-link token per person (64 hex
--     characters from two random UUIDs, 244 random bits). Made for every
--     person now and for each new person by a trigger. Not readable
--     through the API; only weekly_job_state hands it to the job.
--   site_settings 'weekly.emails_on': the master switch (JSON true or
--     false, not public). Missing means off. Admins change it like any
--     setting (RLS admin_all, audited).
--   public.weekly_email_log: one row per (meeting, message, person),
--     unique, so an email goes at most once. The job claims rows before it
--     sends ('sending', one person at a time), then marks it 'sent' or
--     'failed' with an error code. A 'failed' row, or a row left 'sending'
--     for more than 15 minutes by a run that was stopped (the route runs
--     at most 60 seconds), can be claimed again; a 'sent' row never.
--   public.weekly_email_runs: one row per run: time, outcome, counts and
--     error codes. Never names or emails.
--   Both logs: admins read; nobody writes through the API. Not audited:
--   they are system logs, like t360_sync_runs and site_visits.
--
-- Doors for the job (anon only, guarded by the job's own secret, whose
-- sha256 hash is in private.app_secrets as 'weekly_job'; until it is set
-- every call is refused with PT403 weekly_job_not_configured, and a wrong
-- secret is PT403 bad_secret). The job needs no service-role key: these
-- doors give it exactly what it needs and nothing more.
--   weekly_job_state(secret): jsonb { enabled, meetings: [every
--     published website meeting starting within 7 days, earliest first],
--     slots (with meeting_id; holder_name: the member's full name, 'Guest'
--     for a guest typed by an admin), people (members with an email and
--     the emails on, with their token), log (those meetings' send log,
--     with meeting_id and updated_at) }.
--   weekly_job_claim(secret, meeting, message, person ids): uuid[] of the
--     people claimed now: new rows, failed rows and rows left 'sending'
--     for more than 15 minutes (attempts + 1). Only
--     members with an email and the emails on; only a published website
--     meeting that has not started (else PT404 meeting_not_found).
--   weekly_job_mark(secret, meeting, message, person, ok, code): a
--     'sending' row becomes 'sent' or 'failed' (code: a short code).
--   weekly_job_record_run(secret, outcome, meeting number, message,
--     sent, failed, codes): one run row.
-- Stop link: weekly_emails_stop(token) for anon and signed-in callers.
--   true when the token is known (the emails are then off), false
--   otherwise. No login: the token is the only key.
-- My profile: member_weekly_emails() (the caller's own switch, null when
--   the login is not linked) and member_set_weekly_emails(on).
-- Test sends: admin_weekly_test_slot() for admins: true and counted when
--   the admin has sent fewer than 5 tests in 10 minutes, else false. Kept
--   in private.form_rate_limits (form 'weekly_test', the admin's user id).
--
-- Retention (private.run_retention, replaced in place): send log rows 3
-- months after their meeting, runs after 90 days.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

-- The preference -----------------------------------------------------------

alter table public.people add column if not exists weekly_emails boolean not null default true;

comment on column public.people.weekly_emails is
  'Weekly meeting emails (the weekly announcement cycle). On by default; off by the stop link or on My profile.';

-- Stop-link tokens -----------------------------------------------------------

create table if not exists private.email_tokens (
  person_id   uuid primary key references public.people (id) on delete cascade,
  token       text not null unique constraint email_tokens_token_check check (token ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz not null default now()
);
revoke all on table private.email_tokens from public, anon, authenticated;
alter table private.email_tokens enable row level security;

comment on table private.email_tokens is
  'One stop-link token per person for the weekly emails. Never readable through the API.';

create or replace function private.new_email_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '')
      || pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '');
$$;
revoke all on function private.new_email_token() from public;

create or replace function private.people_email_token()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.email_tokens (person_id, token) values (new.id, private.new_email_token())
  on conflict (person_id) do nothing;
  return null;
end;
$$;
revoke all on function private.people_email_token() from public;

drop trigger if exists people_email_token on public.people;
create trigger people_email_token after insert on public.people
  for each row execute function private.people_email_token();

insert into private.email_tokens (person_id, token)
select p.id, private.new_email_token() from public.people p
on conflict (person_id) do nothing;

-- The logs -------------------------------------------------------------------

create table if not exists public.weekly_email_log (
  id          bigint generated always as identity primary key,
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  message     text not null
              constraint weekly_email_log_message_check check (message in ('roles_open', 'still_open', 'details', 'final_agenda')),
  person_id   uuid not null references public.people (id) on delete cascade,
  status      text not null default 'sending'
              constraint weekly_email_log_status_check check (status in ('sending', 'sent', 'failed')),
  error_code  text constraint weekly_email_log_error_code_check check (error_code ~ '^[a-z0-9_]{1,40}$'),
  attempts    integer not null default 1 constraint weekly_email_log_attempts_check check (attempts between 1 and 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists weekly_email_log_once_key on public.weekly_email_log (meeting_id, message, person_id);
create index if not exists weekly_email_log_person_idx on public.weekly_email_log (person_id);
revoke all on table public.weekly_email_log from public, anon, authenticated;
alter table public.weekly_email_log enable row level security;
grant select on table public.weekly_email_log to authenticated;
drop policy if exists admin_select on public.weekly_email_log;
create policy admin_select on public.weekly_email_log for select to authenticated
  using ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.weekly_email_log
  for each row execute function private.set_updated_at();

comment on table public.weekly_email_log is
  'Weekly emails: one row per meeting, message and person, so each goes at most once. Status and error code only. Admins read only.';

create table if not exists public.weekly_email_runs (
  id              bigint generated always as identity primary key,
  ran_at          timestamptz not null default now(),
  outcome         text not null
                  constraint weekly_email_runs_outcome_check
                  check (outcome in ('ok', 'nothing_due', 'some_failed', 'partial', 'off', 'not_configured', 'failed')),
  meeting_number  integer constraint weekly_email_runs_meeting_number_check check (meeting_number > 0),
  message         text constraint weekly_email_runs_message_check
                  check (message in ('roles_open', 'still_open', 'details', 'final_agenda')),
  sent            integer not null default 0 constraint weekly_email_runs_sent_check check (sent between 0 and 10000),
  failed          integer not null default 0 constraint weekly_email_runs_failed_check check (failed between 0 and 10000),
  error_codes     text[] not null default '{}'
                  constraint weekly_email_runs_error_codes_check
                  check (cardinality(error_codes) <= 10
                         and pg_catalog.array_to_string(error_codes, ',') ~ '^([a-z0-9_]{1,40}(,[a-z0-9_]{1,40})*)?$')
);
create index if not exists weekly_email_runs_ran_at_idx on public.weekly_email_runs (ran_at);
revoke all on table public.weekly_email_runs from public, anon, authenticated;
alter table public.weekly_email_runs enable row level security;
grant select on table public.weekly_email_runs to authenticated;
drop policy if exists admin_select on public.weekly_email_runs;
create policy admin_select on public.weekly_email_runs for select to authenticated
  using ((select public.is_admin()));

comment on table public.weekly_email_runs is
  'One row per run of the weekly email job: time, outcome, counts and error codes. Never names or emails. Admins read only.';

-- Helpers ------------------------------------------------------------------------

create or replace function private.check_weekly_secret(p_secret text)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_hash text;
begin
  select s.secret_hash into v_hash from private.app_secrets s where s.name = 'weekly_job';
  if v_hash is null then
    raise exception 'weekly_job_not_configured' using errcode = 'PT403';
  end if;
  if p_secret is null or p_secret = ''
     or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_secret, 'UTF8')), 'hex') <> v_hash then
    raise exception 'bad_secret' using errcode = 'PT403';
  end if;
end;
$$;
revoke all on function private.check_weekly_secret(text) from public;

-- A person the weekly emails may go to: a member with an email and the emails on.
create or replace function private.weekly_recipient(p_person_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.people p
                  where p.id = p_person_id and p.kind = 'member' and p.weekly_emails
                    and pg_catalog.btrim(coalesce(p.email, '')) <> '');
$$;
revoke all on function private.weekly_recipient(uuid) from public;

-- Doors for the job ------------------------------------------------------------------

create or replace function public.weekly_job_state(p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  perform private.check_weekly_secret(p_secret);
  select coalesce(pg_catalog.array_agg(m.id order by m.starts_at, m.number), '{}') into v_ids
    from public.meetings m
   where m.status = 'published' and m.role_booking = 'site'
     and m.starts_at > pg_catalog.now() and m.starts_at <= pg_catalog.now() + interval '7 days';

  return pg_catalog.jsonb_build_object(
    'enabled', coalesce((select s.value = 'true'::jsonb from public.site_settings s where s.key = 'weekly.emails_on'), false),
    'meetings', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', m.id, 'number', m.number, 'title', m.title, 'theme', m.theme,
               'starts_at', m.starts_at, 'ends_at', m.ends_at,
               'venue_override', m.venue_override, 'agenda_plan', m.agenda_plan)
             order by m.starts_at, m.number)
        from public.meetings m
       where m.id = any (v_ids)), '[]'::jsonb),
    'slots', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', s.id, 'meeting_id', s.meeting_id, 'role_name', s.role_name, 'person_id', s.person_id,
               'holder_name', case when s.guest_name is not null then 'Guest' else p.full_name end,
               'guest', s.guest_name is not null,
               'speech_title', s.speech_title, 'pathways_path', s.pathways_path, 'pathways_level', s.pathways_level,
               'project', s.project, 'minutes_min', s.minutes_min, 'minutes_max', s.minutes_max,
               'word', s.word, 'idiom', s.idiom, 'quote', s.quote, 'theme', s.theme)
             order by s.meeting_id, s.role_name, s.id)
        from public.meeting_role_slots s
        left join public.people p on p.id = s.person_id
       where s.meeting_id = any (v_ids)), '[]'::jsonb),
    'people', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', p.id, 'full_name', p.full_name, 'email', pg_catalog.btrim(p.email), 'token', t.token)
             order by p.id)
        from public.people p
        join private.email_tokens t on t.person_id = p.id
       where cardinality(v_ids) > 0 and private.weekly_recipient(p.id)), '[]'::jsonb),
    'log', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'meeting_id', l.meeting_id, 'message', l.message, 'person_id', l.person_id, 'status', l.status,
               'updated_at', l.updated_at)
             order by l.id)
        from public.weekly_email_log l
       where l.meeting_id = any (v_ids)), '[]'::jsonb));
end;
$$;
revoke all on function public.weekly_job_state(text) from public, anon, authenticated;
grant execute on function public.weekly_job_state(text) to anon, service_role;

create or replace function public.weekly_job_claim(p_secret text, p_meeting_id uuid, p_message text, p_person_ids uuid[])
returns uuid[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_claimed uuid[];
begin
  perform private.check_weekly_secret(p_secret);
  if p_message is null or p_message not in ('roles_open', 'still_open', 'details', 'final_agenda') then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'message';
  end if;
  if p_person_ids is null or cardinality(p_person_ids) > 500 then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'person_ids';
  end if;
  if not exists (select 1 from public.meetings m
                  where m.id = p_meeting_id and m.status = 'published' and m.role_booking = 'site'
                    and m.starts_at > pg_catalog.now()) then
    raise exception 'meeting_not_found' using errcode = 'PT404';
  end if;

  with ins as (
    insert into public.weekly_email_log as l (meeting_id, message, person_id, status)
    select p_meeting_id, p_message, x.id, 'sending'
      from (select distinct u.id from pg_catalog.unnest(p_person_ids) u(id)) x
     where private.weekly_recipient(x.id)
    on conflict (meeting_id, message, person_id) do update
       set status = 'sending', attempts = l.attempts + 1, error_code = null
     where l.status = 'failed'
        or (l.status = 'sending' and l.updated_at < pg_catalog.now() - interval '15 minutes')
    returning l.person_id
  )
  select coalesce(pg_catalog.array_agg(ins.person_id order by pg_catalog.array_position(p_person_ids, ins.person_id)), '{}')
    into v_claimed from ins;
  return v_claimed;
end;
$$;
revoke all on function public.weekly_job_claim(text, uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.weekly_job_claim(text, uuid, text, uuid[]) to anon, service_role;

create or replace function public.weekly_job_mark(p_secret text, p_meeting_id uuid, p_message text, p_person_id uuid,
                                                  p_ok boolean, p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.check_weekly_secret(p_secret);
  if p_ok is null then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'ok';
  end if;
  if p_code is not null and p_code !~ '^[a-z0-9_]{1,40}$' then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'code';
  end if;
  update public.weekly_email_log l
     set status = case when p_ok then 'sent' else 'failed' end,
         error_code = case when p_ok then null else coalesce(p_code, 'unknown') end
   where l.meeting_id = p_meeting_id and l.message = p_message and l.person_id = p_person_id and l.status = 'sending';
end;
$$;
revoke all on function public.weekly_job_mark(text, uuid, text, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.weekly_job_mark(text, uuid, text, uuid, boolean, text) to anon, service_role;

create or replace function public.weekly_job_record_run(p_secret text, p_outcome text, p_meeting_number integer, p_message text,
                                                        p_sent integer, p_failed integer, p_codes text[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.check_weekly_secret(p_secret);
  if p_outcome is null or p_outcome not in ('ok', 'nothing_due', 'some_failed', 'partial', 'off', 'not_configured', 'failed') then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'outcome';
  end if;
  if p_message is not null and p_message not in ('roles_open', 'still_open', 'details', 'final_agenda') then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'message';
  end if;
  if coalesce(p_sent, -1) not between 0 and 10000 or coalesce(p_failed, -1) not between 0 and 10000
     or (p_meeting_number is not null and p_meeting_number < 1) then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'counts';
  end if;
  if p_codes is null or cardinality(p_codes) > 10
     or pg_catalog.array_to_string(p_codes, ',') !~ '^([a-z0-9_]{1,40}(,[a-z0-9_]{1,40})*)?$' then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'codes';
  end if;
  insert into public.weekly_email_runs (outcome, meeting_number, message, sent, failed, error_codes)
  values (p_outcome, p_meeting_number, p_message, p_sent, p_failed, p_codes);
end;
$$;
revoke all on function public.weekly_job_record_run(text, text, integer, text, integer, integer, text[]) from public, anon, authenticated;
grant execute on function public.weekly_job_record_run(text, text, integer, text, integer, integer, text[]) to anon, service_role;

-- The stop link ---------------------------------------------------------------------

create or replace function public.weekly_emails_stop(p_token text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  select t.person_id into v_person from private.email_tokens t where t.token = p_token;
  if v_person is null then
    return false;
  end if;
  -- The audit trigger records the change with no actor (nobody is signed in).
  update public.people set weekly_emails = false where id = v_person and weekly_emails;
  return true;
end;
$$;
revoke all on function public.weekly_emails_stop(text) from public, anon, authenticated;
grant execute on function public.weekly_emails_stop(text) to anon, authenticated, service_role;

-- My profile ----------------------------------------------------------------------------

create or replace function public.member_weekly_emails()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p.weekly_emails
    from public.people p
   where p.auth_user_id = (select auth.uid())
     and (select auth.uid()) is not null;
$$;
revoke all on function public.member_weekly_emails() from public, anon, authenticated;
grant execute on function public.member_weekly_emails() to authenticated;

create or replace function public.member_set_weekly_emails(p_on boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_on is null then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'weekly_emails';
  end if;
  -- The audit trigger records auth.uid() (the member) as the actor.
  update public.people set weekly_emails = p_on where auth_user_id = v_uid;
  if not found then
    raise exception 'no_linked_person' using errcode = 'PT404';
  end if;
end;
$$;
revoke all on function public.member_set_weekly_emails(boolean) from public, anon, authenticated;
grant execute on function public.member_set_weekly_emails(boolean) to authenticated;

-- Test sends: at most 5 per admin in 10 minutes ------------------------------

alter table private.form_rate_limits drop constraint if exists form_rate_limits_form_check;
alter table private.form_rate_limits add constraint form_rate_limits_form_check
  check (form in ('guest_registration', 'rsvp', 'guestbook', 'contact', 'site_visit', 'weekly_test'));

create or replace function public.admin_weekly_test_slot()
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ptc.rate.weekly_test.' || v_uid::text));
  if (select pg_catalog.count(*) from private.form_rate_limits r
       where r.form = 'weekly_test' and r.ip_hash = v_uid::text
         and r.created_at > pg_catalog.now() - interval '10 minutes') >= 5 then
    return false;
  end if;
  insert into private.form_rate_limits (form, ip_hash) values ('weekly_test', v_uid::text);
  return true;
end;
$$;
revoke all on function public.admin_weekly_test_slot() from public, anon, authenticated;
grant execute on function public.admin_weekly_test_slot() to authenticated;

-- Retention: as 20261218090000_visitor_stats.sql, plus the two weekly logs.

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
  v_visits    integer;
  v_wlog      integer;
  v_wruns     integer;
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

  delete from public.site_visits
   where occurred_at < pg_catalog.now() - interval '13 months';
  get diagnostics v_visits = row_count;

  delete from public.weekly_email_log l
   using public.meetings m
   where m.id = l.meeting_id
     and coalesce(m.ends_at, m.starts_at) < pg_catalog.now() - interval '3 months';
  get diagnostics v_wlog = row_count;

  delete from public.weekly_email_runs
   where ran_at < pg_catalog.now() - interval '90 days';
  get diagnostics v_wruns = row_count;

  return pg_catalog.jsonb_build_object(
    'guest_registrations', v_guests, 'contact_messages', v_contacts,
    'rsvps', v_rsvps, 'guestbook_entries', v_guestbook, 'audit_log', v_audit,
    'form_rate_limits', v_limits, 't360_names_cleared', v_t360, 't360_sync_runs', v_runs,
    'site_visits', v_visits, 'weekly_email_log', v_wlog, 'weekly_email_runs', v_wruns);
end;
$$;
revoke all on function private.run_retention() from public;

-- Assertions: fail loudly if anything above did not land as intended. ---------

do $$
declare t text;
begin
  foreach t in array array['public.weekly_email_log', 'public.weekly_email_runs', 'private.email_tokens'] loop
    if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = t::regclass) then
      raise exception 'weekly_emails_assert: RLS is off on %', t;
    end if;
    if pg_catalog.has_table_privilege('anon', t, 'select,insert,update,delete,truncate')
       or pg_catalog.has_table_privilege('authenticated', t, 'insert,update,delete,truncate') then
      raise exception 'weekly_emails_assert: an API role can write or anon can read %', t;
    end if;
  end loop;
  if pg_catalog.has_table_privilege('authenticated', 'private.email_tokens', 'select') then
    raise exception 'weekly_emails_assert: authenticated can read the stop-link tokens';
  end if;
  if pg_catalog.has_function_privilege('authenticated', 'public.weekly_job_state(text)', 'execute')
     or not pg_catalog.has_function_privilege('anon', 'public.weekly_job_state(text)', 'execute') then
    raise exception 'weekly_emails_assert: weekly_job_state must be for anon only';
  end if;
  if pg_catalog.has_function_privilege('anon', 'public.member_set_weekly_emails(boolean)', 'execute') then
    raise exception 'weekly_emails_assert: anon can change a member''s switch';
  end if;
  if exists (select 1 from public.people p where not exists (select 1 from private.email_tokens t where t.person_id = p.id)) then
    raise exception 'weekly_emails_assert: a person has no stop-link token';
  end if;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('private.run_retention()'::regprocedure), 'weekly_email_runs') = 0
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef('private.run_retention()'::regprocedure), 'site_visits') = 0 then
    raise exception 'weekly_emails_assert: the retention job does not clean the weekly logs and site_visits';
  end if;
end;
$$;
