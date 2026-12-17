-- PTC website: guest invites and follow-up.
-- Spec "Guest invites and follow-up" (17 Dec 2026). Members share their own
-- invite link (/visit?m=<meeting>&by=<code>); the guest form records who
-- invited the guest. Admins move a guest through Registered, Came, Came
-- again and Joined. The daily job (src/app/api/cron/weekly/route.ts, 6:30
-- PM India time, the same route and secret as the weekly emails) emails
-- guests who gave an email: a welcome, a day-before reminder, and, only for
-- guests who ticked "Email me about future meetings", a thank-you the day
-- after they came and a "come again" nudge 7 days after. Nothing is sent
-- until an admin turns "Send guest emails" on.
--
--   public.invite_codes: one invite code per person (16 hex characters,
--     64 random bits), made for every person now and for each new person by
--     a trigger. Admins read; nobody writes through the API; a member reads
--     their own with member_invite_code(). Not audited: made by the system,
--     never changed by an admin.
--   guest_registrations (admin-only, RLS admin_all and the audit trigger as
--     before) gains:
--       invited_by: the person whose code was in the link (null when none,
--         unknown or forged; set null if the person is deleted);
--       email_opt_in_at: when the guest ticked "Email me about future
--         meetings" (kept only with an email);
--       stage: registered, came, came_again or joined, with came_on,
--         came_again_on and joined_on (India dates; each stage needs its
--         date). Admins change these; the audit trigger records it;
--       emails_stopped_at: the guest used the stop link (every registration
--         with that email, case and spaces ignored, and any later one).
--   private.guest_email_tokens: one stop-link token per registration (64
--     hex characters). Never readable through the API; only guest_job_state
--     hands it to the job. Goes with the registration.
--   site_settings 'guest.emails_on': the guest switch (JSON true or false,
--     not public). Missing means off. Separate from 'weekly.emails_on'.
--   public.guest_email_log: one row per (registration, message), unique,
--     so each email goes at most once. Claim before send, then sent or
--     failed with a short code; failed rows and rows left 'sending' for
--     more than 15 minutes can be claimed again. Goes with the registration.
--   public.guest_email_runs: one row per run: time, outcome, counts and
--     error codes. Never names or emails.
--   Both logs: admins read; nobody writes through the API; not audited
--   (system logs, like weekly_email_log).
--
-- Doors:
--   submit_guest_registration gains p_invite_code and p_email_opt_in (both
--     optional, so the old eight-argument call still works). An unknown or
--     malformed code is ignored without an error.
--   guest_job_state(secret), guest_job_claim(secret, registration, message),
--   guest_job_mark(secret, registration, message, ok, code),
--   guest_job_record_run(secret, outcome, sent, failed, codes): anon only,
--     guarded by the weekly job's secret (private.app_secrets 'weekly_job').
--   guest_emails_stop(token): anon and signed in; true when the token is
--     known (every guest email to that address is then off).
--   member_invite_code(): the signed-in member's own code, null when the
--     login is not linked.
--
-- Retention (private.run_retention, replaced in place): the new columns,
-- tokens and send log go with the registration after 12 months (as
-- before); guest runs after 90 days.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

-- Invite codes --------------------------------------------------------------

create table if not exists public.invite_codes (
  person_id   uuid primary key references public.people (id) on delete cascade,
  code        text not null unique constraint invite_codes_code_check check (code ~ '^[0-9a-f]{16}$'),
  created_at  timestamptz not null default now()
);
revoke all on table public.invite_codes from public, anon, authenticated;
alter table public.invite_codes enable row level security;
grant select on table public.invite_codes to authenticated;
drop policy if exists admin_select on public.invite_codes;
create policy admin_select on public.invite_codes for select to authenticated
  using ((select public.is_admin()));

comment on table public.invite_codes is
  'One invite code per person for /visit?by=<code>. Admins read; a member reads their own (member_invite_code). Never written through the API.';

-- 16 hex characters: the first 12 of one random UUID and the first 4 of
-- another (those positions of a version 4 UUID are all random): 64 bits.
create or replace function private.new_invite_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12)
      || pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 4);
$$;
revoke all on function private.new_invite_code() from public;

create or replace function private.people_invite_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.invite_codes (person_id, code) values (new.id, private.new_invite_code())
  on conflict (person_id) do nothing;
  return null;
end;
$$;
revoke all on function private.people_invite_code() from public;

drop trigger if exists people_invite_code on public.people;
create trigger people_invite_code after insert on public.people
  for each row execute function private.people_invite_code();

insert into public.invite_codes (person_id, code)
select p.id, private.new_invite_code() from public.people p
on conflict (person_id) do nothing;

-- The guest's journey ---------------------------------------------------------

alter table public.guest_registrations
  add column if not exists invited_by uuid references public.people (id) on delete set null,
  add column if not exists email_opt_in_at timestamptz,
  add column if not exists stage text not null default 'registered',
  add column if not exists came_on date,
  add column if not exists came_again_on date,
  add column if not exists joined_on date,
  add column if not exists emails_stopped_at timestamptz;

alter table public.guest_registrations drop constraint if exists guest_registrations_stage_check;
alter table public.guest_registrations add constraint guest_registrations_stage_check
  check (stage in ('registered', 'came', 'came_again', 'joined')
         and (stage <> 'came' or came_on is not null)
         and (stage <> 'came_again' or came_again_on is not null)
         and (stage <> 'joined' or joined_on is not null));

create index if not exists guest_registrations_invited_by_idx on public.guest_registrations (invited_by);
create index if not exists guest_registrations_email_idx on public.guest_registrations (pg_catalog.lower(pg_catalog.btrim(email)))
  where email is not null;

comment on column public.guest_registrations.invited_by is 'The person whose invite code was in the link; null when none or unknown.';
comment on column public.guest_registrations.email_opt_in_at is 'When the guest ticked "Email me about future meetings" (thank-you and come-again emails).';
comment on column public.guest_registrations.stage is 'registered, came, came_again or joined; set by an admin (audited).';
comment on column public.guest_registrations.emails_stopped_at is 'The guest used the stop link: no more guest emails to this address.';

-- Stop-link tokens for guests ---------------------------------------------------

create table if not exists private.guest_email_tokens (
  registration_id uuid primary key references public.guest_registrations (id) on delete cascade,
  token           text not null unique constraint guest_email_tokens_token_check check (token ~ '^[0-9a-f]{64}$'),
  created_at      timestamptz not null default now()
);
revoke all on table private.guest_email_tokens from public, anon, authenticated;
alter table private.guest_email_tokens enable row level security;

comment on table private.guest_email_tokens is
  'One stop-link token per guest registration for the guest emails. Never readable through the API.';

create or replace function private.guest_email_token()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.guest_email_tokens (registration_id, token) values (new.id, private.new_email_token())
  on conflict (registration_id) do nothing;
  return null;
end;
$$;
revoke all on function private.guest_email_token() from public;

drop trigger if exists guest_email_token on public.guest_registrations;
create trigger guest_email_token after insert on public.guest_registrations
  for each row execute function private.guest_email_token();

insert into private.guest_email_tokens (registration_id, token)
select g.id, private.new_email_token() from public.guest_registrations g
on conflict (registration_id) do nothing;

-- The logs ------------------------------------------------------------------------

create table if not exists public.guest_email_log (
  id               bigint generated always as identity primary key,
  registration_id  uuid not null references public.guest_registrations (id) on delete cascade,
  message          text not null
                   constraint guest_email_log_message_check check (message in ('welcome', 'reminder', 'thank_you', 'come_again')),
  status           text not null default 'sending'
                   constraint guest_email_log_status_check check (status in ('sending', 'sent', 'failed')),
  error_code       text constraint guest_email_log_error_code_check check (error_code ~ '^[a-z0-9_]{1,40}$'),
  attempts         integer not null default 1 constraint guest_email_log_attempts_check check (attempts between 1 and 1000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists guest_email_log_once_key on public.guest_email_log (registration_id, message);
revoke all on table public.guest_email_log from public, anon, authenticated;
alter table public.guest_email_log enable row level security;
grant select on table public.guest_email_log to authenticated;
drop policy if exists admin_select on public.guest_email_log;
create policy admin_select on public.guest_email_log for select to authenticated
  using ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.guest_email_log
  for each row execute function private.set_updated_at();

comment on table public.guest_email_log is
  'Guest emails: one row per registration and message, so each goes at most once. Status and error code only. Admins read only.';

create table if not exists public.guest_email_runs (
  id           bigint generated always as identity primary key,
  ran_at       timestamptz not null default now(),
  outcome      text not null
               constraint guest_email_runs_outcome_check
               check (outcome in ('ok', 'nothing_due', 'some_failed', 'partial', 'off', 'not_configured', 'failed')),
  sent         integer not null default 0 constraint guest_email_runs_sent_check check (sent between 0 and 10000),
  failed       integer not null default 0 constraint guest_email_runs_failed_check check (failed between 0 and 10000),
  error_codes  text[] not null default '{}'
               constraint guest_email_runs_error_codes_check
               check (cardinality(error_codes) <= 10
                      and pg_catalog.array_to_string(error_codes, ',') ~ '^([a-z0-9_]{1,40}(,[a-z0-9_]{1,40})*)?$')
);
create index if not exists guest_email_runs_ran_at_idx on public.guest_email_runs (ran_at);
revoke all on table public.guest_email_runs from public, anon, authenticated;
alter table public.guest_email_runs enable row level security;
grant select on table public.guest_email_runs to authenticated;
drop policy if exists admin_select on public.guest_email_runs;
create policy admin_select on public.guest_email_runs for select to authenticated
  using ((select public.is_admin()));

comment on table public.guest_email_runs is
  'One row per run of the guest email job: time, outcome, counts and error codes. Never names or emails. Admins read only.';

-- The guest form door: invite code and opt-in ------------------------------------

drop function if exists public.submit_guest_registration(text, text, text, text, text, date, text, boolean);

create or replace function public.submit_guest_registration(
  p_gate_secret text, p_ip_hash text, p_full_name text, p_phone text, p_email text,
  p_visit_date date, p_heard_from text, p_consent boolean,
  p_invite_code text default null, p_email_opt_in boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ip      text;
  v_name    text;
  v_phone   text;
  v_email   text;
  v_heard   text;
  v_inviter uuid;
  v_stopped timestamptz;
  v_id      uuid;
begin
  perform private.check_gate(p_gate_secret);
  v_ip    := private.clean_text(p_ip_hash, 'ip_hash', 128, true);
  v_name  := private.clean_text(p_full_name, 'full_name', 100, true);
  v_phone := private.clean_phone(p_phone, 'phone', true);
  v_email := private.clean_email(p_email, 'email', false);
  v_heard := private.clean_text(p_heard_from, 'heard_from', 100, false);
  if p_visit_date is null then
    perform private.invalid('visit_date', 'required');
  end if;
  -- today or up to 366 days ahead, by the club's calendar (India)
  if p_visit_date not between (pg_catalog.now() at time zone 'Asia/Kolkata')::date
                          and (pg_catalog.now() at time zone 'Asia/Kolkata')::date + 366 then
    perform private.invalid('visit_date', 'must be today or within the next 366 days');
  end if;
  if p_consent is not true then
    perform private.invalid('consent', 'consent is required');
  end if;
  perform private.take_rate_limit('guest_registration', v_ip, 5);

  -- A wrong, forged or malformed code is ignored: the guest is still welcome.
  if p_invite_code ~ '^[0-9a-f]{16}$' then
    select c.person_id into v_inviter from public.invite_codes c where c.code = p_invite_code;
  end if;
  -- Someone who used a guest stop link stays stopped.
  if v_email is not null then
    select pg_catalog.min(g.emails_stopped_at) into v_stopped
      from public.guest_registrations g
     where pg_catalog.lower(pg_catalog.btrim(g.email)) = pg_catalog.lower(v_email) and g.emails_stopped_at is not null;
  end if;

  insert into public.guest_registrations (full_name, phone, email, visit_date, heard_from, consent_at,
                                          invited_by, email_opt_in_at, emails_stopped_at)
  values (v_name, v_phone, v_email, p_visit_date, v_heard, pg_catalog.now(),
          v_inviter, case when p_email_opt_in is true and v_email is not null then pg_catalog.now() end, v_stopped)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.submit_guest_registration(text, text, text, text, text, date, text, boolean, text, boolean) from public, anon, authenticated;
grant execute on function public.submit_guest_registration(text, text, text, text, text, date, text, boolean, text, boolean) to anon, authenticated, service_role;

-- Helpers ----------------------------------------------------------------------------

-- Whether the message may go to this registration now (India dates). The
-- job's planner decides the day; this repeats the rules that must never be
-- broken: an email, not stopped, before the visit for the welcome and the
-- reminder, and Came plus the opt-in (and not Joined) for the other two.
create or replace function private.guest_recipient(p_registration_id uuid, p_message text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.guest_registrations g
     where g.id = p_registration_id
       and pg_catalog.btrim(coalesce(g.email, '')) <> ''
       and g.emails_stopped_at is null
       and case p_message
             when 'welcome' then g.visit_date >= (pg_catalog.now() at time zone 'Asia/Kolkata')::date
             when 'reminder' then g.visit_date >= (pg_catalog.now() at time zone 'Asia/Kolkata')::date
             when 'thank_you' then g.email_opt_in_at is not null and g.stage in ('came', 'came_again')
             when 'come_again' then g.email_opt_in_at is not null and g.stage = 'came'
             else false
           end);
$$;
revoke all on function private.guest_recipient(uuid, text) from public;

-- Doors for the job -------------------------------------------------------------------

create or replace function public.guest_job_state(p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (pg_catalog.now() at time zone 'Asia/Kolkata')::date;
  v_ids   uuid[];
begin
  perform private.check_weekly_secret(p_secret);
  -- Registrations the job may still email: an email, not stopped, and a
  -- visit (or the day they came) no more than 10 days ago.
  select coalesce(pg_catalog.array_agg(g.id order by g.created_at, g.id), '{}') into v_ids
    from public.guest_registrations g
   where pg_catalog.btrim(coalesce(g.email, '')) <> ''
     and g.emails_stopped_at is null
     and greatest(g.visit_date, coalesce(g.came_on, g.visit_date)) >= v_today - 10;

  return pg_catalog.jsonb_build_object(
    'enabled', coalesce((select s.value = 'true'::jsonb from public.site_settings s where s.key = 'guest.emails_on'), false),
    'registrations', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', g.id, 'full_name', g.full_name, 'email', pg_catalog.btrim(g.email),
               'visit_date', g.visit_date, 'stage', g.stage, 'came_on', g.came_on,
               'opted_in', g.email_opt_in_at is not null, 'token', t.token)
             order by g.created_at, g.id)
        from public.guest_registrations g
        join private.guest_email_tokens t on t.registration_id = g.id
       where g.id = any (v_ids)), '[]'::jsonb),
    'log', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'registration_id', l.registration_id, 'message', l.message, 'status', l.status, 'updated_at', l.updated_at)
             order by l.id)
        from public.guest_email_log l
       where l.registration_id = any (v_ids)), '[]'::jsonb));
end;
$$;
revoke all on function public.guest_job_state(text) from public, anon, authenticated;
grant execute on function public.guest_job_state(text) to anon, service_role;

create or replace function public.guest_job_claim(p_secret text, p_registration_id uuid, p_message text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_got uuid;
begin
  perform private.check_weekly_secret(p_secret);
  if p_message is null or p_message not in ('welcome', 'reminder', 'thank_you', 'come_again') then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'message';
  end if;
  if not private.guest_recipient(p_registration_id, p_message) then
    return false;
  end if;
  insert into public.guest_email_log as l (registration_id, message, status)
  values (p_registration_id, p_message, 'sending')
  on conflict (registration_id, message) do update
     set status = 'sending', attempts = l.attempts + 1, error_code = null
   where l.status = 'failed'
      or (l.status = 'sending' and l.updated_at < pg_catalog.now() - interval '15 minutes')
  returning l.registration_id into v_got;
  return v_got is not null;
end;
$$;
revoke all on function public.guest_job_claim(text, uuid, text) from public, anon, authenticated;
grant execute on function public.guest_job_claim(text, uuid, text) to anon, service_role;

create or replace function public.guest_job_mark(p_secret text, p_registration_id uuid, p_message text, p_ok boolean, p_code text)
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
  update public.guest_email_log l
     set status = case when p_ok then 'sent' else 'failed' end,
         error_code = case when p_ok then null else coalesce(p_code, 'unknown') end
   where l.registration_id = p_registration_id and l.message = p_message and l.status = 'sending';
end;
$$;
revoke all on function public.guest_job_mark(text, uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.guest_job_mark(text, uuid, text, boolean, text) to anon, service_role;

create or replace function public.guest_job_record_run(p_secret text, p_outcome text, p_sent integer, p_failed integer, p_codes text[])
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
  if coalesce(p_sent, -1) not between 0 and 10000 or coalesce(p_failed, -1) not between 0 and 10000 then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'counts';
  end if;
  if p_codes is null or cardinality(p_codes) > 10
     or pg_catalog.array_to_string(p_codes, ',') !~ '^([a-z0-9_]{1,40}(,[a-z0-9_]{1,40})*)?$' then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'codes';
  end if;
  insert into public.guest_email_runs (outcome, sent, failed, error_codes) values (p_outcome, p_sent, p_failed, p_codes);
end;
$$;
revoke all on function public.guest_job_record_run(text, text, integer, integer, text[]) from public, anon, authenticated;
grant execute on function public.guest_job_record_run(text, text, integer, integer, text[]) to anon, service_role;

-- The guest's stop link ------------------------------------------------------------------

create or replace function public.guest_emails_stop(p_token text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  select pg_catalog.lower(pg_catalog.btrim(g.email)) into v_email
    from private.guest_email_tokens t
    join public.guest_registrations g on g.id = t.registration_id
   where t.token = p_token;
  if not found then
    return false;
  end if;
  if v_email is null or v_email = '' then
    return true;
  end if;
  -- The audit trigger records each change with no actor (nobody is signed in).
  update public.guest_registrations g set emails_stopped_at = pg_catalog.now()
   where pg_catalog.lower(pg_catalog.btrim(g.email)) = v_email and g.emails_stopped_at is null;
  return true;
end;
$$;
revoke all on function public.guest_emails_stop(text) from public, anon, authenticated;
grant execute on function public.guest_emails_stop(text) to anon, authenticated, service_role;

-- My profile: the member's own invite code ---------------------------------------------

create or replace function public.member_invite_code()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select c.code
    from public.people p
    join public.invite_codes c on c.person_id = p.id
   where p.auth_user_id = (select auth.uid())
     and (select auth.uid()) is not null;
$$;
revoke all on function public.member_invite_code() from public, anon, authenticated;
grant execute on function public.member_invite_code() to authenticated;

-- Retention: as 20261219090000_weekly_emails.sql, plus the guest runs. The
-- guest send log and tokens go with their registration (on delete cascade).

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
  v_gruns     integer;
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

  delete from public.guest_email_runs
   where ran_at < pg_catalog.now() - interval '90 days';
  get diagnostics v_gruns = row_count;

  return pg_catalog.jsonb_build_object(
    'guest_registrations', v_guests, 'contact_messages', v_contacts,
    'rsvps', v_rsvps, 'guestbook_entries', v_guestbook, 'audit_log', v_audit,
    'form_rate_limits', v_limits, 't360_names_cleared', v_t360, 't360_sync_runs', v_runs,
    'site_visits', v_visits, 'weekly_email_log', v_wlog, 'weekly_email_runs', v_wruns,
    'guest_email_runs', v_gruns);
end;
$$;
revoke all on function private.run_retention() from public;

-- Assertions: fail loudly if anything above did not land as intended. ---------

do $$
declare t text;
begin
  foreach t in array array['public.invite_codes', 'public.guest_email_log', 'public.guest_email_runs', 'private.guest_email_tokens'] loop
    if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = t::regclass) then
      raise exception 'guest_invites_assert: RLS is off on %', t;
    end if;
    if pg_catalog.has_table_privilege('anon', t, 'select,insert,update,delete,truncate')
       or pg_catalog.has_table_privilege('authenticated', t, 'insert,update,delete,truncate') then
      raise exception 'guest_invites_assert: an API role can write or anon can read %', t;
    end if;
  end loop;
  if pg_catalog.has_table_privilege('authenticated', 'private.guest_email_tokens', 'select') then
    raise exception 'guest_invites_assert: authenticated can read the guest stop-link tokens';
  end if;
  if pg_catalog.has_function_privilege('authenticated', 'public.guest_job_state(text)', 'execute')
     or not pg_catalog.has_function_privilege('anon', 'public.guest_job_state(text)', 'execute') then
    raise exception 'guest_invites_assert: guest_job_state must be for anon only';
  end if;
  if pg_catalog.has_function_privilege('anon', 'public.member_invite_code()', 'execute') then
    raise exception 'guest_invites_assert: anon can read an invite code';
  end if;
  if exists (select 1 from public.people p where not exists (select 1 from public.invite_codes c where c.person_id = p.id)) then
    raise exception 'guest_invites_assert: a person has no invite code';
  end if;
  if exists (select 1 from public.guest_registrations g
              where not exists (select 1 from private.guest_email_tokens t where t.registration_id = g.id)) then
    raise exception 'guest_invites_assert: a guest registration has no stop-link token';
  end if;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('private.run_retention()'::regprocedure), 'guest_email_runs') = 0
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef('private.run_retention()'::regprocedure), 'weekly_email_runs') = 0 then
    raise exception 'guest_invites_assert: the retention job does not clean the guest and weekly runs';
  end if;
end;
$$;
