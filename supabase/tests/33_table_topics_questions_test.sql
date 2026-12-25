-- DB33 Saved Table Topics questions (20261226140000_table_topics_questions.sql).
-- Invented people and example.test addresses only.
create function tests.tq_a() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e331'::uuid $$;
create function tests.tq_b() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e332'::uuid $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into auth.users (id, email) values (tests.tq_a(), 'bala.topics@example.test'), (tests.tq_b(), 'chitra.topics@example.test');
update public.people set auth_user_id = tests.tq_a() where id = '10000000-0000-4000-8000-000000000002';
update public.people set auth_user_id = tests.tq_b() where id = '10000000-0000-4000-8000-000000000003';
delete from public.table_topics_questions;
insert into public.table_topics_questions (question, asked_on, added_by) values
  ('Which bridge would you cross again?', '2026-02-01', '10000000-0000-4000-8000-000000000003');

select tests.throws($$insert into public.table_topics_questions (question) values ('  ')$$, '23514', 'DB33 a blank question is refused');
select tests.throws($$insert into public.table_topics_questions (question) values (repeat('x', 301))$$, '23514', 'DB33 over 300 characters is refused');
select tests.throws($$insert into public.table_topics_questions (question) values ('which BRIDGE would you cross again?')$$, '23505', 'DB33 the same question twice is refused');

do $$
declare v_id uuid;
begin
  perform tests.as_user(tests.tq_a());
  perform public.member_add_table_topics_question(E'  What would you\n teach a robot? ');
  perform tests.ok((select array_agg(question) from public.member_table_topics_questions())
                     = array['What would you teach a robot?', 'Which bridge would you cross again?'], 'DB33 a member adds one, spaces tidied, newest first');
  perform tests.ok((select array_agg(can_remove) from public.member_table_topics_questions()) = array[true, false], 'DB33 only their own can be removed');
  perform tests.ok((select asked_on from public.member_table_topics_questions() limit 1) = (now() at time zone 'Asia/Kolkata')::date, 'DB33 with today''s India date');
  perform tests.throws($q$select public.member_add_table_topics_question('what would you teach a ROBOT?')$q$, 'PT409', 'DB33 a repeat is refused', 'already_saved');
  perform tests.throws($q$select public.member_add_table_topics_question(' ')$q$, 'PT400', 'DB33 a blank one is refused', 'invalid_input');
  perform tests.throws($q$select public.member_add_table_topics_question(repeat('x', 301))$q$, 'PT400', 'DB33 a long one is refused', 'invalid_input');
  perform tests.ok((select count(*) from public.table_topics_questions) = 0, 'DB33 a member sees no row of the table itself');
  select id into v_id from public.member_table_topics_questions() where not can_remove;
  perform public.member_remove_table_topics_question(v_id);
  perform tests.ok((select count(*) from public.member_table_topics_questions()) = 2, 'DB33 a member cannot remove another member''s question');
  select id into v_id from public.member_table_topics_questions() where can_remove;
  perform public.member_remove_table_topics_question(v_id);
  perform tests.ok((select count(*) from public.member_table_topics_questions()) = 1, 'DB33 but removes their own');
  perform tests.as_owner();
  perform tests.ok(exists (select 1 from public.audit_log where table_name = 'table_topics_questions' and actor = tests.tq_a()), 'DB33 changes are audited');

  perform tests.as_user(tests.user_id());
  perform tests.ok((select count(*) from public.member_table_topics_questions()) = 0, 'DB33 a login with no people row reads none');
  perform tests.throws($q$select public.member_add_table_topics_question('Hello?')$q$, 'PT404', 'DB33 and cannot add', 'no_linked_person');
  perform tests.as_owner();

  insert into public.admin_users (user_id) values (tests.tq_a());
  perform tests.as_user(tests.tq_a());
  perform tests.ok((select bool_and(can_remove) from public.member_table_topics_questions()), 'DB33 a member who is an admin can remove any');
  perform public.member_remove_table_topics_question((select id from public.member_table_topics_questions()));
  perform tests.ok((select count(*) from public.member_table_topics_questions()) = 0, 'DB33 and does');
  perform tests.as_owner();
end $$;

begin;
select tests.as_anon();
select tests.throws('select * from public.member_table_topics_questions()', '42501', 'DB33 anon cannot read the questions');
select tests.throws($$select public.member_add_table_topics_question('Hello?')$$, '42501', 'DB33 anon cannot add one');
rollback;
