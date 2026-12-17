-- DB24 Weekly announcement cycle (20261219090000_weekly_emails.sql).
-- The daily job (src/app/api/cron/weekly/route.ts) reads and writes only
-- through the weekly_job_* doors with the anon key and its own secret
-- (hash in private.app_secrets 'weekly_job'). Members turn the emails off
-- with an unguessable link (weekly_emails_stop) or on My profile
-- (member_*_weekly_emails). Invented people and example.test emails only.

-- ---------------------------------------------------------------------
-- Setup. People from fixtures.sql: p1 Asha, p2 Bala, p3 Chitra (members
-- with emails), p4 Dev (guest of honour), p5 Ezhil (alumni). Two more
-- members: p6 with no email, p7 with a blank email.
-- Meetings, relative to now: #201 website, in 3 days (the one);
-- #202 T360, in 2 days; #203 website, in 10 days; #204 website draft,
-- in 1 day; #205 website, started an hour ago.
-- ---------------------------------------------------------------------
create function tests.wk_secret() returns text language sql immutable as $$ select 'test-weekly-secret-not-real' $$;
create function tests.wm(n int) returns uuid language sql immutable
  as $$ select ('d7000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.ws(n int) returns uuid language sql immutable
  as $$ select ('d7100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.wp(n int) returns uuid language sql immutable
  as $$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.wk_member() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e001'::uuid $$;
create function tests.wk_state() returns jsonb language sql as $$ select public.weekly_job_state(tests.wk_secret()) $$;
create function tests.wk_ids(p jsonb, p_key text) returns text language sql as $$
  select coalesce(string_agg(x ->> p_key, ',' order by x ->> p_key), '') from jsonb_array_elements(p) x
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into private.app_secrets (name, secret_hash)
values ('weekly_job', encode(sha256(convert_to(tests.wk_secret(), 'UTF8')), 'hex'));

insert into auth.users (id, email) values (tests.wk_member(), 'bala.weekly@example.test');
update public.people set auth_user_id = tests.wk_member() where id = tests.wp(2);

insert into public.people (id, full_name, email, kind) values
  (tests.wp(6), 'Fathima Noemail', null, 'member'),
  (tests.wp(7), 'Gopal Blankemail', '  ', 'member');

insert into public.meetings (id, number, title, theme, starts_at, ends_at, status, role_booking) values
  (tests.wm(201), 201, 'Meeting #201', 'Courage', now() + interval '3 days', now() + interval '3 days 2 hours', 'published', 'site'),
  (tests.wm(202), 202, 'Meeting #202', null, now() + interval '2 days', null, 'published', 't360'),
  (tests.wm(203), 203, 'Meeting #203', null, now() + interval '10 days', null, 'published', 'site'),
  (tests.wm(204), 204, 'Meeting #204', null, now() + interval '1 day', null, 'draft', 'site'),
  (tests.wm(205), 205, 'Meeting #205', null, now() - interval '1 hour', null, 'published', 'site');

insert into public.meeting_role_slots (id, meeting_id, role_name, person_id, guest_name) values
  (tests.ws(1), tests.wm(201), 'Timer', tests.wp(1), null),
  (tests.ws(2), tests.wm(201), 'Prepared Speaker 1', tests.wp(2), null),
  (tests.ws(3), tests.wm(201), 'Grammarian', null, 'Visiting Guestname'),
  (tests.ws(4), tests.wm(201), 'General Evaluator', null, null),
  (tests.ws(5), tests.wm(203), 'Timer', null, null);
update public.meeting_role_slots set word = 'Brave' where id = tests.ws(3);

-- ---------------------------------------------------------------------
-- Schema: the preference, the tokens, the two logs.
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.ok((select bool_and(weekly_emails) from public.people), 'DB24 every person gets the weekly emails by default');
  perform tests.ok((select count(*) from public.people p
                     where not exists (select 1 from private.email_tokens t where t.person_id = p.id)) = 0,
                   'DB24 every person has a stop-link token (existing rows and new ones)');
  perform tests.ok((select bool_and(token ~ '^[0-9a-f]{64}$') from private.email_tokens),
                   'DB24 tokens are 64 hex characters');
  perform tests.ok((select count(distinct token) = count(*) from private.email_tokens), 'DB24 tokens are all different');
  perform tests.ok((select c.relrowsecurity from pg_class c where c.oid = 'private.email_tokens'::regclass),
                   'DB24 RLS is on for private.email_tokens');
  perform tests.ok(not has_table_privilege('authenticated', 'private.email_tokens', 'select')
               and not has_table_privilege('anon', 'private.email_tokens', 'select'),
                   'DB24 no API role reads the tokens');
  perform tests.ok((select c.relrowsecurity from pg_class c where c.oid = 'public.weekly_email_log'::regclass)
               and (select c.relrowsecurity from pg_class c where c.oid = 'public.weekly_email_runs'::regclass),
                   'DB24 RLS is on for both weekly logs');
  perform tests.ok(exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'weekly_email_log'
                             and indexdef ~* 'unique.*\(meeting_id, message, person_id\)'),
                   'DB24 the send log is unique on (meeting, message, person)');
end $$;

-- Deleting the person deletes the token with it.
begin;
delete from public.people where id = tests.wp(7);
select tests.ok(not exists (select 1 from private.email_tokens where person_id = tests.wp(7)),
                'DB24 a deleted person''s token goes with them');
rollback;

-- Admins read the logs; nobody writes them through the API.
begin;
select tests.as_user(tests.admin_id());
select tests.ok(tests.cnt('select * from public.weekly_email_log') > 0, 'DB24 admin can read weekly_email_log');
select tests.ok(tests.cnt('select * from public.weekly_email_runs') > 0, 'DB24 admin can read weekly_email_runs');
select tests.throws($$insert into public.weekly_email_runs (outcome) values ('ok')$$, '42501', 'DB24 admin cannot insert a run');
select tests.throws($$update public.weekly_email_log set status = 'sent'$$, '42501', 'DB24 admin cannot update the send log');
select tests.throws($$delete from public.weekly_email_log$$, '42501', 'DB24 admin cannot delete from the send log');
select tests.as_user(tests.wk_member());
select tests.ok(tests.cnt('select * from public.weekly_email_log') = 0, 'DB24 a member reads no send log rows');
rollback;

-- ---------------------------------------------------------------------
-- The secret.
-- ---------------------------------------------------------------------
begin;
select tests.as_anon();
select tests.throws($$select public.weekly_job_state('wrong-secret')$$, 'PT403', 'DB24 a wrong secret is refused', 'bad_secret');
select tests.throws($$select public.weekly_job_state(null)$$, 'PT403', 'DB24 no secret is refused', 'bad_secret');
select tests.throws($$select public.weekly_job_claim('wrong-secret', tests.wm(201), 'roles_open', array[tests.wp(1)])$$,
                    'PT403', 'DB24 claim with a wrong secret is refused', 'bad_secret');
select tests.throws($$select public.weekly_job_mark('wrong-secret', tests.wm(201), 'roles_open', tests.wp(1), true, null)$$,
                    'PT403', 'DB24 mark with a wrong secret is refused', 'bad_secret');
select tests.throws($$select public.weekly_job_record_run('wrong-secret', 'ok', null, null, 0, 0, '{}')$$,
                    'PT403', 'DB24 record_run with a wrong secret is refused', 'bad_secret');
select tests.as_owner();
delete from private.app_secrets where name = 'weekly_job';
select tests.as_anon();
select tests.throws(format('select public.weekly_job_state(%L)', tests.wk_secret()), 'PT403',
                    'DB24 with no stored hash every call is refused (fail closed)', 'weekly_job_not_configured');
rollback;

-- ---------------------------------------------------------------------
-- The state the job reads.
-- ---------------------------------------------------------------------
begin;
select tests.as_anon();
do $$
declare s jsonb := tests.wk_state(); slot jsonb;
begin
  perform tests.ok((s ->> 'enabled')::boolean = false, 'DB24 the master switch is off by default');
  perform tests.ok(jsonb_array_length(s -> 'meetings') = 1 and s #>> '{meetings,0,number}' = '201',
                   'DB24 the state names only the next published website meeting within 7 days', s ->> 'meetings');
  perform tests.ok(s #>> '{meetings,0,theme}' = 'Courage' and s #> '{meetings,0,starts_at}' is not null,
                   'DB24 the meeting comes with its theme and start');
  perform tests.ok(tests.wk_ids(s -> 'people', 'id') = concat_ws(',', tests.wp(1), tests.wp(2), tests.wp(3)),
                   'DB24 people are members with an email (not alumni, guests of honour, no or blank email)',
                   tests.wk_ids(s -> 'people', 'id'));
  perform tests.ok((select bool_and(x ->> 'token' ~ '^[0-9a-f]{64}$' and x ? 'email' and x ? 'full_name')
                      from jsonb_array_elements(s -> 'people') x),
                   'DB24 each person comes with their name, email and stop-link token');
  perform tests.ok(jsonb_array_length(s -> 'slots') = 4, 'DB24 the slots of that meeting only');
  select x into slot from jsonb_array_elements(s -> 'slots') x where x ->> 'id' = tests.ws(1)::text;
  perform tests.ok(slot ->> 'holder_name' = 'Asha Testperson' and slot ->> 'person_id' = tests.wp(1)::text,
                   'DB24 a member''s slot has their full name (members-only email)');
  select x into slot from jsonb_array_elements(s -> 'slots') x where x ->> 'id' = tests.ws(3)::text;
  perform tests.ok(slot ->> 'holder_name' = 'Guest' and slot ->> 'person_id' is null and (slot ->> 'guest')::boolean
               and slot ->> 'word' = 'Brave',
                   'DB24 a guest''s slot says Guest, never the typed name, and keeps its details');
  select x into slot from jsonb_array_elements(s -> 'slots') x where x ->> 'id' = tests.ws(4)::text;
  perform tests.ok(slot ->> 'holder_name' is null and not (slot ->> 'guest')::boolean, 'DB24 an open slot has no holder');
  perform tests.ok(jsonb_array_length(s -> 'log') = 0, 'DB24 nothing has been sent for this meeting yet');
end $$;
select tests.as_owner();
insert into public.site_settings (key, value, is_public) values ('weekly.emails_on', 'true', false);
update public.people set weekly_emails = false where id = tests.wp(3);
select tests.as_anon();
select tests.ok((tests.wk_state() ->> 'enabled')::boolean, 'DB24 the switch reads on once an admin turns it on');
select tests.ok(tests.wk_ids(tests.wk_state() -> 'people', 'id') = concat_ws(',', tests.wp(1), tests.wp(2)),
                'DB24 a member who stopped the emails is left out');
select tests.as_owner();
update public.meetings set starts_at = now() + interval '5 days' where id = tests.wm(203);
select tests.as_anon();
do $$
declare s jsonb := tests.wk_state();
begin
  perform tests.ok((select string_agg(x ->> 'number', ',' order by ord) from jsonb_array_elements(s -> 'meetings') with ordinality a(x, ord)) = '201,203',
                   'DB24 the state lists every published website meeting within 7 days, earliest first (a special meeting does not hide the next)',
                   s ->> 'meetings');
  perform tests.ok(jsonb_array_length(s -> 'slots') = 5
               and (select x ->> 'meeting_id' from jsonb_array_elements(s -> 'slots') x where x ->> 'id' = tests.ws(5)::text) = tests.wm(203)::text,
                   'DB24 each slot names its meeting');
end $$;
select tests.as_owner();
update public.meetings set starts_at = now() + interval '8 days', ends_at = null where id in (tests.wm(201), tests.wm(203));
select tests.as_anon();
select tests.ok(jsonb_array_length(tests.wk_state() -> 'meetings') = 0, 'DB24 no website meeting within 7 days: no meeting');
rollback;

-- ---------------------------------------------------------------------
-- Claim, mark, retry: never twice.
-- ---------------------------------------------------------------------
begin;
select tests.as_anon();
do $$
declare got uuid[]; r record;
begin
  got := public.weekly_job_claim(tests.wk_secret(), tests.wm(201), 'roles_open', array[tests.wp(1), tests.wp(2), tests.wp(4), tests.wp(6)]);
  perform tests.ok(got = array[tests.wp(1), tests.wp(2)],
                   'DB24 a claim returns only members with an email (never a guest of honour or no email)', got::text);
  got := public.weekly_job_claim(tests.wk_secret(), tests.wm(201), 'roles_open', array[tests.wp(1), tests.wp(2)]);
  perform tests.ok(got = '{}', 'DB24 claiming again returns nobody: no second copy', got::text);

  perform public.weekly_job_mark(tests.wk_secret(), tests.wm(201), 'roles_open', tests.wp(1), true, null);
  perform public.weekly_job_mark(tests.wk_secret(), tests.wm(201), 'roles_open', tests.wp(2), false, 'resend_500');
  got := public.weekly_job_claim(tests.wk_secret(), tests.wm(201), 'roles_open', array[tests.wp(1), tests.wp(2)]);
  perform tests.ok(got = array[tests.wp(2)], 'DB24 a failed send is claimed again on the next run, a sent one never', got::text);
  perform tests.as_owner();
  select * into r from public.weekly_email_log where person_id = tests.wp(2) and meeting_id = tests.wm(201);
  perform tests.ok(r.status = 'sending' and r.attempts = 2 and r.error_code is null, 'DB24 the retry counts the attempt and clears the code');
  select * into r from public.weekly_email_log where person_id = tests.wp(1) and meeting_id = tests.wm(201);
  perform tests.ok(r.status = 'sent' and r.attempts = 1, 'DB24 the sent row stays sent');
  perform tests.as_anon();

  -- a mark changes only a row that is being sent
  perform public.weekly_job_mark(tests.wk_secret(), tests.wm(201), 'roles_open', tests.wp(1), false, 'resend_500');
  perform tests.as_owner();
  perform tests.ok((select status from public.weekly_email_log where person_id = tests.wp(1) and meeting_id = tests.wm(201)) = 'sent',
                   'DB24 a sent row is never marked failed afterwards');
  perform tests.as_anon();

  -- another message is its own row
  got := public.weekly_job_claim(tests.wk_secret(), tests.wm(201), 'final_agenda', array[tests.wp(1)]);
  perform tests.ok(got = array[tests.wp(1)], 'DB24 each message kind is claimed on its own');

  -- a person who stopped the emails is never claimed
  perform tests.as_owner();
  update public.people set weekly_emails = false where id = tests.wp(3);
  perform tests.as_anon();
  got := public.weekly_job_claim(tests.wk_secret(), tests.wm(201), 'still_open', array[tests.wp(3)]);
  perform tests.ok(got = '{}', 'DB24 a member who stopped the emails is never claimed');

  perform tests.ok((tests.wk_state() -> 'log') @> jsonb_build_array(
                      jsonb_build_object('meeting_id', tests.wm(201), 'message', 'roles_open', 'person_id', tests.wp(1), 'status', 'sent'),
                      jsonb_build_object('meeting_id', tests.wm(201), 'message', 'roles_open', 'person_id', tests.wp(2), 'status', 'sending')),
                   'DB24 the state lists the send log of the meeting, with the meeting');
  perform tests.ok((select bool_and(x ? 'updated_at') from jsonb_array_elements(tests.wk_state() -> 'log') x),
                   'DB24 each log row says when it last changed (a stale sending row is retried)');
end $$;
select tests.throws($$select public.weekly_job_claim(tests.wk_secret(), tests.wm(201), 'spam', array[tests.wp(1)])$$,
                    'PT400', 'DB24 an unknown message kind is refused', 'invalid_input');
select tests.throws($$select public.weekly_job_claim(tests.wk_secret(), tests.wm(202), 'roles_open', array[tests.wp(1)])$$,
                    'PT404', 'DB24 a T360 meeting is refused', 'meeting_not_found');
select tests.throws($$select public.weekly_job_claim(tests.wk_secret(), tests.wm(204), 'roles_open', array[tests.wp(1)])$$,
                    'PT404', 'DB24 a draft meeting is refused', 'meeting_not_found');
select tests.throws($$select public.weekly_job_claim(tests.wk_secret(), tests.wm(205), 'roles_open', array[tests.wp(1)])$$,
                    'PT404', 'DB24 a meeting that has started is refused', 'meeting_not_found');
select tests.throws($$select public.weekly_job_mark(tests.wk_secret(), tests.wm(201), 'roles_open', tests.wp(2), false, 'Asha Testperson')$$,
                    'PT400', 'DB24 an error code must be a short code, never a name', 'invalid_input');
select tests.as_owner();
select tests.ok(not exists (select 1 from public.audit_log where table_name in ('weekly_email_log', 'weekly_email_runs')),
                'DB24 the logs are not audited (system logs, like t360_sync_runs)');
rollback;

-- A row left 'sending' by a stopped run: claimable again after 15 minutes, never sooner.
begin;
insert into public.weekly_email_log (meeting_id, message, person_id, status, updated_at) values
  (tests.wm(201), 'details', tests.wp(1), 'sending', now() - interval '16 minutes'),
  (tests.wm(201), 'details', tests.wp(2), 'sending', now() - interval '10 minutes');
select tests.as_anon();
do $$
declare got uuid[]; r record;
begin
  got := public.weekly_job_claim(tests.wk_secret(), tests.wm(201), 'details', array[tests.wp(1), tests.wp(2)]);
  perform tests.ok(got = array[tests.wp(1)], 'DB24 a row left sending for over 15 minutes is claimed again; a newer one is not', got::text);
  perform tests.as_owner();
  select * into r from public.weekly_email_log where person_id = tests.wp(1) and meeting_id = tests.wm(201) and message = 'details';
  perform tests.ok(r.status = 'sending' and r.attempts = 2 and r.updated_at = now(), 'DB24 the reclaim counts the attempt and restarts the clock');
end $$;
rollback;

-- ---------------------------------------------------------------------
-- Run records: counts and codes only.
-- ---------------------------------------------------------------------
begin;
select tests.as_anon();
select public.weekly_job_record_run(tests.wk_secret(), 'some_failed', 201, 'roles_open', 2, 1, array['resend_500']);
select public.weekly_job_record_run(tests.wk_secret(), 'off', null, null, 0, 0, '{}');
select public.weekly_job_record_run(tests.wk_secret(), 'partial', 201, 'roles_open', 40, 0, array['out_of_time']);
select tests.as_owner();
select tests.ok((select count(*) from public.weekly_email_runs where outcome in ('some_failed', 'off', 'partial')) = 3,
                'DB24 runs are recorded (partial: the run stopped at its time budget)');
select tests.ok((select error_codes = array['resend_500'] and sent = 2 and failed = 1 and meeting_number = 201
                   from public.weekly_email_runs where outcome = 'some_failed'), 'DB24 a run keeps its counts and codes');
select tests.as_anon();
select tests.throws($$select public.weekly_job_record_run(tests.wk_secret(), 'great', null, null, 0, 0, '{}')$$,
                    'PT400', 'DB24 an unknown outcome is refused', 'invalid_input');
select tests.throws($$select public.weekly_job_record_run(tests.wk_secret(), 'ok', null, null, 0, 0, array['asha@example.test'])$$,
                    'PT400', 'DB24 a run cannot store an email address as a code', 'invalid_input');
select tests.throws($$select public.weekly_job_record_run(tests.wk_secret(), 'ok', null, null, -1, 0, '{}')$$,
                    'PT400', 'DB24 counts cannot be negative', 'invalid_input');
rollback;

-- ---------------------------------------------------------------------
-- The stop link: no login, only the token.
-- ---------------------------------------------------------------------
begin;
do $$
declare tok text; ok boolean; n_before bigint; a record;
begin
  select token into tok from private.email_tokens where person_id = tests.wp(3);
  select count(*) into n_before from public.audit_log;
  perform tests.as_anon();
  ok := public.weekly_emails_stop(tok);
  perform tests.as_owner();
  perform tests.ok(ok and not (select weekly_emails from public.people where id = tests.wp(3)),
                   'DB24 the stop link turns that member''s emails off');
  perform tests.ok((select count(*) from public.people where not weekly_emails) = 1, 'DB24 and nobody else''s');
  perform tests.ok((select count(*) from public.audit_log) = n_before + 1, 'DB24 the stop is audited');
  select * into a from public.audit_log order by at desc, id desc limit 1;
  perform tests.ok(a.actor is null and a.table_name = 'people' and a.row_id = tests.wp(3)::text
               and a.changed_columns = array['weekly_emails'],
                   'DB24 the audit row names the row and the column, with no actor');
  perform tests.as_anon();
  ok := public.weekly_emails_stop(tok);
  perform tests.ok(ok, 'DB24 using the link again still says done');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.audit_log) = n_before + 1, 'DB24 a second stop adds no audit row');
  perform tests.as_anon();
  perform tests.ok(not public.weekly_emails_stop(repeat('a', 64)), 'DB24 an unknown token changes nothing');
  perform tests.ok(not public.weekly_emails_stop('not-a-token'), 'DB24 a malformed token changes nothing');
  perform tests.ok(not public.weekly_emails_stop(null), 'DB24 no token changes nothing');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.people where not weekly_emails) = 1, 'DB24 still only one member is off');
end $$;
rollback;

-- ---------------------------------------------------------------------
-- My profile: the member's own switch.
-- ---------------------------------------------------------------------
begin;
do $$
declare a record; n_before bigint;
begin
  select count(*) into n_before from public.audit_log;
  perform tests.as_user(tests.wk_member());
  perform tests.ok(public.member_weekly_emails() = true, 'DB24 a member reads their own switch (on by default)');
  perform public.member_set_weekly_emails(false);
  perform tests.ok(public.member_weekly_emails() = false, 'DB24 a member turns their own emails off');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.people where not weekly_emails) = 1
               and not (select weekly_emails from public.people where id = tests.wp(2)),
                   'DB24 only the member''s own row changed');
  select * into a from public.audit_log order by at desc, id desc limit 1;
  perform tests.ok(a.actor = tests.wk_member() and a.row_id = tests.wp(2)::text and a.changed_columns = array['weekly_emails'],
                   'DB24 the change is audited with the member as actor');
  perform tests.as_user(tests.wk_member());
  perform public.member_set_weekly_emails(true);
  perform tests.ok(public.member_weekly_emails() = true, 'DB24 and back on');
  perform tests.throws('select public.member_set_weekly_emails(null)', 'PT400', 'DB24 a missing value is refused', 'invalid_input');
  perform tests.as_user(tests.user_id());
  perform tests.ok(public.member_weekly_emails() is null, 'DB24 a login with no people row reads null');
  perform tests.throws('select public.member_set_weekly_emails(false)', 'PT404', 'DB24 a login with no people row cannot save', 'no_linked_person');
  perform tests.as_owner();
end $$;
rollback;

-- ---------------------------------------------------------------------
-- Test sends: at most 5 per admin in 10 minutes.
-- ---------------------------------------------------------------------
begin;
select tests.as_user(tests.admin_id());
do $$
declare i int; ok boolean;
begin
  for i in 1..5 loop
    ok := public.admin_weekly_test_slot();
    perform tests.ok(ok, 'DB24 an admin may send test ' || i || ' of 5');
  end loop;
  perform tests.ok(not public.admin_weekly_test_slot(), 'DB24 the sixth test send in 10 minutes is refused');
  perform tests.as_owner();
  update private.form_rate_limits set created_at = now() - interval '11 minutes' where form = 'weekly_test';
  perform tests.as_user(tests.admin_id());
  perform tests.ok(public.admin_weekly_test_slot(), 'DB24 after 10 minutes the admin may send again');
  perform tests.as_owner();
  perform tests.ok((select bool_and(ip_hash = tests.admin_id()::text) from private.form_rate_limits where form = 'weekly_test'),
                   'DB24 the limit is kept per admin (their user id), nothing else');
end $$;
select tests.as_user(tests.user_id());
select tests.throws('select public.admin_weekly_test_slot()', '42501', 'DB24 a non-admin cannot use the test-send limit');
rollback;
do $$
begin
  perform tests.ok(not has_function_privilege('anon', 'public.admin_weekly_test_slot()', 'execute'),
                   'DB24 anon cannot call the test-send limit');
end $$;

-- ---------------------------------------------------------------------
-- Who may call what.
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.ok(has_function_privilege('anon', 'public.weekly_job_state(text)', 'execute')
               and not has_function_privilege('authenticated', 'public.weekly_job_state(text)', 'execute'),
                   'DB24 the job doors are for the anon key only (the job has no login)');
  perform tests.ok(has_function_privilege('anon', 'public.weekly_emails_stop(text)', 'execute')
               and has_function_privilege('authenticated', 'public.weekly_emails_stop(text)', 'execute'),
                   'DB24 the stop link works signed in or not');
  perform tests.ok(not has_function_privilege('anon', 'public.member_set_weekly_emails(boolean)', 'execute')
               and has_function_privilege('authenticated', 'public.member_set_weekly_emails(boolean)', 'execute'),
                   'DB24 only a signed-in member changes their own switch');
end $$;

-- ---------------------------------------------------------------------
-- Retention: send log rows go 3 months after their meeting, runs after 90 days.
-- ---------------------------------------------------------------------
begin;
insert into public.weekly_email_runs (ran_at, outcome) values (now() - interval '91 days', 'ok'), (now() - interval '1 day', 'off');
insert into public.weekly_email_log (meeting_id, message, person_id, status)
values (tests.wm(201), 'roles_open', tests.wp(1), 'sent');
do $$
declare r jsonb := private.run_retention();
begin
  perform tests.ok((select count(*) from public.weekly_email_runs where ran_at < now() - interval '90 days') = 0
               and (select count(*) from public.weekly_email_runs where outcome = 'off') = 1,
                   'DB24 the retention job deletes runs older than 90 days and keeps newer ones');
  perform tests.ok(not exists (select 1 from public.weekly_email_log where meeting_id = '12000000-0000-4000-8000-000000000001')
               and exists (select 1 from public.weekly_email_log where meeting_id = tests.wm(201)),
                   'DB24 the retention job deletes the send log 3 months after the meeting');
  perform tests.ok(r ? 'weekly_email_log' and r ? 'weekly_email_runs' and r ? 'site_visits', 'DB24 the retention job reports both', r::text);
end $$;
rollback;
