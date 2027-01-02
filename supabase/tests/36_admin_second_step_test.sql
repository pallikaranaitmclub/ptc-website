-- DB36 Two-step sign-in for admins.
-- An admin who has set up an authenticator app is an admin only in a
-- session that passed the app code. A switch makes it a must for every
-- admin. Invented logins only: admin one and admin two (tests.admin_id,
-- tests.admin2_id), a third admin, and a plain user.
--
-- Tokens: tests.as_session(uid, aal, methods). 'password' and 'otp' (an
-- email code or link) give aal1; 'totp' (the app code) gives aal2. Each
-- login has one fixed session (tests.session_of). tests.confirm_admin
-- also marks that session as checked by the website; where a test
-- records an app through the functions, it marks the session itself
-- (tests.check_session, or the whole code step on the website,
-- tests.website_pass).

insert into private.app_secrets (name, secret_hash)
values ('form_gate', encode(sha256(convert_to('test-gate-secret-not-real', 'UTF8')), 'hex'));
create or replace function tests.gate() returns text language sql immutable
  as $$ select 'test-gate-secret-not-real'::text $$;

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-a000-00000000a003', 'admin.three@example.test', now());
create or replace function tests.admin3_id() returns uuid language sql immutable
  as $$ select '00000000-0000-4000-a000-00000000a003'::uuid $$;
grant usage on schema tests to supabase_auth_admin;
grant execute on all functions in schema tests to anon, authenticated, service_role, supabase_auth_admin;

-- Shape and grants -----------------------------------------------------------

select tests.ok((select count(*) from pg_attribute a
                  where a.attrelid = 'public.admin_users'::regclass and not a.attisdropped
                    and a.attname in ('second_step_factor_id', 'second_step_confirmed_at', 'second_step_confirmed_by')) = 3,
                'DB36 admin_users has the three second_step columns');
select tests.ok(to_regclass('private.admin_security') is not null
                and (select relrowsecurity from pg_class where oid = to_regclass('private.admin_security'))
                and not exists (select 1 from pg_policy where polrelid = to_regclass('private.admin_security')),
                'DB36 private.admin_security exists with RLS on and no policies');
select tests.ok(to_regclass('private.second_step_tries') is not null
                and (select relrowsecurity from pg_class where oid = to_regclass('private.second_step_tries'))
                and not exists (select 1 from pg_policy where polrelid = to_regclass('private.second_step_tries')),
                'DB36 private.second_step_tries exists with RLS on and no policies');
select tests.ok((select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                  where s.nspname = 'public' and p.prosecdef
                    and p.proname in ('is_admin', 'admin_second_step_state', 'admin_confirm_own_second_step',
                                      'admin_confirm_second_step', 'admin_require_second_step',
                                      'admin_second_step_begin_try', 'admin_second_step_passed',
                                      'admin_list_admins', 'hook_mfa_verification_attempt')) = 9,
                'DB36 the nine functions exist and are SECURITY DEFINER');
select tests.ok(to_regprocedure('public.admin_second_step_state()') is not null
                and pg_get_function_result(to_regprocedure('public.admin_second_step_state()'))
                  = 'TABLE(listed boolean, required boolean, has_verified_factor boolean, confirmed boolean, aal2 boolean, recorded boolean, checked boolean)',
                'DB36 admin_second_step_state returns listed, required, has_verified_factor, confirmed, aal2, recorded, checked');
select tests.ok(not exists (
                  select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                   where s.nspname = 'public'
                     and p.proname in ('admin_second_step_state', 'admin_confirm_own_second_step', 'admin_confirm_second_step',
                                       'admin_require_second_step', 'hook_mfa_verification_attempt',
                                       'admin_second_step_begin_try', 'admin_second_step_passed')
                     and has_function_privilege('anon', p.oid, 'execute')),
                'DB36 anon has no execute right on the new functions');
select tests.ok((select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                  where s.nspname = 'public'
                    and p.proname in ('admin_second_step_state', 'admin_confirm_own_second_step', 'admin_confirm_second_step',
                                      'admin_require_second_step', 'admin_second_step_begin_try', 'admin_second_step_passed')
                    and has_function_privilege('authenticated', p.oid, 'execute')) = 6,
                'DB36 authenticated may call the six functions (each checks the caller)');
select tests.ok((select bool_and(to_regclass(t) is not null
                                 and (select relrowsecurity from pg_class where oid = to_regclass(t))
                                 and not exists (select 1 from pg_policy where polrelid = to_regclass(t))
                                 and not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role', 'supabase_auth_admin']) r
                                                  where has_table_privilege(r, t, 'select,insert,update,delete,truncate,references,trigger')))
                   from unnest(array['private.second_step_sessions', 'private.second_step_site_tries']) t),
                'DB36 the checked sessions and the website tries: RLS on, no policies, no rights for any API role');

-- A1 An admin with a recorded app is an admin only after the app code ---------

begin;
do $$
declare fid uuid; other uuid;
begin
  fid := tests.confirm_admin(tests.admin_id());

  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.ok(public.is_admin() is false, 'DB36 A1 recorded app, password only (aal1): not an admin');
  perform tests.as_session(tests.admin_id(), 'aal1', array['otp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A1 recorded app, email code only (aal1, amr otp): not an admin');
  perform tests.as_user(tests.admin_id());
  perform tests.ok(public.is_admin() is false, 'DB36 A1 recorded app, token without aal: not an admin');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password']);
  perform tests.ok(public.is_admin() is false, 'DB36 A1 recorded app, aal2 but amr has no totp: not an admin');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is true, 'DB36 A1 recorded app, password then app code (aal2, amr totp): an admin');
  perform tests.as_session(tests.admin_id(), 'aal2', array['otp', 'totp']);
  perform tests.ok(public.is_admin() is true, 'DB36 A1 recorded app, email code then app code (aal2, amr totp): an admin');

  -- a second verified second step appears
  perform tests.as_owner();
  other := tests.add_factor(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A1 a second verified app on the login: not an admin, even at aal2');
  perform tests.as_owner();
  update auth.mfa_factors set status = 'unverified' where id = other;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is true, 'DB36 A1 an unfinished second set-up does not count');
  perform tests.as_owner();
  delete from auth.mfa_factors where id = other;
  other := tests.add_factor(tests.admin_id(), 'phone');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A1 a verified second step of another kind on the login: not an admin');
  perform tests.as_owner();
  delete from auth.mfa_factors where id = other;

  -- the recorded one is not an authenticator app
  update auth.mfa_factors set factor_type = 'webauthn' where id = fid;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A1 the recorded second step is not an authenticator app: not an admin');
  perform tests.as_owner();
  update auth.mfa_factors set factor_type = 'totp' where id = fid;

  -- the recorded app is no longer verified, belongs to someone else, is gone
  update auth.mfa_factors set status = 'unverified' where id = fid;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A1 the recorded app is not verified: not an admin');
  perform tests.as_owner();
  update auth.mfa_factors set status = 'verified', user_id = tests.user_id() where id = fid;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A1 the recorded app belongs to another login: not an admin');
  perform tests.as_owner();
  delete from auth.mfa_factors where id = fid;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A1 the recorded app was deleted: not an admin at aal2');
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.ok(public.is_admin() is false, 'DB36 A1 the recorded app was deleted: not an admin at aal1');

  -- a new app after that is not enough until it is confirmed
  perform tests.as_owner();
  perform tests.add_factor(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A1 a new app after the recorded one was deleted: not an admin until confirmed');
end $$;
rollback;

-- A3 Switch off, nothing set up: as before. A2 Switch on: set-up is a must ----

begin;
do $$
begin
  perform tests.as_user(tests.admin_id());
  perform tests.ok(public.is_admin() is true, 'DB36 A3 switch off, no app: an admin as before (token without aal)');
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.ok(public.is_admin() is true, 'DB36 A3 switch off, no app: an admin as before (aal1 password)');
  perform tests.as_session(tests.user_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A3 a login that is not listed is never an admin, even at aal2');

  -- an app that is set up but not recorded
  perform tests.as_owner();
  perform tests.add_factor(tests.admin_id(), 'totp', 'unverified');
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.ok(public.is_admin() is true, 'DB36 A3 switch off, a set-up that was started but not finished: still an admin');
  perform tests.as_owner();
  update auth.mfa_factors set status = 'verified' where user_id = tests.admin_id();
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.ok(public.is_admin() is false, 'DB36 A3 switch off, app set up but not recorded, aal1: not an admin');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A3 switch off, app set up but not recorded, aal2: not an admin');
  perform tests.as_owner();
  delete from auth.mfa_factors where user_id = tests.admin_id();

  -- switch on
  update private.admin_security set second_step_required = true;
  perform tests.as_user(tests.admin_id());
  perform tests.ok(public.is_admin() is false, 'DB36 A2 switch on, no app: not an admin (token without aal)');
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.ok(public.is_admin() is false, 'DB36 A2 switch on, no app: not an admin (aal1)');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A2 switch on, no app: not an admin (aal2)');
  perform tests.as_owner();
  perform tests.add_factor(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A2 switch on, app set up but not recorded: not an admin (aal2)');
  perform tests.as_owner();
  update public.admin_users set second_step_factor_id = (select id from auth.mfa_factors where user_id = tests.admin_id()),
         second_step_confirmed_at = now() where user_id = tests.admin_id();
  perform tests.check_session(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is true, 'DB36 A2 switch on, app recorded, app code passed: an admin');
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.ok(public.is_admin() is false, 'DB36 A2 switch on, app recorded, password only: not an admin');
end $$;
select tests.as_anon();
select tests.throws('select public.is_admin()', '42501', 'DB36 anon still cannot call is_admin()');
rollback;

-- admin_second_step_state ----------------------------------------------------

begin;
do $$
declare s record; fid uuid;
begin
  perform tests.as_session(tests.user_id(), 'aal1', array['password']);
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.listed is false and s.required is null and s.has_verified_factor is null
                   and s.confirmed is null and s.aal2 is null and s.recorded is null,
                   'DB36 state: a login that is not listed learns only listed = false', to_jsonb(s)::text);

  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.listed and not s.required and not s.has_verified_factor and not s.confirmed
                   and not s.aal2 and not s.recorded and not s.checked,
                   'DB36 state: admin with no app, switch off', to_jsonb(s)::text);

  perform tests.as_owner();
  fid := tests.add_factor(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.listed and not s.required and s.has_verified_factor and not s.confirmed and s.aal2 and not s.recorded
                   and not s.checked,
                   'DB36 state: app set up, not recorded yet, app code passed, session not checked', to_jsonb(s)::text);

  perform tests.as_owner();
  update public.admin_users set second_step_factor_id = fid, second_step_confirmed_at = now() where user_id = tests.admin_id();
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.listed and s.has_verified_factor and s.confirmed and not s.aal2 and s.recorded,
                   'DB36 state: app recorded, password only', to_jsonb(s)::text);
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.listed and s.has_verified_factor and s.confirmed and s.aal2 and s.recorded and not s.checked,
                   'DB36 state: app recorded, app code passed, session not checked', to_jsonb(s)::text);
  perform tests.website_pass(tests.admin_id());
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.listed and s.has_verified_factor and s.confirmed and s.aal2 and s.recorded and s.checked,
                   'DB36 state: app recorded, app code passed, session checked by the website', to_jsonb(s)::text);

  perform tests.as_owner();
  delete from auth.mfa_factors where id = fid;
  update private.admin_security set second_step_required = true;
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.listed and s.required and not s.has_verified_factor and not s.confirmed and not s.aal2 and s.recorded,
                   'DB36 state: recorded app deleted, switch on', to_jsonb(s)::text);
end $$;
select tests.as_anon();
select tests.throws('select * from public.admin_second_step_state()', '42501', 'DB36 state: anon cannot call it');
rollback;

-- Sessions checked through the website ---------------------------------------
-- With an app recorded, a session is an admin session only when the
-- website checked the code for it: a row for the token's session_id in
-- private.second_step_sessions, for this login, in the last 30 days.

begin;
do $$
declare
  other constant uuid := '00000000-0000-4000-a000-0000000005e6';
  s record;
begin
  perform tests.confirm_admin(tests.admin_id());

  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is true, 'DB36 checked: app code passed in a session the website checked: an admin');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp'], other);
  perform tests.ok(public.is_admin() is false,
                   'DB36 checked: aal2 and totp in a session the website did not check: not an admin');
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.confirmed and s.aal2 and not s.checked, 'DB36 checked: state says aal2 but not checked', to_jsonb(s)::text);
  perform tests.as_session_raw(tests.admin_id(), 'aal2', array['password', 'totp'], null);
  perform tests.ok(public.is_admin() is false, 'DB36 checked: a token with no session_id: not an admin');
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.checked is false, 'DB36 checked: state says not checked for a token with no session_id');
  perform tests.as_session_raw(tests.admin_id(), 'aal2', array['password', 'totp'], 'not-a-session-id');
  perform tests.ok(public.is_admin() is false, 'DB36 checked: a session_id that is not a uuid: not an admin');
  perform tests.as_session_raw(tests.admin_id(), 'aal2', array['password', 'totp'], '');
  perform tests.ok(public.is_admin() is false, 'DB36 checked: an empty session_id: not an admin');
  perform tests.as_session_raw(tests.admin_id(), 'aal2', array['password', 'totp'],
                               tests.session_of(tests.admin_id())::text || ' ');
  perform tests.ok(public.is_admin() is false, 'DB36 checked: a session_id with extra characters: not an admin');

  -- a row for the same session id under another login does not count
  perform tests.as_owner();
  insert into private.second_step_sessions (session_id, user_id, factor_id)
  values (other, tests.user_id(), (select second_step_factor_id from public.admin_users where user_id = tests.admin_id()));
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp'], other);
  perform tests.ok(public.is_admin() is false, 'DB36 checked: a checked session of another login does not count');

  -- 30 days
  perform tests.as_owner();
  update private.second_step_sessions set checked_at = now() - interval '29 days 23 hours' where user_id = tests.admin_id();
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is true, 'DB36 checked: a session checked just under 30 days ago still counts');
  perform tests.as_owner();
  update private.second_step_sessions set checked_at = now() - interval '30 days 1 minute' where user_id = tests.admin_id();
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 checked: a session checked more than 30 days ago does not count');
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.checked is false, 'DB36 checked: state says not checked after 30 days');

  -- a checked session alone is not enough
  perform tests.as_owner();
  update private.second_step_sessions set checked_at = now() where user_id = tests.admin_id();
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.ok(public.is_admin() is false, 'DB36 checked: a checked session with the password only: not an admin');
end $$;
rollback;

-- The doors of the code step: who may call them
begin;
select tests.as_anon();
select tests.throws(format('select public.admin_second_step_begin_try(%L)', tests.gate()), '42501',
                    'DB36 doors: anon cannot start a try');
select tests.throws(format('select public.admin_second_step_passed(%L, true, gen_random_uuid())', tests.gate()), '42501',
                    'DB36 doors: anon cannot report a pass');
rollback;

begin;
do $$
declare
  st text; msg text; det text; hint text; blob text := ''; i int; secret text; call text;
  sid constant text := tests.session_of(tests.admin_id())::text;
  cid uuid;
begin
  perform tests.confirm_admin(tests.admin_id());
  cid := tests.accepted_challenge(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);

  -- wrong, empty and missing gate: one answer, for both doors
  foreach call in array array['select public.admin_second_step_begin_try(%s)',
                              'select public.admin_second_step_passed(%s, true, ' || quote_literal(cid) || ')',
                              'select public.admin_second_step_passed(%s, false, ' || quote_literal(cid) || ')'] loop
    foreach secret in array array[quote_literal('wrong-gate-value'), quote_literal(''), 'null',
                                  quote_literal(tests.gate() || 'x')] loop
      begin
        execute format(call, secret);
        st := 'none'; msg := ''; det := ''; hint := '';
      exception when others then
        get stacked diagnostics st = returned_sqlstate, msg = message_text, det = pg_exception_detail, hint = pg_exception_hint;
      end;
      perform tests.ok(st = '42501' and msg = 'not_allowed' and coalesce(det, '') = '' and coalesce(hint, '') = '',
                       format('DB36 doors: %s is refused with 42501 not_allowed and no detail', format(call, secret)),
                       st || ' ' || msg);
      blob := blob || ' ' || msg || ' ' || coalesce(det, '') || ' ' || coalesce(hint, '');
    end loop;
  end loop;

  -- a session that may not be marked gets the same answer
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  begin
    perform public.admin_second_step_passed(tests.gate(), true, cid);
    st := 'none'; msg := '';
  exception when others then
    get stacked diagnostics st = returned_sqlstate, msg = message_text, det = pg_exception_detail, hint = pg_exception_hint;
  end;
  perform tests.ok(st = '42501' and msg = 'not_allowed' and coalesce(det, '') = '' and coalesce(hint, '') = '',
                   'DB36 doors: marking a session that did not pass the app code is refused the same way', st || ' ' || msg);
  blob := blob || ' ' || msg || ' ' || coalesce(det, '') || ' ' || coalesce(hint, '');

  -- the gate is not set up: the same answer
  perform tests.as_owner();
  delete from private.app_secrets where name = 'form_gate';
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  begin
    perform public.admin_second_step_begin_try(tests.gate());
    st := 'none'; msg := '';
  exception when others then
    get stacked diagnostics st = returned_sqlstate, msg = message_text, det = pg_exception_detail, hint = pg_exception_hint;
  end;
  perform tests.ok(st = '42501' and msg = 'not_allowed' and coalesce(det, '') = '' and coalesce(hint, '') = '',
                   'DB36 doors: with no gate set up every call is refused the same way', st || ' ' || msg);
  blob := blob || ' ' || msg || ' ' || coalesce(det, '') || ' ' || coalesce(hint, '');

  -- a challenge that cannot be passed gets the same answer
  perform tests.as_owner();
  insert into private.app_secrets (name, secret_hash)
  values ('form_gate', encode(sha256(convert_to(tests.gate(), 'UTF8')), 'hex'));
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform public.admin_second_step_passed(tests.gate(), false, cid);   -- passed once
  foreach secret in array array['null', quote_literal(gen_random_uuid()), quote_literal(cid)] loop
    begin
      execute format('select public.admin_second_step_passed(%L, false, %s)', tests.gate(), secret);
      st := 'none'; msg := '';
    exception when others then
      get stacked diagnostics st = returned_sqlstate, msg = message_text, det = pg_exception_detail, hint = pg_exception_hint;
    end;
    perform tests.ok(st = '42501' and msg = 'not_allowed' and coalesce(det, '') = '' and coalesce(hint, '') = '',
                     format('DB36 doors: a pass with %s is refused the same way',
                            case secret when 'null' then 'no challenge' when quote_literal(cid) then 'a challenge passed before'
                                        else 'an unknown challenge' end), st || ' ' || msg);
    blob := blob || ' ' || msg || ' ' || coalesce(det, '') || ' ' || coalesce(hint, '');
  end loop;

  perform tests.ok(position(cid::text in blob) = 0, 'DB36 doors: no refusal carries a challenge id', blob);
  perform tests.ok(position(tests.admin_id()::text in blob) = 0 and position(sid in blob) = 0
                   and position(tests.gate() in blob) = 0 and position('wrong-gate-value' in blob) = 0,
                   'DB36 doors: no refusal carries a user id, a session id or the gate', blob);
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_site_tries) = 0
                   and (select count(*) from private.second_step_sessions where checked_at > now() - interval '1 second'
                          and session_id <> tests.session_of(tests.admin_id())) = 0,
                   'DB36 doors: the refused calls counted no try and marked no session');
  perform tests.ok(pg_get_function_result('public.admin_second_step_begin_try(text)'::regprocedure) = 'boolean'
                   and pg_get_function_result('public.admin_second_step_passed(text, boolean, uuid)'::regprocedure) = 'void'
                   and to_regprocedure('public.admin_second_step_passed(text, boolean)') is null,
                   'DB36 doors: begin_try returns only true or false, passed returns nothing');
end $$;
rollback;

-- Tries: 5 in 15 minutes per login
begin;
do $$
declare r boolean; i int; n bigint;
begin
  perform tests.confirm_admin(tests.admin_id());
  perform tests.add_factor(tests.user_id());
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  for i in 1..5 loop
    r := public.admin_second_step_begin_try(tests.gate());
    perform tests.ok(r is true, format('DB36 tries: try %s of 5 may go ahead', i));
  end loop;
  r := public.admin_second_step_begin_try(tests.gate());
  perform tests.ok(r is false, 'DB36 tries: the sixth try in 15 minutes is told to wait');
  r := public.admin_second_step_begin_try(tests.gate());
  perform tests.ok(r is false, 'DB36 tries: and so is the next one');
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_site_tries where user_id = tests.admin_id()) = 5,
                   'DB36 tries: 5 tries are kept; a try that is told to wait is not counted');

  -- another login has its own count, as a member with a login too
  perform tests.as_session(tests.user_id(), 'aal1', array['otp']);
  r := public.admin_second_step_begin_try(tests.gate());
  perform tests.ok(r is true, 'DB36 tries: another login is not held');
  perform tests.website_pass(tests.user_id(), false);
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_site_tries where user_id = tests.admin_id()) = 5
                   and (select count(*) from private.second_step_site_tries where user_id = tests.user_id()) = 0,
                   'DB36 tries: a pass takes back the caller''s own try, never another login''s');

  -- a pass takes back one try
  update private.second_step_site_tries set tried_at = tried_at - interval '1 minute'
   where id = (select min(id) from private.second_step_site_tries where user_id = tests.admin_id());
  perform tests.website_pass(tests.admin_id(), false);
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_site_tries where user_id = tests.admin_id()) = 4
                   and (select count(*) from private.second_step_site_tries
                         where user_id = tests.admin_id() and tried_at < now() - interval '30 seconds') = 1,
                   'DB36 tries: a pass takes back one try, the newest');
  perform tests.ok((select count(*) from private.second_step_sessions where user_id = tests.admin_id()
                      and session_id <> tests.session_of(tests.admin_id())) = 0
                   and (select count(*) from private.second_step_sessions where user_id = tests.user_id()) = 0,
                   'DB36 tries: a pass without marking records no session');
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  r := public.admin_second_step_begin_try(tests.gate());
  perform tests.ok(r is true, 'DB36 tries: after a pass one more try may go ahead');
  r := public.admin_second_step_begin_try(tests.gate());
  perform tests.ok(r is false, 'DB36 tries: and then the login waits again');
  perform tests.lives(format('select tests.website_pass(%L, false)', tests.admin_id()),
                      'DB36 tries: a pass takes back one more try');
  perform tests.as_owner();
  delete from private.second_step_site_tries where user_id = tests.admin_id();
  perform tests.lives(format('select tests.website_pass(%L, false)', tests.admin_id()),
                      'DB36 tries: a pass with no try left to take back does not fail');

  -- 14 minutes on: still waiting. 16 minutes on: free, old tries gone.
  perform tests.as_owner();
  delete from private.second_step_site_tries where user_id = tests.admin_id();
  insert into private.second_step_site_tries (user_id, tried_at)
  select tests.admin_id(), now() - interval '14 minutes' from generate_series(1, 5);
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  r := public.admin_second_step_begin_try(tests.gate());
  perform tests.ok(r is false, 'DB36 tries: still waiting 14 minutes after 5 tries');
  perform tests.as_owner();
  update private.second_step_site_tries set tried_at = tried_at - interval '2 minutes' where user_id = tests.admin_id();
  insert into private.second_step_site_tries (user_id, tried_at) values (tests.user_id(), now() - interval '16 minutes');
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  r := public.admin_second_step_begin_try(tests.gate());
  perform tests.ok(r is true, 'DB36 tries: free again once 15 minutes have passed');
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_site_tries where user_id = tests.admin_id()) = 1,
                   'DB36 tries: the login''s tries older than 15 minutes are removed');
  perform tests.ok((select count(*) from private.second_step_site_tries where user_id = tests.user_id()) = 1,
                   'DB36 tries: another login''s rows are left alone');

  -- READ COMMITTED only, as for removing an admin
  perform tests.ok((select p.prosrc ~ 'transaction_isolation' and p.prosrc ~ 'pg_advisory_xact_lock'
                      from pg_proc p where p.oid = 'public.admin_second_step_begin_try(text)'::regprocedure),
                   'DB36 tries: begin_try takes a lock per login and checks the isolation level');
  perform tests.ok((select p.prosrc ~ 'transaction_isolation' and p.prosrc ~ 'pg_advisory_xact_lock'
                           and p.prosrc ~ 'private\.second_step_site_tries:'
                      from pg_proc p where p.oid = 'public.admin_second_step_passed(text, boolean, uuid)'::regprocedure)
                   and (select p.prosrc ~ 'private\.second_step_site_tries:'
                          from pg_proc p where p.oid = 'public.admin_second_step_begin_try(text)'::regprocedure),
                   'DB36 tries: passed takes the same lock per login and checks the isolation level');
end $$;
rollback;

begin isolation level repeatable read;
select tests.as_session(tests.admin_id(), 'aal1', array['password']);
select tests.throws(format('select public.admin_second_step_begin_try(%L)', tests.gate()), '42501',
                    'DB36 tries: a try under REPEATABLE READ is refused', 'not_allowed');
rollback;

begin isolation level repeatable read;
select tests.add_factor(tests.user_id());
insert into auth.mfa_challenges (id, factor_id, verified_at)
select '00000000-0000-4000-a000-0000000005ec', f.id, clock_timestamp() from auth.mfa_factors f where f.user_id = tests.user_id();
select tests.as_session(tests.user_id(), 'aal2', array['password', 'totp']);
select tests.throws(format('select public.admin_second_step_passed(%L, false, %L)', tests.gate(), '00000000-0000-4000-a000-0000000005ec'),
                    '42501', 'DB36 tries: a pass under REPEATABLE READ is refused', 'not_allowed');
select tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', tests.gate(), '00000000-0000-4000-a000-0000000005ec'),
                    '42501', 'DB36 tries: a marked pass under REPEATABLE READ is refused', 'not_allowed');
rollback;

-- Marking a session as checked
begin;
do $$
declare
  sid constant uuid := tests.session_of(tests.admin_id());
  old1 constant uuid := '00000000-0000-4000-a000-0000000005e7';
  old2 constant uuid := '00000000-0000-4000-a000-0000000005e8';
  t0 timestamptz; cid uuid; fid uuid;
begin
  fid := tests.add_factor(tests.admin_id());
  perform tests.add_factor(tests.user_id());
  update public.admin_users set second_step_factor_id = fid, second_step_confirmed_at = now() where user_id = tests.admin_id();
  cid := tests.accepted_challenge(tests.admin_id());

  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', tests.gate(), cid), '42501',
                       'DB36 mark: refused at aal1 (password only)', 'not_allowed');
  perform tests.as_session(tests.admin_id(), 'aal1', array['otp']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', tests.gate(), cid), '42501',
                       'DB36 mark: refused at aal1 (email code only)', 'not_allowed');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', tests.gate(), cid), '42501',
                       'DB36 mark: refused when amr has no totp', 'not_allowed');
  perform tests.as_session_raw(tests.admin_id(), 'aal2', array['password', 'totp'], null);
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', tests.gate(), cid), '42501',
                       'DB36 mark: refused for a token with no session_id', 'not_allowed');
  perform tests.as_session_raw(tests.admin_id(), 'aal2', array['password', 'totp'], 'not-a-session-id');
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', tests.gate(), cid), '42501',
                       'DB36 mark: refused for a session_id that is not a uuid', 'not_allowed');
  perform tests.as_session_raw(tests.admin_id(), 'aal1', array['otp'], null);
  perform tests.lives(format('select public.admin_second_step_passed(%L, false, %L)', tests.gate(), cid),
                      'DB36 mark: a pass without marking needs neither aal2 nor a session_id');
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_sessions) = 0, 'DB36 mark: nothing was marked so far');

  -- it works, and only for the caller's own session
  insert into private.second_step_sessions (session_id, user_id, factor_id, checked_at) values
    (old1, tests.admin_id(), fid, now() - interval '31 days'),
    (old2, tests.user_id(),  fid, now() - interval '31 days');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 mark: before the website marks the session, not an admin');
  perform tests.website_pass(tests.admin_id());
  perform tests.ok(public.is_admin() is true, 'DB36 mark: after the website marks the session, an admin');
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_sessions
                     where session_id = sid and user_id = tests.admin_id() and factor_id = fid
                       and checked_at > now() - interval '1 minute') = 1,
                   'DB36 mark: the row holds the token''s session_id, the caller and the app of the challenge');
  perform tests.ok(not exists (select 1 from private.second_step_sessions where session_id = old1)
                   and exists (select 1 from private.second_step_sessions where session_id = old2),
                   'DB36 mark: the caller''s rows older than 30 days are removed, other logins'' rows are not');
  perform tests.ok((select count(*) from public.audit_log where table_name like 'second_step%') = 0,
                   'DB36 mark: checked sessions and tries are not admin changes and stay out of audit_log');

  -- again: nothing new, the time is kept
  select checked_at into t0 from private.second_step_sessions where session_id = sid;
  perform tests.lives(format('select tests.website_pass(%L)', tests.admin_id()),
                      'DB36 mark: marking the same session again does not fail');
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_sessions where user_id = tests.admin_id()) = 1
                   and (select checked_at from private.second_step_sessions where session_id = sid) = t0,
                   'DB36 mark: marking again adds no row and keeps the first time');

  -- a row past 30 days is replaced by a fresh one
  update private.second_step_sessions set checked_at = now() - interval '31 days' where session_id = sid;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 mark: after 30 days the session is not an admin session');
  perform tests.website_pass(tests.admin_id());
  perform tests.ok(public.is_admin() is true, 'DB36 mark: entering the code again on the website makes it one again');

  -- another login marking its own session does nothing for this one
  perform tests.as_owner();
  delete from private.second_step_sessions where user_id = tests.admin_id();
  perform tests.website_pass(tests.user_id());
  perform tests.ok(public.is_admin() is false, 'DB36 mark: a login that is not listed is not an admin with a checked session either');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 mark: another login''s pass does not mark this login''s session');
end $$;
rollback;

-- Tries from several connections at once: never more than 5 go ahead.
-- Needs the dblink extension and a second connection to this database;
-- where that is not possible the check is left out.
do $$
declare
  conn text; i int; went int := 0; waited int := 0; r record; n bigint; ready boolean := true;
begin
  begin
    create extension if not exists dblink with schema extensions;
    for i in 1..8 loop
      perform extensions.dblink_connect('try' || i, format('host=%s port=%s dbname=%L user=%L',
        coalesce(host(inet_server_addr()), 'localhost'), current_setting('port'), current_database(), current_user));
    end loop;
  exception when others then
    ready := false;
    raise notice '# DB36 tries from several connections: left out (%)', sqlerrm;
  end;
  if ready then
    for i in 1..8 loop
      perform extensions.dblink_send_query('try' || i, format(
        $q$with s as materialized (select tests.as_session(%L, 'aal1', array['password']))
           select public.admin_second_step_begin_try(%L) as went, pg_sleep(0.15) from s$q$,
        tests.admin_id(), tests.gate()));
    end loop;
    for i in 1..8 loop
      for r in select * from extensions.dblink_get_result('try' || i) as t(went boolean, slept text) loop
        if r.went then went := went + 1; else waited := waited + 1; end if;
      end loop;
      perform extensions.dblink_disconnect('try' || i);
    end loop;
    select count(*) into n from private.second_step_site_tries where user_id = tests.admin_id();
    perform tests.ok(went = 5 and waited = 3 and n = 5,
                     'DB36 tries: of 8 tries sent at once from 8 connections, 5 go ahead and 3 wait',
                     format('%s went ahead, %s waited, %s rows', went, waited, n));
    delete from private.second_step_site_tries;
  end if;
end $$;

-- The website's own code check -------------------------------------------------
-- admin_second_step_passed takes the challenge (auth.mfa_challenges) the
-- website had Supabase Auth check. A session is marked only for such a
-- challenge, and not while Supabase Auth has accepted another code for
-- the login in the last 15 minutes that the website did not pass.

select tests.ok((select bool_and(to_regclass(t) is not null
                                 and (select relrowsecurity from pg_class where oid = to_regclass(t))
                                 and not exists (select 1 from pg_policy where polrelid = to_regclass(t))
                                 and not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role', 'supabase_auth_admin']) r
                                                  where has_table_privilege(r, t, 'select,insert,update,delete,truncate,references,trigger')))
                   from unnest(array['private.second_step_passed_challenges']) t),
                'DB36 the passed challenges: RLS on, no policies, no rights for any API role');
select tests.ok(exists (select 1 from pg_attribute a where a.attrelid = 'private.second_step_sessions'::regclass
                         and a.attname = 'factor_id' and a.attnotnull and not a.attisdropped),
                'DB36 a checked session always names its app (factor_id not null)');

-- Which challenge may be passed
begin;
do $$
declare
  fid uuid; c uuid; f2 uuid; gate constant text := tests.gate();
begin
  fid := tests.confirm_admin(tests.admin_id());
  delete from private.second_step_sessions;
  perform tests.add_factor(tests.user_id());

  -- not accepted; accepted too long ago; another login's; unknown; none
  c := tests.add_challenge(fid);
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', gate, c), '42501',
                       'DB36 pass: a challenge Supabase Auth did not accept is refused', 'not_allowed');
  perform tests.throws(format('select public.admin_second_step_passed(%L, false, %L)', gate, c), '42501',
                       'DB36 pass: and without marking too', 'not_allowed');
  perform tests.as_owner();
  perform tests.accept_challenge(c, clock_timestamp() - interval '2 minutes 5 seconds');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, false, %L)', gate, c), '42501',
                       'DB36 pass: a challenge accepted more than 2 minutes ago is refused', 'not_allowed');
  perform tests.as_owner();
  perform tests.accept_challenge(c, clock_timestamp() - interval '1 minute 50 seconds');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.lives(format('select public.admin_second_step_passed(%L, false, %L)', gate, c),
                      'DB36 pass: a challenge accepted under 2 minutes ago is passed');
  perform tests.throws(format('select public.admin_second_step_passed(%L, false, %L)', gate, c), '42501',
                       'DB36 pass: a challenge cannot be passed twice', 'not_allowed');
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', gate, c), '42501',
                       'DB36 pass: a challenge passed without marking cannot be used to mark later', 'not_allowed');

  perform tests.as_owner();
  c := tests.accepted_challenge(tests.user_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', gate, c), '42501',
                       'DB36 pass: a challenge of another login is refused', 'not_allowed');
  perform tests.throws(format('select public.admin_second_step_passed(%L, false, %L)', gate, c), '42501',
                       'DB36 pass: a challenge of another login is refused without marking too', 'not_allowed');
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', gate, gen_random_uuid()), '42501',
                       'DB36 pass: an unknown challenge is refused', 'not_allowed');
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, null)', gate), '42501',
                       'DB36 pass: no challenge is refused', 'not_allowed');
  perform tests.as_session(tests.user_id(), 'aal2', array['password', 'totp']);
  perform tests.lives(format('select public.admin_second_step_passed(%L, false, %L)', gate, c),
                      'DB36 pass: (the other login passes its own challenge)');

  -- a challenge of an app that is not verified, or not an authenticator app
  perform tests.as_owner();
  f2 := tests.add_factor(tests.admin_id(), 'totp', 'unverified');
  c := tests.add_challenge(f2, clock_timestamp());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, false, %L)', gate, c), '42501',
                       'DB36 pass: a challenge of an app that is not verified is refused', 'not_allowed');
  perform tests.as_owner();
  update auth.mfa_factors set status = 'verified', factor_type = 'phone' where id = f2;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, false, %L)', gate, c), '42501',
                       'DB36 pass: a challenge of a second step that is not an authenticator app is refused', 'not_allowed');
  -- the app is deleted: its challenges go with it
  perform tests.as_owner();
  delete from auth.mfa_factors where id = f2;
  c := tests.accepted_challenge(tests.admin_id());
  delete from auth.mfa_factors where id = fid;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, false, %L)', gate, c), '42501',
                       'DB36 pass: a challenge of an app that was deleted is refused', 'not_allowed');
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_sessions) = 0
                   and (select count(*) from private.second_step_passed_challenges) = 2,
                   'DB36 pass: the refused calls marked no session and recorded no challenge');

  -- passed challenges are kept 24 hours
  update private.second_step_passed_challenges set passed_at = passed_at - interval '25 hours' where user_id = tests.admin_id();
  perform tests.website_pass(tests.user_id(), false);
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_passed_challenges where user_id = tests.admin_id()) = 0
                   and (select count(*) from private.second_step_passed_challenges where user_id = tests.user_id()) = 2,
                   'DB36 pass: passed challenges older than 24 hours are removed on a call, newer ones kept');
end $$;
rollback;

-- A code accepted outside the website
begin;
do $$
declare
  fid uuid; outside uuid; w1 uuid; w2 uuid; w3 uuid; r boolean; s record; n bigint; f2 uuid;
  dev2 constant uuid := '00000000-0000-4000-a000-0000000005ea';
  gate constant text := tests.gate();
begin
  fid := tests.confirm_admin(tests.admin_id());
  delete from private.second_step_sessions;

  -- nothing accepted yet: a try may go ahead
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  r := public.admin_second_step_begin_try(gate);
  perform tests.ok(r is true, 'DB36 outside: with no code accepted outside the website a try may go ahead');

  -- Supabase Auth accepts a code for the login, not through the website;
  -- the website then has a code accepted too and reports it
  perform tests.as_owner();
  outside := tests.accepted_challenge(tests.admin_id());
  w1 := tests.accepted_challenge(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', gate, w1), '42501',
                       'DB36 outside: a website pass within 15 minutes of a code accepted outside the website is refused',
                       'not_allowed');
  perform tests.ok(public.is_admin() is false, 'DB36 outside: the session is not an admin session');
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.aal2 and not s.checked, 'DB36 outside: state says the session is not checked', to_jsonb(s)::text);
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_sessions) = 0
                   and (select count(*) from private.second_step_passed_challenges) = 0
                   and (select count(*) from private.second_step_site_tries where user_id = tests.admin_id()) = 1,
                   'DB36 outside: the refusal marks nothing, records no challenge and keeps the try');

  -- and the website does not start another try meanwhile
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  r := public.admin_second_step_begin_try(gate);
  perform tests.ok(r is false, 'DB36 outside: begin_try says wait while such a code is within 15 minutes');
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_site_tries where user_id = tests.admin_id()) = 1,
                   'DB36 outside: and counts no try for it');
  perform tests.as_session(tests.user_id(), 'aal1', array['password']);
  r := public.admin_second_step_begin_try(gate);
  perform tests.ok(r is true, 'DB36 outside: a login with no app at all may try (true unless 5 tries)');

  -- a pass that does not mark (the password pages) is not held back
  perform tests.as_owner();
  w2 := tests.accepted_challenge(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal1', array['otp']);
  perform tests.lives(format('select public.admin_second_step_passed(%L, false, %L)', gate, w2),
                      'DB36 outside: a pass without marking is not refused for it');
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_sessions) = 0
                   and exists (select 1 from private.second_step_passed_challenges where challenge_id = w2 and user_id = tests.admin_id()),
                   'DB36 outside: a pass without marking marks nothing and records its challenge');

  -- 14 minutes on: still held. 16 minutes on: a fresh website pass works.
  perform tests.accept_challenge(outside, clock_timestamp() - interval '14 minutes');
  perform tests.accept_challenge(w1, clock_timestamp() - interval '14 minutes');
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  r := public.admin_second_step_begin_try(gate);
  perform tests.ok(r is false, 'DB36 outside: still waiting 14 minutes after that code');
  -- the pass door holds to the same 15 minutes by itself, with no begin_try before it
  perform tests.as_owner();
  delete from auth.mfa_challenges where id = w1;
  w3 := tests.accepted_challenge(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', gate, w3), '42501',
                       'DB36 outside: a marked pass 14 minutes after that code is refused by the pass door itself',
                       'not_allowed');
  perform tests.as_owner();
  perform tests.accept_challenge(outside, clock_timestamp() - interval '16 minutes');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.lives(format('select public.admin_second_step_passed(%L, true, %L)', gate, w3),
                      'DB36 outside: the same marked pass works once that code is 16 minutes old');
  perform tests.ok(public.is_admin() is true, 'DB36 outside: and the session is then an admin session');
  perform tests.as_owner();
  delete from private.second_step_sessions;
  w1 := tests.add_challenge(fid);
  perform tests.accept_challenge(outside, clock_timestamp() - interval '16 minutes');
  perform tests.accept_challenge(w1, clock_timestamp() - interval '16 minutes');
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  r := public.admin_second_step_begin_try(gate);
  perform tests.ok(r is true, 'DB36 outside: after 15 minutes a try may go ahead again');
  perform tests.website_pass(tests.admin_id());
  perform tests.ok(public.is_admin() is true, 'DB36 outside: after 15 minutes a fresh website pass marks the session: an admin');

  -- two devices within 15 minutes: both work
  perform tests.website_pass(tests.admin_id(), true, dev2);
  perform tests.ok(public.is_admin() is true, 'DB36 two devices: a second website pass on another device within 15 minutes works');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is true, 'DB36 two devices: and the first device is still an admin session');
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_sessions where user_id = tests.admin_id() and factor_id = fid) = 2,
                   'DB36 two devices: both sessions are recorded, with the app');

  -- a pass without marking on one device does not hold back a marked pass on another
  delete from private.second_step_sessions;
  perform tests.website_pass(tests.admin_id(), false, dev2);
  perform tests.lives(format('select tests.website_pass(%L)', tests.admin_id()),
                      'DB36 two devices: after a pass without marking on one device, a marked pass on another works');
  perform tests.ok(public.is_admin() is true, 'DB36 two devices: and that session is an admin session');

  -- a code accepted for ANY app of the login counts, not only the recorded one
  perform tests.as_owner();
  delete from private.second_step_sessions;
  f2 := tests.add_factor(tests.admin_id(), 'phone', 'unverified');
  perform tests.add_challenge(f2, clock_timestamp());
  w1 := tests.accepted_challenge(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_second_step_passed(%L, true, %L)', gate, w1), '42501',
                       'DB36 outside: a code accepted for another second step of the login holds the pass back too',
                       'not_allowed');
  r := public.admin_second_step_begin_try(gate);
  perform tests.ok(r is false, 'DB36 outside: and begin_try says wait for it too');
  -- another login's accepted code does not count
  perform tests.as_owner();
  delete from auth.mfa_factors where id = f2;
  delete from auth.mfa_challenges where id = w1;
  perform tests.add_factor(tests.user_id());
  perform tests.accepted_challenge(tests.user_id());
  perform tests.lives(format('select tests.website_pass(%L)', tests.admin_id()),
                      'DB36 outside: a code accepted for another login does not hold this login back');
end $$;
rollback;

-- A checked session belongs to one app
begin;
insert into public.admin_users (user_id, added_by, created_at)
values (tests.admin2_id(), tests.admin_id(), now() - interval '1 hour');
do $$
declare f1 uuid; fa uuid; fb uuid; s record; n bigint;
  dev2 constant uuid := '00000000-0000-4000-a000-0000000005eb';
begin
  f1 := tests.confirm_admin(tests.admin_id());

  -- set-up: the first code. Nothing is recorded yet; the session row names the new app
  fa := tests.add_factor(tests.admin2_id());
  perform tests.website_pass(tests.admin2_id());
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.has_verified_factor and not s.recorded and not s.confirmed and s.aal2 and s.checked,
                   'DB36 app: first code at set-up: the session is checked, nothing recorded yet', to_jsonb(s)::text);
  perform tests.ok(public.is_admin() is false, 'DB36 app: first code at set-up: not an admin before the app is recorded');
  perform public.admin_confirm_own_second_step();
  perform tests.ok(public.is_admin() is true, 'DB36 app: recording your own app then makes the same session an admin session');
  perform tests.as_owner();
  perform tests.ok((select c.factor_id = fa and a.second_step_factor_id = fa
                      from private.second_step_sessions c join public.admin_users a on a.user_id = c.user_id
                     where c.user_id = tests.admin2_id()),
                   'DB36 app: the session row and the admin row name the same app');

  -- a checked session that names another app is not an admin session
  update private.second_step_sessions set factor_id = f1 where user_id = tests.admin2_id();
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 app: a checked session that names another app: not an admin');
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.confirmed and s.aal2 and not s.checked, 'DB36 app: state says not checked for it', to_jsonb(s)::text);
  perform tests.as_owner();
  update private.second_step_sessions set factor_id = fa where user_id = tests.admin2_id();

  -- the app is taken away and a new one set up: the old checked session does not count,
  -- even once the new app is the recorded one
  delete from auth.mfa_factors where id = fa;
  fb := tests.add_factor(tests.admin2_id());
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.recorded and s.has_verified_factor and not s.confirmed and not s.checked,
                   'DB36 app: after a new app the session checked with the old one is not checked', to_jsonb(s)::text);
  perform tests.website_pass(tests.admin2_id(), true, dev2);   -- the new app's first code, on another device
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.checked and not s.confirmed, 'DB36 app: the new app''s first code checks its session; it waits to be confirmed',
                   to_jsonb(s)::text);
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform public.admin_confirm_second_step(tests.admin2_id());
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_sessions where user_id = tests.admin2_id() and factor_id = fa) = 0
                   and (select count(*) from private.second_step_sessions where user_id = tests.admin2_id() and factor_id = fb) = 1,
                   'DB36 app: confirming a different app removes the login''s sessions checked with the old app, keeps the new');
  perform tests.ok((select count(*) from private.second_step_sessions where user_id = tests.admin_id()) = 1,
                   'DB36 app: and leaves other logins'' sessions alone');
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp'], dev2);
  perform tests.ok(public.is_admin() is true, 'DB36 app: once confirmed, the session checked with the new app is an admin session');
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 app: the session checked with the old app is not');

  -- same session, new app: the row moves to the new app
  perform tests.as_owner();
  insert into private.second_step_sessions (session_id, user_id, factor_id, checked_at)
  values (tests.session_of(tests.admin2_id()), tests.admin2_id(), fa, now() - interval '3 days');
  perform tests.website_pass(tests.admin2_id());
  perform tests.ok(public.is_admin() is true, 'DB36 app: a session checked again with the new app is an admin session');
  perform tests.as_owner();
  perform tests.ok((select factor_id = fb and checked_at > now() - interval '1 minute'
                      from private.second_step_sessions where session_id = tests.session_of(tests.admin2_id())),
                   'DB36 app: its row names the new app and the new time');

  -- removing an admin removes the login's checked sessions
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  delete from public.admin_users where user_id = tests.admin2_id();
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.second_step_sessions where user_id = tests.admin2_id()) = 0
                   and (select count(*) from private.second_step_sessions where user_id = tests.admin_id()) = 1,
                   'DB36 app: removing an admin removes that login''s checked sessions, nobody else''s');
  insert into public.admin_users (user_id) values (tests.admin2_id());
  update public.admin_users set second_step_factor_id = fb, second_step_confirmed_at = now() where user_id = tests.admin2_id();
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp'], dev2);
  perform tests.ok(public.is_admin() is false, 'DB36 app: added again later, the old sessions do not come back');
end $$;
rollback;

-- Passes from several connections at once (needs dblink, as above). The
-- login here is the plain user: marking works the same for any login,
-- and the admin rows stay as the other checks expect them.
create table tests.at_once (k text primary key, id uuid);
do $$
declare i int;
begin
  insert into tests.at_once values ('ready', null);
  create extension if not exists dblink with schema extensions;
  for i in 1..4 loop
    perform extensions.dblink_connect('pass' || i, format('host=%s port=%s dbname=%L user=%L',
      coalesce(host(inet_server_addr()), 'localhost'), current_setting('port'), current_database(), current_user));
  end loop;
exception when others then
  delete from tests.at_once;
  raise notice '# DB36 passes from several connections: left out (%)', sqlerrm;
end $$;

-- the same challenge from two connections: one pass
do $$
begin
  if exists (select 1 from tests.at_once) then
    perform tests.add_factor(tests.user_id());
    insert into tests.at_once values ('c1', tests.accepted_challenge(tests.user_id()));
  end if;
end $$;
do $$
declare
  c1 uuid := (select id from tests.at_once where k = 'c1'); i int; ok_n int := 0; no_n int := 0;
  q constant text := $q$do $d$ begin
           perform tests.as_session(%L, 'aal2', array['password', 'totp'], %L);
           perform public.admin_second_step_passed(%L, true, %L);
           perform pg_sleep(0.15);
         end $d$ $q$;
begin
  if exists (select 1 from tests.at_once) then
    for i in 1..2 loop
      perform extensions.dblink_send_query('pass' || i, format(q, tests.user_id(), gen_random_uuid(), tests.gate(), c1));
    end loop;
    for i in 1..2 loop
      perform from extensions.dblink_get_result('pass' || i, false) as t(x text);
      if extensions.dblink_error_message('pass' || i) = 'OK' then ok_n := ok_n + 1; else no_n := no_n + 1; end if;
      perform from extensions.dblink_get_result('pass' || i, false) as t(x text);
    end loop;
    perform tests.ok(ok_n = 1 and no_n = 1
                     and (select count(*) from private.second_step_sessions where user_id = tests.user_id()) = 1
                     and (select count(*) from private.second_step_passed_challenges where challenge_id = c1) = 1,
                     'DB36 pass: the same challenge sent at once from 2 connections is passed once',
                     format('%s passed, %s refused', ok_n, no_n));
    delete from private.second_step_sessions where user_id = tests.user_id();
    delete from auth.mfa_challenges;
  end if;
end $$;

-- two challenges at once: both pass. Then two more at once while a third
-- code was accepted outside the website: neither marks a session.
do $$
begin
  if exists (select 1 from tests.at_once) then
    insert into tests.at_once values ('a1', tests.accepted_challenge(tests.user_id())),
                                     ('a2', tests.accepted_challenge(tests.user_id()));
  end if;
end $$;
do $$
declare
  i int; ok_n int := 0; no_n int := 0;
  q constant text := $q$do $d$ begin
           perform tests.as_session(%L, 'aal2', array['password', 'totp'], %L);
           perform public.admin_second_step_passed(%L, true, %L);
           perform pg_sleep(0.15);
         end $d$ $q$;
begin
  if exists (select 1 from tests.at_once) then
    perform extensions.dblink_send_query('pass1', format(q, tests.user_id(), gen_random_uuid(), tests.gate(),
                                                         (select id from tests.at_once where k = 'a1')));
    perform extensions.dblink_send_query('pass2', format(q, tests.user_id(), gen_random_uuid(), tests.gate(),
                                                         (select id from tests.at_once where k = 'a2')));
    for i in 1..2 loop
      perform from extensions.dblink_get_result('pass' || i, false) as t(x text);
      if extensions.dblink_error_message('pass' || i) = 'OK' then ok_n := ok_n + 1; else no_n := no_n + 1; end if;
      perform from extensions.dblink_get_result('pass' || i, false) as t(x text);
    end loop;
    perform tests.ok(ok_n + no_n = 2 and ok_n
                       = (select count(*) from private.second_step_sessions where user_id = tests.user_id())
                     and ok_n = (select count(*) from private.second_step_passed_challenges p
                                  join tests.at_once a on a.id = p.challenge_id where a.k in ('a1', 'a2')),
                     'DB36 pass: 2 website challenges sent at once: each session is marked only with its challenge recorded',
                     format('%s passed, %s refused', ok_n, no_n));
    delete from private.second_step_sessions where user_id = tests.user_id();
    delete from auth.mfa_challenges;
  end if;
end $$;
do $$
begin
  if exists (select 1 from tests.at_once) then
    insert into tests.at_once values ('outside', tests.accepted_challenge(tests.user_id())),
                                     ('b1', tests.accepted_challenge(tests.user_id())),
                                     ('b2', tests.accepted_challenge(tests.user_id()));
  end if;
end $$;
do $$
declare
  i int; ok_n int := 0; no_n int := 0;
  q constant text := $q$do $d$ begin
           perform tests.as_session(%L, 'aal2', array['password', 'totp'], %L);
           perform public.admin_second_step_passed(%L, true, %L);
           perform pg_sleep(0.15);
         end $d$ $q$;
begin
  if exists (select 1 from tests.at_once) then
    perform extensions.dblink_send_query('pass3', format(q, tests.user_id(), gen_random_uuid(), tests.gate(),
                                                         (select id from tests.at_once where k = 'b1')));
    perform extensions.dblink_send_query('pass4', format(q, tests.user_id(), gen_random_uuid(), tests.gate(),
                                                         (select id from tests.at_once where k = 'b2')));
    for i in 3..4 loop
      perform from extensions.dblink_get_result('pass' || i, false) as t(x text);
      if extensions.dblink_error_message('pass' || i) = 'OK' then ok_n := ok_n + 1; else no_n := no_n + 1; end if;
      perform from extensions.dblink_get_result('pass' || i, false) as t(x text);
    end loop;
    perform tests.ok(ok_n = 0 and no_n = 2
                     and (select count(*) from private.second_step_sessions where user_id = tests.user_id()) = 0
                     and (select count(*) from private.second_step_passed_challenges p
                           join tests.at_once a on a.id = p.challenge_id where a.k in ('outside', 'b1', 'b2')) = 0,
                     'DB36 pass: 2 passes sent at once while a code was accepted outside the website: neither marks a session',
                     format('%s passed, %s refused', ok_n, no_n));
    for i in 1..4 loop perform extensions.dblink_disconnect('pass' || i); end loop;
    delete from private.second_step_sessions; delete from private.second_step_passed_challenges;
    delete from auth.mfa_factors where user_id = tests.user_id();
  end if;
end $$;
drop table tests.at_once;

-- A6 Recording your own app (switch off only) ---------------------------------

begin;
do $$
declare fid uuid; a record; before bigint;
begin
  fid := tests.add_factor(tests.admin_id());
  before := (select count(*) from public.audit_log);

  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.throws('select public.admin_confirm_own_second_step()', '42501',
                       'DB36 A6 own: refused in a session without the app code (aal1)', 'not_allowed');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password']);
  perform tests.throws('select public.admin_confirm_own_second_step()', '42501',
                       'DB36 A6 own: refused when amr has no totp', 'not_allowed');
  perform tests.as_session(tests.user_id(), 'aal2', array['password', 'totp']);
  perform tests.throws('select public.admin_confirm_own_second_step()', '42501',
                       'DB36 A6 own: refused for a login that is not listed', 'not_allowed');
  perform tests.as_anon();
  perform tests.throws('select public.admin_confirm_own_second_step()', '42501', 'DB36 A6 own: refused for anon');

  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A6 own: before recording, not an admin');
  perform tests.website_pass(tests.admin_id());   -- the set-up page: the first code is passed and the session marked
  perform public.admin_confirm_own_second_step();
  perform tests.ok(public.is_admin() is true, 'DB36 A6 own: after recording at aal2 with the switch off, an admin');
  perform tests.as_owner();
  perform tests.ok((select second_step_factor_id = fid and second_step_confirmed_by = tests.admin_id()
                           and second_step_confirmed_at is not null
                      from public.admin_users where user_id = tests.admin_id()),
                   'DB36 A6 own: the row holds the app, the time and the caller');
  select * into a from public.audit_log
   where table_name = 'admin_users' and row_id = tests.admin_id()::text and action = 'update';
  perform tests.ok((select count(*) from public.audit_log) = before + 1 and a.actor = tests.admin_id()
                   and a.changed_columns = array['second_step_factor_id', 'second_step_confirmed_at', 'second_step_confirmed_by'],
                   'DB36 A8 own: recording writes one audit row with the caller as actor',
                   array_to_string(a.changed_columns, ','));

  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws('select public.admin_confirm_own_second_step()', 'PT409',
                       'DB36 A6 own: refused when an app is already recorded', 'second_step_already_recorded');

  -- the recorded app is deleted and a new one set up: still refused
  perform tests.as_owner();
  delete from auth.mfa_factors where id = fid;
  perform tests.add_factor(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws('select public.admin_confirm_own_second_step()', 'PT409',
                       'DB36 A6 own: refused after a reset too (an app was recorded before)', 'second_step_already_recorded');
  perform tests.ok(public.is_admin() is false, 'DB36 A6 own: after a reset the login is not an admin until confirmed');
end $$;
rollback;

begin;
do $$
begin
  -- no app, two apps, another kind
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws('select public.admin_confirm_own_second_step()', 'PT409',
                       'DB36 A6 own: refused with no verified app', 'second_step_not_set_up');
  perform tests.as_owner();
  perform tests.add_factor(tests.admin_id(), 'totp', 'unverified');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws('select public.admin_confirm_own_second_step()', 'PT409',
                       'DB36 A6 own: refused when the app is not verified', 'second_step_not_set_up');
  perform tests.as_owner();
  perform tests.add_factor(tests.admin_id());
  perform tests.add_factor(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws('select public.admin_confirm_own_second_step()', 'PT409',
                       'DB36 A6 own: refused with two verified apps', 'second_step_not_set_up');
  perform tests.as_owner();
  delete from auth.mfa_factors where user_id = tests.admin_id();
  perform tests.add_factor(tests.admin_id(), 'phone');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws('select public.admin_confirm_own_second_step()', 'PT409',
                       'DB36 A6 own: refused when the second step is not an authenticator app', 'second_step_not_set_up');

  -- switch on
  perform tests.as_owner();
  delete from auth.mfa_factors where user_id = tests.admin_id();
  perform tests.add_factor(tests.admin_id());
  update private.admin_security set second_step_required = true;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws('select public.admin_confirm_own_second_step()', 'PT409',
                       'DB36 A6 own: refused when the switch is on', 'second_step_required');
  perform tests.as_owner();
  perform tests.ok((select second_step_factor_id is null from public.admin_users where user_id = tests.admin_id()),
                   'DB36 A6 own: the refused calls recorded nothing');
end $$;
rollback;

-- A6 Confirming another admin -------------------------------------------------

begin;
insert into public.admin_users (user_id, added_by, created_at)
values (tests.admin2_id(), tests.admin_id(), now() - interval '1 hour'),
       (tests.admin3_id(), tests.admin_id(), now() - interval '1 hour');
do $$
declare f2 uuid; f2b uuid; a record; before bigint; n bigint;
begin
  perform tests.confirm_admin(tests.admin_id());
  f2 := tests.add_factor(tests.admin2_id());

  -- who may confirm
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.admin2_id()), '42501',
                       'DB36 A6 other: refused for a two-step admin in a session without the app code', 'not_allowed');
  perform tests.as_session(tests.admin_id(), 'aal1', array['otp']);
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.admin2_id()), '42501',
                       'DB36 A6 other: refused for a two-step admin with an email code only', 'not_allowed');
  perform tests.as_session(tests.admin3_id(), 'aal1', array['password']);
  perform tests.ok(public.is_admin(), 'DB36 A6 other: (admin three has no app and is an admin while the switch is off)');
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.admin2_id()), '42501',
                       'DB36 A6 other: refused for an admin who has no recorded app', 'not_allowed');
  perform tests.as_session(tests.user_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.admin2_id()), '42501',
                       'DB36 A6 other: refused for a login that is not an admin', 'not_allowed');
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.admin2_id()), '42501',
                       'DB36 A6 other: the one waiting cannot confirm themselves', 'not_allowed');
  perform tests.as_anon();
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.admin2_id()), '42501',
                       'DB36 A6 other: refused for anon');

  -- whom
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.admin_id()), 'PT400',
                       'DB36 A6 other: an admin cannot confirm themselves', 'invalid_input');
  perform tests.throws('select public.admin_confirm_second_step(null)', 'PT400',
                       'DB36 A6 other: no login given is refused', 'invalid_input');
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.user_id()), 'PT404',
                       'DB36 A6 other: a login that is not listed is refused', 'not_an_admin');
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.admin3_id()), 'PT409',
                       'DB36 A6 other: an admin with no verified app is refused', 'second_step_not_set_up');

  -- an app older than the admin row
  perform tests.as_owner();
  update auth.mfa_factors set created_at = now() - interval '2 hours' where id = f2;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.admin2_id()), 'PT409',
                       'DB36 A6 other: an app set up before the login became an admin is refused',
                       'second_step_older_than_admin');
  perform tests.as_owner();
  update auth.mfa_factors set created_at = now() where id = f2;

  -- two verified apps, another kind
  f2b := tests.add_factor(tests.admin2_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.admin2_id()), 'PT409',
                       'DB36 A6 other: a login with two verified apps is refused', 'second_step_not_set_up');
  perform tests.as_owner();
  delete from auth.mfa_factors where id = f2b;
  update auth.mfa_factors set factor_type = 'phone' where id = f2;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('select public.admin_confirm_second_step(%L)', tests.admin2_id()), 'PT409',
                       'DB36 A6 other: a second step that is not an authenticator app is refused', 'second_step_not_set_up');
  perform tests.as_owner();
  update auth.mfa_factors set factor_type = 'totp' where id = f2;
  perform tests.ok((select second_step_factor_id is null from public.admin_users where user_id = tests.admin2_id()),
                   'DB36 A6 other: the refused calls recorded nothing');

  -- it works, switch off
  before := (select count(*) from public.audit_log);
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A6 other: before being confirmed, not an admin');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform public.admin_confirm_second_step(tests.admin2_id());
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false,
                   'DB36 A6 other: confirmed, but the website has not checked the code for this session: not an admin yet');
  perform tests.as_owner();
  perform tests.check_session(tests.admin2_id());
  perform tests.ok((select second_step_factor_id = f2 and second_step_confirmed_by = tests.admin_id()
                           and second_step_confirmed_at is not null
                      from public.admin_users where user_id = tests.admin2_id()),
                   'DB36 A6 other: a two-step admin confirms another admin (app, time and confirmer recorded)');
  select * into a from public.audit_log
   where table_name = 'admin_users' and row_id = tests.admin2_id()::text and action = 'update';
  perform tests.ok((select count(*) from public.audit_log) = before + 1 and a.actor = tests.admin_id()
                   and a.changed_columns = array['second_step_factor_id', 'second_step_confirmed_at', 'second_step_confirmed_by'],
                   'DB36 A8 other: confirming writes one audit row with the confirmer as actor',
                   array_to_string(a.changed_columns, ','));
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is true, 'DB36 A6 other: once confirmed, an admin after the app code');
  perform tests.as_session(tests.admin2_id(), 'aal1', array['password']);
  perform tests.ok(public.is_admin() is false, 'DB36 A6 other: once confirmed, not an admin with the password only');

  -- a repeat changes nothing
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.lives(format('select public.admin_confirm_second_step(%L)', tests.admin2_id()),
                      'DB36 A6 other: confirming again does not fail');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.audit_log) = before + 1, 'DB36 A6 other: a repeat writes no second audit row');

  -- after a reset (recorded app deleted, new app), switch off: another admin confirms
  delete from auth.mfa_factors where id = f2;
  f2b := tests.add_factor(tests.admin2_id());
  perform tests.website_pass(tests.admin2_id());   -- the new app's first code, on the set-up page
  perform tests.ok(public.is_admin() is false, 'DB36 A6 other: after a reset and a new set-up, not an admin yet');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform public.admin_confirm_second_step(tests.admin2_id());
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is true, 'DB36 A6 other: after a reset, another admin confirms the new app (switch off)');

  -- switch on: a newly added admin sets up and is confirmed
  perform tests.as_owner();
  update private.admin_security set second_step_required = true;
  perform tests.add_factor(tests.admin3_id());
  perform tests.check_session(tests.admin3_id());
  perform tests.as_session(tests.admin3_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A6 other: switch on, set up but not confirmed: not an admin');
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  perform public.admin_confirm_second_step(tests.admin3_id());
  perform tests.as_session(tests.admin3_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is true, 'DB36 A6 other: switch on, confirmed by another admin: an admin');
end $$;
rollback;

-- A7 The switch ---------------------------------------------------------------

begin;
insert into public.admin_users (user_id, added_by) values (tests.admin2_id(), tests.admin_id());
do $$
declare a record; before bigint; s record;
begin
  perform tests.confirm_admin(tests.admin_id());

  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws('select public.admin_require_second_step()', 'PT409',
                       'DB36 A7 the switch is refused with one confirmed admin', 'needs_two_confirmed_admins');
  perform tests.as_session(tests.admin2_id(), 'aal1', array['password']);
  perform tests.throws('select public.admin_require_second_step()', '42501',
                       'DB36 A7 the switch is refused for an admin with no recorded app', 'not_allowed');
  perform tests.as_session(tests.user_id(), 'aal2', array['password', 'totp']);
  perform tests.throws('select public.admin_require_second_step()', '42501',
                       'DB36 A7 the switch is refused for a login that is not an admin', 'not_allowed');
  perform tests.as_anon();
  perform tests.throws('select public.admin_require_second_step()', '42501', 'DB36 A7 the switch is refused for anon');

  -- an app that is set up but not recorded does not count
  perform tests.as_owner();
  perform tests.add_factor(tests.admin2_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws('select public.admin_require_second_step()', 'PT409',
                       'DB36 A7 an app that is set up but not recorded does not count towards the two',
                       'needs_two_confirmed_admins');
  perform public.admin_confirm_second_step(tests.admin2_id());
  perform tests.as_owner();
  perform tests.check_session(tests.admin2_id());

  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.throws('select public.admin_require_second_step()', '42501',
                       'DB36 A7 the switch is refused in a session without the app code', 'not_allowed');
  perform tests.as_session(tests.admin_id(), 'aal1', array['otp']);
  perform tests.throws('select public.admin_require_second_step()', '42501',
                       'DB36 A7 the switch is refused with an email code only', 'not_allowed');
  perform tests.as_owner();
  perform tests.ok((select not second_step_required from private.admin_security),
                   'DB36 A7 the refused calls left the switch off');

  before := (select count(*) from public.audit_log);
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform public.admin_require_second_step();
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.required, 'DB36 A7 with two confirmed admins the switch turns on (state says required)');
  perform tests.as_owner();
  perform tests.ok((select second_step_required and required_by = tests.admin_id() and required_at is not null
                      from private.admin_security),
                   'DB36 A7 the switch records who turned it on and when');
  select * into a from public.audit_log where table_name = 'admin_security' and action = 'update';
  perform tests.ok((select count(*) from public.audit_log) = before + 1 and a.actor = tests.admin_id()
                   and a.changed_columns = array['second_step_required', 'required_at', 'required_by'],
                   'DB36 A8 turning the switch on writes one audit row with the caller as actor',
                   array_to_string(a.changed_columns, ','));

  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  perform tests.lives('select public.admin_require_second_step()', 'DB36 A7 turning it on again does not fail');
  perform tests.as_owner();
  perform tests.ok((select second_step_required and required_by = tests.admin_id() from private.admin_security)
                   and (select count(*) from public.audit_log) = before + 1,
                   'DB36 A7 turning it on again changes nothing and writes no audit row');
end $$;

-- No path turns it off (or reads or changes the row) for an API role.
do $$
declare who text; got text[];
begin
  foreach who in array array['anon', 'authenticated (two-step admin, app code passed)', 'authenticated (plain user)'] loop
    if who = 'anon' then perform tests.as_anon();
    elsif who like '%plain%' then perform tests.as_session(tests.user_id(), 'aal1', array['password']);
    else perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']); end if;
    perform tests.throws('update private.admin_security set second_step_required = false', '42501',
                         format('DB36 A7 %s cannot turn the switch off with an update', who));
    perform tests.throws('delete from private.admin_security', '42501',
                         format('DB36 A7 %s cannot delete the switch row', who));
    perform tests.throws('insert into private.admin_security (id, second_step_required) values (true, false) '
                         || 'on conflict (id) do update set second_step_required = false', '42501',
                         format('DB36 A7 %s cannot replace the switch row', who));
    perform tests.throws('truncate private.admin_security', '42501',
                         format('DB36 A7 %s cannot empty the switch table', who));
    perform tests.throws('select * from private.admin_security', '42501',
                         format('DB36 A7 %s cannot read the switch table', who));
  end loop;
  perform tests.as_owner();
  perform tests.ok((select second_step_required from private.admin_security), 'DB36 A7 the switch is still on');

  select coalesce(array_agg(r), '{}') into got
    from unnest(array['anon', 'authenticated', 'service_role', 'supabase_auth_admin']) r
   where has_schema_privilege(r, 'private', 'usage')
      or has_table_privilege(r, 'private.admin_security', 'select,insert,update,delete,truncate,references,trigger')
      or has_any_column_privilege(r, 'private.admin_security', 'select,insert,update,references');
  perform tests.ok(got = '{}', 'DB36 A7 no API role holds any right on private.admin_security', array_to_string(got, ', '));

  -- Only admin_require_second_step writes the table, and it only sets true.
  select coalesce(array_agg(p.oid::regprocedure::text), '{}') into got
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname not in ('pg_catalog', 'information_schema', 'tests')
     and p.prosrc ~* '(update|delete\s+from|insert\s+into|truncate)\s+(only\s+)?private\.admin_security';
  perform tests.ok(got = array['admin_require_second_step()']::text[] or got = array['public.admin_require_second_step()']::text[],
                   'DB36 A7 only admin_require_second_step writes private.admin_security', array_to_string(got, ', '));
  perform tests.ok((select p.prosrc !~* 'second_step_required\s*=\s*(false|not)' and p.prosrc ~* 'second_step_required\s*=\s*true'
                      from pg_proc p where p.oid = 'public.admin_require_second_step()'::regprocedure),
                   'DB36 A7 admin_require_second_step only ever sets the switch to true');
end $$;
rollback;

-- Column grant: second_step_* cannot be written through the API ---------------

begin;
do $$
declare fid uuid;
begin
  fid := tests.confirm_admin(tests.admin_id());
  perform tests.ok(not has_table_privilege('authenticated', 'public.admin_users', 'insert,update')
                   and has_column_privilege('authenticated', 'public.admin_users', 'user_id', 'insert')
                   and has_column_privilege('authenticated', 'public.admin_users', 'added_by', 'insert')
                   and not has_column_privilege('authenticated', 'public.admin_users', 'created_at', 'insert')
                   and not has_column_privilege('authenticated', 'public.admin_users', 'second_step_factor_id', 'insert')
                   and not has_column_privilege('authenticated', 'public.admin_users', 'second_step_confirmed_at', 'insert')
                   and not has_column_privilege('authenticated', 'public.admin_users', 'second_step_confirmed_by', 'insert')
                   and not has_any_column_privilege('authenticated', 'public.admin_users', 'update'),
                   'DB36 authenticated may insert user_id and added_by into admin_users, nothing else, and update nothing');

  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('insert into public.admin_users (user_id, second_step_factor_id, second_step_confirmed_at) '
                              || 'values (%L, %L, now())', tests.admin2_id(), fid), '42501',
                       'DB36 an admin cannot add an admin with second_step columns filled in');
  perform tests.throws(format('insert into public.admin_users (user_id, second_step_confirmed_by) values (%L, %L)',
                              tests.admin2_id(), tests.admin_id()), '42501',
                       'DB36 an admin cannot add an admin with second_step_confirmed_by filled in');
  perform tests.throws(format('update public.admin_users set second_step_factor_id = null where user_id = %L', tests.admin_id()),
                       '42501', 'DB36 an admin cannot clear their own second_step columns');
  perform tests.throws(format('update public.admin_users set second_step_factor_id = %L', fid),
                       '42501', 'DB36 an admin cannot set second_step columns on other rows');
  perform tests.lives(format('insert into public.admin_users (user_id) values (%L)', tests.admin2_id()),
                      'DB36 an admin can still add an admin the plain way');
  perform tests.lives($q$select public.admin_add_by_email('admin.three@example.test')$q$,
                      'DB36 an admin can still add an admin by email');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.admin_users
                     where user_id in (tests.admin2_id(), tests.admin3_id()) and second_step_factor_id is null
                       and second_step_confirmed_at is null and second_step_confirmed_by is null) = 2,
                   'DB36 a newly added admin starts with nothing recorded');
  perform tests.throws(format('update public.admin_users set second_step_factor_id = %L, second_step_confirmed_at = null '
                              || 'where user_id = %L', fid, tests.admin2_id()), '23514',
                       'DB36 an app cannot be recorded without its time');
end $$;
rollback;

-- A9 With the switch on, one admin with two-step sign-in must remain ----------

begin;
insert into public.admin_users (user_id, added_by) values (tests.admin2_id(), tests.admin_id()), (tests.admin3_id(), tests.admin_id());
do $$
declare n bigint; before bigint; a record;
begin
  perform tests.confirm_admin(tests.admin_id());
  perform tests.confirm_admin(tests.admin2_id());
  update private.admin_security set second_step_required = true;
  before := (select count(*) from public.audit_log where table_name = 'admin_users' and action = 'delete');

  -- admin one removes admin two, then tries to remove themselves
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  delete from public.admin_users where user_id = tests.admin2_id();
  get diagnostics n = row_count;
  perform tests.ok(n = 1, 'DB36 A9 switch on: a confirmed admin can be removed while another remains');
  perform tests.as_owner();
  select * into a from public.audit_log
   where table_name = 'admin_users' and action = 'delete' and row_id = tests.admin2_id()::text;
  perform tests.ok((select count(*) from public.audit_log where table_name = 'admin_users' and action = 'delete') = before + 1
                   and a.actor = tests.admin_id(),
                   'DB36 A8 removing an admin writes one audit row with the remover as actor');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.throws(format('delete from public.admin_users where user_id = %L', tests.admin_id()), 'P0001',
                       'DB36 A9 switch on: removing the last confirmed admin is refused, though another admin is listed',
                       'last_confirmed_admin');
  perform tests.throws(format('delete from public.admin_users where user_id <> %L', tests.admin3_id()), 'P0001',
                       'DB36 A9 switch on: removing every confirmed admin at once is refused', 'last_confirmed_admin');
  perform tests.as_owner();
  perform tests.throws(format('delete from public.admin_users where user_id = %L', tests.admin_id()), 'P0001',
                       'DB36 A9 switch on: the last confirmed admin is protected even for the owner', 'last_confirmed_admin');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.lives(format('delete from public.admin_users where user_id = %L', tests.admin3_id()),
                      'DB36 A9 switch on: an admin with nothing recorded can be removed');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.admin_users where user_id = tests.admin_id()) = 1,
                   'DB36 A9 the last confirmed admin is still there');

  -- an admin whose recorded app is gone does not count as confirmed
  insert into public.admin_users (user_id) values (tests.admin2_id());
  perform tests.confirm_admin(tests.admin2_id());
  delete from auth.mfa_factors where user_id = tests.admin2_id();
  perform tests.throws(format('delete from public.admin_users where user_id = %L', tests.admin_id()), 'P0001',
                       'DB36 A9 switch on: an admin whose recorded app was deleted does not count', 'last_confirmed_admin');

  -- switch off: the old rule only
  update private.admin_security set second_step_required = false;
  perform tests.lives(format('delete from public.admin_users where user_id = %L', tests.admin_id()),
                      'DB36 A9 switch off: the last confirmed admin can be removed while another admin remains');
  perform tests.throws('delete from public.admin_users', 'P0001',
                       'DB36 A9 switch off: the last admin still cannot be removed', 'last_admin');
end $$;
rollback;

-- admin_list_admins: the two-step columns -------------------------------------

begin;
insert into public.admin_users (user_id, added_by, created_at)
values (tests.admin2_id(), tests.admin_id(), now() + interval '1 minute'),
       (tests.admin3_id(), tests.admin_id(), now() + interval '2 minutes');
do $$
declare got jsonb; f1 uuid; f2 uuid;
begin
  f1 := tests.confirm_admin(tests.admin_id());
  f2 := tests.add_factor(tests.admin2_id(), 'totp', 'verified', '2027-01-02 10:00+00');
  perform tests.add_factor(tests.admin3_id(), 'totp', 'unverified');
  update auth.mfa_factors set created_at = '2027-01-01 09:00+00' where id = f1;
  update public.admin_users set second_step_confirmed_at = '2027-01-01 09:05+00' where user_id = tests.admin_id();

  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  select jsonb_agg(jsonb_build_object('email', l.email, 'second_step', l.second_step,
                                      'confirmed_at', l.second_step_confirmed_at, 'set_up_at', l.second_step_set_up_at)
                   order by l.added_at)
    into got from public.admin_list_admins() l;
  perform tests.ok(got = jsonb_build_array(
                     jsonb_build_object('email', 'admin.one@example.test', 'second_step', 'confirmed',
                                        'confirmed_at', '2027-01-01 09:05+00'::timestamptz, 'set_up_at', '2027-01-01 09:00+00'::timestamptz),
                     jsonb_build_object('email', 'admin.two@example.test', 'second_step', 'waiting',
                                        'confirmed_at', null, 'set_up_at', '2027-01-02 10:00+00'::timestamptz),
                     jsonb_build_object('email', 'admin.three@example.test', 'second_step', 'none',
                                        'confirmed_at', null, 'set_up_at', null)),
                   'DB36 list: confirmed, waiting and none, with the confirm time and the set-up time', got::text);

  -- a recorded app that was deleted shows as none, with no confirm time
  perform tests.as_owner();
  update public.admin_users set second_step_factor_id = f2, second_step_confirmed_at = now() where user_id = tests.admin2_id();
  delete from auth.mfa_factors where id = f2;
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok((select l.second_step = 'none' and l.second_step_confirmed_at is null and l.second_step_set_up_at is null
                      from public.admin_list_admins() l where l.user_id = tests.admin2_id()),
                   'DB36 list: an admin whose recorded app was deleted shows as none');

  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  perform tests.throws('select * from public.admin_list_admins()', '42501',
                       'DB36 list: refused for a two-step admin in a session without the app code');
end $$;
rollback;

-- The optional Supabase Auth hook: MFA verification attempt -------------------

select tests.ok(has_function_privilege('supabase_auth_admin', 'public.hook_mfa_verification_attempt(jsonb)', 'execute')
                and not has_function_privilege('anon', 'public.hook_mfa_verification_attempt(jsonb)', 'execute')
                and not has_function_privilege('authenticated', 'public.hook_mfa_verification_attempt(jsonb)', 'execute')
                and not has_function_privilege('service_role', 'public.hook_mfa_verification_attempt(jsonb)', 'execute')
                and has_schema_privilege('supabase_auth_admin', 'public', 'usage'),
                'DB36 hook: only supabase_auth_admin may call it');
select tests.ok(pg_get_function_result('public.hook_mfa_verification_attempt(jsonb)'::regprocedure) = 'jsonb'
                and pg_get_function_arguments('public.hook_mfa_verification_attempt(jsonb)'::regprocedure) = 'event jsonb',
                'DB36 hook: takes event jsonb and returns jsonb');

begin;
select tests.as_anon();
select tests.throws($$select public.hook_mfa_verification_attempt('{}'::jsonb)$$, '42501', 'DB36 hook: anon cannot call it');
select tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
select tests.throws($$select public.hook_mfa_verification_attempt('{}'::jsonb)$$, '42501',
                    'DB36 hook: a logged-in user cannot call it');
select tests.throws('select * from private.second_step_tries', '42501', 'DB36 hook: a logged-in user cannot read the tries');
rollback;

begin;
do $$
declare
  fa constant uuid := '0f000000-0000-4000-8000-00000000000a';
  fb constant uuid := '0f000000-0000-4000-8000-00000000000b';
  bad jsonb; good jsonb; r jsonb; i int; n bigint;
begin
  bad  := jsonb_build_object('factor_id', fa, 'factor_type', 'totp', 'user_id', tests.admin_id(), 'valid', false);
  good := jsonb_build_object('factor_id', fa, 'factor_type', 'totp', 'user_id', tests.admin_id(), 'valid', true);
  set local role supabase_auth_admin;

  r := public.hook_mfa_verification_attempt(good);
  perform tests.ok(r = '{"decision":"continue"}'::jsonb, 'DB36 hook: a right code continues', r::text);
  for i in 1..5 loop
    r := public.hook_mfa_verification_attempt(bad);
    perform tests.ok(r = '{"decision":"continue"}'::jsonb, format('DB36 hook: wrong code %s of 5 continues', i), r::text);
  end loop;
  r := public.hook_mfa_verification_attempt(bad);
  perform tests.ok(r ->> 'decision' = 'reject' and coalesce(r ->> 'message', '') <> '',
                   'DB36 hook: the try after 5 wrong codes is rejected, with a message', r::text);
  r := public.hook_mfa_verification_attempt(good);
  perform tests.ok(r ->> 'decision' = 'reject', 'DB36 hook: a right code is rejected too while the app is held', r::text);
  r := public.hook_mfa_verification_attempt(jsonb_set(good, '{factor_id}', to_jsonb(fb)));
  perform tests.ok(r = '{"decision":"continue"}'::jsonb, 'DB36 hook: another app is not held', r::text);
  r := public.hook_mfa_verification_attempt('{"valid": false}'::jsonb);
  perform tests.ok(r = '{"decision":"continue"}'::jsonb, 'DB36 hook: an event without an app id continues', r::text);
  perform tests.throws('select * from private.second_step_tries', '42501',
                       'DB36 hook: supabase_auth_admin cannot read the tries directly');

  reset role;
  select count(*) into n from private.second_step_tries where factor_id = fa;
  perform tests.ok(n = 5, 'DB36 hook: 5 wrong codes are kept; tries while held are not counted', n || ' rows');
  perform tests.ok((select count(*) from private.second_step_tries where factor_id = fb) = 0,
                   'DB36 hook: a right code leaves no row');

  -- 14 minutes on: still held. 16 minutes on: free again, old rows gone.
  update private.second_step_tries set failed_at = failed_at - interval '14 minutes' where factor_id = fa;
  set local role supabase_auth_admin;
  r := public.hook_mfa_verification_attempt(good);
  perform tests.ok(r ->> 'decision' = 'reject', 'DB36 hook: still held 14 minutes after the wrong codes', r::text);
  reset role;
  update private.second_step_tries set failed_at = failed_at - interval '2 minutes' where factor_id = fa;
  set local role supabase_auth_admin;
  r := public.hook_mfa_verification_attempt(good);
  perform tests.ok(r = '{"decision":"continue"}'::jsonb, 'DB36 hook: free again once 15 minutes have passed', r::text);
  reset role;
  perform tests.ok((select count(*) from private.second_step_tries) = 0, 'DB36 hook: tries older than 15 minutes are removed');
end $$;
rollback;
