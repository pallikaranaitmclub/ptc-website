-- DB0 Stage check, run by run.sh on a database that has shim.sql and
-- ONLY the first migration. Between migration 1 and migration 2 the
-- API roles (anon, authenticated) must be able to do nothing.

do $$
declare got text[]; r record; who text; n bigint;
begin
  select coalesce(array_agg(s.nspname || '.' || c.relname order by 1), '{}') into got
    from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname in ('public', 'private') and c.relkind in ('r', 'p');
  perform tests.ok(cardinality(got) >= 17, 'DB0 the first migration created the tables', array_to_string(got, ', '));

  select coalesce(array_agg(s.nspname || '.' || c.relname order by 1), '{}') into got
    from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname in ('public', 'private') and c.relkind in ('r', 'p') and not c.relrowsecurity;
  perform tests.ok(got = '{}', 'DB0 RLS is on for every table after the first migration', array_to_string(got, ', '));

  select coalesce(array_agg(s.nspname || '.' || c.relname order by 1), '{}') into got
    from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and (has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger')
          or has_table_privilege('authenticated', c.oid, 'select,insert,update,delete,truncate,references,trigger')
          or has_any_column_privilege('anon', c.oid, 'select,insert,update,references')
          or has_any_column_privilege('authenticated', c.oid, 'select,insert,update,references'));
  perform tests.ok(got = '{}', 'DB0 anon and authenticated hold no table or column rights after the first migration',
                   array_to_string(got, ', '));

  select coalesce(array_agg(s.nspname || '.' || c.relname order by 1), '{}') into got
    from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname in ('public', 'private') and c.relkind = 'S'
     and (has_sequence_privilege('anon', c.oid, 'usage,select,update')
          or has_sequence_privilege('authenticated', c.oid, 'usage,select,update'));
  perform tests.ok(got = '{}', 'DB0 anon and authenticated hold no sequence rights', array_to_string(got, ', '));

  select coalesce(array_agg(s.nspname || '.' || p.proname order by 1), '{}') into got
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname in ('public', 'private')
     and (has_function_privilege('anon', p.oid, 'execute')
          or has_function_privilege('authenticated', p.oid, 'execute'));
  perform tests.ok(got = '{}', 'DB0 anon and authenticated can execute no function', array_to_string(got, ', '));

  -- Real attempts, as PostgREST would make them.
  foreach who in array array['anon', 'authenticated'] loop
    for r in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
              where s.nspname = 'public' and c.relkind in ('r', 'p') order by 1 loop
      if who = 'anon' then perform tests.as_anon(); else perform tests.as_user(tests.user_id()); end if;
      begin
        execute format('select count(*) from public.%I', r.relname) into n;
        perform tests.ok(false, format('DB0 %s select on %s is denied', who, r.relname), 'select worked');
      exception when insufficient_privilege then
        perform tests.ok(true, format('DB0 %s select on %s is denied', who, r.relname));
      end;
      begin
        execute format('delete from public.%I', r.relname);
        perform tests.ok(false, format('DB0 %s delete on %s is denied', who, r.relname), 'delete worked');
      exception when insufficient_privilege then
        perform tests.ok(true, format('DB0 %s delete on %s is denied', who, r.relname));
      end;
      perform tests.as_owner();
    end loop;
  end loop;
end $$;

-- A table the migration role creates later in public also starts with
-- no API rights (default privileges were revoked in migration 1).
begin;
set local role ptc_migrator;
create table public.zz_default_priv_probe (id int);
reset role;
select tests.ok(not has_table_privilege('anon', 'public.zz_default_priv_probe', 'select,insert,update,delete')
            and not has_table_privilege('authenticated', 'public.zz_default_priv_probe', 'select,insert,update,delete'),
                'DB0 a new table in public gets no API rights by default');
rollback;
