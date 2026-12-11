-- DB20 Role board: logging a wrong-secret call never waits. The door takes
-- the log's advisory lock only if it is free (pg_try_advisory_xact_lock);
-- while another session holds it, the call is refused without a log row and
-- without blocking. A second session comes from dblink; with no dblink
-- connection the check reports itself skipped.
-- The secret below is a test value.
insert into private.app_secrets (name, secret_hash)
values ('t360_sync', encode(sha256(convert_to('test-t360-secret-not-real', 'UTF8')), 'hex'));

-- A door that waits for the lock fails here instead of hanging.
set lock_timeout = '2s';

do $$
declare
  n0 bigint;
  n bigint;
  res jsonb;
  connected boolean := false;
begin
  begin
    create extension if not exists dblink;
    perform dblink_connect('t360_holder', format('host=%s port=%s dbname=%s user=%s',
      coalesce(host(inet_server_addr()), 'localhost'), current_setting('port'), current_database(), current_user));
    connected := true;
  exception when others then
    raise notice 'ok - DB20 a held log lock never blocks a wrong-secret call # SKIP no dblink connection (%)', sqlstate;
  end;
  if not connected then
    return;
  end if;
  -- the second session takes the log lock and keeps its transaction open
  perform dblink_exec('t360_holder', 'begin');
  perform * from dblink('t360_holder', $q$select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ptc.t360_unauth_log'))::text$q$) as t(x text);

  n0 := (select count(*) from public.t360_sync_runs where outcome = 'unauthorized');
  perform tests.as_anon();
  begin
    res := public.t360_apply_snapshot('wrong-secret', '{"meetings": []}'::jsonb);
  exception when lock_not_available then
    res := '{"blocked": true}'::jsonb;
  end;
  perform tests.as_owner();
  perform tests.ok(res = '{"ok": false, "error": "bad_secret"}'::jsonb, 'DB20 a wrong secret is refused at once while another session holds the log lock', res::text);
  n := (select count(*) from public.t360_sync_runs where outcome = 'unauthorized');
  perform tests.ok(n = n0, 'DB20 a wrong secret adds no log row while the log lock is held elsewhere', n0::text || ' -> ' || n::text);

  perform dblink_exec('t360_holder', 'commit');
  perform dblink_disconnect('t360_holder');

  perform tests.as_anon();
  res := public.t360_apply_snapshot('wrong-secret', '{"meetings": []}'::jsonb);
  perform tests.as_owner();
  n := (select count(*) from public.t360_sync_runs where outcome = 'unauthorized');
  perform tests.ok(n = n0 + 1, 'DB20 once the lock is free a wrong secret is logged again', n0::text || ' -> ' || n::text);
end $$;
