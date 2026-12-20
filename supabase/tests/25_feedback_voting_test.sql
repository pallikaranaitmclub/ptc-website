-- DB26 Meeting feedback and voting (20261221090000_feedback_voting.sql).
-- One room code per meeting (public.meeting_rooms, made by a trigger).
-- The Toastmaster of the Day (TMOD) or an admin runs the vote: candidates
-- (public.vote_candidates), open and close, results as counts only, and
-- winners (public.vote_winners). Everyone in the room votes: members by
-- their person, guests by a ballot token through gate-secret doors. Ballots
-- and votes live in schema private, so no door and no API role can tell who
-- voted for whom. Feedback slips go to speakers who are people; a speaker
-- reads their own. Anyone rates the meeting once. Invented people only.

-- ---------------------------------------------------------------------
-- Setup. People from fixtures.sql: p1 Asha, p2 Bala, p3 Chitra, p4 Dev,
-- p5 Ezhil. Logins: fv_tmod = Bala (TMOD of #700), fv_asha = Asha,
-- fv_ezhil = Ezhil (TMOD of the T360 meeting #705). tests.user_id() has
-- no people row.
-- Meetings (times relative to now):
--   #700 site, published, started 1 hour ago  (the main room)
--   #701 site, published, in 10 days          (room not open yet)
--   #702 site, published, 10 days ago         (room expired)
--   #703 site, published, started 5 hours ago (vote auto-closed)
--   #704 site, draft, started 1 hour ago      (no room)
--   #705 t360, published, 2 days ago          (T360 roles of that date)
-- ---------------------------------------------------------------------
create function tests.fv_gate() returns text language sql immutable as $$ select 'test-gate-secret-not-real' $$;
create function tests.fv_tmod() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000f201'::uuid $$;
create function tests.fv_asha() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000f202'::uuid $$;
create function tests.fv_ezhil() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000f203'::uuid $$;
create function tests.fp(n int) returns uuid language sql immutable
  as $$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.fm(n int) returns uuid language sql immutable
  as $$ select ('f7000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.fv_code(p_number int) returns text language sql stable security definer set search_path = ''
  as $$ select r.code from public.meeting_rooms r join public.meetings m on m.id = r.meeting_id where m.number = p_number $$;
-- A candidate id by meeting number, category and name.
create function tests.fc(p_number int, p_category text, p_name text) returns uuid language sql stable security definer set search_path = ''
  as $$ select c.id from public.vote_candidates c join public.meetings m on m.id = c.meeting_id
         where m.number = p_number and c.category = p_category and c.name = p_name $$;
create function tests.fname(p_id uuid) returns text language sql stable security definer set search_path = ''
  as $$ select c.name from public.vote_candidates c where c.id = p_id $$;
create function tests.fv_token(n int) returns text language sql immutable
  as $$ select 'tok' || lpad(n::text, 40, '0') $$;
create function tests.fv_room(p_number int) returns jsonb language sql stable
  as $$ select public.public_meeting_room(tests.fv_code(p_number)) $$;
-- A slip target: the website slot of a site meeting by role name, or the
-- T360 role row (meeting_roles.id) by its T360 role id.
create function tests.fslot(p_number int, p_role text) returns uuid language sql stable security definer set search_path = ''
  as $$ select s.id from public.meeting_role_slots s join public.meetings m on m.id = s.meeting_id
         where m.number = p_number and s.role_name = p_role $$;
create function tests.ft360(p_t360_role_id uuid) returns uuid language sql stable security definer set search_path = ''
  as $$ select r.id from public.meeting_roles r where r.t360_role_id = p_t360_role_id $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into private.app_secrets (name, secret_hash) values
  ('form_gate', encode(sha256(convert_to(tests.fv_gate(), 'UTF8')), 'hex'));

insert into auth.users (id, email) values
  (tests.fv_tmod(), 'bala.room@example.test'),
  (tests.fv_asha(), 'asha.room@example.test'),
  (tests.fv_ezhil(), 'ezhil.room@example.test');
update public.people set auth_user_id = tests.fv_tmod() where id = tests.fp(2);
update public.people set auth_user_id = tests.fv_asha() where id = tests.fp(1);
update public.people set auth_user_id = tests.fv_ezhil() where id = tests.fp(5);

insert into public.meetings (id, number, title, starts_at, ends_at, status, role_booking) values
  (tests.fm(700), 700, 'Meeting #700', now() - interval '1 hour', now() + interval '1 hour', 'published', 'site'),
  (tests.fm(701), 701, 'Meeting #701', now() + interval '10 days', now() + interval '10 days 2 hours', 'published', 'site'),
  (tests.fm(702), 702, 'Meeting #702', now() - interval '10 days', now() - interval '10 days' + interval '2 hours', 'published', 'site'),
  (tests.fm(703), 703, 'Meeting #703', now() - interval '5 hours', now() - interval '3 hours', 'published', 'site'),
  (tests.fm(704), 704, 'Meeting #704', now() - interval '1 hour', now() + interval '1 hour', 'draft', 'site'),
  (tests.fm(705), 705, 'Meeting #705', now() - interval '2 days', now() - interval '2 days' + interval '2 hours', 'published', 't360');

insert into public.meeting_role_slots (meeting_id, role_name, person_id, guest_name) values
  (tests.fm(700), 'Toastmaster of the Day', tests.fp(2), null),
  (tests.fm(700), 'Prepared Speaker 1', tests.fp(1), null),
  (tests.fm(700), 'Ice Breaker Speech 1', null, 'Nila Visitor'),
  (tests.fm(700), 'Evaluator 1', tests.fp(5), null),
  (tests.fm(700), 'Table Topics Speaker 1', tests.fp(3), null),
  (tests.fm(700), 'General Evaluator', tests.fp(4), null),
  (tests.fm(700), 'Timer', null, null),
  (tests.fm(703), 'Toastmaster of the Day', tests.fp(2), null),
  (tests.fm(703), 'Prepared Speaker 1', tests.fp(1), null),
  (tests.fm(703), 'Educational Speaker', tests.fp(4), null),
  (tests.fm(703), 'Timer', tests.fp(5), null),
  (tests.fm(702), 'Prepared Speaker 1', tests.fp(1), null),
  (tests.fm(701), 'Prepared Speaker 1', tests.fp(1), null);

insert into public.t360_meetings (t360_meeting_id, meeting_date) values
  ('f3600000-0000-4000-8000-000000000705', ((now() - interval '2 days') at time zone 'Asia/Kolkata')::date);
insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, t360_name, person_id) values
  ('f3610000-0000-4000-8000-000000000001', 'f3600000-0000-4000-8000-000000000705', 'Toastmaster of the Day', 'booked', 'Ezhil Sample', tests.fp(5)),
  ('f3610000-0000-4000-8000-000000000002', 'f3600000-0000-4000-8000-000000000705', 'Prepared Speaker 1', 'booked', 'Asha Testperson', tests.fp(1)),
  ('f3610000-0000-4000-8000-000000000003', 'f3600000-0000-4000-8000-000000000705', 'Evaluator 1', 'booked', 'Kavya Unlinked', null),
  ('f3610000-0000-4000-8000-000000000004', 'f3600000-0000-4000-8000-000000000705', 'Table Topics Speaker 1', 'booked', 'Bala P', tests.fp(2)),
  ('f3610000-0000-4000-8000-000000000005', 'f3600000-0000-4000-8000-000000000705', 'Timer', 'open', null, null),
  ('f3610000-0000-4000-8000-000000000006', 'f3600000-0000-4000-8000-000000000705', 'Keynote Speaker', 'booked', 'Dev T360', tests.fp(4));

-- ---------------------------------------------------------------------
-- Schema and rights
-- ---------------------------------------------------------------------
do $$
declare n bigint;
begin
  perform tests.ok((select count(*) from public.meetings m
                     where not exists (select 1 from public.meeting_rooms r where r.meeting_id = m.id)) = 0,
                   'DB26 every meeting has a room (existing ones and new ones)');
  perform tests.ok((select bool_and(code ~ '^[0-9a-f]{16}$') from public.meeting_rooms), 'DB26 room codes are 16 hex characters');
  perform tests.ok((select count(distinct code) = count(*) from public.meeting_rooms), 'DB26 room codes are all different');
  perform tests.ok((select bool_and(voting_status = 'not_open') from public.meeting_rooms r join public.meetings m on m.id = r.meeting_id
                     where m.number between 700 and 705), 'DB26 a new room starts with voting not open');
  perform tests.ok((select bool_and(c.relrowsecurity) from pg_class c
                     where c.oid in ('public.meeting_rooms'::regclass, 'public.vote_candidates'::regclass, 'public.vote_winners'::regclass,
                                     'public.feedback_slips'::regclass, 'public.meeting_ratings'::regclass,
                                     'private.vote_ballots'::regclass, 'private.votes'::regclass,
                                     'private.meeting_rating_authors'::regclass)),
                   'DB26 RLS is on for every new table');
  perform tests.ok(not has_table_privilege('anon', 'private.vote_ballots', 'select,insert,update,delete')
               and not has_table_privilege('authenticated', 'private.vote_ballots', 'select,insert,update,delete')
               and not has_table_privilege('anon', 'private.votes', 'select,insert,update,delete')
               and not has_table_privilege('authenticated', 'private.votes', 'select,insert,update,delete')
               and not has_table_privilege('authenticated', 'private.meeting_rating_authors', 'select'),
                   'DB26 no API role reaches ballots, votes or rating authors');
  perform tests.ok(not has_table_privilege('authenticated', 'public.meeting_rooms', 'insert,update,delete')
               and not has_table_privilege('authenticated', 'public.feedback_slips', 'insert,update')
               and not has_table_privilege('authenticated', 'public.meeting_ratings', 'insert,update'),
                   'DB26 rooms, slips and ratings are written only through doors');
  select count(*) into n from information_schema.columns
   where table_schema = 'public' and table_name in ('meeting_ratings', 'feedback_slips')
     and column_name in ('person_id', 'token_hash', 'ballot_id', 'ip_hash', 'writer_person_id');
  perform tests.ok(n = 0, 'DB26 slips and ratings store no writer identity, token or IP', n || ' such columns');
  perform tests.ok(exists (select 1 from pg_trigger where tgrelid = 'public.vote_winners'::regclass and tgname = 'audit_row_change')
               and exists (select 1 from pg_trigger where tgrelid = 'public.vote_candidates'::regclass and tgname = 'audit_row_change')
               and exists (select 1 from pg_trigger where tgrelid = 'public.meeting_rooms'::regclass and tgname = 'audit_row_change'),
                   'DB26 rooms, candidates and winners have the audit trigger');
  perform tests.ok(has_function_privilege('anon', 'public.public_meeting_room(text)', 'execute')
               and not has_function_privilege('anon', 'public.member_meeting_room(integer)', 'execute')
               and not has_function_privilege('anon', 'public.member_cast_vote(text, text, uuid)', 'execute')
               and not has_function_privilege('anon', 'public.member_my_feedback_slips()', 'execute'),
                   'DB26 anon reads the room by code, never a member door');
end $$;

select tests.throws($$insert into public.vote_candidates (meeting_id, category, name) values (tests.fm(700), 'best_speaker', E'Bad\u200bname')$$,
                    '23514', 'DB26 a candidate name with a hiding format character is refused');
select tests.throws($$insert into public.vote_candidates (meeting_id, category, name) values (tests.fm(700), 'best_dancer', 'Someone')$$,
                    '23514', 'DB26 only the four categories');
select tests.lives($$insert into public.meetings (id, number, title, starts_at) values (tests.fm(799), 799, 'New meeting', now() + interval '30 days')$$,
                   'DB26 a new meeting can be added');
select tests.ok(tests.fv_code(799) ~ '^[0-9a-f]{16}$', 'DB26 a new meeting gets a room code at once');

-- ---------------------------------------------------------------------
-- Who runs the room
-- ---------------------------------------------------------------------
begin;
select tests.as_anon();
select tests.throws($$select public.member_meeting_room(700)$$, '42501', 'DB26 anon cannot read a room code');
select tests.as_user(tests.user_id());
select tests.throws($$select public.member_meeting_room(700)$$, 'PT403', 'DB26 an unlinked login is not the host', 'not_room_host');
select tests.as_user(tests.fv_asha());
select tests.throws($$select public.member_meeting_room(700)$$, 'PT403', 'DB26 a speaker is not the host', 'not_room_host');
select tests.as_user(tests.fv_ezhil());
select tests.throws($$select public.member_meeting_room(700)$$, 'PT403', 'DB26 the evaluator is not the host', 'not_room_host');
select tests.ok((public.member_meeting_room(705) ->> 'room_code') = tests.fv_code(705),
                'DB26 the T360 TMOD of the same India date hosts the T360 meeting');
select tests.as_user(tests.fv_tmod());
select tests.ok((public.member_meeting_room(700) ->> 'room_code') = tests.fv_code(700)
            and (public.member_meeting_room(700) ->> 'voting_status') = 'not_open'
            and (public.member_meeting_room(700) ->> 'meeting_number')::int = 700,
                'DB26 the site TMOD reads the room code');
select tests.throws($$select public.member_meeting_room(705)$$, 'PT403', 'DB26 the site TMOD does not host another meeting', 'not_room_host');
select tests.throws($$select public.member_meeting_room(98765)$$, 'PT404', 'DB26 an unknown meeting', 'meeting_not_found');
select tests.ok((select array_agg(meeting_number order by meeting_number) from public.member_my_rooms()) = array[700, 703],
                'DB26 member_my_rooms lists the meetings the TMOD hosts this week',
                (select array_agg(meeting_number order by meeting_number)::text from public.member_my_rooms()));
select tests.as_user(tests.admin_id());
select tests.ok((public.member_meeting_room(703) ->> 'room_code') = tests.fv_code(703), 'DB26 an admin reads any room code');
select tests.ok((select array_agg(meeting_number order by meeting_number) from public.member_my_rooms()) = array[700, 703, 705],
                'DB26 an admin lists every published meeting of the last and next 7 days',
                (select array_agg(meeting_number order by meeting_number)::text from public.member_my_rooms()));
select tests.ok(tests.cnt('select * from public.meeting_rooms') > 0, 'DB26 an admin reads the rooms table');
rollback;

-- ---------------------------------------------------------------------
-- Candidates
-- ---------------------------------------------------------------------
do $$
declare n int; a bigint;
begin
  a := (select count(*) from public.audit_log where table_name = 'vote_candidates' and actor = tests.fv_tmod());
  perform tests.as_user(tests.fv_asha());
  perform tests.throws($q$select public.member_fill_candidates(700)$q$, 'PT403', 'DB26 a non-host cannot fill candidates', 'not_room_host');
  perform tests.as_user(tests.fv_tmod());
  n := public.member_fill_candidates(700);
  perform tests.ok(n = 6, 'DB26 fill adds one candidate per booked role', n::text);
  n := public.member_fill_candidates(700);
  perform tests.ok(n = 0, 'DB26 filling again adds nothing', n::text);
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.audit_log where table_name = 'vote_candidates' and actor = tests.fv_tmod()) = a + 6,
                   'DB26 each added candidate writes an audit row with the TMOD as actor');
  perform tests.ok(tests.fc(700, 'best_speaker', 'Asha Testperson') is not null
               and (select person_id from public.vote_candidates where id = tests.fc(700, 'best_speaker', 'Asha Testperson')) = tests.fp(1)
               and tests.fc(700, 'best_speaker', 'Nila Visitor') is not null
               and (select person_id from public.vote_candidates where id = tests.fc(700, 'best_speaker', 'Nila Visitor')) is null,
                   'DB26 speakers (members and guests) are Best Speaker candidates');
  perform tests.ok(tests.fc(700, 'best_evaluator', 'Ezhil Sample') is not null, 'DB26 evaluators are Best Evaluator candidates');
  perform tests.ok(tests.fc(700, 'best_table_topics', 'Chitra Hiddenname') is not null, 'DB26 Table Topics speakers are Best Table Topics candidates');
  perform tests.ok(tests.fc(700, 'best_role_player', 'Bala Placeholder') is not null
               and tests.fc(700, 'best_role_player', 'Dev Chiefguest') is not null
               and (select count(*) from public.vote_candidates where meeting_id = tests.fm(700) and category = 'best_role_player') = 2,
                   'DB26 every other booked role is a Best Role Player candidate; open roles are not');

  perform tests.as_user(tests.fv_ezhil());
  n := public.member_fill_candidates(705);
  perform tests.as_owner();
  perform tests.ok(n = 5, 'DB26 fill from the T360 roles of the same India date', n::text);
  perform tests.ok((select person_id from public.vote_candidates where id = tests.fc(705, 'best_speaker', 'Asha Testperson')) = tests.fp(1)
               and (select person_id from public.vote_candidates where id = tests.fc(705, 'best_evaluator', 'Kavya Unlinked')) is null
               and tests.fc(705, 'best_table_topics', 'Bala Placeholder') is not null
               and tests.fc(705, 'best_role_player', 'Ezhil Sample') is not null,
                   'DB26 T360 candidates use the linked person''s name, else the T360 name');
end $$;

do $$
declare v uuid;
begin
  perform tests.as_user(tests.fv_tmod());
  v := public.member_add_candidate(700, 'best_table_topics', '  Tara   Guestspeaker ', null);
  perform tests.ok(v is not null and tests.fname(v) = 'Tara Guestspeaker',
                   'DB26 the TMOD adds a Table Topics speaker on the spot (spaces cleaned)');
  perform tests.throws($q$select public.member_add_candidate(700, 'best_table_topics', 'tara guestspeaker', null)$q$, 'PT409',
                       'DB26 the same name twice in a category is refused', 'duplicate_candidate');
  perform tests.throws($q$select public.member_add_candidate(700, 'best_dancer', 'Someone', null)$q$, 'PT400',
                       'DB26 an unknown category is refused', 'invalid_input');
  perform tests.throws($q$select public.member_add_candidate(700, 'best_speaker', '   ', null)$q$, 'PT400',
                       'DB26 a blank name is refused', 'invalid_input');
  perform tests.throws($q$select public.member_add_candidate(700, 'best_speaker', repeat('x', 101), null)$q$, 'PT400',
                       'DB26 a name over 100 characters is refused', 'invalid_input');
  perform tests.throws($q$select public.member_add_candidate(700, 'best_speaker', E'Hidden\u202ename', null)$q$, 'PT400',
                       'DB26 a name with a direction character is refused', 'invalid_input');
  perform tests.throws($q$select public.member_add_candidate(700, 'best_speaker', 'Ghost', '10000000-0000-4000-8000-999999999999')$q$, 'PT400',
                       'DB26 an unknown person is refused', 'invalid_input');
  v := public.member_add_candidate(700, 'best_speaker', 'Typo Nmae', null);
  perform public.member_rename_candidate(v, 'Typo Name');
  perform tests.ok(tests.fname(v) = 'Typo Name', 'DB26 the TMOD renames a candidate');
  perform tests.throws(format('select public.member_rename_candidate(%L, %L)', v, 'Nila Visitor'), 'PT409',
                       'DB26 renaming to a name already in the category is refused', 'duplicate_candidate');
  perform public.member_remove_candidate(v);
  perform tests.ok(tests.fname(v) is null, 'DB26 the TMOD removes a candidate');
  perform tests.throws($q$select public.member_remove_candidate('f7700000-0000-4000-8000-999999999999')$q$, 'PT404',
                       'DB26 removing an unknown candidate', 'candidate_not_found');
  perform tests.as_user(tests.fv_asha());
  perform tests.throws(format('select public.member_rename_candidate(%L, %L)', tests.fc(700, 'best_speaker', 'Nila Visitor'), 'X'), 'PT403',
                       'DB26 a non-host cannot rename', 'not_room_host');
  perform tests.throws($q$select public.member_add_candidate(700, 'best_speaker', 'Sneaky', null)$q$, 'PT403',
                       'DB26 a non-host cannot add', 'not_room_host');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- The room door
-- ---------------------------------------------------------------------
do $$
declare r jsonb;
begin
  perform tests.as_anon();
  r := tests.fv_room(700);
  perform tests.ok((r ->> 'meeting_number')::int = 700 and r ->> 'title' = 'Meeting #700'
               and (r ->> 'window_open')::boolean and r ->> 'voting_status' = 'not_open'
               and not (r ->> 'members_only')::boolean,
                   'DB26 anyone with the code reads the room', r::text);
  perform tests.ok(jsonb_array_length(r -> 'candidates') = 0, 'DB26 no candidates are shown while voting is not open');
  perform tests.ok(jsonb_array_length(r -> 'slip_targets') = 1
               and r -> 'slip_targets' -> 0 ->> 'full_name' = 'Asha Testperson'
               and (r -> 'slip_targets' -> 0 ->> 'target_id')::uuid = tests.fslot(700, 'Prepared Speaker 1')
               and not (r -> 'slip_targets' -> 0) ? 'person_id'
               and not (r -> 'slip_targets' -> 0) ? 'candidate_id',
                   'DB26 slip targets are the speech roles held by members with a login (not the guest speaker), by slot, with no person id',
                   (r -> 'slip_targets')::text);
  r := tests.fv_room(703);
  perform tests.ok(jsonb_array_length(r -> 'slip_targets') = 1
               and (r -> 'slip_targets' -> 0 ->> 'target_id')::uuid = tests.fslot(703, 'Prepared Speaker 1')
               and jsonb_array_length(r -> 'candidates') = 0
               and tests.fc(703, 'best_speaker', 'Asha Testperson') is null,
                   'DB26 slip targets come from the roles, not the ballot (no candidates), and skip a speaker with no login and a non-speech role',
                   (r -> 'slip_targets')::text);
  r := tests.fv_room(705);
  perform tests.ok(jsonb_array_length(r -> 'slip_targets') = 1
               and r -> 'slip_targets' -> 0 ->> 'full_name' = 'Asha Testperson'
               and (r -> 'slip_targets' -> 0 ->> 'target_id')::uuid = tests.ft360('f3610000-0000-4000-8000-000000000002'),
                   'DB26 a T360 meeting''s slip targets are its booked T360 speech roles linked to a member with a login',
                   (r -> 'slip_targets')::text);
  r := tests.fv_room(700);
  perform tests.ok(r ->> 'india_date' = ((now() - interval '1 hour') at time zone 'Asia/Kolkata')::date::text,
                   'DB26 the room gives the India date');
  perform tests.ok(public.public_meeting_room('0000000000000000') is null
               and public.public_meeting_room('not a code') is null
               and public.public_meeting_room(null) is null,
                   'DB26 an unknown or malformed code gives null');
  perform tests.ok(tests.fv_room(702) is null, 'DB26 a code more than 7 days after the meeting gives null (like unknown)');
  perform tests.ok(tests.fv_room(704) is null, 'DB26 the code of a draft meeting gives null');
  r := tests.fv_room(701);
  perform tests.ok(r is not null and not (r ->> 'window_open')::boolean and jsonb_array_length(r -> 'slip_targets') = 0,
                   'DB26 before the meeting''s India date the room is shown closed', r::text);
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- Opening and closing the vote
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.as_user(tests.fv_asha());
  perform tests.throws($q$select public.member_cast_vote(tests.fv_code(700), 'best_speaker', tests.fc(700, 'best_speaker', 'Nila Visitor'))$q$,
                       'PT409', 'DB26 no vote before voting opens', 'voting_not_open');
  perform tests.throws($q$select public.member_set_voting(700, 'open')$q$, 'PT403', 'DB26 a non-host cannot open the vote', 'not_room_host');
  perform tests.as_user(tests.admin_id());
  perform tests.throws($q$select public.member_set_voting(701, 'open')$q$, 'PT409', 'DB26 no vote before the meeting''s India date', 'too_early');
  perform tests.throws($q$select public.member_set_voting(703, 'open')$q$, 'PT409', 'DB26 no vote 4 hours after the start', 'voting_auto_closed');
  perform tests.throws($q$select public.member_set_voting(700, 'closed')$q$, 'PT409', 'DB26 a vote that never opened cannot close', 'voting_not_open');
  perform tests.throws($q$select public.member_set_voting(700, 'not_open')$q$, 'PT400', 'DB26 only open or closed', 'invalid_input');
  perform tests.as_user(tests.fv_tmod());
  perform tests.ok(public.member_set_voting(700, 'open') = 'open', 'DB26 the TMOD opens the vote');
  perform tests.ok(public.member_set_voting(700, 'open') = 'open', 'DB26 opening again changes nothing');
  perform tests.ok((public.member_meeting_room(700) ->> 'auto_close_at')::timestamptz = (public.member_meeting_room(700) ->> 'starts_at')::timestamptz + interval '4 hours',
                   'DB26 the host sees when the vote closes by itself', public.member_meeting_room(700) ->> 'auto_close_at');
  perform tests.throws($q$select public.member_add_candidate(700, 'best_speaker', 'Late Comer', null)$q$, 'PT409',
                       'DB26 no new candidate once voting opened', 'voting_started');
  perform tests.throws(format('select public.member_rename_candidate(%L, %L)', tests.fc(700, 'best_speaker', 'Nila Visitor'), 'Nila V'), 'PT409',
                       'DB26 no rename once voting opened', 'voting_started');
  perform tests.throws(format('select public.member_remove_candidate(%L)', tests.fc(700, 'best_speaker', 'Nila Visitor')), 'PT409',
                       'DB26 no removal once voting opened', 'voting_started');
  perform tests.throws($q$select public.member_fill_candidates(700)$q$, 'PT409', 'DB26 no fill once voting opened', 'voting_started');
  perform tests.as_owner();
  perform tests.ok((select voting_close_at from public.meeting_rooms where meeting_id = tests.fm(700))
                   = (select starts_at + interval '4 hours' from public.meetings where id = tests.fm(700)),
                   'DB26 opening stores the automatic close time (the start plus 4 hours, as it is then)');
  perform tests.ok(exists (select 1 from public.audit_log l join public.meeting_rooms r on r.id::text = l.row_id
                            where l.table_name = 'meeting_rooms' and r.meeting_id = tests.fm(700)
                              and l.actor = tests.fv_tmod() and 'voting_status' = any (l.changed_columns)),
                   'DB26 opening the vote is audited with the TMOD as actor');
end $$;

do $$
declare r jsonb;
begin
  perform tests.as_anon();
  r := tests.fv_room(700);
  perform tests.ok(r ->> 'voting_status' = 'open' and jsonb_array_length(r -> 'candidates') = 7,
                   'DB26 while open the room lists every candidate', r::text);
  perform tests.ok(not exists (select 1 from jsonb_array_elements(r -> 'candidates') c where c ? 'person_id')
               and (select bool_and(c ?& array['candidate_id', 'category', 'name']) from jsonb_array_elements(r -> 'candidates') c),
                   'DB26 candidates show id, category and name only');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- Voting: members by person, guests by token
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.as_user(tests.fv_asha());
  perform public.member_cast_vote(tests.fv_code(700), 'best_speaker', tests.fc(700, 'best_speaker', 'Asha Testperson'));
  perform public.member_cast_vote(tests.fv_code(700), 'best_speaker', tests.fc(700, 'best_speaker', 'Nila Visitor'));
  perform public.member_cast_vote(tests.fv_code(700), 'best_evaluator', tests.fc(700, 'best_evaluator', 'Ezhil Sample'));
  perform tests.ok(tests.cnt('select * from public.member_my_votes(tests.fv_code(700))') = 2
               and (select candidate_id from public.member_my_votes(tests.fv_code(700)) where category = 'best_speaker')
                   = tests.fc(700, 'best_speaker', 'Nila Visitor'),
                   'DB26 a member votes once per category; a new choice replaces the old one');
  perform tests.throws($q$select public.member_cast_vote(tests.fv_code(700), 'best_speaker', tests.fc(700, 'best_evaluator', 'Ezhil Sample'))$q$,
                       'PT400', 'DB26 a candidate of another category is refused', 'invalid_input');
  perform tests.throws($q$select public.member_cast_vote(tests.fv_code(700), 'best_speaker', tests.fc(705, 'best_speaker', 'Asha Testperson'))$q$,
                       'PT400', 'DB26 a candidate of another meeting is refused', 'invalid_input');
  perform tests.throws($q$select public.member_cast_vote('0000000000000000', 'best_speaker', tests.fc(700, 'best_speaker', 'Asha Testperson'))$q$,
                       'PT404', 'DB26 an unknown room', 'room_not_found');
  perform tests.as_user(tests.user_id());
  perform tests.throws($q$select public.member_cast_vote(tests.fv_code(700), 'best_speaker', tests.fc(700, 'best_speaker', 'Asha Testperson'))$q$,
                       'PT404', 'DB26 an unlinked login votes as a guest, not as a member', 'no_linked_person');
  perform tests.as_anon();
  perform tests.throws($q$select public.room_cast_vote('wrong', 'ip-a', tests.fv_code(700), tests.fv_token(1), 'best_speaker', tests.fc(700, 'best_speaker', 'Asha Testperson'))$q$,
                       'PT403', 'DB26 the guest vote door needs the gate secret', 'gate_rejected');
  perform tests.throws($q$select public.room_cast_vote(tests.fv_gate(), 'ip-a', tests.fv_code(700), 'short', 'best_speaker', tests.fc(700, 'best_speaker', 'Asha Testperson'))$q$,
                       'PT400', 'DB26 a malformed ballot token is refused', 'invalid_input');
  perform public.room_cast_vote(tests.fv_gate(), 'ip-a', tests.fv_code(700), tests.fv_token(1), 'best_speaker', tests.fc(700, 'best_speaker', 'Nila Visitor'));
  perform public.room_cast_vote(tests.fv_gate(), 'ip-a', tests.fv_code(700), tests.fv_token(1), 'best_table_topics', tests.fc(700, 'best_table_topics', 'Tara Guestspeaker'));
  perform public.room_cast_vote(tests.fv_gate(), 'ip-a', tests.fv_code(700), tests.fv_token(2), 'best_speaker', tests.fc(700, 'best_speaker', 'Asha Testperson'));
  perform tests.ok(tests.cnt($q$select * from public.room_my_votes(tests.fv_gate(), tests.fv_code(700), tests.fv_token(1))$q$) = 2,
                   'DB26 a guest reads back their own choices by token');
  perform tests.as_owner();
  perform tests.ok((select count(*) from private.vote_ballots where meeting_id = tests.fm(700)) = 3,
                   'DB26 one ballot per member and per token');
  perform tests.ok((select bool_and(token_hash ~ '^[0-9a-f]{64}$') from private.vote_ballots where person_id is null)
               and not exists (select 1 from private.vote_ballots where token_hash = tests.fv_token(1)),
                   'DB26 only the sha256 hash of a ballot token is stored');
end $$;

-- Rate limit: 60 new ballots an hour per ip_hash; votes on an existing ballot are not limited.
do $$
declare i int;
begin
  perform tests.as_anon();
  for i in 100..159 loop
    perform public.room_cast_vote(tests.fv_gate(), 'ip-crowd', tests.fv_code(700), tests.fv_token(i), 'best_role_player', tests.fc(700, 'best_role_player', 'Dev Chiefguest'));
  end loop;
  perform tests.throws($q$select public.room_cast_vote(tests.fv_gate(), 'ip-crowd', tests.fv_code(700), tests.fv_token(160), 'best_role_player', tests.fc(700, 'best_role_player', 'Dev Chiefguest'))$q$,
                       'PT429', 'DB26 the 61st new ballot from one network in an hour is refused', 'rate_limited');
  perform tests.lives($q$select public.room_cast_vote(tests.fv_gate(), 'ip-crowd', tests.fv_code(700), tests.fv_token(100), 'best_role_player', tests.fc(700, 'best_role_player', 'Bala Placeholder'))$q$,
                      'DB26 a guest with a ballot can still change their vote');
  perform tests.as_owner();
end $$;

-- Members only: a site setting turns guest voting off without a schema change.
begin;
insert into public.site_settings (key, value, is_public) values ('vote.members_only', 'true', false);
select tests.as_anon();
select tests.throws($$select public.room_cast_vote(tests.fv_gate(), 'ip-b', tests.fv_code(700), tests.fv_token(3), 'best_speaker', tests.fc(700, 'best_speaker', 'Asha Testperson'))$$,
                    'PT403', 'DB26 with vote.members_only on, guests cannot vote', 'members_only');
select tests.ok((tests.fv_room(700) ->> 'members_only')::boolean, 'DB26 the room says voting is for members only');
select tests.as_user(tests.fv_ezhil());
select tests.lives($$select public.member_cast_vote(tests.fv_code(700), 'best_speaker', tests.fc(700, 'best_speaker', 'Asha Testperson'))$$,
                   'DB26 members still vote with vote.members_only on');
rollback;

-- ---------------------------------------------------------------------
-- Results: counts only, for the host and admins
-- ---------------------------------------------------------------------
do $$
declare v bigint;
begin
  perform tests.as_user(tests.fv_asha());
  perform tests.throws($q$select * from public.member_vote_results(700)$q$, 'PT403', 'DB26 a voter cannot see results', 'not_room_host');
  perform tests.as_user(tests.fv_tmod());
  perform tests.ok((select votes from public.member_vote_results(700) where candidate_id = tests.fc(700, 'best_speaker', 'Nila Visitor')) = 2
               and (select votes from public.member_vote_results(700) where candidate_id = tests.fc(700, 'best_speaker', 'Asha Testperson')) = 1
               and (select votes from public.member_vote_results(700) where candidate_id = tests.fc(700, 'best_role_player', 'Dev Chiefguest')) = 59
               and (select votes from public.member_vote_results(700) where candidate_id = tests.fc(700, 'best_role_player', 'Bala Placeholder')) = 1,
                   'DB26 the TMOD sees the counts while voting is open');
  perform tests.ok((select votes from public.member_vote_results(700) where candidate_id = tests.fc(700, 'best_table_topics', 'Chitra Hiddenname')) = 0,
                   'DB26 a candidate with no votes shows 0');
  perform tests.as_user(tests.admin_id());
  perform tests.ok(tests.cnt('select * from public.member_vote_results(700)') = 7, 'DB26 an admin sees the results');
  perform tests.throws($q$select count(*) from private.votes$q$, '42501', 'DB26 an admin cannot read the votes table');
  perform tests.throws($q$select count(*) from private.vote_ballots$q$, '42501', 'DB26 an admin cannot read the ballots table');
  perform tests.as_owner();
  -- No door in public returns a ballot, a token or a voter.
  select count(*) into v
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public'
     and (pg_get_function_result(p.oid) ~* '(ballot|token_hash|voter)'
          or pg_get_function_arguments(p.oid) ~* 'p_ballot_id');
  perform tests.ok(v = 0, 'DB26 no door returns a ballot, token or voter', v || ' functions');
end $$;

-- ---------------------------------------------------------------------
-- Closing, reopening, winners
-- ---------------------------------------------------------------------
do $$
declare a bigint;
begin
  a := (select count(*) from public.audit_log where table_name = 'vote_winners' and actor = tests.fv_tmod());
  perform tests.as_user(tests.fv_tmod());
  perform tests.throws(format('select public.member_save_winner(700, %L, %L)', 'best_speaker', tests.fc(700, 'best_speaker', 'Nila Visitor')),
                       'PT409', 'DB26 no winner while voting is open', 'voting_not_closed');
  perform tests.ok(public.member_set_voting(700, 'closed') = 'closed', 'DB26 the TMOD closes the vote');
  perform tests.as_user(tests.fv_asha());
  perform tests.throws($q$select public.member_cast_vote(tests.fv_code(700), 'best_speaker', tests.fc(700, 'best_speaker', 'Asha Testperson'))$q$,
                       'PT409', 'DB26 no vote after closing', 'voting_not_open');
  perform tests.as_anon();
  perform tests.ok(jsonb_array_length(tests.fv_room(700) -> 'candidates') = 0 and tests.fv_room(700) ->> 'voting_status' = 'closed',
                   'DB26 after closing the room shows no candidates');
  perform tests.as_user(tests.fv_tmod());
  perform tests.throws($q$select public.member_add_candidate(700, 'best_speaker', 'After Close', null)$q$, 'PT409',
                       'DB26 no new candidate after closing', 'voting_started');
  perform tests.throws($q$select public.member_set_voting(700, 'open')$q$, 'PT409',
                       'DB26 a closed vote never opens again (not_open, open, closed only)', 'voting_closed');
  perform tests.as_user(tests.admin_id());
  perform tests.throws($q$select public.member_set_voting(700, 'open')$q$, 'PT409',
                       'DB26 not even an admin opens a closed vote again', 'voting_closed');
  perform tests.as_user(tests.fv_tmod());
  perform tests.ok(public.member_set_voting(700, 'closed') = 'closed', 'DB26 closing a closed vote changes nothing');
  perform public.member_save_winner(700, 'best_speaker', tests.fc(700, 'best_speaker', 'Asha Testperson'));
  perform public.member_save_winner(700, 'best_speaker', tests.fc(700, 'best_speaker', 'Nila Visitor'));
  perform public.member_save_winner(700, 'best_evaluator', tests.fc(700, 'best_evaluator', 'Ezhil Sample'));
  perform tests.throws(format('select public.member_save_winner(700, %L, %L)', 'best_table_topics', tests.fc(700, 'best_speaker', 'Asha Testperson')),
                       'PT400', 'DB26 a winner must be a candidate of that category', 'invalid_input');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.vote_winners where meeting_id = tests.fm(700) and category = 'best_speaker') = 1
               and (select candidate_name from public.vote_winners where meeting_id = tests.fm(700) and category = 'best_speaker') = 'Nila Visitor'
               and (select person_id from public.vote_winners where meeting_id = tests.fm(700) and category = 'best_evaluator') = tests.fp(5),
                   'DB26 one winner per category; saving again replaces it (a tie broken by hand)');
  perform tests.ok((select count(*) from public.audit_log where table_name = 'vote_winners' and actor = tests.fv_tmod()) = a + 3,
                   'DB26 saving winners is audited with the TMOD as actor');
  perform tests.as_user(tests.fv_tmod());
  perform public.member_save_winner(700, 'best_evaluator', null);
  perform tests.as_owner();
  perform tests.ok(not exists (select 1 from public.vote_winners where meeting_id = tests.fm(700) and category = 'best_evaluator'),
                   'DB26 a null candidate clears the winner of the category');
  perform tests.as_user(tests.admin_id());
  update public.vote_winners set candidate_name = 'Nila V. Visitor' where meeting_id = tests.fm(700) and category = 'best_speaker';
  perform tests.as_owner();
  perform tests.ok((select candidate_name from public.vote_winners where meeting_id = tests.fm(700) and category = 'best_speaker') = 'Nila V. Visitor',
                   'DB26 an admin edits a winner later');
  perform tests.as_user(tests.fv_tmod());
  perform tests.ok((public.member_meeting_room(700) -> 'winners' -> 0 ->> 'candidate_name') = 'Nila V. Visitor'
               and jsonb_array_length(public.member_meeting_room(700) -> 'candidates') = 7,
                   'DB26 the host''s room view has the candidates and the winners');
  perform tests.as_owner();
end $$;

-- Automatic close: 4 hours after the start an open vote counts as closed.
update public.meeting_rooms set voting_status = 'open', voting_opened_at = now() - interval '4 hours',
                                voting_close_at = now() - interval '1 hour' where meeting_id = tests.fm(703);
select tests.throws($$update public.meeting_rooms set voting_close_at = null where meeting_id = tests.fm(703)$$, '23514',
                    'DB26 an open vote always has its close time');
do $$
begin
  perform tests.as_user(tests.fv_tmod());
  perform public.member_add_candidate(703, 'best_speaker', 'Should Fail', null);
  perform tests.ok(false, 'DB26 candidates are frozen in an auto-closed vote');
exception when others then
  perform tests.ok(sqlerrm = 'voting_started', 'DB26 candidates are frozen in an auto-closed vote', sqlerrm);
end $$;
do $$
begin
  perform tests.as_anon();
  perform tests.ok(tests.fv_room(703) ->> 'voting_status' = 'closed', 'DB26 4 hours after the start the vote shows closed');
  perform tests.as_user(tests.fv_asha());
  perform tests.throws($q$select public.member_cast_vote(tests.fv_code(703), 'best_speaker', null)$q$, 'PT409',
                       'DB26 no vote after the automatic close', 'voting_not_open');
  perform tests.as_user(tests.fv_tmod());
  perform tests.throws($q$select public.member_set_voting(703, 'open')$q$, 'PT409', 'DB26 no reopening after the automatic close', 'voting_auto_closed');
  perform tests.as_owner();
end $$;
-- Moving the start later does not open an auto-closed vote again: the close time was stored when it opened.
begin;
update public.meetings set starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour' where id = tests.fm(703);
select tests.as_anon();
select tests.ok(tests.fv_room(703) ->> 'voting_status' = 'closed', 'DB26 a later start time does not reopen an auto-closed vote');
select tests.as_user(tests.fv_tmod());
select tests.ok((select voting_status from public.member_my_rooms() where meeting_number = 703) = 'closed'
            and public.member_meeting_room(703) ->> 'voting_status' = 'closed'
            and (public.member_meeting_room(703) ->> 'auto_close_at')::timestamptz < now(),
                'DB26 the host screen keeps the stored close time');
select tests.as_user(tests.fv_asha());
select tests.throws($$select public.member_cast_vote(tests.fv_code(703), 'best_speaker', null)$$, 'PT409',
                    'DB26 still no vote after the start moved', 'voting_not_open');
select tests.as_owner();
rollback;

-- ---------------------------------------------------------------------
-- Feedback slips
-- ---------------------------------------------------------------------
do $$
declare v uuid; a bigint;
begin
  a := (select count(*) from public.audit_log where table_name = 'feedback_slips');
  perform tests.as_user(tests.fv_ezhil());
  v := public.member_submit_slip(tests.fv_code(700), tests.fslot(700, 'Prepared Speaker 1'),
                                 'Clear opening and good eye contact.', E'Pause more\nbefore the punchline.', '  Ezhil ');
  perform tests.ok(v is not null, 'DB26 a member writes a slip');
  perform tests.lives(format('select public.member_submit_slip(tests.fv_code(700), %L, %L, null, null)',
                             tests.fslot(700, 'Prepared Speaker 1'), 'Loved the story.'),
                      'DB26 one of the two boxes is enough, and the name is optional');
  perform tests.throws(format('select public.member_submit_slip(tests.fv_code(700), %L, %L, %L, null)',
                              tests.fslot(700, 'Prepared Speaker 1'), '  ', ''),
                       'PT400', 'DB26 a slip with both boxes blank is refused', 'invalid_input');
  perform tests.throws(format('select public.member_submit_slip(tests.fv_code(700), %L, repeat(%L, 501), null, null)',
                              tests.fslot(700, 'Prepared Speaker 1'), 'x'),
                       'PT400', 'DB26 more than 500 characters is refused', 'invalid_input');
  perform tests.throws(format('select public.member_submit_slip(tests.fv_code(700), %L, %L, null, null)',
                              tests.fslot(700, 'Prepared Speaker 1'), E'Bad\u0007bell'),
                       'PT400', 'DB26 a control character is refused', 'invalid_input');
  perform tests.throws(format('select public.member_submit_slip(tests.fv_code(700), %L, %L, null, null)',
                              tests.fslot(700, 'Ice Breaker Speech 1'), 'Nice'),
                       'PT400', 'DB26 no slip for a speaker who is not a person (a guest)', 'invalid_input');
  perform tests.throws(format('select public.member_submit_slip(tests.fv_code(700), %L, %L, null, null)',
                              tests.fslot(700, 'Evaluator 1'), 'Nice'),
                       'PT400', 'DB26 no slip for an evaluator', 'invalid_input');
  perform tests.throws(format('select public.member_submit_slip(tests.fv_code(700), %L, %L, null, null)',
                              tests.fc(700, 'best_speaker', 'Asha Testperson'), 'Nice'),
                       'PT400', 'DB26 a candidate id is not a slip target', 'invalid_input');
  perform tests.throws(format('select public.member_submit_slip(tests.fv_code(700), %L, %L, null, null)',
                              tests.fslot(703, 'Prepared Speaker 1'), 'Nice'),
                       'PT400', 'DB26 the slot of another meeting is not a slip target', 'invalid_input');
  perform tests.throws(format('select public.member_submit_slip(tests.fv_code(703), %L, %L, null, null)',
                              tests.fslot(703, 'Educational Speaker'), 'Nice'),
                       'PT400', 'DB26 no slip for a speaker with no login', 'invalid_input');
  perform tests.lives(format('select public.member_submit_slip(tests.fv_code(705), %L, %L, null, null)',
                             tests.ft360('f3610000-0000-4000-8000-000000000002'), 'Good T360 speech'),
                      'DB26 a slip to the speaker of a T360 meeting, by the T360 role');
  perform tests.throws(format('select public.member_submit_slip(tests.fv_code(702), %L, %L, null, null)',
                              tests.fslot(700, 'Prepared Speaker 1'), 'Late'),
                       'PT404', 'DB26 no slip more than 7 days after the meeting', 'room_not_found');
  perform tests.throws(format('select public.member_submit_slip(tests.fv_code(701), %L, %L, null, null)',
                              tests.fslot(700, 'Prepared Speaker 1'), 'Early'),
                       'PT409', 'DB26 no slip before the meeting''s India date', 'room_not_open');
  perform tests.as_anon();
  perform tests.throws(format('select public.room_submit_slip(%L, %L, tests.fv_code(700), %L, %L, null, null)',
                              'wrong', 'ip-s', tests.fslot(700, 'Prepared Speaker 1'), 'Hi'),
                       'PT403', 'DB26 the guest slip door needs the gate secret', 'gate_rejected');
  perform public.room_submit_slip(tests.fv_gate(), 'ip-s', tests.fv_code(700), tests.fslot(700, 'Prepared Speaker 1'),
                                  'Great energy.', null, 'Priya Guest');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.audit_log where table_name = 'feedback_slips') = a,
                   'DB26 writing a slip leaves no audit row, so a member''s slip stays anonymous');
  perform tests.ok((select speaker_person_id from public.feedback_slips where id = v) = tests.fp(1)
               and (select speaker_person_id from public.feedback_slips where went_well = 'Good T360 speech') = tests.fp(1),
                   'DB26 a slip stores the speaker''s person, resolved from the target on the server');
  perform tests.ok(not exists (select 1 from private.form_rate_limits r where r.form = 'feedback_slip'
                                  and (r.ip_hash like '%' || tests.fp(5)::text || '%' or r.ip_hash like '%' || tests.fp(1)::text || '%'))
               and (select count(*) from private.form_rate_limits r where r.form = 'feedback_slip' and r.ip_hash ~ '^member:[0-9a-f]{64}$') = 3,
                   'DB26 a member''s slip limit is keyed by a hash, never by their person id',
                   (select string_agg(ip_hash, ',') from private.form_rate_limits where form = 'feedback_slip'));
  perform tests.ok((select writer_name from public.feedback_slips where id = v) = 'Ezhil'
               and (select try_next from public.feedback_slips where id = v) = E'Pause more\nbefore the punchline.',
                   'DB26 the slip keeps line breaks and trims the name');
end $$;

do $$
declare i int;
begin
  perform tests.as_anon();
  for i in 1..29 loop
    perform public.room_submit_slip(tests.fv_gate(), 'ip-s', tests.fv_code(700), tests.fslot(700, 'Prepared Speaker 1'), 'Slip ' || i, null, null);
  end loop;
  perform tests.throws(format('select public.room_submit_slip(tests.fv_gate(), %L, tests.fv_code(700), %L, %L, null, null)',
                              'ip-s', tests.fslot(700, 'Prepared Speaker 1'), 'One too many'),
                       'PT429', 'DB26 the 31st guest slip from one network in an hour is refused', 'rate_limited');
  perform tests.as_owner();
end $$;

do $$
declare a bigint; v uuid;
begin
  perform tests.as_user(tests.fv_asha());
  -- 32 slips at meeting #700, one at #705 and the fixture slip at meeting #1, newest meeting first
  perform tests.ok(tests.cnt('select * from public.member_my_feedback_slips()') = 34
               and (select count(*) from public.member_my_feedback_slips() where meeting_number = 700) = 32
               and (select meeting_number from public.member_my_feedback_slips() limit 1) = 700
               and (select meeting_number from public.member_my_feedback_slips() offset 32 limit 1) = 705
               and (select meeting_number from public.member_my_feedback_slips() offset 33 limit 1) = 1,
                   'DB26 the speaker reads all their slips with the meeting number, newest meeting first',
                   tests.cnt('select * from public.member_my_feedback_slips()')::text);
  perform tests.ok((select count(*) from public.member_my_feedback_slips() where writer_name is null and meeting_number = 700) = 30,
                   'DB26 a slip with no name is anonymous');
  perform tests.ok(not exists (select 1 from information_schema.routines r
                                join information_schema.parameters p on p.specific_name = r.specific_name
                               where r.routine_schema = 'public' and r.routine_name = 'member_my_feedback_slips'
                                 and p.parameter_mode = 'OUT' and p.parameter_name ~ '^(person_id|speaker_person_id|writer_id|ip_hash|token_hash)$'),
                   'DB26 the speaker''s list has no writer identity');
  perform tests.as_user(tests.fv_tmod());
  perform tests.ok(tests.cnt('select * from public.member_my_feedback_slips()') = 0, 'DB26 nobody else reads a speaker''s slips');
  perform tests.ok(tests.cnt('select * from public.feedback_slips') = 0, 'DB26 a member cannot select the slips table');
  perform tests.as_user(tests.admin_id());
  perform tests.ok(tests.cnt('select * from public.feedback_slips') >= 32, 'DB26 an admin reads the slips');
  a := (select count(*) from public.audit_log where table_name = 'feedback_slips');
  select id into v from public.feedback_slips where went_well = 'Slip 1';
  delete from public.feedback_slips where id = v;
  perform tests.ok(not exists (select 1 from public.feedback_slips where id = v)
               and (select count(*) from public.audit_log where table_name = 'feedback_slips' and action = 'delete'
                       and row_id = v::text and actor = tests.admin_id()) = 1,
                   'DB26 an admin deletes a slip (moderation) and it is audited');
  perform tests.throws($q$update public.feedback_slips set went_well = 'edited'$q$, '42501', 'DB26 an admin cannot edit a slip');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- Rate the meeting
-- ---------------------------------------------------------------------
do $$
declare v uuid; w uuid; a bigint;
begin
  a := (select count(*) from public.audit_log where table_name = 'meeting_ratings');
  perform tests.as_user(tests.fv_asha());
  v := public.member_rate_meeting(tests.fv_code(700), 5, 'The theme', null, null, null);
  w := public.member_rate_meeting(tests.fv_code(700), 4, 'The theme', 'Start on time', null, 'Asha');
  perform tests.ok(v = w, 'DB26 a member rating again updates their one rating');
  perform tests.throws($q$select public.member_rate_meeting(tests.fv_code(700), 0, null, null, null, null)$q$, 'PT400', 'DB26 stars below 1 are refused', 'invalid_input');
  perform tests.throws($q$select public.member_rate_meeting(tests.fv_code(700), 6, null, null, null, null)$q$, 'PT400', 'DB26 stars above 5 are refused', 'invalid_input');
  perform tests.throws($q$select public.member_rate_meeting(tests.fv_code(700), null, null, null, null, null)$q$, 'PT400', 'DB26 stars are required', 'invalid_input');
  perform tests.throws($q$select public.member_rate_meeting(tests.fv_code(700), 3, null, null, 'perhaps', null)$q$, 'PT400', 'DB26 come again is yes, maybe or no', 'invalid_input');
  perform tests.throws($q$select public.member_rate_meeting(tests.fv_code(700), 3, repeat('x', 1001), null, null, null)$q$, 'PT400', 'DB26 over 1000 characters is refused', 'invalid_input');
  perform tests.throws($q$select public.member_rate_meeting(tests.fv_code(702), 3, null, null, null, null)$q$, 'PT404', 'DB26 no rating after the 7 days', 'room_not_found');
  perform tests.as_anon();
  perform public.room_rate_meeting(tests.fv_gate(), 'ip-r', tests.fv_code(700), tests.fv_token(1), 2, null, 'More time for table topics', 'maybe', null);
  perform public.room_rate_meeting(tests.fv_gate(), 'ip-r', tests.fv_code(700), tests.fv_token(1), 3, null, 'More time for table topics', 'yes', 'Priya Guest');
  perform public.room_rate_meeting(tests.fv_gate(), 'ip-r', tests.fv_code(700), tests.fv_token(2), 5, 'Warm welcome', null, 'yes', null);
  perform tests.throws($q$select public.room_rate_meeting('wrong', 'ip-r', tests.fv_code(700), tests.fv_token(2), 5, null, null, null, null)$q$,
                       'PT403', 'DB26 the guest rating door needs the gate secret', 'gate_rejected');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.meeting_ratings r where r.meeting_id = tests.fm(700)) = 3,
                   'DB26 one rating per member and per ballot token');
  perform tests.ok((select is_member from public.meeting_ratings where id = v)
               and (select stars from public.meeting_ratings where id = v) = 4
               and (select count(*) from public.meeting_ratings where meeting_id = tests.fm(700) and not is_member) = 2,
                   'DB26 is_member is true only for a signed-in member');
  perform tests.ok((select count(*) from public.audit_log where table_name = 'meeting_ratings') = a,
                   'DB26 writing a rating leaves no audit row (it stays anonymous)');
  perform tests.as_user(tests.user_id());
  perform tests.ok(tests.cnt('select * from public.meeting_ratings') = 0, 'DB26 a non-admin cannot read ratings');
  perform tests.throws($q$select * from public.admin_meeting_rating_summary()$q$, '42501', 'DB26 a non-admin cannot read the rating summary');
  perform tests.as_user(tests.admin_id());
  perform tests.ok((select ratings from public.admin_meeting_rating_summary() where meeting_number = 700) = 3
               and (select average_stars from public.admin_meeting_rating_summary() where meeting_number = 700) = 4.00
               and (select member_ratings from public.admin_meeting_rating_summary() where meeting_number = 700) = 1
               and (select guest_ratings from public.admin_meeting_rating_summary() where meeting_number = 700) = 2,
                   'DB26 admins see the average and count per meeting');
  perform tests.ok(tests.cnt('select * from public.meeting_ratings') >= 3, 'DB26 an admin reads every rating');
  perform tests.as_owner();
end $$;

do $$
declare i int;
begin
  perform tests.as_anon();
  for i in 1..27 loop
    perform public.room_rate_meeting(tests.fv_gate(), 'ip-r', tests.fv_code(700), tests.fv_token(300 + i), 4, null, null, null, null);
  end loop;
  perform tests.throws($q$select public.room_rate_meeting(tests.fv_gate(), 'ip-r', tests.fv_code(700), tests.fv_token(399), 4, null, null, null, null)$q$,
                       'PT429', 'DB26 the 31st guest rating from one network in an hour is refused', 'rate_limited');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- The guest thank-you email links to the room of the meeting they came to.
-- ---------------------------------------------------------------------
begin;
insert into private.app_secrets (name, secret_hash) values
  ('weekly_job', encode(sha256(convert_to('test-weekly-secret-not-real', 'UTF8')), 'hex'))
on conflict (name) do update set secret_hash = excluded.secret_hash;
insert into public.guest_registrations (id, full_name, phone, email, visit_date, consent_at, email_opt_in_at, stage, came_on) values
  ('f7900000-0000-4000-8000-000000000001', 'Came Guest', '+91 90000 00701', 'came@example.test',
   ((now() - interval '2 days') at time zone 'Asia/Kolkata')::date, now(), now(), 'came', ((now() - interval '2 days') at time zone 'Asia/Kolkata')::date),
  ('f7900000-0000-4000-8000-000000000002', 'Nomeeting Guest', '+91 90000 00702', 'nomeeting@example.test',
   (now() at time zone 'Asia/Kolkata')::date - 6, now(), now(), 'came', (now() at time zone 'Asia/Kolkata')::date - 6),
  ('f7900000-0000-4000-8000-000000000003', 'Registered Guest', '+91 90000 00703', 'registered@example.test',
   (now() at time zone 'Asia/Kolkata')::date + 3, now(), now(), 'registered', null);
do $$
declare st jsonb; c text;
begin
  perform tests.as_anon();
  st := public.guest_job_state('test-weekly-secret-not-real');
  perform tests.as_owner();
  c := (select x ->> 'room_code' from jsonb_array_elements(st -> 'registrations') x where x ->> 'id' = 'f7900000-0000-4000-8000-000000000001');
  perform tests.ok(c = tests.fv_code(705), 'DB26 guest_job_state gives the room code of the meeting the guest came to', coalesce(c, 'null'));
  perform tests.ok((select bool_and(x ? 'room_code' and x -> 'room_code' = 'null'::jsonb) from jsonb_array_elements(st -> 'registrations') x
                     where x ->> 'id' in ('f7900000-0000-4000-8000-000000000002', 'f7900000-0000-4000-8000-000000000003')),
                   'DB26 no room code when no meeting was on that day or the guest has not come', (st -> 'registrations')::text);
  -- A second published meeting on the same India date: which one they came to is unclear, so no link.
  insert into public.meetings (id, number, title, starts_at, status) values
    (tests.fm(798), 798, 'Same day', now() - interval '2 days' + interval '1 minute', 'published');
  perform tests.as_anon();
  st := public.guest_job_state('test-weekly-secret-not-real');
  perform tests.as_owner();
  perform tests.ok((select x -> 'room_code' from jsonb_array_elements(st -> 'registrations') x
                     where x ->> 'id' = 'f7900000-0000-4000-8000-000000000001') = 'null'::jsonb,
                   'DB26 no room code when two published meetings share that India date');
end $$;
rollback;

-- ---------------------------------------------------------------------
-- Deleting a meeting takes its room, candidates, ballots and votes along.
-- ---------------------------------------------------------------------
begin;
delete from public.meetings where id = tests.fm(700);
select tests.ok(not exists (select 1 from public.meeting_rooms where meeting_id = tests.fm(700))
            and not exists (select 1 from public.vote_candidates where meeting_id = tests.fm(700))
            and not exists (select 1 from private.vote_ballots where meeting_id = tests.fm(700))
            and not exists (select 1 from public.feedback_slips where meeting_id = tests.fm(700)),
                'DB26 a deleted meeting takes its room, candidates, ballots and slips with it');
rollback;

-- ---------------------------------------------------------------------
-- Retention
-- ---------------------------------------------------------------------
begin;
insert into public.meetings (id, number, title, starts_at, ends_at, status) values
  (tests.fm(790), 790, 'Old meeting', now() - interval '3 months 2 days', now() - interval '3 months 2 days', 'published'),
  (tests.fm(791), 791, 'Older meeting', now() - interval '13 months', now() - interval '13 months', 'published');
insert into public.vote_candidates (id, meeting_id, category, name) values
  ('f7700000-0000-4000-8000-000000000790', tests.fm(790), 'best_speaker', 'Old Candidate');
insert into private.vote_ballots (id, meeting_id, token_hash) values
  ('f7800000-0000-4000-8000-000000000790', tests.fm(790), repeat('a', 64));
insert into private.votes (ballot_id, meeting_id, category, candidate_id) values
  ('f7800000-0000-4000-8000-000000000790', tests.fm(790), 'best_speaker', 'f7700000-0000-4000-8000-000000000790');
insert into public.vote_winners (meeting_id, category, candidate_name) values (tests.fm(790), 'best_speaker', 'Old Candidate');
insert into public.feedback_slips (meeting_id, speaker_person_id, went_well, created_at) values
  (tests.fm(791), tests.fp(1), 'Old slip', now() - interval '12 months 1 day'),
  (tests.fm(791), tests.fp(1), 'Recent slip', now() - interval '11 months 29 days');
insert into public.meeting_ratings (meeting_id, stars, enjoyed, created_at) values
  (tests.fm(791), 3, 'Old rating', now() - interval '12 months 1 day'),
  (tests.fm(791), 4, 'Recent rating', now() - interval '11 months 29 days');
do $$
declare r jsonb;
begin
  r := private.run_retention();
  perform tests.ok(not exists (select 1 from public.feedback_slips where went_well = 'Old slip')
               and exists (select 1 from public.feedback_slips where went_well = 'Recent slip'),
                   'DB26 slips are deleted 12 months after they were written');
  perform tests.ok(not exists (select 1 from public.meeting_ratings where enjoyed = 'Old rating')
               and exists (select 1 from public.meeting_ratings where enjoyed = 'Recent rating'),
                   'DB26 ratings are deleted 12 months after they were written');
  perform tests.ok(not exists (select 1 from private.vote_ballots where meeting_id = tests.fm(790))
               and not exists (select 1 from private.votes where meeting_id = tests.fm(790))
               and not exists (select 1 from public.vote_candidates where meeting_id = tests.fm(790))
               and exists (select 1 from private.vote_ballots where meeting_id = tests.fm(700))
               and exists (select 1 from public.vote_candidates where meeting_id = tests.fm(700)),
                   'DB26 ballots, votes and candidates go 3 months after the meeting');
  perform tests.ok(exists (select 1 from public.vote_winners where meeting_id = tests.fm(790)),
                   'DB26 winners are kept (the club''s record)');
  perform tests.ok(r ?& array['feedback_slips', 'meeting_ratings', 'vote_ballots', 'vote_candidates', 'guest_email_runs'],
                   'DB26 the retention job reports them', r::text);
end $$;
rollback;
