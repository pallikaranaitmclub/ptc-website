-- DB16 Leaders' messages and officer notes (20261207090000_leader_messages.sql).
-- meeting_guests.message (up to 1000 characters) and officer_terms.note (up
-- to 400). public_celebration() and public_meeting(p_number) return each
-- chief guest's message; public_excom() returns each officer's note. Both
-- follow the person's consent exactly like the rest of the row: a person
-- without consent_profile is never returned (no name, message, note or
-- photo), the photo only with consent_photo. A blank message or note is null.

-- (a) The columns and their limits.
select tests.ok(
  (select pg_catalog.format_type(a.atttypid, a.atttypmod) = 'text' and not a.attnotnull
     from pg_catalog.pg_attribute a
    where a.attrelid = 'public.meeting_guests'::regclass and a.attname = 'message' and not a.attisdropped),
  'DB16 meeting_guests.message is text and may be empty');
select tests.ok(
  (select pg_catalog.format_type(a.atttypid, a.atttypmod) = 'text' and not a.attnotnull
     from pg_catalog.pg_attribute a
    where a.attrelid = 'public.officer_terms'::regclass and a.attname = 'note' and not a.attisdropped),
  'DB16 officer_terms.note is text and may be empty');
select tests.ok((select count(*) from public.meeting_guests where message is not null) = 0
            and (select count(*) from public.officer_terms where note is not null) = 0,
                'DB16 rows saved before the migration have no message and no note');
begin;
select tests.lives($$update public.meeting_guests set message = repeat('m', 1000) where id = '13000000-0000-4000-8000-000000000001'$$,
                   'DB16 a message of 1000 characters is accepted');
select tests.lives($$update public.meeting_guests set message = repeat('🎉', 1000) where id = '13000000-0000-4000-8000-000000000001'$$,
                   'DB16 a message of 1000 emoji is accepted (characters, not bytes)');
select tests.throws($$update public.meeting_guests set message = repeat('m', 1001) where id = '13000000-0000-4000-8000-000000000001'$$,
                    '23514', 'DB16 a message of 1001 characters is refused', 'meeting_guests_message_length');
select tests.lives($$update public.officer_terms set note = repeat('n', 400) where id = '11000000-0000-4000-8000-000000000001'$$,
                   'DB16 a note of 400 characters is accepted');
select tests.throws($$update public.officer_terms set note = repeat('n', 401) where id = '11000000-0000-4000-8000-000000000001'$$,
                    '23514', 'DB16 a note of 401 characters is refused', 'officer_terms_note_length');
rollback;

-- (b) The migration applies on a database that already has chief guests and officers, and again.
begin;
alter table public.meeting_guests drop column message;
alter table public.officer_terms drop column note;
drop function public.public_photos(integer);
drop function public.public_meetings();
drop function public.public_meeting(integer);
drop function public.public_excom();
-- public_testimonials changed its shape later (20261210090000_testimonial_byline.sql)
drop function public.public_testimonials();
set local role ptc_migrator;
\ir ../migrations/20261202090200_read_doors.sql
\ir ../migrations/20261203090000_photo_kinds.sql
reset role;
select tests.ok(not exists (select 1 from pg_catalog.pg_attribute
                             where attrelid = 'public.meeting_guests'::regclass and attname = 'message' and not attisdropped)
            and not exists (select 1 from pg_catalog.pg_attribute
                             where attrelid = 'public.officer_terms'::regclass and attname = 'note' and not attisdropped),
                'DB16 upgrade test starts from the earlier schema (no message, no note)');
insert into public.meeting_guests (id, meeting_id, person_id, role_label, sort_order) values
  ('13000000-0000-4000-8000-0000000000a1', '12000000-0000-4000-8000-000000000150', '10000000-0000-4000-8000-000000000001', 'Club Mentor', 5);
insert into public.officer_terms (id, person_id, role, term_label, sort_order) values
  ('11000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-000000000005', 'Secretary', '2025-26', 4);
set local role ptc_migrator;
\ir ../migrations/20261207090000_leader_messages.sql
\ir ../migrations/20261207090000_leader_messages.sql
reset role;
select tests.ok((select count(*) from public.meeting_guests) = 3 and (select count(*) from public.officer_terms) = 4,
                'DB16 existing chief guests and officers are kept');
select tests.ok((select count(*) from public.meeting_guests where message is not null) = 0
            and (select count(*) from public.officer_terms where note is not null) = 0,
                'DB16 existing chief guests have no message and existing officers no note');
select tests.ok(
  (select jsonb_agg(g ->> 'full_name' order by g ->> 'full_name') from jsonb_array_elements(public.public_celebration() -> 'chief_guests') g)
    = '["Asha Testperson", "Dev Chiefguest"]'::jsonb
  and (select bool_and(g ? 'message' and g -> 'message' = 'null'::jsonb) from jsonb_array_elements(public.public_celebration() -> 'chief_guests') g),
  'DB16 after the upgrade public_celebration lists the same public guests, each with an empty message');
select tests.ok((select count(*) from public.public_excom() where note is null) = 3,
                'DB16 after the upgrade public_excom lists the same public officers, each with an empty note');
select tests.ok(has_function_privilege('anon', 'public.public_excom()', 'execute')
            and has_function_privilege('anon', 'public.public_meeting(integer)', 'execute')
            and has_function_privilege('anon', 'public.public_celebration()', 'execute'),
                'DB16 after the upgrade anon may still call the changed doors');
rollback;

-- (c) The doors' shapes and rights.
do $$
declare f text; r record;
begin
  foreach f in array array['public.public_celebration()', 'public.public_meeting(integer)', 'public.public_excom()'] loop
    select p.prosecdef, p.provolatile, p.proconfig into r from pg_catalog.pg_proc p where p.oid = f::regprocedure;
    perform tests.ok(r.prosecdef and r.provolatile = 's' and r.proconfig = array['search_path=""'],
                     format('DB16 %s is STABLE SECURITY DEFINER with an empty search_path', f), r::text);
    perform tests.ok(has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute')
                     and has_function_privilege('service_role', f, 'execute'),
                     format('DB16 anon, authenticated and service_role may execute %s', f));
    perform tests.ok(not exists (select 1 from pg_catalog.pg_proc p, aclexplode(p.proacl) a
                                  where p.oid = f::regprocedure and a.grantee = 0),
                     format('DB16 PUBLIC has no rights on %s', f));
    perform tests.ok((select count(*) from pg_catalog.pg_proc p, aclexplode(p.proacl) a
                       where p.oid = f::regprocedure and a.privilege_type = 'EXECUTE'
                         and a.grantee not in (p.proowner, 'anon'::regrole::oid, 'authenticated'::regrole::oid, 'service_role'::regrole::oid)) = 0,
                     format('DB16 nobody else may execute %s', f));
  end loop;
end $$;
select tests.ok(
  (select pg_catalog.pg_get_function_result('public.public_excom()'::regprocedure))
    = 'TABLE(term_label text, role text, sort_order integer, starts_on date, ends_on date, person_id uuid, full_name text, photo_path text, phone text, email text, note text)',
  'DB16 public_excom returns the note as its last column');
select tests.ok(
  (select pg_catalog.pg_get_function_result('public.public_meeting(integer)'::regprocedure))
    = 'TABLE(id uuid, number integer, title text, theme text, starts_at timestamp with time zone, ends_at timestamp with time zone, kind text, venue_override text, agenda jsonb, recap text, poster_path text, poster_alt_text text, chief_guests jsonb)',
  'DB16 public_meeting returns the chief guests as its last column');
select tests.ok((select pg_catalog.pg_get_function_result('public.public_celebration()'::regprocedure)) = 'jsonb',
                'DB16 public_celebration still returns jsonb');

-- (d) Masking, called as anon. Fixtures: Asha (all consents), Bala (profile only,
-- private photo), Chitra (NOT public), Dev (guest of honour, profile, photo, email),
-- Ezhil (profile, phone). Meeting 150 is the published milestone, 2 a draft.
begin;
update public.meeting_guests set message = E'Message from Dev.\nSecond line.', sort_order = 0
 where id = '13000000-0000-4000-8000-000000000001';
update public.meeting_guests set message = 'Leak message from Chitra', sort_order = 1
 where id = '13000000-0000-4000-8000-000000000002';
insert into public.meeting_guests (meeting_id, person_id, role_label, sort_order, message) values
  ('12000000-0000-4000-8000-000000000150', '10000000-0000-4000-8000-000000000002', 'Club Mentor', 2, 'Message from Bala'),
  ('12000000-0000-4000-8000-000000000150', '10000000-0000-4000-8000-000000000005', 'Program Quality Director', 3, '   '),
  ('12000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'Chief Guest', 0, 'Leak message on a draft meeting'),
  ('12000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Chief Guest', 0, 'Message at meeting one');
update public.officer_terms set note = E'Note from Asha.\nLine two.' where id = '11000000-0000-4000-8000-000000000001';
update public.officer_terms set note = 'Leak note from Chitra' where id = '11000000-0000-4000-8000-000000000002';
update public.officer_terms set note = E' \n\t ' where id = '11000000-0000-4000-8000-000000000003';

select tests.as_anon();
select tests.ok(
  (select jsonb_agg(jsonb_build_object('n', g ->> 'full_name', 'r', g ->> 'role_label', 'm', g -> 'message', 'p', g -> 'photo_path'))
     from jsonb_array_elements(public.public_celebration() -> 'chief_guests') g)
    = jsonb_build_array(
        jsonb_build_object('n', 'Dev Chiefguest', 'r', 'Chief Guest', 'm', E'Message from Dev.\nSecond line.', 'p', 'public-media/people/dev.jpg'),
        jsonb_build_object('n', 'Bala Placeholder', 'r', 'Club Mentor', 'm', 'Message from Bala', 'p', null),
        jsonb_build_object('n', 'Ezhil Sample', 'r', 'Program Quality Director', 'm', null, 'p', null)),
  'DB16 public_celebration gives public guests their message (line breaks kept); a blank message is null; the photo only with photo consent');
select tests.ok(
  (select c from public.public_meeting(150) m, lateral (select m.chief_guests) x(c)) = (public.public_celebration() -> 'chief_guests'),
  'DB16 public_meeting(150) returns the same masked chief guests as public_celebration');
select tests.ok(
  (select chief_guests from public.public_meeting(1))
    = jsonb_build_array(jsonb_build_object(
        'person_id', '10000000-0000-4000-8000-000000000001', 'full_name', 'Asha Testperson', 'role_label', 'Chief Guest',
        'bio', 'Bio A', 'photo_path', 'public-media/people/asha.jpg', 'phone', '+91 00000 00001',
        'email', 'asha@example.test', 'message', 'Message at meeting one')),
  'DB16 public_meeting returns the chief guests of that meeting with their message');
select tests.ok((select chief_guests = '[]'::jsonb from public.public_meeting(3)),
                'DB16 public_meeting returns no chief guests for a meeting without any');
select tests.ok((select count(*) from public.public_meeting(2)) = 0, 'DB16 public_meeting still hides a draft meeting');
select tests.ok(
  (select jsonb_agg(jsonb_build_object('r', role, 'n', note, 'p', photo_path) order by sort_order) from public.public_excom())
    = jsonb_build_array(
        jsonb_build_object('r', 'President', 'n', E'Note from Asha.\nLine two.', 'p', 'public-media/people/asha.jpg'),
        jsonb_build_object('r', 'Treasurer', 'n', null, 'p', null)),
  'DB16 public_excom gives public officers their note (line breaks kept); a blank note is null');
do $$
declare blob text; f text; leaks text[] := '{}';
begin
  blob := concat_ws(' | ',
    (select jsonb_agg(t)::text from public.public_excom() t),
    (select jsonb_agg(t)::text from public.public_meeting(1) t),
    (select jsonb_agg(t)::text from public.public_meeting(2) t),
    (select jsonb_agg(t)::text from public.public_meeting(3) t),
    (select jsonb_agg(t)::text from public.public_meeting(150) t),
    (select jsonb_agg(t)::text from public.public_meetings() t),
    (select jsonb_agg(t)::text from public.public_people() t),
    (select public.public_celebration()::text));
  perform tests.ok(position('Message from Dev' in blob) > 0 and position('Note from Asha' in blob) > 0, 'DB16 scan has content');
  foreach f in array array['Leak ', 'Chitra', 'chitra', '+91 00000 00004', '+91 00000 00002', 'bala@example.test',
                           'private-media/people/bala.jpg'] loop
    if position(f in blob) > 0 then leaks := leaks || f; end if;
  end loop;
  perform tests.ok(leaks = '{}', 'DB16 no door leaks the message, note, name, photo or contact of a person without consent',
                   'leaked: ' || array_to_string(leaks, ', '));
end $$;

-- Switching a person off removes their message, note, name and photo everywhere.
select tests.as_owner();
update public.people set consent_photo = false, photo_path = 'private-media/people/dev.jpg'
 where id = '10000000-0000-4000-8000-000000000004';
select tests.as_anon();
select tests.ok(
  (select g -> 'photo_path' = 'null'::jsonb and g ->> 'message' = E'Message from Dev.\nSecond line.'
     from jsonb_array_elements(public.public_celebration() -> 'chief_guests') g where g ->> 'full_name' = 'Dev Chiefguest'),
  'DB16 without photo consent the guest keeps the message but has no photo');
select tests.as_owner();
update public.people set consent_profile = false where id in ('10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001');
select tests.as_anon();
do $$
declare blob text;
begin
  blob := concat_ws(' | ',
    (select jsonb_agg(t)::text from public.public_excom() t),
    (select jsonb_agg(t)::text from public.public_meeting(1) t),
    (select jsonb_agg(t)::text from public.public_meeting(150) t),
    (select public.public_celebration()::text));
  perform tests.ok(position('Message from Dev' in blob) = 0 and position('Dev Chiefguest' in blob) = 0
                   and position('dev.jpg' in blob) = 0,
                   'DB16 a guest switched off is gone: no message, name or photo');
  perform tests.ok(position('Note from Asha' in blob) = 0 and position('Asha Testperson' in blob) = 0
                   and position('asha.jpg' in blob) = 0 and position('Message at meeting one' in blob) = 0,
                   'DB16 an officer switched off is gone: no note, name or photo');
end $$;
select tests.ok((select chief_guests = '[]'::jsonb from public.public_meeting(1)),
                'DB16 a meeting whose only guest is switched off has no chief guests');
select tests.as_owner();
rollback;

-- (e) Admins write messages and notes (audited); anon and non-admins cannot.
begin;
select tests.as_user(tests.admin_id());
select tests.lives($$update public.meeting_guests set message = 'Admin message' where id = '13000000-0000-4000-8000-000000000001';
                     update public.officer_terms set note = 'Admin note' where id = '11000000-0000-4000-8000-000000000001'$$,
                   'DB16 an admin can set a message and a note');
select tests.ok((select count(*) from public.audit_log where table_name = 'meeting_guests' and action = 'update'
                   and row_id = '13000000-0000-4000-8000-000000000001' and 'message' = any (changed_columns)) = 1
            and (select count(*) from public.audit_log where table_name = 'officer_terms' and action = 'update'
                   and row_id = '11000000-0000-4000-8000-000000000001' and 'note' = any (changed_columns)) = 1,
                'DB16 setting a message or a note is written to the audit log (column names only)');
select tests.ok((select count(*) from public.audit_log where changed_columns::text like '%Admin message%' or changed_columns::text like '%Admin note%') = 0,
                'DB16 the audit log never holds the message or note text');
select tests.as_user(tests.user_id());
do $$ declare n bigint; m bigint; begin
  update public.meeting_guests set message = 'x'; get diagnostics n = row_count;
  update public.officer_terms set note = 'x'; get diagnostics m = row_count;
  perform tests.ok(n = 0 and m = 0, 'DB16 a non-admin cannot set a message or a note');
end $$;
select tests.as_anon();
select tests.throws($$update public.meeting_guests set message = 'x'$$, '42501', 'DB16 anon cannot set a message');
select tests.throws($$update public.officer_terms set note = 'x'$$, '42501', 'DB16 anon cannot set a note');
select tests.as_owner();
rollback;
