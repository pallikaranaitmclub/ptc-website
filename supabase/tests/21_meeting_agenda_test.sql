-- DB24 Meeting agenda from booked roles (20261217090000_meeting_agenda.sql).
-- meetings.agenda_plan holds a website-booked meeting's agenda changes
-- (segments and speaker-evaluator pairings); null is the template. Admins
-- write it (audited, checked by a trigger); visitors read the agenda only
-- through public_meeting_agenda(number), which masks names like
-- public_meeting_slots and returns the role details.
-- Invented people only (fixtures.sql): Bala (profile consent on),
-- Chitra (profile consent off).

create function tests.ag_m(n int) returns uuid language sql immutable
  as $$ select ('a6000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.ag_s(n int) returns uuid language sql immutable
  as $$ select ('a6100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.ag_bala() returns uuid language sql immutable as $$ select '10000000-0000-4000-8000-000000000002'::uuid $$;
create function tests.ag_chitra() returns uuid language sql immutable as $$ select '10000000-0000-4000-8000-000000000003'::uuid $$;

-- The error of a statement as "SQLSTATE message detail", or 'no error'
-- (then its effects stay).
create function tests.ag_err(p_sql text) returns text language plpgsql as $$
declare st text; msg text; det text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics st = returned_sqlstate, msg = message_text, det = pg_exception_detail;
  return st || ' ' || msg || coalesce(' ' || nullif(det, ''), '');
end $$;

-- Sets the plan of meeting n as the admin; returns the error text or 'no error'.
create function tests.ag_set(n int, p_plan jsonb) returns text language plpgsql as $$
declare r text;
begin
  perform tests.as_user(tests.admin_id());
  r := tests.ag_err(format('update public.meetings set agenda_plan = %L::jsonb where id = %L', p_plan, tests.ag_m(n)));
  perform tests.as_owner();
  return r;
end $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

-- #206 website-booked and published; #207 website-booked draft; #208 T360; #209 website-booked, published.
insert into public.meetings (id, number, title, theme, starts_at, ends_at, status, role_booking) values
  (tests.ag_m(206), 206, 'Meeting #206', 'Courage', '2027-03-07 10:15+00', '2027-03-07 12:15+00', 'published', 'site'),
  (tests.ag_m(207), 207, 'Meeting #207', null, '2027-03-14 10:15+00', '2027-03-14 12:15+00', 'draft', 'site'),
  (tests.ag_m(208), 208, 'Meeting #208', null, '2027-03-21 10:15+00', '2027-03-21 12:15+00', 'published', 't360'),
  (tests.ag_m(209), 209, 'Meeting #209', null, '2027-03-28 10:15+00', '2027-03-28 12:15+00', 'published', 'site');

insert into public.meeting_role_slots (id, meeting_id, role_name, person_id, guest_name) values
  (tests.ag_s(1), tests.ag_m(206), 'Prepared Speaker 1', tests.ag_bala(), null),
  (tests.ag_s(2), tests.ag_m(206), 'Evaluator 1', tests.ag_chitra(), null),
  (tests.ag_s(3), tests.ag_m(206), 'Grammarian', null, 'Visitor Example'),
  (tests.ag_s(4), tests.ag_m(206), 'Timer', null, null),
  (tests.ag_s(5), tests.ag_m(206), 'Ice Breaker Speech 1', null, null),
  (tests.ag_s(6), tests.ag_m(206), 'Evaluator 2', null, null),
  (tests.ag_s(11), tests.ag_m(207), 'Prepared Speaker 1', tests.ag_bala(), null),
  (tests.ag_s(21), tests.ag_m(209), 'Evaluator 1', null, null);
update public.meeting_role_slots
   set speech_title = 'The Long Road', pathways_path = 'Presentation Mastery', pathways_level = 2,
       project = 'Ice Breaker', minutes_min = 4, minutes_max = 6
 where id = tests.ag_s(1);
update public.meeting_role_slots set word = 'Serendipity', idiom = 'Break the ice', quote = 'Speak to be heard' where id = tests.ag_s(3);

-- ---------------------------------------------------------------------
-- Rights and shape
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.ok(has_function_privilege('anon', 'public.public_meeting_agenda(integer)', 'execute')
               and has_function_privilege('authenticated', 'public.public_meeting_agenda(integer)', 'execute'),
                   'DB24 anon and authenticated can execute public_meeting_agenda');
  perform tests.ok(not exists (select 1 from pg_proc p, aclexplode(p.proacl) x
                                where p.oid = 'public.public_meeting_agenda(integer)'::regprocedure and x.grantee = 0),
                   'DB24 public_meeting_agenda is not granted to public');
  perform tests.ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc
                     where oid = 'public.public_meeting_agenda(integer)'::regprocedure),
                   'DB24 public_meeting_agenda is security definer with an empty search_path');
  perform tests.ok((select column_default is null and is_nullable = 'YES' and data_type = 'jsonb' from information_schema.columns
                     where table_schema = 'public' and table_name = 'meetings' and column_name = 'agenda_plan'),
                   'DB24 meetings.agenda_plan is jsonb, null (the template) by default');
  perform tests.ok((select bool_and(agenda_plan is null) from public.meetings), 'DB24 every meeting starts on the template');
end $$;

-- ---------------------------------------------------------------------
-- Scenario 7: visitors and members never read the settings directly;
-- the door gives nothing for a draft, a T360 or an unknown meeting.
-- ---------------------------------------------------------------------
begin;
select tests.ag_set(207, '{"segments":[{"key":"custom","title":"Secret draft item","minutes":5,"hidden":false}],"pairings":[]}');
select tests.as_anon();
select tests.throws($$select agenda_plan from public.meetings$$, '42501', 'DB24 anon cannot read agenda settings from the table (scenario 7)');
select tests.ok(public.public_meeting_agenda(207) is null, 'DB24 anon gets no agenda for a draft meeting (scenario 7)');
select tests.ok(public.public_meeting_agenda(208) is null, 'DB24 anon gets no agenda for a T360-booked meeting (scenario 6)');
select tests.ok(public.public_meeting_agenda(12345) is null, 'DB24 anon gets no agenda for an unknown meeting');
select tests.as_user(tests.user_id());
select tests.ok(tests.cnt($$select 1 from public.meetings where agenda_plan is not null$$) = 0,
                'DB24 a logged-in non-admin reads no agenda settings (scenario 7)');
select tests.ok(public.public_meeting_agenda(207) is null, 'DB24 a logged-in non-admin gets no agenda for a draft meeting');
select tests.as_owner();
rollback;

-- A non-admin cannot write the settings.
begin;
select tests.as_user(tests.user_id());
do $$ declare n bigint; begin
  update public.meetings set agenda_plan = '{"segments":[],"pairings":[]}' where id = tests.ag_m(206);
  get diagnostics n = row_count;
  perform tests.ok(n = 0, 'DB24 a non-admin cannot change agenda settings');
exception when insufficient_privilege then
  perform tests.ok(true, 'DB24 a non-admin cannot change agenda settings');
end $$;
select tests.as_owner();
select tests.ok((select agenda_plan from public.meetings where id = tests.ag_m(206)) is null, 'DB24 the settings are unchanged');
rollback;

-- ---------------------------------------------------------------------
-- The door: masked names, details, settings
-- ---------------------------------------------------------------------
begin;
do $$
declare a jsonb; s jsonb;
begin
  perform tests.ok(tests.ag_set(206, '{"segments":[{"key":"table_topics","minutes":25,"hidden":false}],"pairings":[]}') = 'no error',
                   'DB24 the admin saves agenda settings');
  perform tests.as_anon();
  a := public.public_meeting_agenda(206);
  perform tests.as_owner();
  perform tests.ok(a ->> 'number' = '206' and a ->> 'title' = 'Meeting #206' and a ->> 'theme' = 'Courage'
               and (a ->> 'starts_at')::timestamptz = '2027-03-07 10:15+00',
                   'DB24 the door gives the meeting number, title, theme and start', a::text);
  perform tests.ok(a -> 'plan' = '{"segments":[{"key":"table_topics","minutes":25,"hidden":false}],"pairings":[]}'::jsonb,
                   'DB24 the door gives the agenda settings', (a -> 'plan')::text);
  perform tests.ok(jsonb_array_length(a -> 'slots') = 6, 'DB24 the door lists every slot of the meeting');
  select x into s from jsonb_array_elements(a -> 'slots') x where x ->> 'slot_id' = tests.ag_s(1)::text;
  perform tests.ok(s ->> 'display_name' = 'Bala Placeholder' and s ->> 'status' = 'booked' and s ->> 'role_name' = 'Prepared Speaker 1'
               and s ->> 'speech_title' = 'The Long Road' and s ->> 'pathways_path' = 'Presentation Mastery'
               and (s ->> 'pathways_level')::int = 2 and s ->> 'project' = 'Ice Breaker'
               and (s ->> 'minutes_min')::int = 4 and (s ->> 'minutes_max')::int = 6,
                   'DB24 a consented speaker shows by name with the speech details (scenario 3)', s::text);
  select x into s from jsonb_array_elements(a -> 'slots') x where x ->> 'slot_id' = tests.ag_s(2)::text;
  perform tests.ok(s ->> 'status' = 'booked' and s -> 'display_name' = 'null'::jsonb,
                   'DB24 consent off: booked with no name, never the person''s name (scenario 5)', s::text);
  perform tests.ok(position('Chitra' in a::text) = 0, 'DB24 the hidden person''s name is nowhere in the agenda');
  select x into s from jsonb_array_elements(a -> 'slots') x where x ->> 'slot_id' = tests.ag_s(3)::text;
  perform tests.ok(s ->> 'display_name' = 'Guest' and s ->> 'word' = 'Serendipity' and s ->> 'idiom' = 'Break the ice'
               and s ->> 'quote' = 'Speak to be heard',
                   'DB24 a guest shows as Guest, with the Grammarian''s word, idiom and quote', s::text);
  perform tests.ok(position('Visitor Example' in a::text) = 0, 'DB24 a guest''s typed name is nowhere in the agenda');
  select x into s from jsonb_array_elements(a -> 'slots') x where x ->> 'slot_id' = tests.ag_s(4)::text;
  perform tests.ok(s ->> 'status' = 'open' and s -> 'display_name' = 'null'::jsonb, 'DB24 an open slot shows open with no name');
  perform tests.ok(not (a ? 'agenda_plan') and not exists (select 1 from jsonb_array_elements(a -> 'slots') x
                                                            where x ? 'person_id' or x ? 'guest_name'),
                   'DB24 the door gives no person ids or guest names');
  perform tests.as_anon();
  perform tests.ok(public.public_meeting_agenda(209) -> 'plan' = 'null'::jsonb, 'DB24 a meeting with no settings gives a null plan (the template)');
  perform tests.as_owner();
end $$;
rollback;

-- ---------------------------------------------------------------------
-- Saving: audited, and only a well-formed plan
-- ---------------------------------------------------------------------
begin;
do $$
declare n_audit bigint; a record;
begin
  n_audit := (select count(*) from public.audit_log where table_name = 'meetings' and row_id = tests.ag_m(206)::text);
  perform tests.ag_set(206, jsonb_build_object(
    'segments', jsonb_build_array(
      jsonb_build_object('key', 'meet_greet', 'minutes', 15, 'hidden', false),
      jsonb_build_object('key', 'custom', 'title', 'Club business', 'who', 'Secretary', 'minutes', 5, 'hidden', false),
      jsonb_build_object('key', 'educational', 'minutes', 10, 'hidden', true)),
    'pairings', jsonb_build_array(jsonb_build_object('speaker', tests.ag_s(1), 'evaluator', tests.ag_s(6)))));
  perform tests.ok((select agenda_plan -> 'segments' -> 1 ->> 'title' from public.meetings where id = tests.ag_m(206)) = 'Club business',
                   'DB24 the admin saves a custom segment, a hidden segment and a pairing override');
  select * into a from public.audit_log where table_name = 'meetings' and row_id = tests.ag_m(206)::text order by at desc, ctid desc limit 1;
  perform tests.ok((select count(*) from public.audit_log where table_name = 'meetings' and row_id = tests.ag_m(206)::text) = n_audit + 1
               and a.actor = tests.admin_id() and a.action = 'update' and a.changed_columns = array['agenda_plan'],
                   'DB24 a settings change writes one audit row with the admin as actor', to_jsonb(a)::text);
  perform tests.ok(tests.ag_set(206, null) = 'no error', 'DB24 the admin resets to the template');
  perform tests.ok((select agenda_plan from public.meetings where id = tests.ag_m(206)) is null, 'DB24 reset to template clears the settings');
  perform tests.ok((select count(*) from public.audit_log where table_name = 'meetings' and row_id = tests.ag_m(206)::text) = n_audit + 2,
                   'DB24 the reset is audited too');
end $$;
rollback;

begin;
do $$
declare
  seg constant jsonb := '{"key":"timer_report","minutes":2,"hidden":false}';
  bad record;
  got text;
begin
  for bad in
    select * from (values
      ('{"segments":[]}'::jsonb, 'plan', 'a plan without pairings'),
      ('{"segments":[],"pairings":[],"extra":1}', 'plan', 'an unknown top-level key'),
      ('[]', 'plan', 'a plan that is not an object'),
      ('{"segments":[{"key":"karaoke","minutes":5,"hidden":false}],"pairings":[]}', 'segments', 'an unknown segment key'),
      ('{"segments":[{"key":"timer_report","minutes":0,"hidden":false}],"pairings":[]}', 'segments', 'zero minutes'),
      ('{"segments":[{"key":"timer_report","minutes":121,"hidden":false}],"pairings":[]}', 'segments', 'more than 120 minutes'),
      ('{"segments":[{"key":"timer_report","minutes":2.5,"hidden":false}],"pairings":[]}', 'segments', 'minutes that are not whole'),
      ('{"segments":[{"key":"timer_report","minutes":2,"hidden":"no"}],"pairings":[]}', 'segments', 'hidden that is not true or false'),
      ('{"segments":[{"key":"timer_report","minutes":2,"hidden":false},{"key":"timer_report","minutes":3,"hidden":false}],"pairings":[]}', 'segments', 'a template segment twice'),
      ('{"segments":[{"key":"timer_report","minutes":2,"hidden":false,"title":"Renamed"}],"pairings":[]}', 'segments', 'a title on a template segment'),
      ('{"segments":[{"key":"custom","minutes":5,"hidden":false}],"pairings":[]}', 'segments', 'a custom segment with no title'),
      ('{"segments":[{"key":"custom","title":"  ","minutes":5,"hidden":false}],"pairings":[]}', 'segments', 'a custom segment with a blank title'),
      (jsonb_build_object('segments', jsonb_build_array(jsonb_build_object('key', 'custom', 'title', repeat('t', 81), 'minutes', 5, 'hidden', false)), 'pairings', '[]'::jsonb), 'segments', 'a custom title over 80 characters'),
      (jsonb_build_object('segments', jsonb_build_array(jsonb_build_object('key', 'custom', 'title', E'Bad\u202etitle', 'minutes', 5, 'hidden', false)), 'pairings', '[]'::jsonb), 'segments', 'a custom title with a format character'),
      (jsonb_build_object('segments', jsonb_build_array(jsonb_build_object('key', 'custom', 'title', 'Fine', 'who', E'Line\nbreak', 'minutes', 5, 'hidden', false)), 'pairings', '[]'::jsonb), 'segments', 'a who text with a control character'),
      (jsonb_build_object('segments', (select jsonb_agg(jsonb_build_object('key', 'custom', 'title', 'Item ' || i, 'minutes', 1, 'hidden', false)) from generate_series(1, 41) i), 'pairings', '[]'::jsonb), 'segments', 'more than 40 segments')
    ) v(p, detail, name)
  loop
    got := tests.ag_set(206, bad.p);
    perform tests.ok(got = 'PT400 invalid_input ' || bad.detail, 'DB24 refused: ' || bad.name, got);
  end loop;
  perform tests.ok(tests.ag_set(206, jsonb_build_object('segments', jsonb_build_array(seg), 'pairings', '[]'::jsonb)) = 'no error',
                   'DB24 a plan with one changed segment is accepted');
end $$;
rollback;

-- Pairings: both slots of this meeting, a speaker with an evaluator, each once.
begin;
do $$
declare got text;
  pair constant text := '{"segments":[],"pairings":[{"speaker":"%s","evaluator":"%s"}]}';
begin
  got := tests.ag_set(206, format(pair, tests.ag_s(5), tests.ag_s(2))::jsonb);
  perform tests.ok(got = 'no error', 'DB24 an Ice Breaker paired with Evaluator 1 is accepted', got);
  got := tests.ag_set(206, format(pair, tests.ag_s(11), tests.ag_s(2))::jsonb);
  perform tests.ok(got = 'PT400 invalid_input pairings', 'DB24 refused: a speaker slot of another meeting', got);
  got := tests.ag_set(206, format(pair, tests.ag_s(1), tests.ag_s(21))::jsonb);
  perform tests.ok(got = 'PT400 invalid_input pairings', 'DB24 refused: an evaluator slot of another meeting', got);
  got := tests.ag_set(206, format(pair, tests.ag_s(4), tests.ag_s(2))::jsonb);
  perform tests.ok(got = 'PT400 invalid_input pairings', 'DB24 refused: a Timer as the speaker', got);
  got := tests.ag_set(206, format(pair, tests.ag_s(1), tests.ag_s(4))::jsonb);
  perform tests.ok(got = 'PT400 invalid_input pairings', 'DB24 refused: a Timer as the evaluator', got);
  got := tests.ag_set(206, format(pair, 'not-a-uuid', tests.ag_s(2))::jsonb);
  perform tests.ok(got = 'PT400 invalid_input pairings', 'DB24 refused: a speaker that is not a slot id', got);
  got := tests.ag_set(206, format('{"segments":[],"pairings":[{"speaker":"%s","evaluator":"%s"},{"speaker":"%s","evaluator":"%s"}]}',
                                  tests.ag_s(1), tests.ag_s(2), tests.ag_s(1), tests.ag_s(6))::jsonb);
  perform tests.ok(got = 'PT400 invalid_input pairings', 'DB24 refused: one speaker paired twice', got);
  got := tests.ag_set(206, format('{"segments":[],"pairings":[{"speaker":"%s","evaluator":"%s"},{"speaker":"%s","evaluator":"%s"}]}',
                                  tests.ag_s(1), tests.ag_s(2), tests.ag_s(5), tests.ag_s(2))::jsonb);
  perform tests.ok(got = 'PT400 invalid_input pairings', 'DB24 refused: one evaluator paired twice', got);
  got := tests.ag_set(206, format('{"segments":[],"pairings":[{"speaker":"%s","evaluator":"%s","note":"x"}]}', tests.ag_s(1), tests.ag_s(2))::jsonb);
  perform tests.ok(got = 'PT400 invalid_input pairings', 'DB24 refused: a pairing with an unknown key', got);
end $$;
rollback;

-- A stale pairing (its slot removed later) never blocks other meeting changes.
begin;
do $$
begin
  perform tests.ag_set(206, format('{"segments":[],"pairings":[{"speaker":"%s","evaluator":"%s"}]}', tests.ag_s(5), tests.ag_s(6))::jsonb);
  delete from public.meeting_role_slots where id = tests.ag_s(6);
  perform tests.as_user(tests.admin_id());
  perform tests.lives($q$update public.meetings set title = 'Meeting #206 renamed' where id = tests.ag_m(206)$q$,
                      'DB24 a meeting with a stale pairing can still be edited');
  perform tests.as_owner();
end $$;
rollback;
