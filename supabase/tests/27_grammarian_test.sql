-- DB28 The Grammarian's screen (20261223090000_grammarian.sql).
-- The word of the day (public.grammarian_words), the Grammarian's notes per
-- speaker (public.grammarian_entries), who may use the screen, a member's
-- own notes, the Grammarian on My profile's tool links, the public word door
-- and retention. Invented people only.

-- ---------------------------------------------------------------------
-- Setup. People from fixtures.sql: p1 Asha, p2 Bala, p3 Chitra, p5 Ezhil.
-- Logins: gm_gram = Chitra (Grammarian of #900, #902 and the T360 #905),
-- gm_tmod = Bala (TMOD of #900), gm_asha = Asha (Prepared Speaker of #900),
-- gm_other = Ezhil (no role). Meetings (India dates relative to today):
--   #900 site, published, today          (word booked on the slot)
--   #902 site, published, 9 days ago     (screen closed for role holders)
--   #903 site, draft, today              (not public)
--   #905 t360, published, 3 days ago     (T360 Grammarian)
--   #906 site, published, 25 months ago  (retention)
-- ---------------------------------------------------------------------
create function tests.gm_gram() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e301'::uuid $$;
create function tests.gm_tmod() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e302'::uuid $$;
create function tests.gm_asha() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e303'::uuid $$;
create function tests.gm_other() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e304'::uuid $$;
create function tests.gp(n int) returns uuid language sql immutable
  as $$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.gmm(n int) returns uuid language sql immutable
  as $$ select ('d9000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.gm_at(p_days int) returns timestamptz language sql stable
  as $$ select (((now() at time zone 'Asia/Kolkata')::date + p_days) + time '10:00') at time zone 'Asia/Kolkata' $$;
create function tests.gm_row(p_number int, p_name text) returns jsonb language sql stable
  as $$ select r from jsonb_array_elements(public.member_grammarian_sheet(p_number) -> 'rows') r where r ->> 'name' = p_name $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into auth.users (id, email) values
  (tests.gm_gram(), 'chitra.gram@example.test'),
  (tests.gm_tmod(), 'bala.gram@example.test'),
  (tests.gm_asha(), 'asha.gram@example.test'),
  (tests.gm_other(), 'ezhil.gram@example.test');
update public.people set auth_user_id = tests.gm_gram() where id = tests.gp(3);
update public.people set auth_user_id = tests.gm_tmod() where id = tests.gp(2);
update public.people set auth_user_id = tests.gm_asha() where id = tests.gp(1);
update public.people set auth_user_id = tests.gm_other() where id = tests.gp(5);

insert into public.meetings (id, number, title, starts_at, ends_at, status, role_booking) values
  (tests.gmm(900), 900, 'Meeting #900', tests.gm_at(0), tests.gm_at(0) + interval '2 hours', 'published', 'site'),
  (tests.gmm(902), 902, 'Meeting #902', tests.gm_at(-9), tests.gm_at(-9) + interval '2 hours', 'published', 'site'),
  (tests.gmm(903), 903, 'Meeting #903', tests.gm_at(0) + interval '3 hours', tests.gm_at(0) + interval '5 hours', 'draft', 'site'),
  (tests.gmm(905), 905, 'Meeting #905', tests.gm_at(-3), tests.gm_at(-3) + interval '2 hours', 'published', 't360'),
  (tests.gmm(906), 906, 'Meeting #906', now() - interval '25 months', now() - interval '25 months' + interval '2 hours', 'published', 'site');

insert into public.meeting_role_slots (meeting_id, role_name, person_id, guest_name) values
  (tests.gmm(900), 'Toastmaster of the Day', tests.gp(2), null),
  (tests.gmm(900), 'Prepared Speaker 1', tests.gp(1), null),
  (tests.gmm(900), 'Evaluator 1', null, 'Kiran Evalguest'),
  (tests.gmm(900), 'Grammarian', tests.gp(3), null),
  (tests.gmm(902), 'Grammarian', tests.gp(3), null),
  (tests.gmm(902), 'Prepared Speaker 1', tests.gp(1), null);
update public.meeting_role_slots set word = 'Immerse' where meeting_id = tests.gmm(900) and role_name = 'Grammarian';

insert into public.t360_meetings (t360_meeting_id, meeting_date) values
  ('d9600000-0000-4000-8000-000000000905', (now() at time zone 'Asia/Kolkata')::date - 3);
insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, t360_name, person_id) values
  ('d9610000-0000-4000-8000-000000000001', 'd9600000-0000-4000-8000-000000000905', 'Grammarian', 'booked', 'Chitra Hiddenname', tests.gp(3)),
  ('d9610000-0000-4000-8000-000000000002', 'd9600000-0000-4000-8000-000000000905', 'Prepared Speaker 1', 'booked', 'Asha Testperson', tests.gp(1));

-- ---------------------------------------------------------------------
-- Schema and rights
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.ok((select bool_and(c.relrowsecurity) from pg_class c
                     where c.oid in ('public.grammarian_words'::regclass, 'public.grammarian_entries'::regclass)),
                   'DB28 RLS is on for both new tables');
  perform tests.ok(not has_table_privilege('anon', 'public.grammarian_words', 'select,insert,update,delete')
               and not has_table_privilege('anon', 'public.grammarian_entries', 'select,insert,update,delete')
               and not has_table_privilege('authenticated', 'public.grammarian_words', 'insert,update,delete')
               and not has_table_privilege('authenticated', 'public.grammarian_entries', 'insert,update,delete'),
                   'DB28 anon reaches neither table; both are written only through doors');
  perform tests.ok((select count(*) from pg_trigger
                     where tgname = 'audit_row_change'
                       and tgrelid in ('public.grammarian_words'::regclass, 'public.grammarian_entries'::regclass)) = 2,
                   'DB28 both new tables have the audit trigger');
  perform tests.ok(has_function_privilege('anon', 'public.public_meeting_word(integer)', 'execute')
               and not has_function_privilege('anon', 'public.member_grammarian_sheet(integer)', 'execute')
               and not has_function_privilege('anon', 'public.member_my_grammar_notes()', 'execute'),
                   'DB28 anon may only read the public word of the day');
end $$;

-- ---------------------------------------------------------------------
-- Who may open the screen
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.as_anon();
  perform tests.throws($q$select public.member_grammarian_sheet(900)$q$, '42501', 'DB28 anon cannot open the sheet');
  perform tests.as_user(tests.gm_other());
  perform tests.throws($q$select public.member_grammarian_sheet(900)$q$, 'PT403', 'DB28 a member with no role is refused', 'not_meeting_role');
  perform tests.as_user(tests.gm_asha());
  perform tests.throws($q$select public.member_grammarian_sheet(900)$q$, 'PT403', 'DB28 a speaker is refused', 'not_meeting_role');
  perform tests.as_user(tests.gm_tmod());
  perform tests.ok(public.member_grammarian_sheet(900) is not null, 'DB28 the TMOD opens the sheet');
  perform tests.as_user(tests.gm_gram());
  perform tests.ok(public.member_grammarian_sheet(900) is not null, 'DB28 the Grammarian opens the sheet');
  perform tests.ok(public.member_grammarian_sheet(905) is not null, 'DB28 the T360 Grammarian opens the sheet of a T360 meeting');
  perform tests.throws($q$select public.member_grammarian_sheet(999)$q$, 'PT404', 'DB28 an unknown meeting', 'meeting_not_found');
  perform tests.as_user(tests.admin_id());
  perform tests.ok(public.member_grammarian_sheet(900) is not null, 'DB28 an admin opens any sheet');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- The sheet: word from the booking, rows of everyone who speaks
-- ---------------------------------------------------------------------
do $$
declare s jsonb; names text[];
begin
  perform tests.as_user(tests.gm_gram());
  s := public.member_grammarian_sheet(900);
  perform tests.ok(s -> 'word' ->> 'word' = 'Immerse' and (s -> 'word' ->> 'from_booking')::boolean,
                   'DB28 the word comes from the Grammarian''s booking until saved here', (s -> 'word')::text);
  select array_agg(r ->> 'name' order by r ->> 'name') into names from jsonb_array_elements(s -> 'rows') r;
  perform tests.ok(names = array['Asha Testperson', 'Bala Placeholder', 'Chitra Hiddenname', 'Kiran Evalguest'],
                   'DB28 rows are everyone with a role, once each', array_to_string(names, ', '));
  perform tests.ok((select bool_and((r ->> 'word_uses')::int = 0 and r ->> 'entry_id' is null and not (r ->> 'added')::boolean)
                      from jsonb_array_elements(s -> 'rows') r),
                   'DB28 rows start at zero uses with no saved entry');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- Saving the word and the rows
-- ---------------------------------------------------------------------
do $$
declare s jsonb; v_id uuid; v_id2 uuid; k text; n int;
begin
  perform tests.as_user(tests.gm_gram());
  perform public.member_grammarian_word_save(900, '  Immerse ', 'To involve   deeply', 'She immersed herself in the book.');
  s := public.member_grammarian_sheet(900);
  perform tests.ok(s -> 'word' = '{"word": "Immerse", "meaning": "To involve deeply", "example": "She immersed herself in the book.", "from_booking": false}'::jsonb,
                   'DB28 the Grammarian saves the word, meaning and example (spaces tidied)', (s -> 'word')::text);
  perform public.member_grammarian_word_save(900, 'Immerse', null, '');
  perform tests.as_owner();
  perform tests.ok((select meaning is null and example is null from public.grammarian_words where meeting_id = tests.gmm(900)),
                   'DB28 blank meaning and example are cleared');
  perform tests.as_user(tests.gm_gram());
  perform tests.throws($q$select public.member_grammarian_word_save(900, '  ', null, null)$q$, 'PT400', 'DB28 the word is required');
  perform tests.throws($q$select public.member_grammarian_word_save(900, repeat('w', 51), null, null)$q$, 'PT400', 'DB28 the word is up to 50 characters');
  perform tests.throws($q$select public.member_grammarian_word_save(900, 'Ok', repeat('m', 201), null)$q$, 'PT400', 'DB28 the meaning is up to 200 characters');

  k := tests.gm_row(900, 'Asha Testperson') ->> 'row_key';
  perform tests.ok(public.member_grammarian_bump(900, k, 1) = 1 and public.member_grammarian_bump(900, k, 1) = 2,
                   'DB28 a tap adds one to the times used; a role''s row is made on its first tap');
  v_id := public.member_grammarian_save(900, k, E'Vivid opening line\nGood pause', null);
  perform tests.ok((tests.gm_row(900, 'Asha Testperson') ->> 'word_uses')::int = 2
               and tests.gm_row(900, 'Asha Testperson') ->> 'good_use' = E'Vivid opening line\nGood pause'
               and tests.gm_row(900, 'Asha Testperson') ->> 'entry_id' = v_id::text,
                   'DB28 notes save with several lines and leave the count alone');
  perform tests.as_owner();
  perform tests.ok((select person_id = tests.gp(1) from public.grammarian_entries where id = v_id), 'DB28 the row names the speaker''s person');
  perform tests.as_user(tests.gm_gram());
  perform public.member_grammarian_bump(900, k, 1);
  v_id2 := public.member_grammarian_save(900, k, 'Vivid opening line', 'Said "basically" often');
  perform tests.as_owner();
  perform tests.ok(v_id2 = v_id and (select count(*) from public.grammarian_entries where meeting_id = tests.gmm(900)) = 1
               and (select word_uses from public.grammarian_entries where id = v_id) = 3,
                   'DB28 saving again updates the same row; taps and notes never undo each other');
  perform tests.as_user(tests.gm_gram());
  perform tests.throws(format($q$select public.member_grammarian_bump(900, %L, 2)$q$, k), 'PT400', 'DB28 a tap is 1 or -1');
  perform tests.throws(format($q$select public.member_grammarian_save(900, %L, repeat('g', 301), null)$q$, k), 'PT400', 'DB28 notes are up to 300 characters');
  perform tests.throws($q$select public.member_grammarian_bump(900, 'slot:00000000-0000-4000-8000-000000000000', 1)$q$,
                       'PT400', 'DB28 a row key from elsewhere is refused');

  v_id := public.member_grammarian_add(900, '  Walk-in   Speaker ');
  perform tests.ok(tests.gm_row(900, 'Walk-in Speaker') ->> 'added' = 'true', 'DB28 a speaker is added by hand');
  perform public.member_grammarian_bump(900, 'entry:' || v_id, -1);
  perform public.member_grammarian_bump(900, 'entry:' || v_id, 1);
  perform public.member_grammarian_save(900, 'entry:' || v_id, null, 'Shorter sentences');
  perform tests.ok((tests.gm_row(900, 'Walk-in Speaker') ->> 'word_uses')::int = 1, 'DB28 an added row saves by its entry key; never below 0');
  perform tests.throws(format($q$select public.member_grammarian_remove(%L)$q$, v_id2), 'PT409', 'DB28 a role''s row cannot be removed', 'not_added_row');
  perform public.member_grammarian_remove(v_id);
  perform tests.ok(tests.gm_row(900, 'Walk-in Speaker') is null, 'DB28 an added row is removed');

  perform tests.as_owner();
  perform tests.ok((select count(*) from public.audit_log where table_name in ('grammarian_words', 'grammarian_entries') and actor = tests.gm_gram()) >= 4,
                   'DB28 every change is in the audit log');
  perform tests.as_user(tests.gm_gram());

  -- #902 was 9 days ago: read only for the Grammarian, open for an admin.
  perform tests.ok(public.member_grammarian_sheet(902) is not null, 'DB28 a closed sheet still opens to read');
  perform tests.throws($q$select public.member_grammarian_word_save(902, 'Late', null, null)$q$, 'PT409', 'DB28 the Grammarian writes up to 7 days after', 'sheet_closed');
  perform tests.as_user(tests.admin_id());
  perform public.member_grammarian_word_save(902, 'Resilient', null, null);
  perform tests.ok((select word from public.grammarian_words where meeting_id = tests.gmm(902)) = 'Resilient', 'DB28 an admin writes any time');

  perform tests.as_user(tests.gm_tmod());
  k := tests.gm_row(900, 'Kiran Evalguest') ->> 'row_key';
  perform public.member_grammarian_bump(900, k, 1);
  perform tests.ok((tests.gm_row(900, 'Kiran Evalguest') ->> 'word_uses')::int = 1, 'DB28 the TMOD can write too');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- A member's own notes and tool links
-- ---------------------------------------------------------------------
do $$
declare r jsonb; t text[];
begin
  perform tests.as_user(tests.gm_asha());
  r := public.member_my_grammar_notes();
  perform tests.ok(jsonb_array_length(r) >= 1 and r -> 0 ->> 'meeting_number' = '900'
               and (r -> 0 ->> 'word_uses')::int = 3 and r -> 0 ->> 'word' = 'Immerse'
               and r -> 0 ->> 'to_improve' = 'Said "basically" often',
                   'DB28 a member reads their own notes, newest first', r::text);
  perform tests.as_user(tests.gm_other());
  perform tests.ok(public.member_my_grammar_notes() = '[]'::jsonb, 'DB28 a member with no notes gets none');
  perform tests.as_user(tests.user_id());
  perform tests.ok(public.member_my_grammar_notes() = '[]'::jsonb, 'DB28 a login with no person gets none');
  perform tests.as_anon();
  perform tests.throws($q$select public.member_my_grammar_notes()$q$, '42501', 'DB28 anon has no notes door');

  perform tests.as_user(tests.gm_gram());
  select array_agg(meeting_number || ':' || tool order by meeting_number) into t from public.member_my_meeting_tools();
  perform tests.ok(t = array['900:grammarian', '905:grammarian'], 'DB28 My profile links the Grammarian''s screens within 7 days', array_to_string(t, ', '));
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- The public word of the day
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.as_anon();
  perform tests.ok(public.public_meeting_word(900) = '{"word": "Immerse", "meaning": null, "example": null}'::jsonb,
                   'DB28 anyone reads a published meeting''s word', public.public_meeting_word(900)::text);
  perform tests.ok(public.public_meeting_word(903) is null and public.public_meeting_word(905) is null and public.public_meeting_word(999) is null,
                   'DB28 no word for a draft, a meeting without one or an unknown number');
  perform tests.as_owner();
end $$;

-- ---------------------------------------------------------------------
-- Retention: notes 24 months after the meeting; the word is kept
-- ---------------------------------------------------------------------
do $$
declare r jsonb;
begin
  insert into public.grammarian_entries (meeting_id, name, added_by_grammarian, word_uses) values (tests.gmm(906), 'Old Speaker', true, 2);
  insert into public.grammarian_words (meeting_id, word) values (tests.gmm(906), 'Ancient');
  r := private.run_retention();
  perform tests.ok(not exists (select 1 from public.grammarian_entries where meeting_id = tests.gmm(906))
               and exists (select 1 from public.grammarian_entries where meeting_id = tests.gmm(900)),
                   'DB28 grammarian notes are deleted 24 months after the meeting');
  perform tests.ok(exists (select 1 from public.grammarian_words where meeting_id = tests.gmm(906)), 'DB28 the word of the day is kept');
  perform tests.ok(r ? 'grammarian_entries' and r ? 'timer_entries' and r ? 'ah_counter_entries' and r ? 'guest_registrations',
                   'DB28 the retention job reports it and keeps every earlier count', r::text);
end $$;
