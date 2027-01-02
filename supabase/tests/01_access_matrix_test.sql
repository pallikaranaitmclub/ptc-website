-- DB2 Access matrix. Tables come from the catalog, so a new table in
-- schema public cannot be missed: it must have RLS, fixture rows, no
-- anon or non-admin access, and an entry in the admin insert list.

-- Every public table has RLS enabled and fixture rows to test against.
do $$
declare r record; n bigint;
begin
  perform tests.ok(exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace
                           where s.nspname = 'public' and c.relkind in ('r', 'p')),
                   'DB2 schema public has tables');
  for r in select c.relname, c.relrowsecurity
             from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where s.nspname = 'public' and c.relkind in ('r', 'p') order by 1 loop
    perform tests.ok(r.relrowsecurity, format('DB2 RLS enabled on public.%s', r.relname));
    execute format('select count(*) from public.%I', r.relname) into n;
    perform tests.ok(n > 0, format('DB2 fixtures exist for public.%s', r.relname));
  end loop;
end $$;

-- anon and a logged-in non-admin: no reads, no writes, on every table.
-- The same holds for an admin with two-step sign-in (an authenticator
-- app recorded) whose session did not pass the app code on the website:
-- signed in with the password only, with an email code only, with a
-- token that does not say, or with the app code in a session the
-- website did not check.
begin;
select tests.confirm_admin(tests.admin_id());
insert into storage.objects (bucket_id, name) values ('private-media', 'photos/two-step-check.jpg');
do $$
declare
  r record; who text; j jsonb; n bigint; c text;
begin
  foreach who in array array['anon', 'non-admin', 'two-step admin (password only)',
                             'two-step admin (email code only)', 'two-step admin (token without aal)',
                             'two-step admin (app code passed, session not checked by the website)'] loop
    for r in select c2.relname
               from pg_class c2 join pg_namespace s on s.oid = c2.relnamespace
              where s.nspname = 'public' and c2.relkind in ('r', 'p') order by 1 loop
      perform tests.as_owner();
      execute format('select to_jsonb(t) from public.%I t limit 1', r.relname) into j;
      -- the first column that an update may name (not an identity column)
      select a.attname into c from pg_attribute a
       where a.attrelid = format('public.%I', r.relname)::regclass and a.attnum > 0
         and not a.attisdropped and a.attidentity = '' and a.attgenerated = '' order by a.attnum limit 1;
      perform tests.as_matrix_caller(who);

      -- select
      begin
        execute format('select count(*) from public.%I', r.relname) into n;
        perform tests.ok(n = 0, format('DB2 %s select on %s sees no rows', who, r.relname), n || ' rows visible');
      exception when insufficient_privilege then
        perform tests.ok(true, format('DB2 %s select on %s is denied', who, r.relname));
      end;
      -- insert (a copy of a real row, so only access rules can stop it)
      perform tests.throws(
        -- overriding system value: an identity column must not stop the
        -- insert before the access check does (t360_sync_runs.id)
        format('insert into public.%I overriding system value select * from jsonb_populate_record(null::public.%I, %L::jsonb)',
               r.relname, r.relname, j),
        '42501', format('DB2 %s insert on %s is refused', who, r.relname));
      -- update
      begin
        execute format('update public.%I set %I = %I', r.relname, c, c);
        get diagnostics n = row_count;
        perform tests.ok(n = 0, format('DB2 %s update on %s changes no rows', who, r.relname), n || ' rows changed');
      exception when insufficient_privilege then
        perform tests.ok(true, format('DB2 %s update on %s is denied', who, r.relname));
      end;
      -- delete
      begin
        execute format('delete from public.%I', r.relname);
        get diagnostics n = row_count;
        perform tests.ok(n = 0, format('DB2 %s delete on %s removes no rows', who, r.relname), n || ' rows deleted');
      exception when insufficient_privilege then
        perform tests.ok(true, format('DB2 %s delete on %s is denied', who, r.relname));
      end;
    end loop;
  end loop;
  perform tests.as_owner();
end $$;

-- The same four sessions: every admin function refuses, stored files
-- are out of reach, and is_admin() is false. Functions come from the
-- catalog (every public function named admin_*), so a new one cannot be
-- missed. admin_second_step_state only reports on the caller.
do $$
declare
  r record; who text; n bigint;
begin
  foreach who in array array['two-step admin (password only)', 'two-step admin (email code only)',
                             'two-step admin (token without aal)',
                             'two-step admin (app code passed, session not checked by the website)'] loop
    perform tests.as_matrix_caller(who);
    perform tests.ok(public.is_admin() is false, format('DB2 %s: is_admin() is false', who));
    for r in select p.oid::regprocedure::text as sig,
                    format('select %s public.%I(%s)', case when p.proretset then '* from' else '' end, p.proname,
                           coalesce((select string_agg('null::' || format_type(t, null), ', ' order by o)
                                       from unnest(p.proargtypes::oid[]) with ordinality as a(t, o)), '')) as call
               from pg_proc p join pg_namespace s on s.oid = p.pronamespace
              where s.nspname = 'public' and p.proname like 'admin\_%' and p.proname <> 'admin_second_step_state'
                -- the self-confirm step comes before the admin pages open; DB36 covers it
                and not (who like '%session not checked%' and p.proname = 'admin_confirm_own_second_step')
              order by 1 loop
      perform tests.throws(r.call, '42501', format('DB2 %s: %s refuses', who, r.sig));
    end loop;
    select count(*) into n from storage.objects;
    perform tests.ok(n = 0, format('DB2 %s sees no stored files', who), n || ' visible');
    perform tests.throws($q$insert into storage.objects (bucket_id, name) values ('private-media', 'photos/two-step-new.jpg')$q$,
                         '42501', format('DB2 %s cannot add a stored file', who));
    delete from storage.objects;
    get diagnostics n = row_count;
    perform tests.ok(n = 0, format('DB2 %s removes no stored files', who), n || ' removed');
  end loop;

  -- The very same admin, in a session that passed the app code.
  perform tests.as_session(tests.admin_id(), 'aal2', array['password', 'totp']);
  perform tests.ok(public.is_admin(), 'DB2 two-step admin (app code passed): is_admin() is true');
  perform tests.ok(tests.cnt('select * from public.people') > 0 and tests.cnt('select * from public.audit_log') > 0
                   and tests.cnt('select * from storage.objects') > 0,
                   'DB2 two-step admin (app code passed) reads admin tables and stored files');
  perform tests.lives('select * from public.admin_list_admins()', 'DB2 two-step admin (app code passed) may list admins');
  perform tests.as_owner();
  perform tests.ok((select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                     where s.nspname = 'public' and p.proname like 'admin\_%') >= 10,
                   'DB2 the catalog lists the admin functions');
end $$;
rollback;

-- Admin: full CRUD on every admin-managed table (all public tables
-- except audit_log, t360_sync_runs, site_visits and the two weekly email logs,
-- which admins may only read).
do $$
declare
  r record; t text; key_col text; new_key text; n bigint; c text;
  ins constant jsonb := jsonb_build_object(
    'site_settings',       $q$insert into public.site_settings (key, value) values ('t_admin', '1') returning key$q$,
    'people',              $q$insert into public.people (full_name) values ('Admin Made Person') returning id::text$q$,
    'admin_users',         $q$insert into public.admin_users (user_id) values (tests.admin2_id()) returning user_id::text$q$,
    'officer_terms',       $q$insert into public.officer_terms (person_id, role, term_label, starts_on) values ('10000000-0000-4000-8000-000000000005', 'Secretary', '2026-27', '2026-07-01') returning id::text$q$,
    'meetings',            $q$insert into public.meetings (number, title, starts_at) values (999, 'Admin meeting', now()) returning id::text$q$,
    'meeting_guests',      $q$insert into public.meeting_guests (meeting_id, person_id, role_label) values ('12000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000005', 'Guest') returning id::text$q$,
    'awards',              $q$insert into public.awards (person_id, category, title, awarded_on) values ('10000000-0000-4000-8000-000000000001', 'contest', 'Winner', current_date) returning id::text$q$,
    'photos',              $q$insert into public.photos (storage_path) values ('private-media/photos/admin.jpg') returning id::text$q$,
    'milestones',          $q$insert into public.milestones (happened_on, title) values (current_date, 'Admin milestone') returning id::text$q$,
    'testimonials',        $q$insert into public.testimonials (person_id, quote) values ('10000000-0000-4000-8000-000000000001', 'Quote') returning id::text$q$,
    'newsletters',         $q$insert into public.newsletters (issue_number, title) values (99, 'Admin issue') returning id::text$q$,
    'faqs',                $q$insert into public.faqs (question, answer) values ('Q?', 'A.') returning id::text$q$,
    'guestbook_entries',   $q$insert into public.guestbook_entries (display_name, message) values ('Admin', 'Wish') returning id::text$q$,
    'guest_registrations', $q$insert into public.guest_registrations (full_name, phone, visit_date, consent_at) values ('Walk In', '+91 00000 00020', current_date, now()) returning id::text$q$,
    'rsvps',               $q$insert into public.rsvps (meeting_id, full_name, phone, attendee_type, party_size, consent_at) values ('12000000-0000-4000-8000-000000000150', 'Admin Rsvp', '+91 00000 00021', 'member', 1, now()) returning id::text$q$,
    'contact_messages',    $q$insert into public.contact_messages (full_name, message, consent_at) values ('Admin Contact', 'Note', now()) returning id::text$q$,
    't360_meetings',       $q$insert into public.t360_meetings (t360_meeting_id, meeting_date) values ('e3600000-0000-4000-8000-0000000000a1', '2099-04-05') returning t360_meeting_id::text$q$,
    'meeting_roles',       $q$insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status) values ('e3610000-0000-4000-8000-0000000000a1', 'e3600000-0000-4000-8000-000000000001', 'Timer', 'open') returning id::text$q$,
    'meeting_role_slots',  $q$insert into public.meeting_role_slots (meeting_id, role_name) values ('12000000-0000-4000-8000-000000000150', 'Admin Slot') returning id::text$q$,
    'vote_candidates',     $q$insert into public.vote_candidates (meeting_id, category, name) values ('12000000-0000-4000-8000-000000000150', 'best_role_player', 'Admin Candidate') returning id::text$q$,
    'vote_winners',        $q$insert into public.vote_winners (meeting_id, category, candidate_name) values ('12000000-0000-4000-8000-000000000150', 'best_evaluator', 'Admin Winner') returning id::text$q$,
    'member_special_days', $q$insert into public.member_special_days (person_id, birthday_month, birthday_day) values ('10000000-0000-4000-8000-000000000005', 2, 29) returning id::text$q$,
    'club_resources',      $q$insert into public.club_resources (category, title, url) values ('other', 'Admin resource', 'https://example.test/') returning id::text$q$,
    'table_topics_questions', $q$insert into public.table_topics_questions (question) values ('Admin question?') returning id::text$q$
  );
begin
  for r in select c2.relname
             from pg_class c2 join pg_namespace s on s.oid = c2.relnamespace
            where s.nspname = 'public' and c2.relkind in ('r', 'p') and c2.relname not in ('audit_log', 't360_sync_runs', 'site_visits', 'weekly_email_log', 'weekly_email_runs',
                                  'invite_codes', 'guest_email_log', 'guest_email_runs',
                                  'meeting_rooms', 'feedback_slips', 'meeting_ratings',
                                  'meeting_attendance', 'meeting_guest_checkins', 'timer_entries', 'ah_counter_entries',
                                  'grammarian_words', 'grammarian_entries')
            order by 1 loop
    t := r.relname;
    perform tests.ok(ins ? t, format('DB2 admin test covers public.%s', t));
    continue when not ins ? t;
    key_col := case t when 'site_settings' then 'key' when 'admin_users' then 'user_id'
                      when 't360_meetings' then 't360_meeting_id' else 'id' end;
    select a.attname into c from pg_attribute a
     where a.attrelid = format('public.%I', t)::regclass and a.attnum > 0
       and not a.attisdropped order by a.attnum limit 1;
    perform tests.as_user(tests.admin_id());
    begin
      execute format('select count(*) from public.%I', t) into n;
      perform tests.ok(n > 0, format('DB2 admin select on %s sees rows', t));
    exception when others then
      perform tests.ok(false, format('DB2 admin select on %s sees rows', t), sqlerrm);
    end;
    begin
      execute ins ->> t into new_key;
      perform tests.ok(new_key is not null, format('DB2 admin insert on %s works', t));
      if t <> 'admin_users' then   -- admin_users rows are added and removed, not edited
        execute format('update public.%I set %I = %I where %I::text = %L', t, c, c, key_col, new_key);
        get diagnostics n = row_count;
        perform tests.ok(n = 1, format('DB2 admin update on %s works', t), n || ' rows');
      end if;
      execute format('delete from public.%I where %I::text = %L', t, key_col, new_key);
      get diagnostics n = row_count;
      perform tests.ok(n = 1, format('DB2 admin delete on %s works', t), n || ' rows');
    exception when others then
      perform tests.ok(false, format('DB2 admin CRUD on %s', t), sqlstate || ' ' || sqlerrm);
    end;
    perform tests.as_owner();
  end loop;
end $$;

-- audit_log: admins read it; nobody edits it through the API.
begin;
select tests.as_user(tests.admin_id());
select tests.ok(tests.cnt('select * from public.audit_log') > 0, 'DB2 admin can read audit_log');
select tests.throws($$insert into public.audit_log (table_name, row_id, action) values ('x', 'x', 'insert')$$,
                    '42501', 'DB2 admin cannot insert into audit_log');
select tests.throws($$update public.audit_log set table_name = 'x'$$, '42501', 'DB2 admin cannot update audit_log');
select tests.throws($$delete from public.audit_log$$, '42501', 'DB2 admin cannot delete from audit_log');
select tests.throws($$update public.admin_users set added_by = null$$, '42501', 'DB2 admin_users rows cannot be edited in place');
rollback;

-- t360_sync_runs: a system log. Admins read it; nobody writes it through the API.
begin;
select tests.as_user(tests.admin_id());
select tests.ok(tests.cnt('select * from public.t360_sync_runs') > 0, 'DB2 admin can read t360_sync_runs');
select tests.throws($$insert into public.t360_sync_runs (outcome) values ('ok')$$,
                    '42501', 'DB2 admin cannot insert into t360_sync_runs');
select tests.throws($$update public.t360_sync_runs set outcome = 'ok'$$, '42501', 'DB2 admin cannot update t360_sync_runs');
select tests.throws($$delete from public.t360_sync_runs$$, '42501', 'DB2 admin cannot delete from t360_sync_runs');
rollback;

-- site_visits: page views and conversion events, written only through
-- record_site_visit. Admins read them; nobody writes them through the API.
begin;
select tests.as_user(tests.admin_id());
select tests.ok(tests.cnt('select * from public.site_visits') > 0, 'DB2 admin can read site_visits');
select tests.throws($$insert into public.site_visits (kind, visitor_code, path) values ('view', repeat('a', 32), '/')$$,
                    '42501', 'DB2 admin cannot insert into site_visits');
select tests.throws($$update public.site_visits set path = '/'$$, '42501', 'DB2 admin cannot update site_visits');
select tests.throws($$delete from public.site_visits$$, '42501', 'DB2 admin cannot delete from site_visits');
rollback;

-- weekly_email_log and weekly_email_runs: written only through the
-- weekly_job_* doors. Admins read them; nobody writes them through the API.
begin;
select tests.as_user(tests.admin_id());
select tests.ok(tests.cnt('select * from public.weekly_email_log') > 0, 'DB2 admin can read weekly_email_log');
select tests.ok(tests.cnt('select * from public.weekly_email_runs') > 0, 'DB2 admin can read weekly_email_runs');
select tests.throws($$insert into public.weekly_email_runs (outcome) values ('ok')$$, '42501', 'DB2 admin cannot insert into weekly_email_runs');
select tests.throws($$update public.weekly_email_runs set outcome = 'ok'$$, '42501', 'DB2 admin cannot update weekly_email_runs');
select tests.throws($$delete from public.weekly_email_log$$, '42501', 'DB2 admin cannot delete from weekly_email_log');
rollback;

-- meeting_rooms: made by a trigger, voting changed by doors. Admins read only.
-- feedback_slips and meeting_ratings: written by doors; admins read and delete
-- (moderation, audited) but never edit.
begin;
select tests.as_user(tests.admin_id());
select tests.ok(tests.cnt('select * from public.meeting_rooms') > 0, 'DB2 admin can read meeting_rooms');
select tests.throws($$insert into public.meeting_rooms (meeting_id, code) values ('12000000-0000-4000-8000-000000000001', 'abcdefabcdefabcd')$$,
                    '42501', 'DB2 admin cannot insert into meeting_rooms');
select tests.throws($$update public.meeting_rooms set voting_status = 'open'$$, '42501', 'DB2 admin cannot update meeting_rooms');
select tests.ok(tests.cnt('select * from public.feedback_slips') > 0 and tests.cnt('select * from public.meeting_ratings') > 0,
                'DB2 admin can read feedback_slips and meeting_ratings');
select tests.throws($$update public.feedback_slips set went_well = 'x'$$, '42501', 'DB2 admin cannot edit feedback_slips');
select tests.throws($$update public.meeting_ratings set stars = 1$$, '42501', 'DB2 admin cannot edit meeting_ratings');
select tests.lives($$delete from public.meeting_ratings$$, 'DB2 admin can delete meeting_ratings');
rollback;

-- Meeting-day tables (attendance, guest check-ins, timer and ah-counter rows):
-- written only by doors (audited); admins read, never write directly.
begin;
select tests.as_user(tests.admin_id());
select tests.ok(tests.cnt('select * from public.meeting_attendance') > 0 and tests.cnt('select * from public.meeting_guest_checkins') > 0
            and tests.cnt('select * from public.timer_entries') > 0 and tests.cnt('select * from public.ah_counter_entries') > 0,
                'DB2 admin can read the meeting-day tables');
select tests.throws($$insert into public.meeting_attendance (meeting_id, person_id, how) values ('12000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', 'host')$$,
                    '42501', 'DB2 admin cannot insert into meeting_attendance directly');
select tests.throws($$delete from public.meeting_attendance$$, '42501', 'DB2 admin cannot delete from meeting_attendance directly');
select tests.throws($$update public.timer_entries set duration_seconds = 1$$, '42501', 'DB2 admin cannot edit timer_entries directly');
select tests.throws($$update public.ah_counter_entries set ah_count = 1$$, '42501', 'DB2 admin cannot edit ah_counter_entries directly');
select tests.throws($$delete from public.meeting_guest_checkins$$, '42501', 'DB2 admin cannot delete meeting_guest_checkins directly');
rollback;

-- Grammarian tables (word of the day, notes per speaker): written only by
-- doors (audited); admins read, never write directly.
begin;
select tests.as_user(tests.admin_id());
select tests.ok(tests.cnt('select * from public.grammarian_words') > 0 and tests.cnt('select * from public.grammarian_entries') > 0,
                'DB2 admin can read the grammarian tables');
select tests.throws($$update public.grammarian_words set word = 'x'$$, '42501', 'DB2 admin cannot edit grammarian_words directly');
select tests.throws($$update public.grammarian_entries set word_uses = 1$$, '42501', 'DB2 admin cannot edit grammarian_entries directly');
select tests.throws($$delete from public.grammarian_entries$$, '42501', 'DB2 admin cannot delete grammarian_entries directly');
rollback;

-- Functions in public: anon may execute only the allowlisted doors.
do $$
declare
  allow_anon constant text[] := array[
    'public_settings', 'public_people', 'public_excom', 'public_meetings', 'public_meeting',
    'public_awards', 'public_photos', 'public_milestones', 'public_testimonials',
    'public_newsletters', 'public_faqs', 'public_guestbook', 'public_celebration',
    'submit_guest_registration', 'submit_rsvp', 'submit_guestbook_entry',
    'submit_contact_message', 'mark_alert_status', 'public_meeting_roles', 't360_apply_snapshot',
    'public_meeting_slots', 'public_meeting_agenda', 'record_site_visit',
    'weekly_job_state', 'weekly_job_claim', 'weekly_job_mark', 'weekly_job_record_run', 'weekly_emails_stop',
    'guest_job_state', 'guest_job_claim', 'guest_job_mark', 'guest_job_record_run', 'guest_emails_stop',
    'public_meeting_room', 'room_cast_vote', 'room_my_votes', 'room_submit_slip', 'room_rate_meeting',
    'room_guest_check_in', 'public_meeting_word', 'public_meeting_recap',
    'special_days_job_claim', 'special_days_job_mark', 'flyer_job_claim', 'flyer_job_mark'];
  -- anon only: the T360 sync and the weekly email job call these with the
  -- anon key and their own secret.
  anon_only constant text[] := array['t360_apply_snapshot',
    'weekly_job_state', 'weekly_job_claim', 'weekly_job_mark', 'weekly_job_record_run',
    'guest_job_state', 'guest_job_claim', 'guest_job_mark', 'guest_job_record_run',
    'special_days_job_claim', 'special_days_job_mark', 'flyer_job_claim', 'flyer_job_mark'];
  -- Callable by any logged-in user; each admin one checks is_admin() itself,
  -- each member one acts only on the caller's own people row.
  allow_admin constant text[] := array['is_admin', 'admin_add_by_email', 'admin_list_admins',
    'admin_second_step_state', 'admin_confirm_own_second_step', 'admin_confirm_second_step', 'admin_require_second_step',
    'admin_second_step_begin_try', 'admin_second_step_passed',
    'member_my_profile', 'member_update_profile',
    'member_book_role', 'member_withdraw_role', 'member_update_role_details', 'member_my_roles',
    'member_weekly_emails', 'member_set_weekly_emails', 'member_invite_code',
    'admin_visitor_stats', 'admin_weekly_test_slot',
    'member_meeting_room', 'member_my_rooms', 'member_fill_candidates', 'member_add_candidate',
    'member_rename_candidate', 'member_remove_candidate', 'member_set_voting', 'member_vote_results',
    'member_save_winner', 'member_cast_vote', 'member_my_votes', 'member_submit_slip',
    'member_my_feedback_slips', 'member_rate_meeting', 'admin_meeting_rating_summary',
    'member_check_in', 'member_my_check_in', 'member_meeting_attendance', 'member_mark_present', 'member_unmark_present',
    'member_timer_sheet', 'member_timer_save', 'member_timer_add', 'member_timer_remove',
    'member_ah_sheet', 'member_ah_bump', 'member_ah_add', 'member_ah_remove',
    'member_my_meeting_stats', 'member_my_meeting_tools',
    'member_grammarian_sheet', 'member_grammarian_word_save', 'member_grammarian_save', 'member_grammarian_bump', 'member_grammarian_add',
    'member_grammarian_remove', 'member_my_grammar_notes',
    'member_meeting_recap', 'member_my_history', 'admin_member_history', 'admin_role_report',
    'member_special_days', 'member_set_special_days', 'member_club_resources',
    'member_table_topics_questions', 'member_add_table_topics_question', 'member_remove_table_topics_question'];
  -- Admin-only readers that run with the caller's rights, so RLS applies as well
  -- as their own is_admin() check (never SECURITY DEFINER).
  invoker_admin constant text[] := array['admin_visitor_stats', 'admin_meeting_rating_summary'];
  allow_auth text[];
  got text[];
begin
  select coalesce(array_agg(p.proname::text order by p.proname), '{}') into got
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute');
  perform tests.ok(got @> allow_anon and got <@ allow_anon,
                   'DB2 anon can execute exactly the allowlisted doors in public',
                   'anon can execute: ' || array_to_string(got, ', '));

  select array_agg(x) into allow_auth from unnest(allow_anon || allow_admin) x where x <> all (anon_only);
  select coalesce(array_agg(p.proname::text order by p.proname), '{}') into got
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute');
  perform tests.ok(got @> allow_auth and got <@ allow_auth,
                   'DB2 authenticated can execute exactly the doors (not the T360 sync door) plus is_admin and the admin-only functions',
                   'authenticated can execute: ' || array_to_string(got, ', '));

  select coalesce(array_agg(p.proname::text), '{}') into got
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname = any (allow_anon || allow_admin) and p.proname <> all (invoker_admin)
     and not p.prosecdef;
  perform tests.ok(got = '{}', 'DB2 every door is SECURITY DEFINER', array_to_string(got, ', '));
  select coalesce(array_agg(p.proname::text), '{}') into got
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname = any (invoker_admin) and p.prosecdef;
  perform tests.ok(got = '{}', 'DB2 the admin-only readers run with the caller''s rights', array_to_string(got, ', '));

  select coalesce(array_agg(p.proname::text), '{}') into got
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname like 'public\_%' and p.provolatile <> 's';
  perform tests.ok(got = '{}', 'DB2 every read door is STABLE', array_to_string(got, ', '));

  perform tests.ok(not has_schema_privilege('anon', 'private', 'usage')
               and not has_schema_privilege('authenticated', 'private', 'usage'),
                   'DB2 schema private is not usable by anon or authenticated');
  select coalesce(array_agg(p.proname::text), '{}') into got
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'private'
     and (has_function_privilege('anon', p.oid, 'execute')
          or has_function_privilege('authenticated', p.oid, 'execute'));
  perform tests.ok(got = '{}', 'DB2 no private function is executable by anon or authenticated',
                   array_to_string(got, ', '));
  select coalesce(array_agg(c.relname::text), '{}') into got
    from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname = 'private' and c.relkind in ('r', 'p')
     and (has_table_privilege('anon', c.oid, 'select,insert,update,delete')
          or has_table_privilege('authenticated', c.oid, 'select,insert,update,delete'));
  perform tests.ok(got = '{}', 'DB2 no private table is accessible to anon or authenticated',
                   array_to_string(got, ', '));
end $$;

-- Storage: buckets exist; only admins write; only admins read private-media.
select tests.ok((select public from storage.buckets where id = 'public-media') is true,
                'DB2 bucket public-media exists and is public');
select tests.ok((select public from storage.buckets where id = 'private-media') is false,
                'DB2 bucket private-media exists and is private');
insert into storage.objects (bucket_id, name) values
  ('private-media', 'people/secret.jpg'), ('public-media', 'photos/ok.jpg');

begin;
select tests.as_anon();
select tests.throws($$insert into storage.objects (bucket_id, name) values ('public-media', 'x.jpg')$$,
                    '42501', 'DB2 anon cannot upload to public-media');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('private-media', 'x.jpg')$$,
                    '42501', 'DB2 anon cannot upload to private-media');
select tests.ok(tests.cnt($$select * from storage.objects where bucket_id = 'private-media'$$) = 0,
                'DB2 anon cannot list private-media');
select tests.ok(tests.cnt($$select * from storage.objects where bucket_id = 'public-media'$$) = 0,
                'DB2 anon cannot list public-media through the API');
rollback;

begin;
select tests.as_user(tests.user_id());
select tests.throws($$insert into storage.objects (bucket_id, name) values ('public-media', 'x.jpg')$$,
                    '42501', 'DB2 non-admin cannot upload to public-media');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('private-media', 'x.jpg')$$,
                    '42501', 'DB2 non-admin cannot upload to private-media');
select tests.ok(tests.cnt($$select * from storage.objects where bucket_id = 'private-media'$$) = 0,
                'DB2 non-admin cannot list private-media');
do $$ declare n bigint; begin
  update storage.objects set name = name; get diagnostics n = row_count;
  perform tests.ok(n = 0, 'DB2 non-admin cannot update storage objects');
  delete from storage.objects; get diagnostics n = row_count;
  perform tests.ok(n = 0, 'DB2 non-admin cannot delete storage objects');
end $$;
rollback;

begin;
select tests.as_user(tests.admin_id());
select tests.lives($$insert into storage.objects (bucket_id, name) values ('public-media', 'photos/unpublished.jpg')$$,
                   'DB2 admin can upload to public-media (a consented row has that path)');
select tests.lives($$insert into storage.objects (bucket_id, name) values ('private-media', 'a.jpg')$$,
                   'DB2 admin can upload to private-media');
select tests.ok(tests.cnt($$select * from storage.objects where bucket_id = 'private-media'$$) = 2,
                'DB2 admin can list private-media');
do $$ declare n bigint; begin
  update storage.objects set name = name || '.old' where bucket_id = 'private-media' and name = 'a.jpg';
  get diagnostics n = row_count;
  perform tests.ok(n = 1, 'DB2 admin can rename storage objects in private-media');
  update storage.objects set bucket_id = 'private-media' where bucket_id = 'public-media' and name = 'photos/unpublished.jpg';
  get diagnostics n = row_count;
  perform tests.ok(n = 1, 'DB2 admin can move a file from public-media to private-media');
  delete from storage.objects where name in ('a.jpg.old', 'photos/unpublished.jpg'); get diagnostics n = row_count;
  perform tests.ok(n = 2, 'DB2 admin can delete storage objects in private-media');
  delete from storage.objects where bucket_id = 'public-media' and name = 'photos/ok.jpg'; get diagnostics n = row_count;
  perform tests.ok(n = 1, 'DB2 admin can delete storage objects in public-media');
end $$;
rollback;
