-- DB31 Club resources (20261226100000_club_resources.sql).
-- Invented people and example.test addresses only.
create function tests.cr_member() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e030'::uuid $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into auth.users (id, email) values (tests.cr_member(), 'bala.resources@example.test');
update public.people set auth_user_id = tests.cr_member() where id = '10000000-0000-4000-8000-000000000002';
delete from public.club_resources;
insert into public.club_resources (category, title, url, note, sort_order, published) values
  ('contests', 'Second', 'https://example.test/second', null, 1, true),
  ('speeches', 'First', 'https://example.test/first?a=b', 'A note', 0, true),
  ('other', 'Draft', 'https://example.test/draft', null, 2, false);

-- Checks on the table.
select tests.throws($$insert into public.club_resources (category, title, url) values ('other', 'T', 'http://example.test/')$$, '23514', 'DB31 a link must be https');
select tests.throws($$insert into public.club_resources (category, title, url) values ('other', 'T', 'javascript:alert(1)')$$, '23514', 'DB31 a script link is refused');
select tests.throws($$insert into public.club_resources (category, title, url) values ('other', 'T', 'https://user@example.test/')$$, '23514', 'DB31 a link with a login in it is refused');
select tests.throws($$insert into public.club_resources (category, title, url) values ('other', 'T', 'https://example.test/a b')$$, '23514', 'DB31 a link with a space is refused');
select tests.throws($$insert into public.club_resources (category, title, url) values ('nope', 'T', 'https://example.test/')$$, '23514', 'DB31 an unknown group is refused');
select tests.throws($$insert into public.club_resources (category, title, url) values ('other', '  ', 'https://example.test/')$$, '23514', 'DB31 a blank title is refused');

do $$
begin
  perform tests.as_user(tests.cr_member());
  perform tests.ok((select array_agg(title) from public.member_club_resources()) = array['First', 'Second'], 'DB31 a member reads the shown ones in order, never a draft');
  perform tests.ok((select count(*) from public.club_resources) = 0, 'DB31 a member sees no row of the table itself');
  perform tests.as_user(tests.user_id());
  perform tests.ok((select count(*) from public.member_club_resources()) = 0, 'DB31 a login with no people row reads none');
  perform tests.as_owner();
end $$;

begin;
select tests.as_anon();
select tests.throws('select * from public.member_club_resources()', '42501', 'DB31 anon cannot read the resources');
rollback;

do $$
begin
  perform tests.as_user(tests.admin_id());
  update public.club_resources set note = 'Changed' where title = 'First';
  perform tests.as_owner();
  perform tests.ok(exists (select 1 from public.audit_log where table_name = 'club_resources' and actor = tests.admin_id() and changed_columns @> array['note']), 'DB31 an admin change is audited');
end $$;
