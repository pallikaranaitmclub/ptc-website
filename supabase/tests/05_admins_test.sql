-- DB6 Admin management.

begin;
select tests.as_user(tests.user_id());
select tests.throws(format('insert into public.admin_users (user_id) values (%L)', tests.user_id()),
                    '42501', 'DB6 a non-admin cannot add themselves to admin_users');
select tests.ok(tests.cnt('select * from public.admin_users') = 0, 'DB6 a non-admin cannot see admin_users');
select tests.ok(public.is_admin() is false, 'DB6 is_admin() is false for a logged-in non-admin');
select tests.as_anon();
select tests.throws('select public.is_admin()', '42501', 'DB6 anon cannot call is_admin()');
rollback;

begin;
do $$
declare n bigint;
begin
  perform tests.as_user(tests.admin_id());
  perform tests.ok(public.is_admin(), 'DB6 is_admin() is true for an admin');
  insert into public.admin_users (user_id) values (tests.admin2_id());
  perform tests.ok((select added_by from public.admin_users where user_id = tests.admin2_id()) = tests.admin_id(),
                   'DB6 an admin can add another admin (added_by recorded)');
  perform tests.as_user(tests.admin2_id());
  perform tests.ok(public.is_admin(), 'DB6 the new admin is an admin');
  perform tests.as_user(tests.admin_id());
  delete from public.admin_users where user_id = tests.admin2_id();
  get diagnostics n = row_count;
  perform tests.ok(n = 1, 'DB6 an admin can remove another admin');
  perform tests.throws(format('delete from public.admin_users where user_id = %L', tests.admin_id()),
                       'P0001', 'DB6 removing the last admin is refused', 'last_admin');
  perform tests.throws('delete from public.admin_users', 'P0001',
                       'DB6 removing all admins at once is refused', 'last_admin');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.admin_users) = 1, 'DB6 the last admin is still there');
  perform tests.throws(format('delete from public.admin_users where user_id = %L', tests.admin_id()),
                       'P0001', 'DB6 the last admin is protected even for the owner', 'last_admin');
end $$;
rollback;

-- With two admins, an admin may remove themselves.
begin;
insert into public.admin_users (user_id) values (tests.admin2_id());
select tests.as_user(tests.admin2_id());
select tests.lives(format('delete from public.admin_users where user_id = %L', tests.admin2_id()),
                   'DB6 an admin can step down while another admin remains');
rollback;
