-- DB28 Recaps and history (20261224090000_recap_history.sql).
-- public_meeting_recap (consent masking, ended published meetings only),
-- member_meeting_recap (TMOD or admin, full names), member_my_history and
-- admin_member_history. Invented people only.

-- ---------------------------------------------------------------------
-- Setup. People from fixtures.sql: p1 Asha (consent on), p2 Bala (consent
-- on), p3 Chitra (consent off), p4 Dev (guest of honour, consent on).
-- Logins: rh_bala = Bala (TMOD of #900), rh_asha = Asha.
-- Meetings (India dates relative to today):
--   #900 site, published, 3 days ago  (roles, winners, attendance, word)
--   #901 site, published, in 5 days   (upcoming: no recap, not history)
--   #902 site, draft, 4 days ago      (no recap)
--   #903 t360, published, 10 days ago (T360 roles of that date)
--   T360 meeting 880, 20 days ago, no site meeting (history by T360 number)
-- ---------------------------------------------------------------------
create function tests.rh_bala() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e201'::uuid $$;
create function tests.rh_asha() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e202'::uuid $$;
create function tests.rp(n int) returns uuid language sql immutable
  as $$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.rm(n int) returns uuid language sql immutable
  as $$ select ('e9000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.rh_at(p_days int) returns timestamptz language sql stable
  as $$ select (((now() at time zone 'Asia/Kolkata')::date + p_days) + time '10:00') at time zone 'Asia/Kolkata' $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into auth.users (id, email) values
  (tests.rh_bala(), 'bala.recap@example.test'),
  (tests.rh_asha(), 'asha.recap@example.test');
update public.people set auth_user_id = tests.rh_bala() where id = tests.rp(2);
update public.people set auth_user_id = tests.rh_asha() where id = tests.rp(1);

insert into public.meetings (id, number, title, theme, starts_at, ends_at, status, role_booking) values
  (tests.rm(900), 900, 'Meeting #900', 'Courage', tests.rh_at(-3), tests.rh_at(-3) + interval '2 hours', 'published', 'site'),
  (tests.rm(901), 901, 'Meeting #901', null, tests.rh_at(5), tests.rh_at(5) + interval '2 hours', 'published', 'site'),
  (tests.rm(902), 902, 'Meeting #902', null, tests.rh_at(-4), tests.rh_at(-4) + interval '2 hours', 'draft', 'site'),
  (tests.rm(903), 903, 'Meeting #903', null, tests.rh_at(-10), tests.rh_at(-10) + interval '2 hours', 'published', 't360');

insert into public.meeting_role_slots (meeting_id, role_name, person_id, guest_name, speech_title, pathways_path, pathways_level, project, word) values
  (tests.rm(900), 'Toastmaster of the Day', tests.rp(2), null, null, null, null, null, null),
  (tests.rm(900), 'Prepared Speaker 1', tests.rp(1), null, 'My Long Road', 'Dynamic Leadership', 2, 'Understanding Your Style', null),
  (tests.rm(900), 'Prepared Speaker 2', tests.rp(3), null, 'Quiet Voices', null, null, null, null),
  (tests.rm(900), 'Evaluator 1', null, 'Nila Visitorx', null, null, null, null, null),
  (tests.rm(900), 'Grammarian', tests.rp(4), null, null, null, null, null, 'Serendipity'),
  (tests.rm(900), 'Timer', null, null, null, null, null, null, null),
  (tests.rm(901), 'Prepared Speaker 1', tests.rp(1), null, 'Future Talk', null, null, null, null),
  (tests.rm(902), 'Prepared Speaker 1', tests.rp(1), null, 'Draft Talk', null, null, null, null);

insert into public.vote_winners (meeting_id, category, candidate_name, person_id) values
  (tests.rm(900), 'best_speaker', 'Asha Testperson', tests.rp(1)),
  (tests.rm(900), 'best_evaluator', 'Nila Visitorx', null),
  (tests.rm(900), 'best_table_topics', 'Chitra Hiddenname', tests.rp(3));

insert into public.meeting_attendance (meeting_id, person_id, how) values
  (tests.rm(900), tests.rp(1), 'self'),
  (tests.rm(900), tests.rp(2), 'host');
insert into public.guest_registrations (id, full_name, phone, visit_date, consent_at, stage, came_on) values
  ('e9100000-0000-4000-8000-000000000001', 'Ravi Recapguest', '+91 98765 00091', (now() at time zone 'Asia/Kolkata')::date - 3, now(), 'came',
   (now() at time zone 'Asia/Kolkata')::date - 3);
insert into public.meeting_guest_checkins (meeting_id, registration_id) values
  (tests.rm(900), 'e9100000-0000-4000-8000-000000000001');

insert into public.t360_meetings (t360_meeting_id, meeting_date, t360_number) values
  ('e9360000-0000-4000-8000-000000000903', (now() at time zone 'Asia/Kolkata')::date - 10, 903),
  ('e9360000-0000-4000-8000-000000000880', (now() at time zone 'Asia/Kolkata')::date - 20, 880);
insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, t360_name, person_id) values
  ('e9361000-0000-4000-8000-000000000001', 'e9360000-0000-4000-8000-000000000903', 'Timer', 'booked', 'Asha Testperson', tests.rp(1)),
  ('e9361000-0000-4000-8000-000000000002', 'e9360000-0000-4000-8000-000000000903', 'Evaluator 1', 'booked', 'Kavya Unlinkedx', null),
  ('e9361000-0000-4000-8000-000000000003', 'e9360000-0000-4000-8000-000000000903', 'Ah-Counter', 'open', null, null),
  ('e9361000-0000-4000-8000-000000000004', 'e9360000-0000-4000-8000-000000000880', 'Toastmaster of the Day', 'booked', 'Asha Testperson', tests.rp(1));

create function tests.rh_role(p_recap jsonb, p_role text) returns jsonb language sql immutable
  as $$ select r from jsonb_array_elements(p_recap -> 'roles') r where r ->> 'role_name' = p_role $$;
create function tests.rh_win(p_recap jsonb, p_category text) returns jsonb language sql immutable
  as $$ select w from jsonb_array_elements(p_recap -> 'winners') w where w ->> 'category' = p_category $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Public recap
-- ---------------------------------------------------------------------
do $$
declare
  r jsonb;
begin
  perform tests.as_anon();
  r := public.public_meeting_recap(900);
  perform tests.ok(r is not null and (r ->> 'number')::int = 900 and r ->> 'theme' = 'Courage', 'DB28 anon gets the recap of an ended published meeting', r::text);
  perform tests.ok(tests.rh_role(r, 'Prepared Speaker 1') ->> 'display_name' = 'Asha Testperson'
               and tests.rh_role(r, 'Prepared Speaker 1') ->> 'speech_title' = 'My Long Road',
                   'DB28 a consenting member is named with the speech title');
  perform tests.ok(tests.rh_role(r, 'Prepared Speaker 2') ? 'display_name' and tests.rh_role(r, 'Prepared Speaker 2') ->> 'display_name' is null,
                   'DB28 a member without profile consent is not named');
  perform tests.ok(tests.rh_role(r, 'Evaluator 1') ->> 'display_name' = 'Guest', 'DB28 a guest is shown as Guest');
  perform tests.ok(tests.rh_role(r, 'Timer') is null, 'DB28 an open slot is not in the recap');
  perform tests.ok(r::text not like '%Chitra%' and r::text not like '%Nila%' and r::text not like '%Ravi%',
                   'DB28 no hidden member, guest or checked-in guest name anywhere in the public recap', r::text);
  perform tests.ok(not exists (select 1 from jsonb_array_elements(r -> 'roles') x where x ? 'name' or x ? 'pathways_path'),
                   'DB28 the public recap has no full-name or path fields');
  perform tests.ok(tests.rh_win(r, 'best_speaker') ->> 'display_name' = 'Asha Testperson'
               and tests.rh_win(r, 'best_evaluator') ->> 'display_name' is null
               and tests.rh_win(r, 'best_table_topics') ->> 'display_name' is null
               and tests.rh_win(r, 'best_role_player') is null,
                   'DB28 winners: a consenting person named, a typed name and a non-consenting person not');
  perform tests.ok((r -> 'winners' -> 0 ->> 'category') = 'best_speaker', 'DB28 winners in category order');
  perform tests.ok((r #>> '{attendance,members}')::int = 2 and (r #>> '{attendance,guests}')::int = 1, 'DB28 attendance counts', r -> 'attendance' #>> '{}');
  perform tests.ok(r ->> 'word' = 'Serendipity', 'DB28 the word of the day from the Grammarian slot when none is saved');
  perform tests.ok(r -> 'roles' -> 0 ->> 'role_name' = 'Toastmaster of the Day', 'DB28 roles in running order (TMOD first)');
  perform tests.as_owner();
  insert into public.grammarian_words (meeting_id, word) values (tests.rm(900), 'Luminous');
  perform tests.as_anon();
  perform tests.ok(public.public_meeting_recap(900) ->> 'word' = 'Luminous', 'DB28 the Grammarian''s saved word wins over the booked word');
  perform tests.as_owner();
  delete from public.grammarian_words where meeting_id = tests.rm(900);
  perform tests.as_anon();

  perform tests.ok(public.public_meeting_recap(901) is null, 'DB28 no recap for an upcoming meeting');
  perform tests.ok(public.public_meeting_recap(902) is null, 'DB28 no recap for a draft meeting');
  perform tests.ok(public.public_meeting_recap(9999) is null, 'DB28 no recap for an unknown number');

  r := public.public_meeting_recap(903);
  perform tests.ok(tests.rh_role(r, 'Timer') ->> 'display_name' = 'Asha Testperson'
               and tests.rh_role(r, 'Evaluator 1') ->> 'display_name' is null
               and tests.rh_role(r, 'Ah-Counter') is null,
                   'DB28 a T360 meeting: linked consenting member named, unlinked T360 name hidden, open role left out', r::text);
  perform tests.ok(r::text not like '%Kavya%', 'DB28 the raw T360 name never reaches the public recap');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- Host recap (WhatsApp text): TMOD or admin, full names
-- ---------------------------------------------------------------------
do $$
declare
  r jsonb;
begin
  perform tests.as_user(tests.rh_bala());
  r := public.member_meeting_recap(900);
  perform tests.ok(tests.rh_role(r, 'Prepared Speaker 2') ->> 'name' = 'Chitra Hiddenname'
               and tests.rh_role(r, 'Prepared Speaker 2') ->> 'display_name' is null
               and tests.rh_role(r, 'Evaluator 1') ->> 'name' = 'Nila Visitorx'
               and tests.rh_role(r, 'Prepared Speaker 1') ->> 'pathways_path' = 'Dynamic Leadership',
                   'DB28 the TMOD gets full names beside the masked ones', r::text);
  perform tests.ok(tests.rh_win(r, 'best_evaluator') ->> 'name' = 'Nila Visitorx', 'DB28 the TMOD gets the winners'' names');
  perform tests.as_owner();
end $$;

begin;
select tests.as_user(tests.rh_asha());
select tests.throws($$select public.member_meeting_recap(900)$$, 'PT403', 'DB28 a member who is not the TMOD cannot read the full recap', 'not_room_host');
rollback;
begin;
select tests.as_user(tests.admin_id());
select tests.ok(public.member_meeting_recap(903) -> 'roles' @> '[{"name": "Kavya Unlinkedx"}]', 'DB28 an admin gets any meeting''s full recap');
select tests.throws($$select public.member_meeting_recap(9999)$$, 'PT404', 'DB28 unknown meeting number', 'meeting_not_found');
rollback;
begin;
select tests.as_anon();
select tests.throws($$select public.member_meeting_recap(900)$$, '42501', 'DB28 anon cannot call the full recap');
rollback;

-- ---------------------------------------------------------------------
-- History
-- ---------------------------------------------------------------------
do $$
declare
  h jsonb;
begin
  perform tests.as_user(tests.rh_asha());
  h := public.member_my_history();
  perform tests.ok(jsonb_array_length(h -> 'roles') = 3, 'DB28 my history: site role, T360 role of a site-less date and T360 role of a t360 meeting', h::text);
  perform tests.ok(h -> 'roles' -> 0 ->> 'meeting_number' = '900' and h -> 'roles' -> 0 ->> 'speech_title' = 'My Long Road'
               and (h -> 'roles' -> 0 ->> 'pathways_level')::int = 2,
                   'DB28 newest first, with the speech details');
  perform tests.ok(h -> 'roles' @> '[{"meeting_number": 903, "role_name": "Timer", "kind": "timer"}]'
               and h -> 'roles' @> '[{"meeting_number": 880, "role_name": "Toastmaster of the Day"}]',
                   'DB28 T360 roles: the site meeting''s number, else the T360 number');
  perform tests.ok(h::text not like '%Future Talk%' and h::text not like '%Draft Talk%', 'DB28 upcoming and draft meetings are not history');
  perform tests.ok(h -> 'attendance' -> 0 ->> 'meeting_number' = '900', 'DB28 meetings attended, newest first', h -> 'attendance' #>> '{}');
  perform tests.ok(h -> 'wins' -> 0 @> '{"category": "best_speaker", "meeting_number": 900}',
                   'DB28 vote wins', h -> 'wins' #>> '{}');
  perform tests.ok(h -> 'awards' @> '[{"title": "Best Speaker", "meeting_number": 1}]', 'DB28 published awards', h -> 'awards' #>> '{}');
  perform tests.as_owner();

  perform tests.as_user(tests.user_id());
  perform tests.ok(public.member_my_history() is null, 'DB28 a login without a person has no history');
  perform tests.as_owner();

  perform tests.as_user(tests.admin_id());
  h := public.admin_member_history(tests.rp(3));
  perform tests.ok(jsonb_array_length(h -> 'roles') = 1 and h -> 'roles' -> 0 ->> 'speech_title' = 'Quiet Voices'
               and jsonb_array_length(h -> 'wins') = 1,
                   'DB28 an admin reads any person''s history', h::text);
  h := public.admin_member_history(tests.rp(2));
  perform tests.ok(jsonb_array_length(h -> 'awards') = 0, 'DB28 unpublished awards are left out');
  perform tests.as_owner();
end $$;

begin;
select tests.as_user(tests.admin_id());
select tests.throws($$select public.admin_member_history('10000000-0000-4000-8000-000000000999')$$, 'PT404', 'DB28 unknown person', 'person_not_found');
rollback;
begin;
select tests.as_user(tests.rh_asha());
select tests.throws($$select public.admin_member_history('10000000-0000-4000-8000-000000000003')$$, '42501', 'DB28 a member cannot read another member''s history');
rollback;
begin;
select tests.as_anon();
select tests.throws($$select public.member_my_history()$$, '42501', 'DB28 anon has no history door');
select tests.throws($$select public.admin_member_history('10000000-0000-4000-8000-000000000003')$$, '42501', 'DB28 anon cannot read history');
rollback;
