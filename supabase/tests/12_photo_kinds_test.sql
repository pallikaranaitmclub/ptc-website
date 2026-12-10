-- DB15 Meeting photos by kind (20261203090000_photo_kinds.sql).
-- photos.kind is poster, group, winner or moment (default moment).
-- public_photos() returns the kind; public_meetings() and public_meeting()
-- return the meeting's poster (path and alt text) only when that poster is
-- consented, published and in public-media. At most one published poster
-- per meeting.

-- (a) The column, its default and its check.
select tests.ok(
  (select pg_catalog.format_type(a.atttypid, a.atttypmod) = 'text' and a.attnotnull
     from pg_catalog.pg_attribute a
    where a.attrelid = 'public.photos'::regclass and a.attname = 'kind' and not a.attisdropped),
  'DB15 photos.kind is text not null');
select tests.ok((select count(*) from public.photos where kind <> 'moment') = 0,
                'DB15 photos saved without a kind are moments');
begin;
select tests.throws($$insert into public.photos (storage_path, kind) values ('private-media/photos/k-banner.jpg', 'banner')$$,
                    '23514', 'DB15 a kind other than poster, group, winner or moment is refused', 'photos_kind_check');
select tests.throws($$insert into public.photos (storage_path, kind) values ('private-media/photos/k-null.jpg', null)$$,
                    '23502', 'DB15 the kind cannot be empty');
select tests.lives($$insert into public.photos (storage_path, kind) values
                      ('private-media/photos/k-1.jpg', 'poster'), ('private-media/photos/k-2.jpg', 'group'),
                      ('private-media/photos/k-3.jpg', 'winner'), ('private-media/photos/k-4.jpg', 'moment')$$,
                   'DB15 poster, group, winner and moment are accepted');
rollback;

-- (b) The migration applies on a database that already has photo rows: they become moments.
begin;
alter table public.photos drop column kind;
drop function public.public_photos(integer);
drop function public.public_meetings();
drop function public.public_meeting(integer);
-- public_excom changed its shape later (20261207090000_leader_messages.sql)
drop function public.public_excom();
-- public_testimonials changed its shape later (20261210090000_testimonial_byline.sql)
drop function public.public_testimonials();
set local role ptc_migrator;
\ir ../migrations/20261202090200_read_doors.sql
reset role;
select tests.ok(not exists (select 1 from pg_catalog.pg_attribute
                             where attrelid = 'public.photos'::regclass and attname = 'kind' and not attisdropped),
                'DB15 upgrade test starts from the earlier schema (no kind column)');
insert into public.photos (id, meeting_id, storage_path, alt_text, consent_confirmed, published, sort_order) values
  ('15000000-0000-4000-8000-0000000000a1', '12000000-0000-4000-8000-000000000001', 'public-media/photos/old-1.jpg', 'Old photo', true, true, 30),
  ('15000000-0000-4000-8000-0000000000a2', '12000000-0000-4000-8000-000000000001', 'private-media/photos/old-2.jpg', null, false, false, 31);
set local role ptc_migrator;
\ir ../migrations/20261203090000_photo_kinds.sql
reset role;
select tests.ok((select count(*) from public.photos) >= 7 and (select count(*) from public.photos where kind <> 'moment') = 0,
                'DB15 existing photo rows (fixtures and older rows) become moments');
select tests.ok((select kind from public.public_photos(1) where id = '15000000-0000-4000-8000-0000000000a1') = 'moment',
                'DB15 after the upgrade public_photos returns the kind of an older photo');
select tests.ok((select poster_path is null from public.public_meeting(1)),
                'DB15 after the upgrade a meeting with only older photos has no poster');
select tests.ok(has_function_privilege('anon', 'public.public_photos(integer)', 'execute')
            and has_function_privilege('anon', 'public.public_meetings()', 'execute')
            and has_function_privilege('anon', 'public.public_meeting(integer)', 'execute'),
                'DB15 after the upgrade anon may still call the changed doors');
rollback;

-- (c) The doors' shapes and rights after DROP and CREATE.
do $$
declare f text; r record;
begin
  foreach f in array array['public.public_photos(integer)', 'public.public_meetings()', 'public.public_meeting(integer)'] loop
    select p.prosecdef, p.provolatile, p.proconfig into r from pg_catalog.pg_proc p where p.oid = f::regprocedure;
    perform tests.ok(r.prosecdef and r.provolatile = 's' and r.proconfig = array['search_path=""'],
                     format('DB15 %s is STABLE SECURITY DEFINER with an empty search_path', f), r::text);
    perform tests.ok(has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute')
                     and has_function_privilege('service_role', f, 'execute'),
                     format('DB15 anon, authenticated and service_role may execute %s', f));
    perform tests.ok(not exists (select 1 from pg_catalog.pg_proc p, aclexplode(p.proacl) a
                                  where p.oid = f::regprocedure and a.grantee = 0),
                     format('DB15 PUBLIC has no rights on %s', f));
  end loop;
end $$;
select tests.ok(
  (select pg_catalog.pg_get_function_result('public.public_photos(integer)'::regprocedure))
    = 'TABLE(id uuid, meeting_number integer, storage_path text, caption text, alt_text text, sort_order integer, kind text)',
  'DB15 public_photos returns the kind as its last column');
select tests.ok(
  (select pg_catalog.pg_get_function_result('public.public_meetings()'::regprocedure))
    = 'TABLE(id uuid, number integer, title text, theme text, starts_at timestamp with time zone, ends_at timestamp with time zone, kind text, venue_override text, poster_path text, poster_alt_text text)',
  'DB15 public_meetings returns poster_path and poster_alt_text');
-- public_meeting gained chief_guests after these columns (20261207090000_leader_messages.sql, DB16).
select tests.ok(
  starts_with(pg_catalog.pg_get_function_result('public.public_meeting(integer)'::regprocedure),
    'TABLE(id uuid, number integer, title text, theme text, starts_at timestamp with time zone, ends_at timestamp with time zone, kind text, venue_override text, agenda jsonb, recap text, poster_path text, poster_alt_text text'),
  'DB15 public_meeting returns poster_path and poster_alt_text');

-- (d) Masking per kind, called as anon. Meetings 1, 3 and 150 are published, meeting 2 is a draft.
begin;
insert into public.photos (meeting_id, storage_path, caption, alt_text, consent_confirmed, published, sort_order, kind) values
  -- shown: consented, published, public file
  ('12000000-0000-4000-8000-000000000001', 'public-media/photos/k-poster.jpg', 'Poster caption', 'Poster for meeting one', true, true, 40, 'poster'),
  ('12000000-0000-4000-8000-000000000001', 'public-media/photos/k-group.jpg', 'Group caption', 'Everyone together', true, true, 41, 'group'),
  ('12000000-0000-4000-8000-000000000001', 'public-media/photos/k-winner.jpg', 'Best Speaker: Test Winner', 'Winner with ribbon', true, true, 42, 'winner'),
  ('12000000-0000-4000-8000-000000000001', 'public-media/photos/k-moment.jpg', null, 'A moment', true, true, 43, 'moment'),
  -- hidden: no consent (private file) of each kind
  ('12000000-0000-4000-8000-000000000150', 'private-media/photos/k-poster-nc.jpg', 'Leak poster nc', 'Leak poster nc', false, true, 50, 'poster'),
  ('12000000-0000-4000-8000-000000000001', 'private-media/photos/k-group-nc.jpg', 'Leak group nc', 'Leak group nc', false, true, 51, 'group'),
  ('12000000-0000-4000-8000-000000000001', 'private-media/photos/k-winner-nc.jpg', 'Leak winner nc', 'Leak winner nc', false, true, 52, 'winner'),
  ('12000000-0000-4000-8000-000000000001', 'private-media/photos/k-moment-nc.jpg', 'Leak moment nc', 'Leak moment nc', false, true, 53, 'moment'),
  -- hidden: consented but not published, of each kind
  ('12000000-0000-4000-8000-000000000003', 'public-media/photos/k-poster-up.jpg', 'Leak poster up', 'Leak poster up', true, false, 60, 'poster'),
  ('12000000-0000-4000-8000-000000000003', 'public-media/photos/k-group-up.jpg', 'Leak group up', 'Leak group up', true, false, 61, 'group'),
  ('12000000-0000-4000-8000-000000000003', 'public-media/photos/k-winner-up.jpg', 'Leak winner up', 'Leak winner up', true, false, 62, 'winner'),
  ('12000000-0000-4000-8000-000000000003', 'public-media/photos/k-moment-up.jpg', 'Leak moment up', 'Leak moment up', true, false, 63, 'moment'),
  -- hidden: a published, consented poster of a draft meeting
  ('12000000-0000-4000-8000-000000000002', 'public-media/photos/k-poster-draft.jpg', 'Leak poster draft', 'Leak poster draft', true, true, 70, 'poster');
-- a published poster that names a private file (consented, the file not moved yet) is not shown either
alter table public.photos drop constraint photos_public_needs_consent;
insert into public.photos (meeting_id, storage_path, alt_text, consent_confirmed, published, sort_order, kind) values
  ('12000000-0000-4000-8000-000000000003', 'private-media/photos/k-poster-private.jpg', 'Leak poster private', true, true, 64, 'poster');

select tests.as_anon();
select tests.ok(
  (select array_agg(kind || ':' || storage_path order by sort_order) from public.public_photos(1) where sort_order >= 40)
    = array['poster:public-media/photos/k-poster.jpg', 'group:public-media/photos/k-group.jpg',
            'winner:public-media/photos/k-winner.jpg', 'moment:public-media/photos/k-moment.jpg'],
  'DB15 public_photos returns each kind of consented, published photo with its kind');
select tests.ok((select count(*) from public.public_photos(3) where sort_order >= 60) = 0,
                'DB15 public_photos hides unpublished photos and a poster whose file is private, of every kind');
select tests.ok((select count(*) from public.public_photos(2)) = 0,
                'DB15 public_photos hides every kind on a draft meeting');
select tests.ok((select poster_path = 'public-media/photos/k-poster.jpg' and poster_alt_text = 'Poster for meeting one'
                   from public.public_meetings() where number = 1),
                'DB15 public_meetings gives the consented, published poster');
select tests.ok((select poster_path = 'public-media/photos/k-poster.jpg' and poster_alt_text = 'Poster for meeting one'
                   from public.public_meeting(1)),
                'DB15 public_meeting gives the consented, published poster');
select tests.ok((select poster_path is null and poster_alt_text is null from public.public_meetings() where number = 3)
            and (select poster_path is null and poster_alt_text is null from public.public_meeting(3)),
                'DB15 an unpublished poster, or one whose file is private, is never a meeting''s poster');
select tests.ok((select poster_path is null and poster_alt_text is null from public.public_meetings() where number = 150)
            and (select poster_path is null and poster_alt_text is null from public.public_meeting(150)),
                'DB15 a poster without consent is never a meeting''s poster');
select tests.ok((select count(*) from public.public_meetings() where number = 2) = 0
            and (select count(*) from public.public_meeting(2)) = 0,
                'DB15 a draft meeting and its poster are not shown');
do $$
declare blob text; f text; leaks text[] := '{}';
begin
  blob := concat_ws(' | ',
    (select jsonb_agg(t)::text from public.public_photos(null) t),
    (select jsonb_agg(t)::text from public.public_photos(1) t),
    (select jsonb_agg(t)::text from public.public_photos(2) t),
    (select jsonb_agg(t)::text from public.public_photos(3) t),
    (select jsonb_agg(t)::text from public.public_meetings() t),
    (select jsonb_agg(t)::text from public.public_meeting(1) t),
    (select jsonb_agg(t)::text from public.public_meeting(2) t),
    (select jsonb_agg(t)::text from public.public_meeting(3) t),
    (select jsonb_agg(t)::text from public.public_meeting(150) t),
    (select jsonb_agg(t)::text from public.public_milestones() t),
    (select public.public_celebration()::text));
  perform tests.ok(position('k-poster.jpg' in blob) > 0, 'DB15 kinds scan has content');
  foreach f in array array['Leak ', 'k-poster-nc', 'k-group-nc', 'k-winner-nc', 'k-moment-nc', 'k-poster-up', 'k-group-up',
                           'k-winner-up', 'k-moment-up', 'k-poster-draft', 'k-poster-private'] loop
    if position(f in blob) > 0 then leaks := leaks || f; end if;
  end loop;
  perform tests.ok(leaks = '{}', 'DB15 no read door leaks an unconsented, unpublished or draft photo of any kind',
                   'leaked: ' || array_to_string(leaks, ', '));
end $$;
select tests.as_owner();
rollback;

-- (e) At most one published poster per meeting.
begin;
insert into public.photos (meeting_id, storage_path, alt_text, consent_confirmed, published, kind) values
  ('12000000-0000-4000-8000-000000000001', 'public-media/photos/p-first.jpg', 'First poster', true, true, 'poster');
select tests.throws($$insert into public.photos (meeting_id, storage_path, alt_text, consent_confirmed, published, kind)
                      values ('12000000-0000-4000-8000-000000000001', 'public-media/photos/p-second.jpg', 'Second', true, true, 'poster')$$,
                    '23505', 'DB15 a second published poster for the same meeting is refused', 'photos_one_published_poster');
select tests.lives($$insert into public.photos (meeting_id, storage_path, alt_text, consent_confirmed, published, kind)
                     values ('12000000-0000-4000-8000-000000000001', 'public-media/photos/p-spare.jpg', 'Spare', true, false, 'poster')$$,
                   'DB15 a second poster may be kept unpublished');
select tests.throws($$update public.photos set published = true where storage_path = 'public-media/photos/p-spare.jpg'$$,
                    '23505', 'DB15 publishing the spare poster while the first is published is refused', 'photos_one_published_poster');
select tests.throws($$update public.photos set kind = 'poster' where storage_path = 'public-media/photos/ok.jpg'$$,
                    '23505', 'DB15 turning a published photo into a second published poster is refused', 'photos_one_published_poster');
select tests.lives($$insert into public.photos (meeting_id, storage_path, alt_text, consent_confirmed, published, kind)
                     values ('12000000-0000-4000-8000-000000000003', 'public-media/photos/p-other.jpg', 'Other meeting', true, true, 'poster')$$,
                   'DB15 another meeting may have its own published poster');
select tests.lives($$insert into public.photos (meeting_id, storage_path, alt_text, consent_confirmed, published, kind)
                     values ('12000000-0000-4000-8000-000000000001', 'public-media/photos/g-1.jpg', 'Group one', true, true, 'group'),
                            ('12000000-0000-4000-8000-000000000001', 'public-media/photos/g-2.jpg', 'Group two', true, true, 'group'),
                            ('12000000-0000-4000-8000-000000000001', 'public-media/photos/w-1.jpg', 'Winner one', true, true, 'winner'),
                            ('12000000-0000-4000-8000-000000000001', 'public-media/photos/w-2.jpg', 'Winner two', true, true, 'winner')$$,
                   'DB15 a meeting may have many published group and winner photos');
select tests.lives($$update public.photos set published = false where storage_path = 'public-media/photos/p-first.jpg';
                     update public.photos set published = true where storage_path = 'public-media/photos/p-spare.jpg'$$,
                   'DB15 unpublishing the first poster lets the spare be published');
rollback;

-- (f) Admins may set and change the kind; anon and non-admins still cannot touch photos.
begin;
select tests.as_user(tests.admin_id());
select tests.lives($$update public.photos set kind = 'group' where id = '15000000-0000-4000-8000-000000000001'$$,
                   'DB15 an admin can change a photo''s kind');
select tests.ok((select count(*) from public.audit_log where table_name = 'photos' and action = 'update' and row_id = '15000000-0000-4000-8000-000000000001'
                   and 'kind' = any (changed_columns)) = 1,
                'DB15 changing the kind is written to the audit log');
select tests.as_user(tests.user_id());
do $$ declare n bigint; begin
  update public.photos set kind = 'poster'; get diagnostics n = row_count;
  perform tests.ok(n = 0, 'DB15 a non-admin cannot change a photo''s kind');
end $$;
select tests.as_anon();
select tests.throws($$update public.photos set kind = 'poster'$$, '42501', 'DB15 anon cannot change a photo''s kind');
select tests.as_owner();
rollback;
