-- PTC website: two-step sign-in for admins (2 Jan 2027).
--
-- An admin can add a second step to their login: a code from an
-- authenticator app, kept by Supabase Auth (auth.mfa_factors). This
-- migration makes the database follow it.
--
--   admin_users.second_step_factor_id, second_step_confirmed_at,
--     second_step_confirmed_by: the authenticator app recorded for this
--     admin, when and by whom. Written only by the functions below.
--   private.admin_security: one row. second_step_required is the switch
--     "Require two-step sign-in for all admins".
--
-- public.is_admin() has three cases:
--   * no app recorded, no app set up, switch off: an admin, as before;
--   * an app recorded: an admin only in a session that passed the app
--     code (token aal = aal2 and amr has totp) and that the website
--     checked the code for in the last 30 days, with that same app (a
--     row for the token's session_id in private.second_step_sessions),
--     while that app is still set up, is an authenticator app and is the
--     login's only one;
--   * anything else: not an admin.
-- Every table policy, storage policy and admin function already asks
-- is_admin(), so they all follow.
--
-- Functions for a logged-in user (authenticated):
--   admin_second_step_state(): one row about the caller: listed,
--     required, has_verified_factor, confirmed, aal2, recorded, checked.
--     A caller who is not in admin_users gets listed = false and nulls.
--   admin_confirm_own_second_step(): records the caller's own app. Only
--     while the switch is off and nothing is recorded yet.
--   admin_confirm_second_step(p_user_id): an admin with two-step sign-in
--     records another admin's app. Works with the switch on or off.
--   admin_require_second_step(): turns the switch on. Needs two admins
--     with two-step sign-in. No function turns it off.
--   admin_list_admins(): now also second_step ('none', 'waiting',
--     'confirmed'), second_step_confirmed_at and second_step_set_up_at.
-- Doors for the website's code step (authenticated, SECURITY DEFINER).
-- Each takes the gate secret of the write doors (private.check_gate,
-- private.app_secrets 'form_gate'); anything wrong with the gate or the
-- caller is 42501 not_allowed:
--   admin_second_step_begin_try(p_gate): called before each code check.
--     True, and one try is counted, unless the login already has 5 tries
--     in the last 15 minutes, or Supabase Auth accepted a code for the
--     login in the last 15 minutes that the website did not pass; then
--     false.
--   admin_second_step_passed(p_gate, p_mark_session, p_challenge_id):
--     called after Supabase Auth accepted the code for the website's own
--     challenge (auth.mfa_challenges). The challenge must belong to a
--     verified authenticator app of the caller, be accepted in the last
--     2 minutes and not be passed before. It is recorded as passed and
--     the newest try is taken back. With p_mark_session the session is
--     also recorded as checked, with the app; that needs a token with
--     aal2, amr totp and a session_id, and no other code accepted for
--     the login in the last 15 minutes unless the website passed it.
--   private.second_step_site_tries, private.second_step_passed_challenges
--     and private.second_step_sessions hold the tries, the passed
--     challenges (24 hours) and the checked sessions.
--
-- Errors: 42501 not_allowed; PT400 invalid_input; PT404 not_an_admin;
--   PT409 second_step_already_recorded | second_step_required |
--   second_step_not_set_up | second_step_older_than_admin |
--   needs_two_confirmed_admins; P0001 last_confirmed_admin.
--
-- admin_users: a logged-in admin may insert only user_id and added_by.
-- With the switch on, the last admin with two-step sign-in cannot be
-- removed.
--
-- public.hook_mfa_verification_attempt(event): an optional Supabase Auth
-- hook (MFA verification attempt). After 5 wrong codes for one app in 15
-- minutes it rejects further tries for that app until the 15 minutes
-- have passed. While an app is held, Supabase Auth also signs that login
-- out on every device. It does nothing until it is enabled in the
-- dashboard (Authentication, Hooks). private.second_step_tries keeps the
-- count.
--
-- Every change made through these functions lands in audit_log through
-- the row triggers (admin_users and private.admin_security).
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

-- Before anything else: the role running this must be able to read the
-- authenticator apps, and the role Supabase Auth runs hooks as must exist.
do $$
begin
  if pg_catalog.to_regclass('auth.mfa_factors') is null then
    raise exception 'admin_second_step: auth.mfa_factors does not exist';
  end if;
  if not pg_catalog.has_table_privilege(current_user, 'auth.mfa_factors', 'select') then
    raise exception 'admin_second_step: role % cannot read auth.mfa_factors', current_user;
  end if;
  -- The functions below run as this role. Where row level security
  -- applies to it on auth.mfa_factors, it would see no rows there.
  if pg_catalog.row_security_active('auth.mfa_factors'::regclass) then
    raise exception 'admin_second_step: role % cannot see rows of auth.mfa_factors', current_user;
  end if;
  if (select pg_catalog.count(*) from pg_catalog.pg_attribute a
       where a.attrelid = 'auth.mfa_factors'::regclass and not a.attisdropped
         and a.attname in ('id', 'user_id', 'status', 'factor_type', 'created_at')) <> 5 then
    raise exception 'admin_second_step: auth.mfa_factors lacks a column this migration reads';
  end if;
  -- The same for the code checks Supabase Auth keeps.
  if pg_catalog.to_regclass('auth.mfa_challenges') is null then
    raise exception 'admin_second_step: auth.mfa_challenges does not exist';
  end if;
  if not pg_catalog.has_table_privilege(current_user, 'auth.mfa_challenges', 'select') then
    raise exception 'admin_second_step: role % cannot read auth.mfa_challenges', current_user;
  end if;
  if pg_catalog.row_security_active('auth.mfa_challenges'::regclass) then
    raise exception 'admin_second_step: role % cannot see rows of auth.mfa_challenges', current_user;
  end if;
  if (select pg_catalog.count(*) from pg_catalog.pg_attribute a
       where a.attrelid = 'auth.mfa_challenges'::regclass and not a.attisdropped
         and a.attname in ('id', 'factor_id', 'verified_at')) <> 3 then
    raise exception 'admin_second_step: auth.mfa_challenges lacks a column this migration reads';
  end if;
  if not exists (select 1 from pg_catalog.pg_roles r where r.rolname = 'supabase_auth_admin') then
    raise exception 'admin_second_step: role supabase_auth_admin does not exist';
  end if;
end;
$$;

-- Tables ---------------------------------------------------------------------

alter table public.admin_users
  add column if not exists second_step_factor_id    uuid,
  add column if not exists second_step_confirmed_at timestamptz,
  add column if not exists second_step_confirmed_by uuid;

alter table public.admin_users drop constraint if exists admin_users_second_step_check;
alter table public.admin_users add constraint admin_users_second_step_check
  check ((second_step_factor_id is null and second_step_confirmed_at is null and second_step_confirmed_by is null)
      or (second_step_factor_id is not null and second_step_confirmed_at is not null));

comment on column public.admin_users.second_step_factor_id is
  'The authenticator app (auth.mfa_factors.id) recorded for this admin. No foreign key into auth.';

create table if not exists private.admin_security (
  id                    boolean primary key default true constraint admin_security_one_row check (id),
  second_step_required  boolean not null default false,
  required_at           timestamptz,
  required_by           uuid
);
revoke all on table private.admin_security from public, anon, authenticated;
alter table private.admin_security enable row level security;
comment on table private.admin_security is
  'One row. second_step_required: every admin needs two-step sign-in. Only the owner can turn it off.';

insert into private.admin_security (id) values (true) on conflict (id) do nothing;

drop trigger if exists audit_row_change on private.admin_security;
create trigger audit_row_change after insert or update or delete on private.admin_security
  for each row execute function private.audit_row_change();

create table if not exists private.second_step_tries (
  id         bigint generated always as identity primary key,
  factor_id  uuid not null,
  failed_at  timestamptz not null default now()
);
revoke all on table private.second_step_tries from public, anon, authenticated;
alter table private.second_step_tries enable row level security;
create index if not exists second_step_tries_factor_idx on private.second_step_tries (factor_id, failed_at);
comment on table private.second_step_tries is
  'Wrong authenticator codes in the last 15 minutes, per app. Written by hook_mfa_verification_attempt.';

create table if not exists private.second_step_sessions (
  session_id  uuid primary key,
  user_id     uuid not null,
  factor_id   uuid not null,
  checked_at  timestamptz not null default now()
);
revoke all on table private.second_step_sessions from public, anon, authenticated;
alter table private.second_step_sessions enable row level security;
create index if not exists second_step_sessions_user_idx on private.second_step_sessions (user_id, checked_at);
comment on table private.second_step_sessions is
  'Sessions the website checked the authenticator code for, and with which app. Counted for 30 days. Written by admin_second_step_passed.';

create table if not exists private.second_step_passed_challenges (
  challenge_id  uuid primary key,
  user_id       uuid not null,
  passed_at     timestamptz not null default now()
);
revoke all on table private.second_step_passed_challenges from public, anon, authenticated;
alter table private.second_step_passed_challenges enable row level security;
create index if not exists second_step_passed_challenges_passed_idx on private.second_step_passed_challenges (passed_at);
comment on table private.second_step_passed_challenges is
  'Code checks (auth.mfa_challenges.id) the website passed. Kept 24 hours. Written by admin_second_step_passed.';

create table if not exists private.second_step_site_tries (
  id        bigint generated always as identity primary key,
  user_id   uuid not null,
  tried_at  timestamptz not null default now()
);
revoke all on table private.second_step_site_tries from public, anon, authenticated;
alter table private.second_step_site_tries enable row level security;
create index if not exists second_step_site_tries_user_idx on private.second_step_site_tries (user_id, tried_at);
comment on table private.second_step_site_tries is
  'Code checks on the website in the last 15 minutes, per login. Written by admin_second_step_begin_try.';

-- admin_users: a logged-in admin adds a row with user_id and added_by
-- only. The second_step_* columns are written by the functions below.
revoke insert, update on table public.admin_users from authenticated;
grant insert (user_id, added_by) on table public.admin_users to authenticated;

-- Helpers --------------------------------------------------------------------

-- Has this admin a recorded authenticator app that is still set up, and
-- is it the login's only second step?
create or replace function private.admin_second_step_confirmed(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
      from public.admin_users a
      join auth.mfa_factors f on f.id = a.second_step_factor_id and f.user_id = a.user_id
     where a.user_id = p_user_id
       and f.status::text = 'verified'
       and f.factor_type::text = 'totp'
       and not exists (
             select 1 from auth.mfa_factors o
              where o.user_id = a.user_id and o.status::text = 'verified' and o.id <> f.id));
$$;
revoke all on function private.admin_second_step_confirmed(uuid) from public;

-- Did this session pass the authenticator app code? The token says so:
-- aal is aal2 and amr lists the method totp. A token without aal counts
-- as aal1.
create or replace function private.session_passed_second_step()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(j.claims ->> 'aal', '') = 'aal2'
     and exists (
           select 1
             from pg_catalog.jsonb_array_elements(
                    case when pg_catalog.jsonb_typeof(j.claims -> 'amr') = 'array'
                         then j.claims -> 'amr' else '[]'::jsonb end) m
            where case pg_catalog.jsonb_typeof(m.value)
                    when 'object' then m.value ->> 'method'
                    when 'string' then m.value #>> '{}'
                  end = 'totp')
    from (select auth.jwt() as claims) j;
$$;
revoke all on function private.session_passed_second_step() from public;

-- The session id in the caller's token, or null when it is missing or
-- not a uuid.
create or replace function private.token_session_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select case when j.sid ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              then j.sid::uuid end
    from (select auth.jwt() ->> 'session_id' as sid) j;
$$;
revoke all on function private.token_session_id() from public;

-- Did the website check the authenticator code for this session, for
-- this login, in the last 30 days, with this app?
drop function if exists private.session_checked();
create or replace function private.session_checked(p_factor_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from private.second_step_sessions c
     where c.session_id = private.token_session_id()
       and c.user_id = (select auth.uid())
       and c.factor_id = p_factor_id
       and c.checked_at > pg_catalog.now() - interval '30 days');
$$;
revoke all on function private.session_checked(uuid) from public;

-- The same, with any app the login has set up now (for the state the
-- website reads before an app is recorded).
create or replace function private.session_checked_with_current_app()
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
      from private.second_step_sessions c
      join auth.mfa_factors f on f.id = c.factor_id and f.user_id = c.user_id
     where c.session_id = private.token_session_id()
       and c.user_id = (select auth.uid())
       and f.status::text = 'verified'
       and c.checked_at > pg_catalog.now() - interval '30 days');
$$;
revoke all on function private.session_checked_with_current_app() from public;

-- Did Supabase Auth accept a code for this login after p_since, in a
-- check the website did not pass (p_except aside)? Any app of the login
-- counts.
create or replace function private.second_step_accepted_elsewhere(p_user_id uuid, p_since timestamptz, p_except uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
      from auth.mfa_challenges c
      join auth.mfa_factors f on f.id = c.factor_id
     where f.user_id = p_user_id
       and c.verified_at > p_since
       and c.id is distinct from p_except
       and not exists (select 1 from private.second_step_passed_challenges p where p.challenge_id = c.id));
$$;
revoke all on function private.second_step_accepted_elsewhere(uuid, timestamptz, uuid) from public;

-- The gate of the code-step doors: the write doors' gate secret, with
-- one answer for anything that is wrong.
create or replace function private.second_step_gate(p_gate text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  perform private.check_gate(p_gate);
exception when sqlstate 'PT403' then
  raise exception 'not_allowed' using errcode = '42501';
end;
$$;
revoke all on function private.second_step_gate(text) from public;

-- Is the caller an admin? Same name, arguments and grants as before.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.admin_users a
     where a.user_id = (select auth.uid())
       and case
             when a.second_step_factor_id is not null then
               private.admin_second_step_confirmed(a.user_id)
               and private.session_passed_second_step()
               and private.session_checked(a.second_step_factor_id)
             else
               coalesce((select not s.second_step_required from private.admin_security s), false)
               and not exists (
                     select 1 from auth.mfa_factors f
                      where f.user_id = a.user_id and f.status::text = 'verified')
           end);
$$;
revoke all on function public.is_admin() from public, anon, authenticated;
grant execute on function public.is_admin() to authenticated, service_role;

-- Functions for the admin pages ----------------------------------------------

-- (Dropped first: a return type cannot be changed in place.)
drop function if exists public.admin_second_step_state();
create function public.admin_second_step_state()
returns table (listed boolean, required boolean, has_verified_factor boolean,
               confirmed boolean, aal2 boolean, recorded boolean, checked boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_recorded boolean;
begin
  select a.second_step_factor_id is not null into v_recorded
    from public.admin_users a where a.user_id = v_uid;
  if not found then
    return query select false, null::boolean, null::boolean, null::boolean, null::boolean, null::boolean,
                        null::boolean;
    return;
  end if;

  return query
    select true,
           coalesce((select s.second_step_required from private.admin_security s), true),
           exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status::text = 'verified'),
           private.admin_second_step_confirmed(v_uid),
           private.session_passed_second_step(),
           v_recorded,
           private.session_checked_with_current_app();
end;
$$;
revoke all on function public.admin_second_step_state() from public, anon, authenticated;
grant execute on function public.admin_second_step_state() to authenticated;

create or replace function public.admin_confirm_own_second_step()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_recorded boolean;
  v_required boolean;
  v_ids      uuid[];
  v_types    text[];
begin
  select a.second_step_factor_id is not null into v_recorded
    from public.admin_users a where a.user_id = v_uid for update;
  if not found or not private.session_passed_second_step() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_recorded then
    raise exception 'second_step_already_recorded' using errcode = 'PT409';
  end if;

  select s.second_step_required into v_required from private.admin_security s for share;
  if coalesce(v_required, true) then
    raise exception 'second_step_required' using errcode = 'PT409',
      detail = 'Another admin with two-step sign-in confirms it on the Team page.';
  end if;

  select pg_catalog.array_agg(f.id), pg_catalog.array_agg(f.factor_type::text)
    into v_ids, v_types
    from auth.mfa_factors f
   where f.user_id = v_uid and f.status::text = 'verified';
  if pg_catalog.cardinality(v_ids) is distinct from 1 or v_types[1] <> 'totp' then
    raise exception 'second_step_not_set_up' using errcode = 'PT409';
  end if;

  -- The update fires the audit trigger (actor = auth.uid(), the caller).
  update public.admin_users a
     set second_step_factor_id = v_ids[1],
         second_step_confirmed_at = pg_catalog.now(),
         second_step_confirmed_by = v_uid
   where a.user_id = v_uid;
end;
$$;
revoke all on function public.admin_confirm_own_second_step() from public, anon, authenticated;
grant execute on function public.admin_confirm_own_second_step() to authenticated;

create or replace function public.admin_confirm_second_step(p_user_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_added   timestamptz;
  v_current uuid;
  v_ids     uuid[];
  v_types   text[];
  v_made    timestamptz[];
begin
  if v_uid is null or not public.is_admin() or not private.admin_second_step_confirmed(v_uid) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_user_id is null or p_user_id = v_uid then
    raise exception 'invalid_input' using errcode = 'PT400',
      detail = 'Another admin confirms your two-step sign-in, not you.';
  end if;

  select a.created_at, a.second_step_factor_id into v_added, v_current
    from public.admin_users a where a.user_id = p_user_id for update;
  if not found then
    raise exception 'not_an_admin' using errcode = 'PT404';
  end if;

  select pg_catalog.array_agg(f.id), pg_catalog.array_agg(f.factor_type::text), pg_catalog.array_agg(f.created_at)
    into v_ids, v_types, v_made
    from auth.mfa_factors f
   where f.user_id = p_user_id and f.status::text = 'verified';
  if pg_catalog.cardinality(v_ids) is distinct from 1 or v_types[1] <> 'totp' then
    raise exception 'second_step_not_set_up' using errcode = 'PT409';
  end if;
  if v_made[1] < v_added then
    raise exception 'second_step_older_than_admin' using errcode = 'PT409',
      detail = 'The authenticator app was set up before this login became an admin. Ask them to set it up again.';
  end if;
  if v_current = v_ids[1] then
    return;   -- already confirmed with this app
  end if;

  -- The update fires the audit trigger (actor = auth.uid(), the caller).
  update public.admin_users a
     set second_step_factor_id = v_ids[1],
         second_step_confirmed_at = pg_catalog.now(),
         second_step_confirmed_by = v_uid
   where a.user_id = p_user_id;
  -- Sessions checked with an earlier app are of no use now.
  delete from private.second_step_sessions c
   where c.user_id = p_user_id and c.factor_id <> v_ids[1];
end;
$$;
revoke all on function public.admin_confirm_second_step(uuid) from public, anon, authenticated;
grant execute on function public.admin_confirm_second_step(uuid) to authenticated;

create or replace function public.admin_require_second_step()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_on  boolean;
begin
  if v_uid is null or not public.is_admin() or not private.admin_second_step_confirmed(v_uid) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  -- The same lock as removing an admin, so the count below holds.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.admin_users'));
  select s.second_step_required into v_on from private.admin_security s for update;
  if v_on then
    return;   -- already on
  end if;

  if (select pg_catalog.count(*) from public.admin_users a
       where private.admin_second_step_confirmed(a.user_id)) < 2 then
    raise exception 'needs_two_confirmed_admins' using errcode = 'PT409';
  end if;

  -- The update fires the audit trigger (actor = auth.uid(), the caller).
  update private.admin_security s
     set second_step_required = true, required_at = pg_catalog.now(), required_by = v_uid;
  if not found then
    raise exception 'admin_security_row_missing' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function public.admin_require_second_step() from public, anon, authenticated;
grant execute on function public.admin_require_second_step() to authenticated;

-- Doors for the website's code step ------------------------------------------

create or replace function public.admin_second_step_begin_try(p_gate text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  perform private.second_step_gate(p_gate);
  if v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- One call at a time per login (this door and admin_second_step_passed
  -- share the lock). What is read below is read after the lock, which
  -- holds under READ COMMITTED (the default) only.
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('private.second_step_site_tries:' || v_uid::text, 0));

  delete from private.second_step_site_tries t
   where t.user_id = v_uid and t.tried_at < pg_catalog.now() - interval '15 minutes';
  if (select pg_catalog.count(*) from private.second_step_site_tries t where t.user_id = v_uid) >= 5 then
    return false;
  end if;
  if private.second_step_accepted_elsewhere(v_uid, pg_catalog.clock_timestamp() - interval '15 minutes', null) then
    return false;
  end if;
  insert into private.second_step_site_tries (user_id) values (v_uid);
  return true;
end;
$$;
revoke all on function public.admin_second_step_begin_try(text) from public, anon, authenticated;
grant execute on function public.admin_second_step_begin_try(text) to authenticated;

-- (The earlier two-argument form is not kept.)
drop function if exists public.admin_second_step_passed(text, boolean);
create or replace function public.admin_second_step_passed(p_gate text, p_mark_session boolean, p_challenge_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_mark   boolean := coalesce(p_mark_session, false);
  v_sid    uuid;
  v_factor uuid;
  v_now    timestamptz;
begin
  perform private.second_step_gate(p_gate);
  if v_uid is null or pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- One call at a time per login: the checks and the writes below are
  -- one step. The time is read after the lock.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('private.second_step_site_tries:' || v_uid::text, 0));
  v_now := pg_catalog.clock_timestamp();

  delete from private.second_step_passed_challenges p
   where p.passed_at < v_now - interval '24 hours';

  -- The challenge: of a verified authenticator app of the caller,
  -- accepted in the last 2 minutes, not passed before. Supabase Auth
  -- writes the time of acceptance and this door reads the database
  -- clock, so the rule needs the two clocks to agree within 2 minutes.
  select f.id into v_factor
    from auth.mfa_challenges c
    join auth.mfa_factors f on f.id = c.factor_id
   where c.id = p_challenge_id
     and f.user_id = v_uid
     and f.status::text = 'verified'
     and f.factor_type::text = 'totp'
     and c.verified_at > v_now - interval '2 minutes'
     and not exists (select 1 from private.second_step_passed_challenges p where p.challenge_id = c.id);
  if v_factor is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  if v_mark then
    v_sid := private.token_session_id();
    if v_sid is null or not private.session_passed_second_step() then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    -- No other code accepted for the login in the last 15 minutes,
    -- unless the website passed it. (A refusal undoes this call, so the
    -- try stays counted.)
    if private.second_step_accepted_elsewhere(v_uid, v_now - interval '15 minutes', p_challenge_id) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  end if;

  insert into private.second_step_passed_challenges (challenge_id, user_id) values (p_challenge_id, v_uid)
  on conflict (challenge_id) do nothing;
  if not found then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  delete from private.second_step_site_tries t
   where t.id = (select n.id from private.second_step_site_tries n
                  where n.user_id = v_uid order by n.tried_at desc, n.id desc limit 1);

  if v_mark then
    delete from private.second_step_sessions c
     where c.user_id = v_uid and c.checked_at <= pg_catalog.now() - interval '30 days';
    insert into private.second_step_sessions as c (session_id, user_id, factor_id) values (v_sid, v_uid, v_factor)
    on conflict (session_id) do update
       set factor_id = excluded.factor_id, checked_at = pg_catalog.now()
     where c.user_id = excluded.user_id and c.factor_id <> excluded.factor_id;
  end if;
end;
$$;
revoke all on function public.admin_second_step_passed(text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.admin_second_step_passed(text, boolean, uuid) to authenticated;

-- The list gains three columns, so the function is dropped and made
-- again (a return type cannot be changed in place).
drop function if exists public.admin_list_admins();
create function public.admin_list_admins()
returns table (user_id uuid, email text, added_at timestamptz, added_by_email text,
               second_step text, second_step_confirmed_at timestamptz, second_step_set_up_at timestamptz)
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
    select a.user_id, u.email::text, a.created_at, b.email::text,
           case when c.confirmed then 'confirmed' when f.id is not null then 'waiting' else 'none' end,
           case when c.confirmed then a.second_step_confirmed_at end,
           f.created_at
      from public.admin_users a
      left join auth.users u on u.id = a.user_id
      left join auth.users b on b.id = a.added_by
     cross join lateral (select private.admin_second_step_confirmed(a.user_id) as confirmed) c
      left join lateral (
             select m.id, m.created_at
               from auth.mfa_factors m
              where m.user_id = a.user_id and m.status::text = 'verified'
              order by (m.id is not distinct from a.second_step_factor_id) desc, m.created_at desc, m.id
              limit 1) f on true
     order by a.created_at, a.user_id;
end;
$$;
revoke all on function public.admin_list_admins() from public, anon, authenticated;
grant execute on function public.admin_list_admins() to authenticated;

-- Removing admins: one admin must remain, as before. With the switch on,
-- one admin with two-step sign-in must remain too.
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
  if coalesce((select s.second_step_required from private.admin_security s), false)
     and not exists (select 1 from public.admin_users a where private.admin_second_step_confirmed(a.user_id)) then
    raise exception 'last_confirmed_admin'
      using errcode = 'P0001',
            detail = 'At least one admin with two-step sign-in must remain. Confirm another admin first.';
  end if;
  return null;
end;
$$;
revoke all on function private.admin_users_keep_one() from public;

-- A removed admin's checked sessions go with the row.
create or replace function private.admin_users_forget_sessions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.second_step_sessions c where c.user_id = old.user_id;
  return null;
end;
$$;
revoke all on function private.admin_users_forget_sessions() from public;

drop trigger if exists admin_users_forget_sessions on public.admin_users;
create trigger admin_users_forget_sessions after delete on public.admin_users
  for each row execute function private.admin_users_forget_sessions();

-- Optional Supabase Auth hook: MFA verification attempt -----------------------
-- Input (from Supabase Auth): { factor_id, factor_type, user_id, valid }.
-- Output: { decision: 'continue' } or { decision: 'reject', message }.
-- A wrong code is counted; the sixth try inside 15 minutes is rejected,
-- right or wrong. Tries made while rejected are not counted.
create or replace function public.hook_mfa_verification_attempt(event jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_factor uuid;
  v_valid  boolean;
  v_count  bigint;
begin
  begin
    v_factor := (event ->> 'factor_id')::uuid;
    v_valid  := coalesce((event ->> 'valid')::boolean, false);
  exception when others then
    v_factor := null;
  end;
  if v_factor is null then
    return pg_catalog.jsonb_build_object('decision', 'continue');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('private.second_step_tries:' || v_factor::text, 0));
  delete from private.second_step_tries t
   where t.failed_at < pg_catalog.now() - interval '15 minutes';

  select pg_catalog.count(*) into v_count
    from private.second_step_tries t where t.factor_id = v_factor;
  if v_count >= 5 then
    return pg_catalog.jsonb_build_object(
      'decision', 'reject',
      'message', 'Too many tries. Wait 15 minutes, then try again.');
  end if;

  if not v_valid then
    insert into private.second_step_tries (factor_id) values (v_factor);
  end if;
  return pg_catalog.jsonb_build_object('decision', 'continue');
end;
$$;
revoke all on function public.hook_mfa_verification_attempt(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.hook_mfa_verification_attempt(jsonb) to supabase_auth_admin;

do $$
begin
  if not pg_catalog.has_schema_privilege('supabase_auth_admin', 'public', 'usage') then
    grant usage on schema public to supabase_auth_admin;
  end if;
end;
$$;

-- Assertions: fail loudly if anything above did not land as intended. ---------

do $$
declare
  f    text;
  who  text;
begin
  if not pg_catalog.has_table_privilege(current_user, 'auth.mfa_factors', 'select') then
    raise exception 'admin_second_step_assert: the owner cannot read auth.mfa_factors';
  end if;
  if pg_catalog.row_security_active('auth.mfa_factors'::regclass) then
    raise exception 'admin_second_step_assert: the owner cannot see rows of auth.mfa_factors';
  end if;
  if not pg_catalog.has_table_privilege(current_user, 'auth.mfa_challenges', 'select')
     or pg_catalog.row_security_active('auth.mfa_challenges'::regclass) then
    raise exception 'admin_second_step_assert: the owner cannot read auth.mfa_challenges';
  end if;
  if pg_catalog.to_regprocedure('public.admin_second_step_passed(text, boolean)') is not null then
    raise exception 'admin_second_step_assert: the two-argument admin_second_step_passed is still there';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute a
                  where a.attrelid = 'private.second_step_sessions'::regclass and a.attname = 'factor_id'
                    and a.attnotnull and not a.attisdropped) then
    raise exception 'admin_second_step_assert: private.second_step_sessions lacks factor_id';
  end if;

  if (select pg_catalog.count(*) from pg_catalog.pg_attribute a
       where a.attrelid = 'public.admin_users'::regclass and not a.attisdropped
         and a.attname in ('second_step_factor_id', 'second_step_confirmed_at', 'second_step_confirmed_by')) <> 3 then
    raise exception 'admin_second_step_assert: admin_users lacks a second_step column';
  end if;

  if (select pg_catalog.count(*) from private.admin_security) <> 1 then
    raise exception 'admin_second_step_assert: private.admin_security must hold exactly one row';
  end if;

  foreach f in array array['private.admin_security', 'private.second_step_tries',
                           'private.second_step_sessions', 'private.second_step_site_tries',
                           'private.second_step_passed_challenges'] loop
    if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = f::regclass) then
      raise exception 'admin_second_step_assert: RLS is off on %', f;
    end if;
    if exists (select 1 from pg_catalog.pg_policy p where p.polrelid = f::regclass) then
      raise exception 'admin_second_step_assert: % has a policy', f;
    end if;
    foreach who in array array['anon', 'authenticated', 'supabase_auth_admin'] loop
      if pg_catalog.has_table_privilege(who, f, 'select,insert,update,delete,truncate,references,trigger')
         or pg_catalog.has_any_column_privilege(who, f, 'select,insert,update,references') then
        raise exception 'admin_second_step_assert: % has rights on %', who, f;
      end if;
    end loop;
  end loop;

  -- admin_users: insert on user_id and added_by only, no update at all.
  if pg_catalog.has_table_privilege('authenticated', 'public.admin_users', 'insert,update')
     or pg_catalog.has_any_column_privilege('authenticated', 'public.admin_users', 'update')
     or pg_catalog.has_any_column_privilege('anon', 'public.admin_users', 'select,insert,update,references') then
    raise exception 'admin_second_step_assert: admin_users grants are wider than intended';
  end if;
  if (select pg_catalog.array_agg(a.attname::text order by a.attname)
        from pg_catalog.pg_attribute a
       where a.attrelid = 'public.admin_users'::regclass and a.attnum > 0 and not a.attisdropped
         and pg_catalog.has_column_privilege('authenticated', a.attrelid, a.attnum, 'insert'))
     is distinct from array['added_by', 'user_id'] then
    raise exception 'admin_second_step_assert: authenticated must insert user_id and added_by only';
  end if;

  -- Functions: owner rights, empty search_path, granted one by one.
  foreach f in array array[
    'public.is_admin()', 'public.admin_second_step_state()', 'public.admin_confirm_own_second_step()',
    'public.admin_confirm_second_step(uuid)', 'public.admin_require_second_step()',
    'public.admin_second_step_begin_try(text)', 'public.admin_second_step_passed(text, boolean, uuid)',
    'public.admin_list_admins()', 'public.hook_mfa_verification_attempt(jsonb)'] loop
    if not (select p.prosecdef and coalesce(p.proconfig @> array['search_path=""'], false)
              from pg_catalog.pg_proc p where p.oid = f::regprocedure) then
      raise exception 'admin_second_step_assert: % must be SECURITY DEFINER with an empty search_path', f;
    end if;
    if pg_catalog.has_function_privilege('anon', f, 'execute') then
      raise exception 'admin_second_step_assert: anon may call %', f;
    end if;
    if pg_catalog.has_function_privilege('authenticated', f, 'execute')
       = (f = 'public.hook_mfa_verification_attempt(jsonb)') then
      raise exception 'admin_second_step_assert: wrong grant for authenticated on %', f;
    end if;
  end loop;
  if not pg_catalog.has_function_privilege('supabase_auth_admin', 'public.hook_mfa_verification_attempt(jsonb)', 'execute')
     or pg_catalog.has_function_privilege('service_role', 'public.hook_mfa_verification_attempt(jsonb)', 'execute')
     or not pg_catalog.has_schema_privilege('supabase_auth_admin', 'public', 'usage') then
    raise exception 'admin_second_step_assert: the hook grants are wrong';
  end if;

  -- Nothing but this migration's own function sets the switch, and none
  -- clears it.
  if exists (
       select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace
        where s.nspname in ('public', 'private')
          and p.prosrc ~ 'admin_security'
          and p.prosrc ~* '(update|delete\s+from|insert\s+into|truncate)\s+(only\s+)?private\.admin_security'
          and p.oid <> 'public.admin_require_second_step()'::regprocedure) then
    raise exception 'admin_second_step_assert: another function writes private.admin_security';
  end if;
end;
$$;
