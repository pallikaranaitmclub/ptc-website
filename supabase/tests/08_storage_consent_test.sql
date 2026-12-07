-- DB11 Storage and consent. A file in public-media needs a row with
-- consent that points at it. A row cannot lose consent, change its
-- path or be deleted while its public-media file still exists.
-- Uploads, moves and deletes in both buckets are audited.

-- Stored paths: no '..', leading '/', backslash or empty segment.
begin;
do $$
declare
  bad constant text[] := array[
    'private-media/../public-media/x.jpg', 'public-media/photos/../x.jpg', 'private-media/..',
    '/public-media/x.jpg', 'public-media//x.jpg', 'public-media/x/', 'private-media\x.jpg',
    'public-media/a\b.jpg', 'public-media/a..b.jpg'];
  p text;
begin
  foreach p in array bad loop
    perform tests.throws(format('insert into public.photos (storage_path, consent_confirmed) values (%L, true)', p),
                         '23514', 'DB11 photos.storage_path refuses ' || p);
    perform tests.throws(format($q$insert into public.people (full_name, photo_path, consent_profile, consent_photo)
                                  values ('Path Test', %L, true, true)$q$, p),
                         '23514', 'DB11 people.photo_path refuses ' || p);
    perform tests.throws(format($q$insert into public.newsletters (issue_number, title, pdf_path) values (77, 'Path', %L)$q$, p),
                         '23514', 'DB11 newsletters.pdf_path refuses ' || p);
    perform tests.throws(format($q$insert into public.newsletters (issue_number, title, cover_path) values (77, 'Path', %L)$q$, p),
                         '23514', 'DB11 newsletters.cover_path refuses ' || p);
  end loop;
  perform tests.lives($q$insert into public.photos (storage_path) values ('private-media/photos/2026/a-b_c.1.jpg')$q$,
                      'DB11 a normal nested path is accepted');
end $$;
rollback;

-- (c) Uploads to public-media need a consented row with that exact path.
begin;
select tests.as_user(tests.admin_id());
select tests.throws($$insert into storage.objects (bucket_id, name) values ('public-media', 'photos/orphan.jpg')$$,
                    '42501', 'DB11 admin cannot upload to public-media when no row points at the file');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('public-media', 'people/chitra.jpg')$$,
                    '42501', 'DB11 admin cannot upload a person photo to public-media without profile consent');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('public-media', 'photos/noconsent.jpg')$$,
                    '42501', 'DB11 admin cannot upload a photo without consent_confirmed to public-media');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('public-media', '../public-media/photos/ok.jpg')$$,
                    '42501', 'DB11 a traversal object name does not match a row');
select tests.lives($$insert into storage.objects (bucket_id, name) values ('public-media', 'people/asha.jpg')$$,
                   'DB11 admin can upload a person photo once the row has profile and photo consent and that path');
select tests.lives($$insert into storage.objects (bucket_id, name) values ('public-media', 'photos/ok.jpg')$$,
                   'DB11 admin can upload a photo whose row has consent_confirmed and that path');
select tests.lives($$insert into storage.objects (bucket_id, name) values ('public-media', 'newsletters/1.pdf')$$,
                   'DB11 admin can upload a newsletter file whose row has that path');
select tests.lives($$insert into storage.objects (bucket_id, name) values ('private-media', 'photos/stray.jpg')$$,
                   'DB11 admin can upload anything to private-media');
select tests.throws($$update storage.objects set bucket_id = 'public-media' where name = 'photos/stray.jpg'$$,
                    '42501', 'DB11 admin cannot move a file into public-media when no row points at it');
select tests.throws($$update storage.objects set name = 'photos/renamed.jpg'
                       where bucket_id = 'public-media' and name = 'photos/ok.jpg'$$,
                    '42501', 'DB11 admin cannot rename a public file to a path no row points at');
rollback;

-- (a) A person cannot lose consent or change path while the public file exists.
begin;
insert into storage.objects (bucket_id, name) values ('public-media', 'people/asha.jpg');
select tests.as_user(tests.admin_id());
select tests.throws($$update public.people set consent_photo = false, photo_path = 'private-media/people/asha.jpg'
                       where id = '10000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB11 person: removing photo consent and moving the path in one update is refused',
                    'move_or_delete_public_file_first');
select tests.throws($$update public.people set consent_photo = false where id = '10000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB11 person: removing photo consent is refused while the public file exists',
                    'move_or_delete_public_file_first');
select tests.throws($$update public.people set consent_profile = false where id = '10000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB11 person: removing profile consent is refused while the public file exists',
                    'move_or_delete_public_file_first');
select tests.throws($$update public.people set photo_path = 'public-media/people/asha-2.jpg'
                       where id = '10000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB11 person: changing the path is refused while the public file exists',
                    'move_or_delete_public_file_first');
select tests.throws($$delete from public.people where id = '10000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB11 person: deleting the row is refused while the public file exists',
                    'move_or_delete_public_file_first');
select tests.lives($$update public.people set bio = 'New bio' where id = '10000000-0000-4000-8000-000000000001'$$,
                   'DB11 person: other edits still work while the public file exists');
-- the right order: move the file out of public-media, then change the row
select tests.lives($$update storage.objects set bucket_id = 'private-media'
                      where bucket_id = 'public-media' and name = 'people/asha.jpg'$$,
                   'DB11 admin can move a public file to private-media');
select tests.lives($$update public.people set consent_photo = false, photo_path = 'private-media/people/asha.jpg'
                      where id = '10000000-0000-4000-8000-000000000001'$$,
                   'DB11 person: consent can be removed once the file has left public-media');
rollback;

-- (b) A photo row cannot be deleted, lose consent or change path while its public file exists.
begin;
insert into storage.objects (bucket_id, name) values ('public-media', 'photos/ok.jpg');
select tests.as_user(tests.admin_id());
select tests.throws($$update public.photos set consent_confirmed = false, storage_path = 'private-media/photos/ok.jpg'
                       where id = '15000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB11 photo: removing consent and moving the path in one update is refused',
                    'move_or_delete_public_file_first');
select tests.throws($$update public.photos set storage_path = 'public-media/photos/renamed.jpg'
                       where id = '15000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB11 photo: changing the path is refused while the public file exists',
                    'move_or_delete_public_file_first');
select tests.throws($$delete from public.photos where id = '15000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB11 photo: deleting the row is refused while the public file exists',
                    'move_or_delete_public_file_first');
select tests.lives($$update public.photos set caption = 'New caption', published = false
                      where id = '15000000-0000-4000-8000-000000000001'$$,
                   'DB11 photo: other edits still work while the public file exists');
select tests.as_owner();
select tests.throws($$delete from public.photos where id = '15000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB11 photo: the rule holds for the database owner too',
                    'move_or_delete_public_file_first');
select tests.as_user(tests.admin_id());
select tests.lives($$delete from storage.objects where bucket_id = 'public-media' and name = 'photos/ok.jpg'$$,
                   'DB11 admin can delete a public file');
select tests.lives($$delete from public.photos where id = '15000000-0000-4000-8000-000000000001'$$,
                   'DB11 photo: the row can be deleted once its public file is gone');
rollback;

-- Storage changes in both buckets are written to audit_log (no values).
begin;
do $$
begin
  perform tests.as_user(tests.admin_id());
  insert into storage.objects (bucket_id, name) values ('public-media', 'photos/ok.jpg'), ('private-media', 'photos/new.jpg');
  update storage.objects set bucket_id = 'private-media' where bucket_id = 'public-media' and name = 'photos/ok.jpg';
  delete from storage.objects where bucket_id = 'private-media' and name = 'photos/new.jpg';
  perform tests.as_owner();
  perform tests.ok(exists (select 1 from public.audit_log where table_name = 'storage.objects' and action = 'insert'
                             and row_id = 'public-media/photos/ok.jpg' and actor = tests.admin_id()),
                   'DB11 an upload to public-media is audited with actor and path');
  perform tests.ok(exists (select 1 from public.audit_log where table_name = 'storage.objects' and action = 'insert'
                             and row_id = 'private-media/photos/new.jpg' and actor = tests.admin_id()),
                   'DB11 an upload to private-media is audited');
  perform tests.ok(exists (select 1 from public.audit_log where table_name = 'storage.objects' and action = 'update'
                             and row_id = 'private-media/photos/ok.jpg' and changed_columns = array['bucket_id']),
                   'DB11 a move between buckets is audited with the changed columns');
  perform tests.ok(exists (select 1 from public.audit_log where table_name = 'storage.objects' and action = 'delete'
                             and row_id = 'private-media/photos/new.jpg' and actor = tests.admin_id()),
                   'DB11 a delete is audited');
  insert into storage.buckets (id, name, public) values ('other-bucket', 'other-bucket', false);
  insert into storage.objects (bucket_id, name) values ('other-bucket', 'x.jpg');
  perform tests.ok(not exists (select 1 from public.audit_log where row_id like 'other-bucket/%'),
                   'DB11 files in other buckets are not audited');
end $$;
rollback;
