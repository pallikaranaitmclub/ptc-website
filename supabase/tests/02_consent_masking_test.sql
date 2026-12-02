-- DB3 Consent masking in the read doors, called as anon.

begin;
select tests.as_anon();

-- Leak scan: everything every read door returns, as one text blob,
-- must not contain any value that is unconsented, unpublished or private.
do $$
declare
  blob text;
  forbidden text[] := array[
    -- Bala: profile public, but phone, email, photo not consented
    '+91 00000 00002', 'bala@example.test', 'private-media/people/bala.jpg',
    -- Chitra: not public at all (other flags on)
    'Chitra Hiddenname', '+91 00000 00003', 'chitra@example.test', 'public-media/people/chitra.jpg',
    'Hidden person quote', 'Best Evaluator', 'VP Education',
    -- Dev: phone not consented; Ezhil: email not consented
    '+91 00000 00004', 'ezhil@example.test',
    -- photos without consent, unpublished, or on a draft meeting
    'private-media/photos/noconsent.jpg', 'public-media/photos/unpublished.jpg',
    'public-media/photos/draftmeeting.jpg',
    -- unpublished content
    'Draft Meeting', 'Secret theme', 'Hidden milestone', 'No consent quote', 'Unpublished quote',
    'Issue Two Draft', 'private-media/newsletters/2.pdf', 'Draft question?', 'Level 1',
    -- guestbook not approved
    'Pending wish', 'Rejected wish', 'Pending Visitor', 'Rude Visitor',
    -- private settings
    'alert_email', 'alerts@example.test',
    -- admin-only tables
    'Fake Guest', 'Fake Rsvp', 'Fake Contact', '+91 00000 00010', '+91 00000 00011',
    'guest@example.test', 'contact@example.test'];
  f text;
  leaks text[] := '{}';
begin
  blob := concat_ws(' | ',
    (select jsonb_agg(t)::text from public.public_settings() t),
    (select jsonb_agg(t)::text from public.public_people() t),
    (select jsonb_agg(t)::text from public.public_excom() t),
    (select jsonb_agg(t)::text from public.public_meetings() t),
    (select jsonb_agg(t)::text from public.public_meeting(1) t),
    (select jsonb_agg(t)::text from public.public_meeting(2) t),
    (select jsonb_agg(t)::text from public.public_meeting(150) t),
    (select jsonb_agg(t)::text from public.public_awards() t),
    (select jsonb_agg(t)::text from public.public_photos(null) t),
    (select jsonb_agg(t)::text from public.public_photos(1) t),
    (select jsonb_agg(t)::text from public.public_photos(2) t),
    (select jsonb_agg(t)::text from public.public_milestones() t),
    (select jsonb_agg(t)::text from public.public_testimonials() t),
    (select jsonb_agg(t)::text from public.public_newsletters() t),
    (select jsonb_agg(t)::text from public.public_faqs() t),
    (select jsonb_agg(t)::text from public.public_guestbook(100, 0) t),
    (select public.public_celebration()::text));
  perform tests.ok(length(blob) > 500, 'DB3 read doors return content to scan');
  foreach f in array forbidden loop
    if position(f in blob) > 0 then leaks := leaks || f; end if;
  end loop;
  perform tests.ok(leaks = '{}', 'DB3 no read door leaks an unconsented, unpublished or private value',
                   'leaked: ' || array_to_string(leaks, ', '));
end $$;

-- people: consented fields appear, unconsented are null, non-public absent
select tests.ok((select count(*) from public.public_people()) = 4, 'DB3 public_people lists only the 4 public people');
select tests.ok((select phone = '+91 00000 00001' and email = 'asha@example.test'
                        and photo_path = 'public-media/people/asha.jpg'
                   from public.public_people() where full_name = 'Asha Testperson'),
                'DB3 fully consented person shows phone, email and photo');
select tests.ok((select phone is null and email is null and photo_path is null and bio = 'Bio B'
                   from public.public_people() where full_name = 'Bala Placeholder'),
                'DB3 profile-only person shows no phone, email or photo');
select tests.ok((select phone is null and email = 'dev@example.test' and photo_path is not null
                   from public.public_people() where full_name = 'Dev Chiefguest'),
                'DB3 phone hidden when only phone consent is off');
select tests.ok((select phone = '+91 00000 00005' and email is null
                   from public.public_people() where full_name = 'Ezhil Sample'),
                'DB3 email hidden when only email consent is off');
select tests.ok(not exists (select 1 from public.public_people() where full_name like 'Chitra%'),
                'DB3 person without consent_profile is absent even with other flags on');

-- ExCom
select tests.ok((select array_agg(role order by sort_order) from public.public_excom()) = array['President', 'Treasurer'],
                'DB3 public_excom omits officers who are not public');
select tests.ok((select phone is null and photo_path is null from public.public_excom() where role = 'Treasurer'),
                'DB3 public_excom masks unconsented fields');

-- meetings
select tests.ok((select array_agg(number order by number) from public.public_meetings()) = array[1, 3, 150],
                'DB3 public_meetings lists only published meetings');
select tests.ok((select count(*) from public.public_meeting(2)) = 0, 'DB3 public_meeting hides a draft meeting');
select tests.ok((select recap = 'Recap one' and jsonb_array_length(agenda) = 1 from public.public_meeting(1)),
                'DB3 public_meeting returns agenda and recap of a published meeting');

-- awards
select tests.ok((select array_agg(title) from public.public_awards()) = array['Best Speaker'],
                'DB3 public_awards only for public people and published awards');

-- photos
select tests.ok((select array_agg(storage_path order by sort_order) from public.public_photos(null))
                  = array['public-media/photos/ok.jpg', 'public-media/photos/general.jpg'],
                'DB3 public_photos returns only consented, published photos (not on draft meetings)');
select tests.ok((select array_agg(storage_path) from public.public_photos(1)) = array['public-media/photos/ok.jpg'],
                'DB3 public_photos filters by meeting number');
select tests.ok((select count(*) from public.public_photos(2)) = 0, 'DB3 public_photos returns nothing for a draft meeting');

-- milestones
select tests.ok((select array_agg(title order by happened_on) from public.public_milestones()) = array['Chartered', 'Award year'],
                'DB3 public_milestones lists only published milestones');
select tests.ok((select photo_path from public.public_milestones() where title = 'Chartered') = 'public-media/photos/ok.jpg',
                'DB3 milestone shows its photo when the photo is public');
select tests.ok((select photo_path is null and meeting_number is null from public.public_milestones() where title = 'Award year'),
                'DB3 milestone hides an unconsented photo and a draft meeting');

-- testimonials, newsletters, faqs, settings
select tests.ok((select array_agg(quote) from public.public_testimonials()) = array['Great club'],
                'DB3 public_testimonials needs consent, published and a public person');
select tests.ok((select array_agg(issue_number) from public.public_newsletters()) = array[1],
                'DB3 public_newsletters lists only published issues');
select tests.ok((select array_agg(question) from public.public_faqs()) = array['Can guests attend?'],
                'DB3 public_faqs lists only published faqs');
select tests.ok((select array_agg(key order by key) from public.public_settings()) = array['club_name', 'venue'],
                'DB3 public_settings returns only public settings');

-- guestbook
select tests.ok((select array_agg(message) from public.public_guestbook(100, 0)) = array['Congratulations!'],
                'DB3 public_guestbook returns only approved entries');
select tests.ok(not exists (select 1 from jsonb_object_keys(
                  (select to_jsonb(t) from public.public_guestbook(1, 0) t)) k
                  where k in ('phone', 'email', 'ip_hash', 'status', 'reviewed_by')),
                'DB3 public_guestbook exposes no contact or review fields');
select tests.ok((select count(*) from public.public_guestbook(1, 1)) = 0, 'DB3 public_guestbook honours offset');

-- celebration
select tests.ok((select (c ->> 'number')::int = 150 and jsonb_array_length(c -> 'agenda') = 2
                   from public.public_celebration() c),
                'DB3 public_celebration returns the milestone meeting with its agenda');
select tests.ok((select jsonb_agg(g ->> 'full_name') from jsonb_array_elements(public.public_celebration() -> 'chief_guests') g)
                  = '["Dev Chiefguest"]'::jsonb,
                'DB3 public_celebration lists only public chief guests');
select tests.ok((select g ->> 'phone' is null and g ->> 'photo_path' = 'public-media/people/dev.jpg'
                   from jsonb_array_elements(public.public_celebration() -> 'chief_guests') g),
                'DB3 public_celebration masks chief guest fields by consent');
rollback;

-- A meeting draft-only celebration is not shown.
begin;
update public.meetings set status = 'draft' where number = 150;
select tests.as_anon();
select tests.ok(public.public_celebration() is null, 'DB3 public_celebration is empty when the milestone meeting is a draft');
rollback;

-- Two layers keep unconsented photos private: table constraints keep
-- them out of the public bucket, and the doors check the flags too.
begin;
select tests.throws($$insert into public.photos (storage_path, published) values ('public-media/photos/x.jpg', true)$$,
                    '23514', 'DB3 an unconsented photo cannot be stored in public-media', 'photos_public_needs_consent');
select tests.throws($$update public.people set consent_photo = false where full_name = 'Asha Testperson'$$,
                    '23514', 'DB3 photo consent cannot be withdrawn while the file is in public-media',
                    'people_public_photo_needs_consent');
-- door layer on its own: lift the constraints inside this transaction
alter table public.photos drop constraint photos_public_needs_consent;
alter table public.people drop constraint people_public_photo_needs_consent;
insert into public.photos (storage_path, consent_confirmed, published, sort_order)
values ('public-media/photos/layer-test.jpg', false, true, 9);
update public.people set consent_photo = false where full_name = 'Asha Testperson';
select tests.as_anon();
select tests.ok(not exists (select 1 from public.public_photos(null) where storage_path = 'public-media/photos/layer-test.jpg'),
                'DB3 public_photos itself hides an unconsented photo');
select tests.ok((select photo_path is null from public.public_people() where full_name = 'Asha Testperson')
            and (select photo_path is null from public.public_testimonials() where quote = 'Great club')
            and (select photo_path is null from public.public_excom() where role = 'President'),
                'DB3 read doors themselves hide a photo whose consent is off');
rollback;
