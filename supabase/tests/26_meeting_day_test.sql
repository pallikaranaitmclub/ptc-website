-- DB27 Meeting-day tools (20261222090000_meeting_day.sql).
-- QR check-in (public.meeting_attendance for members, public.meeting_guest_checkins
-- for guests, which also moves the guest's registration to Came or Came again),
-- the host's attendance list, the Timer's sheet (public.timer_entries), the
-- Ah-Counter's sheet (public.ah_counter_entries), a member's own stats
-- and retention. Invented people only.

-- ---------------------------------------------------------------------
-- Setup. People from fixtures.sql: p1 Asha (member), p2 Bala (member),
-- p3 Chitra (member), p4 Dev (guest of honour), p5 Ezhil (alumni).
-- Logins: md_tmod = Bala (TMOD of #800 and #801), md_asha = Asha (Prepared
-- Speaker of #800), md_timer = Ezhil (Timer of #800 and of the T360
-- meeting #805), md_ah = Chitra (Ah-Counter of #800). tests.user_id() has
-- no people row.
-- Meetings (India dates relative to today):
--   #800 site, published, today 10:00 AM   (check-in open)
--   #801 site, published, in 10 days        (check-in not open yet)
--   #802 site, published, 2 days ago        (check-in closed)
--   #805 t360, published, 3 days ago        (T360 roles of that date)
--   #806 site, published, 25 months ago     (retention)
-- ---------------------------------------------------------------------
create function tests.md_gate() returns text language sql immutable as $$ select 'test-gate-secret-not-real' $$;
create function tests.md_tmod() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000d201'::uuid $$;
create function tests.md_asha() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000d202'::uuid $$;
create function tests.md_timer() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000d203'::uuid $$;
create function tests.md_ah() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000d204'::uuid $$;
create function tests.mp(n int) returns uuid language sql immutable
  as $$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.mm(n int) returns uuid language sql immutable
  as $$ select ('d8000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.md_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function tests.md_at(p_days int) returns timestamptz language sql stable
  as $$ select ((tests.md_today() + p_days) + time '10:00') at time zone 'Asia/Kolkata' $$;
create function tests.md_code(p_number int) returns text language sql stable security definer set search_path = ''
  as $$ select r.code from public.meeting_rooms r join public.meetings m on m.id = r.meeting_id where m.number = p_number $$;
create function tests.md_slot(p_number int, p_role text) returns text language sql stable security definer set search_path = ''
  as $$ select 'slot:' || s.id from public.meeting_role_slots s join public.meetings m on m.id = s.meeting_id
         where m.number = p_number and s.role_name = p_role $$;
create function tests.md_guest(p_phone_digits text) returns public.guest_registrations language sql stable security definer set search_path = ''
  as $$ select g.* from public.guest_registrations g
         where pg_catalog.right(pg_catalog.regexp_replace(g.phone, '\D', '', 'g'), 10) = p_phone_digits
         order by g.created_at desc limit 1 $$;
create function tests.md_checkin(p_name text, p_phone text, p_email text default null, p_opt_in boolean default false,
                                 p_number int default 800, p_ip text default 'ip-md-1', p_consent boolean default true)
  returns text language sql volatile
  as $$ select public.room_guest_check_in(tests.md_gate(), p_ip, tests.md_code(p_number), p_name, p_phone, p_email, 'WhatsApp', p_consent, p_opt_in) $$;
create function tests.md_timer_row(p_number int, p_name text) returns jsonb language sql stable
  as $$ select r from jsonb_array_elements(public.member_timer_sheet(p_number) -> 'rows') r where r ->> 'name' = p_name $$;
create function tests.md_ah_row(p_number int, p_name text) returns jsonb language sql stable
  as $$ select r from jsonb_array_elements(public.member_ah_sheet(p_number) -> 'rows') r where r ->> 'name' = p_name $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into private.app_secrets (name, secret_hash) values
  ('form_gate', encode(sha256(convert_to(tests.md_gate(), 'UTF8')), 'hex'))
on conflict (name) do update set secret_hash = excluded.secret_hash;

insert into auth.users (id, email) values
  (tests.md_tmod(), 'bala.day@example.test'),
  (tests.md_asha(), 'asha.day@example.test'),
  (tests.md_timer(), 'ezhil.day@example.test'),
  (tests.md_ah(), 'chitra.day@example.test');
update public.people set auth_user_id = tests.md_tmod() where id = tests.mp(2);
update public.people set auth_user_id = tests.md_asha() where id = tests.mp(1);
update public.people set auth_user_id = tests.md_timer() where id = tests.mp(5);
update public.people set auth_user_id = tests.md_ah() where id = tests.mp(3);

insert into public.meetings (id, number, title, starts_at, ends_at, status, role_booking) values
  (tests.mm(800), 800, 'Meeting #800', tests.md_at(0), tests.md_at(0) + interval '2 hours', 'published', 'site'),
  (tests.mm(801), 801, 'Meeting #801', tests.md_at(10), tests.md_at(10) + interval '2 hours', 'published', 'site'),
  (tests.mm(802), 802, 'Meeting #802', tests.md_at(-2), tests.md_at(-2) + interval '2 hours', 'published', 'site'),
  (tests.mm(805), 805, 'Meeting #805', tests.md_at(-3), tests.md_at(-3) + interval '2 hours', 'published', 't360'),
  (tests.mm(806), 806, 'Meeting #806', now() - interval '25 months', now() - interval '25 months' + interval '2 hours', 'published', 'site');

insert into public.meeting_role_slots (meeting_id, role_name, person_id, guest_name) values
  (tests.mm(800), 'Toastmaster of the Day', tests.mp(2), null),
  (tests.mm(800), 'Prepared Speaker 1', tests.mp(1), null),
  (tests.mm(800), 'Ice Breaker Speech 1', null, 'Nila Visitor'),
  (tests.mm(800), 'Evaluator 1', null, 'Kiran Evalguest'),
  (tests.mm(800), 'General Evaluator', tests.mp(4), null),
  (tests.mm(800), 'Table Topics Speaker 1', null, 'Tara Topicsguest'),
  (tests.mm(800), 'Timer', tests.mp(5), null),
  (tests.mm(800), 'Ah Counter', tests.mp(3), null),
  (tests.mm(800), 'Grammarian', null, null),
  (tests.mm(801), 'Toastmaster of the Day', tests.mp(2), null),
  (tests.mm(801), 'Prepared Speaker 1', tests.mp(1), null),
  (tests.mm(802), 'Toastmaster of the Day', tests.mp(2), null),
  (tests.mm(802), 'Prepared Speaker 1', tests.mp(1), null);

-- Table Topics speakers the TMOD added on the ballot (one is already a role).
insert into public.vote_candidates (meeting_id, category, name) values
  (tests.mm(800), 'best_table_topics', 'Uma Topicscand'),
  (tests.mm(800), 'best_table_topics', 'tara topicsguest');

insert into public.t360_meetings (t360_meeting_id, meeting_date) values
  ('d3600000-0000-4000-8000-000000000805', tests.md_today() - 3);
insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, t360_name, person_id) values
  ('d3610000-0000-4000-8000-000000000001', 'd3600000-0000-4000-8000-000000000805', 'Timer', 'booked', 'Ezhil Sample', tests.mp(5)),
  ('d3610000-0000-4000-8000-000000000002', 'd3600000-0000-4000-8000-000000000805', 'Prepared Speaker 1', 'booked', 'Asha Testperson', tests.mp(1)),
  ('d3610000-0000-4000-8000-000000000003', 'd3600000-0000-4000-8000-000000000805', 'Evaluator 1', 'booked', 'Kavya Unlinked', null),
  ('d3610000-0000-4000-8000-000000000004', 'd3600000-0000-4000-8000-000000000805', 'Ah-Counter', 'open', null, null);

-- Guests: Priya registered for today; Ravi came two weeks ago (another phone format).
insert into public.guest_registrations (full_name, phone, email, visit_date, heard_from, consent_at, stage, came_on) values
  ('Priya Guesttest', '+91 98765 00001', 'priya@example.test', tests.md_today(), 'WhatsApp', now(), 'registered', null),
  ('Ravi Earliertest', '098765-00002', null, tests.md_today() - 14, null, now() - interval '14 days', 'came', tests.md_today() - 14),
  ('Joined Guesttest', '+91 98765 00003', null, tests.md_today() - 60, null, now() - interval '60 days', 'registered', null);
update public.guest_registrations set stage = 'joined', joined_on = tests.md_today() - 30 where full_name = 'Joined Guesttest';

-- ---------------------------------------------------------------------
-- Schema and rights
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.ok((select bool_and(c.relrowsecurity) from pg_class c
                     where c.oid in ('public.meeting_attendance'::regclass, 'public.meeting_guest_checkins'::regclass,
                                     'public.timer_entries'::regclass, 'public.ah_counter_entries'::regclass)),
                   'DB27 RLS is on for every new table');
  perform tests.ok(not has_table_privilege('anon', 'public.meeting_attendance', 'select,insert,update,delete')
               and not has_table_privilege('anon', 'public.meeting_guest_checkins', 'select,insert,update,delete')
               and not has_table_privilege('anon', 'public.timer_entries', 'select,insert,update,delete')
               and not has_table_privilege('anon', 'public.ah_counter_entries', 'select,insert,update,delete'),
                   'DB27 anon reaches no new table');
  perform tests.ok(not has_table_privilege('authenticated', 'public.meeting_attendance', 'insert,update,delete')
               and not has_table_privilege('authenticated', 'public.meeting_guest_checkins', 'insert,update,delete')
               and not has_table_privilege('authenticated', 'public.timer_entries', 'insert,update,delete')
               and not has_table_privilege('authenticated', 'public.ah_counter_entries', 'insert,update,delete'),
                   'DB27 the new tables are written only through doors');
  perform tests.ok((select count(*) from pg_trigger
                     where tgname = 'audit_row_change'
                       and tgrelid in ('public.meeting_attendance'::regclass, 'public.meeting_guest_checkins'::regclass,
                                       'public.timer_entries'::regclass, 'public.ah_counter_entries'::regclass)) = 4,
                   'DB27 every new table has the audit trigger');
  perform tests.ok(has_function_privilege('anon', 'public.room_guest_check_in(text, text, text, text, text, text, text, boolean, boolean)', 'execute')
               and not has_function_privilege('anon', 'public.member_check_in(text)', 'execute')
               and not has_function_privilege('anon', 'public.member_meeting_attendance(integer)', 'execute')
               and not has_function_privilege('anon', 'public.member_timer_sheet(integer)', 'execute')
               and not has_function_privilege('anon', 'public.member_ah_sheet(integer)', 'execute')
               and not has_function_privilege('anon', 'public.member_my_meeting_stats()', 'execute'),
                   'DB27 anon may only use the guest check-in door');
end $$;

select tests.ok(private.meeting_day_kind('Timer') = 'timer'
            and private.meeting_day_kind('Ah Counter') = 'ah_counter'
            and private.meeting_day_kind('ah-counter') = 'ah_counter'
            and private.meeting_day_kind(' Ah  Counter ') = 'ah_counter'
            and private.meeting_day_kind('General Evaluator') = 'general_evaluator'
            and private.meeting_day_kind('Evaluator 2') = 'evaluator'
            and private.meeting_day_kind('Speech Evaluator 1') = 'evaluator'
            and private.meeting_day_kind('Ice Breaker Speech 1') = 'ice_breaker'
            and private.meeting_day_kind('Educational Speaker') = 'educational'
            and private.meeting_day_kind('Prepared Speaker 3') = 'speech'
            and private.meeting_day_kind('Keynote Speaker') = 'speech'
            and private.meeting_day_kind('Table Topics Speaker 4') = 'table_topics'
            and private.meeting_day_kind('Toastmaster of the Day') = 'tmod'
            and private.meeting_day_kind('Quiz Master') is null,
                'DB27 meeting-day role kinds: timer, ah_counter, evaluators and speeches');
select tests.ok(private.slot_kind('Timer') is null and private.slot_kind('Ah Counter') is null and private.slot_kind('Prepared Speaker 1') = 'speech',
                'DB27 the booking rules'' slot_kind is unchanged');
select tests.ok(private.timer_result(209, 240, 360) = 'under' and private.timer_result(210, 240, 360) = 'within'
            and private.timer_result(390, 240, 360) = 'within' and private.timer_result(391, 240, 360) = 'over'
            and private.timer_result(null, 240, 360) is null,
                'DB27 result: Under below green minus 30 s, Over above red plus 30 s, else Within');
select tests.ok(private.mobile_key('+91 98765 00001') = '9876500001' and private.mobile_key('098765-00001') = '9876500001'
            and private.mobile_key('919876500001') = '9876500001' and private.mobile_key('(98765) 00001') = '9876500001'
            and private.mobile_key('12345') is null and private.mobile_key('5876500001') is null,
                'DB27 mobile numbers are compared by their 10 Indian digits');

-- ---------------------------------------------------------------------
-- The room says when check-in is open
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.as_anon();
  perform tests.ok((public.public_meeting_room(tests.md_code(800)) ->> 'check_in_open')::boolean,
                   'DB27 check-in is open on the meeting''s India date');
  perform tests.ok(not (public.public_meeting_room(tests.md_code(802)) ->> 'check_in_open')::boolean
               and not (public.public_meeting_room(tests.md_code(801)) ->> 'check_in_open')::boolean,
                   'DB27 check-in is closed before and after the India date');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- Member check-in
-- ---------------------------------------------------------------------
do $$
declare r jsonb; r2 jsonb;
begin
  perform tests.as_anon();
  perform tests.throws($q$select public.member_check_in(tests.md_code(800))$q$, '42501', 'DB27 anon cannot use the member check-in');
  perform tests.as_user(tests.user_id());
  perform tests.throws($q$select public.member_check_in(tests.md_code(800))$q$, 'PT404', 'DB27 a login with no person cannot check in', 'no_linked_person');
  perform tests.as_user(tests.md_asha());
  perform tests.ok(public.member_my_check_in(tests.md_code(800)) is null, 'DB27 not checked in yet');
  r := public.member_check_in(tests.md_code(800));
  perform tests.ok((r ->> 'checked_in_at') is not null and not (r ->> 'already')::boolean, 'DB27 a member checks in with one tap', r::text);
  r2 := public.member_check_in(tests.md_code(800));
  perform tests.ok((r2 ->> 'already')::boolean and r2 ->> 'checked_in_at' = r ->> 'checked_in_at',
                   'DB27 tapping again does nothing and keeps the first time', r2::text);
  perform tests.ok(public.member_my_check_in(tests.md_code(800)) = (r ->> 'checked_in_at')::timestamptz, 'DB27 the member reads their own check-in time');
  perform tests.throws($q$select public.member_check_in(tests.md_code(802))$q$, 'PT409', 'DB27 check-in is closed after the India date', 'check_in_closed');
  perform tests.throws($q$select public.member_check_in(tests.md_code(801))$q$, 'PT409', 'DB27 check-in is closed before the India date', 'check_in_closed');
  perform tests.throws($q$select public.member_check_in('0000000000000000')$q$, 'PT404', 'DB27 an unknown room', 'room_not_found');
  perform tests.ok(tests.cnt('select * from public.meeting_attendance') = 0, 'DB27 a member cannot read the attendance table');
  perform tests.as_owner();
  perform tests.ok((select how from public.meeting_attendance where meeting_id = tests.mm(800) and person_id = tests.mp(1)) = 'self'
               and (select count(*) from public.meeting_attendance where meeting_id = tests.mm(800)) = 1,
                   'DB27 one attendance row, how = self');
end $$;

-- ---------------------------------------------------------------------
-- Guest check-in
-- ---------------------------------------------------------------------
do $$
declare g public.guest_registrations; n bigint;
begin
  perform tests.as_anon();
  perform tests.throws($q$select public.room_guest_check_in('wrong', 'ip', tests.md_code(800), 'X', '9876500009', null, null, true, false)$q$,
                       'PT403', 'DB27 the guest check-in needs the gate secret', 'gate_rejected');
  perform tests.throws($q$select tests.md_checkin('No Consent', '9876500009', p_consent => false)$q$, 'PT400', 'DB27 the consent tick is required', 'invalid_input');
  perform tests.throws($q$select tests.md_checkin('Bad Phone', '12345')$q$, 'PT400', 'DB27 an Indian mobile number is required', 'invalid_input');
  perform tests.throws($q$select tests.md_checkin('   ', '9876500009')$q$, 'PT400', 'DB27 a name is required', 'invalid_input');
  perform tests.throws($q$select tests.md_checkin('Late Guest', '9876500009', p_number => 802)$q$, 'PT409', 'DB27 guest check-in is closed after the India date', 'check_in_closed');

  perform tests.ok(tests.md_checkin('Priya G', '98765 00001') = 'came', 'DB27 a guest registered for today is matched by mobile: Came');
  perform tests.as_owner();
  g := tests.md_guest('9876500001');
  perform tests.ok(g.stage = 'came' and g.came_on = tests.md_today() and g.full_name = 'Priya Guesttest',
                   'DB27 the registration moves to Came today; the name is not changed', row_to_json(g)::text);
  perform tests.ok(exists (select 1 from public.audit_log where table_name = 'guest_registrations' and row_id = g.id::text and 'stage' = any (changed_columns)),
                   'DB27 the stage change is audited');
  perform tests.as_anon();
  perform tests.ok(tests.md_checkin('Priya Guesttest', '+91 98765 00001') = 'already', 'DB27 the same mobile again: already checked in');

  perform tests.ok(tests.md_checkin('Ravi E', '9876500002') = 'came_again', 'DB27 a guest who came before: Came again');
  perform tests.as_owner();
  g := tests.md_guest('9876500002');
  perform tests.ok(g.stage = 'came_again' and g.came_again_on = tests.md_today() and g.came_on = tests.md_today() - 14,
                   'DB27 the earlier registration moves to Came again today', row_to_json(g)::text);
  select count(*) into n from public.guest_registrations;
  perform tests.as_anon();
  perform tests.ok(tests.md_checkin('Walkin Guesttest', '98765 00004', 'walkin@example.test', true) = 'new', 'DB27 an unknown mobile: a new guest');
  perform tests.as_owner();
  g := tests.md_guest('9876500004');
  perform tests.ok((select count(*) from public.guest_registrations) = n + 1
               and g.stage = 'came' and g.came_on = tests.md_today() and g.visit_date = tests.md_today()
               and g.full_name = 'Walkin Guesttest' and g.phone = '+91 98765 00004' and g.email = 'walkin@example.test'
               and g.heard_from = 'WhatsApp' and g.consent_at is not null and g.email_opt_in_at is not null,
                   'DB27 the new registration is at Came with consent, email and opt-in', row_to_json(g)::text);
  perform tests.ok(exists (select 1 from private.guest_email_tokens t where t.registration_id = g.id),
                   'DB27 the new registration gets its stop-link token like any registration');
  perform tests.as_anon();
  perform tests.ok(tests.md_checkin('Joined G', '9876500003') = 'came', 'DB27 a guest who already joined is checked in without a stage change');
  perform tests.as_owner();
  perform tests.ok((tests.md_guest('9876500003')).stage = 'joined', 'DB27 Joined stays Joined');
  perform tests.ok((select count(*) from public.meeting_guest_checkins where meeting_id = tests.mm(800)) = 4,
                   'DB27 one guest check-in row per mobile');
  perform tests.ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'meeting_guest_checkins'
                                 and column_name in ('phone', 'ip_hash', 'email', 'full_name')),
                   'DB27 a guest check-in row keeps no copy of the phone, email or IP');
  -- Rate limit: 30 check-ins per hour per IP.
  insert into private.form_rate_limits (form, ip_hash) select 'guest_check_in', 'ip-md-full' from generate_series(1, 30);
  perform tests.as_anon();
  perform tests.throws($q$select tests.md_checkin('Rate Limited', '9876500008', p_ip => 'ip-md-full')$q$, 'PT429', 'DB27 the guest check-in is rate limited', 'rate_limited');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- Host attendance
-- ---------------------------------------------------------------------
do $$
declare r jsonb; a bigint;
begin
  perform tests.as_user(tests.md_asha());
  perform tests.throws($q$select public.member_meeting_attendance(800)$q$, 'PT403', 'DB27 a member who is not the TMOD cannot read attendance', 'not_room_host');
  perform tests.throws(format('select public.member_mark_present(800, %L)', tests.mp(3)), 'PT403', 'DB27 a member cannot mark someone present', 'not_room_host');
  perform tests.as_user(tests.md_tmod());
  r := public.member_meeting_attendance(800);
  perform tests.ok((r -> 'counts' ->> 'members')::int = 1 and (r -> 'counts' ->> 'guests')::int = 4,
                   'DB27 the host sees counts of members and guests', r -> 'counts' #>> '{}');
  perform tests.ok(r -> 'members_in' -> 0 ->> 'full_name' = 'Asha Testperson' and r -> 'members_in' -> 0 ->> 'how' = 'self',
                   'DB27 the host sees the members checked in');
  perform tests.ok((select array_agg(x ->> 'full_name' order by x ->> 'full_name') from jsonb_array_elements(r -> 'members_not_in') x)
                   = array['Bala Placeholder', 'Chitra Hiddenname'],
                   'DB27 members not in yet: active members only (no alumni or guests of honour)', (r -> 'members_not_in')::text);
  perform tests.ok((select bool_and(not (x ? 'full_name') and not (x ? 'phone') and not (x ? 'email') and x ? 'first_name')
                      from jsonb_array_elements(r -> 'guests') x)
               and exists (select 1 from jsonb_array_elements(r -> 'guests') x where x ->> 'first_name' = 'Priya'),
                   'DB27 the TMOD sees guests by first name only', (r -> 'guests')::text);
  a := (select count(*) from public.audit_log where table_name = 'meeting_attendance' and actor = tests.md_tmod());
  perform public.member_mark_present(800, tests.mp(3));
  perform public.member_mark_present(800, tests.mp(3));
  perform tests.throws($q$select public.member_mark_present(800, '10000000-0000-4000-8000-999999999999')$q$, 'PT400', 'DB27 an unknown person cannot be marked', 'invalid_input');
  perform tests.throws(format('select public.member_mark_present(802, %L)', tests.mp(3)), 'PT409', 'DB27 the TMOD marks present only on the meeting day', 'check_in_closed');
  perform tests.throws(format('select public.member_unmark_present(800, %L)', tests.mp(3)), 'PT403', 'DB27 only an admin unmarks', 'admin_only');
  perform tests.as_owner();
  perform tests.ok((select how from public.meeting_attendance where meeting_id = tests.mm(800) and person_id = tests.mp(3)) = 'host'
               and (select count(*) from public.meeting_attendance where meeting_id = tests.mm(800) and person_id = tests.mp(3)) = 1,
                   'DB27 the TMOD marks a member present once (how = host)');
  perform tests.ok((select count(*) from public.audit_log where table_name = 'meeting_attendance' and actor = tests.md_tmod()) = a + 1,
                   'DB27 marking present is audited with the TMOD as actor');
  perform tests.as_user(tests.admin_id());
  r := public.member_meeting_attendance(800);
  perform tests.ok(exists (select 1 from jsonb_array_elements(r -> 'guests') x where x ->> 'full_name' = 'Priya Guesttest' and x ->> 'stage' = 'came'),
                   'DB27 an admin sees the guests'' full names and stage', (r -> 'guests')::text);
  perform public.member_mark_present(802, tests.mp(2));
  perform public.member_unmark_present(800, tests.mp(3));
  perform tests.as_owner();
  perform tests.ok(exists (select 1 from public.meeting_attendance where meeting_id = tests.mm(802) and person_id = tests.mp(2))
               and not exists (select 1 from public.meeting_attendance where meeting_id = tests.mm(800) and person_id = tests.mp(3)),
                   'DB27 an admin marks any meeting and unmarks');
  perform tests.ok(exists (select 1 from public.audit_log where table_name = 'meeting_attendance' and action = 'delete' and actor = tests.admin_id()),
                   'DB27 unmarking is audited with the admin as actor');
end $$;

-- ---------------------------------------------------------------------
-- Timer sheet
-- ---------------------------------------------------------------------
do $$
declare r jsonb; names text[]; v uuid; asha jsonb;
begin
  perform tests.as_user(tests.md_asha());
  perform tests.throws($q$select public.member_timer_sheet(800)$q$, 'PT403', 'DB27 a member who is not the Timer is refused', 'not_meeting_role');
  perform tests.as_user(tests.md_ah());
  perform tests.throws($q$select public.member_timer_sheet(800)$q$, 'PT403', 'DB27 the Ah-Counter is not the Timer', 'not_meeting_role');
  perform tests.as_anon();
  perform tests.throws($q$select public.member_timer_sheet(800)$q$, '42501', 'DB27 anon cannot open the timer sheet');
  perform tests.as_user(tests.md_timer());
  r := public.member_timer_sheet(800);
  select array_agg(x ->> 'name' order by o) into names from jsonb_array_elements(r -> 'rows') with ordinality as t(x, o);
  perform tests.ok(names = array['Nila Visitor', 'Asha Testperson', 'Tara Topicsguest', 'Uma Topicscand', 'Kiran Evalguest', 'Dev Chiefguest'],
                   'DB27 timer rows: speeches, Table Topics (roles and ballot, no duplicate), evaluators, General Evaluator', names::text);
  perform tests.ok((tests.md_timer_row(800, 'Nila Visitor') ->> 'kind') = 'ice_breaker'
               and (tests.md_timer_row(800, 'Nila Visitor') ->> 'green_seconds')::int = 240
               and (tests.md_timer_row(800, 'Asha Testperson') ->> 'red_seconds')::int = 420
               and (tests.md_timer_row(800, 'Uma Topicscand') ->> 'yellow_seconds')::int = 90
               and (tests.md_timer_row(800, 'Kiran Evalguest') ->> 'red_seconds')::int = 180
               and (tests.md_timer_row(800, 'Dev Chiefguest') ->> 'green_seconds')::int = 240
               and (tests.md_timer_row(800, 'Asha Testperson') ->> 'duration_seconds') is null,
                   'DB27 default limits per kind', r::text);
  perform tests.ok(not exists (select 1 from jsonb_array_elements(r -> 'rows') x where x ? 'person_id'), 'DB27 the timer sheet shows no person ids');
  asha := tests.md_timer_row(800, 'Asha Testperson');
  v := public.member_timer_save(800, asha ->> 'row_key', 300, 360, 420, 461);
  perform tests.ok(v is not null and (tests.md_timer_row(800, 'Asha Testperson') ->> 'result') = 'over'
               and (tests.md_timer_row(800, 'Asha Testperson') ->> 'duration_seconds')::int = 461,
                   'DB27 the Timer saves 7:41: Over (red 7:00 plus 30 s)');
  perform tests.ok(public.member_timer_save(800, asha ->> 'row_key', 300, 360, 420, 372) = v, 'DB27 saving again updates the same entry');
  perform tests.ok((tests.md_timer_row(800, 'Asha Testperson') ->> 'result') = 'within', 'DB27 6:12 for a prepared speech is Within');
  perform public.member_timer_save(800, tests.md_timer_row(800, 'Nila Visitor') ->> 'row_key', 240, 300, 360, 100);
  perform public.member_timer_save(800, tests.md_timer_row(800, 'Kiran Evalguest') ->> 'row_key', 120, 150, 180, 150);
  perform public.member_timer_save(800, tests.md_timer_row(800, 'Uma Topicscand') ->> 'row_key', 60, 90, 120, 200);
  perform tests.ok((tests.md_timer_row(800, 'Nila Visitor') ->> 'result') = 'under', 'DB27 1:40 for an Ice Breaker is Under');
  perform tests.throws(format('select public.member_timer_save(800, %L, 400, 360, 420, 10)', asha ->> 'row_key'), 'PT400', 'DB27 green after yellow is refused', 'invalid_input');
  perform tests.throws(format('select public.member_timer_save(800, %L, 300, 360, 420, -1)', asha ->> 'row_key'), 'PT400', 'DB27 a negative time is refused', 'invalid_input');
  perform tests.throws($q$select public.member_timer_save(800, 'slot:00000000-0000-4000-8000-000000000000', 60, 90, 120, 10)$q$, 'PT400', 'DB27 an unknown row is refused', 'invalid_input');
  perform tests.throws(format('select public.member_timer_save(800, %L, 60, 90, 120, 10)', tests.md_slot(800, 'Timer')), 'PT400', 'DB27 a role that is not timed is refused', 'invalid_input');
  v := public.member_timer_add(800, '  Late   Topicsguest ', 'table_topics');
  r := tests.md_timer_row(800, 'Late Topicsguest');
  perform tests.ok(r is not null and (r ->> 'added')::boolean and (r ->> 'red_seconds')::int = 120,
                   'DB27 the Timer adds a row (name and type) with that type''s limits', r::text);
  perform tests.throws($q$select public.member_timer_add(800, 'X', 'juggling')$q$, 'PT400', 'DB27 an unknown type is refused', 'invalid_input');
  perform tests.throws(format('select public.member_timer_remove(%L)', (tests.md_timer_row(800, 'Asha Testperson') ->> 'entry_id')), 'PT409',
                       'DB27 a row from the roles cannot be removed', 'not_added_row');
  perform public.member_timer_remove(v);
  perform tests.ok(tests.md_timer_row(800, 'Late Topicsguest') is null, 'DB27 the Timer removes a row they added');
  perform tests.as_user(tests.md_tmod());
  perform tests.ok(jsonb_array_length(public.member_timer_sheet(800) -> 'rows') = 6, 'DB27 the TMOD opens the timer sheet');
  perform tests.throws(format('select public.member_timer_add(801, %L, %L)', 'Early', 'speech'), 'PT409', 'DB27 the sheet takes entries from the meeting day', 'sheet_closed');
  perform tests.as_user(tests.admin_id());
  perform tests.ok(public.member_timer_add(801, 'Admin Added', 'speech') is not null, 'DB27 an admin writes any time');
  perform tests.ok(tests.cnt('select * from public.timer_entries') >= 4, 'DB27 an admin reads the timer table');
  perform tests.as_user(tests.md_timer());
  r := public.member_timer_sheet(805);
  perform tests.ok((select array_agg(x ->> 'name' order by o) from jsonb_array_elements(r -> 'rows') with ordinality as t(x, o))
                   = array['Asha Testperson', 'Kavya Unlinked'],
                   'DB27 the T360 Timer of the same India date gets the T360 roles', r::text);
  perform tests.ok(tests.cnt('select * from public.timer_entries') = 0, 'DB27 the Timer cannot read the table directly');
  perform tests.as_owner();
  perform tests.ok(exists (select 1 from public.audit_log where table_name = 'timer_entries' and actor = tests.md_timer()),
                   'DB27 timer changes are audited');
end $$;

-- ---------------------------------------------------------------------
-- Ah-counter sheet
-- ---------------------------------------------------------------------
do $$
declare r jsonb; names text[]; k text; v uuid;
begin
  perform tests.as_user(tests.md_timer());
  perform tests.throws($q$select public.member_ah_sheet(800)$q$, 'PT403', 'DB27 the Timer is not the Ah-Counter', 'not_meeting_role');
  perform tests.as_user(tests.md_ah());
  r := public.member_ah_sheet(800);
  select array_agg(x ->> 'name' order by o) into names from jsonb_array_elements(r -> 'rows') with ordinality as t(x, o);
  perform tests.ok(names = array['Asha Testperson', 'Bala Placeholder', 'Chitra Hiddenname', 'Dev Chiefguest', 'Ezhil Sample',
                                 'Kiran Evalguest', 'Nila Visitor', 'Tara Topicsguest', 'Uma Topicscand'],
                   'DB27 ah-counter rows: every role holder and the Table Topics speakers, once each', names::text);
  k := tests.md_ah_row(800, 'Asha Testperson') ->> 'row_key';
  perform public.member_ah_bump(800, k, 'ah', 1);
  perform public.member_ah_bump(800, k, 'ah', 1);
  perform public.member_ah_bump(800, k, 'ah', 1);
  perform public.member_ah_bump(800, k, 'um', 1);
  perform public.member_ah_bump(800, k, 'um', 1);
  r := public.member_ah_bump(800, k, 'you_know', 1);
  r := public.member_ah_bump(800, k, 'you_know', -1);
  r := public.member_ah_bump(800, k, 'you_know', -1);
  perform tests.ok((r ->> 'ah')::int = 3 and (r ->> 'um')::int = 2 and (r ->> 'you_know')::int = 0 and (r ->> 'total')::int = 5,
                   'DB27 taps add one, the minus takes one off and never below zero', r::text);
  perform tests.throws(format('select public.member_ah_bump(800, %L, %L, 1)', k, 'hmm'), 'PT400', 'DB27 an unknown word is refused', 'invalid_input');
  perform tests.throws(format('select public.member_ah_bump(800, %L, %L, 5)', k, 'ah'), 'PT400', 'DB27 one tap at a time', 'invalid_input');
  perform tests.throws($q$select public.member_ah_bump(800, 'slot:00000000-0000-4000-8000-000000000000', 'ah', 1)$q$, 'PT400', 'DB27 an unknown row is refused', 'invalid_input');
  v := public.member_ah_add(800, 'Walkin Speaker');
  perform public.member_ah_bump(800, 'entry:' || v, 'so', 1);
  perform tests.ok((tests.md_ah_row(800, 'Walkin Speaker') -> 'counts' ->> 'so')::int = 1 and (tests.md_ah_row(800, 'Walkin Speaker') ->> 'added')::boolean,
                   'DB27 the Ah-Counter adds a speaker and counts them');
  perform tests.throws(format('select public.member_ah_remove(%L)', tests.md_ah_row(800, 'Asha Testperson') ->> 'entry_id'), 'PT409',
                       'DB27 a row from the roles cannot be removed', 'not_added_row');
  perform public.member_ah_remove(v);
  perform tests.ok(tests.md_ah_row(800, 'Walkin Speaker') is null, 'DB27 the Ah-Counter removes a speaker they added');
  perform tests.as_user(tests.md_tmod());
  perform tests.ok((tests.md_ah_row(800, 'Asha Testperson') -> 'counts' ->> 'ah')::int = 3, 'DB27 the TMOD reads the ah-counter sheet');
  perform tests.as_owner();
  perform tests.ok(exists (select 1 from public.audit_log where table_name = 'ah_counter_entries' and actor = tests.md_ah()),
                   'DB27 ah-counter changes are audited');
end $$;

-- ---------------------------------------------------------------------
-- A member's own stats
-- ---------------------------------------------------------------------
do $$
declare r jsonb;
begin
  perform tests.as_anon();
  perform tests.throws($q$select public.member_my_meeting_stats()$q$, '42501', 'DB27 anon has no stats');
  perform tests.as_user(tests.md_asha());
  r := public.member_my_meeting_stats();
  perform tests.ok(jsonb_array_length(r) = 2 and (r -> 0 ->> 'meeting_number')::int = 800 and (r -> 1 ->> 'meeting_number')::int = 1
               and (r -> 0 -> 'timings' -> 0 ->> 'duration_seconds')::int = 372
               and r -> 0 -> 'timings' -> 0 ->> 'result' = 'within'
               and (r -> 0 -> 'fillers' ->> 'ah')::int = 3 and (r -> 0 -> 'fillers' ->> 'um')::int = 2,
                   'DB27 a member sees their own time, result and filler counts, newest meeting first', r::text);
  perform tests.as_user(tests.md_tmod());
  perform tests.ok(public.member_my_meeting_stats() = '[]'::jsonb, 'DB27 a member with no rows sees nothing (never someone else''s)');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- Times play no part in voting (Suresh, 21 Dec 2026)
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.ok(pg_get_function_result('public.member_vote_results(integer)'::regprocedure)
                   = 'TABLE(category text, candidate_id uuid, name text, person_id uuid, votes bigint)',
                   'DB27 member_vote_results is unchanged by meeting-day tools',
                   pg_get_function_result('public.member_vote_results(integer)'::regprocedure));
end $$;

-- ---------------------------------------------------------------------
-- Retention: timer and ah-counter rows 24 months after the meeting; attendance kept
-- ---------------------------------------------------------------------
do $$
declare r jsonb;
begin
  insert into public.timer_entries (meeting_id, name, kind, green_seconds, yellow_seconds, red_seconds, duration_seconds, added_by_timer)
  values (tests.mm(806), 'Old Speaker', 'speech', 300, 360, 420, 400, true);
  insert into public.ah_counter_entries (meeting_id, name, added_by_counter, ah_count) values (tests.mm(806), 'Old Speaker', true, 4);
  insert into public.meeting_attendance (meeting_id, person_id, how) values (tests.mm(806), tests.mp(1), 'self');
  r := private.run_retention();
  perform tests.ok(not exists (select 1 from public.timer_entries where meeting_id = tests.mm(806))
               and not exists (select 1 from public.ah_counter_entries where meeting_id = tests.mm(806))
               and exists (select 1 from public.timer_entries where meeting_id = tests.mm(800))
               and exists (select 1 from public.ah_counter_entries where meeting_id = tests.mm(800)),
                   'DB27 timer and ah-counter rows are deleted 24 months after the meeting');
  perform tests.ok(exists (select 1 from public.meeting_attendance where meeting_id = tests.mm(806)), 'DB27 attendance is kept with the meeting');
  perform tests.ok(r ? 'timer_entries' and r ? 'ah_counter_entries' and r ? 'vote_candidates' and r ? 'guest_registrations',
                   'DB27 the retention job reports them and keeps every earlier count', r::text);
end $$;

-- ---------------------------------------------------------------------
-- Email opt-in at check-in: only with the email the registration already has
-- ---------------------------------------------------------------------
do $$
begin
  insert into public.guest_registrations (full_name, phone, email, visit_date, heard_from, consent_at, stage, came_on) values
    ('Meena Optintest', '+91 98765 00011', 'meena@example.test', tests.md_today(), 'WhatsApp', now(), 'registered', null),
    ('Kala Optintest', '+91 98765 00012', 'Kala@Example.test', tests.md_today(), 'WhatsApp', now(), 'registered', null),
    ('Noor Optintest', '+91 98765 00013', 'noor@example.test', tests.md_today(), 'WhatsApp', now(), 'registered', null);
  perform tests.as_anon();
  perform tests.md_checkin('Meena', '9876500011', 'someone.else@example.test', true, p_ip => 'ip-md-optin');
  perform tests.md_checkin('Kala', '9876500012', ' kala@example.TEST ', true, p_ip => 'ip-md-optin');
  perform tests.md_checkin('Noor', '9876500013', null, true, p_ip => 'ip-md-optin');
  perform tests.as_owner();
  perform tests.ok((tests.md_guest('9876500011')).email_opt_in_at is null and (tests.md_guest('9876500011')).email = 'meena@example.test',
                   'DB27 a different email at check-in neither opts in nor changes the stored email');
  perform tests.ok((tests.md_guest('9876500012')).email_opt_in_at is not null,
                   'DB27 the registration''s own email (case and spaces ignored) opts in');
  perform tests.ok((tests.md_guest('9876500013')).email_opt_in_at is null,
                   'DB27 no email typed: no opt-in, so nobody is opted in by mobile alone');
end $$;
