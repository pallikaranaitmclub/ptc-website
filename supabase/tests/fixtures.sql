-- Shared test fixtures. Invented people, fake phone numbers
-- (+91 00000 0000x) and example.test emails only. Loaded as the
-- superuser into the template database after the migrations.
-- Every public table gets at least one row so the access matrix test
-- is meaningful.

insert into auth.users (id, email) values
  (tests.admin_id(),  'admin.one@example.test'),
  (tests.admin2_id(), 'admin.two@example.test'),
  (tests.user_id(),   'plain.user@example.test');

insert into public.admin_users (user_id) values (tests.admin_id());

insert into public.site_settings (key, value, is_public) values
  ('club_name',   '"Test Club"',                 true),
  ('venue',       '{"line1":"Test Hall"}',        true),
  ('alert_email', '"alerts@example.test"',        false);

-- People: each consent flag on and off across the set.
--  p1 Asha:  everything consented
--  p2 Bala:  profile only (phone, email, photo NOT consented)
--  p3 Chitra: NOT public (profile off) though other flags on
--  p4 Dev:   guest of honour, profile + photo + email, no phone
--  p5 Ezhil: alumni, profile + phone only
insert into public.people (id, full_name, bio, photo_path, phone, email, kind,
                           consent_profile, consent_photo, consent_phone, consent_email) values
  ('10000000-0000-4000-8000-000000000001', 'Asha Testperson', 'Bio A',
   'public-media/people/asha.jpg',  '+91 00000 00001', 'asha@example.test',  'member', true,  true,  true,  true),
  ('10000000-0000-4000-8000-000000000002', 'Bala Placeholder', 'Bio B',
   'private-media/people/bala.jpg', '+91 00000 00002', 'bala@example.test',  'member', true,  false, false, false),
  ('10000000-0000-4000-8000-000000000003', 'Chitra Hiddenname', 'Bio C',
   'public-media/people/chitra.jpg','+91 00000 00003', 'chitra@example.test','member', false, true,  true,  true),
  ('10000000-0000-4000-8000-000000000004', 'Dev Chiefguest', 'Bio D',
   'public-media/people/dev.jpg',   '+91 00000 00004', 'dev@example.test',   'guest_of_honour', true, true, false, true),
  ('10000000-0000-4000-8000-000000000005', 'Ezhil Sample', null,
   null,                            '+91 00000 00005', 'ezhil@example.test', 'alumni', true,  false, true,  false);

insert into public.officer_terms (id, person_id, role, term_label, starts_on, ends_on, sort_order) values
  ('11000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'President', '2026-27', '2026-07-01', '2027-06-30', 1),
  ('11000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', 'VP Education', '2026-27', '2026-07-01', '2027-06-30', 2),
  ('11000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', 'Treasurer', '2026-27', '2026-07-01', '2027-06-30', 3);

insert into public.meetings (id, number, title, theme, starts_at, ends_at, status, kind, agenda, recap, venue_override) values
  ('12000000-0000-4000-8000-000000000001', 1, 'First Meeting', 'Beginnings',
   '2026-01-04 04:30+00', '2026-01-04 06:30+00', 'published', 'regular', '[{"time":"10:00","item":"Opening"}]', 'Recap one', null),
  ('12000000-0000-4000-8000-000000000002', 2, 'Draft Meeting', 'Secret theme',
   '2026-01-11 04:30+00', '2026-01-11 06:30+00', 'draft', 'regular', '[]', null, null),
  ('12000000-0000-4000-8000-000000000003', 3, 'Contest Day', 'Contest',
   '2026-02-01 04:30+00', '2026-02-01 07:30+00', 'published', 'contest', '[]', null, 'Test Annex'),
  ('12000000-0000-4000-8000-000000000150', 150, 'Celebration Meeting', 'Milestone',
   '2099-03-01 04:30+00', '2099-03-01 08:30+00', 'published', 'milestone',
   '[{"time":"10:00","item":"Welcome"},{"time":"10:15","item":"Chief guest address"}]', null, 'Test Grand Hall');

insert into public.meeting_guests (id, meeting_id, person_id, role_label) values
  ('13000000-0000-4000-8000-000000000001', '12000000-0000-4000-8000-000000000150', '10000000-0000-4000-8000-000000000004', 'Chief Guest'),
  ('13000000-0000-4000-8000-000000000002', '12000000-0000-4000-8000-000000000150', '10000000-0000-4000-8000-000000000003', 'Guest of Honour');

insert into public.awards (id, person_id, meeting_id, category, title, awarded_on, published) values
  ('14000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '12000000-0000-4000-8000-000000000001', 'meeting_award', 'Best Speaker', '2026-01-04', true),
  ('14000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', '12000000-0000-4000-8000-000000000001', 'meeting_award', 'Best Evaluator', '2026-01-04', true),
  ('14000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', null, 'pathways', 'Level 1', '2026-01-20', false);

insert into public.photos (id, meeting_id, storage_path, caption, alt_text, consent_confirmed, published, sort_order) values
  ('15000000-0000-4000-8000-000000000001', '12000000-0000-4000-8000-000000000001', 'public-media/photos/ok.jpg', 'Public photo', 'Members on stage', true, true, 1),
  ('15000000-0000-4000-8000-000000000002', '12000000-0000-4000-8000-000000000001', 'private-media/photos/noconsent.jpg', 'No consent', 'x', false, true, 2),
  ('15000000-0000-4000-8000-000000000003', '12000000-0000-4000-8000-000000000001', 'public-media/photos/unpublished.jpg', 'Unpublished', 'x', true, false, 3),
  ('15000000-0000-4000-8000-000000000004', '12000000-0000-4000-8000-000000000002', 'public-media/photos/draftmeeting.jpg', 'Draft meeting', 'x', true, true, 4),
  ('15000000-0000-4000-8000-000000000005', null, 'public-media/photos/general.jpg', 'General', 'Club banner', true, true, 5);

insert into public.milestones (id, happened_on, title, body, kind, meeting_id, photo_id, published) values
  ('16000000-0000-4000-8000-000000000001', '2020-01-01', 'Chartered', 'Club chartered', 'charter', null, '15000000-0000-4000-8000-000000000001', true),
  ('16000000-0000-4000-8000-000000000002', '2021-01-01', 'Award year', 'Body', 'award', '12000000-0000-4000-8000-000000000002', '15000000-0000-4000-8000-000000000002', true),
  ('16000000-0000-4000-8000-000000000003', '2022-01-01', 'Hidden milestone', 'Body', 'other', null, null, false);

insert into public.testimonials (id, person_id, quote, consent, published, sort_order) values
  ('17000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Great club', true, true, 1),
  ('17000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'No consent quote', false, true, 2),
  ('17000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003', 'Hidden person quote', true, true, 3),
  ('17000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'Unpublished quote', true, false, 4);

insert into public.newsletters (id, issue_number, title, published_on, pdf_path, cover_path, published) values
  ('18000000-0000-4000-8000-000000000001', 1, 'Issue One', '2026-03-01', 'public-media/newsletters/1.pdf', 'public-media/newsletters/1.jpg', true),
  ('18000000-0000-4000-8000-000000000002', 2, 'Issue Two Draft', null, 'private-media/newsletters/2.pdf', null, false);

insert into public.faqs (id, question, answer, sort_order, published) values
  ('19000000-0000-4000-8000-000000000001', 'Can guests attend?', 'Yes.', 1, true),
  ('19000000-0000-4000-8000-000000000002', 'Draft question?', 'Draft.', 2, false);

insert into public.guestbook_entries (id, display_name, message, relation, status) values
  ('1a000000-0000-4000-8000-000000000001', 'Happy Visitor', 'Congratulations!', 'guest', 'approved'),
  ('1a000000-0000-4000-8000-000000000002', 'Pending Visitor', 'Pending wish', null, 'pending'),
  ('1a000000-0000-4000-8000-000000000003', 'Rude Visitor', 'Rejected wish', null, 'rejected');

insert into public.guest_registrations (id, full_name, phone, email, visit_date, heard_from, consent_at) values
  ('1b000000-0000-4000-8000-000000000001', 'Fake Guest', '+91 00000 00010', 'guest@example.test', '2099-03-01', 'friend', now());

insert into public.rsvps (id, meeting_id, full_name, phone, email, attendee_type, party_size, consent_at) values
  ('1c000000-0000-4000-8000-000000000001', '12000000-0000-4000-8000-000000000150', 'Fake Rsvp', '+91 00000 00011', null, 'guest', 2, now());

insert into public.contact_messages (id, full_name, email, phone, message, consent_at) values
  ('1d000000-0000-4000-8000-000000000001', 'Fake Contact', 'contact@example.test', null, 'Hello club', now());

-- Role board (20261211090000_role_board.sql): one T360 meeting on the
-- India date of meeting 150, a booked role linked to Asha by her invented
-- T360 name, an open role, and one successful sync run.
update public.people set t360_name = 'Asha Testperson' where id = '10000000-0000-4000-8000-000000000001';

insert into public.t360_meetings (t360_meeting_id, meeting_date, t360_number, start_time, end_time, agenda_url) values
  ('e3600000-0000-4000-8000-000000000001', '2099-03-01', 150, '10:00', '14:00',
   'https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/150/e3600000-0000-4000-8000-000000000001');

insert into public.meeting_roles (id, t360_role_id, t360_meeting_id, role_name, classification, status, t360_name, person_id) values
  ('e3620000-0000-4000-8000-000000000001', 'e3610000-0000-4000-8000-000000000001', 'e3600000-0000-4000-8000-000000000001',
   'Toastmaster of the Day', 'Key roles', 'booked', 'Asha Testperson', '10000000-0000-4000-8000-000000000001'),
  ('e3620000-0000-4000-8000-000000000002', 'e3610000-0000-4000-8000-000000000002', 'e3600000-0000-4000-8000-000000000001',
   'General Evaluator', 'Key roles', 'open', null, null);

insert into public.t360_sync_runs (ran_at, outcome, meetings, roles) values
  (now() - interval '1 hour', 'ok', 1, 2);

-- Role booking on the website (20261216090000_site_role_booking.sql): one
-- open slot on meeting 150 (which stays on T360 booking).
insert into public.meeting_role_slots (id, meeting_id, role_name) values
  ('d5200000-0000-4000-8000-000000000001', '12000000-0000-4000-8000-000000000150', 'Timer');

-- Site visitor stats (20261218090000_visitor_stats.sql): one page view and
-- one conversion by an invented visitor code.
insert into public.site_visits (kind, visitor_code, path, source, device, country) values
  ('view', '0123456789abcdef0123456789abcdef', '/visit', 'direct', 'phone', 'IN');
insert into public.site_visits (kind, visitor_code) values
  ('guest_registration', '0123456789abcdef0123456789abcdef');

-- Weekly emails (20261219090000_weekly_emails.sql): one sent email for
-- meeting 1 and one run of the daily job.
insert into public.weekly_email_log (meeting_id, message, person_id, status) values
  ('12000000-0000-4000-8000-000000000001', 'roles_open', '10000000-0000-4000-8000-000000000001', 'sent');

insert into public.weekly_email_runs (ran_at, outcome, meeting_number, message, sent, failed) values
  (now() - interval '1 hour', 'ok', 1, 'roles_open', 1, 0);

-- Guest invites (20261220090000_guest_invites.sql): every person already
-- has an invite code (made by the migration's trigger); one sent welcome
-- for the fake guest and one run of the guest job.
insert into public.guest_email_log (registration_id, message, status) values
  ('1b000000-0000-4000-8000-000000000001', 'welcome', 'sent');

insert into public.guest_email_runs (ran_at, outcome, sent, failed) values
  (now() - interval '1 hour', 'ok', 1, 0);

-- Meeting feedback and voting (20261221090000_feedback_voting.sql): every
-- meeting already has a room (made by the trigger); one candidate and one
-- saved winner for meeting 1, one feedback slip to Asha and one rating.
insert into public.vote_candidates (id, meeting_id, category, name, person_id) values
  ('f7700000-0000-4000-8000-000000000001', '12000000-0000-4000-8000-000000000001', 'best_speaker', 'Asha Testperson',
   '10000000-0000-4000-8000-000000000001');
insert into public.vote_winners (meeting_id, category, candidate_name, person_id) values
  ('12000000-0000-4000-8000-000000000001', 'best_speaker', 'Asha Testperson', '10000000-0000-4000-8000-000000000001');
insert into public.feedback_slips (meeting_id, speaker_person_id, went_well, try_next, writer_name) values
  ('12000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Clear structure', 'Slow down', null);
insert into public.meeting_ratings (meeting_id, stars, enjoyed, come_again, is_member) values
  ('12000000-0000-4000-8000-000000000001', 5, 'Friendly people', 'yes', false);

-- Meeting-day tools (20261222090000_meeting_day.sql): Asha checked in at
-- meeting 1, the fake guest checked in there too, one timed speech and one
-- ah-counter row for her.
insert into public.meeting_attendance (meeting_id, person_id, how) values
  ('12000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'self');
insert into public.meeting_guest_checkins (meeting_id, registration_id) values
  ('12000000-0000-4000-8000-000000000001', '1b000000-0000-4000-8000-000000000001');
insert into public.timer_entries (meeting_id, person_id, name, kind, green_seconds, yellow_seconds, red_seconds, duration_seconds, added_by_timer) values
  ('12000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Asha Testperson', 'speech', 300, 360, 420, 400, true);
insert into public.ah_counter_entries (meeting_id, person_id, name, added_by_counter, ah_count) values
  ('12000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Asha Testperson', true, 2);

-- Grammarian (20261223090000_grammarian.sql): the word of meeting 1 and a
-- note for Asha.
insert into public.grammarian_words (meeting_id, word, meaning) values
  ('12000000-0000-4000-8000-000000000001', 'Immerse', 'To involve deeply');
insert into public.grammarian_entries (meeting_id, person_id, name, added_by_grammarian, word_uses, good_use) values
  ('12000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Asha Testperson', true, 1, 'Vivid opening');

-- Birthdays and anniversaries (20261225090000_special_days.sql).
insert into public.member_special_days (person_id, birthday_month, birthday_day, anniversary_month, anniversary_day) values
  ('10000000-0000-4000-8000-000000000001', 3, 14, 6, 2);

-- Club resources (20261226100000_club_resources.sql).
insert into public.club_resources (category, title, url) values ('evaluation', 'Sample form', 'https://example.test/form.pdf');

-- Saved Table Topics questions (20261226140000_table_topics_questions.sql).
insert into public.table_topics_questions (question, asked_on) values ('What would you put in a time capsule?', '2026-03-01');
