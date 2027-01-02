-- Tiny assertion helpers for the SQL tests (pgTAP is not available
-- locally). Loaded by run.sh after the migrations, into test databases
-- only. Each check prints one NOTICE line: "ok - <name>" or
-- "not ok - <name>: <detail>". run.sh counts these lines.

create schema if not exists tests;
grant usage on schema tests to anon, authenticated, service_role;

-- Fixed fake identities used across tests.
create or replace function tests.admin_id() returns uuid language sql immutable
  as $$ select '00000000-0000-4000-a000-00000000a001'::uuid $$;
create or replace function tests.admin2_id() returns uuid language sql immutable
  as $$ select '00000000-0000-4000-a000-00000000a002'::uuid $$;
create or replace function tests.user_id() returns uuid language sql immutable
  as $$ select '00000000-0000-4000-a000-00000000b001'::uuid $$;

create or replace function tests.ok(cond boolean, name text, detail text default null)
returns void language plpgsql as $$
begin
  if cond is true then
    raise notice 'ok - %', name;
  else
    raise notice 'not ok - %', name || coalesce(': ' || detail, '');
  end if;
end $$;

-- Run sql; pass if it raises the expected SQLSTATE (and, if given,
-- a message containing expected_msg). The statement runs in a
-- subtransaction, so its effects are rolled back either way.
create or replace function tests.throws(sql text, expected_state text, name text,
                                        expected_msg text default null)
returns void language plpgsql as $$
begin
  begin
    execute sql;
    -- no error: raise a marker so the subtransaction is rolled back too
    raise exception 'tests.throws: no error' using errcode = 'PTNOE';
  exception when others then
    if sqlstate = 'PTNOE' then
      raise notice 'not ok - %: no error raised (expected %)', name, expected_state;
    elsif sqlstate = expected_state
       and (expected_msg is null or position(expected_msg in sqlerrm) > 0) then
      raise notice 'ok - %', name;
    else
      raise notice 'not ok - %: got % "%"', name, sqlstate, sqlerrm;
    end if;
  end;
end $$;

-- Run sql; pass if it does not raise.
create or replace function tests.lives(sql text, name text)
returns void language plpgsql as $$
begin
  execute sql;
  raise notice 'ok - %', name;
exception when others then
  raise notice 'not ok - %: % "%"', name, sqlstate, sqlerrm;
end $$;

-- Count rows of a query (runs as the current role).
create or replace function tests.cnt(sql text) returns bigint
language plpgsql as $$
declare n bigint;
begin
  execute format('select count(*) from (%s) q', sql) into n;
  return n;
end $$;

-- Switch the current transaction to an API role, like PostgREST does.
create or replace function tests.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;

create or replace function tests.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- A logged-in user whose token says how they signed in, as Supabase
-- Auth writes it: aal ('aal1' or 'aal2'), amr, one entry per method
-- ('password', 'otp' for an email code or link, 'totp' for an
-- authenticator app), and session_id. as_session gives each login one
-- fixed session (tests.session_of) unless told otherwise;
-- as_session_raw takes the session_id as text, or null to leave it out.
create or replace function tests.session_of(uid uuid) returns uuid language sql immutable
  as $$ select md5('session of ' || uid::text)::uuid $$;

create or replace function tests.as_session_raw(uid uuid, aal text, methods text[], sid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    (jsonb_build_object(
      'sub', uid, 'role', 'authenticated', 'aal', aal,
      'amr', coalesce((select jsonb_agg(jsonb_build_object('method', m, 'timestamp', 1798848000 + o) order by o)
                         from unnest(methods) with ordinality as u(m, o)), '[]'::jsonb))
     || case when sid is null then '{}'::jsonb else jsonb_build_object('session_id', sid) end)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function tests.as_session(uid uuid, aal text, methods text[], sid uuid default null) returns void
language plpgsql as $$
begin
  perform tests.as_session_raw(uid, aal, methods, coalesce(sid, tests.session_of(uid))::text);
end $$;

-- check_session: the website checked the app code for this login's
-- session (tests.session_of unless told otherwise), with the app the
-- login has set up or, when it has none, the app recorded for it. Call
-- as the owner.
create or replace function tests.check_session(uid uuid, sid uuid default null) returns void language plpgsql as $$
begin
  insert into private.second_step_sessions as c (session_id, user_id, factor_id)
  values (coalesce(sid, tests.session_of(uid)), uid,
          coalesce((select f.id from auth.mfa_factors f where f.user_id = uid and f.status = 'verified'
                     order by f.created_at desc, f.id limit 1),
                   (select a.second_step_factor_id from public.admin_users a where a.user_id = uid)))
  on conflict (session_id) do update set factor_id = excluded.factor_id, checked_at = now();
end $$;

-- Code checks as Supabase Auth keeps them. Call as the owner.
-- add_challenge: a code check for an app; accepted at `verified`, or not
-- accepted when that is null. accept_challenge sets or moves that time.
create or replace function tests.add_challenge(fid uuid, verified timestamptz default null) returns uuid language sql as $$
  insert into auth.mfa_challenges (factor_id, verified_at) values (fid, verified) returning id
$$;
create or replace function tests.accept_challenge(cid uuid, at timestamptz default clock_timestamp()) returns void
language sql as $$
  update auth.mfa_challenges set verified_at = at where id = cid
$$;
-- accepted_challenge: a code check just accepted for the login's verified
-- authenticator app.
create or replace function tests.accepted_challenge(uid uuid) returns uuid language sql as $$
  select tests.add_challenge((select f.id from auth.mfa_factors f
                               where f.user_id = uid and f.status = 'verified' and f.factor_type = 'totp'
                               order by f.created_at desc, f.id limit 1), clock_timestamp())
$$;

-- website_pass: the whole code step on the website in one call. A code
-- is accepted for the login's app, then the website reports it through
-- admin_second_step_passed in a session that passed the app code. The
-- caller is left in that session. Returns the challenge id.
create or replace function tests.website_pass(uid uuid, mark boolean default true, sid uuid default null,
                                              gate text default 'test-gate-secret-not-real')
returns uuid language plpgsql as $$
declare cid uuid;
begin
  perform tests.as_owner();
  cid := tests.accepted_challenge(uid);
  perform tests.as_session(uid, 'aal2', array['password', 'totp'], sid);
  perform public.admin_second_step_passed(gate, mark, cid);
  return cid;
end $$;

-- Two-step sign-in set-up for tests. Call these as the owner.
-- add_factor: the login sets up a second step (an authenticator app
-- unless told otherwise) and returns its id.
create or replace function tests.add_factor(uid uuid, kind text default 'totp', state text default 'verified',
                                            made timestamptz default now())
returns uuid language sql as $$
  insert into auth.mfa_factors (user_id, factor_type, status, created_at)
  values (uid, kind::auth.factor_type, state::auth.factor_status, made) returning id
$$;

-- confirm_admin: the admin has an authenticator app, it is recorded, and
-- the website checked the code for the login's session.
create or replace function tests.confirm_admin(uid uuid) returns uuid language plpgsql as $$
declare fid uuid := tests.add_factor(uid);
begin
  update public.admin_users
     set second_step_factor_id = fid, second_step_confirmed_at = now(), second_step_confirmed_by = uid
   where user_id = uid;
  perform tests.check_session(uid);
  return fid;
end $$;

-- The callers of the access matrix, by name.
create or replace function tests.as_matrix_caller(who text) returns void language plpgsql as $$
begin
  case who
    when 'anon' then perform tests.as_anon();
    when 'non-admin' then perform tests.as_user(tests.user_id());
    when 'two-step admin (password only)' then perform tests.as_session(tests.admin_id(), 'aal1', array['password']);
    when 'two-step admin (email code only)' then perform tests.as_session(tests.admin_id(), 'aal1', array['otp']);
    when 'two-step admin (token without aal)' then perform tests.as_user(tests.admin_id());
    when 'two-step admin (app code passed, session not checked by the website)' then
      perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp'], '00000000-0000-4000-a000-0000000005e5');
  end case;
end $$;

create or replace function tests.as_owner() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'none', true);
end $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;
