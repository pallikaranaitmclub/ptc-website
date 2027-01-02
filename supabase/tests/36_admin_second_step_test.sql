-- DB36 Two-step sign-in for admins.
-- An admin who has set up an authenticator app is an admin only in a
-- session that passed the app code. A switch makes it a must for every
-- admin. Invented logins only: admin one and admin two (tests.admin_id,
-- tests.admin2_id), a third admin, and a plain user.
--
-- Tokens: tests.as_session(uid, aal, methods). 'password' and 'otp' (an
-- email code or link) give aal1; 'totp' (the app code) gives aal2.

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
                                      'admin_list_admins', 'hook_mfa_verification_attempt')) = 7,
                'DB36 the seven functions exist and are SECURITY DEFINER');
select tests.ok(to_regprocedure('public.admin_second_step_state()') is not null
                and pg_get_function_result(to_regprocedure('public.admin_second_step_state()'))
                  = 'TABLE(listed boolean, required boolean, has_verified_factor boolean, confirmed boolean, aal2 boolean, recorded boolean)',
                'DB36 admin_second_step_state returns listed, required, has_verified_factor, confirmed, aal2, recorded');
select tests.ok(not exists (
                  select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                   where s.nspname = 'public'
                     and p.proname in ('admin_second_step_state', 'admin_confirm_own_second_step', 'admin_confirm_second_step',
                                       'admin_require_second_step', 'hook_mfa_verification_attempt')
                     and has_function_privilege('anon', p.oid, 'execute')),
                'DB36 anon has no execute right on the new functions');
select tests.ok((select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                  where s.nspname = 'public'
                    and p.proname in ('admin_second_step_state', 'admin_confirm_own_second_step', 'admin_confirm_second_step',
                                      'admin_require_second_step')
                    and has_function_privilege('authenticated', p.oid, 'execute')) = 4,
                'DB36 authenticated may call the four admin functions (each checks the caller)');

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
                   and not s.aal2 and not s.recorded,
                   'DB36 state: admin with no app, switch off', to_jsonb(s)::text);

  perform tests.as_owner();
  fid := tests.add_factor(tests.admin_id());
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.listed and not s.required and s.has_verified_factor and not s.confirmed and s.aal2 and not s.recorded,
                   'DB36 state: app set up, not recorded yet, app code passed', to_jsonb(s)::text);

  perform tests.as_owner();
  update public.admin_users set second_step_factor_id = fid, second_step_confirmed_at = now() where user_id = tests.admin_id();
  perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.listed and s.has_verified_factor and s.confirmed and not s.aal2 and s.recorded,
                   'DB36 state: app recorded, password only', to_jsonb(s)::text);
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  select * into s from public.admin_second_step_state();
  perform tests.ok(s.listed and s.has_verified_factor and s.confirmed and s.aal2 and s.recorded,
                   'DB36 state: app recorded, app code passed', to_jsonb(s)::text);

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
  perform tests.as_owner();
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
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is false, 'DB36 A6 other: after a reset and a new set-up, not an admin yet');
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform public.admin_confirm_second_step(tests.admin2_id());
  perform tests.as_session(tests.admin2_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin() is true, 'DB36 A6 other: after a reset, another admin confirms the new app (switch off)');

  -- switch on: a newly added admin sets up and is confirmed
  perform tests.as_owner();
  update private.admin_security set second_step_required = true;
  perform tests.add_factor(tests.admin3_id());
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
