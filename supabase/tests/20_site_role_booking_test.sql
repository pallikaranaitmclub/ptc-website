-- DB23 Role booking on the website (20261216090000_site_role_booking.sql).
-- A meeting switched to website booking (meetings.role_booking = 'site')
-- has role slots (meeting_role_slots). Members book, withdraw and edit
-- details of their own slots only through member_* functions; admins
-- write the table; anon reads through public_meeting_slots(number).
-- Invented people and example.test emails only.

-- ---------------------------------------------------------------------
-- Logins: A = Bala (profile consent on), B = Ezhil (consent on),
-- C = Chitra (profile consent off). tests.user_id() has no people row.
-- ---------------------------------------------------------------------
create function tests.sb_a() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000d001'::uuid $$;
create function tests.sb_b() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000d002'::uuid $$;
create function tests.sb_c() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000d003'::uuid $$;
create function tests.sb_person_a() returns uuid language sql immutable as $$ select '10000000-0000-4000-8000-000000000002'::uuid $$;
create function tests.sb_person_b() returns uuid language sql immutable as $$ select '10000000-0000-4000-8000-000000000005'::uuid $$;
create function tests.sb_person_c() returns uuid language sql immutable as $$ select '10000000-0000-4000-8000-000000000003'::uuid $$;
-- slot ids: d51000000-...-0000000001NN
create function tests.sb(n int) returns uuid language sql immutable
  as $$ select ('d5100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- meeting ids
create function tests.sm(n int) returns uuid language sql immutable
  as $$ select ('d5000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

create function tests.sb_book(p_who uuid, p_slot int) returns void language plpgsql as $$
begin
  perform tests.as_user(p_who);
  perform public.member_book_role(tests.sb(p_slot));
  perform tests.as_owner();
end $$;

-- The holder of a slot as text: a person id, 'guest:<name>' or 'open'.
create function tests.sb_holder(p_slot int) returns text language sql as $$
  select coalesce(s.person_id::text, 'guest:' || s.guest_name, 'open') from public.meeting_role_slots s where s.id = tests.sb(p_slot)
$$;

create function tests.sb_details(p_slot int) returns jsonb language sql as $$
  select jsonb_build_object('speech_title', s.speech_title, 'pathways_path', s.pathways_path, 'pathways_level', s.pathways_level,
                            'project', s.project, 'minutes_min', s.minutes_min, 'minutes_max', s.minutes_max,
                            'word', s.word, 'idiom', s.idiom, 'quote', s.quote, 'theme', s.theme)
    from public.meeting_role_slots s where s.id = tests.sb(p_slot)
$$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into auth.users (id, email) values
  (tests.sb_a(), 'bala.slots@example.test'),
  (tests.sb_b(), 'ezhil.slots@example.test'),
  (tests.sb_c(), 'chitra.slots@example.test');
update public.people set auth_user_id = tests.sb_a() where id = tests.sb_person_a();
update public.people set auth_user_id = tests.sb_b() where id = tests.sb_person_b();
update public.people set auth_user_id = tests.sb_c() where id = tests.sb_person_c();

-- Meetings, times relative to now (the transaction start):
--   #105 T360 booking, in 3 days; #106 website, in 10 days;
--   #107 website, in 20 hours; #108 website, started an hour ago;
--   #109 website but a draft, in 12 days.
insert into public.meetings (id, number, title, starts_at, ends_at, status, role_booking) values
  (tests.sm(105), 105, 'Meeting #105', now() + interval '3 days', now() + interval '3 days 2 hours', 'published', 't360'),
  (tests.sm(106), 106, 'Meeting #106', now() + interval '10 days', now() + interval '10 days 2 hours', 'published', 'site'),
  (tests.sm(107), 107, 'Meeting #107', now() + interval '20 hours', now() + interval '22 hours', 'published', 'site'),
  (tests.sm(108), 108, 'Meeting #108', now() - interval '1 hour', now() + interval '1 hour', 'published', 'site'),
  (tests.sm(109), 109, 'Meeting #109', now() + interval '12 days', now() + interval '12 days 2 hours', 'draft', 'site');

insert into public.meeting_role_slots (id, meeting_id, role_name) values
  (tests.sb(1), tests.sm(106), 'Prepared Speaker 3'),
  (tests.sb(2), tests.sm(106), 'Timer'),
  (tests.sb(3), tests.sm(106), 'Evaluator 1'),
  (tests.sb(4), tests.sm(106), 'Table Topics Speaker 1'),
  (tests.sb(5), tests.sm(106), 'Table Topics Speaker 2'),
  (tests.sb(6), tests.sm(106), 'Grammarian'),
  (tests.sb(7), tests.sm(106), 'Toastmaster of the Day'),
  (tests.sb(8), tests.sm(106), 'Ah Counter'),
  (tests.sb(11), tests.sm(107), 'Timer'),
  (tests.sb(12), tests.sm(107), 'Grammarian'),
  (tests.sb(21), tests.sm(108), 'Timer'),
  (tests.sb(22), tests.sm(108), 'Ah Counter'),
  (tests.sb(31), tests.sm(109), 'Timer'),
  (tests.sb(41), tests.sm(105), 'Timer');
update public.meeting_role_slots set person_id = tests.sb_person_a() where id in (tests.sb(11), tests.sb(21));

-- ---------------------------------------------------------------------
-- Rights and shape
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.member_book_role(uuid)', 'public.member_withdraw_role(uuid)', 'public.member_my_roles()',
    'public.member_update_role_details(uuid, text, text, integer, text, integer, integer, text, text, text, text)'] loop
    perform tests.ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'),
                     'DB23 only logged-in users can execute ' || f);
  end loop;
  perform tests.ok(has_function_privilege('anon', 'public.public_meeting_slots(integer)', 'execute')
               and has_function_privilege('authenticated', 'public.public_meeting_slots(integer)', 'execute'),
                   'DB23 anon and authenticated can execute public_meeting_slots');
  perform tests.ok((select column_default from information_schema.columns
                     where table_schema = 'public' and table_name = 'meetings' and column_name = 'role_booking') like '''t360''%',
                   'DB23 meetings.role_booking defaults to t360');
  perform tests.ok((select bool_and(role_booking = 't360') from public.meetings where number in (1, 2, 3, 150)),
                   'DB23 existing meetings stay on T360 booking');
  perform tests.ok(exists (select 1 from pg_trigger where tgrelid = 'public.meeting_role_slots'::regclass and tgname = 'audit_row_change'),
                   'DB23 meeting_role_slots has the audit trigger');
end $$;

begin;
select tests.throws($$update public.meetings set role_booking = 'web' where number = 106$$, '23514',
                    'DB23 role_booking is only t360 or site');
select tests.throws($$insert into public.meeting_role_slots (meeting_id, role_name) values (tests.sm(106), '  timer ')$$, '23505',
                    'DB23 one slot name per meeting, ignoring case and spaces');
select tests.throws($$update public.meeting_role_slots set person_id = tests.sb_person_a(), guest_name = 'Visitor Example' where id = tests.sb(2)$$, '23514',
                    'DB23 a slot is held by a person or a guest, not both');
select tests.throws($$update public.meeting_role_slots set guest_name = E'Bad\u200bname' where id = tests.sb(2)$$, '23514',
                    'DB23 a guest name with a format character is refused');
select tests.throws($$update public.meeting_role_slots set speech_title = 'Open slot title' where id = tests.sb(2)$$, '23514',
                    'DB23 an open slot holds no details');
rollback;

-- anon and members never touch the table directly; anon cannot call member functions.
begin;
select tests.as_anon();
select tests.throws($$select public.member_book_role(tests.sb(1))$$, '42501', 'DB23 anon cannot book (scenario 7)');
select tests.throws($$select public.member_withdraw_role(tests.sb(11))$$, '42501', 'DB23 anon cannot withdraw (scenario 7)');
select tests.throws($$select public.member_update_role_details(tests.sb(11), 'x', null, null, null, null, null, null, null, null, null)$$, '42501',
                    'DB23 anon cannot edit details (scenario 7)');
select tests.as_user(tests.sb_b());
do $$ declare n bigint; begin
  update public.meeting_role_slots set person_id = tests.sb_person_b() where id = tests.sb(11);
  get diagnostics n = row_count;
  perform tests.ok(n = 0, 'DB23 a member cannot change a slot through the table (scenario 7)');
exception when insufficient_privilege then
  perform tests.ok(true, 'DB23 a member cannot change a slot through the table (scenario 7)');
end $$;
select tests.as_owner();
select tests.ok(tests.sb_holder(11) = tests.sb_person_a()::text, 'DB23 the slot is still A''s');
rollback;

-- An unlinked login gets no_linked_person.
begin;
select tests.as_user(tests.user_id());
select tests.throws($$select public.member_book_role(tests.sb(1))$$, 'PT404', 'DB23 an unlinked login cannot book', 'no_linked_person');
select tests.ok(tests.cnt('select * from public.member_my_roles()') = 0, 'DB23 an unlinked login has no roles');
rollback;

-- ---------------------------------------------------------------------
-- Scenario 1 and 5: booking, and what visitors see
-- ---------------------------------------------------------------------
begin;
do $$
declare n_audit bigint; a record;
begin
  n_audit := (select count(*) from public.audit_log where table_name = 'meeting_role_slots');
  perform tests.sb_book(tests.sb_a(), 1);
  perform tests.ok(tests.sb_holder(1) = tests.sb_person_a()::text, 'DB23 A books the open Prepared Speaker 3 (scenario 1)');
  select * into a from public.audit_log where table_name = 'meeting_role_slots' order by at desc, ctid desc limit 1;
  perform tests.ok((select count(*) from public.audit_log where table_name = 'meeting_role_slots') = n_audit + 1
                   and a.actor = tests.sb_a() and a.row_id = tests.sb(1)::text and a.action = 'update'
                   and a.changed_columns = array['person_id'],
                   'DB23 a booking writes one audit row with the member as actor', to_jsonb(a)::text);
  perform tests.sb_book(tests.sb_c(), 3);
  update public.meeting_role_slots set guest_name = 'Visitor Example' where id = tests.sb(6);
  perform tests.as_anon();
  perform tests.ok((select display_name from public.public_meeting_slots(106) where slot_id = tests.sb(1)) = 'Bala Placeholder'
               and (select status from public.public_meeting_slots(106) where slot_id = tests.sb(1)) = 'booked',
                   'DB23 a visitor sees A''s name on the booked slot (consent on)');
  perform tests.ok((select status from public.public_meeting_slots(106) where slot_id = tests.sb(3)) = 'booked'
               and (select display_name from public.public_meeting_slots(106) where slot_id = tests.sb(3)) is null,
                   'DB23 consent off: a visitor sees the slot booked with no name (scenario 5)');
  perform tests.ok((select display_name from public.public_meeting_slots(106) where slot_id = tests.sb(6)) = 'Guest',
                   'DB23 a guest booking shows only as Guest');
  perform tests.ok((select status from public.public_meeting_slots(106) where slot_id = tests.sb(2)) = 'open'
               and (select display_name from public.public_meeting_slots(106) where slot_id = tests.sb(2)) is null,
                   'DB23 an open slot shows open with no name');
  perform tests.ok(tests.cnt('select * from public.public_meeting_slots(106)') = 8, 'DB23 the door lists every slot of the meeting');
  perform tests.ok(tests.cnt('select * from public.public_meeting_slots(109)') = 0, 'DB23 a draft meeting shows no slots');
  perform tests.ok(tests.cnt('select * from public.public_meeting_slots(105)') = 0, 'DB23 a T360 meeting shows no site slots');
  perform tests.as_owner();
end $$;
rollback;

-- Booking only where website booking is on and the meeting is published.
begin;
select tests.as_user(tests.sb_a());
select tests.throws($$select public.member_book_role(tests.sb(31))$$, 'PT404', 'DB23 no booking on a draft meeting', 'slot_not_found');
select tests.throws($$select public.member_book_role(tests.sb(41))$$, 'PT404', 'DB23 no booking on a T360 meeting', 'slot_not_found');
select tests.throws($$select public.member_book_role('d5100000-0000-4000-8000-999999999999')$$, 'PT404', 'DB23 an unknown slot', 'slot_not_found');
rollback;

-- ---------------------------------------------------------------------
-- Scenario 2: one role per member per meeting; Table Topics exempt
-- ---------------------------------------------------------------------
begin;
do $$
begin
  perform tests.sb_book(tests.sb_a(), 2);
  perform tests.as_user(tests.sb_a());
  perform tests.throws($q$select public.member_book_role(tests.sb(3))$q$, 'PT409',
                       'DB23 A holds Timer and cannot book Evaluator 1 (scenario 2)', 'already_has_role');
  perform tests.lives($q$select public.member_book_role(tests.sb(4))$q$, 'DB23 A can still book a Table Topics Speaker slot (scenario 2)');
  perform tests.throws($q$select public.member_book_role(tests.sb(5))$q$, 'PT409',
                       'DB23 a member holds at most one Table Topics Speaker slot', 'already_has_role');
  perform tests.as_user(tests.sb_b());
  perform tests.lives($q$select public.member_book_role(tests.sb(5))$q$, 'DB23 B books a Table Topics Speaker slot');
  perform tests.lives($q$select public.member_book_role(tests.sb(3))$q$, 'DB23 a Table Topics Speaker slot does not count: B books Evaluator 1');
  perform tests.lives($q$select public.member_book_role(tests.sb(3))$q$, 'DB23 booking your own slot again changes nothing');
  perform tests.lives($q$select public.member_book_role(tests.sb(12))$q$, 'DB23 the rule is per meeting: B books in #107 too');
  perform tests.as_user(tests.admin_id());
  perform tests.lives($q$update public.meeting_role_slots set person_id = tests.sb_person_a() where id = tests.sb(7)$q$,
                      'DB23 an admin may give A a second role (override)');
  perform tests.as_owner();
end $$;
rollback;

-- ---------------------------------------------------------------------
-- Scenario 3 (one session): a taken slot is refused with just_taken
-- ---------------------------------------------------------------------
begin;
select tests.sb_book(tests.sb_a(), 1);
select tests.as_user(tests.sb_b());
select tests.throws($$select public.member_book_role(tests.sb(1))$$, 'PT409', 'DB23 B cannot book A''s slot: just taken (scenario 3)', 'just_taken');
select tests.as_owner();
update public.meeting_role_slots set guest_name = 'Visitor Example' where id = tests.sb(2);
select tests.as_user(tests.sb_b());
select tests.throws($$select public.member_book_role(tests.sb(2))$$, 'PT409', 'DB23 a slot held by a guest is just taken', 'just_taken');
select tests.as_owner();
select tests.ok(tests.sb_holder(1) = tests.sb_person_a()::text, 'DB23 A still holds the slot');
rollback;

-- ---------------------------------------------------------------------
-- Scenario 4: withdraw until 24 hours before the start
-- ---------------------------------------------------------------------
begin;
select tests.as_user(tests.sb_a());
select tests.throws($$select public.member_withdraw_role(tests.sb(11))$$, 'PT409',
                    'DB23 20 hours before the start a member cannot withdraw (scenario 4)', 'withdraw_closed');
select tests.as_owner();
select tests.ok(tests.sb_holder(11) = tests.sb_person_a()::text, 'DB23 the slot stays booked');
select tests.sb_book(tests.sb_a(), 1);
select tests.as_user(tests.sb_a());
select public.member_update_role_details(tests.sb(1), 'My Speech', 'Presentation Mastery', 2, 'Ice', 5, 7, null, null, null, null);
select tests.lives($$select public.member_withdraw_role(tests.sb(1))$$, 'DB23 ten days before, A withdraws');
select tests.as_owner();
select tests.ok(tests.sb_holder(1) = 'open', 'DB23 the withdrawn slot is open again');
select tests.ok(tests.sb_details(1) = jsonb_build_object('speech_title', null, 'pathways_path', null, 'pathways_level', null, 'project', null,
                  'minutes_min', null, 'minutes_max', null, 'word', null, 'idiom', null, 'quote', null, 'theme', null),
                'DB23 withdrawing clears the details');
rollback;

-- ---------------------------------------------------------------------
-- Scenario 7: never another member's booking or details
-- ---------------------------------------------------------------------
begin;
select tests.sb_book(tests.sb_a(), 1);
select tests.as_user(tests.sb_b());
select tests.throws($$select public.member_withdraw_role(tests.sb(1))$$, 'PT403', 'DB23 B cannot withdraw A''s booking (scenario 7)', 'not_your_role');
select tests.throws($$select public.member_update_role_details(tests.sb(1), 'Not mine', null, null, null, null, null, null, null, null, null)$$,
                    'PT403', 'DB23 B cannot edit A''s details (scenario 7)', 'not_your_role');
select tests.throws($$select public.member_withdraw_role(tests.sb(2))$$, 'PT403', 'DB23 nobody withdraws an open slot', 'not_your_role');
select tests.ok(tests.cnt($$select * from public.member_my_roles() where slot_id = tests.sb(1)$$) = 0, 'DB23 B does not see A''s roles');
select tests.as_owner();
select tests.ok(tests.sb_holder(1) = tests.sb_person_a()::text and tests.sb_details(1) ->> 'speech_title' is null,
                'DB23 A''s booking and details are unchanged');
rollback;

-- ---------------------------------------------------------------------
-- Scenario 8: once the meeting has started only admins change slots
-- ---------------------------------------------------------------------
begin;
select tests.as_user(tests.sb_a());
select tests.throws($$select public.member_book_role(tests.sb(22))$$, 'PT409', 'DB23 no member booking after the start (scenario 8)', 'meeting_started');
select tests.throws($$select public.member_withdraw_role(tests.sb(21))$$, 'PT409', 'DB23 no member withdraw after the start (scenario 8)', 'meeting_started');
select tests.throws($$select public.member_update_role_details(tests.sb(21), null, null, null, null, null, null, null, null, null, null)$$,
                    'PT409', 'DB23 no detail edits after the start', 'meeting_started');
select tests.as_user(tests.admin_id());
select tests.lives($$update public.meeting_role_slots set person_id = null where id = tests.sb(21)$$, 'DB23 an admin clears a slot after the start (scenario 8)');
select tests.lives($$update public.meeting_role_slots set guest_name = 'Visitor Example' where id = tests.sb(22)$$,
                   'DB23 an admin assigns a guest after the start (scenario 8)');
select tests.as_owner();
select tests.ok(tests.sb_holder(21) = 'open' and tests.sb_holder(22) = 'guest:Visitor Example', 'DB23 the admin changes are saved');
rollback;

-- ---------------------------------------------------------------------
-- Details
-- ---------------------------------------------------------------------
begin;
select tests.sb_book(tests.sb_a(), 1);
select tests.sb_book(tests.sb_b(), 6);
select tests.sb_book(tests.sb_c(), 7);
select tests.as_user(tests.sb_a());
select tests.lives($$select public.member_update_role_details(tests.sb(1), '  The   Long Road ', 'Presentation Mastery', 3, 'Persuasive Speaking', 5, 7, null, null, null, ' ')$$,
                   'DB23 A saves speech details');
select tests.as_owner();
select tests.ok(tests.sb_details(1) = jsonb_build_object('speech_title', 'The Long Road', 'pathways_path', 'Presentation Mastery', 'pathways_level', 3,
                  'project', 'Persuasive Speaking', 'minutes_min', 5, 'minutes_max', 7, 'word', null, 'idiom', null, 'quote', null, 'theme', null),
                'DB23 details are trimmed, blank is none', tests.sb_details(1)::text);
select tests.as_user(tests.sb_a());
select tests.throws($$select public.member_update_role_details(tests.sb(1), 'T', null, 6, null, null, null, null, null, null, null)$$,
                    'PT400', 'DB23 level 6 is refused', 'invalid_input');
select tests.throws($$select public.member_update_role_details(tests.sb(1), 'T', null, null, null, 8, 6, null, null, null, null)$$,
                    'PT400', 'DB23 minutes min above max are refused', 'invalid_input');
select tests.throws($$select public.member_update_role_details(tests.sb(1), 'T', null, null, null, 0, 6, null, null, null, null)$$,
                    'PT400', 'DB23 zero minutes are refused', 'invalid_input');
select tests.throws($$select public.member_update_role_details(tests.sb(1), repeat('x', 151), null, null, null, null, null, null, null, null, null)$$,
                    'PT400', 'DB23 a title over 150 characters is refused', 'invalid_input');
select tests.throws($$select public.member_update_role_details(tests.sb(1), E'Bad\u202etitle', null, null, null, null, null, null, null, null, null)$$,
                    'PT400', 'DB23 a format character is refused', 'invalid_input');
select tests.throws($$select public.member_update_role_details(tests.sb(1), 'T', null, null, null, null, null, 'word', null, null, null)$$,
                    'PT400', 'DB23 a speaker cannot set the word of the day', 'invalid_input');
select tests.as_user(tests.sb_b());
select tests.lives($$select public.member_update_role_details(tests.sb(6), null, null, null, null, null, null, 'Serendipity', 'Break the ice', 'Speak to be heard', null)$$,
                   'DB23 the Grammarian saves word, idiom and quote');
select tests.throws($$select public.member_update_role_details(tests.sb(6), null, null, null, null, null, null, repeat('w', 51), null, null, null)$$,
                    'PT400', 'DB23 a word over 50 characters is refused', 'invalid_input');
select tests.throws($$select public.member_update_role_details(tests.sb(6), 'Title', null, null, null, null, null, null, null, null, null)$$,
                    'PT400', 'DB23 the Grammarian cannot set a speech title', 'invalid_input');
select tests.as_user(tests.sb_c());
select tests.lives($$select public.member_update_role_details(tests.sb(7), null, null, null, null, null, null, null, null, null, 'Courage')$$,
                   'DB23 the Toastmaster of the Day saves a theme');
select tests.as_owner();
select tests.ok(tests.sb_details(6) ->> 'word' = 'Serendipity' and tests.sb_details(7) ->> 'theme' = 'Courage', 'DB23 grammarian and theme details saved');
select tests.as_user(tests.admin_id());
update public.meeting_role_slots set person_id = tests.sb_person_b() where id = tests.sb(1);
select tests.as_owner();
select tests.ok(tests.sb_details(1) ->> 'speech_title' is null, 'DB23 a new holder starts with no details');
select tests.as_user(tests.sb_a());
select tests.ok((select string_agg(m.meeting_number || ':' || m.role_name, ',' order by m.starts_at) from public.member_my_roles() m) = '108:Timer,107:Timer',
                'DB23 member_my_roles lists the caller''s upcoming roles, soonest first',
                (select string_agg(m.meeting_number || ':' || m.role_name, ',' order by m.starts_at) from public.member_my_roles() m));
select tests.as_owner();
rollback;

-- ---------------------------------------------------------------------
-- Switching a meeting back to T360
-- ---------------------------------------------------------------------
begin;
select tests.as_user(tests.admin_id());
select tests.throws($$update public.meetings set role_booking = 't360' where number = 107$$, 'PT409',
                    'DB23 a meeting with website bookings cannot go back to T360', 'site_bookings_exist');
select tests.lives($$update public.meetings set role_booking = 't360' where number = 106$$, 'DB23 a meeting with no bookings can go back to T360');
select tests.as_owner();
select tests.ok((select changed_columns from public.audit_log where table_name = 'meetings' and row_id = tests.sm(106)::text
                  order by at desc, ctid desc limit 1) = array['role_booking'], 'DB23 the switch is audited');
rollback;

-- ---------------------------------------------------------------------
-- Scenario 6: the T360 sync leaves a website-booked meeting alone
-- ---------------------------------------------------------------------
insert into private.app_secrets (name, secret_hash)
values ('t360_sync', encode(sha256(convert_to('test-t360-secret-not-real', 'UTF8')), 'hex'));

begin;
do $$
declare
  d105 text := ((now() + interval '3 days') at time zone 'Asia/Kolkata')::date::text;
  d106 text := ((now() + interval '10 days') at time zone 'Asia/Kolkata')::date::text;
  snap jsonb;
  res jsonb;
  before_slots text;
begin
  perform tests.sb_book(tests.sb_a(), 1);
  before_slots := (select string_agg(to_jsonb(s)::text, '|' order by s.id) from public.meeting_role_slots s);
  snap := jsonb_build_object('meetings', jsonb_build_array(
    jsonb_build_object('t360_meeting_id', 'e3600000-0000-4000-8000-000000000105', 'date', d105, 'number', 105,
                       'start_time', '16:00', 'end_time', '18:00', 'agenda_url', null,
                       'roles', jsonb_build_array(
                         jsonb_build_object('t360_role_id', 'e3610000-0000-4000-8000-000000000105', 'role', 'Timer',
                                            'status', 'booked', 'assigned_to', 'Someone Inventedname'))),
    jsonb_build_object('t360_meeting_id', 'e3600000-0000-4000-8000-000000000106', 'date', d106, 'number', 106,
                       'start_time', '16:00', 'end_time', '18:00', 'agenda_url', null,
                       'roles', jsonb_build_array(
                         jsonb_build_object('t360_role_id', 'e3610000-0000-4000-8000-000000000106', 'role', 'Prepared Speaker 3',
                                            'status', 'booked', 'assigned_to', 'Other Inventedname')))));
  perform tests.as_anon();
  res := public.t360_apply_snapshot('test-t360-secret-not-real', snap);
  perform tests.ok(res ->> 'ok' = 'true', 'DB23 the sync runs with a website-booked meeting in the snapshot', res::text);
  perform tests.ok(tests.cnt('select * from public.public_meeting_roles(105)') = 1
               and (select status from public.public_meeting_roles(105)) = 'booked',
                   'DB23 #105 (T360 booking) still shows its synced roles (scenario 6)');
  perform tests.ok(tests.cnt('select * from public.public_meeting_roles(106)') = 0,
                   'DB23 #106 (website booking) shows no T360 roles (scenario 6)');
  perform tests.ok((select status from public.public_meeting_slots(106) where slot_id = tests.sb(1)) = 'booked'
               and (select display_name from public.public_meeting_slots(106) where slot_id = tests.sb(1)) = 'Bala Placeholder',
                   'DB23 #106 still shows its website bookings (scenario 6)');
  perform tests.as_owner();
  perform tests.ok((select string_agg(to_jsonb(s)::text, '|' order by s.id) from public.meeting_role_slots s) = before_slots,
                   'DB23 the sync changes no website slot (scenario 6)');
end $$;
rollback;

-- ---------------------------------------------------------------------
-- Scenario 3: two members book the same slot at the same moment.
-- A second session (dblink) books and holds its transaction open; this
-- session's booking waits on the meeting lock, then gets just_taken.
-- ---------------------------------------------------------------------
do $$
declare
  connected boolean := false;
  conn text;
  waited int := 0;
  err text;
  holder text;
begin
  begin
    create extension if not exists dblink;
    conn := format('host=%s port=%s dbname=%s user=%s', coalesce(host(inet_server_addr()), 'localhost'),
                   current_setting('port'), current_database(), current_user);
    perform dblink_connect('sb_first', conn);
    perform dblink_connect('sb_second', conn);
    connected := true;
  exception when others then
    raise notice 'ok - DB23 two bookings of one slot at once: exactly one wins # SKIP no dblink connection (%)', sqlstate;
  end;
  if not connected then
    return;
  end if;
  perform dblink_exec('sb_first', 'begin');
  perform * from dblink('sb_first', format($q$select set_config('request.jwt.claims', '{"sub":"%s","role":"authenticated"}', true)$q$, tests.sb_a())) as t(x text);
  perform dblink_exec('sb_first', 'set local role authenticated');
  perform * from dblink('sb_first', format($q$select public.member_book_role('%s')::text$q$, tests.sb(8))) as t(x text);

  perform dblink_exec('sb_second', 'begin');
  perform * from dblink('sb_second', format($q$select set_config('request.jwt.claims', '{"sub":"%s","role":"authenticated"}', true)$q$, tests.sb_b())) as t(x text);
  perform dblink_exec('sb_second', 'set local role authenticated');
  perform dblink_send_query('sb_second', format($q$select public.member_book_role('%s')::text$q$, tests.sb(8)));
  -- wait until the second booking is blocked on the first one's lock
  while waited < 50 and not exists (select 1 from pg_stat_activity where datname = current_database()
                                      and wait_event_type = 'Lock' and query like '%member_book_role%') loop
    perform pg_sleep(0.1);
    waited := waited + 1;
  end loop;
  perform tests.ok(waited < 50, 'DB23 the second booking waits for the first');
  perform dblink_exec('sb_first', 'commit');
  perform * from dblink_get_result('sb_second', false) as t(x text);
  err := dblink_error_message('sb_second');
  perform * from dblink_get_result('sb_second', false) as t(x text);
  perform dblink_exec('sb_second', 'rollback');
  perform dblink_disconnect('sb_first');
  perform dblink_disconnect('sb_second');
  holder := tests.sb_holder(8);
  perform tests.ok(err like '%just_taken%', 'DB23 the second booking gets just_taken (scenario 3)', err);
  perform tests.ok(holder = tests.sb_person_a()::text, 'DB23 exactly one booking wins (scenario 3)', holder);
end $$;
