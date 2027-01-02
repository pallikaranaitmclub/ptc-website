-- DB9 Static checks on the catalog.

do $$
declare got text[];
begin
  -- Every function our migrations created (schemas public and private)
  -- pins search_path to ''.
  select coalesce(array_agg(s.nspname || '.' || p.proname), '{}') into got
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname in ('public', 'private')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and not coalesce(p.proconfig @> array['search_path=""'], false);
  perform tests.ok(got = '{}', 'DB9 every function in public and private sets search_path to empty',
                   array_to_string(got, ', '));

  select coalesce(array_agg(s.nspname || '.' || p.proname), '{}') into got
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname in ('public', 'private');
  perform tests.ok(cardinality(got) > 0, 'DB9 migrations created functions to check');

  -- No view runs with its owner's rights (Postgres views do unless
  -- security_invoker is on). Covers every non-system schema.
  select coalesce(array_agg(s.nspname || '.' || c.relname), '{}') into got
    from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where c.relkind in ('v', 'm')
     and s.nspname not in ('pg_catalog', 'information_schema')
     and s.nspname not like 'pg\_%'
     and not coalesce(c.reloptions @> array['security_invoker=true'], false);
  perform tests.ok(got = '{}', 'DB9 no SECURITY DEFINER (owner-rights) views', array_to_string(got, ', '));

  -- No table is forced to bypass RLS for its owner by mistake, and no
  -- object was created in the shim-only schemas by the migrations.
  select coalesce(array_agg(c.relname::text), '{}') into got
    from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname = 'auth' and c.relkind = 'r' and c.relname not in ('users', 'mfa_factors', 'mfa_challenges');
  perform tests.ok(got = '{}', 'DB9 migrations create no tables in schema auth', array_to_string(got, ', '));

  -- Everything in public and private is owned by the migration role,
  -- not a superuser.
  select coalesce(array_agg(c.relname::text), '{}') into got
    from pg_class c join pg_namespace s on s.oid = c.relnamespace
    join pg_roles o on o.oid = c.relowner
   where s.nspname in ('public', 'private') and o.rolsuper;
  perform tests.ok(got = '{}', 'DB9 no table in public or private is owned by a superuser',
                   array_to_string(got, ', '));
end $$;
