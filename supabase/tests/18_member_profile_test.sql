-- DB21 Member login: a member reads and changes only their own profile
-- through member_my_profile() and member_update_profile(). Only the bio
-- and the four consent flags can change; every change is audited with
-- the member as the actor. Invented people and example.test emails only.

-- Logins for the tests: Bala and Ezhil are members with a login; Asha
-- has a login and a photo path in public-media. tests.user_id() has a
-- login but no people row.
create or replace function tests.member_a() returns uuid language sql immutable
  as $$ select '00000000-0000-4000-a000-00000000c001'::uuid $$;
create or replace function tests.member_b() returns uuid language sql immutable
  as $$ select '00000000-0000-4000-a000-00000000c002'::uuid $$;
create or replace function tests.member_c() returns uuid language sql immutable
  as $$ select '00000000-0000-4000-a000-00000000c003'::uuid $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into auth.users (id, email) values
  (tests.member_a(), 'bala.member@example.test'),
  (tests.member_b(), 'ezhil.member@example.test'),
  (tests.member_c(), 'asha.member@example.test');
update public.people set auth_user_id = tests.member_a() where id = '10000000-0000-4000-8000-000000000002';
update public.people set auth_user_id = tests.member_b() where id = '10000000-0000-4000-8000-000000000005';
update public.people set auth_user_id = tests.member_c() where id = '10000000-0000-4000-8000-000000000001';

-- Rights: anon cannot call either function; authenticated can; no new table rights.
do $$
begin
  perform tests.ok(not has_function_privilege('anon', 'public.member_my_profile()', 'execute'),
                   'DB21 anon cannot execute member_my_profile');
  perform tests.ok(not has_function_privilege('anon', 'public.member_update_profile(text, boolean, boolean, boolean, boolean)', 'execute'),
                   'DB21 anon cannot execute member_update_profile');
  perform tests.ok(has_function_privilege('authenticated', 'public.member_my_profile()', 'execute')
               and has_function_privilege('authenticated', 'public.member_update_profile(text, boolean, boolean, boolean, boolean)', 'execute'),
                   'DB21 authenticated can execute both member functions');
  perform tests.ok(not has_function_privilege('public', 'public.member_my_profile()', 'execute')
               and not has_function_privilege('public', 'public.member_update_profile(text, boolean, boolean, boolean, boolean)', 'execute'),
                   'DB21 public has no execute right on the member functions');
  perform tests.ok((select bool_and(p.prosecdef) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                     where s.nspname = 'public' and p.proname in ('member_my_profile', 'member_update_profile')),
                   'DB21 both member functions are SECURITY DEFINER');
end $$;

begin;
select tests.as_anon();
select tests.throws($$select * from public.member_my_profile()$$, '42501', 'DB21 anon calling member_my_profile is refused');
select tests.throws($$select public.member_update_profile('x', true, true, true, true)$$, '42501',
                    'DB21 anon calling member_update_profile is refused');
rollback;

-- A login with no linked person: no profile, and a clear error on save.
begin;
do $$
declare before text;
begin
  select string_agg(to_jsonb(p)::text, '|' order by id) into before from public.people p;
  perform tests.as_user(tests.user_id());
  perform tests.ok(tests.cnt('select * from public.member_my_profile()') = 0,
                   'DB21 an unlinked login reads no profile');
  perform tests.throws($q$select public.member_update_profile('Bio', true, true, true, true)$q$, 'PT404',
                       'DB21 an unlinked login saving gets PT404 no_linked_person', 'no_linked_person');
  perform tests.as_owner();
  perform tests.ok((select string_agg(to_jsonb(p)::text, '|' order by id) from public.people p) = before,
                   'DB21 an unlinked login changed no person');
end $$;
rollback;

-- Member A reads only their own row.
begin;
do $$
declare r record; n bigint;
begin
  perform tests.as_user(tests.member_a());
  select count(*) into n from public.member_my_profile();
  perform tests.ok(n = 1, 'DB21 a member reads exactly one profile', n::text);
  select * into r from public.member_my_profile();
  perform tests.ok(r.id = '10000000-0000-4000-8000-000000000002' and r.full_name = 'Bala Placeholder',
                   'DB21 the profile is the member''s own row', r.id::text);
  perform tests.ok(r.bio = 'Bio B' and r.phone = '+91 00000 00002' and r.email = 'bala@example.test',
                   'DB21 the member sees their own bio, phone and email on file');
  perform tests.ok(r.consent_profile and not r.consent_photo and not r.consent_phone and not r.consent_email,
                   'DB21 the member sees their own four consent flags');
  perform tests.ok(r.has_photo, 'DB21 has_photo is true when a photo path is set');
  perform tests.ok(to_jsonb(r) - array['id', 'full_name', 'bio', 'phone', 'email', 'consent_profile', 'consent_photo',
                                       'consent_phone', 'consent_email', 'has_photo'] = '{}'::jsonb,
                   'DB21 the profile has no other columns (no photo path, kind or login id)', (to_jsonb(r))::text);
  -- the table itself stays closed to a member
  perform tests.ok(tests.cnt('select * from public.people') = 0, 'DB21 a member still reads no people rows directly');

  perform tests.as_user(tests.member_b());
  select * into r from public.member_my_profile();
  perform tests.ok(r.id = '10000000-0000-4000-8000-000000000005' and not r.has_photo,
                   'DB21 another member reads their own row, has_photo false without a photo');
end $$;
rollback;

-- Member A saves: only bio and consent flags change, on their own row; audited.
begin;
do $$
declare
  before_b text; before_a jsonb; after_a jsonb; a record; n_before bigint;
  admin_cols constant text[] := array['id', 'full_name', 'phone', 'email', 'kind', 'photo_path', 'auth_user_id', 't360_name', 'created_at'];
  col text;
begin
  select to_jsonb(p)::text into before_b from public.people p where id = '10000000-0000-4000-8000-000000000005';
  select to_jsonb(p) into before_a from public.people p where id = '10000000-0000-4000-8000-000000000002';
  select count(*) into n_before from public.audit_log;

  perform tests.as_user(tests.member_a());
  perform public.member_update_profile('  A new bio for Bala  ', true, false, true, false);
  perform tests.as_owner();

  select to_jsonb(p) into after_a from public.people p where id = '10000000-0000-4000-8000-000000000002';
  perform tests.ok(after_a ->> 'bio' = 'A new bio for Bala', 'DB21 the member''s bio is saved, trimmed', after_a ->> 'bio');
  perform tests.ok((after_a ->> 'consent_phone')::boolean and (after_a ->> 'consent_profile')::boolean
               and not (after_a ->> 'consent_photo')::boolean and not (after_a ->> 'consent_email')::boolean,
                   'DB21 the member''s consent flags are saved');
  foreach col in array admin_cols loop
    perform tests.ok((after_a -> col) is not distinct from (before_a -> col),
                     'DB21 a member save leaves ' || col || ' unchanged');
  end loop;
  perform tests.ok((select to_jsonb(p)::text from public.people p where id = '10000000-0000-4000-8000-000000000005') = before_b,
                   'DB21 a member save leaves another member''s row unchanged');
  perform tests.ok((select count(*) from public.audit_log) = n_before + 1, 'DB21 a member save writes one audit row');
  select * into a from public.audit_log order by at desc, id limit 1;
  perform tests.ok(a.actor = tests.member_a() and a.table_name = 'people' and a.action = 'update'
               and a.row_id = '10000000-0000-4000-8000-000000000002',
                   'DB21 the audit row names the member as actor and their row');
  perform tests.ok(a.changed_columns = array['bio', 'consent_phone'],
                   'DB21 the audit row lists exactly the changed columns', array_to_string(a.changed_columns, ','));

  -- saving the same values again changes nothing and adds no audit row
  perform tests.as_user(tests.member_a());
  perform public.member_update_profile('A new bio for Bala', true, false, true, false);
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.audit_log) = n_before + 1, 'DB21 saving the same values adds no audit row');
end $$;
rollback;

-- Bio checks, the same limit as the table (2000 characters); blank means none.
begin;
do $$
begin
  perform tests.as_user(tests.member_a());
  perform tests.throws(format('select public.member_update_profile(%L, true, false, false, false)', repeat('x', 2001)),
                       'PT400', 'DB21 a bio over 2000 characters is refused', 'bio_too_long');
  perform tests.lives(format('select public.member_update_profile(%L, true, false, false, false)', repeat('é', 2000)),
                      'DB21 a bio of exactly 2000 characters is accepted');
  perform public.member_update_profile(E'  \n\t ', true, false, false, false);
  perform tests.ok((select bio from public.member_my_profile()) is null, 'DB21 a blank bio is saved as none');
  perform public.member_update_profile(null, true, false, false, false);
  perform tests.ok((select bio from public.member_my_profile()) is null, 'DB21 a null bio is saved as none');
  perform tests.throws($q$select public.member_update_profile('Bio', null, false, false, false)$q$, 'PT400',
                       'DB21 a missing consent value is refused', 'invalid_input');
  perform tests.throws($q$select public.member_update_profile('Bio', true, false, false, null)$q$, 'PT400',
                       'DB21 a missing email consent value is refused', 'invalid_input');
end $$;
rollback;

-- A member cannot change people rows directly, theirs or another's.
begin;
do $$
declare before text;
begin
  select string_agg(to_jsonb(p)::text, '|' order by id) into before from public.people p;
  perform tests.as_user(tests.member_a());
  update public.people set full_name = 'Hacked', consent_profile = true where id = '10000000-0000-4000-8000-000000000002';
  update public.people set bio = 'Hacked', consent_profile = false where id = '10000000-0000-4000-8000-000000000005';
  update public.people set auth_user_id = tests.member_a() where id = '10000000-0000-4000-8000-000000000003';
  perform tests.throws($q$insert into public.people (full_name, auth_user_id) values ('Fake Me', '00000000-0000-4000-a000-00000000c001')$q$,
                       '42501', 'DB21 a member cannot insert a people row');
  perform tests.as_owner();
  perform tests.ok((select string_agg(to_jsonb(p)::text, '|' order by id) from public.people p) = before,
                   'DB21 direct updates by a member change no row (own or other)');
end $$;
rollback;

-- Photo consent follows the same rule as an admin edit: while the photo
-- file is in public-media, turning photo or profile consent off is
-- refused (PT409); it can be turned off once ExCom has moved the file.
begin;
insert into storage.objects (bucket_id, name) values ('public-media', 'people/asha.jpg');
select tests.as_user(tests.member_c());
select tests.throws($$select public.member_update_profile('Bio A', true, false, true, true)$$, 'PT409',
                    'DB21 a member turning photo consent off while the photo is public is refused',
                    'move_or_delete_public_file_first');
select tests.throws($$select public.member_update_profile('Bio A', false, true, true, true)$$, 'PT409',
                    'DB21 a member turning profile consent off while the photo is public is refused',
                    'move_or_delete_public_file_first');
select tests.lives($$select public.member_update_profile('A new bio for Asha', true, true, false, false)$$,
                   'DB21 other changes still work while the photo is public');
select tests.ok((select bio = 'A new bio for Asha' and not consent_phone from public.member_my_profile()),
                'DB21 those other changes are saved');
select tests.as_owner();
update storage.objects set bucket_id = 'private-media' where bucket_id = 'public-media' and name = 'people/asha.jpg';
update public.people set photo_path = 'private-media/people/asha.jpg' where id = '10000000-0000-4000-8000-000000000001';
select tests.as_user(tests.member_c());
select tests.lives($$select public.member_update_profile('Bio A', true, false, true, true)$$,
                   'DB21 photo consent can be turned off once the file has left public-media');
rollback;

-- With a public-media path but no file there, the table check still
-- holds (people_public_photo_needs_consent), as for an admin.
begin;
select tests.as_user(tests.member_c());
select tests.throws($$select public.member_update_profile('Bio A', true, false, true, true)$$, '23514',
                    'DB21 photo consent cannot go off while the path names public-media', 'people_public_photo_needs_consent');
rollback;
