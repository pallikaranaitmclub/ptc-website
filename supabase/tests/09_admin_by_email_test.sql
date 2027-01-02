-- DB12 Add an admin by email, and list admins with their emails.
-- public.admin_add_by_email(p_email) and public.admin_list_admins()
-- are admin-only doors: SECURITY DEFINER so they can read auth.users,
-- which the API roles cannot.

-- Confirmed logins for these checks, plus one that never confirmed.
update auth.users set email_confirmed_at = now() - interval '1 day'
 where id in (tests.admin_id(), tests.admin2_id(), tests.user_id());
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000c001', 'not.confirmed@example.test');

-- Shape: both are SECURITY DEFINER; adding returns nothing.
select tests.ok((select bool_and(p.prosecdef) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                  where s.nspname = 'public' and p.proname in ('admin_add_by_email', 'admin_list_admins'))
                and (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                      where s.nspname = 'public' and p.proname in ('admin_add_by_email', 'admin_list_admins')) = 2,
                'DB12 admin_add_by_email and admin_list_admins exist and are SECURITY DEFINER');
select tests.ok(pg_get_function_result('public.admin_add_by_email(text)'::regprocedure) = 'void',
                'DB12 admin_add_by_email returns nothing (never the id or email)');
select tests.ok(pg_get_function_result('public.admin_list_admins()'::regprocedure)
                  = 'TABLE(user_id uuid, email text, added_at timestamp with time zone, added_by_email text, '
                    || 'second_step text, second_step_confirmed_at timestamp with time zone, '
                    || 'second_step_set_up_at timestamp with time zone)',
                'DB12 admin_list_admins returns user_id, email, added_at, added_by_email and the two-step columns');
select tests.ok(not has_function_privilege('anon', 'public.admin_add_by_email(text)', 'execute')
                and not has_function_privilege('anon', 'public.admin_list_admins()', 'execute'),
                'DB12 anon has no execute right on either function');
select tests.ok(has_function_privilege('authenticated', 'public.admin_add_by_email(text)', 'execute')
                and has_function_privilege('authenticated', 'public.admin_list_admins()', 'execute'),
                'DB12 authenticated may call both (the function checks is_admin)');

-- anon is refused.
begin;
select tests.as_anon();
select tests.throws($$select public.admin_add_by_email('admin.two@example.test')$$, '42501',
                    'DB12 anon cannot add an admin by email');
select tests.throws($$select * from public.admin_list_admins()$$, '42501',
                    'DB12 anon cannot list admins');
rollback;

-- A logged-in non-admin is refused, even for their own email.
begin;
select tests.as_user(tests.user_id());
select tests.throws($$select public.admin_add_by_email('plain.user@example.test')$$, '42501',
                    'DB12 a non-admin cannot add themselves by email');
select tests.throws($$select public.admin_add_by_email('admin.two@example.test')$$, '42501',
                    'DB12 a non-admin cannot add someone else by email');
select tests.throws($$select * from public.admin_list_admins()$$, '42501',
                    'DB12 a non-admin cannot list admins');
select tests.as_owner();
select tests.ok((select count(*) from public.admin_users) = 1, 'DB12 the refused calls added nobody');
rollback;

-- Unconfirmed and unknown emails give the very same error.
begin;
do $$
declare
  st1 text; msg1 text; det1 text; st2 text; msg2 text; det2 text; st3 text; msg3 text;
begin
  perform tests.as_user(tests.admin_id());
  begin
    perform public.admin_add_by_email('not.confirmed@example.test');
  exception when others then
    get stacked diagnostics st1 = returned_sqlstate, msg1 = message_text, det1 = pg_exception_detail;
  end;
  begin
    perform public.admin_add_by_email('nobody.here@example.test');
  exception when others then
    get stacked diagnostics st2 = returned_sqlstate, msg2 = message_text, det2 = pg_exception_detail;
  end;
  begin
    perform public.admin_add_by_email(null);
  exception when others then
    get stacked diagnostics st3 = returned_sqlstate, msg3 = message_text;
  end;
  perform tests.ok(st1 = 'PT404' and msg1 = 'no_confirmed_user',
                   'DB12 an unconfirmed email is refused with PT404 no_confirmed_user', st1 || ' ' || msg1);
  perform tests.ok(st2 = 'PT404' and msg2 = 'no_confirmed_user',
                   'DB12 an unknown email is refused with PT404 no_confirmed_user', st2 || ' ' || msg2);
  perform tests.ok(st1 = st2 and msg1 = msg2 and coalesce(det1, '') = coalesce(det2, '') and coalesce(det1, '') = '',
                   'DB12 unknown and unconfirmed emails give the same error and no detail');
  perform tests.ok(st3 = 'PT404' and msg3 = 'no_confirmed_user', 'DB12 a null email gets the same error');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.admin_users) = 1, 'DB12 nobody was added for an unknown or unconfirmed email');
end $$;
rollback;

-- An admin adds a confirmed login by email (any case, spaces trimmed);
-- added_by is the caller; one audit row; a repeat is a no-op.
begin;
do $$
declare
  before bigint;
  a record;
begin
  before := (select count(*) from public.audit_log where table_name = 'admin_users');
  perform tests.as_user(tests.admin_id());
  perform public.admin_add_by_email('  Admin.Two@Example.TEST ');
  perform tests.as_owner();
  perform tests.ok((select added_by from public.admin_users where user_id = tests.admin2_id()) = tests.admin_id(),
                   'DB12 an admin adds a confirmed login by email; added_by is the caller');
  select * into a from public.audit_log
   where table_name = 'admin_users' and row_id = tests.admin2_id()::text and action = 'insert';
  perform tests.ok(a.actor = tests.admin_id() and a.changed_columns @> array['user_id', 'added_by'],
                   'DB12 the add writes an audit row with the admin as actor');

  perform tests.as_user(tests.admin_id());
  perform tests.lives($q$select public.admin_add_by_email('admin.two@example.test')$q$,
                      'DB12 adding someone who is already an admin does not fail');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.admin_users where user_id = tests.admin2_id()) = 1
                   and (select added_by from public.admin_users where user_id = tests.admin2_id()) = tests.admin_id(),
                   'DB12 a repeat add changes nothing');
  perform tests.ok((select count(*) from public.audit_log where table_name = 'admin_users') = before + 1,
                   'DB12 a repeat add writes no second audit row');

  perform tests.as_user(tests.admin2_id());
  perform tests.ok(public.is_admin(), 'DB12 the person added by email is now an admin');
end $$;
rollback;

-- The list shows emails, to admins only.
begin;
insert into public.admin_users (user_id, added_by, created_at)
values (tests.admin2_id(), tests.admin_id(), now() + interval '1 minute');
do $$
declare got jsonb;
begin
  perform tests.as_user(tests.admin2_id());
  select jsonb_agg(jsonb_build_object('user_id', l.user_id, 'email', l.email, 'by', l.added_by_email)
                   order by l.added_at)
    into got from public.admin_list_admins() l;
  perform tests.ok(got = jsonb_build_array(
                     jsonb_build_object('user_id', tests.admin_id(), 'email', 'admin.one@example.test', 'by', null),
                     jsonb_build_object('user_id', tests.admin2_id(), 'email', 'admin.two@example.test', 'by', 'admin.one@example.test')),
                   'DB12 an admin sees every admin with their email and who added them', got::text);
  perform tests.ok((select count(*) from public.admin_list_admins() l where l.added_at is null) = 0,
                   'DB12 every listed admin has added_at');
end $$;
select tests.as_user(tests.user_id());
select tests.throws($$select * from public.admin_list_admins()$$, '42501',
                    'DB12 a non-admin still cannot list admins after more are added');
rollback;
