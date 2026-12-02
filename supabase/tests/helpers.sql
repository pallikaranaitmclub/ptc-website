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

create or replace function tests.as_owner() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'none', true);
end $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;
