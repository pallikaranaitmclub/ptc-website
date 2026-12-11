-- DB19 Role board: wrong-secret calls stop adding log rows after 30 in an hour,
-- so anyone holding the public anon key cannot fill t360_sync_runs.
-- The secret below is a test value.
insert into private.app_secrets (name, secret_hash)
values ('t360_sync', encode(sha256(convert_to('test-t360-secret-not-real', 'UTF8')), 'hex'));

insert into public.t360_sync_runs (outcome, error_code, ran_at)
select 'unauthorized', 'bad_secret', now() - interval '10 minutes' from generate_series(1, 29);

do $$
declare n bigint; res jsonb;
begin
  perform tests.as_anon();
  res := public.t360_apply_snapshot('wrong-secret', '{"meetings": []}'::jsonb);
  perform tests.as_owner();
  perform tests.ok(res = '{"ok": false, "error": "bad_secret"}'::jsonb, 'DB19 the 30th wrong secret in an hour is refused', res::text);
  n := (select count(*) from public.t360_sync_runs where outcome = 'unauthorized' and ran_at > now() - interval '1 hour');
  perform tests.ok(n = 30, 'DB19 the 30th wrong secret in an hour is still logged', n::text);

  perform tests.as_anon();
  res := public.t360_apply_snapshot('wrong-secret', '{"meetings": []}'::jsonb);
  perform tests.as_owner();
  perform tests.ok(res = '{"ok": false, "error": "bad_secret"}'::jsonb, 'DB19 the 31st wrong secret is refused', res::text);
  n := (select count(*) from public.t360_sync_runs where outcome = 'unauthorized' and ran_at > now() - interval '1 hour');
  perform tests.ok(n = 30, 'DB19 the 31st wrong secret in an hour adds no row', n::text);

  perform tests.as_anon();
  res := public.t360_apply_snapshot('test-t360-secret-not-real', '{"meetings": []}'::jsonb);
  perform tests.as_owner();
  perform tests.ok((res ->> 'ok')::boolean, 'DB19 the right secret still works while wrong ones are capped', res::text);
end $$;
