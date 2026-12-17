-- DB7 Audit log: admin changes are recorded with column names only.

begin;
do $$
declare
  pid uuid; before bigint; a record; n bigint;
  personal constant text[] := array['Audit Person', 'Audit Person Renamed',
    '+91 00000 00060', '+91 00000 00061', 'audit@example.test', 'Audit bio'];
  blob text;
begin
  before := (select count(*) from public.audit_log);
  perform tests.as_user(tests.admin_id());

  insert into public.people (full_name, phone, email, bio)
  values ('Audit Person', '+91 00000 00060', 'audit@example.test', 'Audit bio') returning id into pid;
  select * into a from public.audit_log where row_id = pid::text and action = 'insert';
  perform tests.ok((select count(*) from public.audit_log where row_id = pid::text) = 1,
                   'DB7 admin insert writes one audit row');
  perform tests.ok(a.actor = tests.admin_id() and a.table_name = 'people',
                   'DB7 insert audit row has actor and table');
  perform tests.ok(a.changed_columns @> array['full_name', 'phone', 'email', 'bio'],
                   'DB7 insert audit row lists the columns set', array_to_string(a.changed_columns, ','));

  update public.people set full_name = 'Audit Person Renamed', phone = '+91 00000 00061' where id = pid;
  perform tests.ok((select count(*) from public.audit_log where row_id = pid::text and action = 'update') = 1,
                   'DB7 admin update writes one audit row');
  select * into a from public.audit_log where row_id = pid::text and action = 'update';
  perform tests.ok(a.changed_columns = array['full_name', 'phone'] and a.actor = tests.admin_id(),
                   'DB7 update audit row lists exactly the changed columns', array_to_string(a.changed_columns, ','));

  delete from public.people where id = pid;
  perform tests.ok((select count(*) from public.audit_log where row_id = pid::text and action = 'delete') = 1,
                   'DB7 admin delete writes one audit row');

  perform tests.ok((select count(*) from public.audit_log) = before + 3, 'DB7 exactly three audit rows were added');

  select string_agg(to_jsonb(l)::text, ' ') into blob from public.audit_log l;
  perform tests.ok(not exists (select 1 from unnest(personal) p where position(p in blob) > 0),
                   'DB7 audit_log stores no personal values');

  -- every admin-managed table has the audit trigger
  perform tests.as_owner();
  select count(*) into n
    from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname = 'public' and c.relkind = 'r' and c.relname not in ('audit_log', 't360_sync_runs', 'site_visits', 'weekly_email_log', 'weekly_email_runs',
                                  'invite_codes', 'guest_email_log', 'guest_email_runs')
     and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'audit_row_change');
  perform tests.ok(n = 0, 'DB7 every admin-managed table has the audit trigger', n || ' tables missing it');
end $$;
rollback;
