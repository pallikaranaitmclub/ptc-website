-- DB25 Guest invites and follow-up (20261220090000_guest_invites.sql).
-- Each person has an unguessable invite code (public.invite_codes, admins
-- read; a member reads their own with member_invite_code()). The guest form
-- door resolves a code to guest_registrations.invited_by and ignores an
-- unknown one. The daily job (same cron route and secret as the weekly
-- emails, 'weekly_job') reads and writes only through the guest_job_*
-- doors. A guest stops every guest email to their address with an
-- unguessable link (guest_emails_stop). Invented people and example.test
-- emails only.

-- ---------------------------------------------------------------------
-- Setup. People from fixtures.sql: p1 Asha (member), p5 Ezhil (alumni).
-- Registrations, India dates relative to today:
--   r1 Priya: email, opted in, visit in 6 days (invited by Asha)
--   r2 Ravi:  no email, visit in 6 days
--   r3 Meena: email, not opted in, came 3 days ago
--   r4 Kiran: email, opted in, visit 20 days ago (too old for the job)
--   r5 Lata:  email, opted in, came 8 days ago, joined
-- ---------------------------------------------------------------------
create function tests.gi_secret() returns text language sql immutable as $$ select 'test-weekly-secret-not-real' $$;
create function tests.gi_gate() returns text language sql immutable as $$ select 'test-gate-secret-not-real' $$;
create function tests.gr(n int) returns uuid language sql immutable
  as $$ select ('d8000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.gp(n int) returns uuid language sql immutable
  as $$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.gi_member() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e101'::uuid $$;
create function tests.gi_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function tests.gi_state() returns jsonb language sql as $$ select public.guest_job_state(tests.gi_secret()) $$;
create function tests.gi_ids(p jsonb) returns text language sql as $$
  select coalesce(string_agg(x ->> 'id', ',' order by x ->> 'id'), '') from jsonb_array_elements(p) x
$$;
create function tests.gi_code(p uuid) returns text language sql stable security definer set search_path = '' as $$ select code from public.invite_codes where person_id = p $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into private.app_secrets (name, secret_hash) values
  ('weekly_job', encode(sha256(convert_to(tests.gi_secret(), 'UTF8')), 'hex')),
  ('form_gate', encode(sha256(convert_to(tests.gi_gate(), 'UTF8')), 'hex'));

insert into auth.users (id, email) values (tests.gi_member(), 'asha.invite@example.test');
update public.people set auth_user_id = tests.gi_member() where id = tests.gp(1);

insert into public.guest_registrations (id, full_name, phone, email, visit_date, consent_at, invited_by, email_opt_in_at, stage, came_on, joined_on) values
  (tests.gr(1), 'Priya Testguest', '+91 90000 00101', 'priya@example.test', tests.gi_today() + 6, now(), tests.gp(1), now(), 'registered', null, null),
  (tests.gr(2), 'Ravi Nomail', '+91 90000 00102', null, tests.gi_today() + 6, now(), null, null, 'registered', null, null),
  (tests.gr(3), 'Meena Nooptin', '+91 90000 00103', 'meena@example.test', tests.gi_today() - 3, now(), null, null, 'came', tests.gi_today() - 3, null),
  (tests.gr(4), 'Kiran Oldvisit', '+91 90000 00104', 'kiran@example.test', tests.gi_today() - 20, now(), null, now(), 'came', tests.gi_today() - 20, null),
  (tests.gr(5), 'Lata Joined', '+91 90000 00105', 'lata@example.test', tests.gi_today() - 8, now(), null, now(), 'joined', tests.gi_today() - 8, tests.gi_today());

-- ---------------------------------------------------------------------
-- Schema: invite codes, guest columns, tokens, the two logs.
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.ok((select count(*) from public.people p
                     where not exists (select 1 from public.invite_codes c where c.person_id = p.id)) = 0,
                   'DB25 every person has an invite code (existing rows and new ones)');
  perform tests.ok((select bool_and(code ~ '^[0-9a-f]{16}$') from public.invite_codes), 'DB25 invite codes are 16 hex characters');
  perform tests.ok((select count(distinct code) = count(*) from public.invite_codes), 'DB25 invite codes are all different');
  perform tests.ok((select bool_and(c.relrowsecurity) from pg_class c
                     where c.oid in ('public.invite_codes'::regclass, 'public.guest_email_log'::regclass,
                                     'public.guest_email_runs'::regclass, 'private.guest_email_tokens'::regclass)),
                   'DB25 RLS is on for the invite codes, both guest logs and the guest tokens');
  perform tests.ok(not has_table_privilege('anon', 'public.invite_codes', 'select')
               and not has_table_privilege('authenticated', 'public.invite_codes', 'insert,update,delete')
               and not has_table_privilege('anon', 'private.guest_email_tokens', 'select')
               and not has_table_privilege('authenticated', 'private.guest_email_tokens', 'select'),
                   'DB25 no API role writes invite codes, anon never reads them, nobody reads guest tokens');
  perform tests.ok((select count(*) from public.guest_registrations g
                     where not exists (select 1 from private.guest_email_tokens t where t.registration_id = g.id)) = 0,
                   'DB25 every guest registration has a stop-link token');
  perform tests.ok((select bool_and(token ~ '^[0-9a-f]{64}$') from private.guest_email_tokens), 'DB25 guest tokens are 64 hex characters');
  perform tests.ok((select stage from public.guest_registrations where id = '1b000000-0000-4000-8000-000000000001') = 'registered',
                   'DB25 an existing registration starts as Registered');
  perform tests.ok(exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'guest_email_log'
                             and indexdef ~* 'unique.*\(registration_id, message\)'),
                   'DB25 the guest send log is unique on (registration, message)');
end $$;

select tests.throws($$insert into public.guest_registrations (full_name, phone, visit_date, consent_at, stage)
                      values ('Bad Stage', '+91 90000 00109', current_date, now(), 'came')$$,
                    '23514', 'DB25 Came needs the date the guest came');
select tests.throws($$update public.guest_registrations set stage = 'visitor' where id = tests.gr(1)$$,
                    '23514', 'DB25 only the four stages are allowed');

-- Admins read invite codes and the logs; nobody writes the logs through the API.
begin;
select tests.as_user(tests.admin_id());
select tests.ok(tests.cnt('select * from public.invite_codes') = (select count(*) from public.people),
                'DB25 admin reads every invite code');
select tests.ok(tests.cnt('select * from public.guest_email_log') > 0 and tests.cnt('select * from public.guest_email_runs') > 0,
                'DB25 admin can read both guest logs');
select tests.throws($$insert into public.guest_email_runs (outcome) values ('ok')$$, '42501', 'DB25 admin cannot insert a guest run');
select tests.throws($$update public.invite_codes set code = repeat('0', 16)$$, '42501', 'DB25 admin cannot change an invite code');
select tests.as_user(tests.gi_member());
select tests.ok(tests.cnt('select * from public.invite_codes') = 0, 'DB25 a member reads no invite codes directly');
select tests.ok(public.member_invite_code() = tests.gi_code(tests.gp(1)), 'DB25 a member reads their own invite code');
select tests.as_user(tests.user_id());
select tests.ok(public.member_invite_code() is null, 'DB25 a login with no people row has no invite code');
rollback;

-- An admin marks a guest Came, Came again and Joined: audited.
begin;
select tests.as_user(tests.admin_id());
update public.guest_registrations set stage = 'came', came_on = visit_date where id = tests.gr(1);
update public.guest_registrations set stage = 'came_again', came_again_on = visit_date + 7 where id = tests.gr(1);
update public.guest_registrations set stage = 'joined', joined_on = visit_date + 14 where id = tests.gr(1);
select tests.as_owner();
select tests.ok((select count(*) from public.audit_log where table_name = 'guest_registrations' and row_id = tests.gr(1)::text
                   and actor = tests.admin_id() and action = 'update') = 3
            and exists (select 1 from public.audit_log where row_id = tests.gr(1)::text and changed_columns = array['stage', 'came_on']),
                'DB25 each stage change is audited with the admin and the columns');
rollback;

-- ---------------------------------------------------------------------
-- The guest form: invite code and opt-in.
-- ---------------------------------------------------------------------
begin;
select tests.as_anon();
do $$
declare id1 uuid; id2 uuid; id3 uuid; id4 uuid;
begin
  id1 := public.submit_guest_registration(p_gate_secret => tests.gi_gate(), p_ip_hash => 'ip-inv-1', p_full_name => 'Invited Guest',
           p_phone => '+91 90000 00111', p_email => 'invited@example.test', p_visit_date => tests.gi_today() + 7,
           p_heard_from => null, p_consent => true, p_invite_code => tests.gi_code(tests.gp(1)), p_email_opt_in => true);
  id2 := public.submit_guest_registration(p_gate_secret => tests.gi_gate(), p_ip_hash => 'ip-inv-2', p_full_name => 'Forged Guest',
           p_phone => '+91 90000 00112', p_email => null, p_visit_date => tests.gi_today() + 7,
           p_heard_from => null, p_consent => true, p_invite_code => repeat('0', 16), p_email_opt_in => true);
  id3 := public.submit_guest_registration(p_gate_secret => tests.gi_gate(), p_ip_hash => 'ip-inv-3', p_full_name => 'Junk Code Guest',
           p_phone => '+91 90000 00113', p_email => 'junk@example.test', p_visit_date => tests.gi_today() + 7,
           p_heard_from => null, p_consent => true, p_invite_code => '<script>', p_email_opt_in => null);
  -- the old eight arguments still work (the website before this release)
  id4 := public.submit_guest_registration(tests.gi_gate(), 'ip-inv-4', 'Old Form Guest', '+91 90000 00114', null,
           tests.gi_today() + 7, null, true);
  perform tests.as_owner();
  perform tests.ok((select invited_by from public.guest_registrations where id = id1) = tests.gp(1)
               and (select email_opt_in_at from public.guest_registrations where id = id1) is not null,
                   'DB25 scenario 1: a known code sets invited_by; a ticked box with an email sets the opt-in');
  perform tests.ok((select invited_by is null and email_opt_in_at is null from public.guest_registrations where id = id2),
                   'DB25 scenario 7: a forged code is ignored (guest still saved); an opt-in without an email is not kept');
  perform tests.ok((select invited_by is null and email_opt_in_at is null and stage = 'registered' from public.guest_registrations where id = id3),
                   'DB25 a malformed code is ignored and no tick means no opt-in');
  perform tests.ok((select invited_by is null and stage = 'registered' from public.guest_registrations where id = id4),
                   'DB25 the old eight-argument call still saves a guest');
  perform tests.ok(exists (select 1 from private.guest_email_tokens where registration_id = id1),
                   'DB25 a new registration gets its stop-link token');
end $$;
rollback;

-- ---------------------------------------------------------------------
-- The secret.
-- ---------------------------------------------------------------------
begin;
select tests.as_anon();
select tests.throws($$select public.guest_job_state('wrong-secret')$$, 'PT403', 'DB25 a wrong secret is refused', 'bad_secret');
select tests.throws($$select public.guest_job_claim('wrong-secret', tests.gr(1), 'welcome')$$, 'PT403', 'DB25 claim with a wrong secret is refused', 'bad_secret');
select tests.throws($$select public.guest_job_mark('wrong-secret', tests.gr(1), 'welcome', true, null)$$, 'PT403', 'DB25 mark with a wrong secret is refused', 'bad_secret');
select tests.throws($$select public.guest_job_record_run('wrong-secret', 'ok', 0, 0, '{}')$$, 'PT403', 'DB25 record_run with a wrong secret is refused', 'bad_secret');
select tests.as_owner();
delete from private.app_secrets where name = 'weekly_job';
select tests.as_anon();
select tests.throws(format('select public.guest_job_state(%L)', tests.gi_secret()), 'PT403',
                    'DB25 with no stored hash every call is refused (fail closed)', 'weekly_job_not_configured');
rollback;

-- ---------------------------------------------------------------------
-- The state the job reads.
-- ---------------------------------------------------------------------
begin;
select tests.as_anon();
do $$
declare s jsonb := tests.gi_state(); r jsonb;
begin
  perform tests.ok((s ->> 'enabled')::boolean = false, 'DB25 the guest switch is off by default');
  perform tests.ok(tests.gi_ids(s -> 'registrations') = concat_ws(',', '1b000000-0000-4000-8000-000000000001', tests.gr(1), tests.gr(3), tests.gr(5)),
                   'DB25 the state lists recent registrations with an email (no email or too old: left out)',
                   tests.gi_ids(s -> 'registrations'));
  select x into r from jsonb_array_elements(s -> 'registrations') x where x ->> 'id' = tests.gr(1)::text;
  perform tests.ok(r ->> 'full_name' = 'Priya Testguest' and r ->> 'email' = 'priya@example.test'
               and r ->> 'visit_date' = (tests.gi_today() + 6)::text and r ->> 'stage' = 'registered'
               and (r ->> 'opted_in')::boolean and r ->> 'token' ~ '^[0-9a-f]{64}$' and not r ? 'phone' and not r ? 'invited_by',
                   'DB25 each registration has its name, email, visit date, stage, opt-in and token, and no phone', r::text);
  perform tests.ok(jsonb_array_length(s -> 'log') = 1 and s #>> '{log,0,registration_id}' = '1b000000-0000-4000-8000-000000000001',
                   'DB25 only the fixture guest''s welcome has been sent');
end $$;
select tests.as_owner();
insert into public.site_settings (key, value, is_public) values ('guest.emails_on', 'true', false);
select tests.as_anon();
select tests.ok((tests.gi_state() ->> 'enabled')::boolean, 'DB25 the switch reads on once an admin turns it on');
select tests.ok(not (public.weekly_job_state(tests.gi_secret()) ->> 'enabled')::boolean,
                'DB25 scenario 5: the guest switch is separate from the weekly switch');
rollback;

-- ---------------------------------------------------------------------
-- Claim, mark, retry: never twice; the rules hold in the database too.
-- ---------------------------------------------------------------------
begin;
select tests.as_anon();
do $$
declare r record;
begin
  perform tests.ok(public.guest_job_claim(tests.gi_secret(), tests.gr(1), 'welcome'), 'DB25 a welcome is claimed once');
  perform tests.ok(not public.guest_job_claim(tests.gi_secret(), tests.gr(1), 'welcome'), 'DB25 claiming again gets nothing: no second copy');
  perform public.guest_job_mark(tests.gi_secret(), tests.gr(1), 'welcome', false, 'resend_500');
  perform tests.ok(public.guest_job_claim(tests.gi_secret(), tests.gr(1), 'welcome'), 'DB25 a failed send is claimed again');
  perform public.guest_job_mark(tests.gi_secret(), tests.gr(1), 'welcome', true, null);
  perform tests.ok(not public.guest_job_claim(tests.gi_secret(), tests.gr(1), 'welcome'), 'DB25 a sent one never');
  perform tests.as_owner();
  select * into r from public.guest_email_log where registration_id = tests.gr(1) and message = 'welcome';
  perform tests.ok(r.status = 'sent' and r.attempts = 2 and r.error_code is null, 'DB25 the log counts the attempts');
  perform tests.as_anon();

  perform tests.ok(not public.guest_job_claim(tests.gi_secret(), tests.gr(2), 'welcome'), 'DB25 scenario 2: a guest with no email is never claimed');
  perform tests.ok(not public.guest_job_claim(tests.gi_secret(), tests.gr(3), 'thank_you'), 'DB25 scenario 3: no thank-you without the opt-in');
  perform tests.ok(not public.guest_job_claim(tests.gi_secret(), tests.gr(1), 'thank_you'), 'DB25 no thank-you before the guest is marked Came');
  perform tests.ok(not public.guest_job_claim(tests.gi_secret(), tests.gr(5), 'come_again'), 'DB25 scenario 4: a guest who joined gets no nudge');
  perform tests.ok(not public.guest_job_claim(tests.gi_secret(), tests.gr(3), 'welcome'), 'DB25 no welcome after the visit date');
  perform tests.ok(not public.guest_job_claim(tests.gi_secret(), tests.gr(99), 'welcome'), 'DB25 an unknown registration is never claimed');
  perform tests.as_owner();
  update public.guest_registrations set stage = 'came', came_on = tests.gi_today() - 1 where id = tests.gr(1);
  perform tests.as_anon();
  perform tests.ok(public.guest_job_claim(tests.gi_secret(), tests.gr(1), 'thank_you'), 'DB25 scenario 3: marked Came and opted in: thank-you claimed');
  perform tests.ok(public.guest_job_claim(tests.gi_secret(), tests.gr(1), 'come_again'), 'DB25 scenario 4: came, not joined, opted in: nudge claimed');
  perform tests.ok((tests.gi_state() -> 'log') @> jsonb_build_array(
                      jsonb_build_object('registration_id', tests.gr(1), 'message', 'welcome', 'status', 'sent')),
                   'DB25 the state lists the send log');
end $$;
select tests.throws($$select public.guest_job_claim(tests.gi_secret(), tests.gr(1), 'spam')$$,
                    'PT400', 'DB25 an unknown message kind is refused', 'invalid_input');
select tests.throws($$select public.guest_job_mark(tests.gi_secret(), tests.gr(1), 'welcome', false, 'Priya Testguest')$$,
                    'PT400', 'DB25 an error code must be a short code, never a name', 'invalid_input');
select tests.as_owner();
select tests.ok(not exists (select 1 from public.audit_log where table_name in ('guest_email_log', 'guest_email_runs')),
                'DB25 the guest logs are not audited (system logs)');
rollback;

-- A row left 'sending' by a stopped run: claimable again after 15 minutes, never sooner.
begin;
insert into public.guest_email_log (registration_id, message, status, updated_at) values
  (tests.gr(1), 'welcome', 'sending', now() - interval '16 minutes'),
  (tests.gr(1), 'reminder', 'sending', now() - interval '10 minutes');
select tests.as_anon();
select tests.ok(public.guest_job_claim(tests.gi_secret(), tests.gr(1), 'welcome')
            and not public.guest_job_claim(tests.gi_secret(), tests.gr(1), 'reminder'),
                'DB25 a row left sending for over 15 minutes is claimed again; a newer one is not');
rollback;

-- ---------------------------------------------------------------------
-- Run records: counts and codes only.
-- ---------------------------------------------------------------------
begin;
select tests.as_anon();
select public.guest_job_record_run(tests.gi_secret(), 'some_failed', 2, 1, array['resend_500']);
select public.guest_job_record_run(tests.gi_secret(), 'off', 0, 0, '{}');
select tests.as_owner();
select tests.ok((select count(*) from public.guest_email_runs where outcome in ('some_failed', 'off')) = 2
            and (select error_codes = array['resend_500'] and sent = 2 and failed = 1 from public.guest_email_runs where outcome = 'some_failed'),
                'DB25 runs keep their outcome, counts and codes');
select tests.as_anon();
select tests.throws($$select public.guest_job_record_run(tests.gi_secret(), 'ok', 0, 0, array['priya@example.test'])$$,
                    'PT400', 'DB25 a run cannot store an email address as a code', 'invalid_input');
select tests.throws($$select public.guest_job_record_run(tests.gi_secret(), 'great', 0, 0, '{}')$$,
                    'PT400', 'DB25 an unknown outcome is refused', 'invalid_input');
rollback;

-- ---------------------------------------------------------------------
-- Scenario 6: the guest's stop link. Every registration with that email.
-- ---------------------------------------------------------------------
begin;
insert into public.guest_registrations (id, full_name, phone, email, visit_date, consent_at) values
  (tests.gr(6), 'Priya Again', '+91 90000 00101', ' PRIYA@example.test ', tests.gi_today() + 13, now());
do $$
declare tok text; ok boolean; n_before bigint; id_new uuid;
begin
  select token into tok from private.guest_email_tokens where registration_id = tests.gr(1);
  select count(*) into n_before from public.audit_log;
  perform tests.as_anon();
  ok := public.guest_emails_stop(tok);
  perform tests.as_owner();
  perform tests.ok(ok and (select count(*) from public.guest_registrations where emails_stopped_at is not null) = 2
               and (select emails_stopped_at is not null from public.guest_registrations where id = tests.gr(6)),
                   'DB25 the stop link turns guest emails off for every registration with that email (case and spaces ignored)');
  perform tests.ok((select count(*) from public.audit_log) = n_before + 2
               and (select bool_and(actor is null and changed_columns = array['emails_stopped_at'])
                      from public.audit_log where table_name = 'guest_registrations' and action = 'update'
                                     and row_id in (tests.gr(1)::text, tests.gr(6)::text)),
                   'DB25 the stop is audited with no actor');
  perform tests.as_anon();
  perform tests.ok(public.guest_emails_stop(tok), 'DB25 using the link again still says done');
  perform tests.ok(not public.guest_emails_stop(repeat('a', 64)) and not public.guest_emails_stop('nope') and not public.guest_emails_stop(null),
                   'DB25 an unknown, malformed or missing token changes nothing');
  perform tests.ok(not exists (select 1 from jsonb_array_elements(tests.gi_state() -> 'registrations') x
                                where x ->> 'id' in (tests.gr(1)::text, tests.gr(6)::text)),
                   'DB25 a stopped registration is no longer in the job''s state');
  perform tests.ok(not public.guest_job_claim(tests.gi_secret(), tests.gr(1), 'reminder'), 'DB25 and never claimed');
  -- the same person registers again later: still stopped
  id_new := public.submit_guest_registration(p_gate_secret => tests.gi_gate(), p_ip_hash => 'ip-stop-1', p_full_name => 'Priya Third',
              p_phone => '+91 90000 00101', p_email => 'Priya@Example.test', p_visit_date => tests.gi_today() + 7,
              p_heard_from => null, p_consent => true, p_invite_code => null, p_email_opt_in => true);
  perform tests.as_owner();
  perform tests.ok((select emails_stopped_at is not null from public.guest_registrations where id = id_new),
                   'DB25 a new registration with a stopped email stays stopped');
end $$;
rollback;

-- ---------------------------------------------------------------------
-- Who may call what.
-- ---------------------------------------------------------------------
do $$
begin
  perform tests.ok(has_function_privilege('anon', 'public.guest_job_state(text)', 'execute')
               and not has_function_privilege('authenticated', 'public.guest_job_state(text)', 'execute'),
                   'DB25 the guest job doors are for the anon key only');
  perform tests.ok(has_function_privilege('anon', 'public.guest_emails_stop(text)', 'execute')
               and has_function_privilege('authenticated', 'public.guest_emails_stop(text)', 'execute'),
                   'DB25 the guest stop link works signed in or not');
  perform tests.ok(not has_function_privilege('anon', 'public.member_invite_code()', 'execute')
               and has_function_privilege('authenticated', 'public.member_invite_code()', 'execute'),
                   'DB25 only a signed-in member reads their invite code');
  perform tests.ok(not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                                where s.nspname = 'public' and p.proname = 'submit_guest_registration' and p.pronargs = 8),
                   'DB25 the old eight-argument door is replaced, not left beside the new one');
end $$;

-- ---------------------------------------------------------------------
-- Retention: the guest data follows the registration's 12 months.
-- ---------------------------------------------------------------------
begin;
update public.guest_registrations set created_at = now() - interval '13 months' where id = tests.gr(4);
insert into public.guest_email_log (registration_id, message, status) values (tests.gr(4), 'welcome', 'sent'), (tests.gr(1), 'welcome', 'sent');
insert into public.guest_email_runs (ran_at, outcome) values (now() - interval '91 days', 'ok'), (now() - interval '1 day', 'off');
do $$
declare r jsonb := private.run_retention();
begin
  perform tests.ok(not exists (select 1 from public.guest_email_log where registration_id = tests.gr(4))
               and not exists (select 1 from private.guest_email_tokens where registration_id = tests.gr(4))
               and exists (select 1 from public.guest_email_log where registration_id = tests.gr(1)),
                   'DB25 a registration older than 12 months goes with its send log and token');
  perform tests.ok((select count(*) from public.guest_email_runs where ran_at < now() - interval '90 days') = 0
               and (select count(*) from public.guest_email_runs where outcome = 'off') = 1,
                   'DB25 guest runs older than 90 days are deleted, newer ones kept');
  perform tests.ok(r ? 'guest_email_runs' and r ? 'weekly_email_runs' and r ? 'guest_registrations', 'DB25 the retention job reports them', r::text);
end $$;
insert into public.people (id, full_name, kind) values (tests.gp(9), 'Gone Member', 'member');
update public.guest_registrations set invited_by = tests.gp(9) where id = tests.gr(2);
delete from public.people where id = tests.gp(9);
select tests.ok((select invited_by from public.guest_registrations where id = tests.gr(2)) is null
            and not exists (select 1 from public.invite_codes where person_id = tests.gp(9)),
                'DB25 deleting the inviting person keeps the guest and empties invited_by');
rollback;
