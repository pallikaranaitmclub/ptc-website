-- DB18 Role board (20261211090000_role_board.sql).
-- T360 meetings and roles copied into the site by one write door,
-- public.t360_apply_snapshot(secret, snapshot), and read by one door,
-- public.public_meeting_roles(number). Fixtures: T360 meeting
-- e360...0001 on 2099-03-01 (the India date of site meeting 150) with a
-- booked Toastmaster of the Day linked to Asha (t360_name 'Asha Testperson')
-- and an open General Evaluator; one ok sync run an hour ago.
-- All names are invented. The sync secret below is a test value.

-- ---------------------------------------------------------------------
-- Helpers for this file.
-- ---------------------------------------------------------------------
create function tests.rb_secret() returns text language sql immutable
  as $$ select 'test-t360-secret-not-real' $$;

create function tests.rb_url(p_number int, p_id text) returns text language sql immutable
  as $$ select 'https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/' || p_number || '/' || p_id $$;

-- The base snapshot: two meetings, five roles.
--   M1 e360...0011, 2099-03-08, #160: Toastmaster of the Day booked by
--     '  KAVYA   inventedname ' (Kavya, consent on), General Evaluator open
--     (with a stray assigned_to), Timer booked by 'lalit  noconsent'
--     (Lalit, consent off).
--   M2 e360...0012, 2099-03-15, #161: Grammarian open, Ah Counter booked by
--     an unlinked T360 name.
create function tests.rb_snap() returns jsonb language sql immutable as $$
  select jsonb_build_object('meetings', jsonb_build_array(
    jsonb_build_object(
      't360_meeting_id', 'e3600000-0000-4000-8000-000000000011', 'date', '2099-03-08', 'number', 160,
      'start_time', '16:00', 'end_time', '18:00:00',
      'agenda_url', tests.rb_url(160, 'e3600000-0000-4000-8000-000000000011'),
      'roles', jsonb_build_array(
        jsonb_build_object('t360_role_id', 'e3610000-0000-4000-8000-000000000011', 'role', '  Toastmaster   of the Day ',
                           'classification', 'Key  roles', 'status', 'booked', 'assigned_to', '  KAVYA   inventedname '),
        jsonb_build_object('t360_role_id', 'e3610000-0000-4000-8000-000000000012', 'role', 'General Evaluator',
                           'classification', null, 'status', 'open', 'assigned_to', 'Stray Name'),
        jsonb_build_object('t360_role_id', 'e3610000-0000-4000-8000-000000000013', 'role', 'Timer',
                           'classification', 'Tag roles', 'status', 'booked', 'assigned_to', 'lalit  noconsent'))),
    jsonb_build_object(
      't360_meeting_id', 'e3600000-0000-4000-8000-000000000012', 'date', '2099-03-15', 'number', null,
      'start_time', null, 'end_time', null, 'agenda_url', null,
      'roles', jsonb_build_array(
        jsonb_build_object('t360_role_id', 'e3610000-0000-4000-8000-000000000021', 'role', 'Grammarian',
                           'classification', 'Tag roles', 'status', 'open', 'assigned_to', null),
        jsonb_build_object('t360_role_id', 'e3610000-0000-4000-8000-000000000022', 'role', 'Ah Counter',
                           'status', 'booked', 'assigned_to', 'Unlinked Personname')))))
$$;

-- A fingerprint of everything the door may change (not the run log).
create function tests.rb_state() returns text language sql as $$
  select md5(coalesce((select string_agg(to_jsonb(t)::text, '|' order by t.t360_meeting_id) from public.t360_meetings t), '')
          || coalesce((select string_agg(to_jsonb(r)::text, '|' order by r.t360_role_id) from public.meeting_roles r), '')
          || (select count(*) from public.audit_log)::text)
$$;

-- Call the door as anon, the way the sync job does over PostgREST.
create function tests.rb_call(p_secret text, p_snap jsonb) returns jsonb language plpgsql as $$
declare res jsonb;
begin
  perform tests.as_anon();
  res := public.t360_apply_snapshot(p_secret, p_snap);
  perform tests.as_owner();
  return res;
end $$;

-- A refused snapshot: the door answers {"ok":false,"error":code}, nothing
-- changes, and one refused run row with that code is kept.
create function tests.rb_refused(p_snap jsonb, p_code text, p_name text) returns void language plpgsql as $$
declare before_state text; before_runs bigint; res jsonb; run record;
begin
  before_state := tests.rb_state();
  before_runs := (select count(*) from public.t360_sync_runs);
  res := tests.rb_call(tests.rb_secret(), p_snap);
  perform tests.ok(res = jsonb_build_object('ok', false, 'error', p_code),
                   'DB18 refused: ' || p_name || ' (' || p_code || ')', coalesce(res::text, 'null'));
  perform tests.ok(tests.rb_state() = before_state, 'DB18 refused: ' || p_name || ' changes nothing');
  select * into run from public.t360_sync_runs order by id desc limit 1;
  perform tests.ok((select count(*) from public.t360_sync_runs) = before_runs + 1
                   and run.outcome = 'refused' and run.error_code = p_code
                   and run.meetings = 0 and run.roles = 0,
                   'DB18 refused: ' || p_name || ' keeps one refused run row', to_jsonb(run)::text);
end $$;

-- Replace one key of a meeting or role in the base snapshot.
create function tests.rb_meeting(p_snap jsonb, p_i int, p_key text, p_value jsonb) returns jsonb
language sql immutable as $$ select jsonb_set(p_snap, array['meetings', p_i::text, p_key], p_value, true) $$;
create function tests.rb_role(p_snap jsonb, p_m int, p_r int, p_key text, p_value jsonb) returns jsonb
language sql immutable as $$ select jsonb_set(p_snap, array['meetings', p_m::text, 'roles', p_r::text, p_key], p_value, true) $$;

-- Invented people for linking: Kavya (profile consent on), Lalit (off).
insert into public.people (id, full_name, consent_profile, t360_name) values
  ('10000000-0000-4000-8000-0000000000c1', 'Kavya Inventedname', true,  'KAVYA inventedname'),
  ('10000000-0000-4000-8000-0000000000c2', 'Lalit Noconsent',    false, 'Lalit Noconsent');

-- ---------------------------------------------------------------------
-- (a) Tables, columns and checks.
-- ---------------------------------------------------------------------
select tests.ok(
  (select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || case when a.attnotnull then ' not null' else '' end, ', ' order by a.attnum)
     from pg_attribute a where a.attrelid = 'public.t360_meetings'::regclass and a.attnum > 0 and not a.attisdropped)
  = 't360_meeting_id uuid not null, meeting_date date not null, t360_number integer, start_time time without time zone, end_time time without time zone, agenda_url text, created_at timestamp with time zone not null, updated_at timestamp with time zone not null',
  'DB18 t360_meetings has the contract columns');
select tests.ok(
  (select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || case when a.attnotnull then ' not null' else '' end, ', ' order by a.attnum)
     from pg_attribute a where a.attrelid = 'public.meeting_roles'::regclass and a.attnum > 0 and not a.attisdropped)
  = 'id uuid not null, t360_role_id uuid not null, t360_meeting_id uuid not null, role_name text not null, classification text, status text not null, t360_name text, person_id uuid, created_at timestamp with time zone not null, updated_at timestamp with time zone not null, speech_title text, pathways_path text, pathways_level integer, project text',
  'DB18 meeting_roles has the contract columns');
select tests.ok(
  (select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || case when a.attnotnull then ' not null' else '' end, ', ' order by a.attnum)
     from pg_attribute a where a.attrelid = 'public.t360_sync_runs'::regclass and a.attnum > 0 and not a.attisdropped)
  = 'id bigint not null, ran_at timestamp with time zone not null, outcome text not null, meetings integer not null, roles integer not null, error_code text',
  'DB18 t360_sync_runs has the contract columns');
select tests.ok((select attidentity from pg_attribute where attrelid = 'public.t360_sync_runs'::regclass and attname = 'id') = 'a',
                'DB18 t360_sync_runs.id is generated always as identity');
select tests.ok(
  (select format_type(atttypid, atttypmod) = 'text' and not attnotnull from pg_attribute
    where attrelid = 'public.people'::regclass and attname = 't360_name' and not attisdropped),
  'DB18 people.t360_name is text and may be empty');
select tests.ok(
  (select relrowsecurity from pg_class where oid = 'public.t360_meetings'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.meeting_roles'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.t360_sync_runs'::regclass),
  'DB18 RLS is on for the three new tables');
select tests.ok(
  exists (select 1 from pg_trigger where tgrelid = 'public.t360_meetings'::regclass and tgname = 'audit_row_change')
  and exists (select 1 from pg_trigger where tgrelid = 'public.meeting_roles'::regclass and tgname = 'audit_row_change')
  and exists (select 1 from pg_trigger where tgrelid = 'public.t360_meetings'::regclass and tgname = 'set_updated_at')
  and exists (select 1 from pg_trigger where tgrelid = 'public.meeting_roles'::regclass and tgname = 'set_updated_at')
  and not exists (select 1 from pg_trigger where tgrelid = 'public.t360_sync_runs'::regclass and not tgisinternal),
  'DB18 t360_meetings and meeting_roles have the audit and updated_at triggers; t360_sync_runs has none');
select tests.ok(
  (select array_agg(polname::text || ':' || polcmd::text order by polname) from pg_policy where polrelid = 'public.t360_sync_runs'::regclass)
    = array['admin_select:r']
  and (select array_agg(polname::text || ':' || polcmd::text) from pg_policy where polrelid = 'public.t360_meetings'::regclass) = array['admin_all:*']
  and (select array_agg(polname::text || ':' || polcmd::text) from pg_policy where polrelid = 'public.meeting_roles'::regclass) = array['admin_all:*'],
  'DB18 policies: admin_all on t360_meetings and meeting_roles, admin_select only on t360_sync_runs');
select tests.ok(
  not has_table_privilege('anon', 'public.t360_sync_runs', 'select,insert,update,delete')
  and has_table_privilege('authenticated', 'public.t360_sync_runs', 'select')
  and not has_table_privilege('authenticated', 'public.t360_sync_runs', 'insert,update,delete,truncate'),
  'DB18 t360_sync_runs: authenticated holds select only (RLS lets admins through), anon nothing');

-- Checks on the columns.
begin;
select tests.throws($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, t360_name)
  values (gen_random_uuid(), 'e3600000-0000-4000-8000-000000000001', 'Timer', 'open', 'Someone')$$,
  '23514', 'DB18 an open role cannot hold a T360 name');
select tests.throws($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status)
  values (gen_random_uuid(), 'e3600000-0000-4000-8000-000000000001', 'Timer', 'waitlist')$$,
  '23514', 'DB18 a role status other than open or booked is refused');
select tests.throws($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status)
  values (gen_random_uuid(), 'e3600000-0000-4000-8000-000000000001', '   ', 'open')$$,
  '23514', 'DB18 a blank role name is refused');
select tests.throws($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status)
  values (gen_random_uuid(), 'e3600000-0000-4000-8000-000000000001', repeat('r', 81), 'open')$$,
  '23514', 'DB18 a role name of 81 characters is refused');
select tests.throws($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status)
  values (gen_random_uuid(), 'e3600000-0000-4000-8000-000000000001', E'Timer\nline', 'open')$$,
  '23514', 'DB18 a role name with a control character is refused');
select tests.throws($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status)
  values (gen_random_uuid(), 'e3600000-0000-4000-8000-000000000001', E'Timer \u202Eremit', 'open')$$,
  '23514', 'DB18 a role name with a bidi override is refused');
select tests.throws($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, classification)
  values (gen_random_uuid(), 'e3600000-0000-4000-8000-000000000001', 'Timer', 'open', E'Tag\u200Broles')$$,
  '23514', 'DB18 a classification with a zero-width space is refused');
select tests.throws($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, t360_name)
  values (gen_random_uuid(), 'e3600000-0000-4000-8000-000000000001', 'Timer', 'booked', E'Kavya\u2066Inventedname\u2069')$$,
  '23514', 'DB18 a T360 name with a bidi isolate is refused');
select tests.throws($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, t360_name)
  values (gen_random_uuid(), 'e3600000-0000-4000-8000-000000000001', 'Timer', 'booked', repeat('n', 101))$$,
  '23514', 'DB18 a T360 name of 101 characters is refused');
select tests.throws($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, classification)
  values (gen_random_uuid(), 'e3600000-0000-4000-8000-000000000001', 'Timer', 'open', repeat('c', 81))$$,
  '23514', 'DB18 a classification of 81 characters is refused');
select tests.throws($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status)
  values ('e3610000-0000-4000-8000-000000000001', 'e3600000-0000-4000-8000-000000000001', 'Timer', 'open')$$,
  '23505', 'DB18 a T360 role id is unique');
select tests.throws($$insert into public.t360_meetings (t360_meeting_id, meeting_date, agenda_url)
  values (gen_random_uuid(), '2099-05-01', 'https://evil.example/weblogin/pallikaranai-toastmasters-club/agenda/1/e3600000-0000-4000-8000-000000000001')$$,
  '23514', 'DB18 an agenda link off the T360 club agenda pattern is refused');
select tests.throws($$insert into public.t360_meetings (t360_meeting_id, meeting_date, t360_number) values (gen_random_uuid(), '2099-05-01', 0)$$,
  '23514', 'DB18 a T360 meeting number must be positive');
select tests.lives($$insert into public.t360_meetings (t360_meeting_id, meeting_date) values (gen_random_uuid(), '2099-03-01')$$,
  'DB18 two T360 meetings may share a date (the read door shows neither)');
select tests.lives($$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, t360_name)
  values (gen_random_uuid(), 'e3600000-0000-4000-8000-000000000001', 'Timer 🎉 ' || repeat('r', 72), 'booked', repeat('名', 100))$$,
  'DB18 80-character role names and 100-character T360 names (any script, emoji) are accepted');
rollback;

-- people.t360_name: unique ignoring case and extra spaces; checked.
begin;
select tests.throws($$insert into public.people (full_name, t360_name) values ('Copy Person', '  kavya    INVENTEDNAME ')$$,
  '23505', 'DB18 people.t360_name is unique ignoring case and extra spaces');
select tests.lives($$insert into public.people (full_name, t360_name) values ('Other Person', 'Kavya Inventedname Two')$$,
  'DB18 a different T360 name is accepted');
select tests.lives($$insert into public.people (full_name) values ('No Name One'), ('No Name Two')$$,
  'DB18 many people may have no T360 name');
select tests.throws($$insert into public.people (full_name, t360_name) values ('Long Name', repeat('n', 101))$$,
  '23514', 'DB18 a T360 name of 101 characters is refused');
select tests.throws($$insert into public.people (full_name, t360_name) values ('Ctrl Name', E'Ctrl\tName')$$,
  '23514', 'DB18 a T360 name with a control character is refused');
select tests.throws($$insert into public.people (full_name, t360_name) values ('Bidi Name', E'Kavya\u202EemaN')$$,
  '23514', 'DB18 a person''s T360 name with a bidi override is refused');
select tests.throws($$insert into public.people (full_name, t360_name) values ('Mark Name', E'Kavya\u200FName')$$,
  '23514', 'DB18 a person''s T360 name with a direction mark is refused');
rollback;

-- Audit rows for a T360 meeting name the meeting by its T360 id.
begin;
insert into public.t360_meetings (t360_meeting_id, meeting_date) values ('e3600000-0000-4000-8000-0000000000b1', '2099-06-07');
select tests.ok(exists (select 1 from public.audit_log where table_name = 't360_meetings'
                         and row_id = 'e3600000-0000-4000-8000-0000000000b1' and action = 'insert'),
                'DB18 an audit row for t360_meetings carries the T360 meeting id as row_id');
rollback;

-- ---------------------------------------------------------------------
-- (b) Rights on the two doors.
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  select p.prosecdef, p.provolatile, p.proconfig into r from pg_proc p
   where p.oid = 'public.t360_apply_snapshot(text, jsonb)'::regprocedure;
  perform tests.ok(r.prosecdef and r.provolatile = 'v' and r.proconfig = array['search_path=""'],
                   'DB18 t360_apply_snapshot is VOLATILE SECURITY DEFINER with an empty search_path', r::text);
  perform tests.ok(has_function_privilege('anon', 'public.t360_apply_snapshot(text, jsonb)', 'execute'),
                   'DB18 anon may execute t360_apply_snapshot');
  perform tests.ok(not has_function_privilege('authenticated', 'public.t360_apply_snapshot(text, jsonb)', 'execute'),
                   'DB18 authenticated may not execute t360_apply_snapshot');
  perform tests.ok(not exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                                where p.oid = 'public.t360_apply_snapshot(text, jsonb)'::regprocedure and a.grantee = 0),
                   'DB18 PUBLIC has no rights on t360_apply_snapshot');
  perform tests.ok(pg_get_function_result('public.t360_apply_snapshot(text, jsonb)'::regprocedure) = 'jsonb',
                   'DB18 t360_apply_snapshot returns jsonb');

  select p.prosecdef, p.provolatile, p.proconfig into r from pg_proc p
   where p.oid = 'public.public_meeting_roles(integer)'::regprocedure;
  perform tests.ok(r.prosecdef and r.provolatile = 's' and r.proconfig = array['search_path=""'],
                   'DB18 public_meeting_roles is STABLE SECURITY DEFINER with an empty search_path', r::text);
  perform tests.ok(has_function_privilege('anon', 'public.public_meeting_roles(integer)', 'execute')
               and has_function_privilege('authenticated', 'public.public_meeting_roles(integer)', 'execute')
               and has_function_privilege('service_role', 'public.public_meeting_roles(integer)', 'execute'),
                   'DB18 anon, authenticated and service_role may execute public_meeting_roles');
  perform tests.ok(not exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                                where p.oid = 'public.public_meeting_roles(integer)'::regprocedure and a.grantee = 0),
                   'DB18 PUBLIC has no rights on public_meeting_roles');
  perform tests.ok(pg_get_function_result('public.public_meeting_roles(integer)'::regprocedure)
                     = 'TABLE(role_name text, classification text, status text, display_name text, agenda_url text, last_synced_at timestamp with time zone)',
                   'DB18 public_meeting_roles returns the contract columns (no t360_name)');
end $$;

begin;
select tests.as_user(tests.user_id());
select tests.throws($$select public.t360_apply_snapshot('test-t360-secret-not-real', '{"meetings":[]}')$$,
                    '42501', 'DB18 a logged-in user cannot call t360_apply_snapshot');
select tests.as_user(tests.admin_id());
select tests.throws($$select public.t360_apply_snapshot('test-t360-secret-not-real', '{"meetings":[]}')$$,
                    '42501', 'DB18 an admin session cannot call t360_apply_snapshot either');
select tests.as_owner();
rollback;

-- ---------------------------------------------------------------------
-- (c) The secret. Every refusal keeps its run row and changes nothing.
-- ---------------------------------------------------------------------
-- No hash configured: fail closed.
do $$
declare s text := tests.rb_state(); res jsonb; run record;
begin
  res := tests.rb_call(tests.rb_secret(), tests.rb_snap());
  select * into run from public.t360_sync_runs order by id desc limit 1;
  perform tests.ok(res = '{"ok": false, "error": "bad_secret"}'::jsonb, 'DB18 no configured sync hash: refused with bad_secret', res::text);
  perform tests.ok(run.outcome = 'unauthorized' and run.error_code = 'bad_secret' and run.meetings = 0 and run.roles = 0,
                   'DB18 no configured sync hash: an unauthorized run row is kept', to_jsonb(run)::text);
  perform tests.ok(tests.rb_state() = s, 'DB18 no configured sync hash: nothing changed');
end $$;

-- The forms gate secret is not the sync secret.
insert into private.app_secrets (name, secret_hash)
values ('form_gate', encode(sha256(convert_to('test-gate-secret-not-real', 'UTF8')), 'hex'));
insert into private.app_secrets (name, secret_hash)
values ('t360_sync', encode(sha256(convert_to('test-t360-secret-not-real', 'UTF8')), 'hex'));

do $$
declare s text := tests.rb_state(); n bigint := (select count(*) from public.t360_sync_runs); res jsonb; secret text;
begin
  foreach secret in array array['wrong-secret', '', 'test-gate-secret-not-real', 'TEST-T360-SECRET-NOT-REAL', 'test-t360-secret-not-real '] loop
    res := tests.rb_call(secret, tests.rb_snap());
    perform tests.ok(res = '{"ok": false, "error": "bad_secret"}'::jsonb,
                     format('DB18 secret %L is refused with bad_secret', secret), res::text);
  end loop;
  res := tests.rb_call(null, tests.rb_snap());
  perform tests.ok(res = '{"ok": false, "error": "bad_secret"}'::jsonb, 'DB18 a null secret is refused with bad_secret', res::text);
  perform tests.ok((select count(*) from public.t360_sync_runs) = n + 6
               and (select bool_and(outcome = 'unauthorized' and error_code = 'bad_secret')
                      from (select * from public.t360_sync_runs order by id desc limit 6) x),
                   'DB18 every bad secret keeps one unauthorized run row');
  perform tests.ok(tests.rb_state() = s, 'DB18 bad secrets changed nothing');
end $$;
select tests.ok(tests.rb_call('wrong-secret', 'null'::jsonb) = '{"ok": false, "error": "bad_secret"}'::jsonb,
                'DB18 the secret is checked before the snapshot');

-- ---------------------------------------------------------------------
-- (d) Refusals: the whole snapshot or nothing.
-- ---------------------------------------------------------------------
do $$
declare
  b jsonb := tests.rb_snap();
  many jsonb;
  roles81 jsonb;
begin
  -- shape
  perform tests.rb_refused(null, 'bad_shape', 'a null snapshot');
  perform tests.rb_refused('[]', 'bad_shape', 'a snapshot that is an array');
  perform tests.rb_refused('"meetings"', 'bad_shape', 'a snapshot that is a string');
  perform tests.rb_refused('{}', 'bad_shape', 'a snapshot without meetings');
  perform tests.rb_refused('{"meetings":{}}', 'bad_shape', 'meetings that is not an array');
  perform tests.rb_refused('{"meetings":[1]}', 'bad_shape', 'a meeting that is not an object');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'roles', '{}'), 'bad_shape', 'roles that is not an array');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'roles', '["Timer"]'), 'bad_shape', 'a role that is not an object');
  -- counts
  select jsonb_build_object('meetings', jsonb_agg(jsonb_build_object(
           't360_meeting_id', format('e3600000-0000-4000-8000-%s', lpad(i::text, 12, '9')),
           'date', ('2099-06-01'::date + i * 7)::text,
           'roles', jsonb_build_array(jsonb_build_object('t360_role_id', format('e3610000-0000-4000-8000-%s', lpad(i::text, 12, '9')),
                                                         'role', 'Timer', 'status', 'open')))))
    into many from generate_series(1, 11) i;
  perform tests.rb_refused(many, 'too_many_meetings', 'eleven meetings');
  select jsonb_agg(jsonb_build_object('t360_role_id', format('e3610000-0000-4000-8000-%s', lpad(i::text, 12, '8')),
                                      'role', 'Table Topics Speaker ' || i, 'status', 'open'))
    into roles81 from generate_series(1, 81) i;
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'roles', roles81), 'too_many_roles', 'a meeting with 81 roles');
  perform tests.rb_refused(tests.rb_meeting(b, 1, 'roles', '[]'), 'no_roles', 'a meeting with no roles');
  perform tests.rb_refused(b #- '{meetings,1,roles}', 'bad_shape', 'a meeting without roles');
  -- ids
  perform tests.rb_refused(tests.rb_meeting(b, 0, 't360_meeting_id', '"not-a-uuid"'), 'bad_id', 'a meeting id that is not a uuid');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 't360_meeting_id', '12'), 'bad_id', 'a meeting id that is a number');
  perform tests.rb_refused(b #- '{meetings,0,t360_meeting_id}', 'bad_id', 'a meeting without an id');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 't360_role_id', '"e3610000-0000-4000-8000-00000000001"'), 'bad_id', 'a role id one digit short');
  perform tests.rb_refused(tests.rb_meeting(b, 1, 't360_meeting_id', '"e3600000-0000-4000-8000-000000000011"'),
                           'duplicate_meeting_id', 'two meetings with the same id');
  perform tests.rb_refused(tests.rb_role(b, 1, 0, 't360_role_id', '"e3610000-0000-4000-8000-000000000011"'),
                           'duplicate_role_id', 'one role id in two meetings');
  perform tests.rb_refused(tests.rb_role(b, 0, 2, 't360_role_id', '"E3610000-0000-4000-8000-000000000011"'),
                           'duplicate_role_id', 'one role id twice in a meeting (any case)');
  -- dates and times
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'date', '"2099-02-30"'), 'bad_date', 'a date that does not exist');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'date', '"8 Mar 2099"'), 'bad_date', 'a date not in YYYY-MM-DD');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'date', 'null'), 'bad_date', 'a missing date');
  perform tests.rb_refused(tests.rb_meeting(b, 1, 'date', '"2099-03-08"'), 'duplicate_date', 'two meetings on one date');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'start_time', '"25:00"'), 'bad_time', 'a start time of 25:00');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'end_time', '"6 PM"'), 'bad_time', 'an end time not in HH:MM');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'start_time', '1600'), 'bad_time', 'a start time that is a number');
  -- number
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'number', '0'), 'bad_number', 'meeting number 0');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'number', '-3'), 'bad_number', 'a negative meeting number');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'number', '1.5'), 'bad_number', 'a fractional meeting number');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'number', '"160"'), 'bad_number', 'a meeting number given as text');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'number', '99999999999'), 'bad_number', 'a meeting number too big for the column');
  -- agenda link
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'agenda_url', to_jsonb('https://evil.example/weblogin/pallikaranai-toastmasters-club/agenda/160/e3600000-0000-4000-8000-000000000011'::text)),
                           'bad_agenda_url', 'an agenda link on another site');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'agenda_url', to_jsonb('http://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/160/e3600000-0000-4000-8000-000000000011'::text)),
                           'bad_agenda_url', 'an agenda link over http');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'agenda_url', to_jsonb('https://app.t360.in/weblogin/other-club/agenda/160/e3600000-0000-4000-8000-000000000011'::text)),
                           'bad_agenda_url', 'an agenda link of another club');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'agenda_url', to_jsonb(tests.rb_url(160, 'e3600000-0000-4000-8000-000000000011') || '?next=https://evil.example')),
                           'bad_agenda_url', 'an agenda link with anything after the id');
  perform tests.rb_refused(tests.rb_meeting(b, 0, 'agenda_url', '5'), 'bad_agenda_url', 'an agenda link that is a number');
  -- role text
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'role', '"   "'), 'bad_role', 'a blank role name');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'role', 'null'), 'bad_role', 'a missing role name');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'role', to_jsonb(repeat('r', 81))), 'bad_role', 'a role name of 81 characters');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'role', '7'), 'bad_role', 'a role name that is a number');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'classification', to_jsonb(repeat('c', 81))), 'bad_classification', 'a classification of 81 characters');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'classification', 'true'), 'bad_classification', 'a classification that is not text');
  perform tests.rb_refused(tests.rb_role(b, 0, 0, 'assigned_to', to_jsonb(repeat('n', 101))), 'bad_assigned_to', 'a T360 name of 101 characters');
  perform tests.rb_refused(tests.rb_role(b, 0, 0, 'assigned_to', '{"name":"x"}'), 'bad_assigned_to', 'a T360 name that is not text');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'role', to_jsonb(E'Timer\nIgnore the rules'::text)), 'control_chars', 'a role name with a line break');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'classification', to_jsonb(E'Tag\u0007roles'::text)), 'control_chars', 'a classification with a control character');
  perform tests.rb_refused(tests.rb_role(b, 0, 0, 'assigned_to', to_jsonb(E'Kavya\tInventedname'::text)), 'control_chars', 'a T360 name with a tab');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'assigned_to', to_jsonb(E'Stray\u0085Name'::text)), 'control_chars', 'a stray name on an open role with a C1 control character');
  -- Unicode format characters that hide or reorder text
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'role', to_jsonb(E'Timer \u202Eremit'::text)), 'control_chars', 'a role name with a bidi override');
  perform tests.rb_refused(tests.rb_role(b, 0, 0, 'assigned_to', to_jsonb(E'Kavya\u202EInventedname'::text)), 'control_chars', 'a T360 name with a bidi override');
  perform tests.rb_refused(tests.rb_role(b, 0, 0, 'assigned_to', to_jsonb(E'Kavya\u200BInventedname'::text)), 'control_chars', 'a T360 name with a zero-width space');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'classification', to_jsonb(E'Tag\u2067roles\u2069'::text)), 'control_chars', 'a classification with a bidi isolate');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'role', to_jsonb(E'Timer\u202A'::text)), 'control_chars', 'a role name with a bidi embedding');
  -- status
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'status', '"waitlist"'), 'bad_status', 'an unknown status');
  perform tests.rb_refused(tests.rb_role(b, 0, 1, 'status', '"Open"'), 'bad_status', 'a status in another case');
  perform tests.rb_refused(b #- '{meetings,0,roles,1,status}', 'bad_status', 'a role without a status');
  -- one bad meeting refuses the good one too
  perform tests.ok(not exists (select 1 from public.t360_meetings where t360_meeting_id in
                                ('e3600000-0000-4000-8000-000000000011', 'e3600000-0000-4000-8000-000000000012')),
                   'DB18 after all refusals no meeting of the snapshot was saved');
end $$;

-- ---------------------------------------------------------------------
-- (e) A valid snapshot, applied again, then changed.
-- ---------------------------------------------------------------------
do $$
declare
  res jsonb; run record; audit_before bigint; fixture_before text; r record; upd timestamptz;
begin
  fixture_before := (select string_agg(to_jsonb(x)::text, '|' order by x.t360_role_id) from public.meeting_roles x
                      where x.t360_meeting_id = 'e3600000-0000-4000-8000-000000000001')
                 || (select to_jsonb(t)::text from public.t360_meetings t where t.t360_meeting_id = 'e3600000-0000-4000-8000-000000000001');
  audit_before := (select count(*) from public.audit_log);

  res := tests.rb_call(tests.rb_secret(), tests.rb_snap());
  perform tests.ok(res = '{"ok": true, "meetings": 2, "roles": 5, "deleted": 0, "linked": 2, "created": 1}'::jsonb,
                   'DB18 a valid snapshot is applied and counted', res::text);
  select * into run from public.t360_sync_runs order by id desc limit 1;
  perform tests.ok(run.outcome = 'ok' and run.meetings = 2 and run.roles = 5 and run.error_code is null,
                   'DB18 a valid snapshot keeps one ok run row with its counts', to_jsonb(run)::text);

  select * into r from public.t360_meetings where t360_meeting_id = 'e3600000-0000-4000-8000-000000000011';
  perform tests.ok(r.meeting_date = '2099-03-08' and r.t360_number = 160 and r.start_time = '16:00' and r.end_time = '18:00'
               and r.agenda_url = tests.rb_url(160, 'e3600000-0000-4000-8000-000000000011'),
                   'DB18 the meeting is saved with its date, number, times and agenda link', to_jsonb(r)::text);
  select * into r from public.t360_meetings where t360_meeting_id = 'e3600000-0000-4000-8000-000000000012';
  perform tests.ok(r.meeting_date = '2099-03-15' and r.t360_number is null and r.start_time is null and r.agenda_url is null,
                   'DB18 a meeting with no number, times or link is saved with nulls', to_jsonb(r)::text);

  select * into r from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-000000000011';
  perform tests.ok(r.role_name = 'Toastmaster of the Day' and r.classification = 'Key roles' and r.status = 'booked'
               and r.t360_name = 'KAVYA inventedname' and r.t360_meeting_id = 'e3600000-0000-4000-8000-000000000011',
                   'DB18 role text is stored trimmed with inner spaces collapsed', to_jsonb(r)::text);
  perform tests.ok(r.person_id = '10000000-0000-4000-8000-0000000000c1',
                   'DB18 a booked role links the person whose T360 name matches ignoring case and spaces');
  select * into r from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-000000000012';
  perform tests.ok(r.status = 'open' and r.t360_name is null and r.person_id is null and r.classification is null,
                   'DB18 an open role stores no T360 name and no person, even when T360 sent a name', to_jsonb(r)::text);
  perform tests.ok((select person_id from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-000000000013')
                     = '10000000-0000-4000-8000-0000000000c2',
                   'DB18 a person is linked whatever their consent (consent is applied when reading)');
  select * into r from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-000000000022';
  perform tests.ok(r.t360_name = 'Unlinked Personname' and r.person_id is null and r.classification is null,
                   'DB18 a booked role with no matching person keeps the T360 name and no person', to_jsonb(r)::text);

  perform tests.ok(fixture_before = (select string_agg(to_jsonb(x)::text, '|' order by x.t360_role_id) from public.meeting_roles x
                                      where x.t360_meeting_id = 'e3600000-0000-4000-8000-000000000001')
                                 || (select to_jsonb(t)::text from public.t360_meetings t where t.t360_meeting_id = 'e3600000-0000-4000-8000-000000000001'),
                   'DB18 a meeting not in the snapshot and its roles are untouched');
  -- 7 for T360 meetings and roles, 1 for site meeting #160 added by the sync
  -- (#161 has no number in T360, so no site meeting; see 19_sync_creates_meetings_test.sql)
  perform tests.ok((select count(*) from public.audit_log) = audit_before + 8
               and (select count(*) from public.audit_log where actor is null and action = 'insert'
                      and table_name in ('t360_meetings', 'meeting_roles')
                      and row_id in ('e3600000-0000-4000-8000-000000000011', 'e3600000-0000-4000-8000-000000000012')) = 2,
                   'DB18 the first apply writes one audit row per new meeting and role (actor null)',
                   (select count(*) from public.audit_log) - audit_before || ' new audit rows');

end $$;

-- The same snapshot again, in a later transaction: nothing written but the run row.
do $$
declare res jsonb; audit_before bigint; upd timestamptz;
begin
  audit_before := (select count(*) from public.audit_log);
  upd := (select max(updated_at) from public.meeting_roles);
  res := tests.rb_call(tests.rb_secret(), tests.rb_snap());
  perform tests.ok(res = '{"ok": true, "meetings": 2, "roles": 5, "deleted": 0, "linked": 2, "created": 0}'::jsonb,
                   'DB18 the same snapshot again is ok', res::text);
  perform tests.ok((select count(*) from public.audit_log) = audit_before,
                   'DB18 the same snapshot again writes no audit rows',
                   (select count(*) from public.audit_log) - audit_before || ' new audit rows');
  perform tests.ok((select max(updated_at) from public.meeting_roles) = upd
               and (select max(updated_at) from public.t360_meetings) < now(),
                   'DB18 the same snapshot again updates no row');
  perform tests.ok((select outcome from public.t360_sync_runs order by id desc limit 1) = 'ok',
                   'DB18 the same snapshot again still logs an ok run');
end $$;

-- Roles removed, a booking withdrawn, a meeting left out.
do $$
declare res jsonb; snap jsonb; audit_before bigint; m2_before text;
begin
  m2_before := (select string_agg(to_jsonb(x)::text, '|' order by x.t360_role_id) from public.meeting_roles x
                 where x.t360_meeting_id = 'e3600000-0000-4000-8000-000000000012');
  -- only M1; Timer gone from T360; Toastmaster of the Day withdrawn
  snap := jsonb_build_object('meetings', jsonb_build_array(tests.rb_snap() -> 'meetings' -> 0));
  snap := snap #- '{meetings,0,roles,2}';
  snap := tests.rb_role(snap, 0, 0, 'status', '"open"');
  audit_before := (select count(*) from public.audit_log);
  res := tests.rb_call(tests.rb_secret(), snap);
  perform tests.ok(res = '{"ok": true, "meetings": 1, "roles": 2, "deleted": 1, "linked": 0, "created": 0}'::jsonb,
                   'DB18 a smaller snapshot is applied and counted', res::text);
  perform tests.ok(not exists (select 1 from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-000000000013'),
                   'DB18 a role gone from a meeting in the snapshot is deleted');
  perform tests.ok(exists (select 1 from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-000000000011'
                             and status = 'open' and t360_name is null and person_id is null),
                   'DB18 a withdrawn booking becomes open, with no T360 name and no person');
  perform tests.ok(m2_before = (select string_agg(to_jsonb(x)::text, '|' order by x.t360_role_id) from public.meeting_roles x
                                  where x.t360_meeting_id = 'e3600000-0000-4000-8000-000000000012')
               and exists (select 1 from public.t360_meetings where t360_meeting_id = 'e3600000-0000-4000-8000-000000000012'),
                   'DB18 a meeting absent from the snapshot keeps its row and roles');
  perform tests.ok((select count(*) from public.audit_log) = audit_before + 2
               and exists (select 1 from public.audit_log where table_name = 'meeting_roles' and action = 'delete'
                             and actor is null)
               and exists (select 1 from public.audit_log where table_name = 'meeting_roles' and action = 'update'
                             and changed_columns = array['status', 't360_name', 'person_id']),
                   'DB18 the change writes one delete and one update audit row naming only the changed columns',
                   (select string_agg(action || ':' || array_to_string(changed_columns, ','), ' ')
                      from (select * from public.audit_log order by at desc, id limit 2) x));
end $$;

-- A person given a T360 name later is linked by the next sync (AC9).
do $$
declare res jsonb;
begin
  insert into public.people (id, full_name, consent_profile, t360_name)
  values ('10000000-0000-4000-8000-0000000000c3', 'Unlinked Personname', true, 'unlinked personname');
  res := tests.rb_call(tests.rb_secret(), tests.rb_snap());
  perform tests.ok((res ->> 'linked')::int = 3
               and (select person_id from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-000000000022')
                     = '10000000-0000-4000-8000-0000000000c3',
                   'DB18 the next sync links a person whose T360 name was set since', res::text);
  -- and unlinks when the name is taken off
  update public.people set t360_name = null where id = '10000000-0000-4000-8000-0000000000c3';
  res := tests.rb_call(tests.rb_secret(), tests.rb_snap());
  perform tests.ok((select person_id from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-000000000022') is null,
                   'DB18 the next sync unlinks a person whose T360 name was taken off', res::text);
end $$;

-- An empty snapshot is valid and changes nothing.
do $$
declare s text := tests.rb_state(); res jsonb; run record;
begin
  res := tests.rb_call(tests.rb_secret(), '{"meetings":[]}');
  select * into run from public.t360_sync_runs order by id desc limit 1;
  perform tests.ok(res = '{"ok": true, "meetings": 0, "roles": 0, "deleted": 0, "linked": 0, "created": 0}'::jsonb
               and run.outcome = 'ok' and run.meetings = 0 and run.roles = 0,
                   'DB18 an empty meetings array is ok and logged', res::text);
  perform tests.ok(tests.rb_state() = s, 'DB18 an empty meetings array changes nothing');
end $$;

-- A role moved by T360 to another meeting of the snapshot follows it.
do $$
declare res jsonb; snap jsonb := tests.rb_snap();
begin
  snap := jsonb_set(snap, '{meetings,1,roles}',
                    (snap #> '{meetings,1,roles}') || jsonb_build_array(snap #> '{meetings,0,roles,1}'));
  snap := snap #- '{meetings,0,roles,1}';
  res := tests.rb_call(tests.rb_secret(), snap);
  perform tests.ok((res ->> 'ok')::boolean and (res ->> 'deleted')::int = 0
               and (select t360_meeting_id from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-000000000012')
                     = 'e3600000-0000-4000-8000-000000000012',
                   'DB18 a role moved to another meeting in the snapshot is moved, not deleted', res::text);
  res := tests.rb_call(tests.rb_secret(), tests.rb_snap());
end $$;

-- ---------------------------------------------------------------------
-- (f) The read door. State now: the base snapshot applied (M1 2099-03-08,
-- M2 2099-03-15). Site meetings are added below. The sync added site
-- meeting #160 by itself; it is removed so this section sets its own.
-- ---------------------------------------------------------------------
delete from public.meetings where number = 160;
insert into public.meetings (id, number, title, starts_at, ends_at, status) values
  -- 16:00 India time on 8 Mar
  ('12000000-0000-4000-8000-000000000160', 160, 'Meeting 160', '2099-03-08 10:30+00', '2099-03-08 12:30+00', 'published'),
  -- 01:30 India time on 15 Mar is still 14 Mar in UTC
  ('12000000-0000-4000-8000-000000000161', 161, 'Meeting 161', '2099-03-14 20:00+00', null, 'published'),
  -- no T360 meeting that day
  ('12000000-0000-4000-8000-000000000162', 162, 'Meeting 162', '2099-03-22 10:30+00', null, 'published'),
  -- a draft on the T360 date of M1 does not count
  ('12000000-0000-4000-8000-000000000163', 163, 'Draft on 8 Mar', '2099-03-08 04:30+00', null, 'draft');
-- Kavya books Toastmaster of the Day again (consent on); Lalit holds Timer (consent off).

do $$
declare rows jsonb; blob text; t timestamptz;
begin
  perform tests.as_anon();
  select jsonb_agg(to_jsonb(x) order by x.role_name) into rows from public.public_meeting_roles(160) x;
  select string_agg(to_jsonb(x)::text, ' ') into blob from public.public_meeting_roles(160) x;
  perform tests.as_owner();
  perform tests.ok(jsonb_array_length(rows) = 3, 'DB18 anon reads the three roles of meeting 160', rows::text);
  perform tests.ok(
    (select jsonb_agg(jsonb_build_array(e ->> 'role_name', e ->> 'classification', e ->> 'status', e ->> 'display_name') order by e ->> 'role_name')
       from jsonb_array_elements(rows) e)
    = '[["General Evaluator", null, "open", null],
        ["Timer", "Tag roles", "booked", null],
        ["Toastmaster of the Day", "Key roles", "booked", "Kavya Inventedname"]]'::jsonb,
    'DB18 a booked role shows the person''s site name only with profile consent; others and open roles show none', rows::text);
  perform tests.ok(position('KAVYA' in blob) = 0 and position('Lalit' in blob) = 0 and position('lalit' in blob) = 0
               and position('Stray' in blob) = 0,
                   'DB18 the read door never returns a T360 name or a name without consent', blob);
  perform tests.ok((select bool_and(e ->> 'agenda_url' = tests.rb_url(160, 'e3600000-0000-4000-8000-000000000011')) from jsonb_array_elements(rows) e),
                   'DB18 every row carries the T360 meeting''s agenda link');
  t := (select max(ran_at) from public.t360_sync_runs where outcome = 'ok');
  perform tests.ok((select bool_and((e ->> 'last_synced_at')::timestamptz = t) from jsonb_array_elements(rows) e),
                   'DB18 every row carries the time of the last ok sync run');

  perform tests.as_user(tests.user_id());
  perform tests.ok(tests.cnt('select * from public.public_meeting_roles(160)') = 3, 'DB18 a logged-in user reads the same rows');
  perform tests.as_anon();
  perform tests.ok(tests.cnt('select * from public.public_meeting_roles(161)') = 2,
                   'DB18 a meeting is matched by its India date, not its UTC date');
  perform tests.ok(tests.cnt('select * from public.public_meeting_roles(162)') = 0, 'DB18 no T360 meeting on that date: no rows');
  perform tests.ok(tests.cnt('select * from public.public_meeting_roles(163)') = 0, 'DB18 a draft site meeting: no rows');
  perform tests.ok(tests.cnt('select * from public.public_meeting_roles(999)') = 0, 'DB18 an unknown meeting number: no rows');
  perform tests.ok(tests.cnt('select * from public.public_meeting_roles(null)') = 0, 'DB18 a null meeting number: no rows');
  perform tests.ok(tests.cnt('select * from public.public_meeting_roles(150)') = 2, 'DB18 the fixture meeting 150 shows its two roles');
  perform tests.as_owner();
end $$;

-- Consent and status decide the name.
begin;
update public.people set consent_profile = false where id = '10000000-0000-4000-8000-0000000000c1';
select tests.ok((select display_name from public.public_meeting_roles(160) where role_name = 'Toastmaster of the Day') is null,
                'DB18 when the person turns profile consent off the name is hidden');
rollback;
begin;
update public.meeting_roles set person_id = '10000000-0000-4000-8000-0000000000c1'
 where t360_role_id = 'e3610000-0000-4000-8000-000000000012';
select tests.ok((select display_name from public.public_meeting_roles(160) where role_name = 'General Evaluator') is null,
                'DB18 an open role never shows a name, even if a person is linked');
rollback;

-- Ambiguous dates: no board.
begin;
insert into public.meetings (number, title, starts_at, status) values (170, 'Second on 8 Mar', '2099-03-08 13:00+00', 'published');
select tests.ok(tests.cnt('select * from public.public_meeting_roles(160)') = 0
            and tests.cnt('select * from public.public_meeting_roles(170)') = 0,
                'DB18 two published site meetings on one India date: no rows for either');
rollback;
begin;
insert into public.meetings (number, title, starts_at, status) values (171, 'Late on 7 Mar UTC', '2099-03-07 19:00+00', 'published');
select tests.ok(tests.cnt('select * from public.public_meeting_roles(160)') = 0,
                'DB18 a site meeting at 00:30 India time on 8 Mar counts as 8 Mar');
rollback;
begin;
insert into public.t360_meetings (t360_meeting_id, meeting_date) values ('e3600000-0000-4000-8000-0000000000d1', '2099-03-08');
insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status)
values ('e3610000-0000-4000-8000-0000000000d1', 'e3600000-0000-4000-8000-0000000000d1', 'Timer', 'open');
select tests.ok(tests.cnt('select * from public.public_meeting_roles(160)') = 0,
                'DB18 two T360 meetings on one date: no rows');
rollback;
begin;
update public.meetings set status = 'draft' where number = 160;
select tests.ok(tests.cnt('select * from public.public_meeting_roles(160)') = 0, 'DB18 meeting 160 turned draft: no rows');
rollback;

-- last_synced_at: the newest ok run, not a refused or unauthorized one.
begin;
delete from public.t360_sync_runs;
select tests.ok((select bool_and(last_synced_at is null) from public.public_meeting_roles(160)),
                'DB18 with no ok run last_synced_at is null');
insert into public.t360_sync_runs (ran_at, outcome) values
  ('2099-03-01 05:30+00', 'ok'), ('2099-03-01 08:30+00', 'ok'),
  ('2099-03-01 11:30+00', 'refused'), ('2099-03-01 14:30+00', 'unauthorized');
select tests.ok((select count(distinct last_synced_at) = 1 and min(last_synced_at) = '2099-03-01 08:30+00'
                   from public.public_meeting_roles(160)),
                'DB18 last_synced_at is the newest ok run, the same on every row');
rollback;

-- ---------------------------------------------------------------------
-- (g) Retention: T360 names cleared 3 months after the meeting; run log 90 days.
-- ---------------------------------------------------------------------
begin;
insert into public.t360_meetings (t360_meeting_id, meeting_date) values
  ('e3600000-0000-4000-8000-0000000000e1', (now() at time zone 'Asia/Kolkata')::date - interval '3 months 2 days'),
  ('e3600000-0000-4000-8000-0000000000e2', (now() at time zone 'Asia/Kolkata')::date - interval '2 months 25 days');
insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, t360_name, person_id) values
  ('e3610000-0000-4000-8000-0000000000e1', 'e3600000-0000-4000-8000-0000000000e1', 'Timer', 'booked', 'Old Bookername', '10000000-0000-4000-8000-0000000000c1'),
  ('e3610000-0000-4000-8000-0000000000e2', 'e3600000-0000-4000-8000-0000000000e2', 'Timer', 'booked', 'Recent Bookername', null);
insert into public.t360_sync_runs (ran_at, outcome) values
  (now() - interval '91 days', 'ok'), (now() - interval '89 days', 'refused');
select private.run_retention();
select tests.ok((select t360_name is null and person_id = '10000000-0000-4000-8000-0000000000c1' and status = 'booked'
                   from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-0000000000e1'),
                'DB18 retention clears the T360 name of a role more than 3 months after its meeting, keeping the role');
select tests.ok((select t360_name from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-0000000000e2') = 'Recent Bookername'
            and (select t360_name from public.meeting_roles where t360_role_id = 'e3610000-0000-4000-8000-000000000011') is not null,
                'DB18 retention keeps T360 names of recent and future meetings');
select tests.ok(not exists (select 1 from public.t360_sync_runs where ran_at < now() - interval '90 days')
            and exists (select 1 from public.t360_sync_runs where ran_at = now() - interval '89 days'),
                'DB18 retention deletes sync runs older than 90 days and keeps newer ones');
select tests.ok((select count(*) from public.t360_meetings where t360_meeting_id in
                   ('e3600000-0000-4000-8000-0000000000e1', 'e3600000-0000-4000-8000-0000000000e2')) = 2,
                'DB18 retention keeps the T360 meetings themselves');
select tests.ok((select private.run_retention() ->> 't360_names_cleared') = '0',
                'DB18 a second retention run clears nothing more (no needless audit rows)');
rollback;

-- ---------------------------------------------------------------------
-- (h) The migration applies again on top of itself.
-- ---------------------------------------------------------------------
begin;
set local role ptc_migrator;
\ir ../migrations/20261211090000_role_board.sql
reset role;
select tests.ok((select count(*) from pg_policy where polrelid = 'public.meeting_roles'::regclass) = 1
            and (select count(*) from pg_policy where polrelid = 'public.t360_sync_runs'::regclass) = 1
            and (select count(*) from pg_trigger where tgrelid = 'public.meeting_roles'::regclass and not tgisinternal) = 2
            and has_function_privilege('anon', 'public.t360_apply_snapshot(text, jsonb)', 'execute')
            and not has_function_privilege('authenticated', 'public.t360_apply_snapshot(text, jsonb)', 'execute')
            and has_function_privilege('anon', 'public.public_meeting_roles(integer)', 'execute')
            and not has_table_privilege('anon', 'public.meeting_roles', 'select')
            and (select count(*) from public.meeting_roles) >= 7,
                'DB18 applying the migration again keeps one policy, two triggers, the rights and the data');
rollback;
